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

Use an offline restore with its existing read permissions, including the private creation-request table. The SQL exports the minimum needed account, display-name, and game fields. It reduces buy-in amounts to a positive flag. For a backup or offline restore, preserve the original export or backup capture timestamp in `observed_at` if known. The SQL otherwise uses the query start time, which can overstate freshness for a restored backup.

The JSON has `observed_at` as an offset-qualified timestamp and a `games` array. The other arrays are optional and follow the projections in [the export query](../scripts/mainpot-host-report-snapshot.sql). Omit `players` or `buy_ins` if the export lacks complete data for either table. For archived outbox or collector exports, map rows to `product_ops_events` with the original `event_name`, `idempotency_key`, `journey_id`, `actor_id`, `environment`, `occurred_at`, and `properties.storage_mode`. Pass an event-only archive as a snapshot with `games: []`. Add a separate `--history` argument for each older file from the same Mainpot instance. Use the most recent snapshot for `--current`. When different collections were made together, combine the source arrays in one snapshot. Preserve the original occurrence times and keys across copies.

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
  "quick_finish_minutes": 10
}
```

- Supply the founder account or use `founder.anchor_game_ids` or `founder.anchor_codes` for owner-verified rooms with original creator evidence. An unresolved anchor stops the report. QA exclusions can target an original creator account, a ledger game, or an opaque Product Ops journey.
- The default event environment is `production`. Set `environment` to `development` or `staging` for exports from those environments. Only Supabase-backed lifecycle events enter the report.
- To join ledger games to Product Ops, optionally pass `--salt-file` containing the corresponding existing Product Ops salt. The local report computes the same opaque journey and browser keys as the relay for known inputs. The salt stays in its input file. For a rotated salt or a reviewed preexisting linkage, use `journey_links` with entries containing `game_id` and `journey_id`. When a journey cannot be joined, the two sources remain independent.
- Name normalization handles Unicode canonical forms, full-width ASCII, case, whitespace and common apostrophe and dash variants. Weaker matches, including accents and punctuation differences, are flagged for review. Aliases only apply to one supplied account. Two accounts remain separate even when their normalized names match.

## Read the results

- **Periods.** All available history includes evidence from the current Eastern day and any undated ledger rows, which have their own coverage count. The comparison periods are the previous 30 complete New York calendar days and the 30 days preceding those. Ledger metrics are grouped by creation date. Product Ops event totals use their own occurrence dates. A game created near midnight can land in different periods across the two sources.
- **Ledger.** A game is counted once by ID across snapshots. Status comes from its latest observed row. Multiplayer requires verified positive buy-ins for at least two distinct seats belonging to that game. When the latest snapshot lacks a complete buy-in projection, the most recent available complete projection is used and marked as archive evidence. Missing buy-in coverage is counted separately. Completion requires `status = 'ended'`. A quick finish is a completed game with a database finalization timestamp no more than the configured minutes after creation. A room’s `ended_at` can record the start of settlement. Short completions are broken out by verified multiplayer, known below threshold and unavailable buy-in coverage.
- **Attribution.** An immutable creation request takes precedence. The fallback is a `game_created` audit entry joined to its originating seat in the same game. A transferred current host or arbitrary participant never supplies creator attribution. Historical seat account changes that disagree across snapshots are flagged, though a single snapshot can miss an account migration. Repeat-host totals count accounts with at least two qualifying creations within the displayed period. A successful browser match can suggest an additional repeat while remaining in ambiguous event-only coverage. Account IDs and browser keys do not measure unique people or independent acquisition.
- **Coverage.** Read ledger and telemetry totals independently. A room shown only in an archive survived in that archive's evidence. An expired room still in the current projection is marked separately. Events without matching ledgers may come from guest cleanup, export gaps, salt changes or another unavailable source. They lack verified buy-in and account attribution. Finalizations without a ledger remain telemetry signals. The report gives observed date spans and day counts for each source. A span can have gaps.
- **Trend retention.** Keep each aggregate export under its observation date in an owner-only archive for issue #28. The aggregate contains cohort counts and window coverage. The private export also contains display names and host-level dates. Compare matching metric definitions and review source coverage when comparing exports. Overlapping windows and snapshots must not be added together. Keep a private snapshot separately only when later reconciliation is needed.

Run the synthetic checks with `timeout 30 node --test scripts/mainpot-host-report.test.mjs </dev/null`.
