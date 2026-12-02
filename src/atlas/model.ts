/**
 * The Atlas's picture of a map: containers, information, transfers, and the risk scores and
 * groupings it draws from. Pure data, no drawing. Ported from build(), activeNodes(), activeEdges(),
 * collapse(), groupKey() and selPayload() in design/v3/Information Flow Atlas.dc.html.
 */
import type { AtlasData } from "./convert";

export type Lens = "flow" | "step" | "owner" | "system" | "type" | "risk" | "journey";
export type Mode = "containers" | "information";

export interface MethodStyle {
  label: string;
  speed: number;
  risk: number;
  dash: number[] | null;
  color: string;
  ink: string;
}

/** Built-in styles; a map's own method list (from Intake) is merged over these. */
const BASE_METHODS: Record<string, MethodStyle> = {
  gen: { label: "Generated here", speed: 0.5, dash: null, risk: 0, color: "#416180", ink: "#416180" },
  auto: { label: "Copied automatically", speed: 0.58, dash: null, risk: 0.2, color: "#416180", ink: "#416180" },
  recv: { label: "Received", speed: 0.4, dash: null, risk: 0.5, color: "#416180", ink: "#416180" },
  scan: { label: "Scanned / re-entered", speed: 0.24, dash: [7, 6], risk: 1.5, color: "#749dc4", ink: "#2c455d" },
  key: { label: "Typed in by hand", speed: 0.17, dash: [7, 6], risk: 2.2, color: "#749dc4", ink: "#2c455d" },
  verbal: { label: "Verbal / tribal", speed: 0.1, dash: [2, 7], risk: 3.4, color: "#b4552f", ink: "#8f3f20" },
};

/**
 * Methods that mean someone re-entered the value by hand. The prototype only knew its demo ids
 * ("key", "scan"); Intake's own ids (typed, paste, written) are counted too, so "rekeyed" is right.
 */
const KEYED = new Set(["key", "scan", "typed", "paste", "written"]);

export interface ANode {
  id: string;
  name: string;
  kind: "container" | "info";
  idx: number;
  step: number;
  owner: string;
  system: string;
  cat: string;
  /** Containers: information ids it holds. */
  fields: string[];
  inN: number;
  outN: number;
  keyed: number;
  verbal: number;
  risk: number;
  r01: number;
  /** Information: container ids where it lives. */
  places: Record<string, 1>;
  placeN: number;
  group?: boolean;
  /** Layout targets (null = free). */
  tx?: number | null;
  ty?: number | null;
  ax?: number | null;
  _b?: number;
}

export interface Flow {
  info: string;
  from: string;
  to: string;
  method: string;
}

export interface AEdge {
  a: string;
  b: string;
  w: number;
  method: string;
  infos: string[];
}

export const LENSES: { k: Lens; label: string }[] = [
  { k: "flow", label: "Free flow" },
  { k: "step", label: "Process step" },
  { k: "owner", label: "Role / owner" },
  { k: "system", label: "System of record" },
  { k: "type", label: "Information type" },
  { k: "risk", label: "Risk & bottlenecks" },
  { k: "journey", label: "Follow one field" },
];

export const LENS_NOTES: Record<Lens, string> = {
  flow: "Anchored left-to-right by step, free vertically — things that exchange a lot pull together, so clumps and islands show up. Drag any node to place it; double-click to release.",
  journey: "One field, end to end. Pick it below: every container that keeps it, in step order, with how it got there.",
  step: "The same network, pulled into process order. Long backward arcs are rework loops.",
  owner: "Clustered by who owns the container. Lines crossing between clusters are handoffs between people.",
  system: "Clustered by system of record. A field appearing in several clusters is a field kept in several places.",
  type: "Clustered by what kind of information it is, regardless of who holds it or when.",
  risk: "Three bands by re-keying and verbal dependency, worst at the top — read it as a triage list.",
};

export class AtlasModel {
  name: string;
  steps: string[] = [];
  methods: Record<string, MethodStyle> = { ...BASE_METHODS };
  containers: ANode[] = [];
  infos: ANode[] = [];
  flows: Flow[] = [];
  cById: Record<string, ANode> = {};
  iById: Record<string, ANode> = {};
  iEdges: { a: string; b: string; w: number; method: string }[] = [];
  cEdges: { from: string; to: string; infos: string[]; worst: string }[] = [];

