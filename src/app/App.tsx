import { useMemo } from "react";
import { NoticeBar } from "../components/Notice";
import { SetupScreen } from "../screens/SetupScreen";
import { StartScreen } from "../screens/StartScreen";
import { WorkScreen } from "../screens/WorkScreen";
import { BrowserStore } from "../storage/library";
import { useAppState } from "./useAppState";
import { VersionBadge } from "./VersionBadge";

/** Map Intake. `store` can be swapped in tests to fake a full or blocked browser. */
export function App({ store }: { store?: BrowserStore }) {
  const s = useMemo(() => store ?? new BrowserStore(), [store]);
  const app = useAppState(s);

  return (
    <div className="app">
      {app.notice && <NoticeBar notice={app.notice} onClose={() => app.setNotice(null)} />}
      <div className="app-body">
        {app.screen === "start" && <StartScreen app={app} />}
        {app.screen === "setup" && app.map && <SetupScreen app={app} />}
        {app.screen === "work" && app.map && <WorkScreen app={app} />}
      </div>
      <footer className="footer">
        <VersionBadge />
        <span className="feedback-placeholder" data-testid="feedback-placeholder">
          Send feedback: <em>placeholder, the form link arrives before beta delivery</em>
        </span>
      </footer>
    </div>
  );
}
