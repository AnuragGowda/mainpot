"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { ChevronRight, LoaderCircle, Share2, X } from "lucide-react";
import { renderRecapPng } from "@/lib/recap-image";
import { getRecapCharacter, getRecapSubject, recapCaption } from "@/lib/recap-characters";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import {
  deriveRecapData,
  type RecapPrivacy,
} from "@/lib/recap";
import type { PlayerNet, Transfer } from "@/lib/settlement";
import type { GameSnapshot } from "@/lib/types";
import RecapStoryCard from "./RecapStoryCard";
import styles from "./Settlement.module.css";
import recapStyles from "./GameRecapDialog.module.css";
import { readRecapPrivacy, recapSessionKey, rememberRecapPrivacy } from "@/lib/recap-session";

interface GameRecapDialogProps {
  snapshot: GameSnapshot;
  nets: PlayerNet[];
  transfers: Transfer[];
  featuredPlayerId?: string;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Finished-game social recap. The link is a public landing-page URL only;
 * room codes and private ledger URLs never appear in this dialog.
 */
function GameRecapEditor({
  snapshot,
  nets,
  transfers,
  featuredPlayerId,
  triggerRef,
  onClose,
}: GameRecapDialogProps) {
  const { toast } = useToast();
  const svgRef = useRef<SVGSVGElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const amountsRef = useRef<HTMLInputElement>(null);
  const data = deriveRecapData(snapshot, nets, transfers);
  const subjectId = featuredPlayerId ?? getRecapSubject(data)?.id;
  const sessionKey = recapSessionKey(data.gameId, subjectId);
  const [privacy, setPrivacy] = useState<RecapPrivacy>(() => readRecapPrivacy(sessionKey));
  const exportLock = useRef(false);
  const [exporting, setExporting] = useState(false);
  const character = getRecapCharacter(data, privacy, subjectId);
  const caption = recapCaption(character);

  useEffect(() => {
    // Touch activation in WebKit can leave focus on the page before the dialog opens.
    const trigger = triggerRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      if (trigger?.isConnected && !trigger.disabled) {
        trigger.focus();
      }
    };
  }, [triggerRef]);

