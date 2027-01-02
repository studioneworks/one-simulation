//! 루미음 Simulation(이전 이름 One Simulation) 데스크톱 셸.
//! 프로젝트는 사용자가 고른 폴더(기본: 문서/One Simulation)에 `.onesim` 파일로 둔다.
//! 웹뷰에는 파일 시스템 권한을 주지 않고, 아래 명령으로만 그 폴더를 읽고 쓴다.

mod ndi;
#[cfg(target_os = "windows")]
mod ndi_shared;
mod syphon;

use std::{
    collections::HashMap,
    fs,
    io::Write as _,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

const MAX_FILE_BYTES: u64 = 700 * 1024 * 1024;
const BACKUP_EVERY: Duration = Duration::from_secs(10 * 60);
const BACKUP_KEEP: usize = 20;

#[derive(Default)]
struct AppState {
    /// 프로젝트 id → 라이브러리 안의 파일
    files: Mutex<HashMap<String, PathBuf>>,
    /// 더블클릭 등으로 열어 달라고 들어온 파일(프런트가 준비되면 가져간다)
    pending: Mutex<Vec<String>>,
    /// 운영체제가 열어 달라고 넘긴 파일만 read_external로 읽을 수 있다
    granted: Mutex<Vec<PathBuf>>,
}

#[derive(Serialize, Deserialize, Default)]
struct Config {
    library: Option<String>,
}

#[derive(Serialize)]
struct Entry {
    id: String,
    name: String,
    updated: f64,
    projectors: usize,
    thumb: Option<String>,
    file: String,
}

#[derive(Serialize)]
struct Backup {
    name: String,
    secs: u64,
    bytes: u64,
}

#[derive(Serialize)]
struct External {
    text: String,
    in_library: bool,
}

type R<T> = Result<T, String>;
fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 24 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

fn config_path(app: &AppHandle) -> R<PathBuf> {
    Ok(app.path().app_config_dir().map_err(err)?.join("config.json"))
}

fn load_config(app: &AppHandle) -> Config {
    config_path(app)
        .ok()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn library_dir(app: &AppHandle) -> R<PathBuf> {
    let dir = match load_config(app).library {
        Some(p) if !p.is_empty() => PathBuf::from(p),
        // 폴더 이름은 예전 그대로: 바꾸면 기존 프로젝트가 목록에서 사라진다
        _ => app.path().document_dir().map_err(err)?.join("One Simulation"),
    };
    fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir)
}

fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// 파일 이름에 쓸 수 없는 문자를 바꾸고 길이를 제한한다.
fn safe_name(name: &str) -> String {
    let s: String = name
        .chars()
        .map(|c| if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control() { '_' } else { c })
        .take(80)
        .collect();
    let s = s.trim().trim_start_matches('.').trim().to_string();
    if s.is_empty() {
        return "프로젝트".into();
    }
    // 윈도우는 CON, NUL, COM1 같은 이름의 파일을 만들 수 없다(확장자가 붙어도)
    if cfg!(windows) && is_reserved_windows_name(&s) {
        return format!("_{s}");
    }
    s
}

fn is_reserved_windows_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or("").trim_end().to_ascii_uppercase();
    matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && matches!(stem.as_bytes()[3], b'1'..=b'9'))
}

/// 임시 파일을 제자리로 옮긴다(있던 파일은 덮어쓴다). 윈도우에서는 백신이나 Dropbox가 파일을 잠깐 열고 있으면
/// 거부되므로 조금 기다렸다가 다시 해 본다(최대 약 1초).
fn replace_file(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut wait = 20;
    loop {
        match fs::rename(from, to) {
            // 5 = 액세스 거부, 32 = 다른 프로그램이 사용 중, 33 = 잠김
            Err(e) if cfg!(windows) && wait <= 640 && matches!(e.raw_os_error(), Some(5 | 32 | 33)) => {
                std::thread::sleep(Duration::from_millis(wait));
                wait *= 2;
            }
            r => return r,
        }
    }
}

/// 라이브러리 안의 보관용 폴더(.backups, .models, .trash)를 만든다.
/// 점으로 시작하는 이름은 맥에서만 숨겨지므로 윈도우에서는 숨김 속성을 따로 준다.
fn create_hidden_dir(dir: &Path) -> std::io::Result<()> {
    if dir.is_dir() {
        return Ok(());
    }
    fs::create_dir_all(dir)?;
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::ffi::OsStrExt;
        #[link(name = "kernel32")]
        extern "system" {
            fn SetFileAttributesW(name: *const u16, attrs: u32) -> i32;
        }
        const FILE_ATTRIBUTE_HIDDEN: u32 = 2;
        let wide: Vec<u16> = dir.as_os_str().encode_wide().chain([0]).collect();
        unsafe { SetFileAttributesW(wide.as_ptr(), FILE_ATTRIBUTE_HIDDEN) };   // 실패해도 폴더가 보일 뿐이다
    }
    Ok(())
}

