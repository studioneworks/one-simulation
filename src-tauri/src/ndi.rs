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
/// 프레임 앞 머리글: [w u32][h u32][seq u32][형식 u32: 0 = RGBA, 1 = UYVY]
pub(crate) const HEAD: usize = 16;
/// UYVY_RGBA: 알파 없는 프레임은 압축을 푼 그대로의 UYVY(픽셀당 2바이트), 알파가 있으면 RGBA.
/// UYVY는 RGB 변환을 건너뛰고 웹뷰로 넘기는 양도 절반이다. RGB 변환은 GPU(아틀라스 셰이더)에서 한다.
const RECV_COLOR_UYVY_RGBA: i32 = 3;
const fn fourcc(a: u8, b: u8, c: u8, d: u8) -> i32 {
    (a as u32 | (b as u32) << 8 | (c as u32) << 16 | (d as u32) << 24) as i32
}
const FOURCC_UYVY: i32 = fourcc(b'U', b'Y', b'V', b'Y');
const FOURCC_RGBA: i32 = fourcc(b'R', b'G', b'B', b'A');
const FOURCC_RGBX: i32 = fourcc(b'R', b'G', b'B', b'X');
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
pub(crate) struct Frame {
    seq: u32,
    /// 머리글(HEAD 바이트) + RGBA. 웹뷰가 가져가면 비워진다(복사 없이 넘기려고)
    data: Vec<u8>,
}

/// 입력 하나(NDI 수신기 또는 Syphon 클라이언트). 프레임 명령(ndi_frame)은 둘 다 같이 쓴다
pub(crate) struct Receiver {
    pub(crate) stop: Arc<AtomicBool>,
    /// 수신 스레드가 끝났는지(연결 실패·오류)
    pub(crate) dead: Arc<AtomicBool>,
    pub(crate) frame: Arc<Mutex<Frame>>,
    /// 닫을 때 할 일(Syphon 클라이언트 정지)
    pub(crate) on_close: Option<Box<dyn FnOnce() + Send>>,
}

impl Receiver {
    fn close(mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(f) = self.on_close.take() {
            f();
        }
    }
}

/// 새 입력을 등록하고 id를 돌려준다(NDI·Syphon 합쳐 최대 8개)
pub(crate) fn register(r: Receiver) -> Result<u32, String> {
    let mut map = receivers().lock().map_err(|e| e.to_string())?;
    if map.len() >= 8 {
        drop(map);
        r.close();
        return Err("입력 영상은 NDI·Syphon 합쳐 최대 8개까지 열 수 있습니다.".into());
    }
    let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
    map.insert(id, r);
    Ok(id)
}

static API: OnceLock<Result<Api, String>> = OnceLock::new();
static FINDER: Mutex<Option<Finder>> = Mutex::new(None);
static RECEIVERS: OnceLock<Mutex<HashMap<u32, Receiver>>> = OnceLock::new();
static NEXT_ID: AtomicU32 = AtomicU32::new(1);

fn receivers() -> &'static Mutex<HashMap<u32, Receiver>> {
    RECEIVERS.get_or_init(|| Mutex::new(HashMap::new()))
}

#[cfg(not(target_os = "windows"))]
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

/// 윈도우: NDI Runtime·NDI Tools 설치 프로그램이 남긴 환경 변수와 기본 설치 폴더에서만 찾는다.
/// 이름만으로 찾으면 현재 폴더에 놓인 엉뚱한 DLL이 실행될 수 있어 항상 전체 경로로 연다.
/// 환경 변수는 앱을 다시 켜야 보이므로, 방금 설치한 경우를 위해 기본 폴더도 직접 본다.
#[cfg(target_os = "windows")]
fn candidates() -> Vec<String> {
    use std::path::{Path, PathBuf};
    const DLL: &str = "Processing.NDI.Lib.x64.dll";
    let mut v: Vec<PathBuf> = Vec::new();
    for key in ["NDI_RUNTIME_DIR_V6", "NDI_RUNTIME_DIR_V5", "NDI_RUNTIME_DIR_V4"] {
        if let Some(dir) = std::env::var_os(key) {
            v.push(Path::new(&dir).join(DLL));
        }
    }
    let base = std::env::var_os("ProgramFiles").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(r"C:\Program Files")).join("NDI");
    // 예: NDI\NDI 6 Runtime\v6, NDI\NDI 6 Tools\Runtime, NDI\NDI 6 SDK\Bin\x64. 버전이 높은 폴더부터, 세 단계까지만 본다
    let mut level = vec![base];
    for _ in 0..4 {
        let mut next: Vec<PathBuf> = Vec::new();
        for dir in &level {
            let f = dir.join(DLL);
            if f.is_file() {
                v.push(f);
            }
            if let Ok(rd) = std::fs::read_dir(dir) {
                next.extend(rd.flatten().filter(|e| e.file_type().map(|t| t.is_dir()).unwrap_or(false)).map(|e| e.path()).take(64));
            }
        }
        next.sort();
        next.reverse();
        level = next;
    }
    v.retain(|p| p.is_absolute());
    let mut seen = std::collections::HashSet::new();
    v.into_iter().filter(|p| seen.insert(p.clone())).map(|p| p.to_string_lossy().into_owned()).collect()
}

