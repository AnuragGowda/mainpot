import { HostReportError, normalizeHostName, normalizeTimestamp } from "./mainpot-host-report-data.mjs";

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isString = (value) => typeof value === "string" && value.trim().length > 0;
const isDateTime = (value) => Boolean(normalizeTimestamp(value));
const isBoolean = (value) => typeof value === "boolean";
const optional = (check) => (value) => value === undefined || value === null || check(value);
const strings = (values) => Array.isArray(values) && values.every(isString);
const environment = (value) => ["production", "staging", "development"].includes(value);

function validObject(value, fields) {
  return isObject(value) && Object.entries(fields).every(([name, check]) => check(value[name]));
}

const snapshotRows = {
  games: {
    id: isString, created_at: optional(isDateTime), status: (value) => ["active", "settling", "ended"].includes(value),
    code: optional(isString), host_user_id: optional(isString), host_name: optional(isString),
    host_is_anonymous: optional(isBoolean), expires_at: optional(isDateTime),
  },
  players: {
    id: isString, game_id: isString, user_id: optional(isString), session_id: optional(isString),
    user_is_anonymous: optional(isBoolean),
  },
  buy_ins: {
    game_id: isString, player_id: isString,
    verified: optional((value) => typeof value === "boolean"),
    amount: (value) => typeof value === "number" && Number.isFinite(value)
      || typeof value === "string" && /^-?\d+(?:\.\d+)?$/u.test(value),
  },
  game_events: {
    game_id: isString, event_type: isString, actor_player_id: optional(isString), created_at: optional(isDateTime),
    metadata: optional((value) => isObject(value) && optional(isString)(value.player_name)),
  },
  game_creation_requests: {
    game_id: optional(isString), owner_user_id: isString, host_name: isString, session_id: isString,
    owner_is_anonymous: optional(isBoolean),
  },
  account_transfer_claims: {
    source_user_id: isString, claimed_by_user_id: isString, claimed_at: isDateTime,
  },
  product_ops_events: {
    idempotency_key: isString, actor_id: isString, journey_id: optional(isString),
    event_name: isString, environment, occurred_at: isDateTime, properties: optional(isObject),
  },
};

function validateSettings(settings) {
  const selector = { user_ids: optional(strings), anchor_game_ids: optional(strings), anchor_codes: optional(strings) };
  if (!validObject(settings, {
    founder: (value) => validObject(value, selector),
    qa: optional((value) => validObject(value, {
      user_ids: optional(strings), game_ids: optional(strings), journey_ids: optional(strings),
    })),
    environment: optional(environment),
    quick_finish_minutes: optional((value) => Number.isSafeInteger(value) && value > 0),
    journey_links: optional((values) => Array.isArray(values)
      && values.every((link) => validObject(link, { journey_id: isString, game_id: isString }))),
    aliases: optional((values) => Array.isArray(values)
      && values.every((alias) => validObject(alias, { user_id: isString, names: strings, label: isString }))),
    reviewed_account_links: optional((values) => Array.isArray(values)
      && values.every((link) => validObject(link, { source_user_id: isString, target_user_id: isString, game_id: optional(isString) })
        && link.source_user_id !== link.target_user_id)),
  })) {
    throw new HostReportError("Invalid host-report settings.");
  }

  const aliasesByAccount = new Map();
  for (const alias of settings.aliases ?? []) {
    if (!aliasesByAccount.has(alias.user_id)) aliasesByAccount.set(alias.user_id, new Map());
    const assigned = aliasesByAccount.get(alias.user_id);
    for (const name of alias.names) {
      const form = normalizeHostName(name);
      const label = normalizeHostName(alias.label);
      if (assigned.has(form) && assigned.get(form) !== label) {
        throw new HostReportError("An account has conflicting aliases for the same normalized name.");
      }
      assigned.set(form, label);
    }
  }
}

export function validateInputs(current, snapshots, settings) {
  validateSettings(settings);
  for (const snapshot of snapshots) {
    if (!isObject(snapshot) || !isDateTime(snapshot.observed_at) || !Array.isArray(snapshot.games)) {
      throw new HostReportError("Each snapshot needs observed_at and a games array.");
    }
    for (const [key, fields] of Object.entries(snapshotRows)) {
      if (snapshot[key] === undefined) continue;
      if (!Array.isArray(snapshot[key]) || !snapshot[key].every((row) => validObject(row, fields))) {
        throw new HostReportError(`Invalid snapshot table: ${key}.`);
      }
    }
    const observed = Date.parse(snapshot.observed_at);
    if (snapshot.games.some((game) => Date.parse(game.created_at) > observed)
      || (snapshot.product_ops_events ?? []).some((event) => Date.parse(event.occurred_at) > observed)
      || (snapshot.account_transfer_claims ?? []).some((claim) => Date.parse(claim.claimed_at) > observed
        || claim.source_user_id === claim.claimed_by_user_id)) {
      throw new HostReportError("A snapshot contains evidence dated after its observation timestamp.");
    }
    if (new Set(snapshot.games.map((game) => game.id)).size !== snapshot.games.length
      || new Set((snapshot.players ?? []).map((player) => player.id)).size !== (snapshot.players ?? []).length) {
      throw new HostReportError("A snapshot contains duplicate game or player rows.");
    }
  }
  if (snapshots.at(-1) !== current) {
    throw new HostReportError("The current snapshot must have the latest observation time.");
  }
}

const dateFields = {
  games: ["created_at", "expires_at"],
  game_events: ["created_at"],
  product_ops_events: ["occurred_at"],
  account_transfer_claims: ["claimed_at"],
};

export function normalizeSnapshot(snapshot) {
  if (!isObject(snapshot)) return snapshot;
  const normalized = { ...snapshot, observed_at: normalizeTimestamp(snapshot.observed_at) ?? snapshot.observed_at };
  for (const [table, fields] of Object.entries(dateFields)) {
    if (!Array.isArray(snapshot[table])) continue;
    normalized[table] = snapshot[table].map((row) => {
      if (!isObject(row)) return row;
      const result = { ...row };
      for (const field of fields) {
        if (field in row) result[field] = normalizeTimestamp(row[field]) ?? row[field];
      }
      return result;
    });
  }
  return normalized;
}

const archivedCounters = new Set([
  "ledgerCreations", "verifiedMultiplayer", "completedCreations", "finishedInPeriod",
  "outsideOwnerLedgerCreations", "outsideOwnerVerifiedMultiplayer", "outsideOwnerCompletedCreations",
  "outsideOwnerCompletedMultiplayerCreations", "outsideOwnerFinishedInPeriod",
  "productOpsCreations", "productOpsFinalizations",
]);
const isDay = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(value)
  && Boolean(normalizeTimestamp(`${value}T00:00:00Z`));

export function historicalAggregate(input) {
  if (!validObject(input, { fromET: isDay, untilETExclusive: isDay, counts: isObject })
    || input.fromET >= input.untilETExclusive
    || !Object.keys(input.counts).length
    || !Object.entries(input.counts).every(([key, value]) =>
      archivedCounters.has(key) && Number.isSafeInteger(value) && value >= 0)) {
    throw new HostReportError("Invalid historical aggregate. Supply an Eastern date window and supported count fields.");
  }
  const { fromET, untilETExclusive, counts } = input;
  return { fromET, untilETExclusive, counts };
}
