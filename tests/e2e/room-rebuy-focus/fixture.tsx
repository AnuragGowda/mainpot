import { useState } from "react";
import { createRoot } from "react-dom/client";
import BuyInActions from "../../../components/GameRoom/BuyInActions";
import type { Game, Player } from "../../../lib/types";

declare global {
  interface Window {
    finishRebuy: (saved: boolean) => void;
    rebuyRequests: Array<{ amount: number; key: string }>;
  }
}

window.rebuyRequests = [];
const game = { buy_in_amount: 20 } as Game;
const players = [
  { id: "guest", name: "Christopher Montgomery-Wallace" },
  { id: "host", name: "Casey" },
] as Player[];

function RebuyFixture() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  async function rebuy(amount: number, _frontedBy: string | null, key: string) {
    window.rebuyRequests.push({ amount, key });
    setBusy(true);
    const saved = await new Promise<boolean>((resolve) => { window.finishRebuy = resolve; });
    setBusy(false);
    setStatus(saved ? "Saved" : "Synthetic failed write");
    return saved;
  }

  return (
    <main style={{ minHeight: "200vh" }}>
      <button type="button">Other action</button>
      <div role="status">{status}</div>
      <BuyInActions
        game={game}
        players={players}
        currentPlayerId="guest"
        isHost={false}
        hasBuyIn
        onBuyIn={async () => false}
        onRebuy={rebuy}
        ledgerAction={busy ? "rebuy" : null}
        onLeave={() => {}}
        leaving={false}
        left={false}
      />
    </main>
  );
}

createRoot(document.getElementById("fixture")!).render(<RebuyFixture />);
