import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

test("create a map, reload, save to file, and import it back", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("start-blank").click();
  await page.getByTestId("map-name").fill("Order intake at Dave's");
  await page.getByTestId("add-step").fill("Quote");
  await page.getByTestId("add-step").press("Enter");
  await page.getByTestId("add-step").fill("Receive PO");
  await page.getByTestId("add-step").press("Enter");
  await page.getByRole("textbox", { name: "Step 2 name" }).fill("Receive purchase order");
  await page.getByRole("textbox", { name: "Step 2 name" }).press("Enter");
  await page.getByTestId("start-capturing").click();

  await expect(page.getByTestId("step-title")).toHaveText("QUOTE");
  await expect(page.getByTestId("save-status")).toContainText("Saved Today");

  // Still there after closing and reopening the page.
  await page.reload();
  const row = page.getByRole("button", { name: "Open Order intake at Dave's" });
  await expect(row).toContainText("2 steps");
  await row.click();
  await expect(page.getByRole("navigation", { name: "Steps" })).toContainText("Receive purchase order");

  // Save to file gives a .ifm.json in the current format.
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("save-to-file").click()]);
  expect(download.suggestedFilename()).toBe("order-intake-at-dave-s.ifm.json");
  const path = await download.path();
  const saved = JSON.parse(readFileSync(path!, "utf8"));
  expect(saved.schemaVersion).toBe("4.0.0");

  // Importing it again asks before overwriting.
  await page.getByRole("button", { name: /Maps/ }).click();
  await page.getByTestId("import-input").setInputFiles(path!);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("already saved on this computer");
  await dialog.getByRole("button", { name: "Keep both" }).click();
  await expect(page.getByTestId("work-title")).toHaveValue("Order intake at Dave's (copy)");
  await page.getByRole("button", { name: /Maps/ }).click();
  await expect(page.getByTestId("saved-list").getByRole("listitem")).toHaveCount(2);
});

test("a broken file gets a plain-language error", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("import-input").setInputFiles({ name: "oops.ifm.json", mimeType: "application/json", buffer: Buffer.from('{"steps": []}') });
  await expect(page.getByTestId("import-error")).toContainText("older intake model");
});

test("the sample opens, and Edit steps works from the keyboard", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("open-sample").click();
  await expect(page.getByTestId("step-title")).toHaveText("RECEIVE PO");
  await page.getByRole("button", { name: "Edit steps" }).click();
  const drawer = page.getByRole("dialog", { name: "EDIT STEPS" });
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
});
