import { expect, test } from "@playwright/test";

const fixtureApi = new URL(process.env.PLAYWRIGHT_RECOVERY_FIXTURE_URL ?? "https://auth-test.invalid");
const userId = "aeeec311-9e36-4896-a87c-1ea14bb20db1";
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const guestUser = {
  id: userId,
  is_anonymous: true,
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};

function fixtureSession() {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return {
    access_token: `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: userId, role: guestUser.role, exp })}.c3ludGhldGlj`,
    token_type: "bearer",
    refresh_token: "fixture",
    expires_in: 3600,
    expires_at: exp,
  };
}

test.use({ serviceWorkers: "block" });

for (const identity of ["absent", "guest", "signed-in", "unverified"] as const) {
  for (const recovery of ["plain", "failed", "expired"] as const) {
    if (identity === "unverified" && recovery !== "failed") continue;
    test(`shows truthful guest recovery for ${identity} with ${recovery} entry`, async ({ page, context, baseURL }) => {
      const user = {
        ...guestUser,
        email: "fixture@example.invalid",
        is_anonymous: identity === "guest",
      };
      if (identity !== "absent") {
        await context.addCookies([{
          name: `sb-${fixtureApi.hostname.split(".")[0]}-auth-token`,
          value: `base64-${encode({ ...fixtureSession(), user })}`,
          url: baseURL!,
        }]);
      }

      let finishVerification!: () => void;
      const verification = new Promise<void>((resolve) => { finishVerification = resolve; });
      const holdVerification = identity === "signed-in" && recovery === "failed";
      const claimedTransfers: unknown[] = [];
      await context.route(`${fixtureApi.origin}/**`, async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (route.request().method() === "OPTIONS") {
          await route.fulfill({ status: 204, headers: {
            "access-control-allow-origin": "*",
            "access-control-allow-headers": "*",
          } });
        } else if (path === "/auth/v1/user") {
          if (holdVerification) await verification;
          const rejected = identity === "unverified";
          await route.fulfill({ status: rejected ? 403 : 200, json: rejected ? { message: "Fixture session rejected" } : user });
        } else if (path === "/rest/v1/rpc/claim_anonymous_account_transfer") {
          claimedTransfers.push(route.request().postDataJSON());
          await route.fulfill({ json: [] });
        } else {
          await route.fulfill({ json: [] });
        }
      });
      await page.addInitScript(() => sessionStorage.setItem("mainpot_account_transfer", "synthetic-pending-transfer"));

      const signedIn = page.getByRole("heading", { name: "You're signed in" });
      const retry = page.getByRole("button", { name: "Retry guest recovery" });
      const proceed = page.getByRole("button", { name: "Continue to your account" });
      const signIn = page.getByRole("button", { name: "Send code", exact: true });
      await page.goto(recovery === "plain" ? "/signin" : `/signin?account_recovery=${recovery}&next=/terms`);
      if (holdVerification) {
        try {
          await expect(page.getByText("Checking your sign-in…")).toBeVisible();
          await expect(signedIn).toHaveCount(0);
          await expect(signIn).toBeDisabled();
        } finally {
          finishVerification();
        }
      }

      const confirmed = identity === "signed-in" && recovery !== "plain";
      if (confirmed) {
        await expect(signedIn).toBeVisible();
        await expect(proceed).toBeEnabled();
        if (recovery === "failed") {
          await expect(retry).toBeEnabled();
          await expect(page.getByText("Retry recovery from the same browser where you played as a guest.")).toBeVisible();
        } else {
          await expect(retry).toHaveCount(0);
          await expect(page.getByRole("main").getByRole("alert")).toContainText("recovery window expired");
        }
      } else {
        await expect(signIn).toBeEnabled();
        await expect(signedIn).toHaveCount(0);
        await expect(retry).toHaveCount(0);
        await expect(proceed).toHaveCount(0);
        if (recovery === "plain") {
          await expect(page.getByText(/guest-game recovery/i)).toHaveCount(0);
        } else {
          await expect(page.getByText(recovery === "expired"
            ? /recovery window expired. Sign in/
            : /Sign in from the browser where you played as a guest/)).toBeVisible();
        }
      }
      expect(await page.evaluate(() => sessionStorage.getItem("mainpot_account_transfer")))
        .toBe(confirmed && recovery === "expired" ? null : "synthetic-pending-transfer");
      expect(claimedTransfers).toEqual([]);
      if (holdVerification) {
        await retry.click();
        await expect(page).toHaveURL((url) => url.pathname === "/terms");
        expect(claimedTransfers).toEqual([{ input_token: "synthetic-pending-transfer" }]);
      }
    });
  }
}

