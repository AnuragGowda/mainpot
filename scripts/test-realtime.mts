import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const isWindows = process.platform === "win32";
const supabaseCommand = isWindows ? "supabase.cmd" : "supabase";
const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = join(scriptDirectory, "..");
const testProjectId = "mainpot-e2e";
const testAppPort = "3110";
const testDistDirectory = ".next-e2e";
const testConfig = join(repositoryRoot, "tests", "supabase", "config.toml");
const sourceMigrations = join(repositoryRoot, "supabase", "migrations");
const stackLockDirectory = join(tmpdir(), "mainpot-e2e-supabase.lock");
const recoveryOnly = process.argv.includes("--recovery-only");
const operationalAssurance = process.argv.includes("--operational-assurance") || recoveryOnly;
const databaseAssuranceOnly = process.argv.includes("--database-assurance-only") || operationalAssurance;
const authEmailOnly = process.argv.includes("--auth-email");

type RunOptions = {
  capture?: boolean;
  env?: NodeJS.ProcessEnv;
};

function run(command: string, args: readonly string[], options: RunOptions = {}): string {
  const result = spawnSync(command, args, {
    encoding: options.capture ? "utf8" : undefined,
    stdio: options.capture ? ["ignore", "pipe", "pipe"] : "inherit",
    env: options.env ?? process.env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = [result.stdout, result.stderr]
      .filter(Boolean)
      .join("\n")
      .replaceAll(/(key|secret|password)\s*[=:]\s*[^\s]+/gi, "$1=[redacted]");
    throw new Error(`${command} ${args.join(" ")} failed with exit code ${result.status ?? 1}.${detail ? `\n${detail}` : ""}`);
  }
  return typeof result.stdout === "string" ? result.stdout : "";
}

const printedContexts = new Set<string>();

/** Prints what was on the page at each new failure, without codes, tokens, addresses or links. */
function printErrorContexts() {
  const root = join(repositoryRoot, "test-results");
  if (!existsSync(root)) return;
  for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith("error-context.md") || printedContexts.has(file)) continue;
    printedContexts.add(file);
    const text = readFileSync(join(root, file), "utf8")
      .split("\n# Test source")[0]
      .replace(/^[\s\S]*?(?=# Test info)/, "")
      .replaceAll(/https?:\/\/[^\s"'<>]+/g, "[link]")
      .replaceAll(/[?#][^\s"'<>]*=[^\s"'<>]*/g, "?[redacted]")
      .replaceAll(/[^\s"'<>:]+@[^\s"'<>]+\.[a-z]{2,}/gi, "[email]")
      .replaceAll(/[\w-]{24,}(?:\.[\w-]+)*/g, "[token]")
      .replaceAll(/\b(?:\d{6}|[A-HJ-NP-Z2-9]{6})\b/g, "[code]");
    console.log(`\n----- ${file} -----\n${text.slice(0, 6_000)}`);
  }
}

function verifyDockerContext() {
  const activeContext = run("docker", ["context", "show"], { capture: true }).trim();
  // macOS development is standardized on OrbStack. GitHub's Linux runners
  // correctly use Docker's default context and must remain eligible for this
  // disposable Supabase test stack.
  if (process.platform === "darwin" && activeContext !== "orbstack") {
    throw new Error(`Realtime tests require the OrbStack Docker context; active context is ${activeContext || "unknown"}.`);
  }
}

function createTestWorkdir() {
  if (!existsSync(testConfig) || !existsSync(sourceMigrations)) {
    throw new Error("Realtime Supabase test configuration or migrations are missing.");
  }

  const workdir = mkdtempSync(join(tmpdir(), "mainpot-e2e-supabase-"));
  const supabaseDirectory = join(workdir, "supabase");
  mkdirSync(supabaseDirectory);
  const configPath = join(supabaseDirectory, "config.toml");
  cpSync(testConfig, configPath);
  cpSync(join(repositoryRoot, "supabase", "templates"), join(supabaseDirectory, "templates"), { recursive: true });
  if (authEmailOnly) {
    writeFileSync(configPath, readFileSync(configPath, "utf8").replace("enable_confirmations = false", "enable_confirmations = true"));
  }
  symlinkSync(sourceMigrations, join(supabaseDirectory, "migrations"), "dir");
  return workdir;
}

function acquireStackLock() {
  try {
    mkdirSync(stackLockDirectory);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "EEXIST") {
      throw new Error(
        "Realtime tests are already using the disposable Supabase stack. Wait for that run to finish before starting another one.",
      );
    }
    throw error;
  }
}

let workdir: string | undefined;
let stackStarted = false;
let lockHeld = false;
let cleaningUp = false;

function cleanup() {
  if (cleaningUp) return;
  cleaningUp = true;

  if (stackStarted && workdir) {
    console.log("Stopping disposable Supabase test stack…");
    try {
      run(supabaseCommand, ["--workdir", workdir, "stop", "--project-id", testProjectId, "--no-backup"], { capture: true });
    } catch (error) {
      process.exitCode ??= 1;
      console.error(error instanceof Error ? error.message : error);
    }
  }
  if (workdir) rmSync(workdir, { recursive: true, force: true });
  if (lockHeld) rmSync(stackLockDirectory, { recursive: true, force: true });
}

function exitAfterSignal(signal: NodeJS.Signals) {
  process.exitCode = signal === "SIGINT" ? 130 : 143;
  cleanup();
  process.exit(process.exitCode);
}

process.once("SIGINT", () => exitAfterSignal("SIGINT"));
process.once("SIGTERM", () => exitAfterSignal("SIGTERM"));

try {
  acquireStackLock();
  lockHeld = true;
  verifyDockerContext();
  workdir = createTestWorkdir();
  console.log("Disposable test workdir:", workdir);
  console.log("Starting disposable Supabase test stack…");
  run(supabaseCommand, ["--workdir", workdir, "start"], { capture: true });
  stackStarted = true;
  console.log("Resetting disposable Supabase test database…");
  run(supabaseCommand, ["--workdir", workdir, "db", "reset", "--local", "--no-seed"], { capture: true });

  console.log("Reading disposable Supabase test configuration…");
  const status = JSON.parse(run(supabaseCommand, ["--workdir", workdir, "status", "--output", "json"], { capture: true }));
  const apiUrl = status.API_URL;
  const anonKey = status.PUBLISHABLE_KEY ?? status.ANON_KEY;

  if (!apiUrl || !anonKey || !apiUrl.startsWith("http://127.0.0.1:55321")) {
    throw new Error("Disposable Supabase stack did not report its expected local API configuration.");
  }

  if (!recoveryOnly && (databaseAssuranceOnly || process.env.MAINPOT_DB_ASSURANCE_BEFORE_BROWSER === "1")) {
    console.log("Running database assurance checks against the disposable migration stack…");
    const failures: unknown[] = [];
    const assuranceScripts = [
      "test-database-assurance.mts", "test-audit-security.mts",
      "test-settlement-allocation-guard.mts", "test-account-transfer-security.mts",
      "test-early-cashout-phase-race.mts", "test-game-creation-idempotency.mts",
      "test-payment-plan-security.mts", "test-atomic-ledger-activity.mts",
      "test-lobby-name-security.mts", "test-seat-recovery-security.mts", "test-seat-claim-security.mts", "test-seat-write-security.mts",
      "test-maintenance-privileges.mts", "test-correction-lock-order.mts", "test-profile-entitlement-security.mts", "test-game-participant-write-security.mts", "test-atomic-lifecycle-activity.mts", "test-back-to-game.mts",
      "test-push-delivery.mts", "test-release-fixes.mts", "test-undo-early-cash-out.mts",
    ];
    const focusedScripts = process.env.MAINPOT_DB_ASSURANCE_SCRIPTS?.split(",");
    if (focusedScripts?.some(script => !assuranceScripts.includes(script))) {
      throw new Error("Unknown focused database assurance script.");
    }
    for (const script of focusedScripts ?? assuranceScripts) {
      try {
        run(process.execPath, [join(scriptDirectory, script)], {
          env: { ...process.env, SUPABASE_WORKDIR: workdir, SUPABASE_EXPECTED_API_URL: apiUrl },
        });
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length) throw new AggregateError(failures, "Database assurance scripts failed");
  }
  if (operationalAssurance) {
    const operationalEnv = { ...process.env, SUPABASE_WORKDIR: workdir, SUPABASE_EXPECTED_API_URL: apiUrl };
    if (!recoveryOnly) run(process.execPath, [join(scriptDirectory, "test-database-soak.mts")], { env: { ...operationalEnv, SOAK_DURATION_MS: process.env.SOAK_DURATION_MS ?? "300000" } });
    run(process.execPath, [join(scriptDirectory, "test-local-recovery.mts")], { env: operationalEnv });
    run(process.execPath, [join(scriptDirectory, "test-product-ops-canary.mts")], { env: operationalEnv });
  }
  if (!databaseAssuranceOnly) {
    console.log("Checking locked payment plan security before browser flows…");
    run(process.execPath, [join(scriptDirectory, "test-payment-plan-security.mts")], {
      env: { ...process.env, SUPABASE_WORKDIR: workdir, SUPABASE_EXPECTED_API_URL: apiUrl },
    });
    console.log("Running realtime browser tests…");
    const browserRun = spawn(
      "npx",
      ["playwright", "test", authEmailOnly ? "tests/e2e/auth-email.spec.ts" : "tests/e2e/realtime.spec.ts", ...process.argv.slice(2).filter(arg => arg !== "--auth-email")],
      {
        stdio: "inherit",
        env: {
          ...process.env,
          NEXT_PUBLIC_SUPABASE_URL: apiUrl,
          NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
          NEXT_PUBLIC_SITE_URL: `http://127.0.0.1:${testAppPort}`,
          NEXT_PUBLIC_GOOGLE_AUTH_ENABLED: "false",
          NEXT_E2E_DIST_DIR: testDistDirectory,
          PLAYWRIGHT_PORT: testAppPort,
          PLAYWRIGHT_REALTIME: "1",
          PLAYWRIGHT_AUTH_EMAIL: authEmailOnly ? "1" : "0",
        },
      },
    );

    // As they appear, so a job stopped at its time limit has still shown them.
    const watcher = setInterval(printErrorContexts, 5_000);
    const status = await new Promise<number | null>((resolve, reject) => {
      browserRun.once("error", reject);
      browserRun.once("exit", resolve);
    }).finally(() => clearInterval(watcher));
    printErrorContexts();
    if (status !== 0) process.exitCode = status ?? 1;
  }
} finally {
  cleanup();
  process.removeAllListeners("SIGINT");
  process.removeAllListeners("SIGTERM");
}
