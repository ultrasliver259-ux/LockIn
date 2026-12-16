# Local desktop architecture

The root npm workspace hosts Vite and React. The core workspace exports pure TypeScript calculations for both the web demo and desktop UI. The school workspace depends only on core types. The Astra-owned desktop.importFile controller reads a user-selected export, invokes an offline parser and validates its source and courses before calling desktop.save. The UI reloads desktop.list after success. Adapters need no SQLite or Tauri access.

The Tauri process owns all durable writes and AI traffic. Commands in src-tauri/src/main.rs delegate to the independently testable library. SQLite lives in the OS app-local directory as lockin.sqlite. A mutex serializes access to one connection. No database lock spans network I/O.

Schema v2 stores one validated JSON snapshot per course to match whole-course refreshes. An import transaction replaces supplied IDs and leaves unrelated courses intact. The additive v1 upgrade adds a global budget and per-route model rates. Newer schema versions fail closed. Add transactional migrations before changing the snapshot format. Usage rows record provider, model, timestamp, estimated microdollars and optional token count. A null count denotes a pending or uncertain request.

Rust resolves fixed endpoints or an explicit HTTPS custom URL. Anthropic uses Messages. Other routes use OpenAI-compatible chat APIs, including Gemini and loopback Ollama. A single request never falls back to another provider. Only explicit tutor input is sent. No course data is automatically attached.
