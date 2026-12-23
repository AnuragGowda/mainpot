import { linkSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import {
  HostReportError, easternDate, groupBy, normalizeHostName, opaqueProductOpsId,
  readLedgers, readProductOps, subtractDays, unique, weakName,
} from "./mainpot-host-report-data.mjs";
import { validateInputs } from "./mainpot-host-report-input.mjs";

function accountCohort(user, founderUsers, qaUsers) {
  if (founderUsers.has(user)) return "founder";
  if (qaUsers.has(user)) return "qa";
  return user ? "outsideOwner" : "ambiguous";
}

function classifyLedgers(ledgers, journeys, settings, asOf) {
  const founderUsers = new Set(settings.founder.user_ids);
  for (const id of settings.founder.anchor_game_ids ?? []) {
    const user = ledgers.get(id)?.creator?.user;
    if (!user) throw new HostReportError("A founder anchor has no attributable creator. Supply the verified founder account instead.");
    founderUsers.add(user);
  }
  for (const code of settings.founder.anchor_codes ?? []) {
    const matches = [...ledgers.values()].filter((game) => game.code?.toUpperCase() === code.trim().toUpperCase());
    const user = matches.length === 1 && matches[0].creator?.user;
    if (!user) throw new HostReportError("A founder room-code anchor is ambiguous or lacks creator evidence.");
    founderUsers.add(user);
  }
  if (!founderUsers.size) throw new HostReportError("A founder account or resolvable founder anchor is required.");

  const qaUsers = new Set(settings.qa?.user_ids);
  const qaGames = new Set(settings.qa?.game_ids);
  const qaJourneys = new Set(settings.qa?.journey_ids);
  if ([...qaUsers].some((user) => founderUsers.has(user))) {
    throw new HostReportError("An account appears in both founder and QA settings.");
  }
  const aliases = groupBy(settings.aliases ?? [], (alias) => alias.user_id);
  const journeyByGame = new Map(journeys.filter((journey) => journey.gameId).map((journey) => [journey.gameId, journey]));
  for (const ledger of ledgers.values()) {
    const creator = ledger.creator;
    const journey = journeyByGame.get(ledger.id);
    ledger.cohort = qaGames.has(ledger.id) || [...(journey?.ids ?? [])].some((id) => qaJourneys.has(id))
      ? "qa" : accountCohort(creator?.user, founderUsers, qaUsers);
    ledger.expired = Boolean(ledger.expiresAt && Date.parse(ledger.expiresAt) <= Date.parse(asOf));
    ledger.quickFinish = ledger.completed && Number.isFinite(ledger.finalizedAt)
      ? ledger.finalizedAt - Date.parse(ledger.createdAt) <= (settings.quick_finish_minutes ?? 10) * 60_000
      : null;
    const nameKey = normalizeHostName(ledger.recordedName);
    const alias = (aliases.get(creator?.user) ?? []).find((entry) =>
      entry.names.some((name) => normalizeHostName(name) === nameKey));
    ledger.nameKey = normalizeHostName(alias?.label ?? ledger.recordedName);
    ledger.nameLabel = alias?.label ?? ledger.recordedName;
  }

  for (const journey of journeys) {
    if (!journey.gameId && [...journey.ids].some((id) => qaJourneys.has(id))) journey.qa = true;
  }
}

function inferDeviceLinks(ledgers, journeys, salt) {
  const linked = new Map(journeys.filter((journey) => journey.gameId).map((journey) => [journey.gameId, journey]));
  const byActor = new Map();
  for (const ledger of ledgers.values()) {
    if (!ledger.creator) continue;
    const observed = linked.get(ledger.id)?.actors ?? [];
    const expected = salt && ledger.creator.session ? opaqueProductOpsId(salt, "anon", ledger.creator.session) : null;
    const actors = unique([expected, ...observed]);
    for (const actor of actors) {
      if (!byActor.has(actor)) byActor.set(actor, []);
      byActor.get(actor).push({
        ledger,
        corroborated: actor === expected || (!expected && observed.length === 1),
      });
    }
  }

  for (const journey of journeys) {
    if (journey.gameId || !journey.day || journey.qa) continue;
    const matches = journey.actors.flatMap((actor) => byActor.get(actor) ?? []);
    const users = unique(matches.map(({ ledger }) => ledger.creator.user));
    const names = unique(matches.map(({ ledger }) => ledger.nameKey));
    if (journey.actors.length === 1 && users.length === 1 && names.length === 1 && matches.length
      && matches.every(({ ledger, corroborated }) => corroborated && ledger.cohort === "outsideOwner" && ledger.nameKey)) {
      journey.inferredUser = users[0];
    } else if (matches.length || journey.actors.length > 1) {
      journey.weakDeviceMatch = true;
      journey.possibleDisplayNames = unique(matches.map(({ ledger }) => ledger.recordedName)).sort();
    }
  }
}

function summarize(games, journeys, unkeyedCreations, contains, window, allNames) {
  const cohortMetrics = Object.fromEntries(["outsideOwner", "founder", "qa", "ambiguous"].map((cohort) => {
    const rows = games.filter((game) => game.cohort === cohort);
    return [cohort, {
      ledgerCreations: rows.length,
      verifiedMultiplayer: rows.filter((game) => game.multiplayer).length,
      completed: rows.filter((game) => game.completed).length,
      completedMultiplayer: rows.filter((game) => game.multiplayer && game.completed).length,
      quickFinishes: rows.filter((game) => game.quickFinish).length,
      quickFinishesVerifiedMultiplayer: rows.filter((game) => game.quickFinish && game.multiplayer === true).length,
      quickFinishesBelowMultiplayerThreshold: rows.filter((game) => game.quickFinish && game.multiplayer === false).length,
      quickFinishesWithoutBuyInCoverage: rows.filter((game) => game.quickFinish && game.multiplayer === null).length,
      completedWithoutDuration: rows.filter((game) => game.completed && game.quickFinish === null).length,
      withoutBuyInCoverage: rows.filter((game) => game.multiplayer === null).length,
      expiredRetained: rows.filter((game) => game.expired && game.availability === "retained").length,
      archiveOnly: rows.filter((game) => game.availability === "archiveOnly").length,
    }];
  }));
  const hostGroups = groupBy(games.filter((game) => game.cohort === "outsideOwner"), (game) => game.creator.user);
  const creations = journeys.filter((journey) => contains(journey.day));
  const withoutLedger = creations.filter((journey) => !journey.gameId);
  const inferred = withoutLedger.filter((journey) => journey.inferredUser);
  const inferredGroups = groupBy(inferred, (journey) => journey.inferredUser);
  const lastDate = (rows) => rows.map((game) => game.day).filter(Boolean).sort().at(-1) ?? null;
  const hosts = [...hostGroups].map(([user, rows]) => {
    const deviceOnly = inferredGroups.get(user) ?? [];
    return {
      confirmedHostedDisplayNames: unique(rows.map((game) => game.recordedName)).sort(),
      ledgerCreations: rows.length,
      verifiedMultiplayer: rows.filter((game) => game.multiplayer).length,
      completed: rows.filter((game) => game.completed).length,
      lastHostedET: lastDate(rows),
      inferredDisplayName: deviceOnly.length ? allNames.get(user) : null,
      sameDeviceAdditionalCreations: deviceOnly.length,
      lastSameDeviceCreationET: lastDate(deviceOnly) ?? null,
    };
  });
  const candidateOnly = [...inferredGroups]
    .filter(([user]) => !hostGroups.has(user))
    .map(([user, rows]) => ({
      inferredDisplayName: allNames.get(user),
      sameDeviceCreations: rows.length,
      lastSameDeviceCreationET: lastDate(rows),
    }));
  candidateOnly.sort((a, b) => b.sameDeviceCreations - a.sameDeviceCreations
    || b.lastSameDeviceCreationET.localeCompare(a.lastSameDeviceCreationET));
  hosts.sort((a, b) => b.ledgerCreations - a.ledgerCreations
    || (b.lastHostedET ?? "").localeCompare(a.lastHostedET ?? "")
    || a.confirmedHostedDisplayNames.join(" ").localeCompare(b.confirmedHostedDisplayNames.join(" ")));
  const repeat = hosts.filter((host) => host.ledgerCreations >= 2);
  const finalizations = journeys.filter((journey) => contains(journey.finalizedDay));
  const gameIdsWithTelemetryCreation = new Set(journeys.filter((journey) => journey.day).map((journey) => journey.gameId));
  return {
    aggregate: {
      ...window,
      cohorts: cohortMetrics,
      hostAccounts: {
        outsideOwner: hosts.length,
        repeatOutsideOwner: repeat.length,
        repeatVerifiedMultiplayer: hosts.filter((host) => host.verifiedMultiplayer >= 2).length,
        possibleAdditionalRepeats: hosts.filter((host) => host.ledgerCreations === 1 && host.sameDeviceAdditionalCreations).length
          + candidateOnly.filter((candidate) => candidate.sameDeviceCreations >= 2).length,
      },
      coverage: {
        ledgerCreations: games.length,
        ledgerCreationsWithoutCreationDate: games.filter((game) => !game.day).length,
        creatorFromRequest: games.filter((game) => game.creatorSource === "creationRequest").length,
        creatorFromAudit: games.filter((game) => game.creatorSource === "creationAudit").length,
        conflictingCreatorEvidence: games.filter((game) => game.conflictingCreator).length,
        buyInLedgerAvailable: games.filter((game) => game.multiplayer !== null).length,
        buyInLedgerFromArchive: games.filter((game) => game.archivedBuyInEvidence).length,
        ledgerCreationsWithoutMatchedProductOps: games.filter((game) => !gameIdsWithTelemetryCreation.has(game.id)).length,
        productOpsCreations: creations.length,
        productOpsCreationsUnkeyed: unkeyedCreations.filter(contains).length,
        productOpsCreationsLinkedToLedger: creations.length - withoutLedger.length,
        productOpsCreationsWithoutLedger: withoutLedger.length,
        productOpsOnlyQaCreations: withoutLedger.filter((journey) => journey.qa).length,
        productOpsOnlyAmbiguousCreations: withoutLedger.filter((journey) => !journey.qa).length,
        productOpsOnlySameDeviceCandidates: inferred.length,
        productOpsOnlyWeakDeviceMatches: withoutLedger.filter((journey) => journey.weakDeviceMatch).length,
        productOpsFinalizations: finalizations.length,
        productOpsFinalizationsWithoutLedger: finalizations.filter((journey) => !journey.gameId).length,
      },
    },
    privateHosts: hosts,
    inferredWithoutLedgerInWindow: candidateOnly,
  };
}

function reviewNames(games) {
  const named = games.filter((game) => game.creator?.user && game.nameKey);
  return [...groupBy(named, (game) => weakName(game.nameKey)).values()].flatMap((rows) => {
    const accounts = unique(rows.map((game) => game.creator.user)).length;
    const forms = unique(rows.map((game) => game.nameKey));
    if (accounts < 2 && forms.length < 2) return [];
    return [{
      reason: forms.length === 1 ? "sameNormalizedNameOnDifferentAccounts" : "similarNameForms",
      displayNames: unique(rows.map((game) => game.recordedName)).sort(),
      accounts,
    }];
  }).sort((a, b) => a.displayNames.join(" ").localeCompare(b.displayNames.join(" ")));
}

function span(days) {
  const sorted = days.filter(Boolean).sort();
  return { firstET: sorted[0] ?? null, lastET: sorted.at(-1) ?? null, observedDays: new Set(sorted).size };
}

export function buildHostReport(current, history, settings, { salt } = {}) {
  const byObservationTime = new Map();
  for (const snapshot of [...history, current]) {
    const time = Date.parse(snapshot?.observed_at);
    if (byObservationTime.has(time) && !isDeepStrictEqual(byObservationTime.get(time), snapshot)) {
      throw new HostReportError("Different snapshots share the same observation time. Combine their source arrays first.");
    }
    byObservationTime.set(time, snapshot);
  }
  const snapshots = [...byObservationTime.values()].sort((a, b) => Date.parse(a?.observed_at) - Date.parse(b?.observed_at));
  validateInputs(current, snapshots, settings);
  const ledgers = readLedgers(snapshots);
  const { journeys, unkeyedCreations, conflictingKeys } = readProductOps(snapshots, ledgers, settings, salt);
  classifyLedgers(ledgers, journeys, settings, current.observed_at);
  inferDeviceLinks(ledgers, journeys, salt);

  const games = [...ledgers.values()];
  const end = easternDate(current.observed_at);
  const recentStart = subtractDays(end, 30);
  const priorStart = subtractDays(end, 60);
  const periods = {
    allAvailable: { fromET: null, untilETExclusive: null },
    recent30: { fromET: recentStart, untilETExclusive: end },
    prior30: { fromET: priorStart, untilETExclusive: recentStart },
  };
  const aggregate = {
    version: 1,
    timeZone: "America/New_York",
    observedOnET: end,
    quickFinishThresholdMinutes: settings.quick_finish_minutes ?? 10,
    evidenceCoverage: {
      ledgerSnapshotCount: snapshots.length,
      productOpsSnapshotCount: snapshots.filter((snapshot) => Array.isArray(snapshot.product_ops_events)).length,
      ledgerCreationDates: span(games.map((game) => game.day)),
      productOpsCreationDates: span(journeys.map((journey) => journey.day)),
      productOpsFinalizationDates: span(journeys.map((journey) => journey.finalizedDay)),
      conflictingProductOpsKeys: conflictingKeys,
    },
    periods: {},
  };
  const privateDetails = {
    periods: {},
    nameMatchesToReview: reviewNames(games),
    deviceMatchesToReview: journeys.filter((journey) => journey.weakDeviceMatch).map((journey) => ({
      createdET: journey.day,
      possibleHostedDisplayNames: journey.possibleDisplayNames,
      conflictingCreationActors: journey.actors.length > 1,
    })),
    ledgerAttributionToReview: games.filter((game) => game.cohort === "ambiguous").map((game) => ({
      createdET: game.day,
      recordedCreatorDisplayName: game.recordedName ?? null,
      currentHostDisplayName: game.currentHostName ?? null,
      hostTransferObserved: game.everTransferred,
      conflictingCreatorEvidence: game.conflictingCreator,
    })),
  };
  const allNames = new Map();
  const namedOutsideGames = games.filter((game) => game.cohort === "outsideOwner" && game.nameLabel)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.nameLabel.localeCompare(b.nameLabel));
  for (const game of namedOutsideGames) {
    if (!allNames.has(game.creator.user)) allNames.set(game.creator.user, game.nameLabel);
  }
  for (const [period, window] of Object.entries(periods)) {
    const contains = (day) => Boolean(day && (!window.fromET || day >= window.fromET && day < window.untilETExclusive));
    const periodGames = window.fromET ? games.filter((game) => contains(game.day)) : games;
    const result = summarize(periodGames, journeys, unkeyedCreations, contains, window, allNames);
    aggregate.periods[period] = result.aggregate;
    privateDetails.periods[period] = {
      hostsWithLedgerCreations: result.privateHosts,
      inferredWithoutLedgerInWindow: result.inferredWithoutLedgerInWindow,
    };
  }
  return { aggregate, privateDetails };
}

