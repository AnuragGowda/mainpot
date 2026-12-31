# Mainpot UI

Mainpot should feel like a plain, quick table ledger. Lead with the task for the current phase. Keep money and status easy to scan with tabular amounts and explicit words. Do not add sections, helper text, badges or icons a screen can do without.

## Look

- White surfaces and near-black text. Plum `#5a2a6b` for the main button and `#f6f3f7` for soft secondary fills. Red for missing money, errors, and the actions that remove someone or leave (Leave, No, Remove). Close and Cancel stay grey.
- Corners are about 10px. No pill buttons and no profile circles in the room.
- Gabarito for everything; Caprasimo only in the logo. Each is one token in `app/layout.tsx` (`--face-body`, `--face-logo`).
- One `components/Logo`: lowercase "mainpot" with a spade dotting the i and a two-tone plum chip for the o. The chip rolls in and the spade drops only on the homepage, never with reduced motion. App icons and share images are the chip with a spade on a plum tile.
- `components/Ace` is the card character. It takes a pose, so the drawing can be replaced in one place. He is always the plain card, with no arms; places differ only by how he is turned, where he peeks from, and his face. He appears on the homepage and in its table example, behind the bottom edge of Host a game on the signed-in home (cut above the legs), the wait for the host, the wait before payments, the end screen, and in one place per screen through `components/AcePeek`: peeking up from the line beside the host's invite prompt, over the count's bottom bar (worried while the count is off) and under the sign-in heading, sideways from the screen's edge on the payments (phones only), and upside down on the not-found, offline and error pages. Where he stands (the end screen and both waits) his feet are on a line. He is never over text, fields or buttons, hides while someone types and on screens shorter than 600 px, except on the signed-in home.
- While nothing else moves him he bounces from the feet (settle, spring up, land, rest): lower and slower when lost or worried, livelier when won or glad. It is one CSS animation on `data-idle`, paused off screen and absent with reduced motion. A peek window cuts him on one side only and keeps room for the bounce on the others.
- The homepage arrives in order (headline, line, buttons, chip band) and has settled by 1.4 s; the buttons work from the first moment. Ace comes last: he pops up behind the band (walks in on a computer), looks at the headline and blinks twice. With reduced motion everything shows at once.
- Share results sends the text and, where the phone takes files, a picture of the night drawn on the device (`lib/share-picture.ts`). It is drawn before the tap, and names in it are not sent to the server.
- Text actions such as Cancel, Close and Sign in end on the column's right edge (a negative margin the size of their padding), and an amount beside its label shares its baseline..

## Screens

- **Home, first visit:** plum top with the headline "Enjoy poker night. We'll keep track.", one line, Host a game and Join a game over the chip-edge band. Then the Without / With Mainpot table animation and three short facts on white. The table sits in one bordered card with its tabs, Pause and caption; on a computer the facts share its edges. The footer lines up with the edges of the page above it, with the © at the right end.
- **Home, returning:** games still open first, each with the payments left and Open; from three the box scrolls. Then Host a game, a panel taking the room that is left (Ace behind its bottom edge), and a small Join with a code (six boxes over one input; the sixth character opens the game). Host is plum, or gray while a game is open, so Open is the one plum action. Past games are on You. It never says what you owe from an old game.
- **Open or closed:** a game is open until every payment is marked or until 48 hours after the chip count was locked. `lib/game-open.ts` works this out from existing data. A closed game shows no payments; it opens on its result.
- **Game room:** the log line and See log sit above one row per player, with the total and a one-tap rebuy. A name opens the player's sheet (Cash out, Add a different amount, Make host, Remove from game); swiping left is a shortcut to Cash out. Requests stack above End game. Players have one Rebuy button and Leave. The header and bottom bar stay put and only the list scrolls. Wide screens show the log in a second column.
- **Chip count:** one amount per player and a line naming what is left; tapping it goes there. A difference shows one card: too much by whole buy-ins asks about a forgotten rebuy, missing by whole buy-ins points to the log, and any difference can be split, showing each share before confirming. Keep playing goes back. The app never changes a typed count.
- **Who pays who:** the host's check before the counts are locked: one row per payment, one line for a split difference or an early exit, Pay each other or All through the host, Other ways, Looks right and Fix a count.
- **Payments:** what you owe or are getting, a tick list of your own payments and one button for the next one. Swiping right marks it too. Every mark offers Undo for 6 seconds and can be unticked later. See all lists every payment; the host's Edit ticks anyone's.
- **Home and You:** "/" is the landing page, or, for a signed-in person, their home, decided by the server. The You page is one card (tap for stats), the finished games, which scroll on their own when there is room, and friends, whose leaderboard is one row leading to Stats; account actions are in Settings. Stats has the draggable total, the figures and the leaderboard, and a friend's page shows only what a friend may see. You, Stats, a friend's page and Settings each fit one phone screen from 390×664, long lists scrolling in their own box; large text or a short window scrolls the page. A closed game opens on its result.
- **End screen:** once your own payments are marked: up, down or even, the score card, everyone's results, then the payments line. Guests can save their stats; anyone can play again.
- **Sign in:** Continue with Google, or an email code. Signing in is only for keeping past games.