for (const outcome of ["permanent", "anonymous", "missing user", "missing session", "auth error", "recovery error"] as const) {
  test(`requires a permanent session from the code before guest recovery: ${outcome}`, async ({ page, context, baseURL }) => {
    const permanentUser = { ...guestUser, is_anonymous: false, email: "fixture@example.invalid" };
    const transfer = "a".repeat(64);
    const requests: string[] = [];
    await context.addCookies([{
      name: `sb-${fixtureApi.hostname.split(".")[0]}-auth-token`,
      value: `base64-${encode({ ...fixtureSession(), user: guestUser })}`,
      url: baseURL!,
    }]);
    await context.route(`${fixtureApi.origin}/**`, async (route) => {
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "*",
        } });
        return;
      }
      const path = new URL(route.request().url()).pathname;
      if (path === "/auth/v1/user") {
        await route.fulfill({ json: guestUser });
      } else if (path === "/rest/v1/rpc/issue_anonymous_account_transfer") {
        requests.push("prepare");
        await route.fulfill({ json: transfer });
      } else if (path === "/auth/v1/otp") {
        requests.push("send");
        await route.fulfill({ json: {} });
      } else if (path === "/auth/v1/verify") {
        requests.push("verify");
        if (outcome === "auth error") {
          await route.fulfill({ status: 400, json: { message: "Synthetic code rejected" } });
          return;
        }
        const session = outcome === "missing session" ? {} : fixtureSession();
        const user = outcome === "missing user" ? null : outcome === "anonymous" ? guestUser : permanentUser;
        await route.fulfill({ json: { ...session, user } });
      } else if (path === "/rest/v1/rpc/claim_anonymous_account_transfer") {
        requests.push(route.request().postDataJSON().input_token);
        if (outcome === "recovery error" && requests.filter((request) => request === transfer).length === 1) {
          await route.fulfill({ status: 409, json: { message: "Synthetic recovery rejected" } });
        } else {
          await route.fulfill({ json: [] });
        }
      } else {
        await route.fulfill({ json: [] });
      }
    });

    await page.goto("/signin?next=/terms");
    await page.getByLabel("Email", { exact: true }).fill("fixture@example.invalid");
    await page.getByRole("button", { name: "Send code", exact: true }).click();
    const code = page.getByLabel("Code", { exact: true });
    await expect(code).toHaveAttribute("autocomplete", "one-time-code");
    await expect(code).toHaveAttribute("inputmode", "numeric");
    await expect(page.getByRole("button", { name: /^Send a new code in/ })).toBeDisabled();
    // A pasted code with a space submits by itself.
    await code.fill("123 456");
    const signedIn = page.getByRole("heading", { name: "You're signed in" });
    const alert = page.getByRole("main").getByRole("alert");
    if (outcome === "permanent" || outcome === "recovery error") {
      if (outcome === "recovery error") {
        await expect(signedIn).toBeVisible();
        await expect(alert).toContainText("Synthetic recovery rejected");
        expect(requests).toEqual(["prepare", "send", "verify", transfer]);
        await page.getByRole("button", { name: "Retry guest recovery" }).click();
      }
      await expect(page).toHaveURL((url) => url.pathname === "/terms");
      expect(requests).toEqual(outcome === "permanent"
        ? ["prepare", "send", "verify", transfer]
        : ["prepare", "send", "verify", transfer, transfer]);
      expect(await page.evaluate(() => sessionStorage.getItem("mainpot_account_transfer"))).toBeNull();
    } else {
      const expectedError = outcome === "auth error" ? "Synthetic code rejected"
        : "Sign-in could not be confirmed";
      await expect(alert).toContainText(expectedError);
      await expect(signedIn).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Retry guest recovery" })).toHaveCount(0);
      await expect(page).toHaveURL(/\/signin\?next=\/terms$/);
      expect(requests).toEqual(["prepare", "send", "verify"]);
      expect(await page.evaluate(() => sessionStorage.getItem("mainpot_account_transfer"))).toBe(transfer);
    }
  });
}

