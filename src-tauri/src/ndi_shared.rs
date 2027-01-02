//! 윈도우 전용: 영상 프레임을 웹뷰와 함께 쓰는 메모리(WebView2 공유 버퍼)로 넘긴다.
//! 일반 명령 응답(ndi_frame)은 WebView2에서 초당 100MB 남짓에서 막혀 1080p가 30장도 안 나온다(2027-01 윈도우 러너에서 잰 값).
//! 여기서는 픽셀을 공유 버퍼에 한 번만 복사하고, 명령 응답으로는 머리글 숫자 몇 개만 보낸다.
//! 버퍼는 세 칸이다. 웹뷰는 마지막으로 받은 칸만 읽고, 앱은 그다음 칸에 쓰므로 그리는 중인 그림이 덮이지 않는다.
//! 런타임이 오래돼 공유 버퍼가 없으면 오류를 돌려주고, 웹 쪽이 예전 방식(ndi_frame)으로 돌아간다.

use std::{
    collections::HashMap,
    sync::{mpsc, Arc, Mutex, MutexGuard, OnceLock},
    time::Duration,
};

use tauri::{AppHandle, WebviewWindow};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2Environment12, ICoreWebView2SharedBuffer, ICoreWebView2_17, COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY,
};
use windows_core::{Interface, HSTRING};

use crate::ndi::{frame_of, take_newer, HEAD};

const SLOTS: usize = 3;
/// 한 칸의 최대 크기(가장 큰 입력 화질 7680×7680 RGBA)
const MAX_SLOT: usize = 7680 * 7680 * 4;

struct Shared {
    com: ICoreWebView2SharedBuffer,
    ptr: *mut u8,
    slot: usize,
    next: usize,
}
// COM 객체는 메인 스레드에서만 부르고(만들기·닫기), 다른 스레드는 잠금을 쥔 채 ptr에 쓰기만 한다
unsafe impl Send for Shared {}

type Slot = Arc<Mutex<Option<Shared>>>;
static BUFFERS: OnceLock<Mutex<HashMap<u32, Slot>>> = OnceLock::new();

fn buffers() -> Result<MutexGuard<'static, HashMap<u32, Slot>>, String> {
    BUFFERS.get_or_init(Default::default).lock().map_err(|e| e.to_string())
}

/// 쓰기가 끝난 뒤(잠금을 얻은 뒤) 목록에서 떼고, 메인 스레드에서 닫는다
fn close(app: &AppHandle, slot: &Slot) {
    let Some(old) = slot.lock().ok().and_then(|mut s| s.take()) else { return };
    let _ = app.run_on_main_thread(move || {
        let old = old;
        let _ = unsafe { old.com.Close() };
    });
}

/// 한 칸이 `bytes` 이상인 버퍼를 만들어 웹뷰로 보낸다. 웹뷰는 `sharedbufferreceived`에서 같은 `token`을 기다린다.
#[tauri::command(async)]
pub fn ndi_shared_open(app: AppHandle, window: WebviewWindow, id: u32, bytes: usize, token: u32) -> Result<(), String> {
    frame_of(id)?;   // 열려 있는 입력에만
    if bytes == 0 || bytes > MAX_SLOT {
        return Err("bad size".into());
    }
    let size = bytes.next_multiple_of(4096);
    let (tx, rx) = mpsc::channel::<Result<Shared, String>>();
    window
        .with_webview(move |w| {
            let made = (|| -> windows_core::Result<Shared> {
                unsafe {
                    let com = w.environment().cast::<ICoreWebView2Environment12>()?.CreateSharedBuffer((size * SLOTS) as u64)?;
                    let mut ptr = std::ptr::null_mut();
                    com.Buffer(&mut ptr)?;
                    let view = w.controller().CoreWebView2()?.cast::<ICoreWebView2_17>()?;
                    let info = HSTRING::from(format!("{{\"ndi\":{token}}}"));
                    view.PostSharedBufferToScript(&com, COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY, &info)?;
                    Ok(Shared { com, ptr, slot: size, next: 0 })
                }
            })();
            let _ = tx.send(made.map_err(|e| e.to_string()));
        })
        .map_err(|e| e.to_string())?;
    let made = rx.recv_timeout(Duration::from_secs(5)).map_err(|e| e.to_string())??;
    if made.ptr.is_null() {
        return Err("no buffer".into());
    }
    let slot = buffers()?.entry(id).or_default().clone();
    close(&app, &slot);
    *slot.lock().map_err(|e| e.to_string())? = Some(made);
    if let Err(e) = frame_of(id) {
        // 만드는 사이에 입력이 닫혔다
        ndi_shared_close(app, Some(id))?;
        return Err(e);
    }
    Ok(())
}

/// 최신 프레임을 공유 버퍼에 쓴다: [w, h, seq, 형식, 버퍼 안 시작 위치, 필요한 칸 크기].
/// 새 프레임이 없으면 w = 0. 버퍼가 없거나 작으면 w = 0이고 필요한 칸 크기가 0이 아니다(웹뷰가 ndi_shared_open을 부른다).
#[tauri::command(async)]
pub fn ndi_shared_frame(id: u32, since: u32) -> Result<[u32; 6], String> {
    let frame = frame_of(id)?;
    let slot = buffers()?.entry(id).or_default().clone();
    let mut guard = slot.lock().map_err(|e| e.to_string())?;
    let room = guard.as_ref().map(|s| s.slot).unwrap_or(0);
    let (seq, data) = match take_newer(&frame, since, room)? {
        Ok(got) => got,
        Err((seq, need)) => return Ok([0, 0, seq, 0, 0, need as u32]),
    };
    let s = guard.as_mut().ok_or("no buffer")?;
    let px = &data[HEAD..];
    let at = s.next * s.slot;
    // take_newer가 px.len() <= s.slot 을 보장한다
    unsafe { std::ptr::copy_nonoverlapping(px.as_ptr(), s.ptr.add(at), px.len()) };
    s.next = (s.next + 1) % SLOTS;
    let n = |i: usize| u32::from_le_bytes([data[i], data[i + 1], data[i + 2], data[i + 3]]);
    Ok([n(0), n(4), seq, n(12), at as u32, 0])
}

/// 입력을 닫을 때. id가 없으면 전부(웹뷰가 새로 고쳐졌을 때)
#[tauri::command(async)]
pub fn ndi_shared_close(app: AppHandle, id: Option<u32>) -> Result<(), String> {
    let gone: Vec<Slot> = {
        let mut map = buffers()?;
        match id {
            Some(id) => map.remove(&id).into_iter().collect(),
            None => map.drain().map(|(_, s)| s).collect(),
        }
    };
    gone.iter().for_each(|s| close(&app, s));
    Ok(())
}
