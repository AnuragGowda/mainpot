import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildHostReport } from "./mainpot-host-report.mjs";
import { normalizeHostName, opaqueProductOpsId } from "./mainpot-host-report-data.mjs";

const observed = "2026-12-23T18:00:00Z";
const created = "2026-12-10T06:00:00Z";
const salt = "synthetic-fixture-salt";
const settings = { founder: { user_ids: ["owner-account-fixture"] } };
const hash = (prefix, value) => opaqueProductOpsId(salt, prefix, value);

function snapshot(observed_at = observed) {
  return { observed_at, games: [], players: [], buy_ins: [], game_events: [], product_ops_events: [] };
}

function addGame(data, id, {
  user = "external-account-fixture", session = "browser-fixture", name = "Sample Host",
  time = created, status = "active", finalAt, expiresAt = null,
  currentUser = user, currentName = name, code = id, seats = 2, originalSeat = true,
} = {}) {
  data.games.push({
    id, code, created_at: time, status, host_user_id: currentUser, host_name: currentName,
    host_is_anonymous: expiresAt !== null, expires_at: expiresAt,
  });
  for (let seat = 0; seat < seats; seat += 1) {
    const playerId = `${id}-seat-${seat}`;
    data.players.push({
      id: playerId, game_id: id,
      user_id: seat === 0 && originalSeat ? user : null,
      session_id: seat === 0 && originalSeat ? session : null,
    });
    data.buy_ins.push({ game_id: id, player_id: playerId, amount: "20.00", verified: true });
  }
  if (originalSeat) data.game_events.push({
    game_id: id, event_type: "game_created", actor_player_id: `${id}-seat-0`,
    metadata: { player_name: name }, created_at: time,
  });
  if (finalAt) data.game_events.push({ game_id: id, event_type: "game_finalized", created_at: finalAt });
}

function event(id, key = id, {
  actor = "browser-fixture", name = "game.created", time = created, environment = "production", mode = "supabase",
} = {}) {
  return {
    event_name: name, journey_id: id === null ? null : hash("journey", id),
    idempotency_key: `key-${key}`, actor_id: hash("anon", actor), occurred_at: time,
    environment, properties: { storage_mode: mode },
  };
}

function report(current, history = [], config = settings) {
  return buildHostReport(current, history, config, { salt });
}

test("normalizes Unicode, case, width, spacing, apostrophes and dashes while preserving name distinctions", () => {
  assert.equal(normalizeHostName("  ＳＡＭ\u00a0  O’NEI\u0301L ‑ JR.  "), "sam o'neíl-jr.");
  assert.notEqual(normalizeHostName("Sample"), normalizeHostName("Sámple"));
  assert.notEqual(normalizeHostName("Test-One"), normalizeHostName("Test One"));
});

test("keeps distinct accounts separate even with a shared browser and same normalized name", () => {
  const current = snapshot();
  addGame(current, "sample-game-a", { name: "SAMPLE  HOST" });
  addGame(current, "sample-game-b", { name: "Sample Host", user: "external-account-fixture-b" });
  addGame(current, "sample-game-c", { name: "Sámple Host", user: "external-account-fixture-c" });
  current.product_ops_events.push(event("telemetry-only"));
  const result = report(current);
  assert.equal(result.aggregate.periods.allAvailable.hostAccounts.outsideOwner, 3);
  assert.equal(result.aggregate.periods.allAvailable.hostAccounts.repeatOutsideOwner, 0);
  assert.equal(result.aggregate.periods.allAvailable.coverage.productOpsOnlySameDeviceCandidates, 0);
  assert.equal(result.aggregate.periods.allAvailable.coverage.productOpsOnlyWeakDeviceMatches, 1);
  assert.deepEqual(result.privateDetails.nameMatchesToReview, [{
    reason: "similarNameForms", displayNames: ["SAMPLE  HOST", "Sample Host", "Sámple Host"], accounts: 3,
  }]);
});

