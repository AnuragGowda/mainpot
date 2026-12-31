"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import WrappingTextField from "@/components/WrappingTextField";
import AceScene from "@/components/AceScene";
import OpenGameFirst from "@/components/OpenGameFirst";
import { focusEntryField } from "@/components/focus-entry-field";
import { useToast } from "@/components/ui/Toast";
import { createGame, getGame, recordGameEvent, usingLocalStorage } from "@/lib/data";
import { getCurrentUserId } from "@/lib/auth-client";
import { getAccountName } from "@/lib/friends";
import { classifyProductOpsFailure, trackProductOpsEvent } from "@/lib/product-ops";
import { getActiveGames, getLastBuyIn, getPlayerName, getSessionId, setActiveGame, setLastBuyIn, setPlayerName, setTabHint } from "@/lib/session";
import { markPostGameEntry } from "@/lib/push-client";
import { navigateToFreshAppPage } from "@/lib/navigation";
import { onPageRestored } from "@/lib/restore";
import {
  PLAYER_NAME_MAX_LENGTH,
  validateGameName,
  validatePlayerName,
} from "@/lib/name-validation";

import { withTimeout } from "@/lib/request-timeout";
import { validateCurrencyAmount } from "@/lib/currency-input";
import { findHostedGames, rememberedHostedGames } from "@/lib/use-resumable-games";
import { formatMoney } from "@/lib/format";

const PRESETS = ["10", "20", "50"];

/** A check that fails or drags never stands in the way of hosting. */
const findOpenGames = () => withTimeout(findHostedGames(), "Could not check for open games.", 4_000).catch(() => []);

/** The presets, with the nearest one giving its place to another amount, so the row stays in order. */
function buyInRow(amount: string) {
  if (PRESETS.includes(amount)) return PRESETS;
  const distance = (preset: string) => Math.abs(Number(preset) - Number(amount));
  const nearest = PRESETS.reduce((best, preset) => (distance(preset) < distance(best) ? preset : best));
  return PRESETS.map((preset) => (preset === nearest ? amount : preset));
}

function singleLineGameName(value: string) {
  return value.replace(/(?:\r\n|\r|\n)+/g, " ");
}

interface FormErrors {
  name?: string;
  gameName?: string;
  buyIn?: string;
}

