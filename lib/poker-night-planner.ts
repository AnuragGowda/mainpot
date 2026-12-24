export const MAX_PLAYERS = 30;
export const MAX_STACK = 1_000_000;
export const MAX_CHIPS = 10_000;
export const MAX_DENOMINATIONS = 8;
export const MAX_BLIND = 100_000_000;

export const number = new Intl.NumberFormat("en-US");
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export type GameFormat = "cash" | "tournament";

export function formatValue(value: number, format: GameFormat) {
  return format === "cash" ? dollars.format(value / 100) : number.format(value);
}

export function formatChipCount(count: number) {
  return `${number.format(count)} ${count === 1 ? "chip" : "chips"}`;
}

export function readWhole(raw: string, min: number, max: number) {
  const input = raw.trim();
  if (!/^\d{1,12}$/.test(input)) return null;
  const value = Number(input);
  return value >= min && value <= max ? value : null;
}

export function readValue(raw: string, format: GameFormat) {
  if (format === "tournament") return readWhole(raw, 1, MAX_STACK);
  const match = /^(?:(\d{1,5})(?:\.(\d{0,2}))?|\.(\d{1,2}))$/.exec(raw.trim());
  if (!match) return null;
  const cents = Number(match[1] ?? 0) * 100 + Number((match[2] ?? match[3] ?? "").padEnd(2, "0"));
  return cents >= 1 && cents <= MAX_STACK ? cents : null;
}

export type Chip = { value: number; quantity: number };
type ChipSplit = Chip & { each: number; dealt: number; remaining: number };
export type Distribution = {
  rows: ChipSplit[];
  each: number;
  dealt: number;
  remaining: number;
  dealtValue: number;
  remainingValue: number;
};
type DistributionResult =
  | { success: true; distribution: Distribution }
  | { success: false; reason: "invalid" | "value" | "split" | "exact" };

