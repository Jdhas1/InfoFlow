import { useEffect, useMemo, useRef, useState } from "react";
import type { AppState } from "../app/useAppState";
import { CommitInput } from "../components/CommitInput";
import { Drawer } from "../components/Drawer";
import { StepListEditor } from "../components/StepListEditor";
import { fmtWhen, plural } from "../app/format";
import { byId, ordered, renumber, stepIdx, uid } from "../model/map";
import { clean } from "../model/text";
import { NOSTEP } from "../model/types";
import { CHANNELS, MEDIA } from "../model/vocab";
import type { GapTarget } from "../model/gaps";
import { SidePanel, type Tab } from "./work/SidePanel";
import { StepPanel } from "./work/StepPanel";
import { AtlasView, type AtlasHandle } from "../atlas/AtlasView";
import { atlasData } from "../atlas/convert";
import { openAtlasTab } from "../atlas/handoff";

/** Warnings and reminders about keeping the work safe, under the header. */
function SaveBanners({ app }: { app: AppState }) {
  const c = app.conflict;
  return (
    <>
      {app.saveError && (
        <div className="banner banner-warning" role="alert" data-testid="banner-save-error">
          <span>{app.saveError}</span>
          <button type="button" className="small-btn accent" onClick={app.saveToFile}>Save to file</button>
        </div>
      )}
      {c && (
        <div className="banner banner-warning" role="alert" data-testid="banner-conflict">
          <span>This map was changed in another tab or window ({fmtWhen(c.savedAt)}). Pick which version to keep, or the next change here will overwrite the other one.</span>
          <button type="button" className="small-btn accent" onClick={() => app.resolveConflict("theirs")}>Use that version</button>
          <button type="button" className="small-btn" onClick={() => app.resolveConflict("mine")}>Keep this one</button>
        </div>
      )}
      {app.nearlyFull && !app.saveError && (
        <div className="banner banner-warning" role="alert" data-testid="banner-nearly-full">
          <span>This browser&rsquo;s storage for InfoMapper is nearly full. Save your maps to files, then delete the ones you no longer need from the Maps list.</span>
        </div>
      )}
      {app.remindToSave && !app.saveError && (
        <div className="banner banner-info" role="status" data-testid="banner-reminder">
          <span>You have changes that aren&rsquo;t in a file yet. A saved file is the safest copy of your work.</span>
          <button type="button" className="small-btn accent" onClick={app.saveToFile}>Save to file</button>
          <button type="button" className="small-btn" onClick={app.snoozeReminder}>Remind me later</button>
        </div>
      )}
    </>
  );
}

