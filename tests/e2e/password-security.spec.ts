import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";

const password = "fake-test-password-123";
const hash = createHash("sha1").update(password).digest("hex").toUpperCase();

test.beforeEach(async ({ page }) => {
  await page.route("https://password-test.invalid/**", async route => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, json: { id: "00000000-0000-4000-8000-000000000001", email: "test@example.invalid", app_metadata: {}, user_metadata: {}, aud: "authenticated", created_at: "2026-01-01T00:00:00Z" } });
  });
  await page.goto("/signin");
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Display name").fill("Test user");
  await page.getByLabel("Email").fill("test@example.invalid");
  await page.getByLabel("Password").fill(password);
});

test("known leaked password blocks account creation", async ({ page }) => {
  let signups = 0;
  page.on("request", request => { if (request.url().includes("/auth/v1/signup")) signups++; });
  await page.route("**/api/password-range", route => route.fulfill({ status: 200, body: `${hash.slice(5)}:5\r\n` }));
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.locator("p[role=alert]")).toContainText("appeared in a data breach");
  expect(signups).toBe(0);
});

test("unavailable lookup warns before allowing a second submission", async ({ page }) => {
  let signups = 0;
  page.on("request", request => { if (request.url().includes("/auth/v1/signup")) signups++; });
  await page.route("**/api/password-range", route => route.fulfill({ status: 503 }));
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.locator("p[role=alert]")).toContainText("Submit again");
  expect(signups).toBe(0);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByText("Check your inbox")).toBeVisible();
  expect(signups).toBe(1);
});

test("a changed password is checked again after an outage", async ({ page }) => {
  let checks = 0;
  await page.route("**/api/password-range", route => {
    checks++;
    return route.fulfill({ status: 503 });
  });
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.locator("p[role=alert]")).toContainText("Submit again");
  await page.getByLabel("Password").fill("another-fake-password");
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.locator("p[role=alert]")).toContainText("Submit again");
  expect(checks).toBe(2);
});

test("sign-in never calls the password check", async ({ page }) => {
  let checks = 0;
  await page.route("**/api/password-range", route => { checks++; return route.fulfill({ status: 503 }); });
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const authRequest = page.waitForRequest(request => request.url().includes("/auth/v1/token"));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await authRequest;
  expect(checks).toBe(0);
});

test("an unlisted password proceeds to account creation", async ({ page }) => {
  await page.route("**/api/password-range", route => route.fulfill({ status: 200, body: `${"F".repeat(35)}:1\r\n` }));
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByText("Check your inbox")).toBeVisible();
});

test("the shared stub covers pages in independent browser contexts", async ({ browser, baseURL }) => {
  const { createDeviceContext } = await import("./device-context");
  const context = await createDeviceContext(browser, { baseURL });
  try {
    const independent = await context.newPage();
    await independent.goto("/signin");
    const result = await independent.evaluate(async () => {
      const response = await fetch("/api/password-range", { method: "POST", body: "ABCDE" });
      return { status: response.status, body: await response.text() };
    });
    expect(result).toEqual({ status: 200, body: `${"0".repeat(35)}:0\r\n` });
  } finally {
    await context.close();
  }
});
