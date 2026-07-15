import { test, expect } from "@playwright/test";

test("all visible buttons are clickable without errors", async ({ page }) => {
  await page.goto("/");

  const buttons = page.locator("button:not([disabled])");
  const count = await buttons.count();
  for (let i = 0; i < count; ++i) {
    const btn = buttons.nth(i);
    const label = (await btn.textContent())?.trim() ?? `button-${i}`;
    console.log(`clicking ${label}`);
    await btn.click();
    // give the UI a moment to react
    await page.waitForTimeout(200);
  }

  // Verify we stayed on the same page (no navigation away)
  await expect(page).toHaveURL(/127\.0\.0\.1|localhost|truehieu\.eu\.cc/);
});