test("scoped aliases let a browser suggest a repeat without upgrading an event-only creation", () => {
  const current = snapshot();
  addGame(current, "sample-game-a", { name: "Sample First" });
  addGame(current, "sample-game-b", { name: "Sample Second", time: "2026-10-05T16:00:00Z" });
  current.product_ops_events.push(event("deleted-guest-game"));
  assert.equal(report(current).aggregate.periods.recent30.coverage.productOpsOnlyWeakDeviceMatches, 1);
  const result = report(current, [], {
    ...settings,
    aliases: [{ user_id: "external-account-fixture", names: ["Sample First", "Sample Second"], label: "Fixture Alias" }],
  });
  const recent = result.aggregate.periods.recent30;
  assert.equal(recent.cohorts.outsideOwner.ledgerCreations, 1);
  assert.equal(recent.hostAccounts.repeatOutsideOwner, 0);
  assert.equal(recent.hostAccounts.possibleAdditionalRepeats, 1);
  assert.equal(recent.coverage.productOpsOnlyAmbiguousCreations, 1);
  assert.deepEqual(result.privateDetails.periods.recent30.hostsWithLedgerCreations[0], {
    confirmedHostedDisplayNames: ["Sample First"], ledgerCreations: 1,
    verifiedMultiplayer: 1, completed: 0, lastHostedET: "2026-12-10",
    inferredDisplayName: "Fixture Alias", sameDeviceAdditionalCreations: 1, lastSameDeviceCreationET: "2026-12-10",
  });
});

test("keeps mixed historical coverage separate and deduplicates ledger and Product Ops overlap", () => {
  const archive = snapshot("2026-12-11T18:00:00Z");
  addGame(archive, "guest-purged", { status: "ended", expiresAt: "2026-12-12T06:00:00Z" });
  addGame(archive, "older-game", { time: "2026-08-22T18:00:00Z" });
  addGame(archive, "retained");
  const current = snapshot();
  addGame(current, "retained");
  addGame(current, "expired-but-retained", { expiresAt: "2026-12-12T06:00:00Z" });
  const retainedCreation = event("retained");
  archive.product_ops_events.push(retainedCreation, event("guest-purged"));
  current.product_ops_events.push(
    retainedCreation, event("retained", "different-retry-key"),
    event("local-only", "local", { mode: "local_storage" }),
    event("staging-only", "staging", { environment: "staging" }),
    event("unarchived-guest"), event("unarchived-guest", "final", { name: "game.finalized", time: "2026-12-10T10:00:00Z" }),
    event(null, "legacy-unkeyed"),
  );
  const aggregate = report(current, [archive, structuredClone(archive)]).aggregate;
  const all = aggregate.periods.allAvailable;
  assert.equal(aggregate.evidenceCoverage.ledgerSnapshotCount, 2);
  assert.equal(all.cohorts.outsideOwner.ledgerCreations, 4);
  assert.equal(all.cohorts.outsideOwner.verifiedMultiplayer, 4);
  assert.equal(all.cohorts.outsideOwner.completed, 1);
  assert.equal(all.cohorts.outsideOwner.archiveOnly, 2);
  assert.equal(all.cohorts.outsideOwner.expiredRetained, 1);
  assert.equal(all.coverage.ledgerCreationsWithoutMatchedProductOps, 2);
  assert.equal(all.coverage.productOpsCreations, 3);
  assert.equal(all.coverage.productOpsCreationsLinkedToLedger, 2);
  assert.equal(all.coverage.productOpsCreationsWithoutLedger, 1);
  assert.equal(all.coverage.productOpsCreationsUnkeyed, 1);
  assert.equal(all.coverage.productOpsFinalizationsWithoutLedger, 1);
  assert.equal(all.coverage.buyInLedgerFromArchive, 2);
  assert.equal(aggregate.evidenceCoverage.ledgerCreationDates.firstET, "2026-08-22");
  assert.equal(aggregate.evidenceCoverage.productOpsCreationDates.firstET, "2026-12-10");
  assert.equal(aggregate.periods.recent30.cohorts.outsideOwner.ledgerCreations, 3);
});

test("distinguishes quick multiplayer, quick solo and completions of unknown duration", () => {
  const current = snapshot();
  addGame(current, "solo-quick", { seats: 1, status: "ended", finalAt: "2026-12-10T06:04:00Z" });
  addGame(current, "multi-quick", { status: "ended", finalAt: "2026-12-10T06:10:00Z" });
  addGame(current, "slow", { status: "ended", finalAt: "2026-12-10T06:50:00Z" });
  addGame(current, "unknown-duration", { status: "ended" });
  addGame(current, "settling", { status: "settling" });
  current.games.find((game) => game.id === "unknown-duration").ended_at = "2026-12-10T06:03:00Z";
  current.buy_ins.push(
    { game_id: "solo-quick", player_id: "solo-quick-seat-0", verified: true, amount: "20.00" },
    { game_id: "solo-quick", player_id: "multi-quick-seat-1", verified: true, amount: "20.00" },
  );
  const cohort = report(current).aggregate.periods.allAvailable.cohorts.outsideOwner;
  assert.equal(cohort.completed, 4);
  assert.equal(cohort.completedMultiplayer, 3);
  assert.equal(cohort.quickFinishes, 2);
  assert.equal(cohort.quickFinishesVerifiedMultiplayer, 1);
  assert.equal(cohort.quickFinishesBelowMultiplayerThreshold, 1);
  assert.equal(cohort.completedWithoutDuration, 1);
});

