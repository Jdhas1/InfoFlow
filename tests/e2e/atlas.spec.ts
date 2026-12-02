import { expect, test } from "@playwright/test";

test("the Atlas map view, its details, and opening it in a new tab", async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByTestId("open-sample").click();
  await page.getByTestId("view-map").click();

  const atlas = page.getByTestId("atlas");
  const canvas = page.getByTestId("atlas-canvas");
  await expect(canvas).toBeVisible();
  // The board actually drew something.
  const inked = await canvas.evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i]! > 0) n++;
    return n;
  });
  expect(inked).toBeGreaterThan(1000);

  // Every arrangement draws without errors.
  for (const name of ["Free flow", "Role / owner", "System of record", "Information type", "Risk & bottlenecks", "Follow one field", "Process step"]) {
    await atlas.getByRole("button", { name, exact: true }).click();
  }
  await atlas.getByRole("button", { name: "Information fields" }).click();
  await atlas.getByRole("button", { name: "Collapse clusters" }).click();
  await atlas.getByRole("button", { name: "Containers" }).click();
  await atlas.getByRole("button", { name: "Collapse clusters" }).click();

  // Clicking a container on the board selects it.
  await atlas.getByRole("button", { name: "Reset view" }).click();
  await atlas.locator(".atlas-risk-row").first().click();
  await expect(page.getByTestId("atlas-selection")).toContainText("Router sheet");
  const box = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } }); // the selection is centred
  await expect(page.getByTestId("atlas-selection")).toContainText("Router sheet");

  // Keyboard: zoom and pan keep working, Escape clears the selection.
  await canvas.focus();
  await page.keyboard.press("+");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("atlas-selection")).toHaveCount(0);

  // Open in a new tab: same map, on its own page.
  const [tab] = await Promise.all([context.waitForEvent("page"), page.getByTestId("open-atlas-tab").click()]);
  await tab.waitForLoadState();
  await expect(tab.getByTestId("atlas-counts")).toHaveText("9 containers · 13 information items · 23 transfers");
  await expect(tab.getByText("Dave's shop: Order to floor — Information Flow Atlas", { exact: false })).toBeVisible();

  // Back to capture.
  await page.getByTestId("view-capture").click();
  await expect(page.getByTestId("draft-line")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the Atlas tab explains itself when there is no map to show", async ({ page }) => {
  await page.goto("/#atlas");
  await expect(page.getByTestId("atlas-missing")).toContainText("No map to show");
});
