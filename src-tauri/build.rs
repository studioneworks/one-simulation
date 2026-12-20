fn main() {
    // 맥: Syphon 수신 얇은 층(Objective-C). Syphon.framework는 링크하지 않고 실행 중에 불러온다
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=native/syphon_shim.m");
        cc::Build::new().file("native/syphon_shim.m").flag("-fobjc-arc").flag("-fmodules").compile("onesim_syphon");
        for fw in ["Foundation", "Metal", "IOSurface"] {
            println!("cargo:rustc-link-lib=framework={fw}");
        }
    }
    tauri_build::build()
}
