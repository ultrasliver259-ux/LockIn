import { useState } from "react";
import { defaultPreferences } from "../model/preferences.ts";
import { useSession } from "../session.tsx";
import { Dialog } from "../ui/dialog.tsx";
import { Button, PageTitle } from "../ui/primitives.tsx";

export function Privacy() {
  const { prefs, updatePrefs, forgetSession, changes } = useSession();
  const [reset, setReset] = useState(false);
  return (
    <>
      <PageTitle
        title="Privacy"
        lede="LockIn is local-first. A tutoring request leaves the device only after you confirm the text and that it is not an active assessment."
      />
      <div className="stack">
        <section className="panel stack">
          <h2>What stays here</h2>
          <ul>
            <li>
              Course snapshots live in an unencrypted SQLite file in the OS app
              folder, protected by your computer account.
            </li>
            <li>
              API keys go to the OS credential store through setKey. There is no
              command that reads a key back.
            </li>
            <li>
              Theme, accent, estimates, and the GPA target are preferences in
              this app profile. They are not secrets.
            </li>
            <li>
              Conversations, flashcards, and attached text stay in memory for
              this session. Closing LockIn clears them.
            </li>
          </ul>
          <p>Grade changes observed this session: {changes.length}.</p>
          <label className="cluster">
            <input
              type="checkbox"
              checked={prefs.rememberGrades}
              onChange={(event) =>
                updatePrefs({
                  rememberGrades: event.target.checked,
                  gradeObservations: event.target.checked
                    ? prefs.gradeObservations
                    : [],
                })
              }
            />
            Remember grade changes on this device
          </label>
          <p className="muted">
            Off by default. Turning it on keeps score changes in preferences.
            Turning it off deletes those notes.
          </p>
          {prefs.gradeObservations.length ? (
            <ul>
              {prefs.gradeObservations.map((item) => (
                <li key={`${item.at}-${item.assignmentId}`}>
                  {item.title}: {item.before ?? "none"} → {item.after ?? "none"}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No kept grade notes.</p>
          )}
          <Button onClick={forgetSession}>
            Forget conversations and flashcards
          </Button>
        </section>
        <section className="panel stack" aria-labelledby="privacy-chatgpt">
          <h2 id="privacy-chatgpt">ChatGPT account</h2>
          <p>
            In the desktop app, you can link an eligible ChatGPT account under
            Providers → Sign in with ChatGPT. You sign in with OpenAI in your
            browser. LockIn never asks for your ChatGPT password. Connecting
            sends no coursework. After you confirm, Tutor sends the previewed
            text along with LockIn’s standard tutoring instructions and the mode
            you selected.
          </p>
          <p>
            LockIn saves the connection in your device’s credential store. To
            remove it, go to Providers → Sign in with ChatGPT → Disconnect.
            LockIn clears the saved connection from this device and asks OpenAI
            to revoke access. If LockIn can’t access the credential store, it
            reports an error. If local removal succeeds but LockIn can’t confirm
            revocation, check Settings → Security in ChatGPT. Resetting LockIn
            preferences leaves the connection in place.
          </p>
        </section>
        <section className="panel stack">
          <h2>What is not collected</h2>
          <ul>
            <li>No school password. Imports are files you choose.</li>
            <li>No automatic copy of a course is added to a tutor prompt.</li>
          </ul>
          <Button variant="danger" onClick={() => setReset(true)}>
            Reset preferences
          </Button>
        </section>
      </div>
      {reset ? (
        <Dialog title="Reset desk preferences?" onClose={() => setReset(false)}>
          <p>
            Theme, accent, target GPA, estimates, and grade notes return to
            defaults. Saved courses and credential-store keys are not touched.
          </p>
          <div className="cluster">
            <Button
              variant="danger"
              onClick={() => {
                updatePrefs({ ...defaultPreferences, onboarded: true });
                setReset(false);
              }}
            >
              Reset preferences
            </Button>
            <Button onClick={() => setReset(false)}>Cancel</Button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
