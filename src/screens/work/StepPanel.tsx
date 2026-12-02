import { useEffect, useRef, useState } from "react";
import type { AppState } from "../../app/useAppState";
import { ActionCard } from "./ActionCard";
import { SlotBox } from "./SlotBox";
import {
  addToSlot, canCommit, commitDraft, draftFromAction, draftIssues, emptyDraft, fieldSuggestions, lineOf, methodsUsed,
  parseLine, pickVerb, removeFromSlot, slotDefs, withPending, type Draft, type SlotKey,
} from "../../model/draft";
import { byId, byName, deleteAction, moveAction } from "../../model/map";
import { ci, clean } from "../../model/text";
import { draftContainers } from "../../model/panel";
import { ContentsCard, itemNames } from "./ContentsCard";
import { NOSTEP, type Action, type MethodKey } from "../../model/types";
import { CHANNELS, KINDS, METHODS, VB, VERBS } from "../../model/vocab";

interface Props {
  app: AppState;
  /** An action to highlight (from the Gaps tab). */
  flash: string | null;
  /** The last rename in the Who tab, so names in the half-written action follow it. */
  renamed: { from: string; to: string } | null;
  onEditWho: () => void;
  /** The step being captured, or NOSTEP. */
  stepId: string;
  stepLabel: string;
}

interface Flash {
  text: string;
  undo?: { action: Action; index: number };
}

/**
 * The actions recorded at one step, and the panel for recording a new one.
 * It is re-created when the step changes, so a half-written action is not carried to another step.
 */