test("anchors the founder to the original creator and never attributes another player's lifecycle event", () => {
  const current = snapshot();
  addGame(current, "founder-anchor", { user: "owner-account-fixture", currentUser: "recipient-fixture", code: "FIXABC" });
  addGame(current, "creator-before-transfer", { currentUser: "owner-account-fixture", currentName: "Current Host Fixture" });
  addGame(current, "creator-unknown", { currentUser: "owner-account-fixture", originalSeat: false });
  addGame(current, "explicit-qa");
  current.game_creation_requests = [{
    game_id: "founder-anchor", owner_user_id: "owner-account-fixture", session_id: "owner-browser-fixture", host_name: "Owner Fixture",
  }];
  current.game_events.push({ game_id: "creator-before-transfer", event_type: "host_transferred" });
  current.product_ops_events.push(
    event("creator-before-transfer", "final", { name: "game.finalized", actor: "participant-browser-fixture" }),
    event("unlinked", "creation", { actor: "participant-browser-fixture" }),
    event("qa-no-ledger"),
  );
  const result = report(current, [], {
    founder: { anchor_codes: ["fixabc"] },
    qa: { game_ids: ["explicit-qa"], journey_ids: [hash("journey", "qa-no-ledger")] },
  });
  const { cohorts, coverage } = result.aggregate.periods.allAvailable;
  assert.equal(cohorts.founder.ledgerCreations, 1);
  assert.equal(cohorts.outsideOwner.ledgerCreations, 1);
  assert.equal(cohorts.ambiguous.ledgerCreations, 1);
  assert.equal(cohorts.qa.ledgerCreations, 1);
  assert.equal(coverage.productOpsOnlyQaCreations, 1);
  assert.equal(coverage.productOpsOnlyAmbiguousCreations, 1);
  assert.equal(coverage.productOpsOnlySameDeviceCandidates, 0);
  assert.deepEqual(result.privateDetails.periods.allAvailable.hostsWithLedgerCreations[0].confirmedHostedDisplayNames, ["Sample Host"]);
});

test("does not assign a creator when the archival account evidence changed without an immutable request", () => {
  const archive = snapshot("2026-12-11T18:00:00Z");
  addGame(archive, "mutable-seat");
  const current = snapshot();
  addGame(current, "mutable-seat", { user: "owner-account-fixture" });
  const result = report(current, [archive]);
  assert.equal(result.aggregate.periods.allAvailable.cohorts.ambiguous.ledgerCreations, 1);
  assert.equal(result.aggregate.periods.allAvailable.coverage.conflictingCreatorEvidence, 1);
});

test("keeps unknown buy-in coverage distinct from a known ledger below the threshold", () => {
  const current = snapshot();
  addGame(current, "current-game", { seats: 1, status: "ended", finalAt: "2026-12-10T06:04:00Z" });
  delete current.buy_ins;
  const cohort = report(current).aggregate.periods.allAvailable.cohorts.outsideOwner;
  assert.equal(cohort.withoutBuyInCoverage, 1);
  assert.equal(cohort.verifiedMultiplayer, 0);
  assert.equal(cohort.quickFinishesBelowMultiplayerThreshold, 0);
  assert.equal(cohort.quickFinishesWithoutBuyInCoverage, 1);
});

test("filters 30 complete Eastern dates across daylight saving and keeps the current day in all history", () => {
  const current = snapshot("2026-04-07T21:00:00Z");
  const starts = [
    "2026-02-06T04:59:59Z", "2026-02-06T05:00:00Z", "2026-03-08T04:59:59Z",
    "2026-03-08T05:00:00Z", "2026-04-07T03:59:59Z", "2026-04-07T04:00:00Z",
  ];
  starts.forEach((time, index) => addGame(current, `date-${index}`, { time }));
  const result = report(current);
  const { recent30, prior30, allAvailable } = result.aggregate.periods;
  assert.equal(recent30.fromET, "2026-03-08");
  assert.equal(recent30.untilETExclusive, "2026-04-07");
  assert.equal(prior30.fromET, "2026-02-06");
  assert.equal(recent30.cohorts.outsideOwner.ledgerCreations, 2);
  assert.equal(prior30.cohorts.outsideOwner.ledgerCreations, 2);
  assert.equal(allAvailable.cohorts.outsideOwner.ledgerCreations, 6);
  assert.equal(result.privateDetails.periods.recent30.hostsWithLedgerCreations[0].lastHostedET, "2026-04-06");
});

