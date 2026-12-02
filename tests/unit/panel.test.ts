import { describe, expect, it } from "vitest";
import { sampleMap } from "../../src/model/sample";
import { byName, ensureContainer } from "../../src/model/map";
import { containerSummary, draftContainers, infoSummary, removeField, rename, setOwner, setParent } from "../../src/model/panel";

describe("side panel model", () => {
  it("summarises a container: fields used or not, extra writes, steps touched", () => {
    const m = sampleMap();
    const log = byName(m.containers, "Job Log row")!;
    const s = containerSummary(m, log);
    expect(s.fields.find((f) => f.name === "PO Number")?.used).toBe(false);
    expect(s.fields.find((f) => f.name === "Job Number")?.used).toBe(true);
    expect(s.extra).toEqual(expect.arrayContaining(["PO #", "Job No."]));
    expect(s.steps).toEqual([2]);
  });

  it("counts where information is used", () => {
    const m = sampleMap();
    const due = byName(m.information, "Due Date")!;
    const s = infoSummary(m, due.id);
    expect(s.actions).toBeGreaterThan(0);
    expect(s.holders).toBeGreaterThan(0);
  });

  it("renames, but never to an empty name", () => {
    const m = sampleMap();
    const p = byName(m.performers, "Planner")!;
    expect(rename(m, "performers", p.id, "  ")).toBe(false);
    expect(rename(m, "performers", p.id, " Scheduler ")).toBe(true);
    expect(p.name).toBe("Scheduler");
  });

  it("sets and clears an owner, creating the role if new", () => {
    const m = sampleMap();
    const c = m.containers[0]!;
    setOwner(m, c.id, "Office Manager");
    expect(byName(m.performers, "Office Manager")?.id).toBe(c.ownerId);
    setOwner(m, c.id, "");
    expect(c.ownerId).toBeNull();
  });

  it("nests by name and refuses loops in plain words", () => {
    const m = sampleMap();
    const a = ensureContainer(m, "Box A")!;
    const b = ensureContainer(m, "Box B")!;
    expect(setParent(m, a.id, "Box B")).toBe("");
    expect(a.parentId).toBe(b.id);
    expect(setParent(m, b.id, "Box A")).toBe("Box B already holds Box A, so it can't also sit inside it.");
    expect(setParent(m, a.id, "box a")).toBe("A container can't sit inside itself.");
    expect(setParent(m, a.id, "")).toBe("");
    expect(a.parentId).toBeNull();
  });

  it("removes a field and lists draft containers once", () => {
    const m = sampleMap();
    const c = m.containers.find((x) => x.fields.length)!;
    const f = c.fields[0]!;
    removeField(m, c.id, f);
    expect(c.fields).not.toContain(f);
    expect(draftContainers(["Job log", " job LOG ", "", "ERP"])).toEqual(["Job log", "ERP"]);
  });
});
