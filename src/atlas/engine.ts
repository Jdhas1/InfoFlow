/**
 * The Atlas board: lays out the nodes for the chosen arrangement ("lens"), animates the transfers,
 * draws to a <canvas>, and handles pan, zoom, drag, hover and click.
 * Ported from layout(), tick(), draw(), initCanvas() and startLoop() in the prototype Atlas.
 */
import { AtlasModel, LINE, riskColor, type AEdge, type ANode, type Lens, type Mode } from "./model";
import { distToPath, routeLines, type Box, type Pt } from "./route";

const WORLD = { w: 1680, h: 1000 };

export interface AtlasViewState {
  lens: Lens;
  mode: Mode;
  collapsed: boolean;
  /** A container, a field, or a line (line ids start with "e:"). */
  selected: string | null;
  hover: string | null;
  /** The line under the pointer, if any. */
  hoverLine: string | null;
  q: string;
  offOwners: string[];
  trace: string | null;
}

interface NodeState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  pin?: boolean;
}

interface Group {
  label: string;
  nodes: ANode[];
  empty?: { x: number; y: number } | null;
}

export interface EngineOptions {
  motion?: boolean;
  riskEmphasis?: boolean;
}

const RELAYOUT: (keyof AtlasViewState)[] = ["lens", "mode", "trace", "offOwners", "collapsed"];

export class AtlasEngine {
  readonly model: AtlasModel;
  state: AtlasViewState;
  /** Called whenever the state changes, so the page around the board can update. */
  onChange: () => void = () => {};

  nodes: ANode[] = [];
  /** What the layout pulls on (as in the prototype). Not drawn. */
  edges: AEdge[] = [];
  /** What is drawn: one line per container pair and way of moving. */
  lines: AEdge[] = [];
  private lineIndex: Record<string, number> = {};
  private routes: (Pt[] | null)[] = [];
  private routeKey = "";
  private routedFull = false;
  /** Where the pointer is on the board (screen pixels), for the line tooltip. */
  pointer: { x: number; y: number } | null = null;
  private nodeById: Record<string, ANode> = {};
  private layoutAdj: { out: Record<string, string[]>; in: Record<string, string[]> } = { out: {}, in: {} };
  private adj: { out: Record<string, string[]>; in: Record<string, string[]> } = { out: {}, in: {} };
  private groups: Group[] = [];
  private memberOf: Record<string, string[]> = {};
  private ns: Record<string, NodeState> = {};
  private cam = { x: 0, y: 0, z: 1 };
  private t = 0;
  private alpha: number | null = null;
  private autofitted = false;
  private userMoved = false;
  private dragging = false;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private raf = 0;
  private iv: ReturnType<typeof setInterval> | undefined;
  private lastFrame = 0;
  private ro: ResizeObserver | null = null;
  private cleanup: (() => void)[] = [];
  matchCount = 0;
  /** Screen space kept free at the top (caption) and bottom (the key), in pixels. */
  insets = { top: 24, bottom: 64 };

  constructor(model: AtlasModel, private opts: EngineOptions = {}, initial: Partial<AtlasViewState> = {}) {
    this.model = model;
    this.state = {
      lens: "step", mode: "containers", collapsed: false, selected: null, hover: null, hoverLine: null, q: "", offOwners: [],
      trace: model.busiestInfo(), ...initial,
    };
    const all = [...model.containers, ...model.infos];
    all.forEach((n, i) => {
      const a = (i / Math.max(1, all.length)) * Math.PI * 2;
      this.ns[n.id] = { x: WORLD.w / 2 + Math.cos(a) * 320, y: WORLD.h / 2 + Math.sin(a) * 240, vx: 0, vy: 0 };
    });
    this.layout();
  }

  setState(patch: Partial<AtlasViewState>) {
    const prev = this.state;
    this.state = { ...prev, ...patch };
    if (RELAYOUT.some((k) => prev[k] !== this.state[k])) this.layout();
    // Selecting something never moves the map (Jared, Dec 2026). "Center on this" does, on request.
    this.frame(0);
    this.onChange();
  }

  /* ---------- layout ---------- */
  layout() {
    const { lens, mode, offOwners, trace } = this.state;
    const M = this.model;
    let nodes = M.activeNodes(lens, mode, offOwners, trace);
    let edges = M.activeEdges(nodes, lens, mode, trace);
    let lines = M.drawnEdges(nodes, lens, mode, trace);
    this.memberOf = {};
    if (this.state.collapsed) {
      const c = M.collapse(nodes, edges, lens);
      lines = M.collapse(nodes, lines, lens, true).edges;
      nodes = c.nodes;
      edges = c.edges;
      this.memberOf = c.members;
      for (const g of nodes) {
        if (this.ns[g.id]) continue;
        const s0 = this.ns[this.memberOf[g.id]?.[0] ?? ""];
        this.ns[g.id] = { x: s0?.x ?? WORLD.w / 2, y: s0?.y ?? WORLD.h / 2, vx: 0, vy: 0 };
      }
    }
    this.nodes = nodes;
    this.edges = edges;
    this.lines = lines;
    this.lineIndex = {};
    lines.forEach((e, i) => (this.lineIndex[AtlasEngine.lineId(e)] = i));
    this.routeKey = "";
    this.nodeById = {};
    nodes.forEach((n) => (this.nodeById[n.id] = n));
    const adjOf = (list: AEdge[]) => {
      const adj = { out: {} as Record<string, string[]>, in: {} as Record<string, string[]> };
      for (const e of list) {
        (adj.out[e.a] ??= []).push(e.b);
        (adj.in[e.b] ??= []).push(e.a);
      }
      return adj;
    };
    this.layoutAdj = adjOf(edges);
    this.adj = adjOf(lines);
    if (this.state.selected?.startsWith("e:") && this.lineIndex[this.state.selected] == null) this.state = { ...this.state, selected: null };
    if (this.state.hoverLine && this.lineIndex[this.state.hoverLine] == null) this.state = { ...this.state, hoverLine: null };
    this.groups = [];
    if (lens === "journey") this.layoutJourney(nodes);
    else if (lens === "step") this.layoutSteps(nodes);
    else if (lens === "risk") this.layoutRisk(nodes);
    else if (lens === "flow") this.layoutFlow(nodes);
    else this.layoutClusters(nodes);
    this.kick();
    // converge here, synchronously: never depend on animation frames being delivered
    const steps = lens === "flow" ? 240 : 400;
    for (let i = 0; i < steps; i++) {
      this.tick();
      if (!this.alpha) break;
    }
    this.fitToNodes();
  }

