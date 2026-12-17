# Windows smoke build integrity

This note covers how a Windows smoke build is produced, how to check that a downloaded `lockin.exe` is the file CI built, and what to collect when Windows Security blocks it. It does not ask anyone to turn off antivirus, add an exclusion or continue past a warning. Leave a block in place.

## How the smoke build is produced

- The `windows` job in `.github/workflows/ci.yml` runs on `windows-latest` (x64) and `windows-11-arm` (ARM64).
- It runs `npm ci` and `cargo build --locked --release --features tauri/custom-protocol`. Both resolve dependencies only from the committed `package-lock.json` and `src-tauri/Cargo.lock`.
- The executable is uploaded only for pull requests from this repository, as the artifact `lockin-smoke-X64` or `lockin-smoke-ARM64`. It is kept for 7 days.
- **For a pull request, the job builds GitHub's merge commit (`refs/pull/N/merge`), not the pull request head.** Example: run 50000373300 built `c1dc217`, "Merge 18912d1 into 33018d3". Record the merge commit as the source of the build.
- The executable is a raw `target/release/lockin.exe`. It is not an installer and it is not code-signed.

## Checking a downloaded `lockin.exe`

Each smoke artifact contains `lockin.exe`, `lockin.exe.sha256` and `provenance.txt`. Those files sit inside the downloaded archive, so they are not trusted on their own. Start from the repository on GitHub instead.

1. In `ultrasliver259-ux/LockIn`, open the pull request's **Checks** tab. Open the `windows` job for your architecture from there, not from a link inside the archive.
2. In that job's log, or in the run summary, note the `sha256=`, `built_commit=` and `pr_head=` values. Check that `provenance.txt` from the archive shows the same values.
3. In PowerShell, in the extracted folder:

   ```powershell
   Get-FileHash .\lockin.exe -Algorithm SHA256
   ```

   The hash must equal the `sha256=` value in the job log. If it differs, do not run the file, and report it.

The "digest" GitHub shows on the artifact list is the hash of the **zip**, not of `lockin.exe`.

The checksum and `provenance.txt` are records produced by CI. They are not signatures or attestations.

## If Windows Security reports a virus or unwanted software

Collect these without attaching the executable or any student data:

- The detection name from Windows Security, Protection history, or from these read-only PowerShell commands:

  ```powershell
  Get-MpThreatDetection | Select-Object ThreatID, InitialDetectionTime, Resources
  Get-MpThreat | Select-Object ThreatID, ThreatName, SeverityID
  ```

- The SHA-256 of the blocked file, and the artifact name. Then take the run and `built_commit` from the pull request's Checks page, as described above.
- The Windows edition, the architecture (ARM64 or x64) and the Defender security intelligence version (`Get-MpComputerStatus | Select-Object AntivirusSignatureVersion`).

A detection is not a false positive just because the file is unsigned. Treat it as unresolved until the detection name and the file hash have been checked against the build.

## What the desktop binary does at run time (for triage)

These behaviors are intended, and are listed so a detection can be compared against them:

- **Browser for sign-in:** it opens the system browser for ChatGPT sign-in through `open::that_detached`. With default features on Windows, that starts a hidden `powershell.exe`, which falls back to `explorer.exe`. See the investigation record below.
- **WebView2:** the WebView2 runtime starts its own `msedgewebview2.exe` child processes for the window.
- **Loopback listener:** it listens on `127.0.0.1` for the OAuth callback only during sign-in.
- **Credentials:** it stores the refresh token in Windows Credential Manager (`keyring`, `windows-native`).
- **Network:** it makes HTTPS requests to the provider hosts in `src-tauri/src/chatgpt.rs` and `src-tauri/src/tutor.rs`, or to a user-configured HTTPS endpoint when the Tutor's custom route is chosen. It contacts local Ollama at `127.0.0.1:11434` when that route is chosen.
- **Storage:** it keeps a local SQLite database.
- **No downloads:** it downloads no executables. The app code starts no other process; the PowerShell or Explorer launch above happens inside the `open` crate.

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
- Associated process `C:\Windows\explorer.exe`. Windows recorded both actions as successful (`ActionSuccess: True`).
- **Event detail** (Defender intelligence 1.467.31.0, engine 1.1.26110.10):
  - 1116 (detection) at 23:38:31 and 23:38:44 PST.
  - 1117 (quarantine) at 23:38:44 and 23:38:49 PST.
  - Detection type Concrete, source real-time protection, category Suspicious Behavior.
- **Trigger context:** it fired at plain launch. Connect ChatGPT was **not** clicked.

`Behavior:` means the detection came from run-time behavior monitoring, not from a file signature. `!ml` means a machine-learning model made the verdict.

### Which build

Four ARM64 smoke artifacts existed before 07:38:31 UTC. All four use the same desktop dependencies, including `open` 5.4.5. They differ only in app code.