test("keeps guest games when asking for a new code fails", async ({ page, context, baseURL }) => {
  const tokens = ["a".repeat(64), "b".repeat(64)];
  const claimed: string[] = [];
  let issued = 0;
  let sends = 0;
  await context.addCookies([{
    name: `sb-${fixtureApi.hostname.split(".")[0]}-auth-token`,
    value: `base64-${encode({ ...fixtureSession(), user: guestUser })}`,
    url: baseURL!,
  }]);
  await context.route(`${fixtureApi.origin}/**`, async (route) => {
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
      } });
      return;
    }
    const path = new URL(route.request().url()).pathname;
    if (path === "/auth/v1/user") {
      await route.fulfill({ json: guestUser });
    } else if (path === "/rest/v1/rpc/issue_anonymous_account_transfer") {
      await route.fulfill({ json: tokens[issued++] });
    } else if (path === "/auth/v1/otp") {
      sends += 1;
      await route.fulfill(sends === 1 ? { json: {} } : { status: 500, json: { message: "Synthetic send failure" } });
    } else if (path === "/auth/v1/verify") {
      await route.fulfill({ json: { ...fixtureSession(), user: { ...guestUser, is_anonymous: false } } });
    } else if (path === "/rest/v1/rpc/claim_anonymous_account_transfer") {
      const token = route.request().postDataJSON().input_token;
      claimed.push(token);
      // Issuing a token deletes the one before it.
      await route.fulfill(token === tokens[issued - 1]
        ? { json: [] }
        : { status: 400, json: { message: "Account transfer is invalid or expired" } });
    } else {
      await route.fulfill({ json: [] });
    }
  });

  await page.clock.install();
  await page.goto("/signin?next=/terms");
  await page.getByLabel("Email", { exact: true }).fill("fixture@example.invalid");
  await page.getByRole("button", { name: "Send code", exact: true }).click();
  await expect(page.getByLabel("Code", { exact: true })).toBeVisible();
  await page.clock.runFor(61_000);
  await page.getByRole("button", { name: "Send a new code", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Synthetic send failure");
  await page.getByLabel("Code", { exact: true }).fill("123456");
  await expect(page).toHaveURL((url) => url.pathname === "/terms");
  expect(claimed).toEqual([tokens[1]]);
});

for (const [kind, logoutStatus] of [["normal", 200], ["local-only", 500]] as const) {
  test(`a late keep-session reply cannot undo a ${kind} sign-out`, async ({ page, context, baseURL }) => {
    const user = { ...guestUser, is_anonymous: false, email: "fixture@example.invalid" };
    const name = `sb-${fixtureApi.hostname.split(".")[0]}-auth-token`;
    // About to expire, so the page renews it, which is what sends the ping.
    const stale = { ...fixtureSession(), expires_at: Math.floor(Date.now() / 1000) + 30, user };
    const value = `base64-${encode(stale)}`;
    await context.addCookies([{ name, value, url: baseURL! }]);
    await context.route(`${fixtureApi.origin}/**`, async (route) => {
      if (route.request().method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "*",
        } });
        return;
      }
      const path = new URL(route.request().url()).pathname;
      if (path === "/auth/v1/user") await route.fulfill({ json: user });
      else if (path === "/auth/v1/token") await route.fulfill({ json: { ...fixtureSession(), user } });
      else if (path === "/auth/v1/logout") await route.fulfill({ status: logoutStatus, json: {} });
      else await route.fulfill({ json: [] });
    });
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let pinged = false;
    let leaving = false;
    await page.route(`${baseURL}/**`, async (route) => {
      if (route.request().method() === "HEAD" && new URL(route.request().url()).pathname === "/") {
        pinged = true;
        await released;
        await route.fulfill({ status: 200, headers: { "set-cookie": `${name}=${value}; Path=/; Max-Age=3600` } })
          .catch(() => undefined);
        return;
      }
      if (!leaving || route.request().resourceType() !== "document") return route.continue();
      // The page that signed out is still here until its next one answers.
      release();
      await new Promise((resolve) => setTimeout(resolve, 500));
      await route.continue();
    });

    await page.goto("/terms");
    await expect.poll(() => pinged).toBe(true);
    leaving = true;
    await page.getByRole("button", { name: "Sign out" }).click();
    // Home, or the sign-in page when the sign-out could not be confirmed.
    await expect(page).toHaveURL((url) => url.pathname !== "/terms", { timeout: 30_000 });
    expect((await context.cookies()).filter((cookie) => cookie.name.startsWith(name) && cookie.value)).toEqual([]);
  });
}

