import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { App } from "../../src/app/App";
import { BrowserStore, LIB_KEY } from "../../src/storage/library";
import { FakeStorage } from "./fakeStorage";
import { cStatus } from "../../src/model/map";
import type { IfmMap } from "../../src/model/types";

function openSample() {
  const storage = new FakeStorage();
  render(<App store={new BrowserStore(storage)} />);
  fireEvent.click(screen.getByTestId("open-sample"));
  const saved = () => (Object.values(JSON.parse(storage.getItem(LIB_KEY) ?? "{}")) as { map: IfmMap }[])[0]!.map;
  return { saved };
}

const commitText = (el: HTMLElement, value: string) => {
  fireEvent.change(el, { target: { value } });
  fireEvent.keyDown(el, { key: "Enter" });
};
const tab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));

describe("What's on it", () => {
  it("lists contents on the containers in the action being recorded", () => {
    const { saved } = openSample();
    fireEvent.change(screen.getByTestId("draft-line"), { target: { value: "Customer Care Coordinator receives RFQ email from Customer" } });
    const card = screen.getByTestId("contents-card");
    expect(card).toHaveTextContent("RFQ email");
    expect(card).toHaveTextContent("New container");

    commitText(within(card).getByLabelText("Add information on RFQ email"), "Part Number, Quantity");
    commitText(within(card).getByLabelText("Format of RFQ email"), "Email");
    const c = saved().containers.find((x) => x.name === "RFQ email")!;
    expect(c.medium).toBe("Email");
    expect(cStatus(c)).toBe("listed");
    expect(c.fields).toHaveLength(2);
    expect(screen.getByTestId("contents-card")).toHaveTextContent("2 information items");

    fireEvent.click(within(screen.getByTestId("contents-card")).getByRole("button", { name: "List later" }));
    commitText(screen.getByLabelText("Who can tell you what's on RFQ email"), "Ask Customer Care");
    expect(saved().containers.find((x) => x.name === "RFQ email")).toMatchObject({ contents: "pending", contentsNote: "Ask Customer Care" });
  });

  it("nests containers and explains a loop", () => {
    const { saved } = openSample();
    fireEvent.change(screen.getByTestId("draft-line"), { target: { value: "Clerk files Quote PDF into Estimate package" } });
    const [quote, pkg] = screen.getAllByTestId("contents-card");
    commitText(within(pkg!).getByLabelText("Add a container inside Estimate package"), "Drawing");
    const m = saved();
    const parent = m.containers.find((x) => x.name === "Estimate package")!;
    expect(m.containers.find((x) => x.name === "Drawing")!.parentId).toBe(parent.id);
    commitText(within(quote!).getByLabelText("Add a container inside Quote PDF"), "Quote PDF");
    expect(screen.getByRole("alert")).toHaveTextContent("A container can't hold itself.");
  });

  it("marks a container as already existing, with who keeps it and where it comes from", () => {
    const { saved } = openSample();
    fireEvent.change(screen.getByTestId("draft-line"), { target: { value: "Planner reads Price from Price list" } });
    fireEvent.click(screen.getByLabelText("Already exists before this process"));
    commitText(screen.getByLabelText("Who keeps Price list up to date"), "Sales");
    commitText(screen.getByLabelText("Where Price list comes from"), "Sales sets prices yearly");
    const c = saved().containers.find((x) => x.name === "Price list")!;
    expect(c.preexisting).toBe(true);
    expect(c.preexistingNote).toBe("Sales sets prices yearly");
    expect(saved().performers.find((p) => p.id === c.ownerId)?.name).toBe("Sales");
  });
});

