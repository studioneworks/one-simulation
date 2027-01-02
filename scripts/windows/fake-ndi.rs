//! 시험용 가짜 NDI 런타임. 진짜 NDI SDK 코드는 없고, 앱이 부르는 함수 이름과 구조만 맞춘 것이다.
//! 소스 하나("TEST-PC (시험 영상)")에서 1920x1080 UYVY를 초당 60장 내보낸다.
//! rustc --edition 2021 --crate-type cdylib -C opt-level=2 -o Processing.NDI.Lib.x64.dll fake-ndi.rs
#![allow(non_snake_case, clippy::missing_safety_doc)]
use std::{ffi::{c_char, c_void, CStr}, ptr::null, time::{Duration, Instant}};

#[repr(C)]
pub struct Source { name: *const c_char, url: *const c_char }
unsafe impl Sync for Source {}
#[repr(C)]
pub struct RecvCreate { source: Source, color_format: i32, bandwidth: i32, fields: bool, recv_name: *const c_char }
#[repr(C)]
pub struct Video {
    xres: i32, yres: i32, fourcc: i32, rate_n: i32, rate_d: i32, aspect: f32, format: i32,
    timecode: i64, data: *mut u8, stride: i32, metadata: *const c_char, timestamp: i64,
}
struct Recv { next: Instant, n: u64, buf: Vec<u8> }

const W: usize = 1920;
const H: usize = 1080;
static NAME: &str = "TEST-PC (시험 영상)\0";
static SOURCE: Source = Source { name: NAME.as_ptr() as *const c_char, url: null() };

#[no_mangle] pub extern "C" fn NDIlib_initialize() -> bool { true }
#[no_mangle] pub extern "C" fn NDIlib_find_create_v2(_: *const c_void) -> *mut c_void { 1 as *mut c_void }
#[no_mangle] pub extern "C" fn NDIlib_find_wait_for_sources(_: *mut c_void, _: u32) -> bool { true }
#[no_mangle] pub unsafe extern "C" fn NDIlib_find_get_current_sources(_: *mut c_void, n: *mut u32) -> *const Source { *n = 1; &SOURCE }
#[no_mangle]
pub unsafe extern "C" fn NDIlib_recv_create_v3(c: *const RecvCreate) -> *mut c_void {
    let c = &*c;
    // 이름(한글)과 구조체 배치가 그대로 넘어왔는지 확인한다
    if CStr::from_ptr(c.source.name).to_bytes_with_nul() != NAME.as_bytes() || c.color_format != 3 || c.bandwidth != 100
        || CStr::from_ptr(c.recv_name).to_bytes() != b"LUMIEUM Simulation" {
        return std::ptr::null_mut();
    }
    Box::into_raw(Box::new(Recv { next: Instant::now(), n: 0, buf: vec![128; W * H * 2] })) as *mut c_void
}
#[no_mangle]
pub unsafe extern "C" fn NDIlib_recv_capture_v2(r: *mut c_void, v: *mut Video, _: *mut c_void, _: *mut c_void, _: u32) -> i32 {
    let r = &mut *(r as *mut Recv);
    if let Some(d) = r.next.checked_duration_since(Instant::now()) { std::thread::sleep(d); }
    r.next = (r.next + Duration::from_micros(16_667)).max(Instant::now() - Duration::from_millis(50));
    // 밝은 막대가 오른쪽으로 움직인다
    let bar = (r.n as usize * 8) % W;
    for row in r.buf.chunks_exact_mut(W * 2) {
        for x in 0..W { row[x * 2 + 1] = if x.wrapping_sub(bar) < 120 { 235 } else { 60 }; }
    }
    r.n += 1;
    *v = Video { xres: W as i32, yres: H as i32, fourcc: i32::from_le_bytes(*b"UYVY"), rate_n: 60, rate_d: 1, aspect: 16.0 / 9.0, format: 1,
        timecode: 0, data: r.buf.as_mut_ptr(), stride: (W * 2) as i32, metadata: null(), timestamp: 0 };
    1
}
#[no_mangle] pub extern "C" fn NDIlib_recv_free_video_v2(_: *mut c_void, _: *const Video) {}
#[no_mangle] pub unsafe extern "C" fn NDIlib_recv_destroy(r: *mut c_void) { drop(Box::from_raw(r as *mut Recv)); }