/// 윈도우: 실행 인자로 들어온 프로젝트 파일(탐색기에서 더블클릭한 파일)만 골라 낸다
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
fn project_args(args: impl IntoIterator<Item = std::ffi::OsString>, cwd: &Path) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .map(|a| cwd.join(a))
        .filter(|p| p.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("onesim")).unwrap_or(false) && p.is_file())
        .take(8)
        .map(|p| p.to_string_lossy().into_owned())
        .collect()
}

fn is_project_file(p: &Path) -> bool {
    p.is_file() && p.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("onesim")).unwrap_or(false)
}

fn read_limited(p: &Path) -> R<String> {
    let len = fs::metadata(p).map_err(err)?.len();
    if len > MAX_FILE_BYTES {
        return Err("file too large".into());
    }
    fs::read_to_string(p).map_err(err)
}

fn project_id_of(text: &str) -> Option<(Value, String)> {
    let v: Value = serde_json::from_str(text).ok()?;
    let id = v.get("project")?.get("id")?.as_str()?.to_string();
    if valid_id(&id) { Some((v, id)) } else { None }
}

#[tauri::command]
fn get_library(app: AppHandle) -> R<String> {
    Ok(library_dir(&app)?.to_string_lossy().into_owned())
}

#[tauri::command]
async fn choose_library(app: AppHandle) -> R<Option<String>> {
    let Some(picked) = app.dialog().file().set_title("프로젝트 폴더 선택").blocking_pick_folder() else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(err)?;
    fs::create_dir_all(&path).map_err(err)?;
    let cfg = Config { library: Some(path.to_string_lossy().into_owned()) };
    let cp = config_path(&app)?;
    if let Some(parent) = cp.parent() {
        fs::create_dir_all(parent).map_err(err)?;
    }
    fs::write(cp, serde_json::to_string_pretty(&cfg).map_err(err)?).map_err(err)?;
    Ok(cfg.library)
}

#[tauri::command]
fn reveal_library(app: AppHandle) -> R<()> {
    let dir = library_dir(&app)?;
    #[cfg(target_os = "macos")]
    std::process::Command::new("open").arg(&dir).spawn().map_err(err)?;
    #[cfg(target_os = "windows")]
    std::process::Command::new("explorer").arg(&dir).spawn().map_err(err)?;
    #[cfg(all(unix, not(target_os = "macos")))]
    std::process::Command::new("xdg-open").arg(&dir).spawn().map_err(err)?;
    Ok(())
}

/// 마지막 목록 읽기에서 빠진 파일(파일 이름, 이유). 홈 화면이 조용히 빼지 않고 알려 준다
static SKIPPED: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());

#[tauri::command]
fn skipped_projects() -> Vec<(String, String)> {
    SKIPPED.lock().map(|v| v.clone()).unwrap_or_default()
}

