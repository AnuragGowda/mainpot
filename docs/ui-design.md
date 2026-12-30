# Mainpot UI

Mainpot should feel like a plain, quick table ledger. Lead with the task for the current phase. Keep money and status easy to scan with tabular amounts and explicit words. Do not add sections, helper text, badges or icons a screen can do without.

## Look

- White surfaces and near-black text. Plum `#5a2a6b` for the main button and `#f6f3f7` for soft secondary fills. Red only for missing money and errors.
- Corners are about 10px. No pill buttons and no profile circles in the room.
- Caprasimo for headlines, table names and the logo; Instrument Sans for everything else. Each is one token in `app/globals.css` (`--face-headline`, `--face-body`), so either can be swapped in one line.
- One `components/Logo`: lowercase "mainpot" with a spade dotting the i and a two-tone plum chip for the o. The chip rolls in and the spade drops only on the homepage, never with reduced motion. App icons and share images are the chip with a spade on a plum tile.

## Screens

- **Home, first visit:** headline, one line, Host a game, Join a game, the free line, then the example.
- **Home, returning:** unfinished games first, then a signed-in player's past games with date, players and result. Join with a code and Host a game stay at the bottom within thumb reach.
- **Host room:** one row per player with the total and a one-tap rebuy. A tap can be undone. Requests stack above End game and are answered by button or swipe. The last entry opens the game log.
- **Player room:** their own total, the others at the table, the log without edit controls, and one Rebuy button that opens a bottom sheet. Leave early uses the soft button style.
- **Game log:** newest first. The host edits, removes or puts back entries.
- **Chip count:** one amount per player, a tick once saved, and a single line saying what is left to count. A mismatch is resolved before payments show.
- **Payments:** what you owe or are owed, one block per payment with Venmo or Zelle when saved, then the rating once your own payments are marked.

## Shared components and spacing

