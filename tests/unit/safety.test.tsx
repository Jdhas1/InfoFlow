import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { App } from "../../src/app/App";
import { ErrorBoundary } from "../../src/app/ErrorBoundary";
import { REMIND_AFTER_CHANGES, REMIND_AFTER_MS, SNOOZE_MS } from "../../src/app/useAppState";
import { BrowserStore, LIB_KEY, NEARLY_FULL_CHARS } from "../../src/storage/library";
import { sampleMap } from "../../src/model/sample";
import { updateMap } from "../../src/model/map";
import type { IfmMap } from "../../src/model/types";
import { FakeStorage } from "./fakeStorage";

beforeEach(() => {
  // jsdom can't create download links; pretend it can.
  URL.createObjectURL = vi.fn(() => "blob:test");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const commit = (el: HTMLElement, value: string) => {
  fireEvent.change(el, { target: { value } });
  fireEvent.keyDown(el, { key: "Enter" });
};
const rename = (t: string) => commit(screen.getByTestId("work-title"), t);
const saved = (s: FakeStorage) => JSON.parse(s.getItem(LIB_KEY) ?? "{}") as Record<string, { map: IfmMap; fileSavedAt?: string; savedAt: number }>;

function openSample(storage = new FakeStorage()) {
  render(<App store={new BrowserStore(storage)} />);
  fireEvent.click(screen.getByTestId("open-sample"));
  return storage;
}

describe("browser storage: remembering what is in a file", () => {
  it("keeps the file mark when the map is saved again, and reads it back", () => {
    const s = new FakeStorage();
    const store = new BrowserStore(s);
    const m = sampleMap();
    store.save(m, null);
    store.markFileSaved(m.mapId, m.modifiedAt);
    store.save(m, null);
    expect(store.load().library[m.mapId]!.fileSavedAt).toBe(m.modifiedAt);
    expect(store.usage()).toBeGreaterThan(1000);
    // marking a map that isn't saved here does nothing
    expect(store.markFileSaved("nope", "x").ok).toBe(true);
  });
});

describe("Save to file", () => {
  it("says when changes aren't in a file yet, and clears once saved", () => {
    const s = openSample();
    expect(screen.queryByTestId("file-state")).toBeNull(); // the untouched sample
    rename("Changed");
    expect(screen.getByTestId("file-state")).toHaveTextContent("Not in a file yet");
    fireEvent.click(screen.getByTestId("save-to-file"));
    expect(screen.queryByTestId("file-state")).toBeNull();
    const e = Object.values(saved(s))[0]!;
    expect(e.fileSavedAt).toBe(e.map.modifiedAt);
    rename("Changed again");
    expect(screen.getByTestId("file-state")).toBeInTheDocument();
  });

  it("the Maps list shows which maps aren't in a file", () => {
    openSample();
    rename("Listed");
    fireEvent.click(screen.getByRole("button", { name: /Maps/ }));
    expect(screen.getByTestId("saved-list")).toHaveTextContent("Not in a file yet");
    fireEvent.click(screen.getByRole("button", { name: "Save Listed to a file" }));
    expect(screen.getByTestId("saved-list")).not.toHaveTextContent("Not in a file yet");
  });

  it("explains when the browser refuses the download", () => {
    openSample();
    URL.createObjectURL = vi.fn(() => { throw new Error("blocked"); });
    fireEvent.click(screen.getByTestId("save-to-file"));
    expect(screen.getByTestId("notice")).toHaveTextContent("didn't start the download");
  });

  it("reminds after a run of changes, and can be put off", () => {
    openSample();
    for (let i = 0; i < REMIND_AFTER_CHANGES - 1; i++) rename(`Title ${i}`);
    expect(screen.queryByTestId("banner-reminder")).toBeNull();
    rename("One more");
    expect(screen.getByTestId("banner-reminder")).toHaveTextContent(/in a file yet/);
    fireEvent.click(screen.getByRole("button", { name: "Remind me later" }));
    expect(screen.queryByTestId("banner-reminder")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Save to file" })[0]!);
    expect(screen.queryByTestId("banner-reminder")).toBeNull();
  });

  it("reminds after a while with unsaved changes", () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    openSample();
    act(() => vi.advanceTimersByTime(1000)); // the clock is frozen; let it move so the change counts
    rename("Slow work");
    expect(screen.queryByTestId("banner-reminder")).toBeNull();
    act(() => vi.advanceTimersByTime(REMIND_AFTER_MS + 30_000));
    expect(screen.getByTestId("banner-reminder")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remind me later" }));
    act(() => vi.advanceTimersByTime(SNOOZE_MS - 60_000));
    expect(screen.queryByTestId("banner-reminder")).toBeNull();
    act(() => vi.advanceTimersByTime(REMIND_AFTER_MS));
    expect(screen.getByTestId("banner-reminder")).toBeInTheDocument();
  });
});

describe("storage problems", () => {
  it("warns before the browser's storage is full", () => {
    const s = new FakeStorage();
    s.setItem("ifm-library-v3-damaged-1", "x".repeat(NEARLY_FULL_CHARS));
    openSample(s);
    expect(screen.queryByTestId("banner-nearly-full")).toBeNull();
    rename("Big");
    expect(screen.getByTestId("banner-nearly-full")).toHaveTextContent("nearly full");
  });

  it("when saving fails, warns with a Save to file button and guards closing the tab", () => {
    const s = new FakeStorage();
    s.limit = 100;
    openSample(s);
    rename("Too big");
    expect(screen.getByTestId("banner-save-error")).toHaveTextContent("full");
    const ev = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
  });

  it("notices a newer copy saved in another tab and lets you pick", () => {
    const s = openSample();
    rename("Mine");
    const lib = saved(s);
    const id = Object.keys(lib)[0]!;
    const theirs = updateMap(lib[id]!.map, (m) => { m.title = "Theirs"; }, new Date(Date.now() + 60_000));
    lib[id] = { ...lib[id]!, map: theirs, savedAt: Date.now() + 60_000 };
    s.setItem(LIB_KEY, JSON.stringify(lib));
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: LIB_KEY, newValue: s.getItem(LIB_KEY) })); });
    expect(screen.getByTestId("banner-conflict")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Use that version" }));
    expect(screen.queryByTestId("banner-conflict")).toBeNull();
    expect(screen.getByTestId("work-title")).toHaveValue("Theirs");
  });

  it("keeps this version when asked, saving over the other tab's", () => {
    const s = openSample();
    rename("Mine");
    const lib = saved(s);
    const id = Object.keys(lib)[0]!;
    lib[id] = { ...lib[id]!, map: updateMap(lib[id]!.map, (m) => { m.title = "Theirs"; }, new Date(Date.now() + 60_000)) };
    s.setItem(LIB_KEY, JSON.stringify(lib));
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: LIB_KEY, newValue: s.getItem(LIB_KEY) })); });
    fireEvent.click(screen.getByRole("button", { name: "Keep this one" }));
    expect(saved(s)[id]!.map.title).toBe("Mine");
  });

  it("puts the open map back when storage is cleared elsewhere", () => {
    const s = openSample();
    rename("Keep me");
    s.clear();
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: null, newValue: null })); });
    expect(screen.getByTestId("notice")).toHaveTextContent("were cleared outside InfoMapper");
    expect(Object.values(saved(s))[0]!.map.title).toBe("Keep me");
  });
});

describe("when something breaks", () => {
  it("shows a plain message and still offers to save the map", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const Boom = () => { throw new Error("kaboom"); };
    render(<ErrorBoundary getMap={() => sampleMap()}><Boom /></ErrorBoundary>);
    expect(screen.getByTestId("crash")).toHaveTextContent("Something went wrong");
    expect(screen.getByTestId("crash")).toHaveTextContent("kaboom");
    fireEvent.click(screen.getByRole("button", { name: "Save the open map to a file" }));
    expect(URL.createObjectURL).toHaveBeenCalled();
  });
});
