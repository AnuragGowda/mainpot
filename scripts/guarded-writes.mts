/** The ledger and game rows have no direct writes, so scripts move a table through these. */
import type { SupabaseClient } from "@supabase/supabase-js";

// The functions return nothing, so a success reads like a one-row write.
async function write(client: SupabaseClient, gameId: string, name: string, args: Record<string, unknown>) {
  const { error } = await client.rpc(name, { input_game_id: gameId, ...args });
  return { data: error ? null : [{ id: gameId }], error };
}

export const startSettlement = (client: SupabaseClient, gameId: string) =>
  write(client, gameId, "start_settlement_guarded", {});

export const lockSettlement = (client: SupabaseClient, gameId: string, mode = "min", bankPlayerId: string | null = null) =>
  write(client, gameId, "finalize_settlement_guarded", { input_mode: mode, input_bank_player_id: bankPlayerId });

export const saveAllocation = (client: SupabaseClient, gameId: string, allocation: unknown) =>
  write(client, gameId, "save_discrepancy_allocation_guarded", { input_allocation: allocation });
