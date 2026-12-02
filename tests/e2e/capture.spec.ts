import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

test("record, edit, confirm and keep actions", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Job shop: quote to cash/ }).click();
  await page.getByTestId("map-name").fill("Capture test");
  await page.getByTestId("start-capturing").click();

  await page.getByTestId("session-who").fill("Dave");
  await page.getByTestId("session-who").press("Enter");

  // Typed sentence.
  const line = page.getByTestId("draft-line");
  await line.fill("Customer Care Coordinator receives RFQ email from Customer");
  await line.press("Enter");
  await expect(page.getByTestId("action-card")).toHaveCount(1);
  await expect(line).toBeFocused();

  // Buttons and boxes, with the keyboard.
  await page.getByRole("button", { name: "Type / copy into" }).click();
  await page.getByRole("button", { name: "Typed by hand" }).click();
  await page.getByTestId("slot-items").fill("Part Number");
  await page.getByTestId("slot-items").press("Enter");
  await page.getByTestId("slot-from").fill("RFQ email");
  await page.getByTestId("slot-from").press("Enter");
  await page.getByTestId("slot-to").fill("Quote sheet");
  await page.getByTestId("slot-to").press("Enter");
  await page.getByTestId("slot-to").press("Enter");
  const cards = page.getByTestId("action-card");
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(1)).toContainText("Customer Care Coordinator (role) types Part Number from RFQ email into Quote sheet");
  await expect(cards.nth(1)).toContainText("per Dave · interview");

  // Edit the first one and mark it unsure.
  await page.getByRole("button", { name: /^Edit action 1/ }).click();
  await line.fill("Customer Care Coordinator receives RFQ email from Customer ?");
  await page.getByTestId("commit").click();
  await expect(cards.first()).toHaveClass(/is-unconfirmed/);
  await page.getByRole("button", { name: "Action 1 unconfirmed" }).click();
  await expect(cards.first()).not.toHaveClass(/is-unconfirmed/);

  // Still there after a reload, and in the saved file.
  await page.reload();
  await page.getByRole("button", { name: "Open Capture test" }).click();
  await expect(cards).toHaveCount(2);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("save-to-file").click()]);
  const saved = JSON.parse(readFileSync((await download.path())!, "utf8"));
  expect(saved.actions.map((a: { verb: string }) => a.verb)).toEqual(["receive", "copy"]);
  expect(saved.actions[1]).toMatchObject({ method: "typed", toldBy: "Dave", confirmed: true });
});
