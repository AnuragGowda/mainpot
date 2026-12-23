# Private Mainpot host report

Run this on a trusted local machine with Node 22 or newer. The report reads local JSON files and writes owner-only files outside Git. It uses existing evidence from the Mainpot ledger and Product Ops. The optional SQL export reads the current schema from an offline database.

## Run

Keep snapshots, settings, and outputs in a directory you own with mode `700`. Use mode `600` for input files and a new filename for each output. The examples use `timeout` from GNU coreutils, called `gtimeout` on macOS with Homebrew.

```sh
umask 077
mkdir -p "$HOME/private-mainpot-report"

timeout 30 psql -XqAt -v ON_ERROR_STOP=1 -d mainpot_local_restore \
  -f scripts/mainpot-host-report-snapshot.sql </dev/null \
  > "$HOME/private-mainpot-report/current.json"

timeout 30 node scripts/mainpot-host-report.mjs \
  --current "$HOME/private-mainpot-report/current.json" \
  --settings "$HOME/private-mainpot-report/settings.json" \
  --private-out "$HOME/private-mainpot-report/hosts-2026-12-23.json" \
  --aggregate-out "$HOME/private-mainpot-report/trends-2026-12-23.json" </dev/null
```

Use an offline restore with its existing read permissions for creation requests, claimed account transfers, and `auth.users`. The query projects only account IDs and claim timestamps from successful transfers. It reduces buy-in amounts to a positive flag. Preserve the original export or backup capture timestamp in `observed_at` when known. The SQL uses query time by default.

The JSON has `observed_at` and a `games` array. The other arrays are optional and follow [the export query](../scripts/mainpot-host-report-snapshot.sql). Omit `players` or `buy_ins` if coverage is incomplete. For archived outbox or collector rows, preserve `event_name`, `idempotency_key`, `journey_id`, `actor_id`, `environment`, `occurred_at`, and `properties.storage_mode` in `product_ops_events`. Map PostgreSQL COPY nulls to JSON `null`. Timestamp strings such as `2026-11-20 18:00:00.000123+00` normalize to `2026-11-20T18:00:00.000123Z`. Pass event-only snapshots with `games: []`. Use `--history` once per older row snapshot from the same Mainpot instance. Combine sources observed at the same time in one snapshot. Use the most recent projection for `--current`.

## Owner settings

```json
{
  "founder": { "user_ids": ["<founder-account-id>"] },
  "qa": {
    "user_ids": ["<qa-account-id>"],
    "game_ids": ["<qa-game-id>"],
    "journey_ids": ["<qa-product-ops-journey-id>"]
  },
  "aliases": [
    {
      "user_id": "<verified-creator-account-id>",
      "names": ["<observed-variant-a>", "<observed-variant-b>"],
      "label": "<owner-preferred-display-label>"
    }
  ],
  "reviewed_account_links": [
    {
      "source_user_id": "<original-guest-account-id>",
      "target_user_id": "<reviewed-account-id>",
      "game_id": "<optional-game-id>"
    }
  ],
  "quick_finish_minutes": 10
}
```

- Supply the founder account or use `founder.anchor_game_ids` or `founder.anchor_codes` for independently verified rooms with resolved creator attribution. An unresolved anchor stops the report. QA exclusions can target a creator account, a ledger game, or an opaque Product Ops journey.
- A reviewed link maps one exact source account to an independently verified target for reporting. Omit `game_id` only if the account link holds across games. To consolidate three verified original identities, map the two secondary accounts to the chosen account. For claim-backed links, include `account_transfer_claims` rows with `source_user_id`, `claimed_by_user_id`, and `claimed_at`. The claim must be successful and dated on or after creation. Conflicting targets or a mismatch with the creation-seat account stay ambiguous unless corroborated by a reviewed link. Cleanups can remove claim records.
- The default event environment is `production`. Set `environment` to `development` or `staging` for exports from those environments. Only Supabase-backed lifecycle events enter the report.
- To join ledger games to Product Ops, optionally pass `--salt-file` containing the corresponding existing Product Ops salt. The local report computes the same opaque journey and browser keys as the relay for known inputs. The salt stays in its input file. For a rotated salt or a reviewed preexisting linkage, use `journey_links` with entries containing `game_id` and `journey_id`. When a journey cannot be joined, the two sources remain independent.
- Name normalization handles Unicode canonical forms, full-width ASCII, case, whitespace and common apostrophe and dash variants. Weaker variants are flagged for review. Aliases change display labels only. A shared display name or browser session provides no account mapping.

