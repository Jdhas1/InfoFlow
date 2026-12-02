import { useState } from "react";
import type { AppState } from "../../app/useAppState";
import { AddBox } from "../../components/AddBox";
import { CommitInput } from "../../components/CommitInput";
import { addFieldsToContainer, addSubContainers, byName, cStatus, ensureContainer, nest, byId } from "../../model/map";
import { containerSummary, removeField, setOwner } from "../../model/panel";
import { ci, clean } from "../../model/text";
import type { IfmMap } from "../../model/types";
import { STATUSES } from "../../model/vocab";
import { plural } from "../../app/format";

interface Props {
  app: AppState;
  name: string;
  /** Information named in the action being recorded, offered as one-click additions. */
  draftItems: string[];
}

/** "What's on it": the contents of one container named in the action being recorded. */
export function ContentsCard({ app, name, draftItems }: Props) {
  const map = app.map!;
  const c = byName(map.containers, name);
  const status = c ? cStatus(c) : "unknown";
  const sum = c ? containerSummary(map, c) : null;
  const [subErr, setSubErr] = useState("");
  /** Change the container, creating it first if this is its first mention. */
  const edit = (fn: (m: IfmMap, id: string) => void) =>
    app.change((m) => {
      const cc = ensureContainer(m, name);
      if (cc) fn(m, cc.id);
    });
  const addFields = (text: string) => app.change((m) => addFieldsToContainer(m, name, text));
  const addSubs = (text: string) => {
    setSubErr(addSubContainers(structuredClone(map), name, text));
    app.change((m) => { addSubContainers(m, name, text); });
  };
  const suggest = draftItems.filter((n) => {
    const i = byName(map.information, n);
    return !(c && i && c.fields.includes(i.id));
  });

  return (
    <div className="contents-card" data-testid="contents-card">
      <div className="contents-top">
        <span className="contents-name">{name}</span>
        <CommitInput
          className={`field small-field${c?.medium ? "" : " is-missing"}`}
          list="dl-media"
          value={c?.medium ?? ""}
          placeholder="Format: email, paper, spreadsheet…"
          title="What kind of thing it is"
          aria-label={`Format of ${name}`}
          onCommit={(t) => edit((m, id) => { byId(m.containers, id)!.medium = clean(t) || null; })}
        />
        <span className="meta push-right">{!c ? "New container" : c.fields.length ? plural(c.fields.length, "information item") : ""}</span>
        <div className="seg small" role="group" aria-label={`What's listed on ${name}`}>
          {STATUSES.map(([k, label]) => (
            <button key={k} type="button" aria-pressed={status === k} className={status === k ? (k === "listed" ? "is-on" : "is-warn") : ""} onClick={() => edit((m, id) => { byId(m.containers, id)!.contents = k; })}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="contents-row">
        <span className="contents-label">Information</span>
        {sum?.fields.map((f) => (
          <span key={f.id} className="chip small">
            {f.name}
            <button type="button" className="chip-x" aria-label={`Take ${f.name} off ${name}`} onClick={() => app.change((m) => removeField(m, c!.id, f.id))}>&times;</button>
          </span>
        ))}
        {suggest.map((s) => (
          <button key={s} type="button" className="suggest-chip" title="Named in What above" onClick={() => addFields(s)}>+ {s}</button>
        ))}
        <AddBox className="grow" list="dl-info" addOnBlur placeholder="+ Information, Enter. Paste a comma list to add several" aria-label={`Add information on ${name}`} onAdd={addFields} />
      </div>

      <div className="contents-row">
        <span className="contents-label">Containers inside</span>
        {sum?.subs.map((s) => (
          <span key={s.id} className="chip small cont">
            {s.name}
            <button type="button" className="chip-x" title="Take it out" aria-label={`Take ${s.name} out of ${name}`} onClick={() => app.change((m) => { nest(m, byId(m.containers, s.id), null); })}>&times;</button>
          </span>
        ))}
        <AddBox className="grow" list="dl-cont" addOnBlur placeholder="+ Container inside, Enter. e.g. RFQ PDF in an estimate package" aria-label={`Add a container inside ${name}`} onAdd={addSubs} />
      </div>
      {subErr && <div className="error-text small" role="alert">{subErr}</div>}

      <label className="check-label">
        <input type="checkbox" checked={!!c?.preexisting} onChange={(e) => { const on = e.target.checked; edit((m, id) => { byId(m.containers, id)!.preexisting = on; }); }} />
        Already exists before this process
      </label>
      {c?.preexisting && (
        <div className="row-flex">
          <CommitInput className={`field small-field grow${c.ownerId ? "" : " is-missing"}`} list="dl-who" value={sum?.owner ?? ""} placeholder="Kept up to date by" aria-label={`Who keeps ${name} up to date`} onCommit={(t) => app.change((m) => setOwner(m, c.id, t))} />
          <CommitInput className={`field small-field grow2${c.preexistingNote ? "" : " is-missing"}`} value={c.preexistingNote ?? ""} placeholder="Where it comes from, e.g. Sales sets prices yearly" aria-label={`Where ${name} comes from`} onCommit={(t) => edit((m, id) => { byId(m.containers, id)!.preexistingNote = t; })} />
        </div>
      )}
      {status === "pending" && (
        <div className="row-flex">
          <span className="row-label is-missing">Find out from</span>
          <CommitInput className="field small-field grow is-warn-border" value={c?.contentsNote ?? ""} placeholder="Who or what will tell you what's on it, e.g. blank RFQ form, ask Customer Care" aria-label={`Who can tell you what's on ${name}`} onCommit={(t) => edit((m, id) => { byId(m.containers, id)!.contentsNote = t; })} />
        </div>
      )}
    </div>
  );
}

/** Information named in a draft, as plain names. */
export const itemNames = (items: { name: string }[]) => items.map((i) => i.name).filter((n, i, arr) => arr.findIndex((x) => ci(x) === ci(n)) === i);
