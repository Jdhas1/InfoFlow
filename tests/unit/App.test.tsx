import { describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { BrowserStore, LIB_KEY } from "../../src/storage/library";
import { serializeMap } from "../../src/storage/file";
import { sampleMap } from "../../src/model/sample";
import { FakeStorage } from "./fakeStorage";

function setup(storage = new FakeStorage()) {
  const store = new BrowserStore(storage);
  const utils = render(<App store={store} />);
  return { storage, store, ...utils };
}

async function importText(text: string) {
  const input = screen.getByTestId("import-input") as HTMLInputElement;
  const file = new File([text], "map.ifm.json", { type: "application/json" });
  await act(async () => {
    fireEvent.change(input, { target: { files: [file] } });
  });
}

const savedMaps = (s: FakeStorage) => Object.values(JSON.parse(s.getItem(LIB_KEY) ?? "{}")) as { map: { title: string; mapId: string } }[];

describe("start screen", () => {
  it("shows the version, the feedback link and the four ways to start", () => {
    setup();
    expect(screen.getAllByTestId("app-version")[0]).toHaveTextContent(/^Beta \d+\.\d+\.\d+/);
    expect(screen.getByTestId("feedback-link")).toHaveAttribute("href", "https://forms.gle/xAHyZWhbo1qJR9y36");
    expect(screen.getByRole("heading", { name: "START A MAP" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Job shop: quote to cash/ })).toBeInTheDocument();
    expect(screen.getByText("No saved maps yet.")).toBeInTheDocument();
  });

  it("warns when the browser won't store anything", () => {
    const s = new FakeStorage();
    s.blocked = true;
    setup(s);
    expect(screen.getByTestId("notice")).toHaveTextContent(/isn't letting InfoMapper save/);
  });
});

describe("blank map to workspace", () => {
  it("names the map, adds steps, starts capturing, and saves on this computer", () => {
    const { storage } = setup();
    fireEvent.click(screen.getByTestId("start-blank"));
    expect(fireEvent.click(screen.getByTestId("start-capturing"))).toBe(true);
    expect(screen.getByRole("alert")).toHaveTextContent("Add at least one step first.");

    const name = screen.getByTestId("map-name");
    fireEvent.change(name, { target: { value: "Order intake" } });
    fireEvent.blur(name);
    const add = screen.getByTestId("add-step");
    fireEvent.change(add, { target: { value: "Quote" } });
    fireEvent.keyDown(add, { key: "Enter" });
    fireEvent.change(add, { target: { value: "Order entry" } });
    fireEvent.keyDown(add, { key: "Enter" });
    fireEvent.click(screen.getByRole("button", { name: "Move Order entry earlier" }));
    fireEvent.change(add, { target: { value: "Invoice" } }); // typed but not added: still counted
    fireEvent.click(screen.getByTestId("start-capturing"));

    expect(screen.getByTestId("step-title")).toHaveTextContent("ORDER ENTRY");
    const nav = screen.getByRole("navigation", { name: "Steps" });
    expect(within(nav).getAllByRole("button").map((b) => b.textContent)).toEqual(["1Order entry", "2Quote", "3Invoice"]);
    expect(screen.getByTestId("save-status")).toHaveTextContent(/^Saved \d/);
    expect(savedMaps(storage).map((e) => e.map.title)).toEqual(["Order intake"]);
  });

  it("templates fill the steps, and an untitled map gets a name", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Office: order to invoice/ }));
    expect(screen.getAllByRole("listitem").length).toBeGreaterThanOrEqual(7);
    fireEvent.click(screen.getByTestId("start-capturing"));
    expect(screen.getByTestId("work-title")).toHaveValue("Untitled map");
  });

  it("shows a plain warning when storage is full", () => {
    const s = new FakeStorage();
    s.limit = 50;
    setup(s);
    fireEvent.click(screen.getByRole("button", { name: /Job shop/ }));
    fireEvent.click(screen.getByTestId("start-capturing"));
    expect(screen.getByTestId("save-status")).toHaveTextContent("Not saved here");
    expect(screen.getByTestId("banner-save-error")).toHaveTextContent(/full.*Save to file/);
  });
});

