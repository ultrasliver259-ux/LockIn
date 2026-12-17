# Windows smoke startup

This note is for the Windows ARM64 smoke build named `lockin-smoke-ARM64/lockin.exe`. It records what the desktop window needs in order to start, and what to collect when Windows security blocks that file. It does not ask anyone to turn off antivirus, add an exclusion, or continue past a security warning.

## What the smoke build needs

- The executable comes from a trusted pull request’s GitHub Actions artifact. Extract that artifact and start `lockin.exe` from the extracted folder.
- Microsoft Edge WebView2 has to be available. The window is the LockIn interface inside that runtime.
- The smoke executable is unsigned. Windows can block an unsigned file. Leave the block in place and record the details below.
- Sign-in opens the system browser on the provider’s own site. LockIn does not collect the password.

## If Windows reports a virus or unwanted software

Windows showed this message for `lockin-smoke-ARM64/lockin.exe`:

> Operation did not complete successfully because the file contains a virus or potentially unwanted software.

The detection name is not known yet. Do not treat the block as a false positive only because the file is unsigned, and do not hand out another build while that investigation is open. Pull request checks upload `lockin-smoke-X64` and `lockin-smoke-ARM64` automatically. Leave those artifacts in Actions until the detection is identified.

Please send these details in the coordination thread, without attaching the executable or any student records:

- The exact detection name from Windows Security protection history.
- The artifact name, the pull request, and the commit the artifact was built from.
- The Windows edition and whether the machine is ARM64.
- The SHA-256 of the blocked `lockin.exe`, if Windows or the Actions page shows it.

## What the interface itself starts

The React screens do not download an executable and do not start a process. The only file the interface can save to disk is the synthetic JSON example on the Schools screen (`lockin-sample.json`), built in the page from the sample desk. Course import reads a JSON file the person chooses. Tutor attachments stay in the page session.
