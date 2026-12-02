import { expect, test } from "@playwright/test";

test("what's on it, gaps and the side panel", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("open-sample").click();

  // Record a received email and say what's on it.
  await page.getByTestId("draft-line").fill("Customer Care Coordinator receives RFQ email from Customer");
  const add = page.getByLabel("Add information on RFQ email");
  await add.fill("Part Number, Quantity");
  await add.press("Enter");
  await expect(page.getByTestId("contents-card")).toContainText("2 information items");
  await page.getByTestId("commit").click();
  await expect(page.getByTestId("action-card")).toHaveCount(2);

  // Fix a gap from the Gaps tab.
  const notListed = page.getByTestId("gap-notListed");
  await expect(notListed.getByRole("listitem")).toHaveCount(2);
  await notListed.getByRole("button", { name: /^Define it/ }).first().click();
  await expect(notListed.getByRole("listitem")).toHaveCount(1);

  // Jump from a gap to its action.
  await page.getByTestId("gap-incomplete").getByRole("button").first().click();
  await expect(page.getByTestId("step-title")).toHaveText("OPEN JOB");
  await expect(page.locator(".action-card.is-flash")).toBeVisible();

  // The new container is listed with its contents, and survives a reload.
  await page.getByRole("tab", { name: "Containers" }).click();
  await expect(page.getByLabel("Container name: RFQ email")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /^Open Dave's shop/ }).click();
  await page.getByRole("tab", { name: "Containers" }).click();
  const row = page.getByTestId("container-row").filter({ has: page.getByLabel("Container name: RFQ email") });
  await expect(row).toContainText("Part Number");
  await expect(row).toContainText("Quantity");
});
