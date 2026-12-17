# Windows smoke build integrity

This note covers how a Windows smoke build is produced, how to check that a downloaded `lockin.exe` is the file CI built, and what to collect when Windows Security blocks it. It does not ask anyone to turn off antivirus, add an exclusion or continue past a warning. Leave a block in place.

## How the smoke build is produced

- The `windows` job in `.github/workflows/ci.yml` runs on `windows-latest` (x64) and `windows-11-arm` (ARM64).
- It runs `npm ci` and `cargo build --locked --release --features tauri/custom-protocol`. Both resolve dependencies only from the committed `package-lock.json` and `src-tauri/Cargo.lock`.
- The executable is uploaded only for pull requests from this repository, as the artifact `lockin-smoke-X64` or `lockin-smoke-ARM64`. It is kept for 7 days.
- **For a pull request, the job builds GitHub's merge commit (`refs/pull/N/merge`), not the pull request head.** Example: run 50000373300 built `c1dc217`, "Merge 18912d1 into 33018d3". Record the merge commit as the source of the build.
- The executable is a raw `target/release/lockin.exe`. It is not an installer and it is not code-signed.

## Checking a downloaded `lockin.exe`

Each smoke artifact contains `lockin.exe`, `lockin.exe.sha256` and `provenance.txt`. The SHA-256 is also printed in the job log and the run summary.

1. Open the Actions run named in `provenance.txt`. Check that its SHA-256 for your architecture matches `provenance.txt`.
2. In PowerShell, in the extracted folder:

   ```powershell
   Get-FileHash .\lockin.exe -Algorithm SHA256
   ```

   The hash must equal the `sha256=` line. If it differs, do not run the file, and report it.

The "digest" GitHub shows on the artifact list is the hash of the **zip**, not of `lockin.exe`.

## If Windows Security reports a virus or unwanted software

Collect these without attaching the executable or any student data:

- The detection name from Windows Security, Protection history, or from these read-only PowerShell commands:

  ```powershell
  Get-MpThreatDetection | Select-Object ThreatID, InitialDetectionTime, Resources
  Get-MpThreat | Select-Object ThreatID, ThreatName, SeverityID
  ```

- The SHA-256 of the blocked file, plus the artifact name, run URL and `built_commit` from `provenance.txt`.
- The Windows edition, the architecture (ARM64 or x64) and the Defender security intelligence version (`Get-MpComputerStatus | Select-Object AntivirusSignatureVersion`).

A detection is not a false positive just because the file is unsigned. Treat it as unresolved until the detection name and the file hash have been checked against the build.

## What the desktop binary does at run time (for triage)

These behaviors are intended, and are listed so a detection can be compared against them:

- It opens the system browser for ChatGPT sign-in (`open::that_detached`).
- It listens on `127.0.0.1` for the OAuth callback only during sign-in.
- It stores the refresh token in Windows Credential Manager (`keyring`, `windows-native`).
- It makes HTTPS requests only to the provider hosts in `src-tauri/src/chatgpt.rs` and `src-tauri/src/tutor.rs`, plus local Ollama at `127.0.0.1:11434` when that route is chosen.
- It keeps a local SQLite database.
- It downloads no executables and starts no other process apart from the browser.

## If the evidence supports a false positive

Only after the detection name and hash are known, and the hash matches a CI build of a reviewed commit:

1. Submit the file to Microsoft through the Security Intelligence file submission portal (https://www.microsoft.com/en-us/wdsi/filesubmission) as a software developer. Choose "Incorrectly detected as malware/malicious". Include the detection name, the SHA-256, the source repository and commit, and the Defender intelligence version.
2. Record the submission ID and Microsoft's verdict in the security issue.
3. After Microsoft reports a change, update the definitions (`Update-MpSignature`) and re-test the same hash.

Check the portal's current fields when submitting. This page was written without live access to it.

## Code signing options (decision for Daniel)

Signing gives the file a verifiable publisher, and SmartScreen reputation builds per publisher. It does not by itself clear an antivirus detection. These options need an identity check and a cost decision, so they were not set up overnight:

- **Microsoft Trusted Signing (Azure Artifact Signing):** a managed signing service. Eligibility rules for individuals and organizations apply.
- **SignPath Foundation:** free signing for qualifying open-source projects, run from CI.
- **A commercial OV code-signing certificate:** the private key must be on a hardware token or in a cloud HSM.

Tauri supports signing on Windows through `bundle.windows` (`certificateThumbprint` or `signCommand`). Signing secrets must live in the CI secret store, never in the repository.

Check current eligibility and pricing with each provider before choosing.

## Investigation record: ARM64 detection of 2026-12-17

**Reported by Daniel from Windows Security:**
- `Behavior:Win32/DefenseEvasion.A!ml`, threat ID 2147738096, severity ID 5.
- Resource `lockin-smoke-ARM64/lockin.exe`.
- Detected twice, at 2026-12-17 07:38:31 and 07:38:44 UTC (23:38 PST on 2026-12-16).
- Associated process `C:\Windows\explorer.exe`. Both actions succeeded, so the file was quarantined.

`Behavior:` means the detection came from run-time behavior monitoring, not from a file signature. `!ml` means a machine-learning model made the verdict.

### Which build

Four ARM64 smoke artifacts existed before 07:38:31 UTC. All four use the same desktop dependencies, including `open` 5.4.5. They differ only in app code.

| PR head | Run | Built commit (merge) | Artifact created (UTC) | Zip SHA-256 |
|---|---|---|---|---|
| `18912d1` (#25) | 50000373300 | `c1dc217` | 07:32:45 | `7a3b618d40c4b2ebe1a95b4ae533bd95f8ce38a259c2948735cde77fc8efc520` |
| `df95076` (#25) | 49998733401 | `836858a` | 07:18:27 | `d34c45cf0c412fcd7908c0007913b5fb416c4c62b2861470c52d3f60ab4cb22a` |
| `412153c` (#23) | 49994029075 | `efa4bc6` | 06:49:10 | `fcc2c8d01acdd6b1a8a510ce6077b0664926e957e91b9f396fcc600a2bb18468` |
| `d6f1765` (#23) | 49993139250 | `b5c4897` | 06:43:17 | `180e160d712fc91b5095ac3fe239bc03b6b79a68d01c8f3ce98e63d1ad24d0a8` |

To identify the build, hash the downloaded zip if it is still in Downloads: `Get-FileHash .\lockin-smoke-ARM64.zip -Algorithm SHA256`. Match the result against the table. Do not extract or run anything.

### Code path that matches the category

`chatgpt.rs` opens the sign-in page with `open::that_detached`. With default features on Windows, `open` 5.4.5 starts a **hidden PowerShell** to do this:
- `powershell.exe -NoProfile -NonInteractive -Command <inline script>`, with `CREATE_NO_WINDOW`.
- The URL is passed in the `OPEN_RS_TARGET` environment variable.
- If that fails, it falls back to `explorer.exe <url>`.

Source: `open-5.4.5/src/windows.rs` and `src/powershell.ps1`. An unsigned, newly seen executable starting a hidden script interpreter with an inline command matches common defense-evasion heuristics. These are MITRE ATT&CK T1059.001 (PowerShell) and T1564.003 (hidden window).

This is the only place in the desktop code that starts a process. Nothing else in `src-tauri/src` uses `std::process` or `Command`. WebView2 starts its own `msedgewebview2.exe` children.

**Not yet confirmed as the trigger.** That needs the Defender event detail, especially whether the detection fired at app launch or when "Connect ChatGPT" was pressed. Read-only commands to collect it:

```powershell
Get-WinEvent -LogName 'Microsoft-Windows-Windows Defender/Operational' |
  Where-Object Id -in 1116,1117 |
  Select-Object -First 4 TimeCreated, Id, Message | Format-List
```

### Remediation options (need Daniel's and Astra's approval)

- `open` has an opt-in `shellexecute-on-windows` feature. It opens the URL through the Windows `ShellExecuteExW` API in-process, with no PowerShell and no hidden window.
- The change would be one line in `src-tauri/Cargo.toml`: `open = { version = "5", features = ["shellexecute-on-windows"] }`.
- The justification is least privilege: opening a URL should not need a script interpreter. It does not depend on the antivirus verdict.
- If the detection still occurs with that change, or turns out unrelated to sign-in, submit to Microsoft through the file submission portal as described above.