## Historical aggregate files

Pass an owner-only file with `--historical-aggregate` for each saved November count window. Use an inclusive Eastern start date and an exclusive end date.

```json
{
  "fromET": "2026-11-01",
  "untilETExclusive": "2026-12-01",
  "counts": { "productOpsCreations": 2, "outsideOwnerCompletedMultiplayerCreations": 1 }
}
```

Supported count keys are `ledgerCreations`, `verifiedMultiplayer`, `completedCreations`, `finishedInPeriod`, `outsideOwnerLedgerCreations`, `outsideOwnerVerifiedMultiplayer`, `outsideOwnerCompletedCreations`, `outsideOwnerCompletedMultiplayerCreations`, `outsideOwnerFinishedInPeriod`, `productOpsCreations`, and `productOpsFinalizations`. Omit unavailable counters. The report retains these as historical observations and shows which row evidence dates overlap them. The historical counts never enter row totals, deduplication, or host attribution. Historical definitions and source coverage may differ from the current report.

## Read the results

- **Periods.** All available history includes evidence from the current Eastern day and undated ledger rows. The comparison periods are the two previous sets of 30 complete New York calendar days. Product Ops uses event occurrence dates. A game created near midnight can land in different periods across sources.
- **Ledger.** A game is counted once by ID across snapshots. Multiplayer requires verified positive buy-ins for two distinct seats in that game. If the latest projection lacks complete buy-in tables, the report uses the latest available complete projection and flags archive coverage. `completedCreations` counts games created in the window whose latest status is ended. `finishedInPeriod` counts ended games with a database finalization timestamp in the window regardless of creation date. A room’s `ended_at` can record the start of settlement. Quick finishes require a known creation and finalization time within the configured interval.
- **Attribution.** The original requester remains the creator record. The fallback is the `game_created` event’s originating seat. If the two accounts disagree, a reviewed link or qualifying claim must reconcile the discrepancy before a game counts outside the owner account. The current host’s identity is insufficient. The report retains original display names and counts original creator and browser identifiers separately from reconciled accounts. Raw guest counts require explicit evidence of anonymous status.
- **Repeat nights.** A night is the game’s local New York calendar date. A host with two games on one date has multiple games and one hosting night. Cohort night counts also deduplicate by date across hosts. Repeat counts require two distinct dates, including the verified multiplayer repeat count. A compatible telemetry browser can suggest another night. Those event-only candidates remain ambiguous for account attribution.
- **Coverage.** Read ledger and telemetry totals independently. A room shown only in an archive survived in that archive's evidence. An expired room still in the current projection is marked separately. Events without matching ledgers may come from guest cleanup, export gaps, salt changes or another unavailable source. They lack verified buy-in and account attribution. Finalizations without a ledger remain telemetry signals. The report gives observed date spans and day counts for each source. A span can have gaps.
- **Trend retention.** Keep each aggregate export under its observation date in an owner-only archive for issue #28. The aggregate contains cohort counts and window coverage. The private export also contains display names and host-level dates. Compare matching metric definitions and review source coverage when comparing exports. Overlapping windows and snapshots must not be added together. Keep a private snapshot separately only when later reconciliation is needed.

Run the synthetic checks with `timeout 30 node --test scripts/mainpot-host-report.test.mjs </dev/null`.