#[tauri::command]
fn list_projects(app: AppHandle, state: State<AppState>) -> R<Vec<Entry>> {
    let dir = library_dir(&app)?;
    let mut out: Vec<Entry> = Vec::new();
    let mut map: HashMap<String, PathBuf> = HashMap::new();
    let mut used: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut complete = true;
    let mut skipped: Vec<(String, String)> = Vec::new();
    let fname = |p: &Path| p.file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default();
    for item in fs::read_dir(&dir).map_err(err)?.flatten() {
        let path = item.path();
        if !is_project_file(&path) {
            continue;
        }
        let Ok(text) = read_limited(&path) else {
            complete = false;
            skipped.push((fname(&path), "읽을 수 없음(너무 크거나 권한 없음)".into()));
            continue;
        };
        let Some((v, id)) = project_id_of(&text) else {
            let why = match serde_json::from_str::<Value>(&text) {
                Ok(v) if v["project"]["id"].is_string() => "프로젝트 id에 영문·숫자·_ 외의 글자가 있음",
                Ok(_) => "루미음 Simulation 프로젝트 파일이 아님",
                Err(_) => "파일이 깨졌거나 JSON이 아님",
            };
            skipped.push((fname(&path), why.into()));
            continue;
        };
        for o in v["project"]["objects"].as_array().into_iter().flatten() {
            if let Some(k) = o["modelKey"].as_str() {
                used.insert(k.to_string());
            }
        }
        if map.contains_key(&id) {
            skipped.push((fname(&path), "다른 파일과 같은 프로젝트(사본)".into()));
            continue; // Finder에서 복사한 같은 id의 사본은 "프로젝트 파일 열기"로 가져오면 새 프로젝트가 된다
        }
        let project = &v["project"];
        out.push(Entry {
            id: id.clone(),
            name: project["name"].as_str().unwrap_or("이름 없음").chars().take(80).collect(),
            updated: project["updated"].as_f64().unwrap_or(0.0),
            projectors: project["projectors"].as_array().map(|a| a.len()).unwrap_or(0),
            thumb: v["thumb"].as_str().filter(|t| t.starts_with("data:image/") && t.len() < 400_000).map(String::from),
            file: path.file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default(),
        });
        map.insert(id, path);
    }
    if let Ok(mut s) = SKIPPED.lock() {
        *s = skipped;
    }
    if complete {
        prune_models(&dir, &used);   // 휴지통(.trash)으로 간 프로젝트의 모델 조각도 하루 뒤 지워진다(파일 자체엔 모델이 다 들어 있다)
    }
    out.sort_by(|a, b| b.updated.partial_cmp(&a.updated).unwrap_or(std::cmp::Ordering::Equal));
    *state.files.lock().map_err(err)? = map;
    Ok(out)
}

#[tauri::command]
fn read_project(id: String, state: State<AppState>) -> R<String> {
    let path = state.files.lock().map_err(err)?.get(&id).cloned().ok_or("not found")?;
    read_limited(&path)
}

fn backup_dir(dir: &Path, id: &str) -> PathBuf {
    dir.join(".backups").join(id)
}

fn backups_of(dir: &Path, id: &str) -> Vec<(PathBuf, u64, u64)> {
    let mut v: Vec<(PathBuf, u64, u64)> = fs::read_dir(backup_dir(dir, id))
        .map(|rd| {
            rd.flatten()
                .filter_map(|e| {
                    let p = e.path();
                    let secs: u64 = p.file_stem()?.to_str()?.parse().ok()?;
                    let bytes = e.metadata().ok()?.len();
                    Some((p, secs, bytes))
                })
                .collect()
        })
        .unwrap_or_default();
    v.sort_by(|a, b| b.1.cmp(&a.1));
    v
}

/// 덮어쓰기 전에 기존 파일을 백업한다(마지막 백업 후 10분이 지났을 때만, 최근 20개 유지).
fn backup_before_write(dir: &Path, id: &str, current: &Path, force: bool) {
    if !current.is_file() {
        return;
    }
    let list = backups_of(dir, id);
    let now = now_secs();
    if !force && list.first().map(|b| now.saturating_sub(b.1) < BACKUP_EVERY.as_secs()).unwrap_or(false) {
        return;
    }
    let bdir = backup_dir(dir, id);
    if create_hidden_dir(&dir.join(".backups")).and_then(|_| fs::create_dir_all(&bdir)).is_err() {
        return;
    }
    let _ = fs::copy(current, bdir.join(format!("{now}.onesim")));
    for old in backups_of(dir, id).into_iter().skip(BACKUP_KEEP) {
        let _ = fs::remove_file(old.0);
    }
}

fn write_into_library(app: &AppHandle, state: &State<AppState>, id: &str, name: &str, contents: &str, force_backup: bool) -> R<String> {
    if contents.len() as u64 > MAX_FILE_BYTES {
        return Err("file too large".into());
    }
    write_into_library_with(app, state, id, name, force_backup, |f| f.write_all(contents.as_bytes()))
}

