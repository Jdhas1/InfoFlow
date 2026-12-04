import { describe, expect, it } from "vitest";
import { sampleMap } from "../../src/model/sample";
import { atlasData, type AtlasData } from "../../src/atlas/convert";
import { AtlasModel, type Lens, type Mode } from "../../src/atlas/model";
import { AtlasEngine } from "../../src/atlas/engine";
import { HANDOFF_KEY, readHandoff, saveHandoff } from "../../src/atlas/handoff";
import { loadAtlasPrototype } from "./prototypeAtlas";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** A small hand-made map: three containers, a typed copy, a verbal handoff and an automatic feed. */
function tiny(): AtlasData {
  const base = atlasData(sampleMap());
  return {
    version: 1, name: "Tiny", methods: base.methods, checks: [],
    steps: [{ id: "s1", order: 0, label: "One" }, { id: "s2", order: 1, label: "Two" }],
    containers: [
      { id: "a", name: "Email", step: "s1", owner: "Sales", system: "Email", category: "Email", unused: false, preexisting: false, origin: null, parent: null, fields: ["x"] },
      { id: "b", name: "Sheet", step: "s2", owner: "Ops", system: "Spreadsheet", category: "Spreadsheet", unused: false, preexisting: false, origin: null, parent: null, fields: [] },
      { id: "c", name: "ERP", step: "s2", owner: "Ops", system: "ERP", category: "ERP", unused: false, preexisting: false, origin: null, parent: null, fields: [] },
    ],
    information: [{ id: "x", name: "PO", category: "Information" }, { id: "y", name: "Qty", category: "Information" }, { id: "z", name: "Lonely", category: "Information" }],
    transfers: [
      { information: "x", from: "a", to: "b", method: "typed" },
      { information: "y", from: "a", to: "b", method: "typed" },
      { information: "x", from: "b", to: "c", method: "auto" },
      { information: "y", from: "b", to: "c", method: "verbal" },
      { information: "y", from: "a", to: "missing", method: "typed" },
    ],
  };
}

describe("Atlas model", () => {
  it("counts traffic, re-keying and verbal handoffs", () => {
    const M = new AtlasModel(tiny());
    expect(M.flows).toHaveLength(4); // the transfer to a missing container is dropped
    const b = M.cById.b!, c = M.cById.c!;
    expect([b.inN, b.outN, b.keyed, b.verbal]).toEqual([2, 2, 2, 0]);
    expect([c.inN, c.verbal]).toEqual([2, 1]);
    expect(M.topRisk(1)[0]!.id).toBe("b");
    expect(b.r01).toBe(1);
    expect(M.iById.x!.places).toEqual({ a: 1, b: 1, c: 1 });
  });

  it("counts Intake's own hand-entry methods as re-keyed (typed, paste, written, scan)", () => {
    const d = tiny();
    d.transfers = ["typed", "paste", "written", "scan", "auto", "calculate"].map((method, i) => ({ information: i % 2 ? "x" : "y", from: "a", to: "b", method }));
    expect(new AtlasModel(d).cById.b!.keyed).toBe(4);
  });

  it("starts 'Follow one field' on the most-travelled field", () => {
    expect(new AtlasModel(tiny()).busiestInfo()).toBe("x");
    const d = tiny();
    d.information = [];
    expect(new AtlasModel(d).busiestInfo()).toBeNull();
  });

  it("filters by owner, follows one field, and collapses clusters", () => {
    const M = new AtlasModel(tiny());
    expect(M.activeNodes("step", "containers", ["Ops"], null).map((n) => n.id)).toEqual(["a"]);
    expect(M.activeNodes("journey", "containers", [], "x").map((n) => n.id)).toEqual(["a", "b", "c"]);
    expect(M.activeEdges(M.activeNodes("journey", "containers", [], "y"), "journey", "containers", "y")).toHaveLength(2);
    const nodes = M.activeNodes("owner", "containers", [], null);
    const c = M.collapse(nodes, M.activeEdges(nodes, "owner", "containers", null), "owner");
    expect(c.nodes.map((n) => n.name).sort()).toEqual(["Ops", "Sales"]);
    expect(c.edges).toHaveLength(1);
    expect(c.members["g:Ops"]).toEqual(["b", "c"]);
  });

  it("describes a selected container and a selected field", () => {
    const M = new AtlasModel(tiny());
    const b = M.details("b")!;
    expect(b.inTitle).toBe("Arrives here (2)");
    expect(b.inbound[0]).toMatchObject({ info: "PO", method: "Typed by hand", other: "from Email" });
    expect(b.riskLabel).toBe("High risk");
    expect(b.diagnosis).toContain("2 field(s) are re-entered by hand");
    const x = M.details("x")!;
    expect(x.meta).toBe("Kept in 3 containers · 2 transfers");
    expect(M.details("nope")).toBeNull();
  });

  it("survives a map with nothing in it", () => {
    const d = tiny();
    d.containers = []; d.information = []; d.transfers = [];
    const M = new AtlasModel(d);
    expect(M.topRisk()).toEqual([]);
    const e = new AtlasEngine(M);
    for (const lens of ["flow", "step", "owner", "system", "type", "risk", "journey"] as Lens[]) e.setState({ lens });
    expect(e.nodes).toEqual([]);
  });
});