function inRange(value: number, min: number, max: number) {
  return Number.isInteger(value) && value >= min && value <= max;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

type ChipGroup = { index: number; value: number; limit: number; cost: number };

function bestStack(target: number, groups: ChipGroup[], size: number) {
  const unreachable = 1_000_000_000;
  let scores = new Int32Array(target + 1).fill(unreachable);
  let next = new Int32Array(target + 1);
  const queue = new Int32Array(target + 1);
  const picks: Uint16Array[] = [];
  let reachable = 0;
  scores[0] = 0;

  for (const { value, limit, cost } of groups) {
    const chosen = new Uint16Array(target + 1);
    const end = Math.min(target, reachable + value * limit);
    next.fill(unreachable, 0, end + 1);

    // A bounded coin change step. For each residue, a sliding minimum keeps
    // only candidates within the usable count of this chip, in O(target) time.
    for (let remainder = 0; remainder <= Math.min(value - 1, reachable); remainder++) {
      let head = 0;
      let tail = 0;
      for (let amount = remainder, step = 0; amount <= end; amount += value, step++) {
        if (head < tail && queue[head] < step - limit) head++;
        if (amount <= reachable && scores[amount] !== unreachable) {
          const score = scores[amount] - step * cost;
          while (head < tail) {
            const previous = queue[tail - 1];
            if (scores[remainder + previous * value] - previous * cost <= score) break;
            tail--;
          }
          queue[tail++] = step;
        }
        if (head < tail) {
          const previous = queue[head];
          chosen[amount] = step - previous;
          next[amount] = scores[remainder + previous * value] + chosen[amount] * cost;
        }
      }
    }
    picks.push(chosen);
    [scores, next] = [next, scores];
    reachable = end;
  }

  if (target > reachable || scores[target] === unreachable) return null;
  const counts = Array<number>(size).fill(0);
  let amount = target;
  for (let i = groups.length - 1; i >= 0; i--) {
    const count = picks[i][amount];
    counts[groups[i].index] += count;
    amount -= count * groups[i].value;
  }
  return counts;
}

export function distributeChips(players: number, stack: number, inventory: readonly Chip[]): DistributionResult {
  if (!inRange(players, 2, MAX_PLAYERS) || !inRange(stack, 1, MAX_STACK)
    || inventory.length === 0 || inventory.length > MAX_DENOMINATIONS
    || inventory.some(({ value, quantity }) => !inRange(value, 1, MAX_STACK) || !inRange(quantity, 0, MAX_CHIPS))
    || new Set(inventory.map(({ value }) => value)).size !== inventory.length) {
    return { success: false, reason: "invalid" };
  }

  const sorted = [...inventory].sort((a, b) => a.value - b.value);
  const inventoryValue = sorted.reduce((sum, chip) => sum + chip.value * chip.quantity, 0);
  if (inventoryValue < stack * players) return { success: false, reason: "value" };

  const usable = sorted.flatMap(({ value, quantity }, index) => {
    const available = Math.floor(quantity / players);
    return available > 0 && value <= stack ? [{ index, value, available }] : [];
  });
  if (usable.reduce((sum, chip) => sum + chip.value * chip.available, 0) < stack) {
    return { success: false, reason: "split" };
  }

  const divisor = usable.reduce((common, chip) => gcd(common, chip.value), 0);
  if (stack % divisor !== 0) return { success: false, reason: "exact" };

  // Use up to eight of each of the two smallest usable chips for change, then
  // prefer fewer chips for the rest. A bonus exceeds any possible chip count.
  const bonus = MAX_CHIPS * MAX_DENOMINATIONS + 1;
  const groups = usable.flatMap(({ index, value, available }, rank) => {
    const limit = Math.min(available, Math.floor(stack / value));
    const smallCount = rank < 2 ? Math.min(limit, 8) : 0;
    const chip = { index, value: value / divisor };
    const result: ChipGroup[] = [];
    if (smallCount) result.push({ ...chip, limit: smallCount, cost: 1 - bonus });
    if (limit > smallCount) result.push({ ...chip, limit: limit - smallCount, cost: 1 });
    return result;
  });
  const counts = bestStack(stack / divisor, groups, sorted.length);
  if (!counts) return { success: false, reason: "exact" };

  const rows = sorted.map((chip, i) => {
    const dealt = counts[i] * players;
    return { ...chip, each: counts[i], dealt, remaining: chip.quantity - dealt };
  });
  return {
    success: true,
    distribution: {
      rows,
      each: counts.reduce((sum, count) => sum + count, 0),
      dealt: rows.reduce((sum, row) => sum + row.dealt, 0),
      remaining: rows.reduce((sum, row) => sum + row.remaining, 0),
      dealtValue: stack * players,
      remainingValue: inventoryValue - stack * players,
    },
  };
}

export type BlindSettings = {
  openingSmall: number;
  chipStep: number;
  levels: number;
  levelMinutes: number;
  risePercent: number;
  breakEvery: number;
  breakMinutes: number;
};
type BlindRow = { start: number; minutes: number } & (
  | { kind: "level"; level: number; small: number; big: number }
  | { kind: "break"; after: number }
);
export type BlindSchedule = { rows: BlindRow[]; playingMinutes: number; totalMinutes: number };

/** Both blinds must be on the table together. The same chips can be reused next hand.
 * Search by denomination, never by face value (a blind can reach 100 million). */
export function checkBlindPair(small: number, big: number, inventory: readonly Chip[]) {
  const chips = inventory.filter((chip) => chip.quantity > 0 && chip.value <= big)
    .sort((a, b) => b.value - a.value);
  const capacity = Array<number>(chips.length + 1).fill(0);
  const divisor = Array<number>(chips.length + 1).fill(0);
  for (let i = chips.length - 1; i >= 0; i--) {
    capacity[i] = capacity[i + 1] + chips[i].value * chips[i].quantity;
    divisor[i] = gcd(divisor[i + 1], chips[i].value);
  }

  // Bound work per keystroke for unusual chip sets. Never label a timed-out
  // combination impossible or allow it onto a verified host sheet.
  let attempts = 50_000;
  function canPost(i: number, left: number, right: number): boolean {
    if (left + right === 0) return true;
    if (left + right > capacity[i] || left % divisor[i] || right % divisor[i]) return false;
    if (i === chips.length - 1) return true;
    const { value, quantity } = chips[i];
    const minUsed = Math.max(0, Math.ceil((left + right - capacity[i + 1]) / value));
    for (let a = Math.min(quantity, Math.floor(left / value)); a >= 0; a--) {
      if (--attempts < 0) return false;
      const rest = left - a * value;
      if (rest % divisor[i + 1]) continue;
      const maxRight = Math.min(quantity - a, Math.floor(right / value));
      for (let b = maxRight; b >= Math.max(0, minUsed - a); b--) {
        if (--attempts < 0) return false;
        if (canPost(i + 1, rest, right - b * value)) return true;
      }
    }
    return false;
  }
  if (canPost(0, small, big)) return "possible";
  return attempts < 0 ? "unverified" : "impossible";
}

export const blindFields = {
  openingSmall: { label: "Opening small blind", initial: "25", min: 1, max: MAX_STACK },
  chipStep: { label: "Chip increment", initial: "25", min: 1, max: MAX_STACK },
  levels: { label: "Levels", initial: "12", min: 2, max: 24 },
  levelMinutes: { label: "Minutes per level", initial: "15", min: 5, max: 60 },
  risePercent: { label: "Target increase (%)", initial: "40", min: 20, max: 75 },
  breakEvery: { label: "Levels between breaks", initial: "4", min: 2, max: 12 },
  breakMinutes: { label: "Minutes per break", initial: "10", min: 0, max: 30 },
} satisfies Record<keyof BlindSettings, { label: string; initial: string; min: number; max: number }>;

export function generateBlinds(settings: BlindSettings): BlindSchedule | null {
  const keys = Object.keys(blindFields) as (keyof BlindSettings)[];
  if (keys.some((key) => !inRange(settings[key], blindFields[key].min, blindFields[key].max))) return null;
  const { openingSmall, chipStep, levels, levelMinutes, risePercent, breakEvery, breakMinutes } = settings;
  if (openingSmall % chipStep !== 0) return null;

  const rows: BlindRow[] = [];
  let start = 0;
  let steps = openingSmall / chipStep;
  for (let level = 1; level <= levels; level++) {
    const small = steps * chipStep;
    const big = small * 2;
    if (big > MAX_BLIND) return null;
    rows.push({ kind: "level", level, start, minutes: levelMinutes, small, big });
    start += levelMinutes;
    if (breakMinutes > 0 && level % breakEvery === 0 && level < levels) {
      rows.push({ kind: "break", after: level, start, minutes: breakMinutes });
      start += breakMinutes;
    }
    steps = Math.max(steps + 1, Math.floor((steps * (100 + risePercent) + 50) / 100));
  }
  return { rows, playingMinutes: levels * levelMinutes, totalMinutes: start };
}