  constructor(d: AtlasData) {
    this.name = d.name || "Untitled map";
    const stepOrder: Record<string, number> = {};
    d.steps.forEach((s, i) => (stepOrder[s.id] = s.order ?? i));
    this.steps = [...d.steps].sort((a, b) => stepOrder[a.id]! - stepOrder[b.id]!).map((s) => s.label);
    for (const m of d.methods) {
      const base = this.methods[m.id] ?? BASE_METHODS.key!;
      this.methods[m.id] = {
        label: m.label,
        speed: m.speed ?? base.speed,
        risk: m.risk ?? base.risk,
        dash: m.style === "dotted" ? [2, 7] : m.style === "dashed" ? [7, 6] : null,
        color: m.style === "dotted" ? "#b4552f" : m.style === "dashed" ? "#749dc4" : "#416180",
        ink: m.style === "dotted" ? "#8f3f20" : m.style === "dashed" ? "#2c455d" : "#416180",
      };
    }
    const blank = { inN: 0, outN: 0, keyed: 0, verbal: 0, risk: 0, r01: 0, places: {}, placeN: 0 };
    this.containers = d.containers.map((c, i) => ({
      ...blank, places: {}, id: c.id, name: c.name, step: stepOrder[c.step] ?? 0, owner: c.owner, system: c.system,
      cat: c.category || c.owner, fields: c.fields ?? [], kind: "container", idx: i,
    }));
    this.containers.forEach((c) => (this.cById[c.id] = c));
    this.infos = d.information.map((n, i) => ({
      ...blank, places: {}, id: n.id, name: n.name, cat: n.category || "—", kind: "info", idx: i, step: 0, owner: "", system: "", fields: [],
    }));
    this.infos.forEach((n) => (this.iById[n.id] = n));
    this.flows = d.transfers
      .map((t) => ({ info: t.information, from: t.from, to: t.to, method: t.method }))
      .filter((f) => this.cById[f.from] && this.cById[f.to] && this.iById[f.info]);
    this.flows.forEach((f) => { if (!this.methods[f.method]) f.method = "key"; });
    this.build();
  }

  method(k: string): MethodStyle {
    return this.methods[k] ?? BASE_METHODS.key!;
  }

