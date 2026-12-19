//! NDI 수신(실험적). NDI 런타임(libndi)은 앱에 넣지 않고, 사용자가 설치한 것을 실행 중에 불러온다.
//! 받은 프레임은 RGBA로 줄여(최대 MAX_W×MAX_H, 기본 1920×1080 안에 맞춤) 최신 한 장만 들고 있다가 웹뷰가 가져간다.
//! 프레임 명령은 메인 스레드가 아니라 작업 스레드에서 돈다(메인 스레드는 마우스·키보드 입력을 받아야 한다).

use std::{
    collections::HashMap,
    ffi::{c_char, c_void, CStr, CString},
    sync::{
        atomic::{AtomicBool, AtomicU32, Ordering},
        Arc, Mutex, OnceLock,
    },
    thread,
};

use libloading::Library;

/// 웹뷰로 넘기는 프레임의 최대 크기(입력 화질 설정). 넘는 소스는 비율을 지키며 이 안에 들어가게 줄인다.
static MAX_W: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(1920);
static MAX_H: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(1080);
/// 프레임 앞 머리글: [w u32][h u32][seq u32]
const HEAD: usize = 12;
const RECV_COLOR_RGBX_RGBA: i32 = 2;
const RECV_BANDWIDTH_HIGHEST: i32 = 100;
const FRAME_TYPE_VIDEO: i32 = 1;
const FRAME_TYPE_ERROR: i32 = 4;

#[repr(C)]
#[derive(Clone, Copy)]
struct Source {
    p_ndi_name: *const c_char,
    p_url_address: *const c_char,
}

#[repr(C)]
struct FindCreate {
    show_local_sources: bool,
    p_groups: *const c_char,
    p_extra_ips: *const c_char,
}

#[repr(C)]
struct RecvCreateV3 {
    source_to_connect_to: Source,
    color_format: i32,
    bandwidth: i32,
    allow_video_fields: bool,
    p_ndi_recv_name: *const c_char,
}

#[repr(C)]
struct VideoFrameV2 {
    xres: i32,
    yres: i32,
    fourcc: i32,
    frame_rate_n: i32,
    frame_rate_d: i32,
    picture_aspect_ratio: f32,
    frame_format_type: i32,
    timecode: i64,
    p_data: *mut u8,
    line_stride_in_bytes: i32,
    p_metadata: *const c_char,
    timestamp: i64,
}

struct Api {
    _lib: Library,
    find_create: unsafe extern "C" fn(*const FindCreate) -> *mut c_void,
    find_wait: unsafe extern "C" fn(*mut c_void, u32) -> bool,
    find_sources: unsafe extern "C" fn(*mut c_void, *mut u32) -> *const Source,
    recv_create: unsafe extern "C" fn(*const RecvCreateV3) -> *mut c_void,
    recv_capture: unsafe extern "C" fn(*mut c_void, *mut VideoFrameV2, *mut c_void, *mut c_void, u32) -> i32,
    recv_free_video: unsafe extern "C" fn(*mut c_void, *const VideoFrameV2),
    recv_destroy: unsafe extern "C" fn(*mut c_void),
}
unsafe impl Send for Api {}
unsafe impl Sync for Api {}

struct Finder(*mut c_void);
unsafe impl Send for Finder {}

#[derive(Default)]
struct Frame {
    seq: u32,
    /// 머리글(HEAD 바이트) + RGBA. 웹뷰가 가져가면 비워진다(복사 없이 넘기려고)
    data: Vec<u8>,
}

struct Receiver {
    stop: Arc<AtomicBool>,
    /// 수신 스레드가 끝났는지(연결 실패·오류)
    dead: Arc<AtomicBool>,
    frame: Arc<Mutex<Frame>>,
}

static API: OnceLock<Result<Api, String>> = OnceLock::new();
static FINDER: Mutex<Option<Finder>> = Mutex::new(None);
static RECEIVERS: OnceLock<Mutex<HashMap<u32, Receiver>>> = OnceLock::new();
static NEXT_ID: AtomicU32 = AtomicU32::new(1);

