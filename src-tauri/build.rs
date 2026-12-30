fn main() {
    // Certains GCC MinGW récents ajoutent un second manifeste à celui de Tauri.
    // Ne retirer que cet objet implicite du lien de notre binaire.
    if std::env::var("TARGET").unwrap() == "x86_64-pc-windows-gnu" {
        let gcc = std::env::var("RUSTC_LINKER").unwrap_or_else(|_| {
            if cfg!(windows) { "gcc".into() } else { "x86_64-w64-mingw32-gcc".into() }
        });
        if let Ok(out) = std::process::Command::new(gcc).arg("-dumpspecs").output() {
            let specs = String::from_utf8_lossy(&out.stdout);
            let mut lines = specs.lines();
            let rule = "%{!shared:%:if-exists(default-manifest.o%s)}";
            if lines.any(|l| l == "*endfile:") {
                if let Some(line) = lines.next().filter(|l| l.contains(rule)) {
                    let path = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap()).join("kompagnon.specs");
                    std::fs::write(&path, format!("*endfile:\n{}\n\n", line.replace(rule, ""))).unwrap();
                    println!("cargo:rustc-link-arg-bins=-specs={}", path.display());
                }
            }
        }
    }
    let win = tauri_build::WindowsAttributes::new().app_manifest(include_str!("kompagnon.manifest"));
    tauri_build::try_build(tauri_build::Attributes::new().windows_attributes(win)).unwrap();
}