- The same tokens carry from the homepage through setup and the account and room screens. Use `BrandHomeLink` for the wordmark and `SiteNav` for full navigation. The room has no site navigation, to leave space for play and settlement.
- Use the headline font for headings and table names. Handle player names, amounts, status, inputs and dense controls in the body font.
- Use `components/ui/Button`, `Input`, `Select`, `Card`, `Badge` and `Avatar` as the defaults, and `components/ui/Sheet` for bottom sheets. Use `GameSetupShell` for Create and Join. Prefer their existing variants before adding utility overrides. Keep decorative landing art in its own component styles.
- Use the global surface and ink tokens for foundations and the shared field border and hint tokens for form controls. Preserve the keyboard focus ring when composing a custom control. Use at least 4.5:1 contrast for normal text and 3:1 for boundaries and indicators needed to identify controls. [W3C Text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), [W3C Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html).
- Use the 4 px spacing scale. Start with 8 px inside control groups, 12 px between tightly related form items, 16 px inside phone cards, and 24–32 px to separate major sections. Use `app-touch-row` for custom phone disclosures and choice labels and keep frequent touch targets at least 44 CSS px tall. This is a product target based on the 44-point iOS default. Apply the WCAG minimum and spacing exceptions when evaluating other controls. [Apple Accessibility HIG](https://developer.apple.com/design/human-interface-guidelines/accessibility), [W3C Target Size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html).
- Associate hints and errors with their fields through shared `Input` props. Keep correction beside the field and leave the next action in reach. Explain payment responsibility before asking for confirmation.
- A new fixed or sticky bar that covers page content should declare `data-focus-obstacle="top"` or `data-focus-obstacle="bottom"`. Keep safe-area insets and enough end padding for the final control to scroll clear. `ViewportFocus` uses the bar’s rendered bounds when keyboard or validation focus moves. Surface one transient notice at the top edge; the room's Undo sits above its bottom controls. Announce routine updates without a floating notice. [W3C Focus Not Obscured](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html), [W3C Status Messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html).
- The landing example plays by itself while in view, in about 11 seconds: blank final chips are typed in, the totals line reads $5 short, one count is corrected, the payments appear and the finished result holds. It is scripted input to the real example and settlement function. Focusing or typing in a chips field stops it for the visit and fills every field with its finished value; edits then recalculate live, flag any mismatch and offer Reset. A Pause / Play control stops the motion. It plays only while the chip rows and payments are on screen together, pauses in a hidden tab, and reduced motion or server rendering shows the finished, editable result. The live region is silent while it plays, and the card never changes height. [W3C Pause, Stop, Hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html).

- The post-game score saves on the tap that chooses it. The row becomes a short thank-you with a Tell us more link; a failed save says so and leaves the scores available.

## Decisions at the table

- Give a returning host a direct way back to the unfinished game. Keep an empty roster closed and show selected regulars when a template or rematch supplies them.
- Use the same host, opening amount and two join choices for room codes and direct invitations. Show the full name when a guest needs to verify a host or a host needs to approve a player.
- While entries need review, keep the request cards in front of the host. A request to cash out early stays editable until the host confirms the payer, recipient and amount together.
- Show proposed transfers before locking. Keep corrections reachable, explain any mismatch next to the payment hold, and keep finalized payment controls in one ledger.
- Keep names out of recap images and captions. Show amounts and losses only after an explicit choice each time the editor opens. The private payment record remains separate.
- At 320 CSS px and with larger type, let rows wrap before reducing icon sizes or cutting off digits. Keep QR placement independent of the title length. Keep the landing example’s card height steady across balanced, mismatched, reset, and three-payment states.
- Use the same player-name matching in the calculator and the room. Include generated seat labels when checking for collisions. Identify both seats beside their inputs and wait for distinct names before showing transfers or adjustment choices.
- In Recent games, keep the game name and net result together. Give payment status and Rematch a separate line. Use labeled icons when account navigation cannot fit. Let the history load while checking the visible games in one batch. Missing progress means the check failed, and the affected games can be retried.
- On a short landscape screen, scroll the whole recap so the preview has room. Keep the privacy choice beside Share. In portrait, keep Share within reach while the card scrolls.

## How to review a change

Keep the landing page focused on starting or joining a game. Put the planner and calculator with the instructions and keep source and self-hosting links in the footer. In Recent games, give the result and payment status priority over lifetime statistics.

Start with a normal four-player game, then repeat the same task with long names, missing or duplicate values, large amounts and enlarged text. Inspect the rendered text and controls, including anything inside a clipped container. A page can be the correct width while a number or a link is invisible.

At 200% text, check 320, 768 and 844 px widths. Let the space available to each component determine when columns stack. Verify that longer names wrap at spaces and hyphens where possible. Check that opening Edit profile focuses the display name and Cancel returns focus to the button that opened it.

Impeccable helps review hierarchy, contrast, spacing and interaction states. Break UI helps choose difficult inputs for those checks. The skills guide review when invoked. Encode repeatable failures in tests so other contributors get the same protection without installing either skill.

## What CI checks

The existing browser job discovers `tests/e2e/design-regression.spec.ts` through the standard Playwright config. It asserts entry field contrast, phone target size and action placement, unobscured validation focus, useful join correction, and page-width reflow at 320, 390, and 1440 CSS px. It also checks keyboard traversal of a seven-seat room and cash-out form at 390 px, notice placement, and taking over the landing example from its animation, live chip edits, mismatch handling, reset, and layout stability. Lint and TypeScript check code conventions. Palette, hierarchy, spacing at other screen sizes, and native-device behavior still need review.

`room.spec.ts` covers undoing an add, approving by button and by swipe, the player's read-only log, correcting a wrongly approved rebuy and closing sheets. The default browser suite also covers the room, settlement presentation and planner. It checks the early payout confirmation, maximum amounts, exported recap files, keyboard navigation and print layout. Font scaling checks wait for the computed root size before measuring. For a local pass across the five configured browser profiles, set `PLAYWRIGHT_ALL_DEVICES=1` when running `npm run test:e2e`.

`public-readability.spec.ts` checks duplicate-name recovery and 320 px layouts with 200% text. The planner tests also check that changing the chip set invalidates an impossible printed schedule. The payment tests in `lib/dashboard-payments.test.ts` count actual requests from the query builder against a synthetic response. The account flow in the Realtime suite checks failed reads, retry and the signed-in dashboard at 200% text against a local Supabase stack.

Run the focused suite in a local checkout with browser-local fixtures.

```sh
PLAYWRIGHT_PORT=4311 npm run test:e2e -- tests/e2e/design-regression.spec.ts
```

For a wider review use `npm run test:ui:acceptance` and inspect screenshots at phone and desktop widths. Tab through Create errors and a crowded room, and check cash-outs and results during notifications. On a physical phone check the software keyboard, safe areas, zoom, and whether the frequent actions are reachable with either hand. [W3C Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html).