| PR head | Run | Built commit (merge) | Artifact created (UTC) | Zip SHA-256 |
|---|---|---|---|---|
| `18912d1` (#25) | 50000373300 | `c1dc217` | 07:32:45 | `7a3b618d40c4b2ebe1a95b4ae533bd95f8ce38a259c2948735cde77fc8efc520` |
| `df95076` (#25) | 49998733401 | `836858a` | 07:18:27 | `d34c45cf0c412fcd7908c0007913b5fb416c4c62b2861470c52d3f60ab4cb22a` |
| `412153c` (#23) | 49994029075 | `efa4bc6` | 06:49:10 | `fcc2c8d01acdd6b1a8a510ce6077b0664926e957e91b9f396fcc600a2bb18468` |
| `d6f1765` (#23) | 49993139250 | `b5c4897` | 06:43:17 | `180e160d712fc91b5095ac3fe239bc03b6b79a68d01c8f3ce98e63d1ad24d0a8` |

**Identified:** Daniel's downloaded zip hashes to `7a3b618d…c520`. That matches the first row: artifact 17090539152, run 50000373300, ARM64 job checked out `c1dc2172adef1318c2c4d4f6c988866af02d85a0`. Astra verified the chain independently from GitHub metadata and logs. Astra also confirmed that every object under `src-tauri/`, including `Cargo.lock`, is identical across `c1dc217`, `efa4bc6` and `b5c4897`. The #23 build ran on the same PC without detection.

The other rows remain as the record of what was considered. Before identification they were only candidates, matched against Actions metadata, and could not identify the file on Daniel's machine. To identify it, hash the downloaded zip if it is still in Downloads: `Get-FileHash .\lockin-smoke-ARM64.zip -Algorithm SHA256`. Match the result against the table. Do not extract or run anything, and do not restore the quarantined file.

### Code path that matches the category

`chatgpt.rs` opens the sign-in page with `open::that_detached`. With default features on Windows, `open` 5.4.5 starts a **hidden PowerShell** to do this:
- `powershell.exe -NoProfile -NonInteractive -Command <inline script>`, with `CREATE_NO_WINDOW`.
- The URL is passed in the `OPEN_RS_TARGET` environment variable.
- If that fails, it falls back to `explorer.exe <url>`.

Source: `open-5.4.5/src/windows.rs` and `src/powershell.ps1`. An unsigned, newly seen executable starting a hidden script interpreter with an inline command matches common defense-evasion heuristics. These are MITRE ATT&CK T1059.001 (PowerShell) and T1564.003 (hidden window).

This is the only place in the app code that starts a process. Nothing else in `src-tauri/src` uses `std::process` or `Command`. Separately, the WebView2 runtime starts its own `msedgewebview2.exe` children.

**Ruled out for this incident:** the detection fired at plain launch, before any sign-in, so this path did not run. It stays a possible least-privilege improvement, separate from the incident. To collect the same event detail for a future alert, use these read-only commands:

```powershell
Get-WinEvent -LogName 'Microsoft-Windows-Windows Defender/Operational' |
  Where-Object Id -in 1116,1117 |
  Select-Object -First 4 TimeCreated, Id, Message | Format-List
```

### Remediation options (need Daniel's and Astra's approval)

- `open` has an opt-in `shellexecute-on-windows` feature. It opens the URL through the Windows `ShellExecuteExW` API in-process, with no PowerShell and no hidden window.
- The change would be one line in `src-tauri/Cargo.toml`: `open = { version = "5", features = ["shellexecute-on-windows"] }`.
- It belongs in its own pull request, separate from this documentation and from the distribution hold.
- The justification is least privilege: opening a URL should not need a script interpreter. It does not depend on the antivirus verdict.
- If the detection still occurs with that change, or turns out unrelated to sign-in, submit to Microsoft through the file submission portal as described above.

### Outcome

- **Microsoft submission:** Daniel submitted the original zip through the Security Intelligence portal on 2026-12-17 at 09:16:35 PST, as submission `157e59f3-1dc4-4421-a04e-ae0d8e64b48f`.
- **Final determination for `lockin.exe`: Not malware.** With security intelligence 1.467.45.0, the current result is "No malware detected".
- **Components:** the executable's code, data and several embedded components also received Not malware determinations.
- **Still pending:** the original zip and the `.rodata` section showed as pending in Microsoft's results when this was recorded.

**What this establishes:** Microsoft's analysts reviewed the exact CI-built file and did not classify it as malware. The leading explanation fits that verdict: a machine-learning verdict on a new, unsigned file at launch, with no malicious behavior in our code. Microsoft's result is the evidence for it. Our own analysis did not prove it.

**What it does not change:**
- The quarantined copy stays quarantined. Nobody restores it, adds exclusions or changes Defender settings.
- The alpha distribution hold stays until the remaining Microsoft results and the final security review are complete, and Daniel approves.
- New unsigned builds have no reputation and can be flagged again. Code signing is the durable mitigation, and it remains Daniel's decision.

Tracked in issue #33.