for (const next of ["/%5Cevil.invalid", "/%09/evil.invalid", "//evil.invalid"]) {
  test(`sign-in does not leave the site for next=${next}`, async ({ page, context, baseURL }) => {
    const user = { ...guestUser, is_anonymous: false, email: "fixture@example.invalid" };
    await context.addCookies([{
      name: `sb-${fixtureApi.hostname.split(".")[0]}-auth-token`,
      value: `base64-${encode({ ...fixtureSession(), user })}`,
      url: baseURL!,
    }]);
    await context.route(`${fixtureApi.origin}/**`, (route) => route.fulfill({
      headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
      json: new URL(route.request().url()).pathname === "/auth/v1/user" ? user : [],
    }));
    await context.route("https://evil.invalid/**", (route) => route.fulfill({ body: "elsewhere" }));
    await page.goto(`/signin?account_recovery=expired&next=${next}`);
    await page.getByRole("button", { name: "Continue to your account" }).click();
    await expect(page).not.toHaveURL(/\/signin/, { timeout: 30_000 });
    expect(new URL(page.url()).origin).toBe(new URL(baseURL!).origin);
  });
}

test("a new email account takes the name the player already uses", async ({ page, context }) => {
  let sent: { data?: unknown } | undefined;
  await context.route(`${fixtureApi.origin}/**`, async (route) => {
    if (route.request().method() === "POST" && new URL(route.request().url()).pathname === "/auth/v1/otp") {
      sent = route.request().postDataJSON();
    }
    await route.fulfill({
      headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
      json: {},
    });
  });
  await page.addInitScript(() => localStorage.setItem("ante_player_name", "Maya"));
  await page.goto("/signin");
  await page.getByLabel("Email", { exact: true }).fill("first.last@example.invalid");
  await page.getByRole("button", { name: "Send code", exact: true }).click();
  await expect(page.getByLabel("Code", { exact: true })).toBeVisible();
  // Without it the account is named after the address, which others can search.
  expect(sent?.data).toEqual({ display_name: "Maya" });
});

test("a page load with a current session sends no keep-session ping", async ({ page, context, baseURL }) => {
  const user = { ...guestUser, is_anonymous: false, email: "fixture@example.invalid" };
  await context.addCookies([{
    name: `sb-${fixtureApi.hostname.split(".")[0]}-auth-token`,
    value: `base64-${encode({ ...fixtureSession(), user })}`,
    url: baseURL!,
  }]);
  await context.route(`${fixtureApi.origin}/**`, (route) => route.fulfill({
    headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
    json: new URL(route.request().url()).pathname === "/auth/v1/user" ? user : [],
  }));
  const pings: string[] = [];
  page.on("request", (request) => { if (request.method() === "HEAD") pings.push(request.url()); });
  await page.goto("/terms");
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.waitForTimeout(500);
  expect(pings).toEqual([]);
});

test("saving an edited template does not start a game", async ({ page, context, baseURL }) => {
  const user = { ...guestUser, is_anonymous: false, email: "fixture@example.invalid" };
  const template = { id: "template", name: "Friday", game_name: "Friday game", buy_in_amount: 20, preferred_roster: [], created_at: "", updated_at: "" };
  const writes: string[] = [];
  await context.addCookies([{
    name: `sb-${fixtureApi.hostname.split(".")[0]}-auth-token`,
    value: `base64-${encode({ ...fixtureSession(), user })}`,
    url: baseURL!,
  }]);
  await context.route(`${fixtureApi.origin}/**`, async (route) => {
    const method = route.request().method();
    const path = new URL(route.request().url()).pathname;
    if (method === "OPTIONS") {
      await route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    } else if (path === "/auth/v1/user") {
      await route.fulfill({ json: user });
    } else if (path === "/rest/v1/game_templates") {
      if (method === "PATCH") writes.push(path);
      await route.fulfill({ json: method === "PATCH" ? { ...template, name: "Saturday" } : [template] });
    } else {
      if (path.startsWith("/rest/v1/rpc/create_game")) writes.push(path);
      await route.fulfill({ json: [] });
    }
  });

  await page.goto("/create");
  await page.getByText("Manage saved templates", { exact: true }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Template name", { exact: true }).fill("Saturday");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Saturday" })).toBeVisible();
  expect(writes).toEqual(["/rest/v1/game_templates"]);
});
