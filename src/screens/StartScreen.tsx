import { useRef, useState } from "react";
import type { AppState } from "../app/useAppState";
import { fmtWhen, plural } from "../app/format";
import { Dialog } from "../components/Dialog";
import { TEMPLATES } from "../model/vocab";

/** The first screen: start blank, from a template, from a file, or open a saved map or the sample. */
export function StartScreen({ app }: { app: AppState }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pendingDel, setPendingDel] = useState<string | null>(null);
  const saved = Object.values(app.library).sort((a, b) => b.savedAt - a.savedAt);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      app.importText(await f.text());
    } catch {
      app.importText("");
    }
  };

  return (
    <div className="scroll">
      <div className="start">
        <div className="start-intro">
          <div className="kicker">Information Flow Mapper</div>
          <h1 className="display">START A MAP</h1>
          <p className="lede">
            Lay down the process steps, then record what happens at each one: who does what to which information or container.
            The lists of containers, information and people build themselves as you go.
          </p>
        </div>

        <div className="start-grid">
          <button type="button" className="start-card start-card-button" onClick={app.startBlank} data-testid="start-blank">
            <span className="start-n">01</span>
            <span className="start-title">BLANK</span>
            <span className="start-text">Name it, list the steps you already know, and start recording actions.</span>
          </button>

          <section className="start-card" aria-labelledby="tpl-title">
            <span className="start-n">02</span>
            <h2 id="tpl-title" className="start-title">FROM A TEMPLATE</h2>
            <span className="start-text">A starting step list you&rsquo;ll edit next. Steps only, nothing else assumed.</span>
            <div className="start-actions">
              {TEMPLATES.map((t) => (
                <button key={t.name} type="button" className="template-btn" onClick={() => app.startTemplate(t)}>
                  <span className="template-name">{t.name}</span>
                  <span className="meta">{t.steps.length} steps</span>
                </button>
              ))}
            </div>
          </section>

          <section className="start-card" aria-labelledby="imp-title">
            <span className="start-n">03</span>
            <h2 id="imp-title" className="start-title">IMPORT A FILE</h2>
            <span className="start-text">Open a map file saved from here (it ends in .ifm.json) and carry on.</span>
            <div className="start-actions">
              <button type="button" className="choose-file" onClick={() => fileRef.current?.click()}>
                Choose a file&hellip;
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="visually-hidden"
                tabIndex={-1}
                aria-hidden="true"
                data-testid="import-input"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  void onFile(f);
                }}
              />
              {app.importError && (
                <p className="error-text" role="alert" data-testid="import-error">
                  {app.importError}
                </p>
              )}
            </div>
          </section>
        </div>

        <section className="saved" aria-labelledby="saved-title">
          <div className="saved-head">
            <h2 id="saved-title" className="kicker">Saved on this computer</h2>
            <span className="meta">Maps save here automatically as you work. Use Save to file to keep a copy or move it to another computer.</span>
          </div>
          <ul className="saved-list" data-testid="saved-list">
            {saved.map((e) => {
              const id = e.map.mapId;
              const confirming = pendingDel === id;
              const title = e.map.title || "Untitled map";
              return (
                <li key={id} className="saved-row">
                  <button type="button" className="saved-open" onClick={() => app.openSaved(id)} aria-label={`Open ${title}`}>
                    <span className="saved-title">{title}</span>
                    <span className="meta">
                      {plural(e.map.steps.length, "step")} &middot; {plural(e.map.actions.length, "action")}
                    </span>
                    <span className="meta saved-when">Saved {fmtWhen(e.savedAt)}</span>
                    {e.fileSavedAt !== e.map.modifiedAt && <span className="meta file-state">Not in a file yet</span>}
                  </button>
                  <div className="saved-tools">
                    <button type="button" className="small-btn" onClick={() => app.saveEntryToFile(e)} aria-label={`Save ${title} to a file`}>
                      Save to file
                    </button>
                    <button
                      type="button"
                      className={`small-btn danger${confirming ? " is-confirming" : ""}`}
                      aria-label={confirming ? `Confirm deleting ${title}` : `Delete ${title}`}
                      onClick={() => {
                        if (!confirming) return setPendingDel(id);
                        setPendingDel(null);
                        app.deleteSaved(id);
                      }}
                      onBlur={() => confirming && setPendingDel(null)}
                    >
                      {confirming ? "Confirm delete" : "Delete"}
                    </button>
                  </div>
                </li>
              );
            })}
            {!saved.length && <li className="saved-empty">No saved maps yet.</li>}
          </ul>
          <button type="button" className="sample-btn" onClick={app.openSample} data-testid="open-sample">
            <span className="saved-title">Sample: Dave&rsquo;s shop</span>
            <span className="meta">Partly captured, with deliberate gaps</span>
            <span className="meta saved-when link-like">Open</span>
          </button>
        </section>
      </div>

      {app.pendingImport && (
        <Dialog
          title="This map is already saved here"
          onCancel={() => app.resolveImport("cancel")}
          actions={
            <>
              <button type="button" className="btn btn-ghost" onClick={() => app.resolveImport("cancel")}>Cancel</button>
              <button type="button" className="btn btn-secondary" onClick={() => app.resolveImport("copy")}>Keep both</button>
              <button type="button" className="btn btn-primary" onClick={() => app.resolveImport("replace")}>Replace</button>
            </>
          }
        >
          <p>
            &ldquo;{app.pendingImport.existing.map.title || "Untitled map"}&rdquo; is already saved on this computer
            (last saved {fmtWhen(app.pendingImport.existing.savedAt)}, {plural(app.pendingImport.existing.map.actions.length, "action")}).
            The file has {plural(app.pendingImport.map.actions.length, "action")}.
          </p>
          <p>
            <b>Replace</b> swaps the saved copy for the file. <b>Keep both</b> opens the file as a separate map, with &ldquo;(copy)&rdquo; added to its name.
          </p>
        </Dialog>
      )}
    </div>
  );
}
