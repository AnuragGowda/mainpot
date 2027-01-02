# Mainpot for iPhone: plan

## First slice (this folder)

One phone, no account, no network: the web app's local mode, rebuilt in SwiftUI with a Live Activity. iOS 26 and later (current iOS is 27), no third-party packages. `project.yml` is the Xcode project (XcodeGen).

| Folder | Holds |
| --- | --- |
| `Kit` | Ledger, saving, settlement, money and names. Plain Swift, tested on Linux and in CI |
| `App` | Screens |
| `Widgets` | The Live Activity |
| `Shared` | Colours, type, Ace and what the app tells the widget |

## Talking to the backend (later)

The web app has no API of its own for games: the browser calls Supabase directly, and row-level security decides. A native client does the same with the public URL and anon key. `proxy.ts` only refreshes cookies, so nothing there matters to an app. supabase-swift pays for itself here (sessions in the Keychain, token refresh, Realtime).

**Guests** are Supabase anonymous users, so guest and signed-in calls are the same calls under a different user id.

| Need | Exists already |
| --- | --- |
| Create, find, join | `create_game_idempotent`, `get_game_by_code`, `join_game_guarded` |
| Read a room | `select` on `games`, `players`, `buy_ins`, `cash_outs`, `early_cash_outs`, `game_events`, `settlement_payments` |
| Seats and buy-ins | `add_host_player`, `create_buy_in_idempotent`, `apply_host_buy_in_action`, `correct_buy_in_as_host`, `withdraw_buy_in_request`, `remove_player_guarded`, `leave_game_guarded`, `restore_player_to_table`, `claim_host_managed_seat` |
| Count and finish | `start_settlement_guarded`, `save_cash_out`, `save_discrepancy_allocation_guarded`, `resume_game_guarded`, `reopen_count_guarded`, `finalize_settlement_guarded`, `set_settlement_payment_status_guarded` |
| Early cash-out, host | `request_early_cash_out`, `approve_reviewed_early_cash_out`, `cancel_early_cash_out`, `undo_early_cash_out`, `transfer_game_host` |
| Accounts, friends, stats | `get_my_profile`, `search_profiles`, `respond_to_friend_request`, `send_game_invite`, `respond_to_game_invite`, `get_friend_results`, `get_my_money_in`, `game_participants` |

**Only in TypeScript, so written twice:** who pays who (fewest payments or through one player), splitting a count difference, funding adjustments and early cash-out carry-over, the game log's sentences, the 48-hour close, and validation of names and amounts. The database checks a saved split and a locked plan, but never computes the payments.

This slice has Swift copies of the parts it shows. `Kit/Tests` repeats the cases of `lib/*.test.ts`; change a rule in both places. Funding and early cash-out are not copied yet.

## What comes next, in order

1. **Live games.** supabase-swift, anonymous sign-in, the RPCs above with the same operation keys, polling as the truth and Realtime to speed it up. A Swift `Ledger` call becomes an RPC; the screens read the same `Game`. Join by code, and universal links for invites (needs an `apple-app-site-association` file on mainpot.app).
2. **Sign-in.** Apple requires Sign in with Apple beside Google, so Supabase needs that provider and an Apple Developer account. Guest games move over with `issue_anonymous_account_transfer` and `claim_anonymous_account_transfer`.
3. **Friends and stats** from the same tables and functions; `lib/stats.ts` is a third thing to copy, or better moved into a database function first.
4. **Push.** APNs, not web push: a token column, a sender beside `lib/push-server.ts`, and push updates for the Live Activity so it stays right while the app is closed.

## Stays on the web

Joining from a link without installing anything (most players), the home page and example night, legal and account deletion pages, product ops, and the large-screen table view. The app should hand out `mainpot.app` links, not require itself.
