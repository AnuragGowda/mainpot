import { createRoot } from "react-dom/client";
import GameRating from "../../../components/Settlement/GameRating";
import { ToastProvider } from "../../../components/ui/Toast";

createRoot(document.getElementById("fixture")!).render(
  <ToastProvider>
    <GameRating gameId="game-1" />
  </ToastProvider>,
);
