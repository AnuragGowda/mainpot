import { allPayments, fillBuyIn, openAddPlayer, players, title, addTyped } from "./room-helpers";
import { expect, test, type Page, type Browser } from "@playwright/test";
import { captureCopyAudit } from "./copy-audit";
import { createDeviceContext } from "./device-context";
import { signInByCode } from "./sign-in-by-code";
import { writeFile } from "node:fs/promises";
import { failureDiagnostics } from "./failure-diagnostics";

export async function checkAccountRecovery(browser: Browser, baseURL: string) {
  const first = await createDeviceContext(browser, { baseURL, reducedMotion: "reduce" });
  const second = await createDeviceContext(browser, { baseURL, reducedMotion: "reduce" });
  const host = await first.newPage();
  const resumed = await second.newPage();
  const email = `recovery-${crypto.randomUUID().slice(0, 8)}@example.com`;
  const profileName = email.split("@")[0];
  const messages = new Set<string>();
  const diagnostics = failureDiagnostics([host, resumed]);
  await diagnostics.ready;
  await host.addInitScript(() => {
    const events: { event: string; field: string; at: number; node: number | null; value: string | null; nameState: string | null; length: number | null; focused: boolean; selectionStart: number | null; selectionEnd: number | null; disabled: boolean | null; trusted?: boolean }[] = [];
    (window as unknown as { __mainpotCreateInputEvents: typeof events }).__mainpotCreateInputEvents = events;
    const nodes = new WeakMap<HTMLInputElement, number>();
    let nextNode = 0;
    const lastSnapshots = new Map<string, string>();
    const sample = (event: string, trusted?: boolean) => {
      for (const field of ["create-name", "create-buy-in"]) {
        const element = document.getElementById(field);
        const input = element instanceof HTMLInputElement ? element : null;
        if (input && !nodes.has(input)) nodes.set(input, ++nextNode);
        // Name values never enter uploaded artifacts. Classify only the known
        // synthetic fixture and retain selection/node timing for fill races.
        const state = { field, node: input ? nodes.get(input)! : null,
          value: field === "create-buy-in" ? input?.value ?? null : null,
          nameState: field !== "create-name" || !input ? null : input.value === "" ? "empty" : input.value === "Casey" ? "expected-fixture" : input.value === "CaseyCasey" ? "duplicated-fixture" : "other",
          length: input?.value.length ?? null, focused: document.activeElement === input,
          selectionStart: input?.selectionStart ?? null, selectionEnd: input?.selectionEnd ?? null,
          disabled: input?.disabled ?? null };
        const snapshot = JSON.stringify(state);
        if (event === "mutation" && snapshot === lastSnapshots.get(field)) continue;
        lastSnapshots.set(field, snapshot);
        events.push({ event, at: Math.round(performance.now()), ...state, ...(trusted === undefined ? {} : { trusted }) });
        if (events.length > 100) events.shift();
      }
    };
    for (const type of ["input", "change", "focus", "blur"]) {
      document.addEventListener(type, event => {
        if (event.target instanceof HTMLInputElement && ["create-name", "create-buy-in"].includes(event.target.id)) sample(type, event.isTrusted);
      }, true);
    }
    new MutationObserver(() => sample("mutation")).observe(document, {
      subtree: true, childList: true, attributes: true, attributeFilter: ["value", "disabled"],
    });
  });
  try {
    diagnostics.setPhase("account signup");
    await host.goto("/signin");
    await signInByCode(host, email, messages);
    await expect(host).toHaveURL(/dashboard/);
    diagnostics.setPhase("create recovery game");
    await host.goto("/create");
    await host.locator("#create-name").fill("Casey");
    await expect(host.locator("#create-name")).toHaveValue("Casey");
    await host.locator("#create-game-name").fill("Recovery regression");
    await expect(host.locator("#create-game-name")).toHaveValue("Recovery regression");
    await fillBuyIn(host, "20");
    await expect(host.locator("#create-buy-in")).toHaveValue("20");
    await expect(host.locator("#create-game-name")).toHaveValue("Recovery regression");
    await host.getByRole("button", { name: "Start game", exact: true }).click();
    await expect(host.getByRole("button", { name: "End game", exact: true })).toBeVisible();
    const gameUrl = host.url();
    // A game of one is not kept in Last games or Past games.
    const add = await openAddPlayer(host);
    await add.getByRole("searchbox", { name: "Player name" }).fill("Jordan");
    await addTyped(add, "Jordan");
    await expect(players(host).getByRole("listitem").filter({ hasText: "Jordan" })).toHaveCount(1);
    diagnostics.setPhase("second browser sign-in");
    await resumed.goto("/signin");
    await signInByCode(resumed, email, messages);
    await expect(resumed).toHaveURL(/dashboard/);
    await resumed.goto("/");
    const unfinished = resumed.getByRole("region", { name: "Open games" });
    await expect(unfinished).toContainText("Recovery regression");
    expect(await resumed.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(resumed.viewportSize()!.width);
    await resumed.screenshot({ path: `docs/audits/2026-09-26/evidence/dashboard-resume-${resumed.viewportSize()!.width}.png`, fullPage: true });
    await unfinished.getByRole("button", { name: "Open Recovery regression", exact: true }).click();
    await expect(resumed).toHaveURL(gameUrl);
    await expect(resumed.getByRole("button", { name: "End game", exact: true })).toBeVisible();
    await expect(resumed.locator("#join-prompt-name")).toHaveCount(0);
    // The recovered host can mutate and remains the same seat in the first browser.
    await resumed.getByRole("button", { name: "End game", exact: true }).click();
    await resumed.getByRole("button", { name: "Count chips" }).click();
    const cashout = resumed.getByRole("spinbutton", { name: "Cash-out amount for Casey" });
    await cashout.fill("20");
    await cashout.blur();
    const jordanCashout = resumed.getByRole("spinbutton", { name: "Cash-out amount for Jordan" });
    await jordanCashout.fill("20");
    await jordanCashout.blur();
    await expect(host.getByText(/^All \$[\d,.]+ counted\.$/)).toBeVisible();
    await resumed.getByRole("button", { name: "See who pays" }).click();
    await resumed.getByRole("button", { name: "Looks right" }).click();
    await expect(title(resumed)).toHaveText("Even");
    await expect(allPayments(resumed)).toHaveCount(0);
    await resumed.goto("/");
    await expect(resumed.getByRole("heading", { name: "Last games" })).toBeVisible();
    await expect(resumed.getByRole("region", { name: "Open games" })).toHaveCount(0);
    await resumed.goto("/dashboard");
    // An optional endpoint failure must not hide history or the user's profile.
    await resumed.route("**/rest/v1/account_deletion_requests**", route => route.fulfill({
      status: 400, contentType: "application/json", body: JSON.stringify({ message: "Injected optional section failure" }),
    }));
    await resumed.reload();
    await expect(resumed.getByText("Some parts could not load")).toBeVisible();
    await expect(resumed.getByRole("heading", { name: profileName, exact: true })).toBeVisible();
    await expect(resumed.getByText("No games yet. Finished games land here.")).toHaveCount(0);
    await resumed.getByRole("link", { name: "Settings" }).click();
    await resumed.getByRole("button", { name: "Delete account", exact: true }).click();
    await expect(resumed.getByText("Your deletion request could not load. Close this and retry.")).toBeVisible();
    await expect(resumed.getByRole("button", { name: "Request deletion", exact: true })).toHaveCount(0);
    await resumed.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    // A fresh load, so the banner is from a read that failed and not from memory.
    await resumed.goto("/dashboard");
    await expect(resumed.getByText("Some parts could not load")).toBeVisible();
    await resumed.unroute("**/rest/v1/account_deletion_requests**");
    await resumed.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(resumed.getByText("Some parts could not load")).toHaveCount(0);
    await resumed.getByRole("region", { name: "Past games" }).getByRole("link", { name: /Recovery regression/ }).click();
    await expect(title(resumed)).toHaveText("Even");
    await expect(resumed.getByRole("button", { name: "End game", exact: true })).toHaveCount(0);
    await resumed.goto("/dashboard/settings");
    await resumed.getByRole("button", { name: "Delete account", exact: true }).click();
    await resumed.getByRole("button", { name: "Request deletion", exact: true }).click();
    await expect(resumed.getByText(/Your deletion request is/)).toContainText("pending");
    await resumed.reload();
    await resumed.getByRole("button", { name: "Delete account", exact: true }).click();
    await expect(resumed.getByText(/Your deletion request is/)).toContainText("pending");
    await expect(resumed.getByRole("button", { name: "Request deletion", exact: true })).toHaveCount(0);
    await resumed.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await expect(resumed.getByRole("button", { name: "Export my data" })).toBeEnabled();
  } catch (error) {
    const createInput = await host.evaluate(() =>
      (window as unknown as { __mainpotCreateInputEvents?: unknown[] }).__mainpotCreateInputEvents ?? [],
    ).catch(() => []);
    // Capture numeric setup, synthetic-name classification and sanitized
    // metadata. Auth values, raw names, storage and snapshots stay private.
    try {
      await writeFile(test.info().outputPath("network-diagnostics.json"), JSON.stringify({ ...diagnostics.report(), createInput }, null, 2));
    } catch { /* Retain the triggering assertion as the primary failure. */ }
    throw error;
  } finally {
    await first.close();
    await second.close();
  }
}

export async function checkSavedFriendInvitation(browser: Browser, baseURL: string) {
  const contexts = await Promise.all([createDeviceContext(browser, { baseURL }), createDeviceContext(browser, { baseURL })]);
  const [host, friend] = await Promise.all(contexts.map(context => context.newPage()));
  const names = [`host-${Date.now()}`, `friend-${Date.now()}`];
  try {
    for (const [index, page] of [host, friend].entries()) {
      await page.goto("/signin");
      await signInByCode(page, `${names[index]}@example.com`);
      await expect(page).toHaveURL(/dashboard/);
      // An email account has no name for others until its owner gives one.
      await page.getByRole("link", { name: "Settings" }).click();
      await page.getByLabel("Name", { exact: true }).fill(names[index]);
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByText("Profile saved")).toBeVisible();
      await page.getByRole("link", { name: "Back to you" }).click();
      await expect(page.getByRole("heading", { name: names[index], exact: true })).toBeVisible();
    }
    await expect(host.getByRole("button", { name: "Add friends", exact: true })).toBeVisible();
    await captureCopyAudit(host, "friends-empty");
    await host.getByRole("button", { name: "Add friends", exact: true }).click();
    const addSheet = host.getByRole("dialog", { name: "Add friends" });
    await addSheet.getByRole("textbox", { name: "Or find by username" }).fill(names[1]);
    await addSheet.getByRole("button", { name: "Search", exact: true }).click();
    await addSheet.getByRole("button", { name: "Add", exact: true }).click();
    await expect(addSheet.getByText("Sent", { exact: true })).toBeVisible();
    await addSheet.getByRole("button", { name: "Close" }).click();
    await expect(host.getByText("Waiting for an answer", { exact: true })).toBeVisible();
    await captureCopyAudit(host, "friends-sent-request");
    await friend.goto("/dashboard");
    await expect(friend.getByRole("button", { name: "Accept", exact: true })).toBeVisible();
    await captureCopyAudit(friend, "friends-incoming-request");
    await friend.getByRole("button", { name: "Accept", exact: true }).click();
    await expect(friend.getByRole("region", { name: "Friends" }).getByRole("link", { name: /of 2$/ })).toBeVisible();
    await host.goto("/create");
    await host.locator("#create-name").fill(names[0]);
    await host.locator("#create-game-name").fill("Invited game regression");
    await fillBuyIn(host, "20");
    await host.getByRole("button", { name: "Start game", exact: true }).click();
    let releaseFriends!: () => void;
    const friendsGate = new Promise<void>((resolve) => { releaseFriends = resolve; });
    await host.route("**/rest/v1/friendships**", async route => {
      await friendsGate;
      await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ message: "Injected friend-list failure" }) });
    });
    await host.getByRole("button", { name: "Invite", exact: true }).click();
    const inviteDialog = host.getByRole("dialog");
    try {
      await inviteDialog.getByRole("button", { name: "Invite friends" }).click();
      await expect(inviteDialog.getByRole("status").filter({ hasText: "Loading friends" })).toBeVisible();
      await expect(inviteDialog.getByText("Add friends", { exact: true })).toHaveCount(0);
    } finally { releaseFriends(); }
    await expect(inviteDialog.getByRole("alert")).toContainText("Friends could not load.");
    await host.unroute("**/rest/v1/friendships**");
    await inviteDialog.getByRole("button", { name: "Retry friends", exact: true }).click();
    await inviteDialog.getByRole("button", { name: /^Invite (?!friends)/ }).click();
    await expect(inviteDialog.getByRole("button", { name: /^Invited / })).toBeVisible();
    await friend.goto("/dashboard");
    const invitation = friend.getByRole("region", { name: "Game invitations" });
    await expect(invitation).toContainText("Invited game regression");
    await expect(invitation).toContainText("$20 buy-in");
    await invitation.getByRole("button", { name: "Join", exact: true }).click();
    await expect(friend).toHaveURL(/\/game\/[A-HJ-NP-Z2-9]{6}$/);
    await friend.locator("#join-prompt-name").fill(names[1]);
    await friend.getByRole("button", { name: /^Join for / }).click();
    await expect(friend.getByRole("heading", { name: `Waiting for ${names[0]}` })).toBeVisible();
    await expect(friend.getByRole("button", { name: "End game", exact: true })).toHaveCount(0);
    await host.keyboard.press("Escape");
    await expect(players(host)).toContainText(names[1]);
  } finally {
    for (const context of contexts) await context.close();
  }
}