export function StepPanel({ app, stepId, stepLabel, flash: highlight, renamed, onEditWho }: Props) {
  const map = app.map!;
  const [draft, setDraftState] = useState<Draft>(() => emptyDraft());
  const [line, setLine] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pending, setPending] = useState<Partial<Record<SlotKey, string>>>({});
  const [flash, setFlash] = useState<Flash | null>(null);
  const [hint, setHint] = useState("");
  const lineRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLElement>(null);
  const flashTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(flashTimer.current), []);

  useEffect(() => {
    if (!renamed) return;
    setDraftState((d) => {
      const fix = (n: string) => (ci(n) === ci(renamed.from) ? renamed.to : n);
      const nd = { ...d, who: fix(d.who), toWho: fix(d.toWho), fromWho: fix(d.fromWho) };
      setLine(lineOf(nd));
      return nd;
    });
  }, [renamed]);

  const here = map.actions.filter((a) => (a.stepId || NOSTEP) === stepId);
  const vb = draft.verb ? VB[draft.verb] : null;

  const setDraft = (d: Draft) => {
    setDraftState(d);
    setLine(lineOf(d));
    setHint("");
  };
  const patch = (p: Partial<Draft>) => setDraft({ ...draft, ...p });
  const show = (f: Flash, ms = 3000) => {
    setFlash(f);
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(null), ms);
  };

  /* ---------- saving the action ---------- */
  const commit = () => {
    const d = withPending(draft, pending);
    setPending({});
    if (!canCommit(d)) {
      setDraft(d);
      setHint(!d.verb ? "Pick what they do first." : VB[d.verb].group === "container" ? "Name the container first." : "Name the information first.");
      return;
    }
    const n = methodsUsed(d);
    const wasEditing = editingId;
    app.change((m) => {
      commitDraft(m, d, { stepId: stepId === NOSTEP ? null : stepId, session: app.session, editingId: wasEditing });
    });
    setEditingId(null);
    setDraft(emptyDraft(d.who, d.whoKind));
    show({ text: n > 1 ? `Saved as ${n} actions, one per way it moved.` : wasEditing ? "Action updated." : "Action recorded." });
    lineRef.current?.focus();
  };

  const startEdit = (a: Action) => {
    setEditingId(a.id);
    setPending({});
    setDraft(draftFromAction(map, a));
    composerRef.current?.scrollIntoView?.({ block: "nearest" });
    lineRef.current?.focus();
  };
  const cancelEdit = () => {
    setEditingId(null);
    setPending({});
    setDraft(emptyDraft(draft.who, draft.whoKind));
  };
  const clearAll = () => {
    setEditingId(null);
    setPending({});
    setDraft(emptyDraft());
    setLine("");
  };

  const remove = (a: Action) => {
    const index = map.actions.findIndex((x) => x.id === a.id);
    app.change((m) => deleteAction(m, a.id));
    if (editingId === a.id) cancelEdit();
    show({ text: "Action deleted.", undo: { action: a, index } }, 8000);
  };
  const undo = (u: NonNullable<Flash["undo"]>) => {
    app.change((m) => {
      if (!m.actions.some((x) => x.id === u.action.id)) m.actions.splice(Math.min(u.index, m.actions.length), 0, structuredClone(u.action));
    });
    setFlash(null);
  };

  /* ---------- the typed sentence ---------- */
  const onLine = (text: string) => {
    setLine(text);
    setHint("");
    const d = parseLine(text, map.performers, draft.whoKind);
    setDraftState({ ...d, toldBy: draft.toldBy, channel: draft.channel });
  };

  /* ---------- who ---------- */
  const onWho = (name: string) => {
    const ex = byName(map.performers, name);
    patch({ who: name, whoKind: ex ? ex.kind : draft.whoKind });
  };
  const ownSource = draft.toldBy != null;
  const sourceText = ownSource ? (draft.toldBy ?? "") : app.session.who;
  const channel = draft.channel || app.session.channel;
  const used = methodsUsed(draft);
  const containersHere = draftContainers([...draft.objects, ...draft.from, ...draft.to]);
  const issue = draftIssues(draft);
  const title = `${editingId ? "Edit action at" : "Record an action at"} ${stepId === NOSTEP ? "no step" : stepLabel}`;

  return (
    <div className="step-panel">
      <div className="cards-area">
        {here.length ? (
          <ol className="action-list" aria-label={`Actions at ${stepId === NOSTEP ? "no step" : stepLabel}`}>
            {here.map((a, i) => (
              <ActionCard
                key={a.id}
                map={map}
                action={a}
                n={i + 1}
                isFirst={i === 0}
                isLast={i === here.length - 1}
                editing={editingId === a.id}
                flash={highlight === a.id}
                onMove={(dir) => app.change((m) => moveAction(m, a.id, dir))}
                onToggleConfirmed={() => app.change((m) => { const x = byId(m.actions, a.id); if (x) x.confirmed = !x.confirmed; })}
                onEdit={() => startEdit(a)}
                onDelete={() => remove(a)}
              />
            ))}
          </ol>
        ) : (
          <p className="empty-box">
            Nothing recorded at this step yet. Record what happens here, one action at a time, in the panel below. For example{" "}
            <b>Customer Care Coordinator receives RFQ email from Customer</b>, then list what&rsquo;s on the RFQ, or mark it List later.
          </p>
        )}
      </div>

      <section className={`composer${editingId ? " is-editing" : ""}`} ref={composerRef} aria-label={title}>
        <div className="composer-head">
          <h2 className="composer-title">{title}</h2>
          {editingId && <button type="button" className="link-btn" onClick={cancelEdit}>Cancel edit</button>}
          <button type="button" className="link-btn muted push-right" onClick={clearAll}>Clear</button>
        </div>

        <div className="composer-grid">
          <label className="row-label" htmlFor="draft-who">Who</label>
          <div className="row-flex">
            <input id="draft-who" type="text" list="dl-who" className="field who-input" value={draft.who} placeholder="Role, outside party or software" autoComplete="off" onChange={(e) => onWho(e.target.value)} data-testid="draft-who" />
            <button type="button" className="small-btn" title="Rename or retype a role, outside party or software" onClick={onEditWho}>Edit</button>
            <div className="seg" role="group" aria-label="Kind of performer">
              {KINDS.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={draft.whoKind === k}
                  className={draft.whoKind === k ? "is-on" : ""}
                  onClick={() => {
                    patch({ whoKind: k });
                    if (byName(map.performers, draft.who)) app.change((m) => { const ex = byName(m.performers, draft.who); if (ex) ex.kind = k; });
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <span className="row-label top">Does</span>
          <div className="verb-rows">
            {(["info", "container"] as const).map((g) => (
              <div key={g} className="verb-row" role="group" aria-label={g === "info" ? "To information" : "To a container"}>
                <span className="verb-group">{g === "info" ? "To information" : "To a container"}</span>
                {VERBS.filter((x) => x.group === g).map((x) => (
                  <button key={x.k} type="button" className={`pick${draft.verb === x.k ? " is-on" : ""}`} aria-pressed={draft.verb === x.k} title={x.hint} onClick={() => setDraft(pickVerb(draft, x.k))}>
                    {x.label}
                  </button>
                ))}
              </div>
            ))}
          </div>

          {vb?.method && (
            <>
              <span className="row-label">How</span>
              <div className="row-flex" role="group" aria-label="How it moved">
                {METHODS.map((x) => (
                  <button key={x.k} type="button" className={`pick small${draft.method === x.k ? " is-on" : ""}`} aria-pressed={draft.method === x.k} onClick={() => patch({ method: draft.method === x.k ? null : x.k })}>
                    {x.label}
                  </button>
                ))}
              </div>
            </>
          )}

          {slotDefs(draft.verb).map((s) => (
            <SlotBox
              key={s.key}
              slot={s}
              draft={draft}
              text={pending[s.key] ?? ""}
              setText={(t) => setPending((p) => ({ ...p, [s.key]: t }))}
              add={(t) => {
                const next = addToSlot(draft, s.key, t);
                if (next) setDraft(next);
                return !!next;
              }}
              remove={(i) => setDraft(removeFromSlot(draft, s.key, i))}
              setItemMethod={(i, mk: MethodKey | null) => setDraft({ ...draft, items: draft.items.map((x, k) => (k === i ? { ...x, method: mk } : x)) })}
              suggestions={s.key === "items" ? fieldSuggestions(map, draft) : []}
              onSubmit={commit}
            />
          ))}

          {vb?.fromWho && (
            <>
              <label className={`row-label${clean(draft.fromWho) ? "" : " is-missing"}`} htmlFor="draft-fromwho">From whom</label>
              <input id="draft-fromwho" type="text" list="dl-who" className="field narrow" value={draft.fromWho} placeholder="Who sends it? Customer, supplier, a role" autoComplete="off" onChange={(e) => patch({ fromWho: e.target.value })} />
            </>
          )}
          {vb?.toWho && (
            <>
              <label className={`row-label${!vb.toWhoOpt && !clean(draft.toWho) ? " is-missing" : ""}`} htmlFor="draft-towho">{vb.toWho}</label>
              <input id="draft-towho" type="text" list="dl-who" className="field narrow" value={draft.toWho} placeholder={vb.toWhoOpt ? "Who hears the outcome? (optional)" : "Who receives it?"} autoComplete="off" onChange={(e) => patch({ toWho: e.target.value })} />
            </>
          )}
          {vb?.onFail && (
            <>
              <label className="row-label" htmlFor="draft-onfail">If it fails</label>
              <input id="draft-onfail" type="text" list="dl-steps" className="field wide" value={draft.onFail} placeholder="What happens when it doesn't match? A step, or e.g. Recount and tell Purchasing" autoComplete="off" onChange={(e) => patch({ onFail: e.target.value })} />
            </>
          )}
        </div>

        {containersHere.length > 0 && (
          <div className="contents" role="group" aria-label="What's on it">
            <div className="contents-head">
              <span className="row-label">What&rsquo;s on it</span>
              <span className="meta">Saved to the container itself. Everything listed travels with it when it&rsquo;s received, sent, filed or printed.</span>
            </div>
            {containersHere.map((n) => <ContentsCard key={n.toLowerCase()} app={app} name={n} draftItems={itemNames(draft.items)} />)}
          </div>
        )}

        <div className="source-row">
          <label className={`row-label${clean(sourceText) ? "" : " is-missing"}`} htmlFor="draft-source">Source</label>
          <input id="draft-source" type="text" list="dl-who" className={`field source-input${clean(sourceText) ? "" : " is-missing"}`} value={sourceText} placeholder="Who told us this?" autoComplete="off" onChange={(e) => setDraftState({ ...draft, toldBy: e.target.value })} data-testid="draft-source" />
          <div className="seg" role="group" aria-label="How you learned this">
            {CHANNELS.map((c) => (
              <button key={c} type="button" aria-pressed={channel === c} className={channel === c ? "is-on" : ""} onClick={() => setDraftState({ ...draft, channel: c })}>{c}</button>
            ))}
          </div>
          <span className="meta">{editingId ? "" : ownSource || draft.channel ? "This action only" : "From the session"}</span>
        </div>

        <div className="composer-bottom">
        <div className="line-row">
          <input
            ref={lineRef}
            type="text"
            className="line-input"
            value={line}
            placeholder="Or type it: Planner reads Due Date from ERP sales order"
            aria-label="Type the action as a sentence"
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => onLine(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } }}
            data-testid="draft-line"
          />
          <button type="button" className={`unsure-btn${draft.unsure ? " is-on" : ""}`} aria-pressed={draft.unsure} onClick={() => patch({ unsure: !draft.unsure })}>
            {draft.unsure ? "Unsure ✓" : "Unsure ?"}
          </button>
          <button type="button" className="btn btn-primary commit-btn" onClick={commit} data-testid="commit">
            {editingId ? "Update" : used > 1 ? `Save as ${used}` : "Save action"}
          </button>
        </div>
        <div className="composer-foot">
          <span className="issue" data-testid="draft-issue">{hint || issue}</span>
          <span className="flash" role="status" data-testid="composer-notice">
            {flash?.text}
            {flash?.undo && <> <button type="button" className="link-btn" onClick={() => undo(flash.undo!)}>Undo</button></>}
          </span>
          <span className="meta push-right">Enter adds a chip &middot; Enter on an empty box saves &middot; end the line with ? if unsure &middot; (typed) after an item if it moved differently</span>
        </div>
        </div>
      </section>
    </div>
  );
}
