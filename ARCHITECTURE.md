# Local desktop architecture

The root npm workspace hosts Vite and React. The core workspace exports pure TypeScript calculations for both the web demo and desktop UI. The school workspace depends only on core types. A host controller can await an authorized reader, pass the returned snapshots to desktop.save and reload desktop.list. Adapters need no SQLite or Tauri access.

The Tauri process owns all durable writes and AI traffic. Commands in src-tauri/src/main.rs delegate to the independently testable library. SQLite lives in the OS app-local directory as lockin.sqlite. A mutex serializes access to one connection. No database lock spans network I/O.

Schema v1 stores one validated JSON snapshot per course to match whole-course refreshes. An import transaction replaces supplied IDs and leaves unrelated courses intact. Newer schema versions fail closed. Add transactional migrations before changing the snapshot format. Usage rows record provider, model, timestamp, estimated microdollars and optional token count. A null count denotes a pending or uncertain request.

Rust resolves fixed endpoints or an explicit HTTPS custom URL. Anthropic uses Messages. Other routes use OpenAI-compatible chat APIs, including Gemini and loopback Ollama. A single request never falls back to another provider. Only explicit tutor input is sent. No course data is automatically attached.
