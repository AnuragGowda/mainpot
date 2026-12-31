import { getBrowserSupabase } from "./supabase-browser";
import { withTimeout } from "./request-timeout";

export interface AccountDeletionRequest {
  status: "pending" | "processing" | "completed" | "cancelled";
  requested_at: string;
}

export async function exportMyAccountData(): Promise<unknown> {
  const supabase = getBrowserSupabase();
  if (!supabase) throw new Error("Sign in to export your data.");
  const { data, error } = await supabase.rpc("export_my_mainpot_data");
  if (error) throw new Error(`Couldn't prepare export: ${error.message}`);
  return data;
}

export async function cancelAccountDeletion(): Promise<void> {
  const supabase = getBrowserSupabase();
  if (!supabase) throw new Error("Sign in to cancel account deletion.");
  const { error } = await withTimeout(supabase.rpc("cancel_account_deletion"), "Cancelling the request timed out. Refresh its status before retrying.");
  if (error) throw new Error(`Couldn't cancel deletion: ${error.message}`);
}

export async function requestAccountDeletion(): Promise<void> {
  const supabase = getBrowserSupabase();
  if (!supabase) throw new Error("Sign in to request account deletion.");
  const { error } = await withTimeout(supabase.rpc("request_account_deletion"), "Requesting deletion timed out. Refresh its status before retrying.");
  if (error) throw new Error(`Couldn't request deletion: ${error.message}`);
}

export async function getAccountDeletionRequest(): Promise<AccountDeletionRequest | null> {
  const supabase = getBrowserSupabase();
  if (!supabase) throw new Error("Sign in to view your deletion request.");
  const { data, error } = await withTimeout(supabase
    .from("account_deletion_requests")
    .select("status, requested_at")
    .maybeSingle(), "Loading deletion status timed out. Try again.");
  if (error) throw new Error(`Couldn't load deletion request: ${error.message}`);
  return data as AccountDeletionRequest | null;
}
