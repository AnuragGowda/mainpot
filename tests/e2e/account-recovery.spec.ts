import { expect, test } from "@playwright/test";

const fixtureApi = new URL(process.env.PLAYWRIGHT_RECOVERY_FIXTURE_URL ?? "https://password-test.invalid");
const userId = "aeeec311-9e36-4896-a87c-1ea14bb20db1";
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

test.use({ serviceWorkers: "block" });

for (const identity of ["absent", "guest", "signed-in", "unverified"] as const) {
  for (const recovery of ["plain", "failed", "expired"] as const) {
    if (identity === "unverified" && recovery !== "failed") continue;
    test(`shows truthful guest recovery for ${identity} with ${recovery} entry`, async ({ page, context, baseURL }) => {
      const user = {
        id: userId,
        email: "fixture@example.invalid",
        is_anonymous: identity === "guest",
        aud: "authenticated",
        role: "authenticated",
        app_metadata: {},
        user_metadata: {},
        created_at: "2026-01-01T00:00:00Z",
      };
      if (identity !== "absent") {
        const exp = Math.floor(Date.now() / 1000) + 3600;
        const session = {
          access_token: `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: userId, role: user.role, exp })}.c3ludGhldGlj`,
          token_type: "bearer",
          refresh_token: "fixture",
          expires_in: 3600,
          expires_at: exp,
          user,
        };
        await context.addCookies([{
          name: `sb-${fixtureApi.hostname.split(".")[0]}-auth-token`,
          value: `base64-${encode(session)}`,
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
      const signIn = page.getByRole("button", { name: "Sign in", exact: true });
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
        await expect(page).toHaveURL(/\/terms$/);
        expect(claimedTransfers).toEqual([{ input_token: "synthetic-pending-transfer" }]);
      }
    });
  }
}
