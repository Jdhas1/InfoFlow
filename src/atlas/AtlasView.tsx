/**
 * The Atlas page: the arrangement controls, the board, and the details of whatever is selected.
 * Ported from the markup and renderVals() of design/v3/Information Flow Atlas.dc.html.
 * Also offers a plain text list of the same map (approved as the accessible alternative for beta).
 */
import { useEffect, useImperativeHandle, useMemo, useReducer, useRef, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import type { AtlasData } from "./convert";
import { AtlasEngine } from "./engine";
import { AtlasModel, LENSES, LENS_NOTES, riskInk, type Lens } from "./model";

const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export interface AtlasHandle {
  /** Open the browser's print dialog (which also offers Save as PDF) with a print layout of the map. */
  print: () => void;
}

/**
 * `embedded`: shown inside Intake, which already names the map (and puts the Print button in its own bar),
 * so the header is shorter. `ref` lets the page around it start printing.
 */
export function AtlasView({ data, embedded = false, ref }: { data: AtlasData; embedded?: boolean; ref?: Ref<AtlasHandle> }) {
  const model = useMemo(() => new AtlasModel(data), [data]);
  const engine = useMemo(() => new AtlasEngine(model, { motion: !reducedMotion() }), [model]);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [view, setView] = useState<"picture" | "list">("picture");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** Set while printing: the picture of the board (null when printing the text list only). */
  const [printing, setPrinting] = useState<{ img: string | null } | null>(null);
  const print = () => setPrinting({ img: view === "picture" ? engine.snapshot() : null });
  useImperativeHandle(ref, () => ({ print }));
  useEffect(() => {
    if (!printing) return;
    // Let the print layout render, then open the dialog. The layout is removed once the browser
    // says printing is over ("afterprint"), which some browsers send only after print() returns.
    // The page title becomes the suggested file name in "Save as PDF".
    const title = document.title;
    document.title = `${model.name} - map`;
    const done = () => {
      document.title = title;
      setPrinting(null);
    };
    window.addEventListener("afterprint", done, { once: true });
    const t = window.setTimeout(() => {
      try {
        window.print();
      } catch {
        done();
      }
    }, 50);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("afterprint", done);
    };
  }, [printing, model]);

  useEffect(() => {
    engine.onChange = rerender;
    return () => { engine.onChange = () => {}; };
  }, [engine]);
  useEffect(() => {
    const cv = canvasRef.current;
    if (view !== "picture" || !cv) return;
    engine.attach(cv);
    return () => engine.detach();
  }, [engine, view]);

  const st = engine.state;
  const set = engine.setState.bind(engine);
  const empty = !model.containers.length;
  const hits = engine.searchHits();
  const searchNote = st.q.trim() ? (hits ? `${hits} ${hits === 1 ? "match" : "matches"}` : "No matches") : "";
  const hoverNode = st.hover ? (model.cById[st.hover] ?? model.iById[st.hover]) : undefined;
  const statusLine = hoverNode
    ? `${hoverNode.name} · ${hoverNode.kind === "container" ? hoverNode.system : `${hoverNode.placeN} places`}`
    : st.lens === "journey"
      ? `Following ${model.iById[st.trace ?? ""]?.name ?? "—"} through the process`
      : st.mode === "containers" ? "Containers and the transfers between them" : "Fields, joined where they travel together";
  const sel = st.selected ? model.details(st.selected) : null;
  const journeyEmpty = st.lens === "journey" && !engine.nodes.length;

  const onKey = (e: React.KeyboardEvent) => {
    const step = 60;
    const k = e.key;
    if (k === "+" || k === "=") engine.zoomBy(1.2);
    else if (k === "-" || k === "_") engine.zoomBy(1 / 1.2);
    else if (k === "ArrowLeft") engine.panBy(step, 0);
    else if (k === "ArrowRight") engine.panBy(-step, 0);
    else if (k === "ArrowUp") engine.panBy(0, step);
    else if (k === "ArrowDown") engine.panBy(0, -step);
    else if (k === "Escape") set({ selected: null });
    else return;
    e.preventDefault();
  };

  return (
    <div className="atlas" data-testid="atlas">
      <header className="atlas-header">
        <div className="atlas-brand">
          <div className="atlas-name">{embedded ? "Information Flow Atlas" : <>{model.name} &mdash; Information Flow Atlas</>}</div>
          <div className="atlas-counts" data-testid="atlas-counts">
            {model.containers.length} containers &middot; {model.infos.length} information items &middot; {model.flows.length} transfers
          </div>
        </div>
        {!empty && <div className="seg" role="group" aria-label="Atlas view">
          <button type="button" aria-pressed={view === "picture"} className={view === "picture" ? "is-on" : ""} onClick={() => setView("picture")}>Picture</button>
          <button type="button" aria-pressed={view === "list"} className={view === "list" ? "is-on" : ""} onClick={() => setView("list")}>Text list</button>
        </div>}
        {!embedded && !empty && (
          <button type="button" className="btn btn-secondary" onClick={print} data-testid="atlas-print">Print / Save as PDF</button>
        )}
        {view === "picture" && !empty && (
          <>
            <div className="atlas-show">
              <span className="atlas-small-label">Show</span>
              <div className="seg" role="group" aria-label="Show">
                <button type="button" aria-pressed={st.mode === "containers"} className={st.mode === "containers" ? "is-on" : ""} onClick={() => set({ mode: "containers", selected: null, hover: null })}>
                  <i className="atlas-key-sq" aria-hidden="true" />Containers
                </button>
                <button type="button" aria-pressed={st.mode === "information"} className={st.mode === "information" ? "is-on" : ""} onClick={() => set({ mode: "information", selected: null, hover: null })}>
                  <i className="atlas-key-ci" aria-hidden="true" />Information fields
                </button>
              </div>
            </div>
            <input type="search" className="input atlas-search" placeholder="Search a container or field…" aria-label="Search a container or field" value={st.q} onChange={(e) => set({ q: e.target.value })} />
            <span className="atlas-small-label atlas-search-note" role="status" hidden={!searchNote}>{searchNote}</span>
            <button type="button" className="btn btn-secondary" aria-pressed={st.collapsed} onClick={() => set({ collapsed: !st.collapsed, selected: null, hover: null })}>
              <i className={`atlas-check${st.collapsed ? " is-on" : ""}`} aria-hidden="true" />Collapse clusters
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => engine.retidy()}>Re-tidy</button>
            <button type="button" className="btn btn-primary" onClick={() => engine.resetView()}>Reset view</button>
          </>
        )}
      </header>

      {printing && createPortal(<AtlasPrintSheet model={model} img={printing.img} engine={engine} />, document.body)}
      {empty ? (
        <div className="atlas-empty" data-testid="atlas-empty">
          <div className="kicker">Nothing to draw yet</div>
          <p>The Atlas draws the containers and the transfers between them. Record an action that moves information from one container to another, then come back here.</p>
        </div>
      ) : view === "list" ? (
        <AtlasTextList model={model} />
      ) : (
        <div className="atlas-body">
          <aside className="atlas-aside">
            <section className="atlas-section">
              <div className="atlas-small-label">Arrange by</div>
              {LENSES.map((l) => (
                <button key={l.k} type="button" className={`btn atlas-lens ${st.lens === l.k ? "btn-primary" : "btn-secondary"}`} aria-pressed={st.lens === l.k} onClick={() => set({ lens: l.k as Lens, hover: null })}>{l.label}</button>
              ))}
              <div className="atlas-note">{LENS_NOTES[st.lens]}</div>
              <div className="atlas-note atlas-mode-note">
                {st.mode === "containers"
                  ? "Showing containers only. A line is a transfer of information from one container to the next."
                  : "Showing information fields only. A line means two fields travel in the same transfer — thick bundles belong in one record; node size is how many containers keep that field."}
              </div>
            </section>

            {st.lens === "journey" && (
              <section className="atlas-section">
                <div className="atlas-small-label">Field to follow</div>
                {model.infos.map((n) => {
                  const hops = model.flows.filter((f) => f.info === n.id).length;
                  return (
                    <button key={n.id} type="button" className={`btn atlas-pick ${st.trace === n.id ? "btn-primary" : "btn-secondary"}`} aria-pressed={st.trace === n.id} onClick={() => set({ trace: n.id, lens: "journey", selected: null, hover: null })}>
                      <span className="atlas-pick-name">{n.name}</span>
                      <span className="atlas-pick-meta">{hops} hops &middot; {n.placeN} places</span>
                    </button>
                  );
                })}
              </section>
            )}

            <section className="atlas-section">
              <div className="atlas-small-label">How it moves</div>
              <div className="atlas-legend">
                <div><i className="atlas-line solid" aria-hidden="true" />Automatic / generated</div>
                <div><i className="atlas-line dashed" aria-hidden="true" />Typed in by hand</div>
                <div><i className="atlas-line dotted" aria-hidden="true" />Verbal / tribal</div>
                <div className="atlas-note">Particle speed is transfer speed. Slow, sparse, broken lines are where information waits on a person.</div>
              </div>
            </section>

            <section className="atlas-section">
              <div className="atlas-small-label">What the shapes mean</div>
              <div className="atlas-legend">
                <div><i className="atlas-shape sq" aria-hidden="true" />A container &mdash; bigger means more traffic</div>
                <div><i className="atlas-shape ci" aria-hidden="true" />An information field &mdash; bigger means kept in more places</div>
                <div><i className="atlas-shape rust" aria-hidden="true" />Rust = re-keyed or verbal, in the risk view</div>
                <div><i className="atlas-shape dot" aria-hidden="true" />Corner dot = something arrives here by word of mouth</div>
              </div>
            </section>

            <section className="atlas-section">
              <div className="atlas-small-label">Most at risk</div>
              {model.topRisk(6).map((c) => (
                <button key={c.id} type="button" className="btn btn-ghost atlas-risk-row" onClick={() => set({ selected: c.id, lens: "risk" })}>
                  <span className="atlas-pick-name">{c.name}</span>
                  <span className="atlas-risk-label" style={{ color: riskInk(c.r01) }}>{c.verbal ? `${c.verbal} verbal` : `${c.keyed} rekeyed`}</span>
                </button>
              ))}
            </section>

            <section className="atlas-section">
              <div className="atlas-small-label">Owners</div>
              <div className="atlas-owners">
                {model.owners().map((o) => {
                  const off = st.offOwners.includes(o);
                  return (
                    <button key={o} type="button" className={`tag atlas-owner ${off ? "tag-outline" : "tag-accent"}`} aria-pressed={!off} title={off ? `Show ${o}` : `Hide ${o}`}
                      onClick={() => set({ offOwners: off ? st.offOwners.filter((x) => x !== o) : [...st.offOwners, o], selected: null })}>{o}</button>
                  );
                })}
              </div>
            </section>
          </aside>

          <main className="atlas-main">
            <canvas
              ref={canvasRef}
              className="atlas-canvas"
              data-testid="atlas-canvas"
              tabIndex={0}
              role="img"
              aria-label={`Map picture: ${statusLine}. Arrow keys move the view, plus and minus zoom. Use the Text list button for a readable version.`}
              onKeyDown={onKey}
            />
            {journeyEmpty && <div className="atlas-overlay-note">{model.infos.length ? "This field isn't kept in any container yet." : "No information recorded yet."}</div>}
            <div className="atlas-hint">Drag a node to place it &middot; double-click to release &middot; drag the board to pan &middot; scroll to zoom &middot; hover to trace &middot; click to isolate</div>
            <div className="atlas-status" data-testid="atlas-status">{statusLine}</div>
          </main>

          {sel && (
            <aside className="atlas-sel" aria-label="Selected" data-testid="atlas-selection">
              <div className="card blueprint atlas-sel-card">
                <i className="corner tl" /><i className="corner tr" /><i className="corner bl" /><i className="corner br" />
                <div className="card-kicker">{sel.kicker}</div>
                <div className="card-title atlas-sel-name">{sel.name}</div>
                <div className="card-body atlas-sel-meta">{sel.meta}</div>
                <div className="card-meta atlas-sel-tags">
                  <span className="tag tag-accent">{sel.tagA}</span>
                  <span className="tag tag-accent">{sel.tagB}</span>
                  <span className="tag tag-outline" style={{ borderColor: riskInk(sel.risk), color: riskInk(sel.risk) }}>{sel.riskLabel}</span>
                </div>
                <button type="button" className="btn btn-ghost atlas-close" onClick={() => set({ selected: null })}>Close</button>
              </div>
              <div className="atlas-sel-body">
                <FlowList title={sel.inTitle} rows={sel.inbound} />
                <FlowList title={sel.outTitle} rows={sel.outbound} />
                <div className="atlas-diagnosis">{sel.diagnosis}</div>
              </div>
            </aside>
          )}
        </div>
      )}
    </div>
  );
}

