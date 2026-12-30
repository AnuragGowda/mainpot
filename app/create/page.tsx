"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import TemplateManager from "@/components/TemplateManager";
import TemplateRosterFields, { templateRosterNames } from "@/components/TemplateRosterFields";
import TemplateTextField from "@/components/TemplateTextField";
import { focusEntryField } from "@/components/focus-entry-field";
import RegularRoster from "@/components/RegularRoster";
import { useToast } from "@/components/ui/Toast";
import { createGame, getGame, getRematchSetup, type RematchSetup, recordGameEvent, usingLocalStorage } from "@/lib/data";
import { getGameTemplates, saveGameTemplate, type GameTemplate } from "@/lib/account-data";
import { getCurrentUser, getCurrentUserId } from "@/lib/auth-client";
import { getProfileById } from "@/lib/friends";
import { classifyProductOpsFailure, trackProductOpsEvent } from "@/lib/product-ops";
import { getActiveGames, getPlayerName, getSessionId, setActiveGame, setPlayerName, setTabHint } from "@/lib/session";
import { markPostGameEntry } from "@/lib/push-client";
import { navigateToFreshAppPage } from "@/lib/navigation";
import { onPageRestored } from "@/lib/restore";
import {
  TEMPLATE_NAME_MAX_LENGTH,
  lobbyNameKey,
  PLAYER_NAME_MAX_LENGTH,
  validateGameName,
  validateHumanName,
  validatePlayerName,
} from "@/lib/name-validation";

import { MAX_REGULAR_SEATS, uniqueRosterNames } from "@/lib/regular-roster";

import { withTimeout } from "@/lib/request-timeout";
import { validateCurrencyAmount } from "@/lib/currency-input";

const GameTemplateSelect = lazy(() => import("@/components/GameTemplateSelect"));

const BUY_INS = ["20", "40", "60"];

function singleLineGameName(value: string) {
  return value.replace(/(?:\r\n|\r|\n)+/g, " ");
}

interface FormErrors {
  name?: string;
  gameName?: string;
  buyIn?: string;
  newRegular?: string;
  templateName?: string;
}

