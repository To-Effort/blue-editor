fn main() {
    // tauri-build 未声明图标文件依赖，换 logo 时显式触发 Windows 图标资源重编。
    println!("cargo:rerun-if-changed=icons/icon.ico");
    println!("cargo:rerun-if-changed=icons/icon.icns");
    tauri_build::build()
}
