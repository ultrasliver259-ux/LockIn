# LockIn
Local-first, AI-powered academic productivity platform

## Run the foundation

Use Node 24, npm and stable Rust. Install the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS. On Windows use the native MSVC toolchain for ARM64 or x64, the matching Visual Studio C++ tools and WebView2.

- Run `npm ci` at the repository root.
- Run `npm run dev` for the synthetic browser demo or `npm run tauri dev` for the desktop app.
- Run `npm run tauri build -- --no-bundle` to compile a desktop executable.

The study queue uses synthetic courses when local storage is empty. Move the score slider to see a grade projection. The demo never saves itself. School adapters and AI settings screens are future work.

See [architecture](ARCHITECTURE.md), [contracts](API_CONTRACTS.md), [contributing](CONTRIBUTING.md), [security](SECURITY.md) and [roadmap](ROADMAP.md).