  useEffect(() => {
    function handleDialogKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), summary, [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
      ) ?? []).filter(element => element.getClientRects().length > 0);
      if (!focusable.length) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!dialogRef.current?.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleDialogKeyDown);
    return () => document.removeEventListener("keydown", handleDialogKeyDown);
  }, [onClose]);

  async function createPng() {
    if (!svgRef.current) throw new Error("The recap preview is still loading.");
    return renderRecapPng(svgRef.current);
  }

  async function handleShare() {
    if (exportLock.current) return;
    exportLock.current = true;
    setExporting(true);
    try {
      const image = await createPng();
      const file = new File([image], "mainpot-game-recap.png", { type: "image/png" });
      if (navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        try {
          await navigator.share({
            title: "Poker night recap · Mainpot",
            text: caption,
            files: [file],
          });
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") return;
        }
      }
      downloadBlob(image, "mainpot-game-recap.png");
      toast("Game card downloaded.", "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Couldn't share the recap.", "error");
    } finally {
      exportLock.current = false;
      setExporting(false);
    }
  }

  function updatePrivacy(next: RecapPrivacy) {
    rememberRecapPrivacy(sessionKey, next);
    setPrivacy(next);
  }


  const setBoolean = (key: "showResult" | "showPlayerCount" | "showDuration" | "showRebuys", value: boolean) => {
    updatePrivacy({ ...privacy, [key]: value });
  };

  function setAmountsAndLosses(value: boolean) {
    updatePrivacy({ ...privacy, showDollarAmounts: value, showLosses: value });
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-gray-950/70 p-0 backdrop-blur-md sm:flex sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-recap-title"
        aria-describedby="game-recap-description"
        className={`${styles.recapSheet} mx-auto flex h-[100dvh] w-full max-w-6xl flex-col overflow-hidden bg-(--ante-canvas) shadow-2xl focus:outline-none sm:h-[min(100dvh-2rem,820px)] sm:rounded-2xl`}
      >
        <header className="flex shrink-0 items-center justify-between gap-[8px] border-b border-(--ante-border) bg-(--ante-surface) px-[16px] py-[8px] pt-[max(8px,env(safe-area-inset-top))] sm:px-6">
          <h2 id="game-recap-title" className="text-lg leading-tight font-semibold tracking-tight text-gray-950">Your game card</h2>
          <button ref={closeButtonRef} type="button" onClick={onClose} aria-label="Close game recap" className="grid h-[44px] w-[44px] shrink-0 place-items-center rounded-lg text-gray-500 transition motion-reduce:transition-none hover:bg-gray-100 hover:text-gray-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950">
            <X aria-hidden size={20} />
          </button>
        </header>

        <div className={`${recapStyles.available} flex min-h-0 flex-1 flex-col`}>
          <div className={`${recapStyles.flow} flex min-h-0 flex-1 flex-col`}>
            <div className={`${recapStyles.body} min-h-0 flex-1 overflow-y-auto overscroll-contain lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(18rem,40%)]`}>
              <figure className={`${recapStyles.preview} mx-auto w-full max-w-[346px] px-[16px] py-[12px] lg:self-start`}>
                <RecapStoryCard
                  ref={svgRef}
                  data={data}
                  privacy={privacy}
                  mode="summary"
                  featuredPlayerId={subjectId}
                  sharePreview
                />
              </figure>

              <div className={`${recapStyles.stats} min-w-0 border-t border-(--ante-border) bg-(--ante-surface) px-[16px] py-2 lg:border-l lg:border-t-0 lg:px-6 lg:py-4`}>
                <details className="group">
                  <summary className="app-touch-row flex cursor-pointer list-none items-center gap-2 rounded-lg py-2 text-sm font-medium text-gray-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950">
                    <ChevronRight aria-hidden className="h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none group-open:rotate-90" />
                    Customize stats
                  </summary>
                  <fieldset disabled={exporting} className="min-w-0">
                    <legend className="sr-only">Card stats</legend>
                    {([
                      ["showResult", "Net result"],
                      ["showPlayerCount", "Player count"],
                      ["showDuration", "Game duration"],
                      ["showRebuys", "Rebuys"],
                    ] as const).map(([key, label]) => (
                      <label key={key} className="flex min-h-11 cursor-pointer items-center justify-between gap-3 border-t border-gray-100 py-2 text-sm text-gray-700 has-[:disabled]:cursor-default has-[:disabled]:text-gray-500">
                        <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
                        <input type="checkbox" aria-label={`Show ${label.toLowerCase()}`} disabled={key === "showResult" && !privacy.showDollarAmounts} checked={key === "showResult" ? privacy.showDollarAmounts && privacy[key] !== false : privacy[key] !== false} onChange={(event) => setBoolean(key, event.target.checked)} className="h-4 w-4 shrink-0 rounded border-gray-300 accent-gray-950" />
                      </label>
                    ))}
                  </fieldset>
                </details>
              </div>
            </div>
            <div className={`${recapStyles.privacy} shrink-0 border-t border-(--ante-border) bg-(--ante-surface) px-[16px] pt-1.5 sm:px-6`}>
              <div className="ml-auto max-w-sm">
                <label className="flex min-h-[44px] cursor-pointer items-center gap-[8px] py-[4px] text-sm leading-tight text-gray-800">
                  <input ref={amountsRef} id="game-recap-amounts" type="checkbox" checked={privacy.showDollarAmounts && privacy.showLosses} disabled={exporting} onChange={(event) => setAmountsAndLosses(event.target.checked)} className="h-[18px] w-[18px] shrink-0 rounded border-gray-300 accent-gray-950" />
                  Show amounts and losses
                </label>
                <p id="game-recap-description" className="text-xs leading-tight text-gray-600">Names stay private.</p>
              </div>
            </div>
          </div>
          <footer className={`${styles.recapShare} ${recapStyles.footer} shrink-0 bg-(--ante-surface) px-[16px] pt-2 sm:px-6`}>
            <div className="ml-auto max-w-sm">
              <button
                type="button"
                aria-controls="game-recap-amounts"
                disabled={exporting}
                className={`${recapStyles.privacyJump} min-h-[44px] items-center rounded text-xs font-medium text-gray-700 underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950`}
                onClick={() => amountsRef.current?.focus()}
              >
                Privacy options
              </button>
              <Button
                fullWidth
                size="md"
                aria-disabled={exporting}
                aria-busy={exporting}
                onClick={handleShare}
                className="h-auto min-h-[44px] gap-[8px] px-[12px] py-[8px] leading-tight aria-disabled:cursor-wait aria-disabled:opacity-70 motion-reduce:transition-none motion-reduce:active:translate-y-0"
                leftIcon={exporting ? <LoaderCircle aria-hidden size={17} className="shrink-0 motion-safe:animate-spin" /> : <Share2 aria-hidden size={17} className="shrink-0" />}
              >
                Share game card
              </Button>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}

/** Reset editor preferences when the game or requested player changes. */
export default function GameRecapDialog(props: GameRecapDialogProps) {
  return <GameRecapEditor key={recapSessionKey(props.snapshot.game.id, props.featuredPlayerId)} {...props} />;
}