  private build() {
    for (const f of this.flows) {
      const m = this.method(f.method), a = this.cById[f.from]!, b = this.cById[f.to]!, inf = this.iById[f.info]!;
      a.outN++; b.inN++; a.risk += m.risk * 0.45; b.risk += m.risk;
      if (KEYED.has(f.method)) { b.keyed++; inf.keyed++; }
      if (f.method === "verbal") { b.verbal++; inf.verbal++; }
      inf.risk += m.risk; inf.places[f.from] = 1; inf.places[f.to] = 1;
    }
    // a field defined on a container lives there even if no recorded transfer moves it
    for (const c of this.containers) for (const f of c.fields) { const inf = this.iById[f]; if (inf) inf.places[c.id] = 1; }
    // each field inherits a dominant owner / system / step from the containers it lives in
    for (const n of this.infos) {
      const ps = Object.keys(n.places).map((p) => this.cById[p]!).filter(Boolean);
      const top = (field: "owner" | "system") => {
        const c: Record<string, number> = {};
        ps.forEach((x) => (c[x[field]] = (c[x[field]] ?? 0) + 1));
        return Object.keys(c).sort((a, b) => c[b]! - c[a]!)[0] ?? "—";
      };
      n.owner = top("owner");
      n.system = top("system");
      n.step = ps.length ? Math.round(ps.reduce((s, x) => s + x.step, 0) / ps.length) : 0;
    }
    // fields that travel together in the same transfer form bundles
    const pairs: Record<string, { a: string; b: string; w: number; method: string }> = {};
    const byTransfer: Record<string, Flow[]> = {};
    this.flows.forEach((f) => (byTransfer[`${f.from}>${f.to}`] ??= []).push(f));
    for (const list of Object.values(byTransfer)) {
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i]!, b = list[j]!;
          if (a.info === b.info) continue;
          const pk = a.info < b.info ? `${a.info}|${b.info}` : `${b.info}|${a.info}`;
          const worst = this.method(a.method).risk > this.method(b.method).risk ? a.method : b.method;
          const [pa, pb] = pk.split("|") as [string, string];
          const p = (pairs[pk] ??= { a: pa, b: pb, w: 0, method: worst });
          p.w++;
          if (this.method(worst).risk > this.method(p.method).risk) p.method = worst;
        }
    }
    this.iEdges = Object.values(pairs).filter((e) => e.w >= 2);
    const maxR = Math.max(0, ...this.containers.map((c) => c.risk)) || 1;
    this.containers.forEach((c) => (c.r01 = c.risk / maxR));
    const maxI = Math.max(0, ...this.infos.map((n) => n.risk)) || 1;
    this.infos.forEach((n) => { n.r01 = n.risk / maxI; n.placeN = Object.keys(n.places).length; });
    // aggregated container -> container edges
    const agg: Record<string, { from: string; to: string; infos: string[]; worst: string }> = {};
    for (const f of this.flows) {
      const k = `${f.from}>${f.to}`;
      const e = (agg[k] ??= { from: f.from, to: f.to, infos: [], worst: f.method });
      e.infos.push(f.info);
      if (this.method(f.method).risk > this.method(e.worst).risk) e.worst = f.method;
    }
    this.cEdges = Object.values(agg);
  }

  stepLabel(i: number): string {
    return this.steps[i] ?? `Step ${i + 1}`;
  }

  activeNodes(lens: Lens, mode: Mode, offOwners: string[], trace: string | null): ANode[] {
    if (lens === "journey") {
      const f = trace ? this.iById[trace] : undefined;
      if (!f) return [];
      return Object.keys(f.places).map((p) => this.cById[p]!).filter(Boolean).sort((a, b) => a.step - b.step);
    }
    const cs = this.containers.filter((c) => !offOwners.includes(c.owner));
    if (mode === "containers") return cs;
    const live = new Set(cs.map((c) => c.id));
    return this.infos.filter((n) => Object.keys(n.places).some((p) => live.has(p)));
  }

  activeEdges(nodes: ANode[], lens: Lens, mode: Mode, trace: string | null): AEdge[] {
    const live = new Set(nodes.map((n) => n.id));
    if (lens === "journey") return this.flows.filter((f) => f.info === trace).map((f) => ({ a: f.from, b: f.to, w: 1, method: f.method, infos: [f.info] }));
    if (mode === "containers")
      return this.cEdges.filter((e) => live.has(e.from) && live.has(e.to)).map((e) => ({ a: e.from, b: e.to, w: e.infos.length, method: e.worst, infos: e.infos }));
    return this.iEdges.filter((e) => live.has(e.a) && live.has(e.b)).map((e) => ({ a: e.a, b: e.b, w: Math.min(6, e.w), method: e.method, infos: [e.a, e.b] }));
  }

  groupKey(n: ANode, lens: Lens): string {
    if (n.group) return n.cat;
    if (n.kind === "info") {
      if (lens === "owner") return n.owner;
      if (lens === "system") return n.system;
      if (lens === "step") return this.stepLabel(n.step);
      return n.cat;
    }
    if (lens === "owner") return n.owner;
    if (lens === "system") return n.system;
    if (lens === "type") return n.cat;
    if (lens === "step" || lens === "journey") return this.stepLabel(n.step);
    return n.cat;
  }

  /** Merge nodes into one per group ("Collapse clusters"). */
  collapse(nodes: ANode[], edges: AEdge[], lens: Lens): { nodes: ANode[]; edges: AEdge[]; members: Record<string, string[]> } {
    const gs: Record<string, ANode[]> = {};
    const byNode: Record<string, string> = {};
    const members: Record<string, string[]> = {};
    for (const n of nodes) {
      const k = this.groupKey(n, lens);
      (gs[k] ??= []).push(n);
      byNode[n.id] = k;
    }
    const gnodes = Object.keys(gs).map((k, i): ANode => {
      const list = gs[k]!, cs = list.filter((n) => n.kind === "container");
      const sum = (f: "inN" | "outN" | "keyed" | "verbal") => list.reduce((s, n) => s + (n[f] || 0), 0);
      const id = `g:${k}`;
      members[id] = list.map((n) => n.id);
      return {
        id, name: k, kind: "container", group: true, idx: i,
        step: cs.length ? Math.round(cs.reduce((s, n) => s + n.step, 0) / cs.length) : 0,
        owner: cs[0]?.owner ?? "—", system: `${list.length} containers`, cat: k, fields: [],
        inN: sum("inN"), outN: sum("outN"), keyed: sum("keyed"), verbal: sum("verbal"), risk: 0,
        r01: list.reduce((s, n) => Math.max(s, n.r01 || 0), 0), places: {}, placeN: list.length,
      };
    });
    const agg: Record<string, AEdge> = {};
    const out: AEdge[] = [];
    for (const e of edges) {
      const a = byNode[e.a], b = byNode[e.b];
      if (!a || !b || a === b) continue;
      const k = `${a}>${b}`;
      const x = agg[k];
      if (x) {
        x.w += e.w;
        if (this.method(e.method).risk > this.method(x.method).risk) x.method = e.method;
        continue;
      }
      agg[k] = { a: `g:${a}`, b: `g:${b}`, w: e.w, method: e.method, infos: [] };
      out.push(agg[k]!);
    }
    return { nodes: gnodes, edges: out, members };
  }

  /** The detail panel for a selected container or field. */
  details(id: string) {
    const node = this.cById[id] ?? this.iById[id];
    if (!node) return null;
    const riskLabel = node.r01 > 0.62 ? "High risk" : node.r01 > 0.3 ? "Watch" : "Clean";
    const mk = (f: Flow, other: string) => {
      const m = this.method(f.method);
      return { info: this.iById[f.info]!.name, method: m.label, color: m.ink, other };
    };
    if (node.kind === "container") {
      const inbound = this.flows.filter((f) => f.to === id).map((f) => mk(f, `from ${this.cById[f.from]!.name}`));
      const outbound = this.flows.filter((f) => f.from === id).map((f) => mk(f, `to ${this.cById[f.to]!.name}`));
      const worst = node.verbal ? "verbal handoffs" : node.keyed ? "hand-keyed fields" : "automatic feeds";
      return {
        kicker: `Container · step ${node.step + 1} · ${this.stepLabel(node.step)}`,
        name: node.name, meta: `Owned by ${node.owner} · lives in ${node.system}`,
        tagA: `${node.inN} in`, tagB: `${node.outN} out`, risk: node.r01, riskLabel,
        inTitle: `Arrives here (${inbound.length})`, outTitle: `Leaves here (${outbound.length})`, inbound, outbound,
        diagnosis: `${node.keyed} field(s) are re-entered by hand and ${node.verbal} arrive verbally, so this container's dominant failure mode is ${worst}. Everything downstream inherits whatever error enters here.`,
      };
    }
    const chain = this.flows.filter((f) => f.info === id);
    return {
      kicker: `Information field · ${node.cat}`,
      name: node.name, meta: `Kept in ${node.placeN} containers · ${chain.length} transfers`,
      tagA: `${node.keyed} hand-keyed`, tagB: `${node.verbal} verbal`, risk: node.r01, riskLabel,
      inTitle: `Its whole journey (${chain.length})`, outTitle: "Where it lives",
      inbound: chain.map((f) => ({
        info: `${this.cById[f.from]!.name} → ${this.cById[f.to]!.name}`, method: this.method(f.method).label, color: this.method(f.method).ink,
        other: `step ${this.cById[f.from]!.step + 1} → ${this.cById[f.to]!.step + 1}`,
      })),
      outbound: Object.keys(node.places).map((p) => {
        const c = this.cById[p]!;
        return { info: c.name, method: c.system, color: "#5d5d60", other: `${c.owner} · step ${c.step + 1}` };
      }),
      diagnosis: `This one field is maintained in ${node.placeN} places. ${
        node.keyed ? `${node.keyed} of those copies are typed in by hand — each is a chance for the shop to run the wrong number.` : "It moves without manual re-entry, so the copies stay in step."
      }`,
    };
  }

  /**
   * The field "Follow one field" starts on: the one moved most often (the prototype took the first
   * field, which in a real map is often one that never moves).
   */
  busiestInfo(): string | null {
    let best: ANode | null = null, bestN = -1;
    for (const n of this.infos) {
      const hops = this.flows.filter((f) => f.info === n.id).length;
      if (hops > bestN) { best = n; bestN = hops; }
    }
    return best?.id ?? null;
  }

  topRisk(n = 6): ANode[] {
    return [...this.containers].sort((a, b) => b.r01 - a.r01).slice(0, n);
  }

  owners(): string[] {
    return [...new Set(this.containers.map((c) => c.owner))];
  }
}

export function riskColor(v: number): string {
  return v > 0.62 ? "#b4552f" : v > 0.3 ? "#597ea3" : "#94bce3";
}
/** The same three bands, at steps that stay readable as small text. */
export function riskInk(v: number): string {
  return v > 0.62 ? "#8f3f20" : v > 0.3 ? "#416180" : "#5d5d60";
}