/// 라이브러리에 프로젝트 파일을 임시 파일 → 이름 바꾸기로 쓴다. 내용은 `fill`이 채운다.
fn write_into_library_with(
    app: &AppHandle,
    state: &State<AppState>,
    id: &str,
    name: &str,
    force_backup: bool,
    fill: impl FnOnce(&mut fs::File) -> std::io::Result<()>,
) -> R<String> {
    if !valid_id(id) {
        return Err("bad id".into());
    }
    let dir = library_dir(app)?;
    let mut files = state.files.lock().map_err(err)?;
    let old = files.get(id).cloned().filter(|p| p.parent() == Some(dir.as_path()));
    let base = safe_name(name);
    let mut target = dir.join(format!("{base}.onesim"));
    // 같은 이름을 다른 프로젝트가 쓰고 있으면 id를 붙인다
    if Some(&target) != old.as_ref() && (target.exists() || files.values().any(|p| p == &target)) {
        target = dir.join(format!("{base} ({id}).onesim"));
    }
    if let Some(prev) = &old {
        backup_before_write(&dir, id, prev, force_backup);
    }
    let tmp = dir.join(format!(".{id}.tmp"));
    let written = fs::File::create(&tmp).and_then(|mut f| {
        fill(&mut f)?;
        f.sync_all()
    });
    if let Err(e) = written {
        let _ = fs::remove_file(&tmp);
        return Err(err(e));
    }
    replace_file(&tmp, &target).map_err(err)?;
    if let Some(prev) = old {
        if prev != target {
            let _ = fs::remove_file(prev);
        }
    }
    files.insert(id.to_string(), target.clone());
    Ok(target.file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default())
}

#[tauri::command]
fn write_project(app: AppHandle, state: State<AppState>, id: String, name: String, contents: String) -> R<String> {
    write_into_library(&app, &state, &id, &name, &contents, false)
}

// ── 모델 조각 캐시 ───────────────────────────────────────
// 자동 저장 때마다 가져온 3D 모델 전체를 base64로 바꿔 웹뷰에서 넘기면 모델이 클수록 무겁다.
// 그래서 모델마다 .onesim 안에 들어갈 JSON 조각(`{"name":…,"data":"<base64>","extras":[…]}`)을
// 라이브러리의 `.models/<키>.json`에 한 번만 받아 두고, 저장할 때는 프로젝트 부분만 받아
// 조각을 이어 붙여 예전과 똑같은 형식의 .onesim을 쓴다. 모델 키(m_…)는 내용이 바뀌면 새로 만들어진다.

fn valid_model_key(k: &str) -> bool {
    k.len() > 2 && k.len() <= 26 && k.starts_with("m_") && k[2..].chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

fn models_dir(dir: &Path) -> PathBuf {
    dir.join(".models")
}

/// 이미 받아 둔 모델 조각인지(키 순서대로)
#[tauri::command]
fn models_present(app: AppHandle, keys: Vec<String>) -> R<Vec<bool>> {
    let dir = models_dir(&library_dir(&app)?);
    Ok(keys.iter().map(|k| valid_model_key(k) && dir.join(format!("{k}.json")).is_file()).collect())
}

#[tauri::command]
fn put_model(app: AppHandle, key: String, fragment: String) -> R<()> {
    if !valid_model_key(&key) {
        return Err("bad key".into());
    }
    if fragment.len() as u64 > MAX_FILE_BYTES || !fragment.starts_with("{\"name\":") || !fragment.ends_with('}') {
        return Err("bad fragment".into());
    }
    let dir = models_dir(&library_dir(&app)?);
    create_hidden_dir(&dir).map_err(err)?;
    let tmp = dir.join(format!(".{key}.tmp"));
    fs::write(&tmp, fragment).map_err(err)?;
    replace_file(&tmp, &dir.join(format!("{key}.json"))).map_err(err)
}

/// `head`(…"models":{ 까지) + 받아 둔 모델 조각 + `}}`로 프로젝트 파일을 쓴다.
/// 조각이 하나라도 없으면 "missing model"로 실패하고 아무것도 바꾸지 않는다.
#[tauri::command]
fn write_project_split(app: AppHandle, state: State<AppState>, id: String, name: String, head: String, keys: Vec<String>) -> R<String> {
    if !head.starts_with('{') || !head.ends_with("\"models\":{") {
        return Err("bad head".into());
    }
    let mdir = models_dir(&library_dir(&app)?);
    let mut parts = Vec::with_capacity(keys.len());
    let mut total = head.len() as u64;
    for k in &keys {
        if !valid_model_key(k) {
            return Err("bad key".into());
        }
        let p = mdir.join(format!("{k}.json"));
        let len = fs::metadata(&p).map_err(|_| "missing model".to_string())?.len();
        total += len + k.len() as u64 + 4;
        parts.push(p);
    }
    if total > MAX_FILE_BYTES {
        return Err("file too large".into());
    }
    write_into_library_with(&app, &state, &id, &name, false, |f| {
        let mut w = std::io::BufWriter::new(f);
        w.write_all(head.as_bytes())?;
        for (i, (k, p)) in keys.iter().zip(&parts).enumerate() {
            if i > 0 {
                w.write_all(b",")?;
            }
            write!(w, "\"{k}\":")?;
            std::io::copy(&mut fs::File::open(p)?, &mut w)?;
        }
        w.write_all(b"}}")?;
        w.flush()
    })
}

/// 어느 프로젝트에서도 쓰지 않는 모델 조각을 지운다(방금 받은 조각과 겹치지 않게 하루 지난 것만)
fn prune_models(dir: &Path, used: &std::collections::HashSet<String>) {
    let Ok(rd) = fs::read_dir(models_dir(dir)) else { return };
    let day = Duration::from_secs(24 * 3600);
    for e in rd.flatten() {
        let p = e.path();
        let Some(stem) = p.file_stem().and_then(|s| s.to_str()) else { continue };
        if p.extension().and_then(|x| x.to_str()) != Some("json") || used.contains(stem) {
            continue;
        }
        let old = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).map(|d| d > day).unwrap_or(false);
        if old {
            let _ = fs::remove_file(p);
        }
    }
}

