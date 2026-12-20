//! One Simulation 데스크톱 셸.
//! 프로젝트는 사용자가 고른 폴더(기본: 문서/One Simulation)에 `.onesim` 파일로 둔다.
//! 웹뷰에는 파일 시스템 권한을 주지 않고, 아래 명령으로만 그 폴더를 읽고 쓴다.

mod ndi;
mod syphon;

use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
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
    if s.is_empty() { "프로젝트".into() } else { s }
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

#[tauri::command]
fn list_projects(app: AppHandle, state: State<AppState>) -> R<Vec<Entry>> {
    let dir = library_dir(&app)?;
    let mut out: Vec<Entry> = Vec::new();
    let mut map: HashMap<String, PathBuf> = HashMap::new();
    for item in fs::read_dir(&dir).map_err(err)?.flatten() {
        let path = item.path();
        if !is_project_file(&path) {
            continue;
        }
        let Ok(text) = read_limited(&path) else { continue };
        let Some((v, id)) = project_id_of(&text) else { continue };
        if map.contains_key(&id) {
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
    if fs::create_dir_all(&bdir).is_err() {
        return;
    }
    let _ = fs::copy(current, bdir.join(format!("{now}.onesim")));
    for old in backups_of(dir, id).into_iter().skip(BACKUP_KEEP) {
        let _ = fs::remove_file(old.0);
    }
}

fn write_into_library(app: &AppHandle, state: &State<AppState>, id: &str, name: &str, contents: &str, force_backup: bool) -> R<String> {
    if !valid_id(id) {
        return Err("bad id".into());
    }
    if contents.len() as u64 > MAX_FILE_BYTES {
        return Err("file too large".into());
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
    fs::write(&tmp, contents).map_err(err)?;
    fs::rename(&tmp, &target).map_err(err)?;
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

#[tauri::command]
fn delete_project(app: AppHandle, state: State<AppState>, id: String) -> R<()> {
    let dir = library_dir(&app)?;
    let Some(path) = state.files.lock().map_err(err)?.remove(&id) else { return Ok(()) };
    // 바로 지우지 않고 라이브러리 안의 .trash 폴더로 옮긴다
    let trash = dir.join(".trash");
    fs::create_dir_all(&trash).map_err(err)?;
    let name = path.file_stem().map(|f| f.to_string_lossy().into_owned()).unwrap_or_else(|| id.clone());
    fs::rename(&path, trash.join(format!("{name} {}.onesim", now_secs()))).map_err(err)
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
        _ => ("onesim", "프로젝트 내보내기", "One Simulation 프로젝트"),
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            get_library,
            choose_library,
            reveal_library,
            list_projects,
            read_project,
            write_project,
            delete_project,
            list_backups,
            restore_backup,
            read_external,
            take_pending,
            export_file,
            print_page,
            update_check,
            update_install,
            ndi::ndi_sources,
            ndi::ndi_connect,
            ndi::ndi_frame,
            ndi::ndi_quality,
            ndi::ndi_disconnect,
            ndi::ndi_reset,
            syphon::syphon_sources,
            syphon::syphon_connect
        ])
        .build(tauri::generate_context!())
        .expect("failed to start One Simulation")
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
