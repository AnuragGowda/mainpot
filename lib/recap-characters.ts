import { formatDuration, type RecapData, type RecapPrivacy } from './recap';

export type CharacterKind = 'mayor' | 'sponsor' | 'baron' | 'social' | 'encore' | 'marathoner' | 'correspondent';
export type CharacterDirection = 'society' | 'pocket';
export interface RecapCharacter {
  kind: CharacterKind;
  title: string[];
  line: string;
  lineStats?: ('players' | 'duration' | 'rebuys')[];
  result?: number;
}

/** Missing explicit IDs never fall through to someone else's money. */
export function getRecapSubject(data: RecapData, playerId?: string) {
  return playerId !== undefined ? data.players.find(p => p.id === playerId)
    : [...data.players].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)[0];
}

/** Match the displayed USD precision, including symmetric half-cent rounding. */
export function recapCents(value: number): number | undefined {
  if (!Number.isFinite(value)) return undefined;
  const magnitude = Math.abs(value) * 100;
  const cents = Math.round(magnitude + Number.EPSILON * magnitude);
  if (!Number.isSafeInteger(cents)) return undefined;
  return cents === 0 ? 0 : Math.sign(value) * cents;
}

export function recordedDuration(minutes?: number): number | undefined {
  return minutes !== undefined && Number.isSafeInteger(Math.floor(minutes)) && minutes >= 1 ? Math.floor(minutes) : undefined;
}

export function visibleTableRebuys(data: RecapData, privacy: RecapPrivacy): number | undefined {
  return privacy.showRebuys !== false && privacy.hiddenPlayerIds.length === 0
    && Number.isSafeInteger(data.rebuyCount) && data.rebuyCount > 0 ? data.rebuyCount : undefined;
}

function visibleResult(data: RecapData, privacy: RecapPrivacy, playerId?: string) {
  const player = getRecapSubject(data, playerId);
  const cents = player ? recapCents(player.net) : undefined;
  if (!player || cents === undefined || privacy.showResult === false
    || !privacy.showDollarAmounts || privacy.hiddenPlayerIds.includes(player.id)
    || (!privacy.showLosses && cents < 0)) return undefined;
  return cents / 100;
}

// FNV-1a over UTF-16 code units, unsigned 32 bit. Never include names or stats.
function stableScore(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return hash >>> 0;
}

/**
 * All eligible identities have equal standing. A game/player-derived total order
 * chooses one; lexical kind order breaks hash ties. Privacy is applied BEFORE
 * ranking. Hidden facts cannot affect either eligibility or the seed.
 */
export function getRecapCharacter(data: RecapData, privacy: RecapPrivacy, playerId?: string): RecapCharacter {
  const player = getRecapSubject(data, playerId);
  const result = visibleResult(data, privacy, playerId);
  const kinds: CharacterKind[] = ['social', 'correspondent'];
  if (result !== undefined) kinds.push(result === 0 ? 'baron' : result > 0 ? 'mayor' : 'sponsor');
  if (player && !privacy.hiddenPlayerIds.includes(player.id) && privacy.showRebuys !== false
    && Number.isSafeInteger(player.rebuyCount) && player.rebuyCount > 0) kinds.push('encore');
  const duration = recordedDuration(data.durationMinutes);
  if (privacy.showDuration !== false && duration !== undefined && duration >= 240) kinds.push('marathoner');
  const seed = JSON.stringify(['felt-society-v1', data.gameId, playerId ?? player?.id ?? null]);
  const kind = kinds.sort((a, b) => stableScore(seed + a) - stableScore(seed + b) || (a < b ? -1 : a > b ? 1 : 0))[0];
  const playerCount = privacy.showPlayerCount !== false && Number.isSafeInteger(data.playerCount)
    ? data.playerCount
    : 0;
  const tableLine = playerCount > 0
    ? `${playerCount} ${playerCount === 1 ? 'player' : 'players'} at the table.`
    : '';
  switch (kind) {
    case 'encore': {
      const rebuys = player!.rebuyCount;
      return {
        kind, title: ['The Encore', 'Artist'],
        line: `Back in for ${rebuys} ${rebuys === 1 ? 'rebuy' : 'rebuys'}.`, result,
      };
    }
    case 'marathoner': return {
      kind, title: ['The Felt', 'Marathoner'],
      line: `${formatDuration(duration!)} at the table.`, lineStats: ['duration'], result,
    };
    case 'correspondent': return {
      kind, title: ['The Group Chat', 'Correspondent'], result,
      ...(duration !== undefined && privacy.showDuration !== false && playerCount !== 1
        ? { line: `${formatDuration(duration)} from start to finish.`, lineStats: ['duration'] }
        : { line: tableLine, lineStats: tableLine ? ['players'] : undefined }),
    };
    case 'social': {
      const base = { kind, title: ['The Table', 'Celebrity'], result };
      const rebuys = visibleTableRebuys(data, privacy);
      if (playerCount > 1 && duration !== undefined && privacy.showDuration !== false) {
        return { ...base, line: `${playerCount} players over ${formatDuration(duration)}.`, lineStats: ['players', 'duration'] };
      }
      if (playerCount > 1 && rebuys !== undefined) {
        return { ...base, line: `${playerCount} players, ${rebuys} ${rebuys === 1 ? 'rebuy' : 'rebuys'} total.`, lineStats: ['players', 'rebuys'] };
      }
      return { ...base, line: tableLine, lineStats: tableLine ? ['players'] : undefined };
    }
    case 'baron': return {
      kind, title: ['The Break-Even', 'Baron'], line: 'Even to the cent.', result,
    };
    case 'mayor': return {
      kind, title: ['Mayor of', 'Value Town'], line: 'Cashed out ahead.', result,
    };
    case 'sponsor': return {
      kind, title: ['The Table', 'Sponsor'], line: 'Finished the game down.', result,
    };
  }
}

export function recapCaption(character: RecapCharacter) {
  return [`${character.title.join(' ')}.`, character.line, 'mainpot.app'].filter(Boolean).join(' ');
}

export function characterMoney(value: number, signed = false) {
  const cents = recapCents(value);
  if (cents === undefined) return '—';
  const sign = signed && cents !== 0 ? cents > 0 ? '+' : '−' : '';
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2,
  }).format(Math.abs(cents) / 100);
  return `${sign}$${formatted}`;
}