#[tauri::command]
fn delete_project(app: AppHandle, state: State<AppState>, id: String) -> R<()> {
    let dir = library_dir(&app)?;
    let Some(path) = state.files.lock().map_err(err)?.remove(&id) else { return Ok(()) };
    // 바로 지우지 않고 라이브러리 안의 .trash 폴더로 옮긴다
    let trash = dir.join(".trash");
    create_hidden_dir(&trash).map_err(err)?;
    let name = path.file_stem().map(|f| f.to_string_lossy().into_owned()).unwrap_or_else(|| id.clone());
    replace_file(&path, &trash.join(format!("{name} {}.onesim", now_secs()))).map_err(err)
}

#[tauri::command]
fn list_backups(app: AppHandle, id: String) -> R<Vec<Backup>> {
    if !valid_id(&id) {
        return Err("bad id".into());
    }
    let dir = library_dir(&app)?;
    Ok(backups_of(&dir, &id)
        .into_iter()
        .map(|(p, secs, bytes)| Backup { name: p.file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default(), secs, bytes })
        .collect())
}

/// 백업을 현재 프로젝트 파일로 되돌린다(되돌리기 직전 상태도 백업으로 남긴다).
#[tauri::command]
fn restore_backup(app: AppHandle, state: State<AppState>, id: String, secs: u64) -> R<()> {
    if !valid_id(&id) {
        return Err("bad id".into());
    }
    let dir = library_dir(&app)?;
    let src = backup_dir(&dir, &id).join(format!("{secs}.onesim"));
    let text = read_limited(&src)?;
    let (v, file_id) = project_id_of(&text).ok_or("invalid backup")?;
    if file_id != id {
        return Err("backup belongs to another project".into());
    }
    let name = v["project"]["name"].as_str().unwrap_or("프로젝트").to_string();
    write_into_library(&app, &state, &id, &name, &text, true).map(|_| ())
}

/// Finder에서 더블클릭했거나 앱 아이콘에 끌어다 놓은 파일 읽기
#[tauri::command]
fn read_external(app: AppHandle, state: State<AppState>, path: String) -> R<External> {
    let p = fs::canonicalize(&path).map_err(err)?;
    {
        let mut granted = state.granted.lock().map_err(err)?;
        let Some(i) = granted.iter().position(|g| g == &p) else { return Err("not allowed".into()) };
        granted.swap_remove(i);
    }
    let ext_ok = p
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("onesim") || e.eq_ignore_ascii_case("json"))
        .unwrap_or(false);
    if !ext_ok || !p.is_file() {
        return Err("not a project file".into());
    }
    let lib = fs::canonicalize(library_dir(&app)?).map_err(err)?;
    Ok(External { text: read_limited(&p)?, in_library: p.parent() == Some(lib.as_path()) })
}

#[tauri::command]
fn take_pending(state: State<AppState>) -> R<Vec<String>> {
    let paths = std::mem::take(&mut *state.pending.lock().map_err(err)?);
    let mut granted = state.granted.lock().map_err(err)?;
    granted.extend(paths.iter().filter_map(|p| fs::canonicalize(p).ok()));
    let extra = granted.len().saturating_sub(32);
    granted.drain(..extra);
    Ok(paths)
}

