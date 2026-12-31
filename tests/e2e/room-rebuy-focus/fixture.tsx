import { useState } from "react";
import { createRoot } from "react-dom/client";
import RebuySheet from "../../../components/GameRoom/RebuySheet";
import type { Player } from "../../../lib/types";

declare global {
  interface Window {
    finishRebuy: (saved: boolean) => void;
    rebuyRequests: Array<{ amount: number; key: string }>;
  }
}

window.rebuyRequests = [];
const lenders = [{ id: "host", name: "Christopher Montgomery-Wallace" }] as Player[];

function RebuyFixture() {
  const [open, setOpen] = useState(false);

  async function rebuy(amount: number, _frontedBy: string | null, key: string) {
    window.rebuyRequests.push({ amount, key });
    return new Promise<boolean>((resolve) => { window.finishRebuy = resolve; });
  }

  return (
    <main>
      <button type="button" onClick={() => setOpen(true)}>Rebuy</button>
      {open ? <RebuySheet kind="rebuy" tableAmount={20} hostName="Casey" lenders={lenders} onSubmit={rebuy} onClose={() => setOpen(false)} /> : null}
    </main>
  );
}

createRoot(document.getElementById("fixture")!).render(<RebuyFixture />);
