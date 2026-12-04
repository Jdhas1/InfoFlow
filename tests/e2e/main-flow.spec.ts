import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

/**
 * The whole job, start to finish, the way a consultant would do it:
 * start a map, add steps, record actions, look at the map, save to a file, and open that file again.
 */
test("main flow: start, steps, capture, map, save to file, re-import", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");

  // 1. Start a blank map with three steps.
  await page.getByTestId("start-blank").click();
  await page.getByTestId("map-name").fill("Acme order desk");
  for (const s of ["Receive order", "Enter order", "Ship"]) {
    await page.getByTestId("add-step").fill(s);
    await page.getByTestId("add-step").press("Enter");
  }
  await page.getByTestId("start-capturing").click();
  await page.getByTestId("session-who").fill("Pat (order desk)");
  await page.getByTestId("session-who").press("Enter");

  // 2. Record actions by typing them.
  const line = page.getByTestId("draft-line");
  await line.fill("Order clerk receives order email from Customer");
  await page.getByLabel("Add information on order email").fill("PO Number, Quantity");
  await page.getByLabel("Add information on order email").press("Enter");
  await page.getByTestId("commit").click();
  await page.getByRole("button", { name: "Next step" }).click();
  await line.fill("Order clerk types PO Number, Quantity from order email into ERP order");
  await page.getByTestId("commit").click();
  await line.fill("Order clerk tells Quantity to Shipper");
  await page.getByTestId("commit").click();
  await expect(page.getByTestId("action-card")).toHaveCount(2);
  await expect(page.getByTestId("file-state")).toHaveText("Not in a file yet");

  // 3. The map shows the containers and the transfers between them.
  await page.getByTestId("view-map").click();
  await expect(page.getByTestId("atlas-counts")).toContainText("4 containers · 2 information items · 3 transfers");
  await page.getByRole("button", { name: "Text list" }).click();
  const text = page.getByTestId("atlas-text");
  await expect(text).toContainText("ERP order");
  await expect(text).toContainText("typed by hand");
  await expect(text).toContainText("Shipper (in their head)");
  await page.getByTestId("view-capture").click();

  // 4. Save to file; the reminder that it isn't in a file goes away.
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("save-to-file").click()]);
  await expect(page.getByTestId("file-state")).toHaveCount(0);
  const path = (await download.path())!;
  const saved = JSON.parse(readFileSync(path, "utf8"));
  expect(saved.title).toBe("Acme order desk");
  expect(saved.actions).toHaveLength(3);

  // 5. On a fresh computer (empty browser storage), the file opens with everything in it.
  await page.evaluate(() => localStorage.clear());
  await page.goto("/");
  await expect(page.getByTestId("saved-list")).toContainText("No saved maps yet");
  await page.getByTestId("import-input").setInputFiles(path);
  await expect(page.getByTestId("work-title")).toHaveValue("Acme order desk");
  await page.getByRole("button", { name: "Next step" }).click();
  await expect(page.getByTestId("action-card")).toHaveCount(2);
  await page.getByTestId("view-map").click();
  await expect(page.getByTestId("atlas-counts")).toContainText("4 containers · 2 information items · 3 transfers");
  expect(errors).toEqual([]);
});

test("a change in another tab is noticed, not silently overwritten", async ({ context }) => {
  const a = await context.newPage();
  await a.goto("/");
  await a.getByTestId("open-sample").click();
  await a.getByTestId("work-title").fill("Tab A title");
  await a.getByTestId("work-title").press("Enter");

  const b = await context.newPage();
  await b.goto("/");
  await b.getByRole("button", { name: "Open Tab A title" }).click();
  await b.getByTestId("work-title").fill("Tab B title");
  await b.getByTestId("work-title").press("Enter");

  const banner = a.getByTestId("banner-conflict");
  await expect(banner).toBeVisible();
  await banner.getByRole("button", { name: "Use that version" }).click();
  await expect(a.getByTestId("work-title")).toHaveValue("Tab B title");
  await expect(banner).toHaveCount(0);
});

test("when the browser won't store anything, the work screen says so and offers Save to file", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("blocked", "SecurityError");
    };
  });
  await page.goto("/");
  await expect(page.getByTestId("notice")).toContainText("isn't letting InfoMapper save");
  await page.getByTestId("open-sample").click();
  await page.getByTestId("work-title").fill("Unsaved");
  await page.getByTestId("work-title").press("Enter");
  const banner = page.getByTestId("banner-save-error");
  await expect(banner).toContainText("Save to file");
  const [download] = await Promise.all([page.waitForEvent("download"), banner.getByRole("button", { name: "Save to file" }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.ifm\.json$/);
});
