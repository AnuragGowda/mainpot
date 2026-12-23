import { createHmac } from "node:crypto";

export class HostReportError extends Error {}

export function normalizeTimestamp(value) {
  if (typeof value !== "string") return null;
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2}(?:\.\d+)?)(Z|[+-]\d{2}(?::?\d{2})?)$/u.exec(value);
  if (!match) return null;
  const [, day, time, offset] = match;
  const zone = offset === "Z" || /^[+-]00(?::?00)?$/u.test(offset)
    ? "Z" : `${offset.slice(0, 3)}:${offset.replace(":", "").slice(3) || "00"}`;
  const normalized = `${day}T${time}${zone}`;
  const instant = Date.parse(normalized);
  if (!Number.isFinite(instant) || new Date(day).toISOString().slice(0, 10) !== day || time.startsWith("24:")) return null;
  const fraction = time.split(".")[1]?.replace(/0+$/u, "");
  return `${new Date(instant).toISOString().slice(0, 19)}${fraction ? `.${fraction}` : ""}Z`;
}

const dateET = new Intl.DateTimeFormat("en", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
});

export function easternDate(value) {
  const fields = Object.fromEntries(dateET.formatToParts(new Date(value)).map(({ type, value }) => [type, value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}

export function subtractDays(day, count) {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() - count);
  return date.toISOString().slice(0, 10);
}

export function normalizeHostName(name) {
  return name?.normalize("NFC")
    .replace(/[！-～　]/gu, (character) => character.normalize("NFKC"))
    .toLowerCase().normalize("NFC")
    .replace(/[‘’ʼ]/gu, "'")
    .replace(/[‐‑‒–—]/gu, "-")
    .replace(/\s+/gu, " ").trim()
    .replace(/ *(['-]) */gu, "$1") || "";
}

export function weakName(name) {
  return name.normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "");
}

export function groupBy(rows, keyFor) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyFor(row);
    if (!key) continue;
    if (groups.has(key)) groups.get(key).push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

export function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function consistentCreator(records, strictSession = false) {
  if (!records.length) return null;
  const [first] = records;
  const sessions = unique(records.map((record) => record.session));
  if (records.some((record) => record.user !== first.user) || (strictSession && sessions.length !== 1)) return null;
  return { ...first, session: sessions.length === 1 ? sessions[0] : null };
}

function positiveAmount(value) {
  return ["number", "string"].includes(typeof value) && Number.isFinite(Number(value)) && Number(value) > 0;
}

export function readLedgers(snapshots) {
  const ledgers = new Map();
  for (const [snapshotIndex, snapshot] of snapshots.entries()) {
    const playersByGame = groupBy(snapshot.players ?? [], (player) => player.game_id);
    const entriesByGame = groupBy(snapshot.buy_ins ?? [], (entry) => entry.game_id);
    const eventsByGame = groupBy(snapshot.game_events ?? [], (event) => event.game_id);
    const requestByGame = groupBy(snapshot.game_creation_requests ?? [], (request) => request.game_id);
    for (const game of snapshot.games) {
      const previous = ledgers.get(game.id);
      const players = new Map((playersByGame.get(game.id) ?? []).map((player) => [player.id, player]));
      const events = eventsByGame.get(game.id) ?? [];
      const requests = (requestByGame.get(game.id) ?? []).map((request) => ({
        user: request.owner_user_id, session: request.session_id, name: request.host_name, guest: request.owner_is_anonymous,
      }));
      const audit = events.filter((event) => event.event_type === "game_created").map((event) => {
        const seat = players.get(event.actor_player_id);
        return {
          user: seat?.user_id, session: seat?.session_id, name: event.metadata?.player_name, guest: seat?.user_is_anonymous,
        };
      });
      const buyInSeats = (entriesByGame.get(game.id) ?? [])
        .filter((entry) => entry.verified === true && positiveAmount(entry.amount) && players.has(entry.player_id))
        .map((entry) => entry.player_id);
      const hasLedger = Array.isArray(snapshot.players) && Array.isArray(snapshot.buy_ins);
      const createdAt = previous?.createdAt ?? game.created_at;
      if (createdAt && game.created_at && Date.parse(createdAt) !== Date.parse(game.created_at)) {
        throw new HostReportError("The same game has inconsistent creation times across snapshots.");
      }
      const finalizedAt = events
        .filter((event) => event.event_type === "game_finalized")
        .map((event) => Date.parse(event.created_at))
        .filter((time) => (!createdAt || time >= Date.parse(createdAt)) && time <= Date.parse(snapshot.observed_at));
      ledgers.set(game.id, {
        id: game.id,
        code: game.code,
        createdAt,
        day: createdAt ? easternDate(createdAt) : null,
        requests: [...(previous?.requests ?? []), ...requests],
        // An absent/deleted seat still carries the immutable name, when present.
        audit: [...(previous?.audit ?? []), ...audit],
        observedGuestHosts: [...(previous?.observedGuestHosts ?? []),
          ...(game.host_is_anonymous && game.host_user_id ? [game.host_user_id] : [])],
        currentHostName: game.host_name,
        everTransferred: Boolean(previous?.everTransferred || events.some((event) => event.event_type === "host_transferred")),
        expiresAt: game.host_is_anonymous ? game.expires_at : null,
        availability: snapshotIndex === snapshots.length - 1 ? "retained" : "archiveOnly",
        multiplayer: hasLedger ? new Set(buyInSeats).size >= 2 : previous?.multiplayer ?? null,
        archivedBuyInEvidence: hasLedger ? snapshotIndex !== snapshots.length - 1
          : previous?.multiplayer != null,
        completed: game.status === "ended",
        finalizedAt: Math.max(previous?.finalizedAt ?? -Infinity, ...finalizedAt),
      });
    }
  }

  for (const ledger of ledgers.values()) {
    const request = consistentCreator(ledger.requests, true);
    const audit = consistentCreator(ledger.audit.filter((creator) => creator.user));
    ledger.creator = request ?? (ledger.requests.length === 0 ? audit : null);
    ledger.creatorSource = request ? "creationRequest" : ledger.creator ? "creationAudit" : null;
    const auditNames = unique(ledger.audit.map((creator) => creator.name));
    if (request) ledger.recordedName = request.name;
    else if (unique(auditNames.map(normalizeHostName)).length === 1) ledger.recordedName = auditNames[0];
    ledger.seatAccounts = unique(ledger.audit.map((entry) => entry.user));
    ledger.creatorSeatDisagreement = Boolean(ledger.creator && ledger.seatAccounts.some((user) => user !== ledger.creator.user));
    ledger.matchingSessionConflict = Boolean(ledger.creator?.session && ledger.audit
      .some((entry) => entry.user && entry.user !== ledger.creator.user && entry.session === ledger.creator.session));
    ledger.guestStatus = ledger.creator && (
      ledger.observedGuestHosts.includes(ledger.creator.user) || [...ledger.requests, ...ledger.audit]
        .some((entry) => entry.user === ledger.creator.user && entry.guest === true)
        ? true : [...ledger.requests, ...ledger.audit].find((entry) => entry.user === ledger.creator.user && entry.guest === false)?.guest ?? null
    );
    ledger.conflictingCreator = ledger.creatorSeatDisagreement
      || (!ledger.creator && (ledger.requests.length > 0 || ledger.seatAccounts.length > 0));
  }
  return ledgers;
}

export function reconcileCreatorAccounts(ledgers, snapshots, reviewedLinks) {
  const claims = groupBy(snapshots.flatMap((snapshot) => snapshot.account_transfer_claims ?? []), (claim) => claim.source_user_id);
  const globalReviews = new Map();
  const gameReviews = new Map();
  for (const link of reviewedLinks ?? []) {
    if (link.game_id && !ledgers.has(link.game_id)) {
      throw new HostReportError("A reviewed account link references a game absent from the ledger inputs.");
    }
    if (link.game_id && !gameReviews.has(link.game_id)) gameReviews.set(link.game_id, new Map());
    const links = link.game_id ? gameReviews.get(link.game_id) : globalReviews;
    if (links.has(link.source_user_id) && links.get(link.source_user_id) !== link.target_user_id) {
      throw new HostReportError("Reviewed account links contain conflicting targets for one source and scope.");
    }
    links.set(link.source_user_id, link.target_user_id);
  }

  function resolveAccount(user, ledger) {
    const visited = new Set();
    let earliestClaim = Date.parse(ledger.createdAt);
    let reviewed = false;
    let claimBacked = false;
    while (user) {
      if (visited.has(user)) return { user: null, evidence: "ambiguous" };
      visited.add(user);
      const review = gameReviews.get(ledger.id)?.get(user) ?? globalReviews.get(user);
      if (review) {
        reviewed = true;
        user = review;
        continue;
      }
      const eligibleClaims = (claims.get(user) ?? []).filter((claim) => Date.parse(claim.claimed_at) >= earliestClaim);
      const targets = unique(eligibleClaims.map((claim) => claim.claimed_by_user_id));
      if (targets.length > 1) return { user: null, evidence: "ambiguous" };
      if (!targets.length) {
        return { user, accounts: [...visited], evidence: reviewed ? "reviewed" : claimBacked ? "claimBacked" : "original" };
      }
      claimBacked = true;
      earliestClaim = Math.min(...eligibleClaims.map((claim) => Date.parse(claim.claimed_at)));
      user = targets[0];
    }
    return { user: null, evidence: "ambiguous" };
  }

  for (const ledger of ledgers.values()) {
    const original = ledger.creator?.user;
    const resolution = resolveAccount(original, ledger);
    const seats = ledger.seatAccounts.filter((user) => user !== original).map((user) => resolveAccount(user, ledger));
    const compatibleSeats = seats.every((seat) => seat.user && seat.user === resolution.user);
    ledger.identityUser = compatibleSeats ? resolution.user : null;
    ledger.identityAccounts = ledger.identityUser ? unique([resolution, ...seats].flatMap((entry) => entry.accounts)) : [];
    ledger.attributionEvidence = !ledger.identityUser ? "ambiguous"
      : [resolution, ...seats].some((entry) => entry.evidence === "reviewed") ? "reviewed"
      : [resolution, ...seats].some((entry) => entry.evidence === "claimBacked") ? "claimBacked"
      : "original";
    if (claims.has(original)) ledger.guestStatus = true;
    if (original && !ledger.identityUser) ledger.conflictingCreator = true;
  }
}

export function opaqueProductOpsId(salt, prefix, value) {
  return `${prefix}_${createHmac("sha256", salt).update(value).digest("hex")}`;
}

export function readProductOps(snapshots, ledgers, settings, salt) {
  const journeyToGame = new Map();
  function addLink(journey, game) {
    if (journeyToGame.has(journey) && journeyToGame.get(journey) !== game) {
      throw new HostReportError("A Product Ops journey is mapped to multiple ledger games.");
    }
    journeyToGame.set(journey, game);
  }
  if (salt) {
    for (const id of ledgers.keys()) addLink(opaqueProductOpsId(salt, "journey", id), id);
  }
  for (const { journey_id, game_id } of settings.journey_links ?? []) {
    if (!ledgers.has(game_id)) throw new HostReportError("A journey link references a game absent from the ledger inputs.");
    addLink(journey_id, game_id);
  }

  const events = snapshots.flatMap((snapshot) => (snapshot.product_ops_events ?? []).filter(
    (event) => event.environment === (settings.environment ?? "production")
      && event.properties?.storage_mode === "supabase"
      && ["game.created", "game.finalized"].includes(event.event_name),
  ));
  // Each idempotency key already scopes lifecycle events to one journey in the
  // relay. Reject inconsistent copies instead of assigning one to either game.
  const valid = [];
  let conflictingKeys = 0;
  for (const copies of groupBy(events, (event) => event.idempotency_key).values()) {
    const [first] = copies;
    if (copies.some((event) => event.event_name !== first.event_name || (event.journey_id ?? null) !== (first.journey_id ?? null)
      || event.actor_id !== first.actor_id || Date.parse(event.occurred_at) !== Date.parse(first.occurred_at))) {
      conflictingKeys += 1;
      continue;
    }
    valid.push(first);
  }

  const journeys = new Map();
  const unkeyedCreations = [];
  for (const event of valid) {
    if (!event.journey_id) {
      if (event.event_name === "game.created") unkeyedCreations.push(easternDate(event.occurred_at));
      continue;
    }
    const gameId = journeyToGame.get(event.journey_id);
    const key = gameId ? `game:${gameId}` : `journey:${event.journey_id}`;
    const journey = journeys.get(key) ?? { gameId, creationEvents: [], finalizationEvents: [], ids: new Set() };
    journey.ids.add(event.journey_id);
    if (event.event_name === "game.created") journey.creationEvents.push(event);
    else journey.finalizationEvents.push(event);
    journeys.set(key, journey);
  }
  for (const journey of journeys.values()) {
    journey.creationEvents.sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at));
    journey.finalizationEvents.sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at));
    journey.day = journey.creationEvents.length ? easternDate(journey.creationEvents[0].occurred_at) : null;
    journey.finalizedDay = journey.finalizationEvents.length ? easternDate(journey.finalizationEvents[0].occurred_at) : null;
    journey.actors = unique(journey.creationEvents.map((event) => event.actor_id));
  }
  return { journeys: [...journeys.values()], unkeyedCreations, conflictingKeys };
}