export default function CreateGamePage() {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [ready, setReady] = useState(false);
  const nameEdited = useRef(false);
  const creationInFlight = useRef(false);
  const [gameName, setGameName] = useState("");
  const [buyIn, setBuyIn] = useState("20");
  const [buyIns, setBuyIns] = useState(PRESETS);
  const [otherBuyIn, setOtherBuyIn] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [loading, setLoading] = useState(false);
  const [creationError, setCreationError] = useState<string | null>(null);
  const [openGames, setOpenGames] = useState(rememberedHostedGames);
  const [checking, setChecking] = useState(true);
  async function checkOpenGames() {
    const found = await findOpenGames();
    setOpenGames(found);
    setChecking(false);
    return found.length > 0;
  }
  useEffect(() => onPageRestored(() => {
    creationInFlight.current = false;
    setLoading(false);
    void checkOpenGames();
  }), []);
  useEffect(() => {
    setName((current) => current || getPlayerName() || "");
    setReady(true);
    void checkOpenGames();
    const previousGames = getActiveGames();
    if (previousGames.length) {
      void Promise.all(previousGames.map(async (code) => {
        try {
          const game = await getGame(code);
          if (!game) return null;
          if (game.status !== "ended") return;
          if (window.sessionStorage.getItem(`returned:${code}`)) return null;
          window.sessionStorage.setItem(`returned:${code}`, "1");
          const userId = await withTimeout(getCurrentUserId(), "Could not confirm your session. Check your connection and try again.");
          const isHost = game.host_user_id
            ? game.host_user_id === userId
            : game.host_session_id === getSessionId();
          if (isHost) {
            await recordGameEvent(game.id, "host_returned_to_create");
            trackProductOpsEvent("host.returned_to_create", {}, game.id);
          }
        } catch {
          // A transient recovery lookup must not hide the other unfinished
          // tables stored on this device.
        }
        return null;
      }));
    }
    const params = new URLSearchParams(window.location.search);
    const suggestedName = singleLineGameName(params.get("name") ?? "").trim();
    const suggestedBuyIn = Number(params.get("buyin") ?? getLastBuyIn());
    setGameName((current) => current || suggestedName || `${new Date().toLocaleDateString("en-US", { weekday: "long" })} Night`);
    if (!validateCurrencyAmount(suggestedBuyIn, { allowZero: false })) {
      setBuyIn(String(suggestedBuyIn));
      setBuyIns(buyInRow(String(suggestedBuyIn)));
    }
    void getAccountName().then((accountName) => {
      if (accountName && !nameEdited.current && !creationInFlight.current) setName(accountName);
    }).catch(() => undefined);
  }, []);

  function changeGameName(value: string) {
    setGameName(singleLineGameName(value));
    setErrors((current) => ({ ...current, gameName: undefined }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || checking || creationInFlight.current) return;

    const trimmedName = name.trim();
    const trimmedGameName = gameName.trim();
    const parsedBuyIn = Number(buyIn);

    const nextErrors: FormErrors = {};
    nextErrors.name = validatePlayerName(trimmedName) ?? undefined;
    nextErrors.gameName = validateGameName(trimmedGameName) ?? undefined;
    nextErrors.buyIn = buyIn.trim() ? validateCurrencyAmount(buyIn, { allowZero: false }) ?? undefined : "Enter the buy-in.";
    setCreationError(null);
    setErrors(nextErrors);
    const invalidField = nextErrors.name ? "create-name"
      : nextErrors.gameName ? "create-game-name"
      : nextErrors.buyIn ? "create-buy-in" : null;
    if (invalidField) {
      const input = document.getElementById(invalidField);
      focusEntryField(input);
      return;
    }

    creationInFlight.current = true;
    setLoading(true);
    try {
      // Another tab or device may have hosted since.
      if (await checkOpenGames()) {
        setLoading(false);
        creationInFlight.current = false;
        return;
      }
      setPlayerName(trimmedName);
      const userId = await withTimeout(getCurrentUserId(), "Could not confirm your session. Check your connection and try again.");
      const { code } = await createGame(trimmedGameName, trimmedName, parsedBuyIn, userId);
      setActiveGame(code, { notify: false });
      setLastBuyIn(parsedBuyIn);
      markPostGameEntry(code);
      setTabHint("ante_post_create_source_game", code);
      toast("Game created!", "success");
      // A document navigation avoids carrying a stale Next.js client across a
      // deployment and gives the new room a clean service-worker/app shell.
      navigateToFreshAppPage(`/game/${code}`);
    } catch (err) {
      trackProductOpsEvent("game.create_failed", {
        reason: classifyProductOpsFailure(err),
        storage_mode: usingLocalStorage() ? "local_storage" : "supabase",
      });
      const failureMessage =
        err instanceof Error
          ? err.message
          : err && typeof err === "object" && "message" in err && typeof err.message === "string"
            ? err.message
            : "Something went wrong. Please try again.";
      const message = failureMessage === "Finish your active guest game before starting another."
        ? "Guest accounts can keep two unfinished tables. Resume or finish one before starting another."
        : failureMessage;
      setCreationError(message);
      window.requestAnimationFrame(() => document.getElementById("creation-error")?.focus());
      setLoading(false);
      creationInFlight.current = false;
    }
  }

  function chooseBuyIn(amount: string | null) {
    setOtherBuyIn(amount === null);
    setBuyIn(amount ?? "");
    setErrors((current) => ({ ...current, buyIn: undefined }));
  }

  const [openGame] = openGames;
  if (openGame) return <OpenGameFirst key={openGame.code + openGame.status} game={openGame} onClosed={checkOpenGames} />;

  return (
    <div className="flex min-h-[calc(100dvh-var(--safe-area-top))] flex-col">
      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-md px-5 wrap-anywhere focus:outline-none lg:max-w-[32rem] lg:pt-[7vh]">
        <header className="flex min-h-[60px] flex-wrap items-center justify-between gap-x-3 pt-2">
          <h1 className="app-display-title text-[1.75rem]">New game</h1>
          <Link href="/" className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-lg px-2 -mr-2 font-semibold text-gray-600">Cancel</Link>
        </header>
        <form id="create-game" aria-label="Game details" onSubmit={handleSubmit} noValidate className="min-w-0">
          <div className="mt-3 space-y-4">
            <WrappingTextField
              disabled={!ready || loading}
              id="create-game-name"
              label="Name"
              value={gameName}
              onChange={changeGameName}
              onPaste={(event) => {
                const text = event.clipboardData.getData("text/plain");
                const line = singleLineGameName(text);
                if (line === text) return;
                event.preventDefault();
                const field = event.currentTarget;
                field.setRangeText(line, field.selectionStart, field.selectionEnd, "end");
                changeGameName(field.value);
              }}
              error={errors.gameName}
            />
            <fieldset disabled={!ready || loading} className="min-w-0">
              <legend className="mb-1.5 text-sm font-medium text-gray-700">Buy-in</legend>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(4rem,1fr))] gap-2">
                {[...buyIns, null].map((amount) => {
                  const pressed = amount === null ? otherBuyIn : !otherBuyIn && buyIn === amount;
                  return (
                    <button key={amount ?? "other"} type="button" aria-pressed={pressed} onClick={() => chooseBuyIn(amount)}
                      className={`min-h-[50px] rounded-[10px] font-semibold ${pressed ? "bg-(--ante-accent) text-white" : "bg-(--ante-soft)"}`}>
                      {amount ? formatMoney(Number(amount)) : "Other"}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            {otherBuyIn ? (
              <Input
                disabled={!ready || loading}
                id="create-buy-in"
                label="Buy-in amount"
                type="text"
                inputMode="decimal"
                prefix="$"
                autoFocus
                className="h-[54px]!"
                value={buyIn}
                onChange={(event) => { setBuyIn(event.target.value); setErrors({ ...errors, buyIn: undefined }); }}
                required
                error={errors.buyIn}
              />
            ) : null}
            <Input
              disabled={!ready || loading}
              id="create-name"
              label="Your name"
              value={name}
              onChange={(event) => { nameEdited.current = true; setName(event.target.value); setErrors({ ...errors, name: undefined }); }}
              required
              autoComplete="name"
              className="h-[54px]!"
              maxLength={PLAYER_NAME_MAX_LENGTH}
              error={errors.name}
            />
          </div>
        </form>

        {creationError ? <p id="creation-error" tabIndex={-1} role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{creationError}</p> : null}
        <div data-focus-obstacle="bottom" className="sticky bottom-0 bg-white pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <Button type="submit" form="create-game" fullWidth loading={loading} disabled={!ready || checking} className="h-auto! min-h-[54px] py-2">
            {ready ? "Start game" : "Loading game setup…"}
          </Button>
        </div>
      </main>
      <AceScene pose="neutral" />
    </div>
  );
}
