import { formatCurrency, round2 } from "@/lib/format";
import { calculateMinTransfers } from "@/lib/settlement";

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
