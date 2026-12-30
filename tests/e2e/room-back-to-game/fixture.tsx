import { createRoot } from "react-dom/client";
import SettlementScreen from "../../../components/Settlement/SettlementScreen";
import { ToastProvider } from "../../../components/ui/Toast";
import type { GameSnapshot, Player } from "../../../lib/types";

const at = "2026-01-01T20:00:00.000Z";
const seat = (id: string, name: string, isHost: boolean): Player => ({
  id, game_id: "game-1", session_id: `${id}-session`, name, is_host: isHost,
  user_id: null, joined_at: at, left_at: null,
});

// The viewer's seat comes from the URL; Riley's count was typed before going back.
localStorage.setItem("ante_session_id", `${location.hash.slice(1)}-session`);
const counted = { id: "counted", game_id: "game-1", event_type: "cash_out_updated" as const, actor_player_id: "host", subject_player_id: "riley", amount: 20, metadata: {}, created_at: at };
const snapshot: GameSnapshot = {
  game: {
    id: "game-1", code: "ABC234", name: "Friday", host_user_id: null, host_session_id: "host-session",
    host_name: "Sam", buy_in_amount: 20, status: "settling", created_at: at, ended_at: at, host_is_anonymous: false, expires_at: null,
  },
  players: [seat("host", "Sam", true), seat("riley", "Riley", false)],
  buyIns: [],
  cashOuts: [{ id: "cash-1", game_id: "game-1", player_id: "riley", amount: 20, created_at: at }],
  earlyCashOuts: [],
  events: [counted, { ...counted, id: "resumed", event_type: "game_resumed", subject_player_id: null, amount: null }],
};

createRoot(document.getElementById("fixture")!).render(
  <ToastProvider>
    <SettlementScreen snapshot={snapshot} />
  </ToastProvider>,
);
