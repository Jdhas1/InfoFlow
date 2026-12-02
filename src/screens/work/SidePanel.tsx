import { useEffect, useMemo, useRef, useState } from "react";
import type { AppState } from "../../app/useAppState";
import { AddBox } from "../../components/AddBox";
import { CommitInput } from "../../components/CommitInput";
import { plural } from "../../app/format";
import { applyFix, facts, gaps, type GapTarget } from "../../model/gaps";
import { addFieldsToContainer, addSubContainers, byId, cStatus, deletePerformer, merge, nest, performerUse } from "../../model/map";
import { containerSummary, infoSummary, removeField, rename, setOwner, setParent } from "../../model/panel";
import type { Container, ContentsStatus, IfmMap, PerformerKind } from "../../model/types";
import { KINDS, STATUSES } from "../../model/vocab";

export type Tab = "gaps" | "containers" | "info" | "who";
const TABS: [Tab, string][] = [["gaps", "Gaps"], ["containers", "Containers"], ["info", "Information"], ["who", "Who"]];

interface Props {
  app: AppState;
  tab: Tab;
  setTab: (t: Tab) => void;
  /** Highlighted item (an action or container id). */
  flash: string | null;
  go: (t: GapTarget) => void;
  onRenamePerformer: (from: string, to: string) => void;
}

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);

/** The side panel: what's missing (Gaps), and the lists of containers, information and people. */
export function SidePanel({ app, tab, setTab, flash, go, onRenamePerformer }: Props) {
  const map = app.map!;
  return (
    <aside className="side" aria-label="Map details">
      <div className="side-tabs" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} type="button" role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls="side-body" className={tab === k ? "is-on" : ""} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>
      <div className="side-body" id="side-body" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "gaps" && <GapsTab app={app} go={go} />}
        {tab === "containers" && <ContainersTab app={app} flash={flash} />}
        {tab === "info" && <InfoTab map={map} app={app} />}
        {tab === "who" && <WhoTab app={app} onRename={onRenamePerformer} />}
      </div>
    </aside>
  );
}

