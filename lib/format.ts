const currencyFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

/**
 * Formats a number as USD currency. Non-numbers and NaN fall back to $0.00.
 */
export function formatCurrency(amount: number): string {
  if (typeof amount !== "number" || Number.isNaN(amount)) {
    return currencyFormatter.format(0);
  }
  const normalizedAmount = Math.abs(amount) < 0.005 ? 0 : amount;
  return currencyFormatter.format(normalizedAmount);
}

/** Rounds a number to 2 decimal places (half away from zero via Math.round). */
export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Formats a net amount with an explicit sign: "+$50.00" for positive nets,
 * "-$30.00" for negative nets, and "$0.00" for (near) zero.
 */
export function formatSignedNet(net: number): string {
  if (!Number.isFinite(net) || Math.abs(net) < 0.005) {
    return currencyFormatter.format(0);
  }
  return net > 0
    ? `+${currencyFormatter.format(net)}`
    : `-${currencyFormatter.format(Math.abs(net))}`;
}

/** A result as the end screen shows it: +$20, −$20, $0. */
export const formatSignedMoney = (net: number) => `${net > 0 ? "+" : net < 0 ? "−" : ""}${formatMoney(Math.abs(net))}`;

/** USD without ".00" on whole amounts: "$40", "$12.50". Used on the table screens. */
export function formatMoney(amount: number): string {
  return formatCurrency(amount).replace(/\.00$/, "");
}

/** What a player leaving early settles with the host, in the host’s words. */
export const hostOwes = (player: string, net: number) =>
  net > 0 ? `You pay ${player} ${formatMoney(net)}` : net < 0 ? `${player} pays you ${formatMoney(-net)}` : "Nothing to pay";
