import { readable } from "@/lib/readable-error";
import { getBrowserSupabase } from "./supabase-browser";
import { getCurrentUser, getCurrentUserId } from "./auth-client";
import type { Friendship, Profile } from "./types";

interface FriendshipWithProfile extends Friendship {
  profiles: Profile;
}

interface FriendshipWithOtherProfiles extends Friendship {
  requester_profile: Profile;
  addressee_profile: Profile;
}

/** A friendship and the other person in it. */
export type FriendItem = { friendship: Friendship; profile: Profile };

export const nameOf = (profile: Profile) => profile.display_name || profile.username || "Player";

const publicProfileSelection =
  "id, username, display_name, avatar_url, bio, plan, created_at, updated_at";

function toPublicProfile(row: Omit<Profile, "venmo_handle" | "zelle_handle" | "supporter_until">): Profile {
  return {
    ...row,
    venmo_handle: null,
    zelle_handle: null,
    supporter_until: null,
  };
}

function toFriendship(row: Friendship): Friendship {
  return {
    id: row.id,
    requester_id: row.requester_id,
    addressee_id: row.addressee_id,
    status: row.status,
    created_at: row.created_at,
    responded_at: row.responded_at,
  };
}

/**
 * Searches accounts by username OR display name (case-insensitive substring).
 * Returns up to 10 matches, an exact username first, with names only: a
 * stranger's picture and bio are private. Returns [] when Supabase is unconfigured.
 */
export async function searchUsers(query: string): Promise<Profile[]> {
  const supabase = getBrowserSupabase();
  if (!supabase) {
    return [];
  }
  const trimmed = query.trim();
  if (!trimmed) {
    return [];
  }
  const { data, error } = await supabase.rpc("search_profiles", { input_query: trimmed });
  if (error) {
    throw readable(error, "Failed to search users");
  }
  return ((data ?? []) as Array<Pick<Profile, "id" | "username" | "display_name">>).map((row) =>
    toPublicProfile({ ...row, avatar_url: null, bio: null, plan: "free", created_at: "", updated_at: "" }));
}

/**
 * Sends a friend request from the current user to `addresseeId`.
 * A duplicate (unique requester_id, addressee_id conflict) is treated as a
 * success/no-op. No-op when Supabase is unconfigured or signed out.
 */
export async function sendFriendRequest(addresseeId: string): Promise<void> {
  const supabase = getBrowserSupabase();
  if (!supabase) {
    return;
  }
  const requesterId = await getCurrentUserId();
  if (!requesterId) {
    return;
  }
  const { error } = await supabase.from("friendships").insert({
    requester_id: requesterId,
    addressee_id: addresseeId,
    status: "pending",
  });
  // code 23505 = unique_violation on (requester_id, addressee_id).
  if (error && error.code !== "23505") {
    throw readable(error, "Failed to send friend request");
  }
}

/** Every row between two people, whoever asked. */
const between = (userA: string, userB: string) =>
  `and(requester_id.eq.${userA},addressee_id.eq.${userB}),and(requester_id.eq.${userB},addressee_id.eq.${userA})`;

/** A No stays as a row, which would swallow the next request. */
async function removeDeclined(userA: string, userB: string): Promise<void> {
  const supabase = getBrowserSupabase();
  if (!supabase) return;
  const { error } = await supabase.from("friendships").delete().eq("status", "declined").or(between(userA, userB));
  if (error) throw readable(error, "Couldn't ask again");
}

/** Asks them, or says yes when they have already asked. True when the two are now friends. */
export async function addFriend(userId: string, otherId: string): Promise<boolean> {
  let existing = await getFriendshipBetween(userId, otherId);
  if (existing?.status === "declined") {
    await removeDeclined(userId, otherId);
    existing = await getFriendshipBetween(userId, otherId);
    // A delete the database refuses reports no error.
    if (existing?.status === "declined") throw new Error("Couldn't ask again. Try later.");
  }
  if (existing?.status === "accepted") return true;
  if (existing?.status !== "pending") await sendFriendRequest(otherId);
  else if (existing.addressee_id === userId) {
    await acceptFriendRequest(existing.id);
    return true;
  }
  return false;
}

/** Accepts a pending friend request. No-op when Supabase is unconfigured. */
export async function acceptFriendRequest(friendshipId: string): Promise<void> {
  const supabase = getBrowserSupabase();
  if (!supabase) {
    return;
  }
  const { error } = await supabase
    .rpc("respond_to_friend_request", {
      input_friendship_id: friendshipId,
      input_status: "accepted",
    });
  if (error) {
    throw readable(error, "Failed to accept friend request");
  }
}

/** Declines a pending friend request. No-op when Supabase is unconfigured. */
export async function declineFriendRequest(friendshipId: string): Promise<void> {
  const supabase = getBrowserSupabase();
  if (!supabase) {
    return;
  }
  const { error } = await supabase
    .rpc("respond_to_friend_request", {
      input_friendship_id: friendshipId,
      input_status: "declined",
    });
  if (error) {
    throw readable(error, "Failed to decline friend request");
  }
}

/** Deletes the user's own outgoing (pending) friend request. */
export async function cancelFriendRequest(friendshipId: string): Promise<void> {
  const supabase = getBrowserSupabase();
  if (!supabase) {
    return;
  }
  const { error } = await supabase
    .from("friendships")
    .delete()
    .eq("id", friendshipId);
  if (error) {
    throw readable(error, "Failed to cancel friend request");
  }
}