function GapsTab({ app, go }: { app: AppState; go: (t: GapTarget) => void }) {
  const groups = useMemo(() => gaps(app.map!), [app.map]);
  if (!groups.length) return <p className="side-empty">Nothing flagged.</p>;
  return (
    <>
      {groups.map((g) => (
        <section key={g.key} className="gap-group" aria-label={g.title} data-testid={`gap-${g.key}`}>
          <div className="gap-head">
            <h3 className="gap-title">{g.title}</h3>
            <span className="gap-count">{g.items.length}</span>
          </div>
          <p className="gap-why">{g.why}</p>
          <ul className="gap-items">
            {g.items.map((i, n) => (
              <li key={n} className="gap-item">
                <button type="button" className="gap-go" onClick={() => go(i.target)} disabled={i.target.type === "none"}>
                  <span className="gap-label">{i.label}</span>
                  <span className="gap-where">{i.where}</span>
                </button>
                {i.fix && (
                  <button type="button" className="small-btn fix-btn" onClick={() => app.change((m) => applyFix(m, i.fix!.action))} aria-label={`${i.fix.label}: ${i.label}`}>
                    {i.fix.label}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function ContainersTab({ app, flash }: { app: AppState; flash: string | null }) {
  const map = app.map!;
  const F = useMemo(() => facts(map), [map]);
  const list = [...map.containers].sort(byName);
  return (
    <>
      <p className="side-note">
        Containers belong to no step. They show up at a step when an action touches them there. Holds lists the information and the other containers it&rsquo;s meant to carry.{" "}
        <b>Not asked yet</b> means nobody has said what&rsquo;s on it; <b>List later</b> means you know where to get the list.
      </p>
      {!list.length && <p className="side-empty">No containers yet. They appear here as you record actions.</p>}
      {list.map((c) => <ContainerRow key={c.id} app={app} c={c} F={F} flash={flash === c.id} />)}
    </>
  );
}

function ContainerRow({ app, c, F, flash }: { app: AppState; c: Container; F: ReturnType<typeof facts>; flash: boolean }) {
  const map = app.map!;
  const sum = containerSummary(map, c, F);
  const status = cStatus(c);
  const [err, setErr] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (flash) ref.current?.scrollIntoView?.({ block: "nearest" });
  }, [flash]);
  const set = (fn: (cc: Container) => void) => app.change((m) => { const cc = byId(m.containers, c.id); if (cc) fn(cc); });
  const tryChange = (fn: (m: IfmMap) => string) => {
    setErr(fn(structuredClone(map)));
    app.change((m) => { fn(m); });
  };

  return (
    <div ref={ref} className={`cont-row${flash ? " is-flash" : ""}`} data-testid="container-row">
      <CommitInput className="lib-name big" value={c.name} aria-label={`Container name: ${c.name}`} onCommit={(t) => app.change((m) => { rename(m, "containers", c.id, t); })} />
      <label className="inline-field">
        <span className="contents-label">Format</span>
        <CommitInput className="field small-field grow" list="dl-media" value={c.medium ?? ""} placeholder="Email, paper, spreadsheet…" onCommit={(t) => set((cc) => { cc.medium = t.trim() || null; })} />
      </label>
      <label className="inline-field">
        <span className="contents-label">{c.preexisting ? "Kept up to date by" : "Owner"}</span>
        <CommitInput className={`field small-field grow${c.preexisting && !c.ownerId ? " is-missing" : ""}`} list="dl-who" value={sum.owner} placeholder="A role (optional)" onCommit={(t) => app.change((m) => setOwner(m, c.id, t))} />
      </label>
      <label className="check-label">
        <input type="checkbox" checked={!!c.preexisting} onChange={(e) => { const on = e.target.checked; set((cc) => { cc.preexisting = on; }); }} />
        Already exists before this process
      </label>
      {c.preexisting && (
        <label className="inline-field">
          <span className="contents-label">Comes from</span>
          <CommitInput className={`field small-field grow${c.preexistingNote ? "" : " is-missing"}`} value={c.preexistingNote ?? ""} placeholder="e.g. Sales sets prices yearly" onCommit={(t) => set((cc) => { cc.preexistingNote = t; })} />
        </label>
      )}
      <label className="inline-field">
        <span className="contents-label">Lives inside</span>
        <CommitInput className="field small-field grow" list="dl-cont" value={sum.parent?.name ?? ""} placeholder="e.g. Jobs SharePoint site, Job folder (optional)" onCommit={(t) => tryChange((m) => setParent(m, c.id, t))} />
      </label>
      <label className="inline-field">
        <span className="contents-label">Holds</span>
        <select className={`field small-field grow${status === "listed" ? "" : " is-missing"}`} value={status} onChange={(e) => { const v = e.target.value as ContentsStatus; set((cc) => { cc.contents = v; }); }}>
          {STATUSES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </label>
      {status === "pending" && (
        <div className="stack">
          <span className="small-warn">Marked List later. Who or what will tell you what&rsquo;s on it?</span>
          <CommitInput className="field small-field is-warn-border" value={c.contentsNote ?? ""} placeholder="e.g. Ask Production Manager, blank form, walk the shelf" aria-label={`Who can tell you what's on ${c.name}`} onCommit={(t) => set((cc) => { cc.contentsNote = t; })} />
        </div>
      )}
      <div className="chip-row">
        {sum.fields.map((f) => (
          <span key={f.id} className={`chip small${f.used ? "" : " is-unused"}`} title={f.used ? undefined : "No action fills or reads this here"}>
            {f.name}
            <button type="button" className="chip-x" aria-label={`Take ${f.name} off ${c.name}`} onClick={() => app.change((m) => removeField(m, c.id, f.id))}>&times;</button>
          </span>
        ))}
        <AddBox list="dl-info" placeholder="+ information, Enter" aria-label={`Add information on ${c.name}`} onAdd={(t) => app.change((m) => addFieldsToContainer(m, c.name, t))} />
      </div>
      <div className="chip-row">
        {sum.subs.map((s) => (
          <span key={s.id} className="chip small cont">
            {s.name}
            <button type="button" className="chip-x" title="Take it out" aria-label={`Take ${s.name} out of ${c.name}`} onClick={() => app.change((m) => { nest(m, byId(m.containers, s.id), null); })}>&times;</button>
          </span>
        ))}
        <AddBox list="dl-cont" placeholder="+ container inside, Enter" aria-label={`Add a container inside ${c.name}`} onAdd={(t) => tryChange((m) => addSubContainers(m, c.name, t))} />
      </div>
      {err && <div className="error-text small" role="alert">{err}</div>}
      {sum.extra.length > 0 && <div className="small-warn">Also written here, not defined: {sum.extra.join(", ")}</div>}
      <div className="meta">{sum.steps.length ? `Touched at step ${sum.steps.join(", ")}` : "No action touches it yet"}</div>
    </div>
  );
}

function InfoTab({ map, app }: { map: IfmMap; app: AppState }) {
  const list = [...map.information].sort(byName);
  if (!list.length) return <p className="side-empty">No information yet. It appears here as you record actions.</p>;
  return (
    <ul className="lib-list">
      {list.map((i) => {
        const s = infoSummary(map, i.id);
        return (
          <li key={i.id} className="lib-row stack">
            <CommitInput className="lib-name" value={i.name} aria-label={`Information name: ${i.name}`} onCommit={(t) => app.change((m) => { rename(m, "information", i.id, t); })} />
            <span className="meta lib-meta">{plural(s.actions, "action")} &middot; defined on {plural(s.holders, "container")}</span>
          </li>
        );
      })}
    </ul>
  );
}

function WhoTab({ app, onRename }: { app: AppState; onRename: (from: string, to: string) => void }) {
  const map = app.map!;
  const [pending, setPending] = useState<string | null>(null);
  if (!map.performers.length) return <p className="side-empty">Nobody yet. Roles, outside parties and software appear here as you record actions.</p>;
  return (
    <ul className="lib-list">
      {map.performers.map((p) => {
        const use = performerUse(map, p.id);
        const drop = () => {
          app.change((m) => deletePerformer(m, p.id));
          setPending(null);
        };
        return (
          <li key={p.id} data-testid="who-row">
            <div className="lib-row">
              <CommitInput
                className="lib-name grow"
                value={p.name}
                aria-label={`Name: ${p.name}`}
                onCommit={(t) => {
                  const old = p.name;
                  app.change((m) => { rename(m, "performers", p.id, t); });
                  if (t.trim()) onRename(old, t.trim());
                }}
              />
              <select className="field small-field" value={p.kind} aria-label={`Kind of ${p.name}`} onChange={(e) => { const k = e.target.value as PerformerKind; app.change((m) => { const x = byId(m.performers, p.id); if (x) x.kind = k; }); }}>
                {KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
              <span className="meta who-count">{plural(use.actions, "action")}</span>
              <button type="button" className="icon-btn danger" aria-label={`Delete ${p.name}`} title="Delete" onClick={() => (use.actions || use.owns ? setPending(p.id) : drop())}>&times;</button>
            </div>
            {pending === p.id && (
              <div className="who-confirm" role="group" aria-label={`Delete ${p.name}?`}>
                <span className="small-warn">
                  {p.name} is in {plural(use.actions, "action")}
                  {use.owns ? ` and owns ${plural(use.owns, "container")}` : ""}. Move them to the right name, or delete and leave those blank.
                </span>
                <div className="row-flex">
                  <select className="field small-field grow" value="" aria-label="Move its actions to" onChange={(e) => { const to = e.target.value; if (!to) return; app.change((m) => merge(m, "performers", p.id, to)); setPending(null); }}>
                    <option value="">Move its actions to…</option>
                    {map.performers.filter((x) => x.id !== p.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                  <button type="button" className="small-btn danger" onClick={drop}>Delete anyway</button>
                  <button type="button" className="small-btn" onClick={() => setPending(null)}>Cancel</button>
                </div>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
