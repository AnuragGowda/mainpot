import { expect, test } from "@playwright/test";

test("an amount box takes only an amount, typed or pasted", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/create");
  await page.getByRole("button", { name: "Other", exact: true }).click();
  const box = page.getByLabel("Buy-in amount");
  const paste = async (text: string) => {
    await box.fill("");
    await page.evaluate((value) => navigator.clipboard.writeText(value), text);
    await box.press("ControlOrMeta+v");
  };

  await box.fill("");
  await box.pressSequentially("-1a2e,5+07");
  await expect(box).toHaveValue("12.50");

  // A refused key in the middle leaves the caret where it was.
  await box.press("Home");
  await box.press("ArrowRight");
  await box.pressSequentially("x.3");
  await expect(box).toHaveValue("132.50");

  await paste("$1,000");
  await expect(box).toHaveValue("1000");
  await paste("12,50");
  await expect(box).toHaveValue("12.50");
  await paste("-abc");
  await expect(box).toHaveValue("");
});
