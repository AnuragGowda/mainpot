import Card from "@/components/ui/Card";
import { formatCurrency, formatSignedNet } from "@/lib/format";
import type { PlayerNet } from "@/lib/settlement";

export interface NetListProps {
  nets: PlayerNet[];
  compact?: boolean;
  /** When set, the bank player is excluded from the main list and called
   *  out explicitly with a footer line. */
  bankPlayerId?: string;
  /** The residual the bank should display (difference = bought in - cashed
   *  out). When omitted, the footer shows $0.00 even. */
  bankResidual?: number;
}

interface NetMeta {
  amount: string;
  caption: string;
  amountClass: string;
}

function netMeta(net: number): NetMeta {
  if (net > 0.005) {
    return {
      amount: formatSignedNet(net),
      caption: `up ${formatCurrency(net)}`,
      amountClass: "text-emerald-700",
    };
  }
  if (net < -0.005) {
    return {
      amount: formatSignedNet(net),
      caption: `down ${formatCurrency(Math.abs(net))}`,
      amountClass: "text-red-800",
    };
  }
  return {
    amount: formatSignedNet(net),
    caption: "even",
    amountClass: "text-gray-600",
  };
}

/**
 * Per-player net result list: green "+$X" / red "-$X" / gray "$0.00",
 * each with an "up $X" / "down $X" / "even" caption.
 *
 * In bank mode (`bankPlayerId` set) the bank player is filtered out of the
 * main list — their residual is shown once in the footer instead, so a
 * balanced bank renders "$0.00 even" instead of duplicating its min-transfer
 * net in both places.
 */
export default function NetList({
  nets,
  compact = false,
  bankPlayerId,
  bankResidual,
}: NetListProps) {
  if (nets.length === 0) {
    return <p className="text-sm text-gray-500">No players.</p>;
  }

  const bank = bankPlayerId
    ? (nets.find((net) => net.playerId === bankPlayerId) ?? null)
    : null;
  const bankMeta = bankPlayerId ? netMeta(bankResidual ?? 0) : null;

  const list = (
    <>
      <ul className="divide-y divide-gray-100">
        {nets
          .filter((net) => net.playerId !== bankPlayerId)
          .map((net) => {
            const meta = netMeta(net.net);
            return (
              <li
                key={net.playerId}
                className={`flex flex-wrap items-center justify-between gap-3 ${compact ? "py-2" : "px-4 py-3"}`}
              >
                <span className="flex min-w-0 flex-1 basis-[6rem] flex-wrap items-center gap-2">
                  <span className={`font-medium text-gray-900 ${compact ? "min-w-0 max-w-full wrap-anywhere" : "break-words"}`}>{net.name}</span>
                </span>
                <div className="min-w-0 max-w-full text-right [overflow-wrap:anywhere]">
                  <p className={`text-base font-semibold tabular-nums ${meta.amountClass}`}>
                    {meta.amount}
                  </p>
                  {!compact ? <p className="text-xs text-gray-500">{meta.caption}</p> : null}
                </div>
              </li>
            );
          })}
      </ul>

      {bankMeta ? (
        <div className="border-t border-gray-100 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="min-w-0 flex-1 basis-[6rem] break-words font-medium text-gray-900">
              Bank{bank ? ` (${bank.name})` : ""}
            </span>
            <div className="min-w-0 max-w-full text-right [overflow-wrap:anywhere]">
              <p className={`font-semibold ${bankMeta.amountClass}`}>
                {bankMeta.amount}
              </p>
              <p className="text-xs text-gray-500">{bankMeta.caption}</p>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
  return compact ? <div className="border-y border-gray-200">{list}</div> : <Card padding="none">{list}</Card>;
}
