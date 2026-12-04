import { expect, test } from "@playwright/test";

test("Print / Save as PDF: a print layout with the picture and the text list", async ({ page }, info) => {
  await page.goto("/");
  await page.getByTestId("open-sample").click();
  await page.getByTestId("view-map").click();
  await page.getByRole("button", { name: "Risk & bottlenecks" }).click();
  // Stand in for the browser's print dialog: note the call and leave the dialog "open".
  await page.evaluate(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => { (window as unknown as { printed: number }).printed++; };
  });
  await page.getByTestId("atlas-print").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);

  // On paper, only the sheet shows: title, the picture, then the text list.
  await page.emulateMedia({ media: "print" });
  const sheet = page.getByTestId("print-sheet");
  await expect(sheet).toBeVisible();
  await expect(page.getByTestId("atlas")).toBeHidden();
  await expect(sheet.getByRole("heading", { level: 1 })).toHaveText("Dave's shop: order to floor");
  await expect(sheet).toContainText("Arranged by risk & bottlenecks");
  const img = sheet.getByRole("img");
  await expect(img).toBeVisible();
  expect(await img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(500);
  await expect(sheet.getByRole("heading", { name: "Step 1: Receive PO" })).toBeAttached();

  // Chromium can produce the PDF itself; it should be a few pages, not empty.
  const pdf = await page.pdf({ landscape: true, printBackground: true, path: info.outputPath("atlas.pdf") });
  expect(pdf.length).toBeGreaterThan(50_000);

  // When the dialog closes, the screen is back to normal.
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("atlas")).toBeVisible();
});

test("Print from the text list prints the text only", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("open-sample").click();
  await page.getByTestId("view-map").click();
  await page.getByRole("button", { name: "Text list" }).click();
  await page.evaluate(() => { window.print = () => {}; });
  await page.getByTestId("atlas-print").click();
  const sheet = page.getByTestId("print-sheet");
  await expect(sheet).toBeAttached();
  await expect(sheet.getByRole("img")).toHaveCount(0);
  await expect(sheet).toContainText("Most at risk");
});
