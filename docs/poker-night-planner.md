# Poker night planner

The public `/poker-night-planner` route starts with an eight-player $40 cash example. Switch to Tournament for a separate starting-stack draft in chip points. The stack and schedule editors run in the browser. Cash values use US cents and tournament values use whole points. Drafts live on the page until it reloads.

- **Chip distribution.** Each player gets the same count of each denomination. The planner looks for an exact target within the available inventory, favors up to eight of each of the two smallest usable denominations for change, then prefers fewer chips. Remaining chips stay with the host. The calculator accepts 2–30 players, up to eight denominations, and up to 10,000 chips per denomination.
- The big blind is twice the small blind. Each new small blind rounds the target increase to the nearest chip increment and advances at least one increment. Breaks count toward scheduled time and only occur between levels. The schedule assumes no antes and can end before or after the game does.
- In Tournament mode the planner checks whether the whole chip set can cover both blinds at once, including reserve chips available for change. Players can exchange chips, and chips can be reused between hands. The check cannot predict each player’s stack later in the tournament. It stops at the first impossible level. If an unusual inventory exceeds the search budget, it marks that level unverified. In either case, change the chip set or schedule before printing. The independent schedule in cash mode does not use the cash inventory.
- **Print.** The host sheet uses the selected format and current stack values. The tournament sheet includes the edited blind schedule. Mainpot’s cash-game room and settlement calculator are available from the host guide.

## Local checks

Run `npm run lint`, `npm test`, and `npm run build`. Start the built app on `127.0.0.1:4322` with `npm run start -- --hostname 127.0.0.1 --port 4322`. Run `npm exec -- playwright test --config tests/e2e/poker-night-planner.config.ts` for the planner’s isolated headless checks. Set `PLANNER_EVIDENCE_DIR` to an absolute directory to save the 320, 390, and 1440 px captures and both example PDFs.

Use a local server without account or production credentials. The planner suite blocks service workers and allows only loopback GETs. Footer and sitemap discovery are integrated separately.