/** Removes an accepted friendship. No-op when Supabase is unconfigured. */
export async function removeFriend(friendshipId: string): Promise<void> {
  const supabase = getBrowserSupabase();
  if (!supabase) {
    return;
  }
  const { error } = await supabase
    .from("friendships")
    .delete()
    .eq("id", friendshipId);
  if (error) {
    throw readable(error, "Failed to remove friend");
  }
}

/**
 * Returns pending friendships addressed to `userId`, joined with the
 * requester's profile. Returns [] when Supabase is unconfigured.
 */
export async function getIncomingRequests(
  userId: string
): Promise<Array<{ friendship: Friendship; profile: Profile }>> {
  const supabase = getBrowserSupabase();
  if (!supabase) {
    return [];
  }
  const { data, error } = await supabase
    .from("friendships")
    .select(`*, profiles!friendships_requester_id_fkey(${publicProfileSelection})`)
    .eq("addressee_id", userId)
    .eq("status", "pending");
  if (error) {
    throw readable(error, "Failed to load incoming requests");
  }
  return ((data ?? []) as FriendshipWithProfile[]).map((row) => ({
    friendship: toFriendship(row),
    profile: toPublicProfile(row.profiles),
  }));
}

/**
 * Returns the current user's pending outgoing requests, joined with the
 * addressee's profile. Returns [] when Supabase is unconfigured.
 */
export async function getOutgoingRequests(
  userId: string
): Promise<Array<{ friendship: Friendship; profile: Profile }>> {
  const supabase = getBrowserSupabase();
  if (!supabase) {
    return [];
  }
  const { data, error } = await supabase
    .from("friendships")
    .select(`*, profiles!friendships_addressee_id_fkey(${publicProfileSelection})`)
    .eq("requester_id", userId)
    .eq("status", "pending");
  if (error) {
    throw readable(error, "Failed to load outgoing requests");
  }
  return ((data ?? []) as FriendshipWithProfile[]).map((row) => ({
    friendship: toFriendship(row),
    profile: toPublicProfile(row.profiles),
  }));
}

/**
 * Returns the user's accepted friendships, joined with the OTHER party's
 * profile. Returns [] when Supabase is unconfigured.
 */
export async function getFriends(
  userId: string
): Promise<Array<{ profile: Profile; friendship: Friendship }>> {
  const supabase = getBrowserSupabase();
  if (!supabase) {
    return [];
  }
  const { data, error } = await supabase
    .from("friendships")
    .select(
      `*, requester_profile:profiles!friendships_requester_id_fkey(${publicProfileSelection}), addressee_profile:profiles!friendships_addressee_id_fkey(${publicProfileSelection})`
    )
    .eq("status", "accepted")
    .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`);
  if (error) {
    throw readable(error, "Failed to load friends");
  }
  return ((data ?? []) as FriendshipWithOtherProfiles[]).map((row) => {
    const otherProfile =
      row.requester_id === userId ? row.addressee_profile : row.requester_profile;
    return {
      profile: toPublicProfile(otherProfile),
      friendship: toFriendship(row),
    };
  });
}

/**
 * Returns the friendship row (any status) between two users, or null.
 * When both directions exist, returns one of them.
 */
export async function getFriendshipBetween(
  userA: string,
  userB: string
): Promise<Friendship | null> {
  const supabase = getBrowserSupabase();
  if (!supabase) {
    return null;
  }
  const { data, error } = await supabase
    .from("friendships")
    .select("*")
    .or(between(userA, userB))
    .limit(1)
    .maybeSingle();
  if (error) {
    throw readable(error, "Failed to load friendship");
  }
  return (data ?? null) as Friendship | null;
}

/** Fetches a profile by id, or null. */
export async function getProfileById(userId: string): Promise<Profile | null> {
  const supabase = getBrowserSupabase();
  if (!supabase) {
    return null;
  }
  const currentUserId = await getCurrentUserId();
  if (currentUserId !== userId) {
    return null;
  }
  const { data, error } = await supabase
    .rpc("get_my_profile")
    .maybeSingle();
  if (error) {
    throw readable(error, "Failed to load profile");
  }
  return (data ?? null) as Profile | null;
}

/** The signed-in account's own name, to fill in for them. Null for a guest. */
export async function getAccountName(): Promise<string | null> {
  const user = await getCurrentUser();
  if (!user || user.is_anonymous) return null;
  return (await getProfileById(user.id))?.display_name?.trim() || null;
}

/** Updates the user's own profile and returns the row, or null when it does not exist / Supabase is unconfigured. */
export async function updateProfile(
  userId: string,
  patch: {
    username?: string | null;
    display_name?: string;
    bio?: string;
    avatar_url?: string;
  }
): Promise<Profile | null> {
  const supabase = getBrowserSupabase();
  if (!supabase) {
    return null;
  }

  const updates = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
  if (Object.keys(updates).length === 0) {
    return getProfileById(userId);
  }

  const { error } = await supabase
    .from("profiles")
    .update(updates)
    .eq("id", userId);
  if (error) {
    throw readable(error, "Failed to update profile");
  }
  return getProfileById(userId);
}

/**
 * Returns true when another profile already has the given username
 * (case-insensitive), optionally excluding the current user's own row.
 */
export async function isUsernameTaken(
  username: string,
  excludeUserId?: string
): Promise<boolean> {
  // Search ranks an exact username first, so it is among the matches if taken.
  const wanted = username.trim().toLowerCase();
  return (await searchUsers(wanted)).some((profile) => profile.username?.toLowerCase() === wanted && profile.id !== excludeUserId);
}
