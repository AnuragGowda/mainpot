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
