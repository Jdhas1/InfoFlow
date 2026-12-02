import { useId, useRef, useState } from "react";
import type { AppState } from "../app/useAppState";
import { CommitInput } from "../components/CommitInput";
import { StepListEditor } from "../components/StepListEditor";

/** Name the map and list its steps, then start capturing. */
export function SetupScreen({ app }: { app: AppState }) {
  const map = app.map!;
  const addRef = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState("");
  const nameId = useId();

  return (
    <div className="scroll">
      <div className="setup">
        <button type="button" className="back-link" onClick={app.toStart}>&larr; All maps</button>
        <div className="start-intro">
          <h1 className="display display-md">NAME IT, THEN LIST THE STEPS</h1>
          <p className="lede">Rough is fine. You can add, rename and reorder steps any time while capturing.</p>
        </div>
        <div className="form-field">
          <label htmlFor={nameId} className="field-label">Map name</label>
          <CommitInput
            id={nameId}
            className="big-input"
            value={map.title}
            placeholder="e.g. Order intake at Dave's"
            data-testid="map-name"
            onCommit={(t) => app.change((m) => { m.title = t; })}
          />
        </div>
        <div className="form-field">
          <span className="field-label" id="steps-label">Steps, in order</span>
          <StepListEditor map={map} change={app.change} addPlaceholder="+ Add a step, press Enter" addRef={addRef} />
        </div>
        <div className="setup-go">
          <button
            type="button"
            className="btn btn-primary go-btn"
            data-testid="start-capturing"
            onClick={() => {
              const typed = addRef.current?.value ?? "";
              const err = app.startCapturing(typed);
              setError(err);
              if (!err && addRef.current) addRef.current.value = "";
            }}
          >
            Start capturing &rarr;
          </button>
          {error && <span className="error-text" role="alert">{error}</span>}
        </div>
      </div>
    </div>
  );
}