## Shared components and spacing

- The same tokens carry from the homepage through setup and the account and room screens. Use `BrandHomeLink` for the wordmark and `SiteNav` for full navigation. The room has no site navigation, to leave space for play and settlement.
- Use the headline font for headings and table names. Handle player names, amounts, status, inputs and dense controls in the body font.
- Use `components/ui/Button`, `Input`, `Select`, `Card`, `Badge` and `Avatar` as the defaults, and `components/ui/Sheet` for bottom sheets. Prefer their existing variants before adding utility overrides. Keep decorative landing art in its own component styles.
- Use the global surface and ink tokens for foundations and the shared field border and hint tokens for form controls. Preserve the keyboard focus ring when composing a custom control. Use at least 4.5:1 contrast for normal text and 3:1 for boundaries and indicators needed to identify controls. [W3C Text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), [W3C Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html).
- Use the 4 px spacing scale. Start with 8 px inside control groups, 12 px between tightly related form items, 16 px inside phone cards, and 24–32 px to separate major sections. Use `app-touch-row` for custom phone disclosures and choice labels and keep frequent touch targets at least 44 CSS px tall. This is a product target based on the 44-point iOS default. Apply the WCAG minimum and spacing exceptions when evaluating other controls. [Apple Accessibility HIG](https://developer.apple.com/design/human-interface-guidelines/accessibility), [W3C Target Size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html).
- Associate hints and errors with their fields through shared `Input` props. Keep correction beside the field and leave the next action in reach. Explain payment responsibility before asking for confirmation.
- A new fixed or sticky bar that covers page content should declare `data-focus-obstacle="top"` or `data-focus-obstacle="bottom"`. Keep safe-area insets and enough end padding for the final control to scroll clear. `ViewportFocus` uses the bar’s rendered bounds when keyboard or validation focus moves. Surface one transient notice at the top edge; the room's Undo sits above its bottom controls. Announce routine updates without a floating notice. [W3C Focus Not Obscured](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html), [W3C Status Messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html).
- The table animation on the homepage can be paused and switched by keyboard, is described for screen readers, stops while off screen and shows its final state with reduced motion. [W3C Pause, Stop, Hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html).

- The score saves on the tap that chooses it. One optional question follows ("What was hard?" for 1 to 3, "Anything you'd change?" for 4 and 5) with Skip and Send. A failed save says so and leaves the scores available. A 5 may be followed by the support link, which is hidden inside the Android app.

## Decisions at the table

- Give a returning host a direct way back to the unfinished game. New game asks for a name, a buy-in and your name; everyone else joins with a code, and Play again carries over the name and buy-in only.
- Use the same host, opening amount and two join choices for room codes and direct invitations. Show the full name when a guest needs to verify a host or a host needs to approve a player.
- While entries need review, keep the request cards in front of the host. A request to cash out early stays editable until the host confirms the payer, recipient and amount together.
- Show proposed transfers before locking. Keep corrections reachable and explain any mismatch next to the payment hold.
- At 320 CSS px and with larger type, let rows wrap before reducing icon sizes or cutting off digits.
- In Past games, keep the game name and net result together.

## How to review a change

Keep the landing page focused on starting or joining a game. The source code link lives at the bottom of the Terms page.

Start with a normal four-player game, then repeat the same task with long names, missing or duplicate values, large amounts and enlarged text. Inspect the rendered text and controls, including anything inside a clipped container. A page can be the correct width while a number or a link is invisible.

At 200% text, check 320, 768 and 844 px widths. Let the space available to each component determine when columns stack. Verify that longer names wrap at spaces and hyphens where possible. Check that opening Edit on the You page focuses the display name and closing it returns focus to the button that opened it.

Impeccable helps review hierarchy, contrast, spacing and interaction states. Break UI helps choose difficult inputs for those checks. The skills guide review when invoked. Encode repeatable failures in tests so other contributors get the same protection without installing either skill.

## What CI checks

The browser job runs the specs listed in `playwright.config.ts` against browser-local fixtures.

- `design-regression.spec.ts`: entry field contrast, target size and placement, unobscured focus, and keyboard traversal of a crowded room and its cash-outs.
- `public-readability.spec.ts`: public pages at 320px and 200% text, the table animation's controls and reduced motion, and the returning home.
- `night-end.spec.ts`: marking and undoing payments, both endings, the score question, the 48-hour close, splitting a difference, a forgotten rebuy and scrolling with 14 players.
- `room.spec.ts` and `settlement-review.spec.ts`: room actions, the review before locking, adjustments and early payments.

Palette, hierarchy, spacing at other widths and native-device behaviour still need review. Accounts and Realtime need a local Supabase stack.

```sh
PLAYWRIGHT_PORT=4311 npm run test:e2e -- tests/e2e/design-regression.spec.ts
```

Set `PLAYWRIGHT_ALL_DEVICES=1` for all five browser profiles. For a wider review use `npm run test:ui:acceptance` and inspect screenshots at phone and desktop widths. On a physical phone check the software keyboard, safe areas, zoom, and whether the frequent actions are reachable with either hand. [W3C Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html).
