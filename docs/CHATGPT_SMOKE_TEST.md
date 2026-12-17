# Verify live ChatGPT sign-in

Draft PR builds include a Windows executable for each CI architecture. Download the artifact for your machine from the trusted PR’s Actions run and extract it. Run lockin.exe with Microsoft Edge WebView2 available. This test build is unsigned and is intended for maintainers. Use an eligible account you own or are authorized to test. Keep passwords, tokens and real student records out of the test report.

1. In Providers → OpenAI, open Sign in with ChatGPT. Confirm eligibility and plan consent only if they apply. Select Continue with ChatGPT and check that the system browser opens the official auth.openai.com page.
2. Select Cancel sign-in in LockIn. Confirm it returns to the disconnected state. Close the canceled browser tab. Start a fresh sign-in and complete the account consent in the browser. LockIn should report Connected.
3. Select Check available models. Verify the account’s catalog appears. Quit and reopen LockIn, then verify the connection is still listed and check models again. This exercises the operating system’s credential store and refresh grant.
4. Disconnect. Verify LockIn returns to the disconnected state. If it reports that remote revocation could not be confirmed, check the connection in ChatGPT Settings → Security.
5. Record the PR commit, OS and architecture, and the stages that passed. For failures, report the stage and the short message shown in LockIn. The callback URL and provider response bodies can contain credentials, so leave them out of reports.

Model discovery does not send coursework or perform an inference request. Tutor streaming is a separate follow-up.