  private layoutJourney(nodes: ANode[]) {
    // a filmstrip: one container per column, in the order the field reaches them
    const list = [...nodes].sort((a, b) => a.step - b.step || a.idx - b.idx);
    const pitch = 224, totalW = pitch * Math.max(0, list.length - 1);
    const steps: Record<number, ANode[]> = {};
    list.forEach((n, i) => {
      n.tx = WORLD.w / 2 - totalW / 2 + i * pitch;
      n.ty = WORLD.h / 2 + (i % 2 ? 124 : -124);
      (steps[n.step] ??= []).push(n);
    });
    for (const k of Object.keys(steps)) this.groups.push({ label: this.model.stepLabel(+k), nodes: steps[+k]! });
  }

  private layoutSteps(nodes: ANode[]) {
    const cols: Record<number, ANode[]> = {};
    nodes.forEach((n) => (cols[n.step] ??= []).push(n));
    const keys = this.model.steps.map((_, i) => i);
    Object.keys(cols).map(Number).forEach((k) => { if (!keys.includes(k)) keys.push(k); });
    keys.sort((a, b) => a - b);
    keys.forEach((k) => (cols[k] ??= []));
    const order: Record<string, number> = {};
    keys.forEach((k) => cols[k]!.forEach((n, i) => (order[n.id] = i)));
    // barycentre sweeps: order each column by where its neighbours sit, to cut crossings
    for (let s = 0; s < 8; s++) {
      const seq = s % 2 ? [...keys].reverse() : keys;
      for (const k of seq) {
        const list = cols[k]!;
        for (const n of list) {
          const nb = [...(this.layoutAdj.in[n.id] ?? []), ...(this.layoutAdj.out[n.id] ?? [])].filter((id) => order[id] != null && this.nodeById[id] && this.nodeById[id]!.step !== k);
          n._b = nb.length ? nb.reduce((a, id) => a + order[id]!, 0) / nb.length : order[n.id];
        }
        list.sort((a, b) => a._b! - b._b! || a.idx - b.idx);
        list.forEach((n, i) => (order[n.id] = i));
      }
    }
    const colW = 212, rowH = 124, totalW = colW * keys.length;
    keys.forEach((k, ki) => {
      const list = cols[k]!;
      const x = WORLD.w / 2 - totalW / 2 + colW * (ki + 0.5);
      const hgt = (list.length - 1) * rowH;
      list.forEach((n, i) => { n.tx = x; n.ty = WORLD.h / 2 - hgt / 2 + i * rowH; });
      this.groups.push({ label: this.model.stepLabel(k), nodes: list, empty: list.length ? null : { x, y: WORLD.h / 2 } });
    });
  }

  private layoutRisk(nodes: ANode[]) {
    // three stacked bands, worst at the top: read it like a triage list
    const sorted = [...nodes].sort((a, b) => b.r01 - a.r01);
    const bands: ANode[][] = [[], [], []];
    sorted.forEach((n) => bands[n.r01 > 0.62 ? 0 : n.r01 > 0.3 ? 1 : 2]!.push(n));
    const CW = 212, CH = 128, perRow = 7;
    let yb = 120;
    const labels = ["Fix first: by hand, by voice or unrecorded", "Watch", "Flows cleanly"];
    bands.forEach((band, bi) => {
      if (!band.length) return;
      const rows = Math.ceil(band.length / perRow);
      band.forEach((n, i) => {
        const col = i % perRow, row = Math.floor(i / perRow);
        const count = Math.min(perRow, band.length - row * perRow);
        n.tx = WORLD.w / 2 - (count * CW) / 2 + (col + 0.5) * CW;
        n.ty = yb + (row + 0.5) * CH;
      });
      this.groups.push({ label: labels[bi]!, nodes: band });
      yb += rows * CH + 96;
    });
  }

  private layoutFlow(nodes: ANode[]) {
    // organic, but anchored left-to-right by process step so it stays readable
    const colW = WORLD.w / Math.max(1, this.model.steps.length);
    for (const n of nodes) {
      n.tx = null;
      n.ty = null;
      const ps = Object.keys(n.places);
      const st = n.kind === "container" ? n.step : ps.reduce((s, p) => s + (this.model.cById[p] ? this.model.cById[p]!.step / ps.length : 0), 0);
      n.ax = colW * (st + 0.5);
    }
    const cats: Record<string, ANode[]> = {};
    nodes.forEach((n) => (cats[this.model.groupKey(n, "flow")] ??= []).push(n));
    this.groups = Object.keys(cats).map((k) => ({ label: k, nodes: cats[k]! }));
  }

