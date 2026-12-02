import type { Notice as NoticeData } from "../app/useAppState";

/** A dismissible message strip for information or warnings. */
export function NoticeBar({ notice, onClose }: { notice: NoticeData; onClose: () => void }) {
  return (
    <div className={`notice notice-${notice.kind}`} role={notice.kind === "warning" ? "alert" : "status"} data-testid="notice">
      <div className="notice-text">
        <span>{notice.text}</span>
        {notice.details && notice.details.length > 0 && (
          <ul>
            {notice.details.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        )}
      </div>
      <button type="button" className="btn btn-ghost notice-close" onClick={onClose} aria-label="Dismiss this message">
        Dismiss
      </button>
    </div>
  );
}
