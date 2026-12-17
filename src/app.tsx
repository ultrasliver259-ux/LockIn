import { Component, type ReactNode } from "react";
import { explain } from "./model/errors.ts";
import { Onboarding } from "./screens/onboarding.tsx";
import { SessionProvider, useSession } from "./session.tsx";
import { ErrorState, LoadingState } from "./ui/primitives.tsx";
import { Shell } from "./ui/shell.tsx";

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed) {
      return (
        <div className="sheet" role="alert">
          <h1>This screen hit an unexpected problem.</h1>
          <p>Reload LockIn. This message did not change the course database.</p>
        </div>
      );
    }
    return this.props.children;
  }
}

function Desk() {
  const { phase, loadError, reload, prefs } = useSession();
  if (phase === "loading")
    return <LoadingState label="Opening courses on this device" />;
  if (phase === "error") {
    const copy = explain(loadError ?? "IPC_FAILURE");
    return (
      <ErrorState title={copy.title} detail={copy.detail} onRetry={reload} />
    );
  }
  if (!prefs.onboarded) return <Onboarding />;
  return <Shell />;
}

export function App() {
  return (
    <SessionProvider>
      <Boundary>
        <Desk />
      </Boundary>
    </SessionProvider>
  );
}
