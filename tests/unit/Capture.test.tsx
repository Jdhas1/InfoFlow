import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { BrowserStore, LIB_KEY } from "../../src/storage/library";
import { FakeStorage } from "./fakeStorage";
import type { IfmMap } from "../../src/model/types";

function startMap(steps = ["Quote", "Order entry"]) {
  const storage = new FakeStorage();
  render(<App store={new BrowserStore(storage)} />);
  fireEvent.click(screen.getByTestId("start-blank"));
  const add = screen.getByTestId("add-step");
  for (const s of steps) {
    fireEvent.change(add, { target: { value: s } });
    fireEvent.keyDown(add, { key: "Enter" });
  }
  fireEvent.click(screen.getByTestId("start-capturing"));
  const saved = () => (Object.values(JSON.parse(storage.getItem(LIB_KEY) ?? "{}")) as { map: IfmMap }[])[0]!.map;
  return { storage, saved };
}

const typeLine = (text: string) => fireEvent.change(screen.getByTestId("draft-line"), { target: { value: text } });
const pressEnter = (el: HTMLElement) => fireEvent.keyDown(el, { key: "Enter" });
const cards = () => screen.queryAllByTestId("action-card");

describe("recording actions", () => {
  it("records an action from a typed sentence, with the session's source", () => {
    const { saved } = startMap();
    const told = screen.getByTestId("session-who");
    fireEvent.change(told, { target: { value: "Dave" } });
    fireEvent.blur(told);
    fireEvent.click(within(screen.getByRole("group", { name: "Session type" })).getByRole("button", { name: "Floor walk" }));

    typeLine("Planner reads Due Date from ERP sales order");
    expect(screen.getByRole("button", { name: "Read / use" })).toHaveAttribute("aria-pressed", "true");
    pressEnter(screen.getByTestId("draft-line"));

    expect(cards()).toHaveLength(1);
    expect(cards()[0]).toHaveTextContent("Planner (role) reads Due Date from ERP sales order");
    expect(cards()[0]).toHaveTextContent("per Dave · floor walk");
    expect(screen.getByTestId("composer-notice")).toHaveTextContent("Action recorded.");
    // The person carries over to the next action.
    expect(screen.getByTestId("draft-who")).toHaveValue("Planner");
    const m = saved();
    expect(m.actions[0]).toMatchObject({ verb: "read", toldBy: "Dave", channel: "Floor walk", confirmed: true });
  });

  it("builds an action with the buttons and boxes", () => {
    startMap();
    fireEvent.change(screen.getByTestId("draft-who"), { target: { value: "Customer" } });
    fireEvent.click(screen.getByRole("button", { name: "Outside party" }));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    const which = screen.getByTestId("slot-objects");
    fireEvent.change(which, { target: { value: "RFQ email" } });
    pressEnter(which);
    expect(screen.getByRole("button", { name: "Remove RFQ email" })).toBeInTheDocument();
    expect(screen.getByTestId("draft-issue")).toHaveTextContent("Missing: sent to?");
    fireEvent.change(screen.getByLabelText("Sent to"), { target: { value: "Customer Care" } });
    expect(screen.getByTestId("draft-issue")).toHaveTextContent("");
    fireEvent.click(screen.getByTestId("commit"));
    expect(cards()[0]).toHaveTextContent("Customer (outside party) sends RFQ email to Customer Care");
  });

  it("Backspace in an empty box removes the last chip, and Enter on an empty box saves", () => {
    startMap();
    typeLine("Planner reads Due Date, Qty from ERP");
    const what = screen.getByTestId("slot-items");
    fireEvent.keyDown(what, { key: "Backspace" });
    expect(screen.queryByRole("button", { name: "Remove Qty" })).toBeNull();
    pressEnter(what);
    expect(cards()[0]).toHaveTextContent("Planner (role) reads Due Date from ERP");
  });

  it("text left in a box is not lost when saving", () => {
    startMap();
    typeLine("Planner reads Due Date");
    fireEvent.change(screen.getByTestId("slot-from"), { target: { value: "Job log" } });
    fireEvent.click(screen.getByTestId("commit"));
    expect(cards()[0]).toHaveTextContent("from Job log");
  });

  it("a copy whose items moved differently is saved as one action per way", () => {
    const { saved } = startMap();
    typeLine("Clerk types Part Number, Revision (paste) from Drawing into Router");
    expect(screen.getByTestId("commit")).toHaveTextContent("Save as 2");
    fireEvent.click(screen.getByTestId("commit"));
    expect(cards()).toHaveLength(2);
    expect(screen.getByTestId("composer-notice")).toHaveTextContent("Saved as 2 actions");
    expect(saved().actions.map((a) => a.method)).toEqual(["typed", "paste"]);
  });

  it("explains why an action can't be saved yet", () => {
    startMap();
    fireEvent.click(screen.getByTestId("commit"));
    expect(screen.getByTestId("draft-issue")).toHaveTextContent("Pick what they do first.");
    expect(cards()).toHaveLength(0);
  });

  it("'?' at the end marks it unsure; it can be confirmed later", () => {
    const { saved } = startMap();
    typeLine("Planner reads Due Date from ERP ?");
    expect(screen.getByRole("button", { name: /Unsure/ })).toHaveAttribute("aria-pressed", "true");
    pressEnter(screen.getByTestId("draft-line"));
    const toggle = screen.getByRole("button", { name: "Action 1 unconfirmed" });
    expect(cards()[0]).toHaveClass("is-unconfirmed");
    expect(cards()[0]).toHaveTextContent("Nobody recorded as telling us this");
    fireEvent.click(toggle);
    expect(saved().actions[0]!.confirmed).toBe(true);
  });

  it("a source and channel set on one action override the session", () => {
    const { saved } = startMap();
    typeLine("Planner reads Due Date from ERP");
    fireEvent.change(screen.getByTestId("draft-source"), { target: { value: "Shop binder" } });
    fireEvent.click(within(screen.getByRole("group", { name: "How you learned this" })).getByRole("button", { name: "Document" }));
    expect(screen.getByText("This action only")).toBeInTheDocument();
    pressEnter(screen.getByTestId("draft-line"));
    expect(saved().actions[0]).toMatchObject({ toldBy: "Shop binder", channel: "Document" });
  });
});

