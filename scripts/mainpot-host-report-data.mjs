import { createHmac } from "node:crypto";

export class HostReportError extends Error {}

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
        user: request.owner_user_id, session: request.session_id, name: request.host_name,
      }));
      const audit = events.filter((event) => event.event_type === "game_created").map((event) => {
        const seat = players.get(event.actor_player_id);
        return { user: seat?.user_id, session: seat?.session_id, name: event.metadata?.player_name };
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
        .filter((time) => time >= Date.parse(createdAt) && time <= Date.parse(snapshot.observed_at));
      ledgers.set(game.id, {
        id: game.id,
        code: game.code,
        createdAt,
        day: createdAt ? easternDate(createdAt) : null,
        requests: [...(previous?.requests ?? []), ...requests],
        // An absent/deleted seat still carries the immutable name, when present.
        audit: [...(previous?.audit ?? []), ...audit],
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
    ledger.conflictingCreator = !ledger.creator && (ledger.requests.length > 0 || ledger.audit.some((entry) => entry.user));
  }
  return ledgers;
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