/// 저장 대화상자로 라이브러리 밖에 사본 내보내기
#[tauri::command]
async fn export_file(app: AppHandle, name: String, contents: String, ext: Option<String>) -> R<Option<String>> {
    // 내보낼 수 있는 형식은 프로젝트 파일, 장비 목록(CSV), 스크린샷(PNG, base64로 받음)뿐
    let (ext, title, label) = match ext.as_deref() {
        Some("csv") => ("csv", "장비 목록 내보내기", "CSV"),
        Some("png") => ("png", "스크린샷 저장", "PNG 이미지"),
        _ => ("onesim", "프로젝트 내보내기", "루미음 Simulation 프로젝트"),
    };
    let Some(picked) = app
        .dialog()
        .file()
        .set_title(title)
        .set_file_name(format!("{}.{}", safe_name(&name), ext))
        .add_filter(label, &[ext])
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let bytes = if ext == "png" {
        base64::engine::general_purpose::STANDARD.decode(contents.as_bytes()).map_err(err)?
    } else {
        contents.into_bytes()
    };
    let path = picked.into_path().map_err(err)?;
    fs::write(&path, bytes).map_err(err)?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
fn print_page(window: tauri::WebviewWindow) -> R<()> {
    window.print().map_err(err)
}

// ── 업데이트 ─────────────────────────────────────────────
// GitHub Release의 latest.json을 읽고, 서명이 맞는 패키지만 설치한다(공개 키는 tauri.conf.json).

#[derive(serde::Serialize)]
struct UpdateInfo {
    current: String,
    version: Option<String>,
    notes: Option<String>,
}

#[tauri::command]
async fn update_check(app: tauri::AppHandle) -> R<UpdateInfo> {
    use tauri_plugin_updater::UpdaterExt;
    let current = app.package_info().version.to_string();
    let found = app.updater().map_err(err)?.check().await.map_err(err)?;
    Ok(match found {
        Some(u) => UpdateInfo { current, version: Some(u.version.clone()), notes: u.body.clone() },
        None => UpdateInfo { current, version: None, notes: None },
    })
}

/// 내려받아 앱을 교체한 뒤 다시 시작한다. 진행률은 `update-progress` 이벤트로 보낸다.
#[tauri::command]
async fn update_install(app: tauri::AppHandle) -> R<()> {
    use tauri::Emitter;
    use tauri_plugin_updater::UpdaterExt;
    let update = app
        .updater()
        .map_err(err)?
        .check()
        .await
        .map_err(err)?
        .ok_or_else(|| "새 버전이 없습니다.".to_string())?;
    let handle = app.clone();
    let mut done: u64 = 0;
    update
        .download_and_install(
            move |chunk, total| {
                done += chunk as u64;
                let _ = handle.emit("update-progress", (done, total));
            },
            || {},
        )
        .await
        .map_err(err)?;
    app.restart()
}

// ── 종료 전 저장 ─────────────────────────────────────────
// 편집 내용은 멈춘 뒤 약 2초 후에 디스크에 쓴다. ⌘Q나 창 닫기로 바로 끄면 그 사이 변경이 사라지므로,
// 종료 요청을 웹뷰에 먼저 알리고(`app-quit-requested`) 저장을 마친 웹뷰가 `quit_ready`를 부르면 끈다.
// 웹뷰가 응답하지 않아도 몇 초 뒤에는 끈다.

static QUITTING: AtomicBool = AtomicBool::new(false);
const QUIT_GRACE: Duration = Duration::from_secs(8);

fn request_quit(app: &AppHandle) {
    use tauri::Emitter;
    if QUITTING.swap(true, Ordering::SeqCst) {
        return; // 이미 저장 중: 두 번째 요청은 무시하고 저장이 끝나기를 기다린다
    }
    if app.emit("app-quit-requested", ()).is_err() {
        app.exit(0);
        return;
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(QUIT_GRACE);
        handle.exit(0);
    });
}

#[tauri::command]
fn quit_ready(app: AppHandle) {
    app.exit(0);
}