fn receivers() -> &'static Mutex<HashMap<u32, Receiver>> {
    RECEIVERS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn candidates() -> Vec<String> {
    let mut v = Vec::new();
    for key in ["NDI_RUNTIME_DIR_V6", "NDI_RUNTIME_DIR_V5", "NDI_RUNTIME_DIR_V4"] {
        if let Ok(dir) = std::env::var(key) {
            v.push(format!("{dir}/libndi.dylib"));
        }
    }
    for p in [
        // NDI Runtime(libNDI_for_Mac.pkg)·Homebrew libndi가 까는 곳
        "/usr/local/lib/libndi.dylib",
        "/Library/NDI SDK for Apple/lib/macOS/libndi.dylib",
        "/Library/NDI Advanced SDK for Apple/lib/macOS/libndi_advanced.dylib",
        "/opt/homebrew/lib/libndi.dylib",
    ] {
        v.push(p.to_string());
    }
    // 버전이 붙은 이름(libndi.6.dylib 등)만 있는 경우
    if let Ok(rd) = std::fs::read_dir("/usr/local/lib") {
        let mut found: Vec<String> = rd
            .flatten()
            .map(|e| e.path())
            .filter(|p| {
                let n = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
                n.starts_with("libndi") && n.ends_with(".dylib") && !n.contains("advanced")
            })
            .map(|p| p.to_string_lossy().into_owned())
            .collect();
        found.sort();
        found.reverse();
        v.extend(found);
    }
    // 런타임 없이 NDI Tools 앱만 깔린 경우: 앱 안에 든 라이브러리
    for dir in ["/Applications", "/Applications/NDI Tools", "/Applications/NDI"] {
        let Ok(rd) = std::fs::read_dir(dir) else { continue };
        for e in rd.flatten() {
            let app = e.path();
            let name = app.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
            if !(name.starts_with("NDI") && name.ends_with(".app")) {
                continue;
            }
            for sub in ["Contents/Frameworks", "Contents/MacOS", "Contents/Resources"] {
                let Ok(fr) = std::fs::read_dir(app.join(sub)) else { continue };
                for f in fr.flatten() {
                    let n = f.file_name().to_string_lossy().into_owned();
                    if n.starts_with("libndi") && n.ends_with(".dylib") {
                        v.push(f.path().to_string_lossy().into_owned());
                    }
                }
            }
        }
    }
    v.push("libndi.dylib".into());
    v.dedup();
    v
}

fn load() -> Result<Api, String> {
    // 파일은 있는데 열리지 않았을 때 원인을 보여 주려고 마지막 오류를 남긴다
    let mut last_err: Option<String> = None;
    for path in candidates() {
        let lib = match unsafe { Library::new(&path) } {
            Ok(lib) => lib,
            Err(e) => {
                if std::path::Path::new(&path).exists() {
                    last_err = Some(format!("{path}: {e}"));
                }
                continue;
            }
        };
        unsafe {
            macro_rules! sym {
                ($name:literal) => {
                    *lib.get($name).map_err(|e| e.to_string())?
                };
            }
            let init: unsafe extern "C" fn() -> bool = sym!(b"NDIlib_initialize\0");
            if !init() {
                return Err("NDI를 초기화하지 못했습니다(지원하지 않는 CPU).".into());
            }
            return Ok(Api {
                find_create: sym!(b"NDIlib_find_create_v2\0"),
                find_wait: sym!(b"NDIlib_find_wait_for_sources\0"),
                find_sources: sym!(b"NDIlib_find_get_current_sources\0"),
                recv_create: sym!(b"NDIlib_recv_create_v3\0"),
                recv_capture: sym!(b"NDIlib_recv_capture_v2\0"),
                recv_free_video: sym!(b"NDIlib_recv_free_video_v2\0"),
                recv_destroy: sym!(b"NDIlib_recv_destroy\0"),
                _lib: lib,
            });
        }
    }
    match last_err {
        Some(e) => Err(format!("NDI 런타임을 열지 못했습니다({e}). NDI Runtime을 다시 설치한 뒤 앱을 다시 열어 주세요.")),
        None => Err("NDI 런타임을 찾지 못했습니다. NDI Tools와 NDI Runtime(https://ndi.link/NDIRedistV6Apple)을 설치한 뒤 앱을 완전히 종료했다가 다시 열어 주세요.".into()),
    }
}

