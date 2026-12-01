import { useEffect, useId, useRef, type ReactNode } from "react";

/** A panel that slides in from the right, on the browser's <dialog> so focus and Escape work. */
export function Drawer({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) {
      if (typeof d.showModal === "function") d.showModal();
      else d.setAttribute("open", "");
    }
  }, []);
  return (
    <dialog
      ref={ref}
      className="drawer"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose(); // a click on the dimmed backdrop
      }}
    >
      <div className="drawer-inner">
        <div className="drawer-head">
          <h2 id={titleId} className="drawer-title">{title}</h2>
          <button type="button" className="btn btn-primary" onClick={onClose}>Done</button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