describe("changing recorded actions", () => {
  function withThree() {
    const r = startMap();
    for (const s of ["Planner reads Due Date from ERP", "Planner reads Qty from ERP", "Planner reads Part from ERP"]) {
      typeLine(s);
      pressEnter(screen.getByTestId("draft-line"));
    }
    return r;
  }

  it("edits an action in place", () => {
    const { saved } = withThree();
    fireEvent.click(screen.getByRole("button", { name: /^Edit action 2/ }));
    expect(screen.getByText("Edit action at Quote")).toBeInTheDocument();
    expect(screen.getByTestId("draft-line")).toHaveValue("Planner reads Qty from ERP");
    typeLine("Planner reads Quantity from ERP");
    fireEvent.click(screen.getByTestId("commit"));
    expect(cards().map((c) => c.textContent)).toEqual([
      expect.stringContaining("Due Date"), expect.stringContaining("Quantity"), expect.stringContaining("Part"),
    ]);
    expect(screen.getByTestId("composer-notice")).toHaveTextContent("Action updated.");
    expect(saved().actions).toHaveLength(3);
  });

  it("cancel edit leaves the action alone", () => {
    withThree();
    fireEvent.click(screen.getByRole("button", { name: /^Edit action 1/ }));
    typeLine("Planner reads Something else from ERP");
    fireEvent.click(screen.getByRole("button", { name: "Cancel edit" }));
    expect(cards()[0]).toHaveTextContent("Due Date");
    expect(screen.getByText("Record an action at Quote")).toBeInTheDocument();
  });

  it("reorders actions", () => {
    withThree();
    expect(screen.getByRole("button", { name: "Move action 1 up" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Move action 3 up" }));
    expect(cards()[1]).toHaveTextContent("Part");
    fireEvent.click(screen.getByRole("button", { name: "Move action 1 down" }));
    expect(cards().map((c) => c.textContent?.match(/reads (\w+)/)?.[1])).toEqual(["Part", "Due", "Qty"]);
  });

  it("deletes an action, with undo", () => {
    const { saved } = withThree();
    fireEvent.click(screen.getByRole("button", { name: "Delete action 2" }));
    expect(cards()).toHaveLength(2);
    expect(saved().actions).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(cards()[1]).toHaveTextContent("Qty");
    expect(saved().actions).toHaveLength(3);
  });
});

describe("moving between steps", () => {
  it("each step shows its own actions; arrows and the step list move between them", () => {
    startMap();
    typeLine("Planner reads Due Date from ERP");
    pressEnter(screen.getByTestId("draft-line"));
    typeLine("Planner reads Qty");
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect(screen.getByTestId("step-title")).toHaveTextContent("ORDER ENTRY");
    expect(cards()).toHaveLength(0);
    // A half-written action is not carried to another step.
    expect(screen.getByTestId("draft-line")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Next step" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Previous step" }));
    expect(cards()).toHaveLength(1);
  });

  it("adds a step from the step list and goes to it", () => {
    startMap();
    const box = screen.getByLabelText("New step at the end");
    fireEvent.change(box, { target: { value: "Invoice" } });
    pressEnter(box);
    expect(screen.getByTestId("step-title")).toHaveTextContent("INVOICE");
    expect(within(screen.getByRole("navigation", { name: "Steps" })).getByText("Invoice")).toBeInTheDocument();
  });

  it("shows a badge for steps with checks", () => {
    startMap();
    typeLine("Inspector checks Qty against Traveler");
    pressEnter(screen.getByTestId("draft-line"));
    expect(within(screen.getByRole("navigation", { name: "Steps" })).getByText("1 check")).toBeInTheDocument();
  });
});
