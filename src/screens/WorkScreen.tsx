import { useState } from "react";
import type { AppState } from "../app/useAppState";
import { fmtWhen, plural } from "../app/format";
import { CommitInput } from "../components/CommitInput";
import { Drawer } from "../components/Drawer";
import { StepListEditor } from "../components/StepListEditor";
import { summary } from "../model/draft";
import { byId, ordered, stepIdx } from "../model/map";
import { NOSTEP } from "../model/types";
import { downloadMap } from "../storage/download";

/**
 * The workspace. Stage 3 provides its header (rename, Edit steps, save status, Save to file) and
 * step list; recording actions arrives in stage 4.
 */
export function WorkScreen({ app }: { app: AppState }) {
  const map = app.map!;
  const [drawer, setDrawer] = useState(false);
  const steps = ordered(map);
  const noStepCount = map.actions.filter((a) => !a.stepId).length;
  const active = app.activeStep === NOSTEP || byId(map.steps, app.activeStep) ? app.activeStep : (steps[0]?.id ?? NOSTEP);
  const idx = stepIdx(map, active);
  const here = map.actions.filter((a) => (a.stepId || NOSTEP) === active);

  return (
    <div className="work">
      <header className="work-header">
        <button type="button" className="back-link" onClick={app.toStart}>&larr; Maps</button>
        <CommitInput
          className="title-input"
          value={map.title}
          placeholder="Untitled map"
          aria-label="Map name"
          title="Rename this map"
          data-testid="work-title"
          onCommit={(t) => app.change((m) => { m.title = t; })}
        />
        <span className="header-spacer" />
        <button type="button" className="small-btn" onClick={() => setDrawer(true)}>Edit steps</button>
        <span className={`save-status${app.saveError ? " is-error" : ""}`} role="status" data-testid="save-status">
          {app.saveError || (app.savedAt ? `Saved ${fmtWhen(app.savedAt)}` : "Not saved yet")}
        </span>
        <button type="button" className="small-btn accent" onClick={() => downloadMap(map)} data-testid="save-to-file">Save to file</button>
      </header>

      <div className="work-body">
        <nav className="step-nav" aria-label="Steps">
          <div className="kicker nav-kicker">Steps</div>
          <ul>
            {steps.map((s, i) => {
              const n = map.actions.filter((a) => a.stepId === s.id).length;
              return (
                <li key={s.id}>
                  <button type="button" className={`step-nav-btn${active === s.id ? " is-active" : ""}`} aria-current={active === s.id ? "step" : undefined} onClick={() => app.setActiveStep(s.id)}>
                    <span className="step-n">{i + 1}</span>
                    <span className="step-nav-name">{s.name}</span>
                    <span className="meta">{n || ""}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {noStepCount > 0 && (
            <button type="button" className={`step-nav-btn no-step${active === NOSTEP ? " is-active" : ""}`} onClick={() => app.setActiveStep(NOSTEP)}>
              <span className="step-nav-name">Actions with no step</span>
              <span className="meta">{noStepCount}</span>
            </button>
          )}
        </nav>

        <main className="work-main">
          <div className="kicker">{active === NOSTEP ? "Not a step: actions whose step was removed" : `Step ${idx + 1} of ${steps.length}`}</div>
          <h1 className="step-title" data-testid="step-title">{active === NOSTEP ? "ACTIONS WITH NO STEP" : (steps[idx]?.name ?? "").toUpperCase()}</h1>
          {here.length ? (
            <ol className="action-preview">
              {here.map((a) => (
                <li key={a.id}>
                  <b>{byId(map.performers, a.who)?.name ?? "Someone"}</b> &middot; {summary(map, a)}
                </li>
              ))}
            </ol>
          ) : (
            <p className="empty-box">Nothing recorded at this step yet.</p>
          )}
          <p className="coming-soon">
            Recording, editing and checking actions arrive in the next stage. This map has {plural(map.actions.length, "action")} in total.
          </p>
        </main>
      </div>

      {drawer && (
        <Drawer title="EDIT STEPS" onClose={() => setDrawer(false)}>
          <p className="meta drawer-note">Removing a step keeps its actions. They move to &ldquo;No step&rdquo;.</p>
          <StepListEditor map={map} change={app.change} addPlaceholder="+ New step at the end, Enter" showCounts />
        </Drawer>
      )}
    </div>
  );
}
