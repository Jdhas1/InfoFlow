import { useMemo, useRef } from "react";
import { ErrorBoundary } from "./ErrorBoundary";
import { NoticeBar } from "../components/Notice";
import { SetupScreen } from "../screens/SetupScreen";
import { StartScreen } from "../screens/StartScreen";
import { WorkScreen } from "../screens/WorkScreen";
import { BrowserStore } from "../storage/library";
import { useAppState } from "./useAppState";
import { VersionBadge } from "./VersionBadge";
import { FeedbackLink } from "./Feedback";

/** Map Intake. `store` can be swapped in tests to fake a full or blocked browser. */
export function App({ store }: { store?: BrowserStore }) {
  const s = useMemo(() => store ?? new BrowserStore(), [store]);
  const app = useAppState(s);
  const mapRef = useRef(app.map);
  mapRef.current = app.map;

  return (
    <div className="app">
      {app.notice && <NoticeBar notice={app.notice} onClose={() => app.setNotice(null)} />}
      <div className="app-body">
        <ErrorBoundary getMap={() => mapRef.current}>
          {app.screen === "start" && <StartScreen app={app} />}
          {app.screen === "setup" && app.map && <SetupScreen app={app} />}
          {app.screen === "work" && app.map && <WorkScreen app={app} />}
        </ErrorBoundary>
      </div>
      <footer className="footer">
        <VersionBadge />
        <FeedbackLink />
        <span className="footer-note">InfoMapper never sends your maps anywhere. To share one, use Save to file and send the file.</span>
      </footer>
    </div>
  );
}
