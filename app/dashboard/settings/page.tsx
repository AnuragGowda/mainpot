"use client";

import Link from "next/link";
import { useState } from "react";
import type { FormEvent } from "react";
import AccountScreen from "@/components/AccountScreen";
import SupportLink from "@/components/SupportLink";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Sheet from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { cancelAccountDeletion, exportMyAccountData, getAccountDeletionRequest, requestAccountDeletion } from "@/lib/account-data";
import type { AccountDeletionRequest } from "@/lib/account-data";
import { signOutUser } from "@/lib/auth-client";
import { isUsernameTaken, updateProfile } from "@/lib/friends";
import {
  PLAYER_NAME_MAX_LENGTH,
  USERNAME_MAX_LENGTH,
  validateDisplayName,
  validateUsername,
} from "@/lib/name-validation";
import { SUPPORT_EMAIL, SUPPORT_URL } from "@/lib/product";
import type { Profile } from "@/lib/types";
import { useYou } from "@/lib/use-you";

const row = "flex min-h-12 w-full items-center justify-between gap-3 border-t border-(--ante-border) py-2 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--ante-accent)";

function ProfileForm({ userId, profile, onSaved }: {
  userId: string;
  profile: Profile | null;
  onSaved: (profile: Profile | null) => void;
}) {
  // Only what was typed is held, so a refreshed profile shows through.
  const [edits, setEdits] = useState<{ display_name?: string; username?: string }>({});
  const saved = { display_name: profile?.display_name ?? "", username: profile?.username ?? "" };
  const form = { ...saved, ...edits };
  const changed = form.display_name !== saved.display_name || form.username !== saved.username;
  const [errors, setErrors] = useState<{ displayName?: string; username?: string; save?: string }>({});
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    const username = form.username.trim().replace(/^@/, "").toLowerCase();
    const fail = (next: typeof errors, field: string) => {
      setErrors(next);
      document.getElementById(field)?.focus();
    };
    const displayName = validateDisplayName(form.display_name);
    if (displayName) return fail({ displayName }, "profile-display-name");
    const usernameError = validateUsername(username);
    if (usernameError) return fail({ username: usernameError }, "profile-username");
    setErrors({});
    setSaving(true);
    try {
      if (username && (await isUsernameTaken(username, userId))) return fail({ username: "That username is already taken." }, "profile-username");
      onSaved(await updateProfile(userId, {
        display_name: form.display_name.trim(),
        username: username || null,
      }));
      setEdits({});
    } catch (error) {
      setErrors({ save: error instanceof Error ? error.message : "Could not save your profile." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} noValidate className="mt-3 space-y-4">
      <Input id="profile-display-name" label="Name" hint="What people see at the table." autoComplete="name" value={form.display_name} error={errors.displayName} maxLength={PLAYER_NAME_MAX_LENGTH} onChange={(event) => setEdits({ ...edits, display_name: event.target.value })} />
      <Input id="profile-username" label="Username" prefix="@" value={form.username} error={errors.username} hint="Friends use this to add you." maxLength={USERNAME_MAX_LENGTH} autoCapitalize="none" spellCheck={false} onChange={(event) => setEdits({ ...edits, username: event.target.value.replace(/^@/, "") })} />
      {errors.save ? <p role="alert" className="text-sm text-red-700">{errors.save}</p> : null}
      <Button type="submit" variant={changed ? "primary" : "secondary"} fullWidth loading={saving} className="mt-1! h-auto! min-h-[54px] py-2">Save</Button>
    </form>
  );
}

function ExportSheet({ onClose }: { onClose: () => void }) {
  const { toast } = useToast();
  const [exporting, setExporting] = useState(false);

  async function download() {
    setExporting(true);
    try {
      const data = await exportMyAccountData();
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `mainpot-data-export-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      onClose();
      toast("Your data export is downloading.", "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Couldn't export your data.", "error");
    } finally {
      setExporting(false);
    }
  }

  return (
    <Sheet title="Export my data" busy={exporting} onClose={onClose}>
      <p className="mt-3 text-gray-600">A file with your profile, hosted games, results, friends, invitations and feedback.</p>
      <p className="mt-3 text-gray-600">Buy-in, cash-out and payment records are not in it. It holds personal details, so keep it private.</p>
      <Button fullWidth loading={exporting} onClick={() => void download()} className="mt-5 h-auto! min-h-[54px] py-2">Download</Button>
    </Sheet>
  );
}

function DeleteSheet({ request, unknown, onChange, onClose }: {
  request: AccountDeletionRequest | null;
  unknown: boolean;
  onChange: (request: AccountDeletionRequest | null) => void;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const open = request?.status === "pending" || request?.status === "processing";

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true);
    try {
      await action();
      onChange(await getAccountDeletionRequest());
    } catch (error) {
      toast(error instanceof Error ? error.message : failure, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="Delete account" busy={busy} onClose={onClose}>
      {unknown ? <p className="mt-3 text-gray-600">Your deletion request could not load. Close this and retry.</p> : (
        <>
          <p className="mt-3 text-gray-600">A person deletes your account within 30 days and emails you. Until then you can cancel here.</p>
          {request ? (
            <p role="status" className="mt-3">
              Your deletion request is <strong>{request.status}</strong>, made on {new Date(request.requested_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}.
            </p>
          ) : null}
          {request?.status === "pending" ? (
            <Button variant="secondary" fullWidth loading={busy} className="mt-5 h-auto! min-h-[54px] py-2"
              onClick={() => void run(cancelAccountDeletion, "Could not cancel deletion.")}>Cancel deletion request</Button>
          ) : null}
          {!open && request?.status !== "completed" ? (
            <Button variant="danger" fullWidth loading={busy} className="mt-5 h-auto! min-h-[54px] py-2"
              onClick={() => void run(requestAccountDeletion, "Couldn't request deletion.")}>Request deletion</Button>
          ) : null}
        </>
      )}
      <p className="mt-3 text-sm text-gray-600">Questions: <a className="underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
    </Sheet>
  );
}

/** Your name and username, then what concerns the account itself. */
export default function SettingsPage() {
  const { toast } = useToast();
  const { data, setData, loadError, load } = useYou();
  const [sheet, setSheet] = useState<"export" | "delete" | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    try {
      await signOutUser();
      // Replace the document so this page's pending auth check cannot redirect elsewhere.
      window.location.replace("/");
    } catch {
      toast("Could not sign out. Check your connection and try again.", "error");
      setSigningOut(false);
    }
  }

  return (
    <AccountScreen title="Settings" back="/dashboard" backLabel="Back to you" loadError={loadError} onRetry={() => void load()}>
      {data ? (
        <>
          {data.failed.includes("Profile") && !data.profile ? (
            <>
              <p role="alert" className="mt-3 text-gray-600">Your profile could not load.</p>
              <Button variant="secondary" className="mt-3 self-start" onClick={() => void load()}>Retry</Button>
            </>
          ) : (
            <ProfileForm userId={data.user.id} profile={data.profile}
              onSaved={(next) => { setData((before) => before && { ...before, profile: next }); toast("Profile saved", "success"); }} />
          )}

          <ul aria-label="Account" className="mt-6 grid grid-cols-2 gap-x-4 text-gray-600">
            {/* Phones have no footer on the signed-in home, so its links are here. The app stores also require the privacy one. */}
            <li><Link href="/feedback" className={row}>Feedback</Link></li>
            {SUPPORT_URL ? <li><SupportLink href={SUPPORT_URL} className={row}>Support Mainpot</SupportLink></li> : null}
            <li><Link href="/privacy" className={row}>Privacy</Link></li>
            <li><Link href="/terms" className={row}>Terms</Link></li>
            <li><button type="button" className={row} onClick={() => setSheet("export")}>Export my data</button></li>
            <li><button type="button" className={row} onClick={() => setSheet("delete")}>Delete account</button></li>
            <li><button type="button" className={row} disabled={signingOut} onClick={() => void signOut()}>{signingOut ? "Signing out…" : "Sign out"}</button></li>
          </ul>

          {sheet === "export" ? <ExportSheet onClose={() => setSheet(null)} /> : null}
          {sheet === "delete" ? <DeleteSheet request={data.deletion} unknown={data.failed.includes("Deletion request")} onChange={(next) => setData((before) => before && { ...before, deletion: next })} onClose={() => setSheet(null)} /> : null}
        </>
      ) : null}
    </AccountScreen>
  );
}