  private layoutClusters(nodes: ANode[]) {
    const gs: Record<string, ANode[]> = {};
    for (const n of nodes) {
      if (n.kind === "info" && this.state.mode === "containers") { n.tx = null; n.ty = null; continue; }
      (gs[this.model.groupKey(n, this.state.lens)] ??= []).push(n);
    }
    // pack clusters into rows sized to their own contents, so the board stays compact
    const CW = 208, CH = 126;
    const cells = Object.keys(gs).sort().map((k) => {
      const list = gs[k]!;
      const c = Math.min(3, Math.ceil(Math.sqrt(list.length)));
      const r = Math.ceil(list.length / c);
      return { k, list, c, r, rw: c * CW + 74, rh: r * CH + 104 };
    });
    const maxRow = 1500;
    const rows: { w: number; cells: typeof cells }[] = [];
    let row: { w: number; cells: typeof cells } = { w: 0, cells: [] };
    for (const c of cells) {
      if (row.cells.length && row.w + c.rw > maxRow) { rows.push(row); row = { w: 0, cells: [] }; }
      row.cells.push(c);
      row.w += c.rw;
    }
    if (row.cells.length) rows.push(row);
    const totalH = rows.reduce((s, r) => s + Math.max(...r.cells.map((c) => c.rh)), 0);
    let y = WORLD.h / 2 - totalH / 2;
    for (const r of rows) {
      const rh = Math.max(...r.cells.map((c) => c.rh));
      let x = WORLD.w / 2 - r.w / 2;
      for (const c of r.cells) {
        const cx = x + c.rw / 2, cy = y + rh / 2;
        x += c.rw;
        const gw = c.c * CW, gh = c.r * CH;
        c.list.forEach((n, i) => {
          n.tx = cx - gw / 2 + ((i % c.c) + 0.5) * CW;
          n.ty = cy - gh / 2 + (Math.floor(i / c.c) + 0.5) * CH;
        });
        this.groups.push({ label: c.k, nodes: c.list });
      }
      y += rh;
    }
  }

  private kick() {
    this.alpha = 1;
    this.autofitted = false;
  }

