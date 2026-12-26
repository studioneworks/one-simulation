//! Syphon 입력(맥 전용, 실험적). 같은 맥의 다른 앱(Resolume, MadMapper, Millumin, 애프터 이펙트 + Syphon 플러그인 등)이
//! 내보내는 화면을 받는다. Syphon.framework는 앱 안(Contents/Frameworks)에 넣어 두고 실행 중에 불러온다(native/syphon_shim.m).
//! 받은 프레임은 NDI와 같은 줄이기·보관 경로를 거쳐 같은 프레임 명령(ndi_frame)으로 웹뷰가 가져간다.

#[cfg(target_os = "macos")]
mod mac {
    use crate::ndi::{pack, put, register, Fmt, Frame, Receiver};
    use std::ffi::{c_char, c_void, CStr, CString};
    use std::sync::{atomic::AtomicBool, Arc, Mutex};

    type Cb = unsafe extern "C" fn(ctx: *mut c_void, data: *const u8, w: usize, h: usize, stride: usize);
    extern "C" {
        fn onesim_syphon_load() -> i32;
        fn onesim_syphon_error() -> *const c_char;
        fn onesim_syphon_list() -> *mut c_char;
        fn onesim_syphon_free(s: *mut c_char);
        fn onesim_syphon_connect(uuid: *const c_char, ctx: *mut c_void, cb: Cb) -> *mut c_void;
        fn onesim_syphon_disconnect(handle: *mut c_void);
    }

    fn last_error() -> String {
        unsafe { CStr::from_ptr(onesim_syphon_error()).to_string_lossy().into_owned() }
    }

    struct Ctx {
        frame: Arc<Mutex<Frame>>,
        stop: Arc<AtomicBool>,
    }

    /// Syphon 작업 큐에서 불린다. IOSurface가 잠겨 있는 동안 줄여서 복사한다
    unsafe extern "C" fn on_frame(ctx: *mut c_void, data: *const u8, w: usize, h: usize, stride: usize) {
        let ctx = &*(ctx as *const Ctx);
        if ctx.stop.load(std::sync::atomic::Ordering::Relaxed) || data.is_null() || h == 0 || stride == 0 {
            return;
        }
        let src = std::slice::from_raw_parts(data, stride * h);
        if let Some(out) = pack(src, w, h, stride, Fmt::Bgra, false) {   // 아래에서부터 저장된 면이라 그대로
            put(&ctx.frame, out);
        }
    }

    struct Handle(*mut c_void);
    unsafe impl Send for Handle {}

    pub fn sources() -> Result<Vec<(String, String)>, String> {
        unsafe {
            if onesim_syphon_load() == 0 {
                return Err(last_error());
            }
            let p = onesim_syphon_list();
            if p.is_null() {
                return Err(last_error());
            }
            let json = CStr::from_ptr(p).to_string_lossy().into_owned();
            onesim_syphon_free(p);
            let list: Vec<serde_json::Value> = serde_json::from_str(&json).map_err(|e| e.to_string())?;
            let mut out: Vec<(String, String)> = list
                .iter()
                .filter_map(|v| {
                    let id = v["id"].as_str()?.to_string();
                    let (name, app) = (v["name"].as_str().unwrap_or(""), v["app"].as_str().unwrap_or(""));
                    let label = match (app.is_empty(), name.is_empty()) {
                        (false, false) => format!("{app} · {name}"),
                        (false, true) => app.to_string(),
                        (true, false) => name.to_string(),
                        _ => "이름 없는 서버".to_string(),
                    };
                    Some((id, label))
                })
                .collect();
            out.sort_by(|a, b| a.1.cmp(&b.1));
            Ok(out)
        }
    }

    pub fn connect(id: &str) -> Result<u32, String> {
        let uuid = CString::new(id).map_err(|e| e.to_string())?;
        let frame = Arc::new(Mutex::new(Frame::default()));
        let stop = Arc::new(AtomicBool::new(false));
        // 연결을 끊은 직후에도 콜백이 한 번 더 올 수 있어 ctx는 풀지 않는다(연결마다 수십 바이트)
        let ctx = Box::into_raw(Box::new(Ctx { frame: frame.clone(), stop: stop.clone() })) as *mut c_void;
        let h = unsafe { onesim_syphon_connect(uuid.as_ptr(), ctx, on_frame) };
        if h.is_null() {
            return Err(last_error());
        }
        let handle = Handle(h);
        register(Receiver {
            stop,
            dead: Arc::new(AtomicBool::new(false)),
            frame,
            on_close: Some(Box::new(move || {
                let handle = handle;
                unsafe { onesim_syphon_disconnect(handle.0) }
            })),
        })
    }
}

/// Syphon 서버 목록: [[id, 표시 이름]]
#[tauri::command(async)]
pub fn syphon_sources() -> Result<Vec<(String, String)>, String> {
    #[cfg(target_os = "macos")]
    return mac::sources();
    #[cfg(not(target_os = "macos"))]
    Err("Syphon은 맥에서만 쓸 수 있습니다.".into())
}

/// 서버에 연결. 반환값은 입력 id(프레임은 ndi_frame, 닫기는 ndi_disconnect로)
#[tauri::command(async)]
pub fn syphon_connect(id: String) -> Result<u32, String> {
    if id.len() > 256 {
        return Err("bad server id".into());
    }
    #[cfg(target_os = "macos")]
    return mac::connect(&id);
    #[cfg(not(target_os = "macos"))]
    Err("Syphon은 맥에서만 쓸 수 있습니다.".into())
}