type Row = { info: string; method: string; color: string; other: string };

/** What gets printed: a title block, the picture as it is on screen, a key, then the text list. */
function AtlasPrintSheet({ model, img, engine }: { model: AtlasModel; img: string | null; engine: AtlasEngine }) {
  const st = engine.state;
  const lens = LENSES.find((l) => l.k === st.lens)?.label ?? "";
  const when = new Date().toLocaleString([], { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <div className="print-sheet" data-testid="print-sheet">
      <header className="print-head">
        <div className="print-kicker">Information Flow Atlas &middot; printed {when}</div>
        <h1>{model.name}</h1>
        <div className="print-meta">
          {model.containers.length} containers &middot; {model.infos.length} information items &middot; {model.flows.length} transfers
          {img && <> &middot; Arranged by {lens.toLowerCase()}{st.lens === "journey" && st.trace ? `: ${model.iById[st.trace]?.name ?? ""}` : ""}</>}
        </div>
      </header>
      {img && (
        <section className="print-picture">
          <img src={img} alt={`The map, arranged by ${lens.toLowerCase()}`} />
          <div className="print-key">
            <span><i className="atlas-line solid" />Automatic</span>
            <span><i className="atlas-line dashed" />Typed in by hand</span>
            <span><i className="atlas-line dotted" />Told verbally</span>
            <span><i className="atlas-shape sq" />Container</span>
            <span><i className="atlas-shape rust" />Re-keyed or verbal (risk view)</span>
          </div>
        </section>
      )}
      <section className="print-text">
        <AtlasTextList model={model} />
      </section>
    </div>
  );
}

function FlowList({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <div className="atlas-flows">
      <div className="atlas-small-label">{title}</div>
      {rows.map((f, i) => (
        <div key={i} className="atlas-flow">
          <span className="atlas-flow-info">{f.info}</span>
          <span className="atlas-flow-method" style={{ color: f.color }}>{f.method}</span>
          <span className="atlas-flow-other">{f.other}</span>
        </div>
      ))}
    </div>
  );
}

/** The same map as plain text: each step, its containers, and what arrives and leaves. */
export function AtlasTextList({ model }: { model: AtlasModel }) {
  const byStep = model.steps.map((label, i) => ({ label, i, list: model.containers.filter((c) => c.step === i) }));
  const top = model.topRisk(6).filter((c) => c.r01 > 0);
  return (
    <div className="atlas-text" data-testid="atlas-text" tabIndex={0} role="region" aria-label="The map as text">
      <section>
        <h2 className="atlas-text-h">Most at risk</h2>
        {top.length ? (
          <ol>
            {top.map((c) => (
              <li key={c.id}>
                <strong>{c.name}</strong>: {c.keyed} re-keyed, {c.verbal} verbal ({model.details(c.id)!.riskLabel.toLowerCase()})
              </li>
            ))}
          </ol>
        ) : <p>No transfers recorded yet, so nothing is at risk.</p>}
      </section>
      {byStep.filter((s) => s.list.length).map((s) => (
        <section key={s.i}>
          <h2 className="atlas-text-h">Step {s.i + 1}: {s.label}</h2>
          {s.list.map((c) => {
            const d = model.details(c.id)!;
            return (
              <article key={c.id} className="atlas-text-item">
                <h3>{c.name}</h3>
                <p className="meta">{d.meta} &middot; {d.riskLabel}</p>
                <TextFlows title="Arrives here" rows={d.inbound} />
                <TextFlows title="Leaves here" rows={d.outbound} />
              </article>
            );
          })}
        </section>
      ))}
    </div>
  );
}

function TextFlows({ title, rows }: { title: string; rows: Row[] }) {
  if (!rows.length) return <p className="meta">{title}: nothing recorded.</p>;
  return (
    <>
      <p className="atlas-text-sub">{title} ({rows.length})</p>
      <ul>
        {rows.map((r, i) => <li key={i}>{r.info} {r.other}, {r.method.toLowerCase()}</li>)}
      </ul>
    </>
  );
}
