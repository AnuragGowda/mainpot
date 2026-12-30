"use client";

import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ResumeGameCard } from "@/components/ResumeBanner";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import GameSetupShell from "@/components/GameSetupShell";
import TemplateManager from "@/components/TemplateManager";
import TemplateRosterFields, { templateRosterNames } from "@/components/TemplateRosterFields";
import TemplateTextField from "@/components/TemplateTextField";
import styles from "./rematch-layout.module.css";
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
import {
  TEMPLATE_NAME_MAX_LENGTH,
  lobbyNameKey,
  PLAYER_NAME_MAX_LENGTH,
  validateGameName,
  validateHumanName,
  validatePlayerName,
} from "@/lib/name-validation";

import { useResumableGames } from "@/lib/use-resumable-games";
import { MAX_REGULAR_SEATS, uniqueRosterNames } from "@/lib/regular-roster";

import { withTimeout } from "@/lib/request-timeout";
import { validateCurrencyAmount } from "@/lib/currency-input";

const GameTemplateSelect = lazy(() => import("@/components/GameTemplateSelect"));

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
  const [buyIn, setBuyIn] = useState("");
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
  const [showNewTable, setShowNewTable] = useState(false);
  const pendingFocusId = useRef<string | null>(null);
  const resumeGames = useResumableGames().filter((game) => game.status !== "ended");
  const showResume = resumeGames.length > 0 && !showNewTable && !loading;

  useLayoutEffect(() => {
    const targetId = pendingFocusId.current;
    if (!targetId) return;
    pendingFocusId.current = null;
    document.getElementById(targetId)?.focus();
  }, [showResume]);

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
    if (suggestedName || suggestedBuyIn > 0 || rematchCode) setShowNewTable(true);
    if (suggestedName) setGameName(suggestedName);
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
      const disclosure = input?.closest("details");
      if (disclosure) disclosure.open = true;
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

  const buyInAmount = Number(buyIn);
  const hostBuyInNote = hostIsPlaying
    ? !validateCurrencyAmount(buyIn, { allowZero: false })
      ? `Your opening buy-in of $${buyInAmount.toFixed(2)} will be recorded when you create the game.`
      : null
    : "Host without an opening buy-in. You can buy in later.";

  const managingTemplates = templatesOpen && templates.length > 0;
  const hostKey = lobbyNameKey(name);
  const returningKeys = new Set(rematch?.players.map(lobbyNameKey).filter((key) => key !== hostKey));
  const showReturningControls = returningKeys.size > 0;
  const selectedReturning = regularNames.filter((player) => returningKeys.has(lobbyNameKey(player))).length;
  const setupDescription = rematch
    ? `From ${rematch.gameName}.`
    : "Your name, game name and buy-in are required.";

  function jumpToReturningPlayers() {
    const summary = document.getElementById("returning-players");
    const disclosure = summary?.closest("details");
    if (!summary || !disclosure) return;
    disclosure.open = true;
    summary.scrollIntoView({ block: "start", behavior: "instant" });
    focusEntryField(summary);
  }

  return (
    <GameSetupShell
      title={showResume ? `Unfinished ${resumeGames.length === 1 ? "table" : "tables"}` : managingTemplates ? "Templates" : rematch ? "Set up a rematch" : "Start a game"}
      description={!showResume && !managingTemplates ? setupDescription : undefined}
      contentClassName={rematch && !showResume && !managingTemplates ? styles.rematchContent : undefined}
    >
      {showResume ? (
        <div className="space-y-3 [&>section]:max-w-none [&>section_button]:min-h-11">
          <ResumeGameCard game={resumeGames[0]} />
          {resumeGames.slice(1).map((game) => (
            <section key={game.code} aria-label={game.status === "settling" ? "Finish game cash-outs" : "Resume active game"}>
              <Button variant="secondary" fullWidth className="h-auto! min-h-11 py-2 [overflow-wrap:anywhere]" onClick={() => navigateToFreshAppPage(`/game/${game.code}`)}>
                <span>{game.status === "settling" ? "Finish cash-outs for" : "Resume"} <bdi>{game.name}</bdi></span>
              </Button>
            </section>
          ))}
          <Button
            id="start-new-table"
            variant="ghost"
            aria-expanded={false}
            aria-controls="new-table-form"
            onClick={() => {
              pendingFocusId.current = "create-name";
              setShowNewTable(true);
            }}
          >
            Start a new table
          </Button>
        </div>
      ) : null}
      <div id="new-table-form" data-rematch={rematch ? "" : undefined} hidden={showResume} className={`space-y-4 has-[>details[open]]:pb-0 sm:pb-0 ${styles.setupSections} ${showReturningControls ? "pb-[calc(6rem+env(safe-area-inset-bottom))]" : "pb-[calc(4.5rem+env(safe-area-inset-bottom))]"}`}>
        {showReturningControls && !managingTemplates ? (
          <Button variant="secondary" className={`h-auto! min-h-11 py-2 ${styles.inlineRosterJump}`} disabled={loading} onClick={jumpToReturningPlayers}>
            Choose returning players
          </Button>
        ) : null}
        {canSaveTemplate && templates.length > 0 && !loading ? (
          <TemplateManager templates={templates} onChanged={setTemplates} open={templatesOpen} onOpenChange={setTemplatesOpen} />
        ) : null}
        {resumeGames.length ? (
          <div className="peer-open/templates:hidden">
            <Button
              variant="ghost"
              className="px-2"
              disabled={loading}
              onClick={() => {
                pendingFocusId.current = "start-new-table";
                setShowNewTable(false);
              }}
            >
              Back to unfinished tables
            </Button>
          </div>
        ) : null}
        {creationError ? <p id="creation-error" tabIndex={-1} role="alert" className="peer-open/templates:hidden rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{creationError}</p> : null}
        <Card padding="none" className={`peer-open/templates:hidden px-[clamp(16px,4.1vw,24px)] py-4 sm:py-6 ${styles.formSection}`}>
          <form aria-label="Game details" onSubmit={handleSubmit} onChange={() => setShowNewTable(true)} noValidate className="min-w-0 space-y-3">
            {templates.length ? (
              <Suspense fallback={null}>
                <GameTemplateSelect
                  disabled={loading}
                  templates={templates}
                  onSelect={(template) => {
                    const roster = uniqueRosterNames(template.preferred_roster);
                    const hostKey = lobbyNameKey(name);
                    setShowNewTable(true);
                    setErrors({});
                    setGameName(singleLineGameName(template.game_name));
                    setBuyIn(String(template.buy_in_amount));
                    setPreferredRoster(roster.join("\n"));
                    setRegularNames(roster.filter((player) => lobbyNameKey(player) !== hostKey).slice(0, MAX_REGULAR_SEATS));
                  }}
                />
              </Suspense>
            ) : null}
            <Input
              disabled={!ready || loading}
              id="create-name"
              label="Your name"
              value={name}
              onChange={(event) => { nameEdited.current = true; setName(event.target.value); setErrors({ ...errors, name: undefined }); }}
              required
              autoComplete="name"
              maxLength={PLAYER_NAME_MAX_LENGTH}
              error={errors.name}
            />
            <TemplateTextField
              disabled={!ready || loading}
              id="create-game-name"
              label="Game name"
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
            <div className={styles.buyInGroup}>
              <Input
                disabled={!ready || loading}
                id="create-buy-in"
                label="Buy-in amount"
                className={styles.buyInInput}
                type="text"
                min={1}
                step={0.01}
                inputMode="decimal"
                pattern="[0-9]*[.]?[0-9]*"
                prefix="$"
                value={buyIn}
                onChange={(event) => { setBuyIn(event.target.value); setErrors({ ...errors, buyIn: undefined }); }}
                required
                error={errors.buyIn}
              />
              <div className="border-y border-(--ante-border)" data-opening-buy-in>
                <label className="app-touch-row flex cursor-pointer items-center gap-2.5 py-2 text-sm font-medium text-gray-800">
                  <input
                    type="checkbox"
                    checked={hostIsPlaying}
                    disabled={loading}
                    onChange={(event) => setHostIsPlaying(event.target.checked)}
                    aria-describedby={hostBuyInNote ? "host-playing-help" : undefined}
                    className="h-4 w-4 shrink-0 rounded border-gray-300 accent-gray-950 focus:ring-gray-950"
                  />
                  Add my opening buy-in
                </label>
                {hostBuyInNote ? <p id="host-playing-help" className="pb-2 pl-6.5 text-sm leading-5 text-gray-600">{rematch && hostIsPlaying ? (
                    <>
                      <span className={styles.fullBuyInNote}>{hostBuyInNote}</span>
                      <span className={styles.shortBuyInNote}>${buyInAmount.toFixed(2)} will be recorded when you create.</span>
                    </>
                  ) : hostBuyInNote}</p> : null}
              </div>
            </div>
            {canSaveTemplate ? <fieldset disabled={loading} className="min-w-0 rounded-lg border border-gray-200 bg-gray-50 p-3.5">
              <label className="app-touch-row flex cursor-pointer items-center gap-2 text-sm font-medium text-gray-800">
                <input type="checkbox" checked={saveTemplate} onChange={(event) => setSaveTemplate(event.target.checked)} className="h-4 w-4 rounded border-gray-300 accent-gray-950 focus:ring-gray-950" />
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
            {rematchLoading ? <p role="status" className="text-sm text-gray-600">Loading last game’s players…</p> : null}
            {rematchError ? <p role="status" className="text-sm text-gray-600">Could not load last game’s players. You can include them below.</p> : null}
            <RegularRoster
              disclosureId={showReturningControls ? "returning-players" : undefined}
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
            <div
              data-focus-obstacle="bottom"
              className={[
                "fixed inset-x-0 bottom-0 z-20 border-t border-(--ante-border) bg-(--ante-surface) px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur sm:static sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none",
                showReturningControls && styles.returningDock,
                rematch && "[@media(min-width:1024px)_and_(min-height:760px)]:sticky [@media(min-width:1024px)_and_(min-height:760px)]:border-t [@media(min-width:1024px)_and_(min-height:760px)]:border-(--ante-border) [@media(min-width:1024px)_and_(min-height:760px)]:bg-(--ante-surface) [@media(min-width:1024px)_and_(min-height:760px)]:py-3",
              ].filter(Boolean).join(" ")}
            >
              {showReturningControls ? (
                <p id="returning-player-count" role="status" className="mb-2 text-xs leading-tight text-gray-600">
                  <span>{selectedReturning} returning {selectedReturning === 1 ? "player" : "players"}</span>
                  <span className="sr-only"> selected</span>
                </p>
              ) : null}
              {showReturningControls ? (
                <Button
                  variant="secondary"
                  disabled={loading}
                  onClick={jumpToReturningPlayers}
                  aria-describedby="returning-player-count"
                  className={`h-auto! min-h-11 py-2 ${styles.dockedRosterJump}`}
                >
                  Choose players
                </Button>
              ) : null}
              <Button type="submit" fullWidth loading={loading} disabled={!ready} aria-describedby={showReturningControls ? "returning-player-count" : undefined} className="h-auto! min-h-11 py-2">
                {ready ? "Create game" : "Loading game setup…"}
              </Button>
            </div>
          </form>
        </Card>
        <div className="peer-open/templates:hidden text-sm leading-5 text-gray-600">
          <p>Mainpot suggests who owes whom. If someone collected cash buy-ins, work out that payout separately.</p>
          <details className="mt-1">
            <summary className="app-touch-row cursor-pointer font-medium text-gray-700">Guest game limits</summary>
            <p>Guests can keep two unfinished tables open. Resume or finish one before starting another, or sign in for more history.</p>
          </details>
        </div>
      </div>
    </GameSetupShell>
  );
}
