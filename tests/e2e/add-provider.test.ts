import { test, expect } from "@playwright/test";

/**
 * Verify that the "Thêm provider" button works and opens the provider form.
 */
test("Add Provider button opens a new provider form", async ({ page }) => {
  // Go to the dashboard root
  await page.goto("/");
  // wait for initial page load and network idle
  await page.waitForLoadState('networkidle');
  const htmlBefore = await page.content();
  console.log('---PAGE CONTENT START---');
  console.log(htmlBefore);
  console.log('---PAGE CONTENT END---');
  // Login using the admin password
  await page.getByPlaceholder('Nhập mật khẩu').fill('hieu2011@');
  // Click login button (contains text "Tiếp tục")
  await page.getByRole('button', { name: /Tiếp tục/ }).click();
  // Wait for the dashboard to appear
  await page.waitForSelector('.app-shell');

  // Click the navigation button that switches to the Providers view
  const providersNav = page.getByRole("button", { name: "Providers" }).first();
  await providersNav.waitFor({ state: "visible", timeout: 30000 });
  await providersNav.click();

  // Wait for the "Thêm provider" button to become visible (any of the three instances)
  const addProviderButton = page.getByRole("button", { name: "Thêm provider" }).first();
  await addProviderButton.waitFor({ state: "visible", timeout: 30000 });
  await addProviderButton.click();

  // After clicking, a form for a new provider should appear.
  // The form shows the input field for the provider name, which is always present when the form is open.
  const nameInput = page.getByLabel("Tên hiển thị");
  await expect(nameInput).toBeVisible();
});