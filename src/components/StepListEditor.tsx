import { useRef } from "react";
import { addStep, moveStep, ordered, removeStep } from "../model/map";
import { clean } from "../model/text";
import type { IfmMap } from "../model/types";
import { CommitInput } from "./CommitInput";

interface Props {
  map: IfmMap;
  change: (fn: (m: IfmMap) => void) => void;
  /** Text for the "add a step" box. */
  addPlaceholder: string;
  /** Show how many actions each step has (used in the workspace's Edit steps panel). */
  showCounts?: boolean;
  /** Lets the parent read a step typed but not yet added (e.g. "Start capturing" with text still in the box). */
  addRef?: React.RefObject<HTMLInputElement | null>;
}

/** The numbered list of steps with rename, move up/down, remove, and an "add a step" box. */
export function StepListEditor({ map, change, addPlaceholder, showCounts, addRef }: Props) {
  const ownRef = useRef<HTMLInputElement>(null);
  const inputRef = addRef ?? ownRef;
  const steps = ordered(map);
  return (
    <div className="step-editor">
      <ol className="step-rows" data-testid="step-rows">
        {steps.map((s, i) => {
          const count = map.actions.filter((a) => a.stepId === s.id).length;
          return (
            <li key={s.id} className="step-row">
              <span className="step-n" aria-hidden="true">{i + 1}</span>
              <CommitInput
                className="step-name"
                value={s.name}
                aria-label={`Step ${i + 1} name`}
                onCommit={(t) => {
                  const n = clean(t);
                  if (n) change((m) => { const x = m.steps.find((y) => y.id === s.id); if (x) x.name = n; });
                }}
              />
              {showCounts && <span className="meta">{count ? `${count}` : ""}</span>}
              <button type="button" className="icon-btn" disabled={i === 0} onClick={() => change((m) => moveStep(m, s.id, -1))} aria-label={`Move ${s.name} earlier`}>
                &uarr;
              </button>
              <button type="button" className="icon-btn" disabled={i === steps.length - 1} onClick={() => change((m) => moveStep(m, s.id, 1))} aria-label={`Move ${s.name} later`}>
                &darr;
              </button>
              <button type="button" className="icon-btn danger" onClick={() => change((m) => removeStep(m, s.id))} aria-label={`Remove ${s.name}`}>
                &times;
              </button>
            </li>
          );
        })}
      </ol>
      <input
        ref={inputRef}
        type="text"
        className="add-step"
        placeholder={addPlaceholder}
        aria-label="Add a step"
        data-testid="add-step"
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          const t = clean(e.currentTarget.value);
          if (!t) return;
          e.preventDefault();
          e.currentTarget.value = "";
          change((m) => { addStep(m, t); });
        }}
      />
    </div>
  );
}
