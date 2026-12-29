import { validateCurrencyAmount } from "@/lib/currency-input";
import { formatCurrency, round2 } from "@/lib/format";
import { calculateMinTransfers, type Transfer } from "@/lib/settlement";

export interface HeroDemoPlayer {
  id: string;
  name: string;
  boughtIn: number;
  initialChips: string;
}

export const HERO_DEMO_PLAYERS: readonly HeroDemoPlayer[] = [
  { id: "alex", name: "Alex", boughtIn: 40, initialChips: "20" },
  { id: "morgan", name: "Morgan", boughtIn: 40, initialChips: "60" },
  { id: "sam", name: "Sam", boughtIn: 40, initialChips: "30" },
  { id: "jordan", name: "Jordan", boughtIn: 40, initialChips: "50" },
];

export const HERO_DEMO_INITIAL_CHIPS: Record<string, string> = Object.fromEntries(
  HERO_DEMO_PLAYERS.map((player) => [player.id, player.initialChips]),
);

const HERO_DEMO_TOTAL_IN = round2(
  HERO_DEMO_PLAYERS.reduce((sum, player) => sum + player.boughtIn, 0),
);

const wholeDollarFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

export function formatDemoAmount(amount: number): string {
  const rounded = round2(Math.abs(amount));
  if (Math.abs(rounded - Math.round(rounded)) < 0.005) {
    return wholeDollarFormatter.format(Math.round(rounded));
  }
  return formatCurrency(rounded);
}

export interface HeroDemoState {
  rows: Array<HeroDemoPlayer & { raw: string; invalid: boolean; amount: number | null }>;
  changed: boolean;
  hasInvalid: boolean;
  totalIn: number;
  totalOut: number | null;
  difference: number | null;
  balanced: boolean;
  badgeText: string;
  transfers: Transfer[];
}

/** Evaluates the homepage example game using the real settlement solver. */
export function evaluateHeroDemo(chips: Record<string, string>): HeroDemoState {
  const rows = HERO_DEMO_PLAYERS.map((player) => {
    const raw = chips[player.id] ?? "";
    const invalid = !raw.trim() || Boolean(validateCurrencyAmount(raw));
    const amount = invalid ? null : round2(Number(raw));
    return { ...player, raw, invalid, amount };
  });

  const changed = rows.some((row) => row.raw.trim() !== row.initialChips);
  const hasInvalid = rows.some((row) => row.invalid);
  const totalOut = hasInvalid
    ? null
    : round2(rows.reduce((sum, row) => sum + (row.amount ?? 0), 0));
  const difference = totalOut === null ? null : round2(HERO_DEMO_TOTAL_IN - totalOut);
  const balanced = difference !== null && Math.abs(difference) < 0.005;
  const transfers = balanced
    ? calculateMinTransfers(
        rows.map((row) => ({
          playerId: row.id,
          name: row.name,
          net: round2((row.amount ?? 0) - row.boughtIn),
        })),
      )
    : [];

  const badgeText = hasInvalid
    ? "Check chips"
    : balanced
      ? "Even"
      : `${formatDemoAmount(difference!)} ${difference! > 0 ? "short" : "over"}`;

  return {
    rows,
    changed,
    hasInvalid,
    totalIn: HERO_DEMO_TOTAL_IN,
    totalOut,
    difference,
    balanced,
    badgeText,
    transfers,
  };
}

export const exampleMissingAddOn = { playerId: "5", amount: 10 };

export const settlementExample = [
  { id: 1, name: "Alex", purchases: [40, 40], cashOut: 18.75 },
  { id: 2, name: "Morgan", purchases: [40], cashOut: 132.25 },
  { id: 3, name: "Sam", purchases: [40, 40], cashOut: 58.50 },
  { id: 4, name: "Jordan", purchases: [40, 20], cashOut: 100.50 },
  { id: 5, name: "Casey", purchases: [40, exampleMissingAddOn.amount], cashOut: 0 },
].map((player) => {
  const playerId = String(player.id);
  const moneyIn = player.purchases.reduce((total, amount) => total + amount, 0);
  return {
    ...player,
    playerId,
    moneyIn,
    recordedBuyIns: moneyIn - (playerId === exampleMissingAddOn.playerId ? exampleMissingAddOn.amount : 0),
    net: round2(player.cashOut - moneyIn),
  };
});

export const examplePayments = calculateMinTransfers(settlementExample);
export const examplePaymentSummary = examplePayments
  .map(({ from, to, amount }) => `${from} pays ${to} ${formatCurrency(amount)}.`)
  .join(" ");