  /** One step of movement towards the layout. */
  tick() {
    const ns = this.ns, nodes = this.nodes, lens = this.state.lens;
    if (!nodes.length) return;
    if (this.alpha == null) this.alpha = 1;
    if (this.alpha < 0.004 && !this.dragging) return;
    const pullToPlaces = (n: ANode, s: NodeState, k0: number, asVelocity: boolean) => {
      let cx = 0, cy = 0, k = 0;
      for (const p of Object.keys(n.places)) { const sp = ns[p]; if (sp) { cx += sp.x; cy += sp.y; k++; } }
      if (!k) return 0;
      const dx = cx / k - s.x, dy = cy / k - s.y;
      if (asVelocity) { s.vx += dx * k0; s.vy += dy * k0; } else { s.x += dx * k0; s.y += dy * k0; }
      return Math.max(Math.abs(dx), Math.abs(dy));
    };

    // grid arrangements have exact targets: ease straight to them, no physics
    if (lens !== "flow") {
      let far = 0;
      for (const n of nodes) {
        const s = ns[n.id];
        if (!s) continue;
        if (s.pin) { s.vx = 0; s.vy = 0; continue; }
        if (n.tx == null || n.ty == null) {
          if (this.state.mode !== "containers" || n.kind !== "info") continue;
          far = Math.max(far, pullToPlaces(n, s, 0.12, false));
          continue;
        }
        const dx = n.tx - s.x, dy = n.ty - s.y;
        s.x += dx * 0.22; s.y += dy * 0.22; s.vx = 0; s.vy = 0;
        far = Math.max(far, Math.abs(dx), Math.abs(dy));
      }
      this.alpha = far > 0.7 ? 1 : 0;
      if (!this.alpha && !this.autofitted) this.fitToNodes();
      return;
    }

    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i]!, sa = ns[a.id]!;
      for (let j = i + 1; j < nodes.length; j++) {
        const sb = ns[nodes[j]!.id]!;
        let dx = sb.x - sa.x, dy = sb.y - sa.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1) { d2 = 1; dx = Math.random() - 0.5; dy = Math.random() - 0.5; }
        const min = a.kind === "info" || nodes[j]!.kind === "info" ? 84 : 178;
        if (d2 < min * min) {
          const d = Math.sqrt(d2), f = ((min - d) / d) * 0.14;
          sa.vx -= dx * f; sa.vy -= dy * f; sb.vx += dx * f; sb.vy += dy * f;
        }
      }
    }
    for (const e of this.edges) {
      const sa = ns[e.a], sb = ns[e.b];
      if (!sa || !sb) continue;
      const dx = sb.x - sa.x, dy = sb.y - sa.y, d = Math.max(20, Math.hypot(dx, dy));
      const f = ((d - 210) / d) * 0.009 * Math.min(3, e.w);
      sa.vx += dx * f; sa.vy += dy * f; sb.vx -= dx * f; sb.vy -= dy * f;
    }
    for (const n of nodes) {
      const s = ns[n.id]!;
      if (n.ax != null) s.vx += (n.ax - s.x) * 0.022;
      s.vy += (WORLD.h / 2 - s.y) * 0.0022;
    }
    // information fields are held near the containers that keep them
    for (const n of nodes) {
      if (this.state.mode !== "containers" || n.kind !== "info" || n.tx != null) continue;
      pullToPlaces(n, ns[n.id]!, 0.02, true);
    }
    const a = this.alpha;
    for (const n of nodes) {
      const s = ns[n.id]!;
      if (s.pin) { s.vx = 0; s.vy = 0; continue; }
      s.vx *= 0.82; s.vy *= 0.82;
      s.x += s.vx * a; s.y += s.vy * a;
    }
    this.alpha = Math.max(0, a * 0.962);
    if (this.alpha < 0.004 && !this.autofitted) this.fitToNodes();
  }

  /* ---------- highlighting ---------- */
  private focusSets() {
    const id = this.state.hover || (this.state.selected?.startsWith("e:") ? null : this.state.selected);
    if (!id) return null;
    const up: Record<string, number> = {}, down: Record<string, number> = {};
    const walk = (dir: "in" | "out", start: string, seen: Record<string, number>, depth: number) => {
      for (const n of this.adj[dir][start] ?? []) {
        if (seen[n] || depth > 4) continue;
        seen[n] = depth;
        walk(dir, n, seen, depth + 1);
      }
    };
    walk("in", id, up, 1);
    walk("out", id, down, 1);
    return { id, up, down };
  }

  /** Names matching the search box. */
  searchHits(): number {
    const q = this.state.q.trim().toLowerCase();
    if (!q) return 0;
    return [...this.model.containers, ...this.model.infos].filter((x) => x.name.toLowerCase().includes(q)).length;
  }

  private matchSet(): Record<string, 1> | null {
    const q = this.state.q.trim().toLowerCase();
    if (!q) return null;
    const hits = new Set([...this.model.containers, ...this.model.infos].filter((n) => n.name.toLowerCase().includes(q)).map((n) => n.id));
    const m: Record<string, 1> = {};
    for (const n of this.nodes) {
      if (hits.has(n.id)) { m[n.id] = 1; continue; }
      if (n.group && (this.memberOf[n.id] ?? []).some((id) => hits.has(id))) m[n.id] = 1;
    }
    this.matchCount = Object.keys(m).length;
    return this.matchCount ? m : null;
  }

  /* ---------- drawing ---------- */
  private risky() {
    return this.state.lens === "risk" || !!this.opts.riskEmphasis;
  }

  nodeR(nd: ANode): number {
    const risky = this.risky();
    if (nd.kind === "container") return (15 + Math.min(16, (nd.inN + nd.outN) * 0.62)) * (risky ? 0.75 + nd.r01 * 0.7 : 1);
    return (9 + Math.min(13, nd.placeN * 1.7)) * (risky ? 0.8 + nd.r01 * 0.6 : 1);
  }

  /** The id of a drawn line: "e:" + from + ">" + to + ">" + method. */
  static lineId(e: AEdge): string {
    return `e:${e.a}>${e.b}>${e.method}`;
  }

  lineById(id: string | null): AEdge | null {
    if (!id) return null;
    const i = this.lineIndex[id];
    return i == null ? null : (this.lines[i] ?? null);
  }

  /** Group members, for describing a line between collapsed clusters. */
  get members(): Record<string, string[]> {
    return this.memberOf;
  }

  private labelHalfWidth(nd: ANode): number {
    return nd.name.length * 3.2 + 4;
  }

  /** Route every line around the boxes; recomputed only when something has moved. */
  private ensureRoutes() {
    // a quick path while something moves; the careful one once the board is still
    const settling = this.state.lens === "flow" && (this.alpha ?? 0) >= 0.004;
    const full = !this.dragging && !settling;
    const boxes: Record<string, Box> = {};
    let key = `${this.state.lens}|${this.state.mode}|${this.risky() ? 1 : 0}|${this.lines.length}|`;
    for (const n of this.nodes) {
      const s = this.ns[n.id];
      if (!s) continue;
      const r = this.nodeR(n);
      boxes[n.id] = { id: n.id, x: s.x, y: s.y, r, hw: this.labelHalfWidth(n) };
      key += `${Math.round(s.x)},${Math.round(s.y)},${Math.round(r)};`;
    }
    if (key === this.routeKey && (this.routedFull || !full)) return;
    this.routes = routeLines(boxes, this.lines, full);
    this.routeKey = key;
    this.routedFull = full;
  }

  /** The path of every drawn line (world units), as last routed. For tests and hit-testing. */
  linePaths(): (Pt[] | null)[] {
    this.ensureRoutes();
    return this.routes;
  }

  /** The line under a point on the board (world units), if any. */
  lineAt(p: Pt, tolerance: number): string | null {
    this.ensureRoutes();
    let best: string | null = null, bd = tolerance;
    this.routes.forEach((pts, i) => {
      if (!pts) return;
      const d = distToPath(p, pts);
      if (d < bd) { bd = d; best = AtlasEngine.lineId(this.lines[i]!); }
    });
    return best;
  }

  private draw() {
    const cv = this.canvas, ctx = this.ctx;
    if (!cv || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      if (!this.userMoved) this.fitToNodes();
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!this.nodes.length) return;

    const z = this.cam.z, ox = this.cam.x, oy = this.cam.y;
    const X = (x: number) => x * z + ox, Y = (y: number) => y * z + oy;
    const ns = this.ns, focus = this.focusSets(), match = this.matchSet();
    const risky = this.risky();
    const M = this.model;
    const lineEnds = (() => {
      const e = this.lineById(this.state.hoverLine ?? (this.state.selected?.startsWith("e:") ? this.state.selected : null));
      return e ? new Set([e.a, e.b]) : null;
    })();
    const inFocus = (id: string) => {
      if (lineEnds) return lineEnds.has(id) ? 1 : 0.25;
      if (match && !match[id] && !(focus && focus.id === id)) return 0.12;
      if (!focus) return 1;
      if (focus.id === id) return 1;
      if (focus.up[id] || focus.down[id]) return 0.95;
      return 0.1;
    };

    // grid
    ctx.strokeStyle = "rgba(29,31,32,0.055)";
    ctx.lineWidth = 1;
    const g = 80 * z;
    if (g > 14) {
      for (let x = ox % g; x < w; x += g) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      for (let y = oy % g; y < h; y += g) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    }

    // group frames
    if (this.state.lens !== "flow") {
      ctx.font = `600 ${Math.max(11, 13 * Math.min(1.4, z))}px 'Barlow Condensed', sans-serif`;
      for (const grp of this.groups) {
        if (!grp.nodes.length && !grp.empty) continue;
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        if (grp.empty) { x0 = x1 = grp.empty.x; y0 = y1 = grp.empty.y; }
        for (const n of grp.nodes) {
          const s = ns[n.id];
          if (!s) continue;
          x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x); y1 = Math.max(y1, s.y);
        }
        const p = 54;
        const a = X(x0 - p), b = Y(y0 - p), cw = (x1 - x0 + p * 2) * z, ch = (y1 - y0 + p * 2) * z;
        ctx.strokeStyle = "rgba(29,31,32,0.16)";
        ctx.lineWidth = 1;
        ctx.strokeRect(Math.round(a) + 0.5, Math.round(b) + 0.5, Math.round(cw), Math.round(ch));
        const t = 7;
        ctx.strokeStyle = "rgba(29,31,32,0.4)";
        for (const [cx, cy] of [[a, b], [a + cw, b], [a, b + ch], [a + cw, b + ch]] as const) {
          ctx.beginPath(); ctx.moveTo(cx - t, cy); ctx.lineTo(cx + t, cy); ctx.moveTo(cx, cy - t); ctx.lineTo(cx, cy + t); ctx.stroke();
        }
        ctx.fillStyle = "#5d5d60";
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        ctx.fillText(grp.label.toUpperCase(), a + 2, b - 7);
        if (grp.empty) {
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("Nothing yet", a + cw / 2, b + ch / 2);
        }
      }
    }

    // edges
    const motion = this.opts.motion !== false;
    const labelRects: { x: number; y: number; w: number }[] = [];
    if (this.state.lens === "journey") {
      // reserve the space node labels will take, so hop chips never land on them
      for (const nd of this.nodes) {
        const s = ns[nd.id];
        if (!s) continue;
        labelRects.push({ x: X(s.x), y: Y(s.y) + this.nodeR(nd) * z + 12, w: nd.name.length * 7.5 * Math.min(1.25, z) });
      }
    }
    ctx.lineJoin = "miter";
    ctx.lineCap = "butt";
    this.ensureRoutes();
    const selLine = this.state.selected?.startsWith("e:") ? this.state.selected : null;
    const hotLine = this.state.hoverLine ?? selLine;
    // alert lines last, so they sit on top
    const order = this.lines.map((_, i) => i).sort((i, j) => +M.method(this.lines[i]!.method).alert - +M.method(this.lines[j]!.method).alert || i - j);
    for (const ei of order) {
      const e = this.lines[ei]!;
      const pts = this.routes[ei];
      if (!pts || pts.length < 2) continue;
      const m = M.method(e.method);
      const id = AtlasEngine.lineId(e);
      const hot = hotLine === id;
      let alpha: number;
      if (hotLine) alpha = hot ? 1 : 0.12;
      else {
        const o = Math.min(inFocus(e.a), inFocus(e.b));
        const dirOK = !focus || focus.id === e.a || focus.id === e.b || (focus.up[e.a] && focus.up[e.b]) || (focus.down[e.a] && focus.down[e.b]);
        alpha = o < 0.3 ? 0.06 : dirOK ? 0.9 : 0.16;
      }
      const lw = Math.max(1.2, Math.min(4, 0.9 + e.w * 0.35) * Math.min(1.5, z)) * (hot ? 1.6 : 1);
      const ah = Math.max(6, 9 * Math.min(1.4, z)) * (hot ? 1.2 : 1);
      // stop the line just short of the arrow tip, so the dashes never poke through the head
      const p1 = pts[pts.length - 2]!, p2 = pts[pts.length - 1]!;
      const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      const tipX = X(p2.x), tipY = Y(p2.y);

      ctx.beginPath();
      ctx.moveTo(X(pts[0]!.x), Y(pts[0]!.y));
      for (let i = 1; i < pts.length - 1; i++) ctx.lineTo(X(pts[i]!.x), Y(pts[i]!.y));
      ctx.lineTo(tipX - Math.cos(ang) * ah * 0.7, tipY - Math.sin(ang) * ah * 0.7);
      ctx.lineWidth = lw;
      ctx.strokeStyle = m.color;
      ctx.globalAlpha = alpha * (m.alert ? 0.95 : 0.75);
      ctx.setLineDash(m.dash ? m.dash.map((d) => d * Math.min(1.6, z)) : []);
      ctx.stroke();
      ctx.setLineDash([]);

      // a solid arrowhead where it arrives, a small dot where it leaves
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(tipX - Math.cos(ang - 0.4) * ah, tipY - Math.sin(ang - 0.4) * ah);
      ctx.lineTo(tipX - Math.cos(ang + 0.4) * ah, tipY - Math.sin(ang + 0.4) * ah);
      ctx.closePath();
      ctx.fillStyle = m.color;
      ctx.globalAlpha = alpha;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(X(pts[0]!.x), Y(pts[0]!.y), Math.max(2, 2.6 * Math.min(1.4, z)), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      if (this.state.lens === "journey" && z > 0.4) {
        let mp = pts[0]!, mq = pts[1]!, best = -1;
        for (let i = 1; i < pts.length; i++) {
          const L = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
          if (L > best) { best = L; mp = pts[i - 1]!; mq = pts[i]!; }
        }
        if (best >= 58) {
          const lx = X((mp.x + mq.x) / 2), ly = Y((mp.y + mq.y) / 2);
          const label = m.label.toUpperCase();
          ctx.font = `600 ${Math.max(9, 11 * Math.min(1.2, z))}px 'Barlow Condensed', sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          const horiz = Math.abs(mq.x - mp.x) > Math.abs(mq.y - mp.y);
          const tw = ctx.measureText(label).width + 10;
          let ly2 = horiz ? ly - 15 : ly, placed = false;
          const hits = (yy: number) => labelRects.some((r) => Math.abs(r.x - lx) < (r.w + tw) / 2 + 4 && Math.abs(r.y - yy) < 22);
          for (let k = 0; k < 6 && !placed; k++) {
            const cand = ly2 + (k % 2 ? 1 : -1) * 24 * Math.ceil(k / 2);
            if (!hits(cand)) { ly2 = cand; placed = true; }
          }
          if (placed) {
            labelRects.push({ x: lx, y: ly2, w: tw });
            ctx.fillStyle = "#f2f2f3";
            ctx.fillRect(lx - tw / 2, ly2 - 9, tw, 18);
            ctx.strokeStyle = m.color;
            ctx.lineWidth = 1;
            ctx.strokeRect(Math.round(lx - tw / 2) + 0.5, Math.round(ly2 - 9) + 0.5, Math.round(tw), 18);
            ctx.fillStyle = m.risk > 1 ? m.color : "#1d1f20";
            ctx.fillText(label, lx, ly2 + 1);
          }
        }
      }

      // particles: speed is transfer speed
      if (!motion || alpha < 0.3) continue;
      const segs: { a: { x: number; y: number }; b: { x: number; y: number }; len: number; at: number }[] = [];
      let total = 0;
      for (let i = 1; i < pts.length; i++) {
        const len = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
        segs.push({ a: pts[i - 1]!, b: pts[i]!, len, at: total });
        total += len;
      }
      if (!total) continue;
      const n = Math.min(4, Math.max(1, Math.round(e.w / 2)));
      for (let k = 0; k < n; k++) {
        const u = ((this.t * m.speed * 0.28 + k / n) % 1) * total;
        let seg = segs[0]!;
        for (const sg of segs) if (u >= sg.at) seg = sg;
        const f = seg.len ? (u - seg.at) / seg.len : 0;
        ctx.beginPath();
        ctx.arc(X(seg.a.x + (seg.b.x - seg.a.x) * f), Y(seg.a.y + (seg.b.y - seg.a.y) * f), Math.max(1.4, 2.4 * Math.min(1.4, z)), 0, Math.PI * 2);
        ctx.fillStyle = m.color;
        ctx.globalAlpha = alpha * (m.risk > 1 ? 0.95 : 0.8);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }

    // nodes
    for (const nd of this.nodes) {
      const s = ns[nd.id];
      if (!s) continue;
      const o = inFocus(nd.id);
      const sel = this.state.selected === nd.id, hov = this.state.hover === nd.id;
      const px = X(s.x), py = Y(s.y);
      ctx.globalAlpha = o < 0.3 ? 0.16 : 1;
      const r = this.nodeR(nd) * z;
      const label = (sub: string) => {
        if (!(z > 0.44 || sel || hov || (focus && o > 0.9))) return;
        ctx.font = `600 ${Math.max(10, 13 * Math.min(1.25, z))}px 'Barlow Condensed', sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = "#1d1f20";
        ctx.fillText(nd.name.toUpperCase(), px, py + r + 5);
        if (z > 0.85) {
          ctx.font = `400 ${Math.max(9, 10.5 * Math.min(1.15, z))}px Barlow, sans-serif`;
          ctx.fillStyle = "#5d5d60";
          ctx.fillText(sub, px, py + r + 5 + 14 * Math.min(1.25, z));
        }
      };
      if (nd.kind === "container") {
        const col = risky ? riskColor(nd.r01) : "#416180";
        ctx.beginPath();
        ctx.rect(Math.round(px - r) + 0.5, Math.round(py - r) + 0.5, Math.round(r * 2), Math.round(r * 2));
        ctx.fillStyle = sel ? col : risky ? (nd.r01 > 0.62 ? "rgba(196,61,23,0.14)" : "rgba(89,128,166,0.1)") : "rgba(242,242,243,0.92)";
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = sel || hov ? 2.2 : 1.3;
        ctx.stroke();
        if (r > 11) {
          const t = Math.min(7, r * 0.42);
          ctx.strokeStyle = sel ? "#f2f2f3" : "rgba(29,31,32,0.45)";
          ctx.lineWidth = 1;
          for (const [cx, cy] of [[px - r, py - r], [px + r, py - r], [px - r, py + r], [px + r, py + r]] as const) {
            ctx.beginPath(); ctx.moveTo(cx - t, cy); ctx.lineTo(cx + t, cy); ctx.moveTo(cx, cy - t); ctx.lineTo(cx, cy + t); ctx.stroke();
          }
        }
        if (s.pin) {
          ctx.beginPath();
          ctx.arc(px - r - 5, py, 2.6, 0, Math.PI * 2);
          ctx.fillStyle = "#5980a6";
          ctx.fill();
        }
        if (nd.verbal && !risky) {
          ctx.beginPath();
          ctx.arc(px + r, py - r, 3.2, 0, Math.PI * 2);
          ctx.fillStyle = LINE.alert;
          ctx.fill();
        }
        label(nd.system);
      } else {
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fillStyle = sel ? (risky ? riskColor(nd.r01) : "#416180") : "#f2f2f3";
        ctx.fill();
        ctx.strokeStyle = risky ? riskColor(nd.r01) : "#749dc4";
        ctx.lineWidth = sel || hov ? 2.2 : 1.2;
        ctx.stroke();
        label(`${nd.placeN} places`);
      }
      ctx.globalAlpha = 1;
    }
  }

  /* ---------- camera ---------- */
  /** Frame the settled nodes, never below readable type (overflow can be panned). */
  fitToNodes() {
    const cv = this.canvas;
    if (!cv || !this.nodes.length) return;
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const n of this.nodes) {
      const s = this.ns[n.id];
      if (!s) continue;
      const px = n.tx ?? s.x, py = n.ty ?? s.y;
      x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py);
    }
    // keep clear of the caption at the top and the key along the bottom
    const top = this.insets.top, ah = Math.max(80, h - this.insets.top - this.insets.bottom);
    const pad = 96, bw = x1 - x0 + pad * 2, bh = y1 - y0 + pad * 2;
    const floor = this.nodes.length <= 12 ? 0.46 : 0.62;
    const z = Math.max(floor, Math.min(1.45, Math.min(w / bw, ah / bh)));
    this.cam.z = z;
    this.cam.x = bw * z <= w ? w / 2 - ((x0 + x1) / 2) * z : pad * z - x0 * z;
    this.cam.y = bh * z <= ah ? top + ah / 2 - ((y0 + y1) / 2) * z : top + pad * z - y0 * z;
    this.autofitted = true;
  }

  private centerOn(id: string) {
    const cv = this.canvas;
    if (!cv || !cv.clientWidth) return;
    let p: Pt | undefined = this.ns[id];
    if (id.startsWith("e:")) {
      const pts = this.routes[this.lineIndex[id] ?? -1];
      if (pts?.length) p = pts[Math.floor(pts.length / 2)];
    }
    if (!p) return;
    this.cam.x = cv.clientWidth / 2 - p.x * this.cam.z;
    this.cam.y = cv.clientHeight / 2 - p.y * this.cam.z;
  }

  /** Bring the selected container, field or line to the middle of the board ("Center on this"). */
  centerOnSelected() {
    if (!this.state.selected) return;
    this.centerOn(this.state.selected);
    this.userMoved = true;
    this.frame(0);
  }

  /** Where the camera is (for tests: clicking must not move the map). */
  camera() {
    return { ...this.cam };
  }

  /** A picture of the board as it is now (no hover highlight), for printing. Null if nothing is drawn. */
  snapshot(): string | null {
    const cv = this.canvas;
    if (!cv || !cv.width || !this.nodes.length) return null;
    const hover = this.state.hover;
    this.state = { ...this.state, hover: null };
    this.draw();
    let url: string | null = null;
    try {
      url = cv.toDataURL("image/png");
    } catch {
      url = null;
    }
    this.state = { ...this.state, hover };
    return url;
  }

  resetView() {
    this.userMoved = false;
    this.fitToNodes();
    this.setState({ selected: null, q: "" });
  }

  retidy() {
    Object.values(this.ns).forEach((s) => (s.pin = false));
    this.layout();
    for (let i = 0; i < 40; i++) this.tick();
    this.frame(0);
  }

  /** Zoom by a factor around the middle of the board (for the keyboard and the +/- buttons). */
  zoomBy(f: number) {
    const cv = this.canvas;
    if (!cv) return;
    const mx = cv.clientWidth / 2, my = cv.clientHeight / 2;
    const nz = Math.max(0.25, Math.min(3.2, this.cam.z * f));
    const k = nz / this.cam.z;
    this.cam.x = mx - (mx - this.cam.x) * k;
    this.cam.y = my - (my - this.cam.y) * k;
    this.cam.z = nz;
    this.userMoved = true;
    this.frame(0);
  }

  panBy(dx: number, dy: number) {
    this.cam.x += dx;
    this.cam.y += dy;
    this.userMoved = true;
    this.frame(0);
  }

  /* ---------- canvas and events ---------- */
  private frame(dt: number) {
    this.t += dt;
    try {
      this.tick();
      this.draw();
    } catch {
      /* a bad frame must not stop the board */
    }
    this.lastFrame = Date.now();
  }

  attach(cv: HTMLCanvasElement) {
    if (this.canvas === cv) return;
    this.detach();
    this.canvas = cv;
    this.ctx = cv.getContext("2d");
    this.fitToNodes();

    const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement | Window, type: K, fn: (ev: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      el.addEventListener(type, fn as EventListener, opts);
      this.cleanup.push(() => el.removeEventListener(type, fn as EventListener));
    };
    const toWorld = (ev: MouseEvent) => {
      const rc = cv.getBoundingClientRect();
      return { x: (ev.clientX - rc.left - this.cam.x) / this.cam.z, y: (ev.clientY - rc.top - this.cam.y) / this.cam.z };
    };
    const pick = (p: { x: number; y: number }) => {
      let best: ANode | null = null, bd = 40;
      for (const n of this.nodes) {
        const s = this.ns[n.id];
        if (!s) continue;
        const d = Math.hypot(s.x - p.x, s.y - p.y);
        const rr = n.kind === "container" ? 26 + (n.inN + n.outN) * 0.5 : 16;
        if (d < rr && d < bd) { bd = d; best = n; }
      }
      return best;
    };

    let drag: { x: number; y: number; moved: number; node: ANode | null } | null = null;
    on(cv, "mousedown", (ev) => {
      const node = pick(toWorld(ev));
      drag = { x: ev.clientX, y: ev.clientY, moved: 0, node };
      if (node) { this.dragging = true; cv.style.cursor = "grabbing"; }
    });
    on(cv, "dblclick", (ev) => {
      const n = pick(toWorld(ev));
      const s = n ? this.ns[n.id] : undefined;
      if (s) { s.pin = false; this.kick(); this.frame(0); }
    });
    on(window, "mouseup", (ev) => {
      if (drag && drag.moved < 5 && ev.target === cv) {
        const p = toWorld(ev), n = pick(p);
        this.setState({ selected: n ? n.id : this.lineAt(p, 7 / this.cam.z), hoverLine: null });
      }
      if (drag?.node && drag.moved >= 5) {
        const s = this.ns[drag.node.id];
        if (s) { s.pin = true; s.vx = 0; s.vy = 0; }
        this.kick();
      }
      this.dragging = false;
      cv.style.cursor = "";
      drag = null;
    });
    on(cv, "mousemove", (ev) => {
      if (drag) {
        drag.moved += Math.abs(ev.clientX - drag.x) + Math.abs(ev.clientY - drag.y);
        if (drag.node) {
          const p = toWorld(ev), s = this.ns[drag.node.id];
          if (s) { s.x = p.x; s.y = p.y; s.vx = 0; s.vy = 0; s.pin = true; }
        } else {
          this.cam.x += ev.clientX - drag.x;
          this.cam.y += ev.clientY - drag.y;
          this.userMoved = true;
        }
        drag.x = ev.clientX;
        drag.y = ev.clientY;
        this.frame(0);
        return;
      }
      const p = toWorld(ev), n = pick(p);
      const line = n ? null : this.lineAt(p, 7 / this.cam.z);
      const rc = cv.getBoundingClientRect();
      this.pointer = { x: ev.clientX - rc.left, y: ev.clientY - rc.top };
      cv.style.cursor = n ? "move" : line ? "pointer" : "";
      if ((n?.id ?? null) !== this.state.hover || line !== this.state.hoverLine) this.setState({ hover: n?.id ?? null, hoverLine: line });
      else if (line) this.onChange();
    });
    on(cv, "mouseleave", () => {
      this.pointer = null;
      if (this.state.hover || this.state.hoverLine) this.setState({ hover: null, hoverLine: null });
    });
    on(cv, "wheel", (ev) => {
      ev.preventDefault();
      const rc = cv.getBoundingClientRect();
      const mx = ev.clientX - rc.left, my = ev.clientY - rc.top;
      const nz = Math.max(0.25, Math.min(3.2, this.cam.z * Math.exp(-ev.deltaY * 0.0016)));
      const k = nz / this.cam.z;
      this.cam.x = mx - (mx - this.cam.x) * k;
      this.cam.y = my - (my - this.cam.y) * k;
      this.cam.z = nz;
      this.userMoved = true;
      this.frame(0);
    }, { passive: false });

    if (typeof ResizeObserver !== "undefined") {
      this.ro = new ResizeObserver(() => {
        if (!cv.clientWidth) return;
        if (!this.userMoved) this.fitToNodes();
        this.frame(0);
      });
      this.ro.observe(cv);
    }

    // paint one frame now, then animate. rAF is throttled in hidden tabs, so a slow timer keeps it alive.
    this.frame(0);
    const loop = () => {
      this.frame(1 / 60);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    this.iv = setInterval(() => {
      if (Date.now() - this.lastFrame >= 260) this.frame(0.2);
    }, 250);
  }

  detach() {
    cancelAnimationFrame(this.raf);
    clearInterval(this.iv);
    this.ro?.disconnect();
    this.ro = null;
    this.cleanup.forEach((f) => f());
    this.cleanup = [];
    this.canvas = null;
    this.ctx = null;
  }
}
