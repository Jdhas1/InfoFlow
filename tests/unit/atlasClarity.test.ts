/**
 * Stage 9: a clearer map. Lines get their own ends and route around boxes, one alert color means
 * "needs attention", lines and risky boxes explain themselves, and fields no longer get the
 * confusing "travel together" lines.
 */
import { describe, expect, it } from "vitest";
import { sampleMap } from "../../src/model/sample";
import { atlasData, type AtlasData } from "../../src/atlas/convert";
import { AtlasModel, LINE, type Lens } from "../../src/atlas/model";
import { AtlasEngine } from "../../src/atlas/engine";
import { obstaclesOf, routeLines, segHitsRect, STUB, type Box, type Pt } from "../../src/atlas/route";

/* eslint-disable @typescript-eslint/no-explicit-any */

function tiny(): AtlasData {
  const base = atlasData(sampleMap());
  const c = (id: string, name: string, step: string) => ({ id, name, step, owner: "Ops", system: name, category: name, unused: false, preexisting: false, origin: null, parent: null, fields: [] });
  return {
    version: 1, name: "Tiny", methods: base.methods, checks: [],
    steps: [{ id: "s1", order: 0, label: "One" }, { id: "s2", order: 1, label: "Two" }],
    containers: [c("a", "Email", "s1"), c("b", "Sheet", "s2"), c("c", "ERP", "s2")],
    information: [{ id: "x", name: "PO", category: "Information" }, { id: "y", name: "Qty", category: "Information" }],
    transfers: [
      { information: "x", from: "a", to: "b", method: "typed", by: "Pat", step: "s2" },
      { information: "y", from: "a", to: "b", method: "typed" },
      { information: "x", from: "b", to: "c", method: "auto" },
      { information: "y", from: "b", to: "c", method: "verbal" },
      { information: "x", from: "a", to: "c", method: "unknown" },
    ],
  };
}

describe("lines", () => {
  it("draws one line per pair and way of moving, so one problem doesn't paint the whole connection", () => {
    const M = new AtlasModel(tiny());
    const nodes = M.activeNodes("step", "containers", [], null);
    const lines = M.drawnEdges(nodes, "step", "containers", null);
    expect(lines.map((e) => `${e.a}>${e.b}:${e.method}:${e.w}`).sort()).toEqual(["a>b:typed:2", "a>c:unknown:1", "b>c:auto:1", "b>c:verbal:1"]);
    // the layout still pulls on one edge per pair, exactly as the approved prototype
    expect(M.activeEdges(nodes, "step", "containers", null)).toHaveLength(3);
  });

  it("draws no lines between information fields", () => {
    const M = new AtlasModel(atlasData(sampleMap()));
    const nodes = M.activeNodes("step", "information", [], null);
    expect(M.drawnEdges(nodes, "step", "information", null)).toEqual([]);
    const e = new AtlasEngine(M, {}, { mode: "information" });
    expect(e.lines).toEqual([]);
  });

  it("uses one alert color for voice and unrecorded moves, and marks hand-made moves as risky", () => {
    const M = new AtlasModel(tiny());
    for (const k of ["verbal", "unknown"]) expect(M.method(k)).toMatchObject({ alert: true, color: LINE.alert });
    for (const k of ["typed", "paste", "written", "scan"]) expect(M.method(k)).toMatchObject({ alert: false, manual: true, color: LINE.manual });
    for (const k of ["auto", "calculate"]) expect(M.method(k)).toMatchObject({ alert: false, manual: false, color: LINE.auto });
  });

  it("routes every line of the sample around the boxes and their labels, in every arrangement", () => {
    const e = new AtlasEngine(new AtlasModel(atlasData(sampleMap())));
    for (const lens of ["flow", "step", "owner", "system", "risk", "journey"] as Lens[])
      for (const collapsed of [false, true]) {
        e.setState({ lens, collapsed });
        const ns = (e as any).ns;
        const rects = e.nodes.flatMap((n) => obstaclesOf({ id: n.id, x: ns[n.id].x, y: ns[n.id].y, r: e.nodeR(n), hw: n.name.length * 3.2 + 4 }));
        const paths = e.linePaths();
        expect(paths.length).toBe(e.lines.length);
        for (const p of paths) {
          expect(p, `${lens}/${collapsed}`).not.toBeNull();
          for (let i = 1; i < p!.length; i++) {
            const a = p![i - 1]!, b = p![i]!;
            expect(Math.abs(a.x - b.x) < 0.01 || Math.abs(a.y - b.y) < 0.01, "right angles only").toBe(true);
            // the first and last pieces leave and enter the line's own boxes
            if (i === 1 || i === p!.length - 1) continue;
            for (const r of rects) expect(segHitsRect(a, b, r), `${lens}/${collapsed}: a line passes behind a box`).toBe(false);
          }
        }
      }
  });

  it("gives every line its own start and end point", () => {
    const e = new AtlasEngine(new AtlasModel(atlasData(sampleMap())));
    const ends = e.linePaths().flatMap((p) => [p![0]!, p![p!.length - 1]!]).map((q) => `${Math.round(q.x * 10)},${Math.round(q.y * 10)}`);
    expect(new Set(ends).size).toBe(ends.length);
  });

  it("keeps lines that share a stretch in separate lanes", () => {
    // three lines from one box to another box far to the right, with a box in the way
    const boxes: Record<string, Box> = {
      a: { id: "a", x: 0, y: 0, r: 20, hw: 20 },
      b: { id: "b", x: 400, y: 0, r: 20, hw: 20 },
      block: { id: "block", x: 200, y: 0, r: 20, hw: 20 },
    };
    const paths = routeLines(boxes, [{ a: "a", b: "b" }, { a: "a", b: "b" }, { a: "a", b: "b" }]) as Pt[][];
    const rects = obstaclesOf(boxes.block!);
    for (const p of paths) for (let i = 2; i < p.length - 1; i++) for (const r of rects) expect(segHitsRect(p[i - 1]!, p[i]!, r)).toBe(false);
    // no two lines run on top of each other
    const runs = paths.map((p) => p.slice(1, -1).map((q) => `${q.x},${q.y}`).join(" "));
    expect(new Set(runs).size).toBe(3);
    expect(paths[0]![0]!.x).toBe(20);
    expect(paths[0]![1]!.x).toBe(20 + STUB);
  });

  it("routes a large map quickly", () => {
    const d = tiny();
    d.steps = Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, order: i, label: `Step ${i + 1}` }));
    d.containers = Array.from({ length: 40 }, (_, i) => ({ ...d.containers[0]!, id: `k${i}`, name: `Container ${i}`, step: `s${i % 8}` }));
    d.transfers = Array.from({ length: 160 }, (_, i) => ({ information: i % 2 ? "x" : "y", from: `k${(i * 7) % 40}`, to: `k${(i * 13 + 5) % 40}`, method: ["typed", "auto", "verbal", "paste"][i % 4]! }));
    const e = new AtlasEngine(new AtlasModel(d));
    const t0 = performance.now();
    const paths = e.linePaths();
    expect(paths.every((p) => p && p.length >= 2)).toBe(true);
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});

