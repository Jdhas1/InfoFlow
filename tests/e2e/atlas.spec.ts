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
  for (const name of ["Free flow", "Role / owner", "System of record", "Risk & bottlenecks", "Follow one field", "Process step"]) {
    await atlas.getByRole("button", { name, exact: true }).click();
  }
  await atlas.getByRole("button", { name: "Information fields" }).click();
  await atlas.getByRole("button", { name: "Collapse clusters" }).click();
  await atlas.getByRole("button", { name: "Containers" }).click();
  await atlas.getByRole("button", { name: "Collapse clusters" }).click();

  // Picking from "Most at risk" selects it and says why, without moving the map.
  await atlas.getByRole("button", { name: "Reset view" }).click();
  await atlas.locator(".atlas-risk-row").first().click();
  await expect(page.getByTestId("atlas-selection")).toContainText("Router sheet");
  await expect(page.getByTestId("atlas-reasons")).toContainText("Typed in by hand");

  // Pointing at a red line explains it; clicking it opens its details.
  await atlas.getByRole("button", { name: "Process step", exact: true }).click();
  await page.getByTestId("atlas-selection").getByRole("button", { name: "Close" }).click();
  const reds = await canvas.evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    const k = c.width / c.clientWidth, out: { x: number; y: number }[] = [];
    for (let y = 0; y < c.height; y++)
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4;
        if (Math.abs(d[i]! - 196) < 30 && Math.abs(d[i + 1]! - 61) < 30 && Math.abs(d[i + 2]! - 23) < 30 && d[i + 3]! > 200) out.push({ x: x / k, y: y / k });
      }
    return out;
  });
  expect(reds.length).toBeGreaterThan(10);
  let found = false;
  for (const p of reds.filter((_, i) => i % Math.max(1, Math.floor(reds.length / 80)) === 0)) {
    await canvas.hover({ position: p });
    const shown = await expect(page.getByTestId("atlas-tip")).toBeVisible({ timeout: 250 }).then(() => true, () => false);
    if (shown) {
      found = true;
      await expect(page.getByTestId("atlas-tip")).toContainText("→");
      await canvas.click({ position: p });
      await expect(page.getByTestId("atlas-selection")).toContainText(/Line · /);
      await expect(page.getByTestId("line-issue")).toContainText(/word of mouth|never recorded/);
      break;
    }
  }
  expect(found).toBe(true);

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
  await expect(tab.getByText("Dave's shop: Order to floor — InfoMapper Atlas", { exact: false })).toBeVisible();

  // Back to capture.
  await page.getByTestId("view-capture").click();
  await expect(page.getByTestId("draft-line")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the Atlas tab explains itself when there is no map to show", async ({ page }) => {
  await page.goto("/#atlas");
  await expect(page.getByTestId("atlas-missing")).toContainText("No map to show");
});
