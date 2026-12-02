import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/** Automated accessibility check (labels, contrast, roles...) on one screen. */
async function check(page: Page, where: string) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const found = r.violations.map((v) => `${where}: ${v.id} (${v.impact}) ${v.help} -> ${v.nodes.slice(0, 4).map((n) => n.target.join(" ")).join(" | ")}`);
  expect(found, found.join("\n")).toEqual([]);
}

test("start screen", async ({ page }) => {
  await page.goto("/");
  await check(page, "start");
});

test("setup screen", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("start-blank").click();
  await check(page, "setup");
});

test("workspace, every side tab, and edit steps", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("open-sample").click();
  await page.getByTestId("draft-line").fill("Customer Care Coordinator receives RFQ email from Customer");
  await check(page, "capture");
  for (const name of ["Containers", "Information", "Who"]) {
    await page.getByRole("tab", { name }).click();
    await check(page, `tab ${name}`);
  }
  await page.getByRole("button", { name: "Edit steps" }).click();
  await check(page, "edit steps");
});

test("map view and text list", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("open-sample").click();
  await page.getByTestId("view-map").click();
  await page.locator(".atlas-risk-row").first().click();
  await check(page, "map");
  await page.getByRole("button", { name: "Text list" }).click();
  await check(page, "text list");
});