export default function CreateGamePage() {
  const { toast } = useToast();

  const [name, setName] = useState("");
  const [ready, setReady] = useState(false);
  const nameEdited = useRef(false);
  const creationInFlight = useRef(false);
  const [gameName, setGameName] = useState("");
  const [buyIn, setBuyIn] = useState("40");
  const [otherBuyIn, setOtherBuyIn] = useState(false);
  const [hostIsPlaying, setHostIsPlaying] = useState(true);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [templates, setTemplates] = useState<GameTemplate[]>([]);
  const [canSaveTemplate, setCanSaveTemplate] = useState(false);
  const [saveTemplate, setSaveTemplate] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [preferredRoster, setPreferredRoster] = useState("");
  const [regularNames, setRegularNames] = useState<string[]>([]);
  const [newRegular, setNewRegular] = useState("");
  const [rematch, setRematch] = useState<RematchSetup | null>(null);
  const [rematchLoading, setRematchLoading] = useState(false);
  const [rematchError, setRematchError] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [loading, setLoading] = useState(false);
  const [creationError, setCreationError] = useState<string | null>(null);
  useEffect(() => onPageRestored(() => {
    creationInFlight.current = false;
    setLoading(false);
  }), []);
  useEffect(() => {
    setName((current) => current || getPlayerName() || "");
    setReady(true);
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
    const suggestedBuyIn = Number(params.get("buyin"));
    const rematchCode = params.get("rematch");
    setGameName((current) => current || suggestedName || `${new Date().toLocaleDateString("en-US", { weekday: "long" })} Night`);
    if (Number.isFinite(suggestedBuyIn) && suggestedBuyIn > 0) {
      setBuyIn(String(suggestedBuyIn));
    }
    if (rematchCode) {
      setRematchLoading(true);
      void withTimeout(getRematchSetup(rematchCode), "Could not load last game's players.")
        .then(setRematch)
        .catch(() => setRematchError(true))
        .finally(() => setRematchLoading(false));
    }
    void getCurrentUser().then((currentUser) => {
      if (currentUser && !currentUser.is_anonymous) {
        setCanSaveTemplate(true);
        void getProfileById(currentUser.id).then((profile) => {
          const displayName = profile?.display_name?.trim();
          if (displayName && !nameEdited.current && !creationInFlight.current) {
            setName(displayName);
            const hostKey = lobbyNameKey(displayName);
            setRegularNames((names) => names.filter((player) => lobbyNameKey(player) !== hostKey));
          }
        }).catch(() => undefined);
        return getGameTemplates(currentUser.id).then(setTemplates);
      }
    }).catch(() => undefined);
  }, []);

  function changeGameName(value: string) {
    setGameName(singleLineGameName(value));
    setErrors((current) => ({ ...current, gameName: undefined }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || creationInFlight.current) return;

    const trimmedName = name.trim();
    const trimmedGameName = gameName.trim();
    const parsedBuyIn = Number(buyIn);

    const nextErrors: FormErrors = {};
    nextErrors.name = validatePlayerName(trimmedName) ?? undefined;
    if (!nextErrors.name && regularNames.some((player) => lobbyNameKey(player) === lobbyNameKey(trimmedName))) {
      nextErrors.name = "You already have a host seat. Uncheck your name in Players tonight or use a different name.";
    }
    nextErrors.gameName = validateGameName(trimmedGameName) ?? undefined;
    nextErrors.buyIn = buyIn.trim() ? validateCurrencyAmount(buyIn, { allowZero: false }) ?? undefined : "Enter the buy-in.";
    if (saveTemplate && canSaveTemplate) {
      nextErrors.templateName = /[\r\n]/.test(templateName.trim())
        ? "Keep the name on one line."
        : validateHumanName(templateName, {
          label: "Template name", maxLength: TEMPLATE_NAME_MAX_LENGTH, optional: true,
        }) ?? undefined;
    }
    if (newRegular.trim()) {
      nextErrors.newRegular = regularNames.length >= MAX_REGULAR_SEATS
        ? "Uncheck a player to free a seat or clear this name."
        : "Choose Include player or clear this name before creating the game.";
    }
    setCreationError(null);
    setErrors(nextErrors);
    const invalidField = nextErrors.name ? "create-name"
      : nextErrors.gameName ? "create-game-name"
      : nextErrors.buyIn ? "create-buy-in"
      : nextErrors.templateName ? "create-template-name"
      : nextErrors.newRegular ? "create-regular" : null;
    if (invalidField) {
      const input = document.getElementById(invalidField);
      for (let parent = input?.closest("details"); parent; parent = parent.parentElement?.closest("details")) parent.open = true;
      focusEntryField(input);
      return;
    }

    creationInFlight.current = true;
    setLoading(true);
    try {
      setPlayerName(trimmedName);
      const userId = await withTimeout(getCurrentUserId(), "Could not confirm your session. Check your connection and try again.");
      const { code } = await createGame(
        trimmedGameName,
        trimmedName,
        parsedBuyIn,
        userId,
        undefined,
        { hostIsPlaying, regularNames },
      );
      // Make the room resumable before waiting on an optional template save.
      setActiveGame(code, { notify: false });
      if (saveTemplate && canSaveTemplate && userId) {
        try {
          await withTimeout(saveGameTemplate({
            userId,
            name: templateName.trim() || trimmedGameName,
            gameName: trimmedGameName,
            buyInAmount: parsedBuyIn,
            preferredRoster: preferredRoster.trim() ? templateRosterNames(preferredRoster) : regularNames,
          }), "The table was created, but its recurring template could not be confirmed.");
        } catch {
          toast("Game created, but the recurring template could not be saved.", "error");
        }
      }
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

  const showOtherBuyIn = otherBuyIn || !BUY_INS.includes(buyIn);
  const hostKey = lobbyNameKey(name);
  const hasReturning = Boolean(rematch?.players.some((player) => lobbyNameKey(player) !== hostKey));

  function chooseBuyIn(amount: string | null) {
    setOtherBuyIn(amount === null);
    setBuyIn(amount ?? "");
    setErrors((current) => ({ ...current, buyIn: undefined }));
  }

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col px-5 wrap-anywhere focus:outline-none">
      <header className="flex min-h-[60px] items-center justify-between gap-3 pt-2">
        <h1 className="app-display-title text-[1.6875rem]">New game</h1>
        <Link href="/" className="inline-flex min-h-11 items-center rounded-lg px-2 font-semibold text-gray-600">Cancel</Link>
      </header>
      <form id="create-game" aria-label="Game details" onSubmit={handleSubmit} noValidate className="min-w-0">
        <div className="mt-3 space-y-4">
          <TemplateTextField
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
            required
            submitOnEnter
            error={errors.gameName}
          />
          <fieldset disabled={!ready || loading} className="min-w-0">
            <legend className="mb-1.5 text-sm font-medium text-gray-700">Buy-in</legend>
            <div className="grid grid-cols-4 gap-2">
              {[...BUY_INS, null].map((amount) => {
                const pressed = amount === null ? showOtherBuyIn : !showOtherBuyIn && buyIn === amount;
                return (
                  <button key={amount ?? "other"} type="button" aria-pressed={pressed} onClick={() => chooseBuyIn(amount)}
                    className={`min-h-[50px] rounded-[10px] font-semibold ${pressed ? "bg-(--ante-accent) text-white" : "bg-(--ante-soft)"}`}>
                    {amount ? `$${amount}` : "Other"}
                  </button>
                );
              })}
            </div>
          </fieldset>
          {showOtherBuyIn ? (
            <Input
              disabled={!ready || loading}
              id="create-buy-in"
              label="Buy-in amount"
              type="text"
              inputMode="decimal"
              prefix="$"
              autoFocus={otherBuyIn}
              className="h-[54px]!"
              value={buyIn}
              onChange={(event) => { setOtherBuyIn(true); setBuyIn(event.target.value); setErrors({ ...errors, buyIn: undefined }); }}
              required
              error={errors.buyIn}
            />
          ) : errors.buyIn ? <p role="alert" className="text-sm text-red-700">{errors.buyIn}</p> : null}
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
          <p className="text-gray-600">Everyone else joins with a code.</p>
        </div>

        <details open={hasReturning || undefined} className="mt-3">
          <summary className="app-touch-row cursor-pointer py-2 text-gray-600">More options</summary>
          <div className="space-y-3 pb-3">
            {templates.length ? (
              <Suspense fallback={null}>
                <GameTemplateSelect
                  disabled={loading}
                  templates={templates}
                  onSelect={(template) => {
                    const roster = uniqueRosterNames(template.preferred_roster);
                    setErrors({});
                    setGameName(singleLineGameName(template.game_name));
                    setBuyIn(String(template.buy_in_amount));
                    setOtherBuyIn(false);
                    setPreferredRoster(roster.join("\n"));
                    setRegularNames(roster.filter((player) => lobbyNameKey(player) !== hostKey).slice(0, MAX_REGULAR_SEATS));
                  }}
                />
              </Suspense>
            ) : null}
            <label className="app-touch-row flex cursor-pointer items-center gap-2.5 py-2">
              <input type="checkbox" checked={hostIsPlaying} disabled={loading} onChange={(event) => setHostIsPlaying(event.target.checked)} className="size-4 shrink-0 accent-gray-950" />
              Add my opening buy-in
            </label>
            {rematchLoading ? <p role="status" className="text-sm text-gray-600">Loading last game’s players…</p> : null}
            {rematchError ? <p role="status" className="text-sm text-gray-600">Could not load last game’s players. You can include them below.</p> : null}
            <RegularRoster
              hostName={name}
              suggestions={[...templateRosterNames(preferredRoster), ...(rematch?.players ?? [])]}
              selected={regularNames}
              onChange={(names) => {
                setRegularNames(names);
                setErrors((current) => ({ ...current, name: undefined, newRegular: undefined }));
              }}
              newName={newRegular}
              onNewNameChange={(value) => {
                setNewRegular(value);
                setErrors((current) => ({ ...current, newRegular: undefined }));
              }}
              draftError={errors.newRegular}
              disabled={loading}
              canShareSeats={!usingLocalStorage()}
            />
            {canSaveTemplate ? <fieldset disabled={loading} className="min-w-0">
              <label className="app-touch-row flex cursor-pointer items-center gap-2.5">
                <input type="checkbox" checked={saveTemplate} onChange={(event) => setSaveTemplate(event.target.checked)} className="size-4 accent-gray-950" />
                Save as a game template
              </label>
              {saveTemplate ? (
                <div className="mt-3 space-y-3">
                  <TemplateTextField
                    id="create-template-name"
                    label="Template name"
                    value={templateName}
                    onChange={(value) => { setTemplateName(value); setErrors((current) => ({ ...current, templateName: undefined })); }}
                    hint="Leave blank to use the game name."
                    error={errors.templateName}
                    maxLength={TEMPLATE_NAME_MAX_LENGTH}
                  />
                  <TemplateRosterFields value={preferredRoster} onChange={setPreferredRoster} />
                </div>
              ) : null}
            </fieldset> : null}
          </div>
        </details>
      </form>

      {/* The template editor has its own form, so it sits outside this one. */}
      {canSaveTemplate && templates.length > 0 && !loading ? (
        <TemplateManager templates={templates} onChanged={setTemplates} open={templatesOpen} onOpenChange={setTemplatesOpen} />
      ) : null}

      {creationError ? <p id="creation-error" tabIndex={-1} role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{creationError}</p> : null}
      <div data-focus-obstacle="bottom" className="sticky bottom-0 mt-auto bg-white pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <Button type="submit" form="create-game" fullWidth loading={loading} disabled={!ready} className="h-auto! min-h-[54px] py-2">
          {ready ? "Start game" : "Loading game setup…"}
        </Button>
      </div>
    </main>
  );
}
