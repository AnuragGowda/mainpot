"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import PageHeader from "@/components/PageHeader";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { getCurrentUser } from "@/lib/auth-client";
import { addFriend, getFriendshipBetween, searchUsers } from "@/lib/friends";
import { withTimeout } from "@/lib/request-timeout";
import type { Profile } from "@/lib/types";

interface Question {
  userId: string;
  /** Null when nobody has the username in the link. */
  them: Profile | null;
  /** Where the two already stand, when there is nothing to ask. */
  answered: string | null;
}

/** Where a friend's scanned or sent link lands: one question, then You. */
export default function FriendLinkPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [question, setQuestion] = useState<Question | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    setLoadFailed(false);
    const find = new URLSearchParams(window.location.search).get("find")?.toLowerCase();
    if (!find) return router.replace("/dashboard");
    try {
      const user = await withTimeout(getCurrentUser(), "Sign-in is taking too long.");
      if (!user || user.is_anonymous) {
        return router.replace(`/signin?next=${encodeURIComponent(`/friends?find=${encodeURIComponent(find)}`)}`);
      }
      const them = (await withTimeout(searchUsers(find), "Search took too long.")).find((match) => match.username?.toLowerCase() === find) ?? null;
      const between = them && them.id !== user.id ? await withTimeout(getFriendshipBetween(user.id, them.id), "Friends took too long.") : null;
      const name = them?.display_name || them?.username;
      setQuestion({
        userId: user.id,
        them,
        answered: them?.id === user.id ? "This is your own link."
          : between?.status === "accepted" ? `You and ${name} are already friends.`
          : between?.status === "pending" && between.requester_id === user.id ? `Waiting for ${name} to answer.`
          : null,
      });
    } catch {
      setLoadFailed(true);
    }
  }, [router]);

  useEffect(() => { void load(); }, [load]);

  async function add({ userId, them }: Question) {
    setAdding(true);
    try {
      const friends = await addFriend(userId, them!.id);
      toast(friends ? "Friend added" : "Friend request sent", friends ? "quiet" : "success");
      router.replace("/dashboard");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Something went wrong, try again.", "error");
      setAdding(false);
    }
  }

  const name = question?.them?.display_name || question?.them?.username;
  const nothing = question && (question.answered ?? (question.them ? null : "No player with that username."));
  const title = !question ? "\u00a0" : nothing ?? `Add ${name}?`;

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col px-5 wrap-anywhere focus:outline-none">
      <PageHeader title={title} back="/dashboard" backLabel="Back to you" />
      {loadFailed ? (
        <>
          <p role="alert" className="mt-3 text-gray-600">Could not open this link. Check your connection.</p>
          <Button className="mt-4 self-start" onClick={() => void load()}>Retry</Button>
        </>
      ) : !question ? <div className="mt-2 h-32 animate-pulse rounded-2xl bg-(--ante-soft)" /> : nothing ? (
        <Button fullWidth className="mt-4 h-[54px]!" onClick={() => router.replace("/dashboard")}>Go to You</Button>
      ) : (
        <>
          <p className="mt-1 text-gray-600">@{question.them!.username}</p>
          <Button fullWidth loading={adding} className="mt-4 h-[54px]!" onClick={() => void add(question)}>Add friend</Button>
        </>
      )}
    </main>
  );
}