describe("Gaps tab", () => {
  it("lists gaps, fixes one, and jumps to the action", () => {
    const { saved } = openSample();
    const notListed = screen.getByTestId("gap-notListed");
    const before = within(notListed).getAllByRole("listitem").length;
    fireEvent.click(within(notListed).getAllByRole("button", { name: /^Define it/ })[0]!);
    expect(within(screen.getByTestId("gap-notListed")).getAllByRole("listitem").length).toBe(before - 1);

    const incomplete = screen.getByTestId("gap-incomplete");
    fireEvent.click(within(incomplete).getAllByRole("button")[0]!);
    expect(screen.getByTestId("step-title")).toHaveTextContent("OPEN JOB");
    expect(document.querySelector(".action-card.is-flash")).toHaveTextContent("how?");
    expect(saved().containers.length).toBeGreaterThan(0);
  });

  it("a container gap opens the Containers tab", () => {
    openSample();
    fireEvent.click(within(screen.getByTestId("gap-untouched")).getAllByRole("button")[0]!);
    expect(screen.getByRole("tab", { name: "Containers" })).toHaveAttribute("aria-selected", "true");
    expect(document.querySelector(".cont-row.is-flash")).not.toBeNull();
  });
});

describe("Containers and Information tabs", () => {
  it("renames a container and sets where it lives", () => {
    const { saved } = openSample();
    tab("Containers");
    commitText(screen.getByLabelText("Container name: Router sheet"), "Router");
    expect(saved().containers.some((c) => c.name === "Router")).toBe(true);
    const row = screen.getAllByTestId("container-row").find((r) => r.textContent?.includes("Touched at") && within(r).queryByDisplayValue("Router"))!;
    commitText(within(row).getByPlaceholderText(/Jobs SharePoint site/), "Job folder");
    const m = saved();
    const folder = m.containers.find((c) => c.name === "Job folder")!;
    expect(m.containers.find((c) => c.name === "Router")!.parentId).toBe(folder.id);
  });

  it("renames information", () => {
    const { saved } = openSample();
    tab("Information");
    commitText(screen.getByLabelText("Information name: Due Date"), "Ship Date");
    expect(saved().information.some((i) => i.name === "Ship Date")).toBe(true);
    expect(screen.getByLabelText("Information name: Ship Date").parentElement).toHaveTextContent(/actions? · defined on/);
  });
});

describe("Who tab", () => {
  it("the Edit button by Who opens the Who tab", () => {
    openSample();
    fireEvent.click(screen.getByTitle("Rename or retype a role, outside party or software"));
    expect(screen.getByRole("tab", { name: "Who" })).toHaveAttribute("aria-selected", "true");
  });

  it("asks before deleting someone who's in actions, and can move them instead", () => {
    const { saved } = openSample();
    tab("Who");
    fireEvent.click(screen.getByRole("button", { name: "Delete Planner" }));
    const ask = screen.getByRole("group", { name: "Delete Planner?" });
    expect(ask).toHaveTextContent("Planner is in 3 actions");
    fireEvent.change(within(ask).getByLabelText("Move its actions to"), { target: { value: (within(ask).getByRole("option", { name: "Machinist" }) as HTMLOptionElement).value } });
    const m = saved();
    expect(m.performers.some((p) => p.name === "Planner")).toBe(false);
    const machinist = m.performers.find((p) => p.name === "Machinist")!;
    const mentions = m.actions.filter((a) => [a.who, a.toWho, a.fromWho].includes(machinist.id)).length;
    expect(mentions).toBe(5); // 3 + 3, less one action where Planner tells Machinist
    expect(m.performers.length).toBe(5);
  });

  it("Delete anyway leaves those actions with nobody", () => {
    const { saved } = openSample();
    tab("Who");
    fireEvent.click(screen.getByRole("button", { name: "Delete ERP" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete anyway" }));
    expect(saved().performers.some((p) => p.name === "ERP")).toBe(false);
    expect(saved().actions.filter((a) => a.who === null).length).toBe(2);
  });

  it("renaming someone updates the session's Told by and the half-written action", () => {
    openSample();
    const told = screen.getByTestId("session-who");
    commitText(told, "Planner");
    fireEvent.change(screen.getByTestId("draft-who"), { target: { value: "Planner" } });
    tab("Who");
    commitText(screen.getByLabelText("Name: Planner"), "Scheduler");
    expect(screen.getByTestId("session-who")).toHaveValue("Scheduler");
    expect(screen.getByTestId("draft-who")).toHaveValue("Scheduler");
  });

  it("changes someone's kind", () => {
    const { saved } = openSample();
    tab("Who");
    fireEvent.change(screen.getByLabelText("Kind of Customer"), { target: { value: "software" } });
    expect(saved().performers.find((p) => p.name === "Customer")!.kind).toBe("software");
  });
});
