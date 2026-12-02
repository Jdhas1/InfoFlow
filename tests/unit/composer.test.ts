import { describe, expect, it } from "vitest";
import { addToSlot, emptyDraft, fieldSuggestions, parseLine, pickVerb, removeFromSlot, slotDefs, withPending } from "../../src/model/draft";
import { sampleMap } from "../../src/model/sample";

describe("composer helpers", () => {
  it("shows the right boxes for each verb", () => {
    expect(slotDefs(null)).toEqual([]);
    expect(slotDefs("copy").map((s) => [s.key, s.label, s.required])).toEqual([["items", "What", true], ["from", "From", true], ["to", "Into", true]]);
    expect(slotDefs("check").map((s) => [s.key, s.label, s.required])).toEqual([["items", "What", true], ["from", "Looked at", false], ["to", "Result into", false]]);
    expect(slotDefs("receive").map((s) => s.key)).toEqual(["objects"]);
    expect(slotDefs("print").map((s) => s.label)).toEqual(["Which", "As"]);
  });

  it("switching verb keeps what still fits", () => {
    const d = parseLine("Planner types Due Date from Customer PO into ERP sales order");
    const read = pickVerb(d, "read");
    expect(read.items.map((i) => i.name)).toEqual(["Due Date"]);
    expect(read.from).toEqual(["Customer PO"]);
    expect(read.to).toEqual([]);
    expect(read.method).toBeNull();
    const send = pickVerb(read, "send");
    expect(send.items).toEqual([]);
    expect(send.objects).toEqual([]);
    expect(pickVerb(send, "file").objects).toEqual([]);
    expect(pickVerb(d, "copy")).toBe(d);
  });

  it("adds names to boxes once, and removes them", () => {
    let d = pickVerb(emptyDraft("Planner"), "copy");
    d = addToSlot(d, "items", " Due  Date ")!;
    expect(addToSlot(d, "items", "due date")).toBe(d);
    expect(addToSlot(d, "items", "  ")).toBeNull();
    d = addToSlot(d, "from", "Customer PO")!;
    expect(d.items).toEqual([{ name: "Due Date", method: null }]);
    expect(removeFromSlot(d, "items", 0).items).toEqual([]);
    expect(removeFromSlot(d, "from", 0).from).toEqual([]);
  });

  it("text still typed in a box is included when saving", () => {
    const d = withPending(pickVerb(emptyDraft("Planner"), "copy"), { items: "Qty", to: "ERP", from: "" });
    expect(d.items.map((i) => i.name)).toEqual(["Qty"]);
    expect(d.to).toEqual(["ERP"]);
    expect(d.from).toEqual([]);
  });

  it("suggests information already listed on the containers involved", () => {
    const m = sampleMap();
    const withFields = m.containers.find((c) => c.fields.length > 1)!;
    let d = pickVerb(emptyDraft("Planner"), "read");
    d = addToSlot(d, "from", withFields.name)!;
    const all = fieldSuggestions(m, d);
    expect(all.length).toBe(withFields.fields.length);
    d = addToSlot(d, "items", all[0]!)!;
    expect(fieldSuggestions(m, d)).toEqual(all.slice(1));
  });
});