describe("importing", () => {
  it("explains a broken file", async () => {
    setup();
    await importText("not a map");
    expect(screen.getByTestId("import-error")).toHaveTextContent("can't be read as JSON");
  });

  it("opens a prototype file and says it was upgraded", async () => {
    const { storage } = setup();
    await importText(JSON.stringify({ ...JSON.parse(serializeMap(sampleMap())), schemaVersion: "4.0.0-draft" }));
    expect(screen.getByTestId("work-title")).toHaveValue("Dave's shop: order to floor");
    expect(screen.getByTestId("notice")).toHaveTextContent("format 4.0.0-draft");
    expect(savedMaps(storage).length).toBe(1);
  });

  it("asks to replace or keep both when the map is already saved", async () => {
    const storage = new FakeStorage();
    const m = sampleMap();
    new BrowserStore(storage).save(m, null);
    setup(storage);
    const file = serializeMap({ ...m, title: "From the file" });

    await importText(file);
    expect(screen.getByRole("dialog")).toHaveTextContent("already saved on this computer");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    await importText(file);
    fireEvent.click(screen.getByRole("button", { name: "Keep both" }));
    expect(screen.getByTestId("work-title")).toHaveValue("From the file (copy)");
    expect(savedMaps(storage).map((e) => e.map.title).sort()).toEqual(["Dave's shop: order to floor", "From the file (copy)"]);

    fireEvent.click(screen.getByRole("button", { name: /Maps/ }));
    await importText(file);
    fireEvent.click(screen.getByRole("button", { name: "Replace" }));
    expect(savedMaps(storage).map((e) => e.map.title).sort()).toEqual(["From the file", "From the file (copy)"]);
  });
});

describe("saved maps", () => {
  it("opens and deletes (with a confirm click)", () => {
    const storage = new FakeStorage();
    new BrowserStore(storage).save(sampleMap(), null);
    setup(storage);
    const list = screen.getByTestId("saved-list");
    expect(list).toHaveTextContent("7 steps · 14 actions");
    fireEvent.click(within(list).getByRole("button", { name: /^Delete/ }));
    expect(savedMaps(storage).length).toBe(1);
    fireEvent.click(within(list).getByRole("button", { name: /^Confirm deleting/ }));
    expect(savedMaps(storage).length).toBe(0);
    expect(screen.getByText("No saved maps yet.")).toBeInTheDocument();
  });

  it("the sample isn't saved until it's changed", () => {
    const { storage } = setup();
    fireEvent.click(screen.getByTestId("open-sample"));
    expect(screen.getByTestId("save-status")).toHaveTextContent("Not saved yet");
    expect(savedMaps(storage).length).toBe(0);
    const title = screen.getByTestId("work-title");
    fireEvent.change(title, { target: { value: "My copy of Dave's" } });
    fireEvent.keyDown(title, { key: "Enter" });
    expect(savedMaps(storage).map((e) => e.map.title)).toEqual(["My copy of Dave's"]);
  });
});

describe("feedback link", () => {
  it("opens the form in a new tab once the address is set", async () => {
    const { FeedbackLink } = await import("../../src/app/Feedback");
    render(<FeedbackLink url="https://forms.example/beta" />);
    const a = screen.getByTestId("feedback-link");
    expect(a).toHaveAttribute("href", "https://forms.example/beta");
    expect(a).toHaveAttribute("target", "_blank");
    expect(a).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("says the link is coming when no address is set", async () => {
    const { FeedbackLink } = await import("../../src/app/Feedback");
    render(<FeedbackLink url="" />);
    expect(screen.getByTestId("feedback-placeholder")).toHaveTextContent(/coming soon/i);
  });
});