function ensureOutsideCheckout(path) {
  let directory = dirname(path);
  for (;;) {
    try {
      lstatSync(join(directory, ".git"));
      throw new Error("Move report files outside the Git checkout.");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
}

function privateInput(path) {
  try {
    const file = realpathSync(path);
    ensureOutsideCheckout(file);
    const metadata = statSync(file);
    if (!metadata.isFile() || metadata.nlink !== 1 || metadata.uid !== process.getuid() || metadata.mode & 0o077) {
      throw new Error("Unsafe input permissions.");
    }
    return readFileSync(file, "utf8");
  } catch {
    throw new HostReportError("Inputs must be owner-only regular files outside a Git checkout (mode 600).");
  }
}

function outputPath(path) {
  try {
    const parent = realpathSync(dirname(resolve(path)));
    const file = join(parent, basename(path));
    ensureOutsideCheckout(file);
    const metadata = statSync(parent);
    if (!metadata.isDirectory() || metadata.uid !== process.getuid() || metadata.mode & 0o077) {
      throw new Error("Unsafe output directory permissions.");
    }
    try {
      lstatSync(file);
      throw new Error("Output already exists.");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    return file;
  } catch {
    throw new HostReportError("Use a new report filename in an existing owner-only directory (mode 700) outside a Git checkout.");
  }
}

function saveReport(path, contents) {
  let staging;
  try {
    staging = mkdtempSync(join(dirname(path), ".mainpot-host-report-"));
    const file = join(staging, "report.json");
    writeFileSync(file, `${JSON.stringify(contents, null, 2)}\n`, { mode: 0o600, flag: "wx" });
    linkSync(file, path);
  } catch {
    throw new HostReportError("The report could not be saved. Check disk space and use a new output filename.");
  } finally {
    if (staging) rmSync(staging, { recursive: true, force: true });
  }
}

function jsonInput(path) {
  const contents = privateInput(path);
  try {
    return JSON.parse(contents);
  } catch {
    throw new HostReportError("An input file contains invalid JSON.");
  }
}

function runReport() {
  let options;
  try {
    ({ values: options } = parseArgs({
      options: {
        current: { type: "string" }, history: { type: "string", multiple: true },
        settings: { type: "string" }, "salt-file": { type: "string" },
        "private-out": { type: "string" }, "aggregate-out": { type: "string" },
      },
    }));
  } catch {
    throw new HostReportError("Invalid host-report arguments. See docs/mainpot-host-report.md.");
  }
  if (!options.current || !options.settings || !(options["private-out"] || options["aggregate-out"])) {
    throw new HostReportError("Pass --current, --settings and at least one of --private-out or --aggregate-out.");
  }
  const privatePath = options["private-out"] ? outputPath(options["private-out"]) : null;
  const aggregatePath = options["aggregate-out"] ? outputPath(options["aggregate-out"]) : null;
  if (privatePath && privatePath === aggregatePath) throw new HostReportError("Use different filenames for the private and aggregate reports.");
  const salt = options["salt-file"] ? privateInput(options["salt-file"]).replace(/\r?\n$/u, "") : undefined;
  if (options["salt-file"] && !salt) throw new HostReportError("The supplied salt file is empty.");
  const report = buildHostReport(
    jsonInput(options.current),
    (options.history ?? []).map(jsonInput),
    jsonInput(options.settings),
    { salt },
  );
  if (aggregatePath) saveReport(aggregatePath, report.aggregate);
  if (privatePath) saveReport(privatePath, report);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    runReport();
  } catch (error) {
    // Validation errors contain fixed messages. Unexpected exceptions can
    // contain input values or paths, so never print their details.
    console.error(error instanceof HostReportError ? error.message : "The host report could not be generated.");
    process.exitCode = 1;
  }
}