describe("explaining risk", () => {
  it("says why a container is risky, worst first, tied to the line it comes from", () => {
    const M = new AtlasModel(tiny());
    const c = M.reasons("c");
    expect(c.map((r) => [r.fields.join(","), r.where, r.alert])).toEqual([
      ["Qty", "from Sheet", true],
      ["PO", "from Email", true],
    ]);
    expect(c[0]!.issue).toMatch(/word of mouth/);
    expect(c[1]!.issue).toMatch(/never recorded/);
    expect(c[0]!.line).toEqual({ a: "b", b: "c", method: "verbal" });
    // what arrives by hand, and what this container passes on by word of mouth
    const b = M.reasons("b");
    expect(b.map((r) => [r.fields.join(","), r.where])).toEqual([["Qty", "to ERP"], ["PO,Qty", "from Email"]]);
    expect(b[1]!.issue).toMatch(/Typed in by hand/);
    // Email: nothing risky arrives, but PO leaves it for ERP with no recorded method
    expect(M.reasons("a").map((r) => r.where)).toEqual(["to ERP"]);
  });

  it("says why a field is risky", () => {
    const M = new AtlasModel(tiny());
    expect(M.reasons("y").map((r) => r.where)).toEqual(["Sheet → ERP", "Email → Sheet"]);
  });

  it("names the ways a node is risky in a few words, including unrecorded moves", () => {
    const M = new AtlasModel(tiny());
    expect(M.riskSummary(M.cById.c!)).toBe("1 by voice · 1 unrecorded");
    expect(M.riskSummary(M.cById.b!)).toBe("2 by hand · 1 by voice"); // Sheet also passes Qty on by voice
    expect(M.riskSummary(M.cById.a!)).toBe("1 unrecorded");
    const d = tiny();
    d.transfers = [{ information: "x", from: "a", to: "b", method: "auto" }];
    expect(new AtlasModel(d).riskSummary(new AtlasModel(d).cById.b!)).toBe("nothing risky");
  });

  it("lists the riskiest fields when the map shows fields", () => {
    const M = new AtlasModel(tiny());
    expect(M.topRisk(2, "information").every((n) => n.kind === "info")).toBe(true);
    expect(M.topRisk(2).every((n) => n.kind === "container")).toBe(true);
  });

  it("describes a line: what moves on it, who moves it and when", () => {
    const M = new AtlasModel(tiny());
    const d = M.lineDetails({ a: "a", b: "b", w: 2, method: "typed", infos: [] });
    expect(d).toMatchObject({ from: "Email", to: "Sheet", method: "Typed by hand", manual: true, alert: false });
    expect(d.rows).toEqual([{ info: "PO", route: "", by: "by Pat at Two" }, { info: "Qty", route: "", by: "" }]);
    expect(M.lineDetails({ a: "a", b: "c", w: 1, method: "unknown", infos: [] }).issue).toMatch(/never recorded/);
  });

  it("the sample's red line into ERP is an unrecorded move, and says so", () => {
    const M = new AtlasModel(atlasData(sampleMap()));
    const email = M.containers.find((c) => c.name === "Customer PO email")!, erp = M.containers.find((c) => c.name === "ERP sales order")!;
    const d = M.lineDetails({ a: email.id, b: erp.id, w: 1, method: "unknown", infos: [] });
    expect(d.alert).toBe(true);
    expect(d.method).toBe("Method not recorded");
    expect(d.rows).toEqual([{ info: "Quantity", route: "", by: "by Customer Care Coordinator at Open job" }]);
  });
});

describe("the map stays put", () => {
  it("selecting something doesn't move the camera", () => {
    const e = new AtlasEngine(new AtlasModel(atlasData(sampleMap())), {}, { lens: "risk" });
    const before = e.camera();
    e.setState({ selected: e.nodes[0]!.id });
    e.setState({ selected: AtlasEngine.lineId(e.lines[0]!) });
    expect(e.camera()).toEqual(before);
    expect(e.lineById(e.state.selected)).toBe(e.lines[0]);
  });

  it("drops a selected line that the new arrangement doesn't draw", () => {
    const e = new AtlasEngine(new AtlasModel(atlasData(sampleMap())));
    e.setState({ selected: AtlasEngine.lineId(e.lines[0]!) });
    e.setState({ mode: "information" });
    expect(e.state.selected).toBeNull();
  });
});
