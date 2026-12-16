# Contributing

Start with the setup in README.md. Work from a short-lived branch and keep changes within the ownership areas in AGENTS.md. Update contracts, migrations and synthetic tests together. Include commands run, failures, platform coverage and privacy effects in the PR. Daniel reviews and merges.

Run from the repository root with Node 24 and stable Rust.

```sh
npm ci
npm run lint
npm test
npm run build
npx playwright install chromium
npm run e2e
cd src-tauri
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo build --locked
```

Use CHROMIUM_PATH to select an existing Chromium executable. For a backend-only check on hosts without desktop libraries, add --no-default-features to cargo test and cargo clippy before the double dash. CI validates the browser demo and checks Windows desktop builds on x64 and ARM64.