test("undated legacy ledger rows remain in all available history", () => {
  const current = snapshot();
  addGame(current, "undated-legacy", { time: null, session: null });
  const result = report(current);
  assert.equal(result.aggregate.periods.allAvailable.cohorts.outsideOwner.ledgerCreations, 1);
  assert.equal(result.aggregate.periods.allAvailable.coverage.ledgerCreationsWithoutCreationDate, 1);
  assert.equal(result.aggregate.periods.recent30.cohorts.outsideOwner.ledgerCreations, 0);
  assert.equal(result.privateDetails.periods.allAvailable.hostsWithLedgerCreations[0].lastHostedET, null);
});

test("reviewed journey links allow correlation without a salt and cannot map a journey to two games", () => {
  const current = snapshot();
  addGame(current, "linked-ledger");
  addGame(current, "second-ledger");
  current.product_ops_events.push(event("linked-ledger"), event("device-only"));
  const journeyId = hash("journey", "linked-ledger");
  const link = { game_id: "linked-ledger", journey_id: journeyId };
  const result = buildHostReport(current, [], { ...settings, journey_links: [link] });
  const all = result.aggregate.periods.allAvailable;
  assert.equal(all.coverage.productOpsCreationsLinkedToLedger, 1);
  assert.equal(all.coverage.productOpsOnlySameDeviceCandidates, 1);
  assert.throws(() => buildHostReport(current, [], {
    ...settings, journey_links: [link, { game_id: "second-ledger", journey_id: journeyId }],
  }), /mapped to multiple ledger games/);
});

test("conflicting idempotency copies are flagged and actor conflicts never support an inferred repeat", () => {
  const current = snapshot();
  addGame(current, "known");
  current.product_ops_events.push(
    event("bad-copy-a", "conflict"), event("bad-copy-b", "conflict"),
    event("different-actors", "first"), event("different-actors", "second", { actor: "other-fixture" }),
  );
  const result = report(current);
  assert.equal(result.aggregate.evidenceCoverage.conflictingProductOpsKeys, 1);
  assert.equal(result.aggregate.periods.allAvailable.coverage.productOpsCreations, 1);
  assert.equal(result.aggregate.periods.allAvailable.coverage.productOpsOnlyWeakDeviceMatches, 1);
  assert.equal(result.aggregate.periods.allAvailable.coverage.productOpsOnlySameDeviceCandidates, 0);
});

test("CLI writes owner-only aggregate and private reports without names or IDs in process output", () => {
  const folder = mkdtempSync(join(tmpdir(), "mainpot-host-report-"));
  try {
    const current = snapshot();
    addGame(current, "synthetic-ledger-identifier");
    const snapshotFile = join(folder, "current.json");
    const settingsFile = join(folder, "settings.json");
    const privateFile = join(folder, "private.json");
    const aggregateFile = join(folder, "aggregate.json");
    writeFileSync(snapshotFile, JSON.stringify(current), { mode: 0o600 });
    writeFileSync(settingsFile, JSON.stringify(settings), { mode: 0o600 });
    const script = fileURLToPath(new URL("./mainpot-host-report.mjs", import.meta.url));
    const args = [script, "--current", snapshotFile, "--settings", settingsFile,
      "--private-out", privateFile, "--aggregate-out", aggregateFile];
    const execute = (cli = args) => spawnSync(process.execPath, cli, {
      encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "pipe"],
    });
    const result = execute();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout + result.stderr, "");
    const aggregate = readFileSync(aggregateFile, "utf8");
    const details = readFileSync(privateFile, "utf8");
    assert.doesNotMatch(aggregate, /Sample Host|fixture|synthetic-ledger-identifier/);
    assert.match(details, /Sample Host/);
    assert.doesNotMatch(details, /external-account-fixture|synthetic-ledger-identifier/);
    assert.equal(statSync(privateFile).mode & 0o777, 0o600);
    assert.equal(statSync(aggregateFile).mode & 0o777, 0o600);
    assert.equal(execute().status, 1);
    assert.equal(readFileSync(aggregateFile, "utf8"), aggregate);
    const inRepo = execute([script, "--current", snapshotFile, "--settings", settingsFile,
      "--private-out", fileURLToPath(new URL("./should-never-exist.json", import.meta.url))]);
    assert.equal(inRepo.status, 1);
    assert.doesNotMatch(inRepo.stdout + inRepo.stderr, /synthetic-ledger-identifier|Sample Host/);
    writeFileSync(snapshotFile, '"Sample Host" invalid', { mode: 0o600 });
    const badJson = execute();
    assert.equal(badJson.status, 1);
    assert.doesNotMatch(badJson.stderr, /Sample Host/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