/** The capture workspace: header, step list, and the actions at the chosen step. */
export function WorkScreen({ app }: { app: AppState }) {
  const map = app.map!;
  const [drawer, setDrawer] = useState(false);
  const [newStep, setNewStep] = useState("");
  const [tab, setTab] = useState<Tab>("gaps");
  const [flash, setFlash] = useState<string | null>(null);
  const [view, setView] = useState<"capture" | "map">("capture");
  const [renamed, setRenamed] = useState<{ from: string; to: string } | null>(null);
  const flashTimer = useRef<number | undefined>(undefined);
  const atlasRef = useRef<AtlasHandle>(null);
  useEffect(() => () => window.clearTimeout(flashTimer.current), []);
  const steps = ordered(map);
  const noStepCount = map.actions.filter((a) => !a.stepId).length;
  const active = app.activeStep === NOSTEP ? (noStepCount || !steps.length ? NOSTEP : steps[0]!.id) : byId(map.steps, app.activeStep) ? app.activeStep : (steps[0]?.id ?? NOSTEP);
  const idx = stepIdx(map, active);
  const stepLabel = steps[idx]?.name ?? "";

  const addStepAtEnd = () => {
    const name = clean(newStep);
    if (!name) return;
    const id = uid("step");
    app.change((m) => {
      m.steps.push({ id, name, order: m.steps.length });
      renumber(m);
    });
    app.setActiveStep(id);
    setNewStep("");
  };

  const who = app.session.who;
  // Only built while the map is shown; capture never pays for it.
  const atlas = useMemo(() => (view === "map" ? atlasData(map) : null), [view, map]);

  /** Jump to what a gap is about, and highlight it for a moment. */
  const go = (t: GapTarget) => {
    if (t.type === "none") return;
    if (t.type === "action") app.setActiveStep(t.stepId);
    else setTab("containers");
    const id = t.type === "action" ? t.actionId : t.containerId;
    setFlash(id);
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(null), 2600);
  };
  const onRenamePerformer = (from: string, to: string) => {
    if (who && who.trim().toLowerCase() === from.trim().toLowerCase()) app.setSession({ ...app.session, who: to });
    setRenamed({ from, to });
  };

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
        <div className="view-switch" role="group" aria-label="View">
          {(["capture", "map"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} className={view === v ? "is-on" : ""} onClick={() => setView(v)} data-testid={`view-${v}`}>
              {v === "capture" ? "Capture" : "Map"}
            </button>
          ))}
        </div>
        <span className="header-spacer" />
        <div className="session">
          <label className="row-label" htmlFor="session-who">Told by</label>
          <CommitInput
            id="session-who"
            list="dl-who"
            className={`field session-who${clean(who) ? "" : " is-missing"}`}
            value={who}
            placeholder="Who is telling you?"
            autoComplete="off"
            data-testid="session-who"
            onCommit={(t) => app.setSession({ ...app.session, who: t })}
          />
          <div className="seg" role="group" aria-label="Session type">
            {CHANNELS.map((c) => (
              <button key={c} type="button" aria-pressed={app.session.channel === c} className={app.session.channel === c ? "is-on" : ""} onClick={() => app.setSession({ ...app.session, channel: c })}>{c}</button>
            ))}
          </div>
        </div>
        <button type="button" className="small-btn" onClick={() => setDrawer(true)}>Edit steps</button>
        <span className={`save-status${app.saveError ? " is-error" : ""}`} role="status" data-testid="save-status">
          <span>{app.saveError ? "Not saved here" : app.savedAt ? `Saved ${fmtWhen(app.savedAt).replace(/^Today /, "")}` : "Not saved yet"}</span>
          {app.unsavedToFile && <span className="file-state" data-testid="file-state">Not in a file yet</span>}
        </span>
        <button type="button" className={`small-btn accent${app.unsavedToFile ? " has-changes" : ""}`} onClick={app.saveToFile} data-testid="save-to-file">Save to file</button>
      </header>

      <SaveBanners app={app} />

      {atlas ? (
        <div className="map-view">
          <div className="map-bar">
            <span>The Atlas, drawn from the actions recorded so far. Each container sits at the first step that touches it. Read-only actions don&rsquo;t draw a line yet.</span>
            {atlas.containers.length > 0 && (
              <button type="button" className="small-btn" onClick={() => atlasRef.current?.print()} data-testid="atlas-print">Print / Save as PDF</button>
            )}
            <button type="button" className="small-btn accent" onClick={() => openAtlasTab(atlas)} data-testid="open-atlas-tab">Open in a new tab &#8599;</button>
          </div>
          <AtlasView data={atlas} embedded ref={atlasRef} />
        </div>
      ) : (
      <div className="work-body">
        <nav className="step-nav" aria-label="Steps">
          <div className="kicker nav-kicker">Steps</div>
          <ul>
            {steps.map((s, i) => {
              const n = map.actions.filter((a) => a.stepId === s.id).length;
              const checks = map.actions.filter((a) => a.verb === "check" && a.stepId === s.id).length;
              return (
                <li key={s.id}>
                  <button type="button" className={`step-nav-btn${active === s.id ? " is-active" : ""}`} aria-current={active === s.id ? "step" : undefined} onClick={() => app.setActiveStep(s.id)}>
                    <span className="step-n">{i + 1}</span>
                    <span className="step-nav-name">{s.name}</span>
                    {checks > 0 && <span className="check-badge" title="Control points at this step">{plural(checks, "check")}</span>}
                    <span className="meta">{n || ""}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="nav-add">
            <input
              type="text"
              className="add-step small"
              value={newStep}
              placeholder="+ New step, Enter"
              aria-label="New step at the end"
              onChange={(e) => setNewStep(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addStepAtEnd(); } }}
            />
          </div>
          {noStepCount > 0 && (
            <button type="button" className={`step-nav-btn no-step${active === NOSTEP ? " is-active" : ""}`} onClick={() => app.setActiveStep(NOSTEP)}>
              <span className="step-nav-name">Actions with no step</span>
              <span className="meta">{noStepCount}</span>
            </button>
          )}
        </nav>

        <main className="work-main">
          <div className="step-head">
            <div className="step-head-text">
              <div className="kicker">{active === NOSTEP ? "Not a step: actions whose step was removed" : `Step ${idx + 1} of ${steps.length}`}</div>
              <h1 className="step-title" data-testid="step-title">{active === NOSTEP ? "ACTIONS WITH NO STEP" : stepLabel.toUpperCase()}</h1>
            </div>
            <button type="button" className="arrow-btn" disabled={idx <= 0} onClick={() => app.setActiveStep(steps[idx - 1]!.id)} aria-label="Previous step">&larr;</button>
            <button type="button" className="arrow-btn" disabled={idx < 0 || idx >= steps.length - 1} onClick={() => app.setActiveStep(steps[idx + 1]!.id)} aria-label="Next step">&rarr;</button>
          </div>
          <StepPanel key={active} app={app} stepId={active} stepLabel={stepLabel} flash={flash} renamed={renamed} onEditWho={() => setTab("who")} />
        </main>

        <SidePanel app={app} tab={tab} setTab={setTab} flash={flash} go={go} onRenamePerformer={onRenamePerformer} />
      </div>
      )}

      <datalist id="dl-who">{map.performers.map((p) => <option key={p.id} value={p.name} />)}</datalist>
      <datalist id="dl-info">{map.information.map((i) => <option key={i.id} value={i.name} />)}</datalist>
      <datalist id="dl-cont">{map.containers.map((c) => <option key={c.id} value={c.name} />)}</datalist>
      <datalist id="dl-media">{MEDIA.map((x) => <option key={x} value={x} />)}</datalist>
      <datalist id="dl-steps">{steps.map((s) => <option key={s.id} value={s.name} />)}</datalist>

      {drawer && (
        <Drawer title="EDIT STEPS" onClose={() => setDrawer(false)}>
          <p className="meta drawer-note">Removing a step keeps its actions. They move to &ldquo;No step&rdquo;.</p>
          <StepListEditor map={map} change={app.change} addPlaceholder="+ New step at the end, Enter" showCounts />
        </Drawer>
      )}
    </div>
  );
}
