import { expect, test, type Page } from "@playwright/test";
import { signInWithFixture, type Fixture } from "./account-fixture";

test.use({ viewport: { width: 390, height: 664 } });

async function openInvite(page: Page) {
  await page.goto("/game/OWE234");
  await page.getByRole("button", { name: "Invite", exact: true }).click();
  return page.getByRole("dialog", { name: "Invite players" });
}

const table = (extra: Fixture = {}): Fixture => ({ owes: true, status: "active", ...extra });
const friend = (name: string) => ({ name, net: 0, games: 0 });

test("invites a friend from the list once", async ({ page, context, baseURL }) => {
  const { writes } = await signInWithFixture(context, baseURL!, table({ friends: [friend("Sam"), friend("Sam")] }));
  const sheet = await openInvite(page);
  await sheet.getByRole("button", { name: "Invite friends" }).click();
  await expect(sheet.getByRole("searchbox")).toHaveCount(0);
  await sheet.getByRole("button", { name: "Invite Sam (@friend1)" }).dblclick();
  await expect(sheet.getByRole("button", { name: "Invited Sam (@friend1)" })).toBeVisible();
  expect(writes.filter((write) => write.path === "rpc/send_game_invite").map((write) => write.body))
    .toEqual([expect.objectContaining({ input_invitee_id: "friend1" })]);
  await expect(sheet.getByRole("link", { name: "Add friends" })).toHaveAttribute("href", "/dashboard#add-friends");
  await sheet.getByRole("button", { name: "Invite friends" }).click();
  await expect(sheet.getByRole("listitem")).toHaveCount(0);
});

test("searches friends from six up, with one panel open at a time", async ({ page, context, baseURL }) => {
  await signInWithFixture(context, baseURL!, table({ friends: ["Ana", "Ben", "Cal", "Dee", "Eli", "Fay"].map(friend) }));
  const sheet = await openInvite(page);
  await sheet.getByRole("button", { name: "Invite friends" }).click();
  await sheet.getByRole("searchbox", { name: "Search friends" }).fill("de");
  await expect(sheet.getByRole("listitem")).toHaveText(["DeeInvite"]);
  await sheet.getByRole("button", { name: "Add player" }).click();
  await expect(sheet.getByRole("searchbox")).toHaveCount(1);
  await expect(sheet.getByRole("searchbox", { name: "Player name" })).toBeVisible();
});

test("offers names from this host's earlier games and adds with the table's buy-in once", async ({ page, context, baseURL }) => {
  const { writes } = await signInWithFixture(context, baseURL!, table({ earlier: [["Devi", "riley", "Maya"], ["devi", "Noor"]] }));
  const sheet = await openInvite(page);
  await sheet.getByRole("button", { name: "Add player" }).click();
  // Riley already sits here and Maya is the host.
  await expect(sheet.getByRole("listitem")).toHaveText(["DeviAdd", "NoorAdd"]);
  await expect(sheet.getByRole("button", { name: "Close" })).toBeInViewport();
  await sheet.getByRole("button", { name: "Add Devi" }).dblclick();
  await expect(sheet.getByRole("button", { name: "Added Devi" })).toBeVisible();
  expect(writes.filter((write) => write.path === "rpc/add_host_player").map((write) => write.body))
    .toEqual([expect.objectContaining({ input_name: "Devi", input_buy_in: 20 })]);
});

test("never scrolls the sheet: only the open list does, and the QR code makes room", async ({ page, context, baseURL }) => {
  const names = ["Ana", "Ben", "Cal", "Dee", "Eli", "Fay", "Gus", "Hal", "Ivy"];
  await signInWithFixture(context, baseURL!, table({ earlier: [names], friends: names.map(friend) }));
  const sheet = await openInvite(page);
  const code = sheet.getByRole("img", { name: /QR code/ });
  for (const panel of ["Add player", "Invite friends"]) {
    await sheet.getByRole("button", { name: panel }).click();
    await expect(sheet.getByRole("listitem")).toHaveCount(9);
    await expect(code).toHaveCount(0);
    expect(await sheet.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
    expect(await sheet.getByRole("list").evaluate((element) => element.scrollHeight - element.clientHeight)).toBeGreaterThan(0);
    await expect(sheet.locator("[data-scroll-list]")).toHaveCSS("mask-image", /gradient/);
    await expect(sheet.getByRole("searchbox")).toBeInViewport({ ratio: 1 });
    await expect(sheet.getByRole("button", { name: "Close" })).toBeInViewport({ ratio: 1 });
    await sheet.getByRole("button", { name: panel }).click();
    await expect(code).toBeVisible();
  }
});
