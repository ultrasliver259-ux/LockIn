fn main() {
    #[cfg(feature = "desktop")]
    {
        let manifest = tauri_build::AppManifest::new().commands(include!("commands.rs"));
        tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
            .expect("invalid desktop command permissions");
    }
}
