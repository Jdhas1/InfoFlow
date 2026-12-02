import { useEffect, useRef } from "react";
import { cardParts, toldLine } from "../../model/card";
import type { Action, IfmMap } from "../../model/types";

interface Props {
  map: IfmMap;
  action: Action;
  n: number;
  isFirst: boolean;
  isLast: boolean;
  editing: boolean;
  flash?: boolean;
  onMove: (dir: -1 | 1) => void;
  onToggleConfirmed: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

/** One recorded action, read as a sentence, with its tools. */
export function ActionCard({ map, action: a, n, isFirst, isLast, editing, flash, onMove, onToggleConfirmed, onEdit, onDelete }: Props) {
  const parts = cardParts(map, a);
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (flash) ref.current?.scrollIntoView?.({ block: "nearest" });
  }, [flash]);
  const sentence = parts.map((p) => p.text).join(" ");
  return (
    <li ref={ref} className={`action-card${editing ? " is-editing" : ""}${flash ? " is-flash" : ""}${a.confirmed ? "" : " is-unconfirmed"}`} data-testid="action-card">
      <span className="action-n">{n}</span>
      <div className="action-body">
        <div className="action-parts">
          {parts.map((p, i) => (
            <span key={i} className={`part part-${p.kind}`}>{i > 0 ? " " : ""}{p.text}</span>
          ))}
        </div>
        <span className={`action-told${a.toldBy ? "" : " is-missing"}`}>{toldLine(a)}</span>
      </div>
      <div className="move-pair">
        <button type="button" className="move-btn" disabled={isFirst} onClick={() => onMove(-1)} aria-label={`Move action ${n} up`} title="Move up">&uarr;</button>
        <button type="button" className="move-btn" disabled={isLast} onClick={() => onMove(1)} aria-label={`Move action ${n} down`} title="Move down">&darr;</button>
      </div>
      <button
        type="button"
        className={`confirm-btn${a.confirmed ? "" : " is-unconfirmed"}`}
        aria-pressed={a.confirmed}
        onClick={onToggleConfirmed}
        title={a.confirmed ? "Mark as not yet confirmed" : "Mark as confirmed"}
        aria-label={`Action ${n} ${a.confirmed ? "confirmed" : "unconfirmed"}`}
      >
        {a.confirmed ? "Confirmed" : "Unconfirmed"}
      </button>
      <button type="button" className="small-btn card-edit" onClick={onEdit} aria-label={`Edit action ${n}: ${sentence}`}>Edit</button>
      <button type="button" className="icon-btn danger" onClick={onDelete} aria-label={`Delete action ${n}`} title="Delete">&times;</button>
    </li>
  );
}