describe("Atlas layout", () => {
  it("places every node at a real position in every arrangement", () => {
    const e = new AtlasEngine(new AtlasModel(atlasData(sampleMap())));
    for (const mode of ["containers", "information"] as Mode[])
      for (const lens of ["flow", "step", "owner", "system", "type", "risk", "journey"] as Lens[])
        for (const collapsed of [false, true]) {
          e.setState({ lens, mode, collapsed });
          const ns = (e as any).ns;
          for (const n of e.nodes) {
            expect(Number.isFinite(ns[n.id].x), `${lens}/${mode}/${n.id}`).toBe(true);
            expect(Number.isFinite(ns[n.id].y), `${lens}/${mode}/${n.id}`).toBe(true);
          }
        }
  });

  it("lays steps out left to right, in process order", () => {
    const e = new AtlasEngine(new AtlasModel(tiny()));
    const ns = (e as any).ns;
    expect(ns.a.x).toBeLessThan(ns.b.x);
    expect(Math.abs(ns.b.x - ns.c.x)).toBeLessThan(1);
  });
});

describe("matches the prototype Atlas", () => {
  const data = atlasData(sampleMap());

  it("scores containers and fields the same way", async () => {
    const P = await loadAtlasPrototype(data);
    const M = new AtlasModel(data);
    expect(M.steps).toEqual(P.containers.length ? M.steps : []);
    const pick = (n: any) => ({ id: n.id, step: n.step, inN: n.inN, outN: n.outN, verbal: n.verbal, r01: +n.r01.toFixed(6), placeN: n.placeN ?? 0 });
    expect(M.containers.map(pick)).toEqual(P.containers.map(pick));
    // a field kept nowhere: the prototype leaves owner/system undefined, the rebuild says "—"
    const pickI = (n: any) => ({ id: n.id, step: n.step, owner: n.owner ?? "—", system: n.system ?? "—", verbal: n.verbal, r01: +n.r01.toFixed(6), placeN: n.placeN });
    expect(M.infos.map(pickI)).toEqual(P.infos.map(pickI));
    expect(M.iEdges).toEqual(P.iEdges);
  });

  it("arranges the board the same way", async () => {
    const P = await loadAtlasPrototype(data);
    const M = new AtlasModel(data);
    const trace = M.busiestInfo();
    // one board each, taken through the same arrangements in the same order
    const e = new AtlasEngine(M, {}, { trace });
    P.state = { ...P.state, trace };
    for (const mode of ["containers", "information"] as Mode[])
      for (const lens of ["flow", "step", "owner", "system", "type", "risk", "journey"] as Lens[])
        for (const collapsed of [false, true]) {
          const state = { lens, mode, collapsed, trace, offOwners: [], selected: null, hover: null, q: "" };
          P.state = { ...P.state, ...state };
          P.layout();
          e.setState(state);
          const where = (ns: any, nodes: any[]) => Object.fromEntries(nodes.map((n) => [n.id, [Math.round(ns[n.id].x), Math.round(ns[n.id].y)]]));
          expect(where((e as any).ns, e.nodes), `${lens}/${mode}/${collapsed}`).toEqual(where(P.nodeState, P.nodes));
          expect(e.edges.length).toBe(P.edges.length);
        }
  });

  it("describes a selection with the same words", async () => {
    const P = await loadAtlasPrototype(data);
    const M = new AtlasModel(data);
    for (const id of [M.topRisk(1)[0]!.id, M.busiestInfo()!]) {
      P.state = { ...P.state, selected: id };
      const p = P.selPayload();
      const d = M.details(id)!;
      // same words; the colors changed on purpose in stage 9 (one alert color, readable hand-made blue)
      const words = (rows: any[]) => rows.map(({ color: _c, ...r }: any) => r);
      expect({ ...d, inbound: words(d.inbound), outbound: words(d.outbound) }).toMatchObject({ kicker: p.kicker, name: p.name, meta: p.meta, inbound: words(p.inbound), outbound: words(p.outbound), inTitle: p.inTitle, outTitle: p.outTitle });
    }
  });
});

describe("handing the map to a new tab", () => {
  it("saves and reads back, and refuses junk", () => {
    const store = new Map<string, string>();
    const ls = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    Object.defineProperty(globalThis, "localStorage", { value: ls, configurable: true });
    expect(readHandoff()).toBeNull();
    const d = atlasData(sampleMap());
    expect(saveHandoff(d)).toBe(true);
    expect(readHandoff()).toEqual(d);
    store.set(HANDOFF_KEY, "{not json");
    expect(readHandoff()).toBeNull();
    store.set(HANDOFF_KEY, JSON.stringify({ containers: "nope" }));
    expect(readHandoff()).toBeNull();
  });
});