fn api() -> Result<&'static Api, String> {
    API.get_or_init(load).as_ref().map_err(|e| e.clone())
}

/// 네트워크에서 보이는 NDI 소스 이름 목록
#[tauri::command]
pub async fn ndi_sources() -> Result<Vec<String>, String> {
    let api = api()?;
    let mut guard = FINDER.lock().map_err(|e| e.to_string())?;
    let first = guard.is_none();
    if first {
        let cfg = FindCreate { show_local_sources: true, p_groups: std::ptr::null(), p_extra_ips: std::ptr::null() };
        let inst = unsafe { (api.find_create)(&cfg) };
        if inst.is_null() {
            return Err("NDI 검색을 시작하지 못했습니다.".into());
        }
        *guard = Some(Finder(inst));
    }
    let inst = guard.as_ref().map(|f| f.0).unwrap();
    let mut names = Vec::new();
    unsafe {
        (api.find_wait)(inst, if first { 1500 } else { 300 });
        let mut n: u32 = 0;
        let list = (api.find_sources)(inst, &mut n);
        if !list.is_null() {
            for i in 0..n.min(64) as usize {
                let s = *list.add(i);
                if !s.p_ndi_name.is_null() {
                    names.push(CStr::from_ptr(s.p_ndi_name).to_string_lossy().into_owned());
                }
            }
        }
    }
    names.sort();
    Ok(names)
}

/// RGBA 프레임을 MAX_W×MAX_H 안으로 줄이면서 위아래를 뒤집어(텍스처 좌표계) 담는다.
/// 줄일 때는 가장 가까운 픽셀을 고른다(정수 배로만 줄이면 1920×1200을 1080 안에 넣을 때 960×600이 되어 버린다).
unsafe fn store(frame: &Mutex<Frame>, v: &VideoFrameV2) {
    let (w, h, stride) = (v.xres as usize, v.yres as usize, v.line_stride_in_bytes as usize);
    if v.p_data.is_null() || v.xres <= 0 || v.yres <= 0 || v.line_stride_in_bytes <= 0 || w > 16384 || h > 16384 || stride < w * 4 || stride > w * 8 {
        return;
    }
    let (mw, mh) = (MAX_W.load(Ordering::Relaxed).max(16), MAX_H.load(Ordering::Relaxed).max(16));
    let scale = (mw as f64 / w as f64).min(mh as f64 / h as f64).min(1.0);
    let (ow, oh) = (((w as f64 * scale).round() as usize).clamp(1, w), ((h as f64 * scale).round() as usize).clamp(1, h));
    let src = std::slice::from_raw_parts(v.p_data, stride * h);
    let mut out = vec![0u8; HEAD + ow * oh * 4];
    out[0..4].copy_from_slice(&(ow as u32).to_le_bytes());
    out[4..8].copy_from_slice(&(oh as u32).to_le_bytes());
    let body = &mut out[HEAD..];
    if ow == w {
        for oy in 0..oh {
            let sy = oy * h / oh;
            body[(oh - 1 - oy) * ow * 4..(oh - oy) * ow * 4].copy_from_slice(&src[sy * stride..sy * stride + w * 4]);
        }
        for px in body.chunks_exact_mut(4) {
            px[3] = 255;
        }
    } else {
        let xs: Vec<usize> = (0..ow).map(|ox| (ox * w / ow) * 4).collect();
        for oy in 0..oh {
            let sy = oy * h / oh;
            let row = &src[sy * stride..];
            let dst = &mut body[(oh - 1 - oy) * ow * 4..(oh - oy) * ow * 4];
            for (ox, &s) in xs.iter().enumerate() {
                dst[ox * 4..ox * 4 + 3].copy_from_slice(&row[s..s + 3]);
                dst[ox * 4 + 3] = 255;
            }
        }
    }
    if let Ok(mut f) = frame.lock() {
        f.seq = f.seq.wrapping_add(1).max(1);
        f.data = out;
    }
}

