import { Component, type ReactNode } from "react";
import type { IfmMap } from "../model/types";
import { downloadMap } from "../storage/download";
import { FeedbackLink } from "./Feedback";

interface Props {
  /** The map that was open, so it can still be saved to a file. */
  getMap: () => IfmMap | null;
  children: ReactNode;
}

/**
 * If something in the app breaks, show a plain message and a way to keep the open map,
 * instead of a blank page.
 */
export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    const map = this.props.getMap();
    return (
      <div className="crash" role="alert" data-testid="crash">
        <div className="kicker">Something went wrong</div>
        <h1>INFOMAPPER HIT A PROBLEM</h1>
        <p>
          Your work up to the last change is saved in this browser.
          {map ? " To be safe, save the open map to a file before reloading." : ""}
        </p>
        <div className="crash-actions">
          {map && <button type="button" className="btn btn-primary" onClick={() => downloadMap(map)}>Save the open map to a file</button>}
          <button type="button" className="btn btn-secondary" onClick={() => location.reload()}>Reload InfoMapper</button>
        </div>
        <p className="meta">If this keeps happening, please send feedback and mention what you were doing. Details: {this.state.error.message}</p>
        <p><FeedbackLink /></p>
      </div>
    );
  }
}
