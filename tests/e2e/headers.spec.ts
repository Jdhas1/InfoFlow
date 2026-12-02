import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

/** The headers Cloudflare will send for every page, read from public/_headers. */
function siteHeaders(): Record<string, string> {
  const lines = readFileSync("public/_headers", "utf8").split("\n");
  const out: Record<string, string> = {};
  let inAll = false;
  for (const line of lines) {
    if (/^\S/.test(line)) inAll = line.trim() === "/*";
    else if (inAll && line.trim()) {
      const i = line.indexOf(":");
      out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
  return out;
}

test("the app works under the hosting's security headers", async ({ page, context }) => {
  const headers = siteHeaders();
  expect(headers["Content-Security-Policy"]).toContain("default-src 'self'");
  await context.route("**/*", async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), ...headers } });
  });
  const problems: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(e.message));

  await page.goto("/");
  await page.getByTestId("open-sample").click();
  await page.getByTestId("draft-line").fill("Planner reads Due Date from ERP sales order");
  await page.getByTestId("commit").click();
  await page.getByTestId("view-map").click();
  await expect(page.getByTestId("atlas-canvas")).toBeVisible();
  // Fonts are bundled, so headings use Barlow Condensed even with outside loading blocked.
  expect(await page.evaluate(() => document.fonts.check("700 20px 'Barlow Condensed'"))).toBe(true);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("save-to-file").click()]);
  expect(download.suggestedFilename()).toMatch(/\.ifm\.json$/);
  const [tab] = await Promise.all([context.waitForEvent("page"), page.getByTestId("open-atlas-tab").click()]);
  await expect(tab.getByTestId("atlas-counts")).toBeVisible();
  expect(problems).toEqual([]);

  // And the policy really is in force: the page can't send anything to another site.
  const violated = await page.evaluate(async () => {
    let hit = "";
    document.addEventListener("securitypolicyviolation", (e) => (hit = e.violatedDirective));
    await fetch("https://example.com/").catch(() => undefined);
    await new Promise((r) => setTimeout(r, 100));
    return hit;
  });
  expect(violated).toBe("connect-src");
});