/// 소스에 연결하고 수신 스레드를 띄운다. 반환값은 수신기 id
#[tauri::command(async)]
pub fn ndi_connect(name: String) -> Result<u32, String> {
    let api = api()?;
    if name.len() > 256 {
        return Err("bad source name".into());
    }
    let cname = CString::new(name).map_err(|e| e.to_string())?;
    let mut map = receivers().lock().map_err(|e| e.to_string())?;
    if map.len() >= 8 {
        return Err("NDI 입력은 최대 8개까지 열 수 있습니다.".into());
    }
    let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
    let stop = Arc::new(AtomicBool::new(false));
    let frame = Arc::new(Mutex::new(Frame::default()));
    let dead = Arc::new(AtomicBool::new(false));
    let (stop2, frame2, dead2) = (stop.clone(), frame.clone(), dead.clone());
    thread::Builder::new()
        .name(format!("ndi-recv-{id}"))
        .spawn(move || unsafe {
            let recv_name = CString::new("One Simulation").unwrap();
            let cfg = RecvCreateV3 {
                source_to_connect_to: Source { p_ndi_name: cname.as_ptr(), p_url_address: std::ptr::null() },
                color_format: RECV_COLOR_RGBX_RGBA,
                bandwidth: RECV_BANDWIDTH_HIGHEST,
                allow_video_fields: false,
                p_ndi_recv_name: recv_name.as_ptr(),
            };
            let inst = (api.recv_create)(&cfg);
            if inst.is_null() {
                dead2.store(true, Ordering::Relaxed);
                return;
            }
            while !stop2.load(Ordering::Relaxed) {
                let mut v: VideoFrameV2 = std::mem::zeroed();
                match (api.recv_capture)(inst, &mut v, std::ptr::null_mut(), std::ptr::null_mut(), 500) {
                    FRAME_TYPE_VIDEO => {
                        store(&frame2, &v);
                        (api.recv_free_video)(inst, &v);
                    }
                    FRAME_TYPE_ERROR => break,
                    _ => {}
                }
            }
            (api.recv_destroy)(inst);
            dead2.store(true, Ordering::Relaxed);
        })
        .map_err(|e| e.to_string())?;
    map.insert(id, Receiver { stop, dead, frame });
    Ok(id)
}

/// 최신 프레임: [w u32][h u32][seq u32] + RGBA. `since`와 같은 프레임이면 헤더만(w = 0) 돌려준다.
#[tauri::command(async)]
pub fn ndi_quality(max_w: u32, max_h: Option<u32>) {
    MAX_W.store((max_w as usize).clamp(320, 7680), Ordering::Relaxed);
    MAX_H.store((max_h.unwrap_or(max_w * 9 / 16) as usize).clamp(180, 7680), Ordering::Relaxed);
}

/// 최신 프레임: [w u32][h u32][seq u32] + RGBA. `since`와 같은 프레임이면(또는 이미 가져갔으면) 헤더만(w = 0) 돌려준다.
/// 작업 스레드에서 돌고(async), 프레임은 복사하지 않고 넘긴다.
#[tauri::command(async)]
pub fn ndi_frame(id: u32, since: u32) -> Result<tauri::ipc::Response, String> {
    let frame = {
        let mut map = receivers().lock().map_err(|e| e.to_string())?;
        if map.get(&id).map(|r| r.dead.load(Ordering::Relaxed)).unwrap_or(false) {
            map.remove(&id);
        }
        map.get(&id).ok_or("closed")?.frame.clone()
    };
    let mut f = frame.lock().map_err(|e| e.to_string())?;
    let seq = f.seq;
    let mut out = if seq != since && seq != 0 && f.data.len() > HEAD { std::mem::take(&mut f.data) } else { vec![0u8; HEAD] };
    drop(f);
    out[8..12].copy_from_slice(&seq.to_le_bytes());
    Ok(tauri::ipc::Response::new(out))
}

#[tauri::command(async)]
pub fn ndi_disconnect(id: u32) -> Result<(), String> {
    if let Some(r) = receivers().lock().map_err(|e| e.to_string())?.remove(&id) {
        r.stop.store(true, Ordering::Relaxed);
    }
    Ok(())
}

/// 열려 있는 수신기를 모두 닫는다(웹뷰가 새로 고쳐졌을 때)
#[tauri::command(async)]
pub fn ndi_reset() -> Result<(), String> {
    for (_, r) in receivers().lock().map_err(|e| e.to_string())?.drain() {
        r.stop.store(true, Ordering::Relaxed);
    }
    Ok(())
}
