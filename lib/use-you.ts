"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { forgetAccount, keep, keepFor, recall } from "@/lib/account-memory";
import { linkSessionToUser } from "@/lib/accounts";
import { getAccountDeletionRequest } from "@/lib/account-data";
import type { AccountDeletionRequest } from "@/lib/account-data";
import { getCurrentUser } from "@/lib/auth-client";
import { getProfileById } from "@/lib/friends";
import { getIncomingGameInvites, type IncomingGameInviteMetadata } from "@/lib/invites";
import { withTimeout } from "@/lib/request-timeout";
import { computeUserStats, getFriendsStats, getPlayedGames } from "@/lib/stats";
import { getPastGames } from "@/lib/use-resumable-games";
import type { FriendStats, GameHistory, Profile, UserStats } from "@/lib/types";

export interface Loaded {
  user: User;
  profile: Profile | null;
  stats: UserStats | null;
  history: GameHistory[];
  friends: FriendStats[];
  invites: IncomingGameInviteMetadata[];
  deletion: AccountDeletionRequest | null;
  failed: string[];
}

/** The signed-in person's data for You and the pages under it. Signed out, goes to sign in. */
export function useYou() {
  const router = useRouter();
  const path = usePathname();
  // What was loaded last time shows at once and is refreshed in place.
  const [data, setData] = useState(() => recall<Loaded>("you"));
  useEffect(() => keep("you", data), [data]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const loadGeneration = useRef(0);

  const load = useCallback(async () => {
    const generation = ++loadGeneration.current;
    setRefreshing(true);
    setLoadError(null);
    try {
      const currentUser = await withTimeout(getCurrentUser(), "Sign-in is taking too long. Check your connection and retry.");
      if (generation !== loadGeneration.current) return;
      if (!currentUser || currentUser.is_anonymous) {
        forgetAccount();
        setData(undefined);
        router.replace(`/signin?next=${path}`);
        return;
      }
      keepFor(currentUser.id);
      const missing: string[] = [];
      await withTimeout(linkSessionToUser(currentUser.id), "Account linking is taking too long.")
        .catch(() => { missing.push("Games from this device"); });
      const sections = ["Profile", "Results", "Past games", "Friends", "Invitations", "Deletion request"];
      const results = await Promise.allSettled([
        getProfileById(currentUser.id), getPlayedGames(currentUser.id), getPastGames(currentUser.id),
        getFriendsStats(currentUser.id), getIncomingGameInvites(), getAccountDeletionRequest(),
      ].map((work, index) => withTimeout<unknown>(work, `${sections[index]} took too long.`)));
      if (generation !== loadGeneration.current) return;
      // A part that fails keeps what was shown before.
      const read = <T,>(index: number, before: T): T => {
        const result = results[index];
        if (result.status === "fulfilled") return result.value as T;
        missing.push(sections[index]);
        return before;
      };
      const played = read<Parameters<typeof computeUserStats>[0] | null>(1, null);
      const fresh = {
        profile: read<Profile | null | undefined>(0, undefined),
        history: read<GameHistory[] | undefined>(2, undefined),
        friends: read<FriendStats[] | undefined>(3, undefined),
        invites: read<IncomingGameInviteMetadata[] | undefined>(4, undefined),
        deletion: read<AccountDeletionRequest | null | undefined>(5, undefined),
      };
      setData((before) => ({
        user: currentUser,
        profile: fresh.profile === undefined ? before?.profile ?? null : fresh.profile,
        stats: played ? computeUserStats(played) : before?.stats ?? null,
        history: fresh.history ?? before?.history ?? [],
        friends: fresh.friends ?? before?.friends ?? [],
        invites: fresh.invites ?? before?.invites ?? [],
        deletion: fresh.deletion === undefined ? before?.deletion ?? null : fresh.deletion,
        failed: missing,
      }));
    } catch (error) {
      if (generation === loadGeneration.current) setLoadError(error instanceof Error ? error.message : "Could not load your page.");
    } finally {
      if (generation === loadGeneration.current) setRefreshing(false);
    }
  }, [router, path]);

  useEffect(() => {
    void load();
    return () => { loadGeneration.current += 1; };
  }, [load]);

  return { data, setData, loadError, refreshing, load };
}