#[cfg(target_os = "windows")]
unsafe fn open_library(path: &str) -> Result<Library, libloading::Error> {
    // 딸린 DLL은 그 DLL이 있는 폴더와 시스템 폴더에서만 찾는다
    use libloading::os::windows::{Library as Win, LOAD_LIBRARY_SEARCH_DEFAULT_DIRS, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR};
    Win::load_with_flags(path, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_DEFAULT_DIRS).map(Library::from)
}

#[cfg(not(target_os = "windows"))]
unsafe fn open_library(path: &str) -> Result<Library, libloading::Error> {
    Library::new(path)
}

#[cfg(target_os = "windows")]
const GET_RUNTIME: &str = "NDI 런타임을 찾지 못했습니다. NDI Tools(https://ndi.video/tools) 또는 NDI Runtime(https://ndi.link/NDIRedistV6)을 설치한 뒤 앱을 완전히 종료했다가 다시 열어 주세요.";
#[cfg(not(target_os = "windows"))]
const GET_RUNTIME: &str = "NDI 런타임을 찾지 못했습니다. NDI Tools와 NDI Runtime(https://ndi.link/NDIRedistV6Apple)을 설치한 뒤 앱을 완전히 종료했다가 다시 열어 주세요.";

fn load() -> Result<Api, String> {
    // 파일은 있는데 열리지 않았을 때 원인을 보여 주려고 마지막 오류를 남긴다
    let mut last_err: Option<String> = None;
    for path in candidates() {
        let lib = match unsafe { open_library(&path) } {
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
        None => Err(GET_RUNTIME.into()),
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

/// 웹뷰로 넘기는 픽셀 형식(머리글 네 번째 값). 셰이더가 RGB로 바꾼다.
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Fmt {
    Rgba = 0,
    Uyvy = 1,
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    Bgra = 2,
}

/// 프레임을 MAX_W×MAX_H 안으로 줄여 머리글과 함께 담는다. `flip`이면 위아래를 뒤집는다(위에서부터 저장된
/// NDI 프레임 → 텍스처 좌표계). Syphon(IOSurface)은 이미 아래에서부터 저장돼 있어 뒤집지 않는다.
/// 줄일 때는 가장 가까운 픽셀을 고른다(정수 배로만 줄이면 1920×1200을 1080 안에 넣을 때 960×600이 되어 버린다).
/// UYVY는 두 픽셀(U Y0 V Y1) 묶음 단위로 고른다. 알파는 버린다(255).
pub(crate) fn pack(src: &[u8], w: usize, h: usize, stride: usize, fmt: Fmt, flip: bool) -> Option<Vec<u8>> {
    let yuv = fmt == Fmt::Uyvy;
    let bpp = if yuv { 2 } else { 4 };
    if w == 0 || h == 0 || w > 16384 || h > 16384 || stride < w * bpp || stride > w * 8 || (yuv && w < 2) || src.len() < stride * (h - 1) + w * bpp {
        return None;
    }
    let (mw, mh) = (MAX_W.load(Ordering::Relaxed).max(16), MAX_H.load(Ordering::Relaxed).max(16));
    let scale = (mw as f64 / w as f64).min(mh as f64 / h as f64).min(1.0);
    let mut ow = ((w as f64 * scale).round() as usize).clamp(1, w);
    if yuv {
        ow = (ow & !1).max(2);
    }
    let oh = ((h as f64 * scale).round() as usize).clamp(1, h);
    let row_bytes = ow * bpp;
    let mut out = vec![0u8; HEAD + row_bytes * oh];
    out[0..4].copy_from_slice(&(ow as u32).to_le_bytes());
    out[4..8].copy_from_slice(&(oh as u32).to_le_bytes());
    out[12..16].copy_from_slice(&(fmt as u32).to_le_bytes());
    let body = &mut out[HEAD..];
    let rows = |oy: usize| {
        let r = if flip { oh - 1 - oy } else { oy };
        r * row_bytes..(r + 1) * row_bytes
    };
    if ow == w {
        for oy in 0..oh {
            let sy = oy * h / oh;
            body[rows(oy)].copy_from_slice(&src[sy * stride..sy * stride + w * bpp]);
        }
        if !yuv {
            for px in body.chunks_exact_mut(4) {
                px[3] = 255;
            }
        }
    } else if yuv {
        // 묶음(4바이트 = 2픽셀) 단위로 가장 가까운 묶음을 고른다
        let xs: Vec<usize> = (0..ow / 2).map(|m| ((2 * m * w / ow) / 2).min(w / 2 - 1) * 4).collect();
        for oy in 0..oh {
            let sy = oy * h / oh;
            let row = &src[sy * stride..];
            let dst = &mut body[rows(oy)];
            for (m, &s) in xs.iter().enumerate() {
                dst[m * 4..m * 4 + 4].copy_from_slice(&row[s..s + 4]);
            }
        }
    } else {
        let xs: Vec<usize> = (0..ow).map(|ox| (ox * w / ow) * 4).collect();
        for oy in 0..oh {
            let sy = oy * h / oh;
            let row = &src[sy * stride..];
            let dst = &mut body[rows(oy)];
            for (ox, &s) in xs.iter().enumerate() {
                dst[ox * 4..ox * 4 + 3].copy_from_slice(&row[s..s + 3]);
                dst[ox * 4 + 3] = 255;
            }
        }
    }
    Some(out)
}

/// 새 프레임을 최신 한 장으로 넣는다(가져가지 않은 이전 프레임은 버린다)
pub(crate) fn put(frame: &Mutex<Frame>, out: Vec<u8>) {
    if let Ok(mut f) = frame.lock() {
        f.seq = f.seq.wrapping_add(1).max(1);
        f.data = out;
    }
}

unsafe fn store(frame: &Mutex<Frame>, v: &VideoFrameV2) {
    let fmt = match v.fourcc {
        FOURCC_UYVY => Fmt::Uyvy,
        FOURCC_RGBA | FOURCC_RGBX => Fmt::Rgba,
        _ => return,
    };
    if v.p_data.is_null() || v.xres <= 0 || v.yres <= 0 || v.line_stride_in_bytes <= 0 || v.xres > 16384 || v.yres > 16384 {
        return;
    }
    let (w, h, stride) = (v.xres as usize, v.yres as usize, v.line_stride_in_bytes as usize);
    let src = std::slice::from_raw_parts(v.p_data, stride * h);
    if let Some(out) = pack(src, w, h, stride, fmt, true) {
        put(frame, out);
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
    if receivers().lock().map_err(|e| e.to_string())?.len() >= 8 {
        return Err("입력 영상은 NDI·Syphon 합쳐 최대 8개까지 열 수 있습니다.".into());
    }
    let stop = Arc::new(AtomicBool::new(false));
    let frame = Arc::new(Mutex::new(Frame::default()));
    let dead = Arc::new(AtomicBool::new(false));
    let (stop2, frame2, dead2) = (stop.clone(), frame.clone(), dead.clone());
    thread::Builder::new()
        .name("ndi-recv".into())
        .spawn(move || unsafe {
            let recv_name = CString::new("LUMIEUM Simulation").unwrap();
            let cfg = RecvCreateV3 {
                source_to_connect_to: Source { p_ndi_name: cname.as_ptr(), p_url_address: std::ptr::null() },
                color_format: RECV_COLOR_UYVY_RGBA,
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
    register(Receiver { stop, dead, frame, on_close: None })
}

/// 입력 화질: 웹뷰로 넘기는 프레임의 최대 가로·세로
#[tauri::command(async)]
pub fn ndi_quality(max_w: u32, max_h: Option<u32>) {
    MAX_W.store((max_w as usize).clamp(320, 7680), Ordering::Relaxed);
    MAX_H.store((max_h.unwrap_or(max_w * 9 / 16) as usize).clamp(180, 7680), Ordering::Relaxed);
}

/// 최신 프레임(NDI·Syphon 공통): [w u32][h u32][seq u32][형식 u32] + 픽셀(RGBA·UYVY·BGRA). `since`와 같은 프레임이면(또는 이미 가져갔으면) 헤더만(w = 0) 돌려준다.
/// 작업 스레드에서 돌고(async), 프레임은 복사하지 않고 넘긴다.
#[tauri::command(async)]
pub fn ndi_frame(id: u32, since: u32) -> Result<tauri::ipc::Response, String> {
    let frame = {
        let mut map = receivers().lock().map_err(|e| e.to_string())?;
        if map.get(&id).map(|r| r.dead.load(Ordering::Relaxed)).unwrap_or(false) {
            if let Some(r) = map.remove(&id) {
                drop(map);
                r.close();
            }
            return Err("closed".into());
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

/// 윈도우 공유 버퍼용: 열려 있는 입력의 프레임 자리. 끊긴 입력은 정리하고 "closed"(ndi_frame과 같은 규칙)
#[cfg(any(target_os = "windows", test))]
pub(crate) fn frame_of(id: u32) -> Result<Arc<Mutex<Frame>>, String> {
    let mut map = receivers().lock().map_err(|e| e.to_string())?;
    if map.get(&id).map(|r| r.dead.load(Ordering::Relaxed)).unwrap_or(false) {
        if let Some(r) = map.remove(&id) {
            drop(map);
            r.close();
        }
        return Err("closed".into());
    }
    Ok(map.get(&id).ok_or("closed")?.frame.clone())
}

/// 윈도우 공유 버퍼용: 픽셀이 `room` 바이트 안에 들어가는 새 프레임이면 가져간다(Ok: 번호, 머리글 포함 데이터).
/// 새 프레임이 없으면 Err((번호, 0)), 자리가 모자라면 프레임을 그대로 두고 Err((번호, 필요한 바이트)).
#[cfg(any(target_os = "windows", test))]
#[allow(clippy::type_complexity)]
pub(crate) fn take_newer(frame: &Mutex<Frame>, since: u32, room: usize) -> Result<Result<(u32, Vec<u8>), (u32, usize)>, String> {
    let mut f = frame.lock().map_err(|e| e.to_string())?;
    if f.seq == since || f.seq == 0 || f.data.len() <= HEAD {
        return Ok(Err((f.seq, 0)));
    }
    let need = f.data.len() - HEAD;
    if need > room {
        return Ok(Err((f.seq, need)));
    }
    Ok(Ok((f.seq, std::mem::take(&mut f.data))))
}

#[tauri::command(async)]
pub fn ndi_disconnect(id: u32) -> Result<(), String> {
    let r = receivers().lock().map_err(|e| e.to_string())?.remove(&id);
    if let Some(r) = r {
        r.close();
    }
    Ok(())
}

/// 열려 있는 수신기를 모두 닫는다(웹뷰가 새로 고쳐졌을 때)
#[tauri::command(async)]
pub fn ndi_reset() -> Result<(), String> {
    let all: Vec<Receiver> = receivers().lock().map_err(|e| e.to_string())?.drain().map(|(_, r)| r).collect();
    for r in all {
        r.close();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frame_is_kept_until_it_fits() {
        let f = Mutex::new(Frame::default());
        assert_eq!(take_newer(&f, 0, 100).unwrap(), Err((0, 0)));
        put(&f, vec![7; HEAD + 50]);
        assert_eq!(take_newer(&f, 0, 49).unwrap(), Err((1, 50)));   // 자리가 모자라면 그대로 남는다
        assert_eq!(take_newer(&f, 1, 50).unwrap(), Err((1, 0)));    // 이미 본 프레임
        assert_eq!(take_newer(&f, 0, 50).unwrap(), Ok((1, vec![7; HEAD + 50])));
        assert_eq!(take_newer(&f, 0, 50).unwrap(), Err((1, 0)));    // 한 번만 가져간다
        assert!(frame_of(u32::MAX).is_err());
    }

    /// 시험용 가짜 런타임(scripts/windows/fake-ndi.rs)이 있을 때만 돌린다: cargo test -- --ignored
    #[test]
    #[ignore]
    fn receives_frames_from_fake_runtime() {
        let names = tauri::async_runtime::block_on(ndi_sources()).unwrap();
        assert_eq!(names, vec!["TEST-PC (시험 영상)".to_string()]);
        let id = ndi_connect(names[0].clone()).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(400));
        let map = receivers().lock().unwrap();
        let r = map.get(&id).unwrap();
        assert!(!r.dead.load(Ordering::Relaxed));
        let f = r.frame.lock().unwrap();
        assert!(f.seq > 3, "seq {}", f.seq);
        assert_eq!(f.data.len(), HEAD + 1920 * 1080 * 2);
        assert_eq!(u32::from_le_bytes(f.data[12..16].try_into().unwrap()), Fmt::Uyvy as u32);
        drop(f);
        drop(map);
        ndi_disconnect(id).unwrap();
        assert!(receivers().lock().unwrap().is_empty());
    }
}