/// 기본 맥 메뉴와 같되 한국어로, 종료(⌘Q)는 바로 끄는 대신 저장을 먼저 하도록 바꾼다.
/// 실행 취소·다시 실행은 시스템 항목 그대로 둔다(웹뷰가 ⌘Z를 먼저 받아 앱의 실행 취소로 간다, 실기 확인).
#[cfg(target_os = "macos")]
fn mac_menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
    let info = app.package_info();
    // 앱 파일 이름(productName)은 영어, 화면에 보이는 이름은 한국어
    let name = "루미음 Simulation";
    let about = AboutMetadata { name: Some(name.to_string()), version: Some(info.version.to_string()), ..Default::default() };
    let quit = MenuItem::with_id(app, "quit", format!("{name} 종료"), true, Some("CmdOrCtrl+Q"))?;
    let item = |id: &str, text: &str, key: Option<&str>| MenuItem::with_id(app, id, text, true, key);
    Menu::with_items(
        app,
        &[
            &Submenu::with_items(
                app,
                name,
                true,
                &[
                    &PredefinedMenuItem::about(app, Some(&format!("{name} 정보")), Some(about))?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::services(app, Some("서비스"))?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::hide(app, Some(&format!("{name} 가리기")))?,
                    &PredefinedMenuItem::hide_others(app, Some("기타 가리기"))?,
                    &PredefinedMenuItem::show_all(app, Some("모두 보기"))?,
                    &PredefinedMenuItem::separator(app)?,
                    &item("update", "업데이트 확인…", None)?,
                    &PredefinedMenuItem::separator(app)?,
                    &quit,
                ],
            )?,
            &Submenu::with_items(
                app,
                "파일",
                true,
                &[
                    &item("new", "새 프로젝트", Some("CmdOrCtrl+N"))?,
                    &item("venues", "극장에서 시작…", Some("CmdOrCtrl+Shift+N"))?,
                    &item("open", "프로젝트 파일 열기…", Some("CmdOrCtrl+O"))?,
                    &PredefinedMenuItem::separator(app)?,
                    &item("save", "저장", Some("CmdOrCtrl+S"))?,
                    &item("export", "프로젝트 파일 내보내기…", Some("CmdOrCtrl+Shift+S"))?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::close_window(app, Some("창 닫기"))?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "편집",
                true,
                &[
                    // 앱의 실행 취소(씬 편집). 입력칸에 커서가 있으면 웹뷰가 그 입력칸의 실행 취소로 돌린다
                    &item("undo", "실행 취소", Some("CmdOrCtrl+Z"))?,
                    &item("redo", "다시 실행", Some("CmdOrCtrl+Shift+Z"))?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::cut(app, Some("오려두기"))?,
                    &PredefinedMenuItem::copy(app, Some("복사하기"))?,
                    &PredefinedMenuItem::paste(app, Some("붙여넣기"))?,
                    &PredefinedMenuItem::select_all(app, Some("전체 선택"))?,
                ],
            )?,
            &Submenu::with_items(app, "보기", true, &[&PredefinedMenuItem::fullscreen(app, Some("전체 화면"))?])?,
            &Submenu::with_items(
                app,
                "윈도우",
                true,
                &[
                    &PredefinedMenuItem::minimize(app, Some("최소화"))?,
                    &PredefinedMenuItem::maximize(app, Some("확대/축소"))?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::close_window(app, Some("창 닫기"))?,
                ],
            )?,
            &Submenu::with_items(app, "도움말", true, &[&item("keys", "단축키 보기", Some("CmdOrCtrl+/"))?])?,
        ],
    )
}

/// 메뉴 막대가 없는 윈도우에서 Ctrl+O
#[tauri::command(async)]
fn open_dialog(app: AppHandle) {
    open_from_menu(&app);
}

