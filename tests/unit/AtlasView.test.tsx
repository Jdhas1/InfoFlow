import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { BrowserStore } from "../../src/storage/library";
import { FakeStorage } from "./fakeStorage";
import { AtlasView } from "../../src/atlas/AtlasView";
import { atlasData } from "../../src/atlas/convert";
import { emptyMap } from "../../src/model/map";

beforeEach(() => {
  // jsdom has no drawing surface; the board simply draws nothing.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

function openMap() {
  render(<App store={new BrowserStore(new FakeStorage())} />);
  fireEvent.click(screen.getByTestId("open-sample"));
  fireEvent.click(screen.getByTestId("view-map"));
  return screen.getByTestId("atlas");
}

describe("Map view", () => {
  it("switches between Capture and the Atlas", () => {
    const atlas = openMap();
    expect(screen.getByTestId("atlas-counts")).toHaveTextContent("9 containers · 13 information items · 23 transfers");
    expect(within(atlas).getByRole("button", { name: "Process step" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByTestId("draft-line")).toBeNull();
    fireEvent.click(screen.getByTestId("view-capture"));
    expect(screen.queryByTestId("atlas")).toBeNull();
    expect(screen.getByTestId("draft-line")).toBeInTheDocument();
  });

  it("shows the details of the container most at risk", () => {
    const atlas = openMap();
    fireEvent.click(within(atlas).getAllByRole("button", { name: /rekeyed|verbal/ })[0]!);
    expect(within(atlas).getByRole("button", { name: "Risk & bottlenecks" })).toHaveAttribute("aria-pressed", "true");
    const sel = screen.getByTestId("atlas-selection");
    expect(sel).toHaveTextContent("Router sheet");
    expect(sel).toHaveTextContent("High risk");
    expect(sel).toHaveTextContent("Arrives here (8)");
    fireEvent.click(within(sel).getByRole("button", { name: "Close" }));
    expect(screen.queryByTestId("atlas-selection")).toBeNull();
  });

  it("searches, filters by owner, and follows one field", () => {
    const atlas = openMap();
    fireEvent.change(within(atlas).getByLabelText("Search a container or field"), { target: { value: "job" } });
    expect(atlas).toHaveTextContent(/\d+ match/);
    fireEvent.change(within(atlas).getByLabelText("Search a container or field"), { target: { value: "zzz" } });
    expect(atlas).toHaveTextContent("No matches");

    const owner = within(atlas).getByRole("button", { name: "Machinist" });
    fireEvent.click(owner);
    expect(owner).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(within(atlas).getByRole("button", { name: "Follow one field" }));
    expect(screen.getByTestId("atlas-status")).toHaveTextContent(/^Following .+ through the process$/);
  });

  it("offers the same map as a text list", () => {
    const atlas = openMap();
    fireEvent.click(within(atlas).getByRole("button", { name: "Text list" }));
    const text = screen.getByTestId("atlas-text");
    expect(within(text).getByRole("heading", { name: "Most at risk" })).toBeInTheDocument();
    expect(within(text).getByRole("heading", { name: "Step 1: Receive PO" })).toBeInTheDocument();
    expect(text).toHaveTextContent("Leaves here (5)");
    expect(screen.queryByTestId("atlas-canvas")).toBeNull();
  });

  it("says when there is nothing to draw", () => {
    render(<AtlasView data={atlasData(emptyMap())} />);
    expect(screen.getByTestId("atlas-empty")).toHaveTextContent("Nothing to draw yet");
  });
});
