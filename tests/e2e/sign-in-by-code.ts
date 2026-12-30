import { expect, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Reads the newest sign-in code from Mailpit, which belongs exclusively to
 * mainpot-e2e. Never send test emails through the production provider or save
 * codes in test evidence.
 */
export async function emailCode(request: APIRequestContext, email: string, previous = new Set<string>()) {
  let messageId = "";
  await expect.poll(async () => {
    const response = await request.get(`http://127.0.0.1:55324/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
    const body = await response.json() as { messages: { ID: string }[] };
    messageId = body.messages.find(message => !previous.has(message.ID))?.ID ?? "";
    return Boolean(messageId);
  }, { timeout: 20_000 }).toBe(true);
  previous.add(messageId);
  const response = await request.get(`http://127.0.0.1:55324/api/v1/message/${messageId}`);
  const code = (await response.json() as { Text: string }).Text.match(/\b\d{6}\b/)?.[0];
  if (!code) throw new Error("The local auth email did not contain a six-digit code.");
  return code;
}

/** Completes the sign-in form already on screen. The sixth digit submits it. */
export async function signInByCode(page: Page, email: string, previous = new Set<string>()) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  // A second code for one address is refused for a second (max_frequency in the test config).
  if (previous.size) await page.waitForTimeout(1_000);
  await page.getByRole("button", { name: "Send code", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.getByLabel("Code", { exact: true }).fill(await emailCode(page.request, email, previous));
}