/// 메뉴의 "프로젝트 파일 열기…": 고른 파일은 Finder에서 연 파일과 같은 길(대기 목록 → read_external)로 연다
fn open_from_menu(app: &AppHandle) {
    let handle = app.clone();
    app.dialog().file().set_title("프로젝트 파일 열기").add_filter("루미음 Simulation 프로젝트", &["onesim", "json"]).pick_file(move |picked| {
        use tauri::Emitter;
        let Some(path) = picked.and_then(|p| p.into_path().ok()) else { return };
        if let Ok(mut pending) = handle.state::<AppState>().pending.lock() {
            pending.push(path.to_string_lossy().into_owned());
        }
        let _ = handle.emit("open-file", ());
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // 단일 실행은 다른 플러그인보다 먼저 등록해야 한다. 두 번째로 실행된 앱은 파일 경로만 넘기고 바로 끝난다
    #[cfg(target_os = "windows")]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
        use tauri::Emitter;
        let paths = project_args(argv.into_iter().map(Into::into), Path::new(&cwd));
        if let Ok(mut pending) = app.state::<AppState>().pending.lock() {
            pending.extend(paths);
        }
        let _ = app.emit("open-file", ());
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
    }));
    #[cfg(target_os = "macos")]
    let builder = builder.menu(mac_menu).on_menu_event(|app, ev| {
        use tauri::Emitter;
        match ev.id().as_ref() {
            "quit" => request_quit(app),
            "open" => open_from_menu(app),
            id @ ("new" | "venues" | "save" | "export" | "undo" | "redo" | "keys" | "update") => {
                let _ = app.emit("menu", id);
            }
            _ => {}
        }
    });
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_window_state::Builder::default().build())   // 창 크기·위치 기억
        .manage(AppState::default())
        .setup(|_app| {
            #[cfg(target_os = "windows")]
            if let (Ok(cwd), Ok(mut pending)) = (std::env::current_dir(), _app.state::<AppState>().pending.lock()) {
                pending.extend(project_args(std::env::args_os(), &cwd));
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // 빨간 닫기 단추·⌘W: 창이 하나뿐이라 닫으면 앱이 끝나므로 저장부터 한다
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if !QUITTING.load(Ordering::SeqCst) {
                    api.prevent_close();
                    request_quit(window.app_handle());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_library,
            choose_library,
            reveal_library,
            list_projects,
            skipped_projects,
            read_project,
            write_project,
            write_project_split,
            put_model,
            models_present,
            delete_project,
            list_backups,
            restore_backup,
            read_external,
            take_pending,
            export_file,
            open_dialog,
            print_page,
            update_check,
            update_install,
            quit_ready,
            ndi::ndi_sources,
            ndi::ndi_connect,
            ndi::ndi_frame,
            ndi::ndi_quality,
            ndi::ndi_disconnect,
            ndi::ndi_reset,
            #[cfg(target_os = "windows")]
            ndi_shared::ndi_shared_open,
            #[cfg(target_os = "windows")]
            ndi_shared::ndi_shared_frame,
            #[cfg(target_os = "windows")]
            ndi_shared::ndi_shared_close,
            syphon::syphon_sources,
            syphon::syphon_connect
        ])
        .build(tauri::generate_context!())
        .expect("failed to start LUMIEUM Simulation")
        .run(|_app, _event| {
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if let tauri::RunEvent::Opened { urls } = _event {
                use tauri::Emitter;
                let paths: Vec<String> = urls
                    .iter()
                    .filter_map(|u| u.to_file_path().ok())
                    .map(|p| p.to_string_lossy().into_owned())
                    .collect();
                if let Ok(mut pending) = _app.state::<AppState>().pending.lock() {
                    pending.extend(paths);
                }
                let _ = _app.emit("open-file", ());
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("onesim-시험-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn names_are_safe() {
        assert_eq!(safe_name("보광: 1/2"), "보광_ 1_2");
        assert_eq!(safe_name(" . "), "프로젝트");
        assert!(is_reserved_windows_name("con") && is_reserved_windows_name("NUL.txt") && is_reserved_windows_name("lpt1"));
        assert!(!is_reserved_windows_name("console") && !is_reserved_windows_name("COM10") && !is_reserved_windows_name("공연"));
        assert_eq!(safe_name("con"), if cfg!(windows) { "_con" } else { "con" });
    }

    #[test]
    fn replaces_existing_file_in_korean_path() {
        let d = scratch("바꾸기");
        let (a, b) = (d.join(".a.tmp"), d.join("보광 극장.onesim"));
        fs::write(&a, "새것").unwrap();
        fs::write(&b, "옛것").unwrap();
        replace_file(&a, &b).unwrap();
        assert_eq!(fs::read_to_string(&b).unwrap(), "새것");
        assert!(!a.exists());
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    fn hidden_dir_is_writable() {
        let d = scratch("숨김");
        let h = d.join(".backups");
        create_hidden_dir(&h).unwrap();
        create_hidden_dir(&h).unwrap();
        fs::create_dir_all(h.join("p_1")).unwrap();
        fs::write(h.join("p_1").join("1.onesim"), "x").unwrap();
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            assert_ne!(fs::metadata(&h).unwrap().file_attributes() & 2, 0);
        }
        let _ = fs::remove_dir_all(d);
    }

    #[test]
    fn only_project_files_are_taken_from_args() {
        let d = scratch("인자");
        fs::write(d.join("서울 극장.ONESIM"), "{}").unwrap();
        fs::write(d.join("메모.txt"), "x").unwrap();
        let args = ["app.exe", "서울 극장.ONESIM", "메모.txt", "--flag", "없는 파일.onesim"].map(std::ffi::OsString::from);
        let got = project_args(args, &d);
        assert_eq!(got, vec![d.join("서울 극장.ONESIM").to_string_lossy().into_owned()]);
        let _ = fs::remove_dir_all(d);
    }
}
