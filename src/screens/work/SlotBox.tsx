import type { KeyboardEvent } from "react";
import type { Draft, SlotDef } from "../../model/draft";
import type { MethodKey } from "../../model/types";
import { METHODS, VB } from "../../model/vocab";

interface Props {
  slot: SlotDef;
  draft: Draft;
  text: string;
  setText: (t: string) => void;
  /** Turn typed text into a chip. Returns false if there was nothing to add. */
  add: (t: string) => boolean;
  remove: (index: number) => void;
  setItemMethod: (index: number, method: MethodKey | null) => void;
  suggestions: string[];
  onSubmit: () => void;
}

/** A box of chips (information or containers) with a text box to add more. */
export function SlotBox({ slot, draft, text, setText, add, remove, setItemMethod, suggestions, onSubmit }: Props) {
  const values = slot.key === "items" ? draft.items.map((i) => i.name) : draft[slot.key];
  const missing = slot.required && !values.length;
  const hasMethod = slot.key === "items" && !!(draft.verb && VB[draft.verb].method);
  const id = `slot-${slot.key}`;

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || (e.key === "," && slot.key !== "items")) {
      e.preventDefault();
      if (add(text)) setText("");
      else if (e.key === "Enter") onSubmit();
    } else if (e.key === "Backspace" && !text && values.length) {
      remove(values.length - 1);
    }
  };

  return (
    <>
      <label className={`row-label${missing ? " is-missing" : ""}`} htmlFor={id}>{slot.label}</label>
      <div className={`slot-box${missing ? " is-missing" : ""}`}>
        {values.map((v, i) => (
          <span key={`${v}-${i}`} className="chip">
            <span>{v}</span>
            {hasMethod && (
              <select
                className="chip-method"
                value={draft.items[i]?.method ?? ""}
                onChange={(e) => setItemMethod(i, (e.target.value || null) as MethodKey | null)}
                title="How this one moved, if different"
                aria-label={`How ${v} moved`}
              >
                <option value="">same</option>
                {METHODS.map((x) => <option key={x.k} value={x.k}>{x.label}</option>)}
              </select>
            )}
            <button type="button" className="chip-x" onClick={() => remove(i)} aria-label={`Remove ${v}`}>&times;</button>
          </span>
        ))}
        {suggestions.map((s) => (
          <button key={s} type="button" className="suggest-chip" onClick={() => add(s)} title="On a container in this action">+ {s}</button>
        ))}
        <input
          id={id}
          type="text"
          className="slot-input"
          list={slot.list === "info" ? "dl-info" : "dl-cont"}
          value={text}
          placeholder={slot.placeholder}
          autoComplete="off"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          onBlur={() => { if (add(text)) setText(""); }}
          data-testid={`slot-${slot.key}`}
        />
      </div>
    </>
  );
}
