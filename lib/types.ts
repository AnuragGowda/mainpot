export type GameStatus = 'active' | 'settling' | 'ended';
export type FinalSettlementMode = 'min' | 'bank';

export interface Game {
  id: string;
  code: string;
  name: string;
  host_user_id: string | null;
  host_session_id: string;
  host_name: string;
  buy_in_amount: number;
  status: GameStatus;
  host_is_anonymous: boolean;
  expires_at: string | null;
  created_at: string;
  ended_at: string | null;
  /** The immutable payment plan selected when the settlement was locked. */
  settlement_mode?: FinalSettlementMode | null;
  /** The active player who acts as the bank for a locked bank settlement. */
  settlement_bank_player_id?: string | null;
  acquisition_source?: AcquisitionSource | null;
  discrepancy_allocation?: DiscrepancyAllocationRecord | null;
}

export interface DiscrepancyAllocationRecord {
  method: "proportional" | "selected" | "custom";
  /** Absent on historical plans, whose original rounding must be preserved. */
  rounding_version?: 1 | 2;
  player_ids: string[];
  amount: number;
  basis?: "proportional" | "selected";
  player_allocations?: Array<{
    player_id: string;
    amount: number;
  }>;
}

export type AcquisitionSource = "personal_invite" | "poker_group" | "search" | "other";

export interface GameFeedback {
  id: string;
  game_id: string;
  player_id: string | null;
  score: number;
  confusing: string | null;
  created_at: string;
}

export interface Player {
  id: string;
  game_id: string;
  /** Null for a player whose seat is managed entirely by the host. */
  session_id: string | null;
  host_add_operation_key?: string | null;
  user_id: string | null;
  name: string;
  is_host: boolean;
  joined_at: string;
  left_at: string | null;
}

export type BuyInType = 'buy_in' | 'rebuy';

export interface BuyIn {
  id: string;
  game_id: string;
  player_id: string;
  amount: number;
  type: BuyInType;
  /** Another player who advanced this buy-in and is still owed; affects settlement, not the pot. */
  fronted_by_player_id: string | null;
  verified: boolean;
  created_at: string;
  /** Client-generated key used to make retried ledger entries idempotent. */
  operation_key?: string | null;
  /** Most recent host correction key; used only by localStorage recovery. */
  host_edit_operation_key?: string | null;
}

export interface CashOut {
  id: string;
  game_id: string;
  player_id: string;
  amount: number;
  created_at: string;
}

export type EarlyCashOutStatus = "requested" | "locked" | "cancelled";

/** A host-reviewed cash-out completed while the rest of the table stays open. */
export interface EarlyCashOut {
  id: string;
  game_id: string;
  player_id: string;
  bank_player_id: string | null;
  cash_out_amount: number;
  verified_buy_in_amount: number | null;
  funding_adjustment: number | null;
  net_amount: number | null;
  status: EarlyCashOutStatus;
  requested_at: string;
  locked_at: string | null;
  cancelled_at: string | null;
  updated_at: string;
}

export type GameEventType =
  | "game_created"
  | "player_joined"
  | "buy_in_added"
  | "buy_in_updated"
  | "buy_in_advance_repaid"
  | "buy_in_removed"
  | "buy_in_verified"
  | "player_left"
  | "player_removed"
  | "host_transferred"
  | "early_cash_out_requested"
  | "early_cash_out_cancelled"
  | "early_cash_out_locked"
  | "cash_out_updated"
  | "game_settling"
  | "game_resumed"
  | "game_finalized"
  | "discrepancy_allocated"
  | "host_returned_to_create";

export interface GameEventMetadata {
  player_name?: string;
  buy_in_id?: string;
  buy_in_type?: BuyInType;
  previous_amount?: number;
  fronted_by_name?: string;
  [key: string]: string | number | boolean | null | undefined;
}

/** Immutable audit entry for activity that happened during a game. */
export interface GameEvent {
  id: string;
  game_id: string;
  event_type: GameEventType;
  actor_player_id: string | null;
  subject_player_id: string | null;
  amount: number | null;
  metadata: GameEventMetadata;
  created_at: string;
}

export interface GameSnapshot {
  game: Game;
  players: Player[];
  buyIns: BuyIn[];
  cashOuts: CashOut[];
  earlyCashOuts: EarlyCashOut[];
  events: GameEvent[];
}

export interface Profile {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  venmo_handle: string | null;
  zelle_handle: string | null;
  bio: string | null;
  plan: "free" | "supporter";
  supporter_until: string | null;
  created_at: string;
  updated_at: string;
}

export type FriendshipStatus = 'pending' | 'accepted' | 'declined';

export interface Friendship {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: FriendshipStatus;
  created_at: string;
  responded_at: string | null;
}

export interface GameHistory {
  gameId: string;
  gameCode: string;
  gameName: string;
  date: Date;
  netResult: number;
  buyInAmount: number;
  playerCount: number;
  /** Undefined while loading. Null means the read failed, never a confirmed zero. "none" has nothing to show. */
  paymentProgress?: { total: number; markedSent: number } | null | "none";
}

export interface UserStats {
  gamesPlayed: number;
  totalPL: number;
  /** Null when it could not be read in full. */
  moneyIn: number | null;
  winningNights: number;
  bestNight: number;
  /** Null when too few games have believable start and end times. */
  timed: { hours: number; perHour: number } | null;
}

export interface FriendStats {
  userId: string;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  totalPL: number;
  gamesPlayed: number;
}

export type GameInviteStatus = "pending" | "accepted" | "declined";

export interface GameInvite {
  id: string;
  game_id: string;
  inviter_id: string;
  invitee_id: string;
  status: GameInviteStatus;
  created_at: string;
  responded_at: string | null;
}

export interface IncomingGameInvite extends GameInvite {
  game: Pick<Game, "id" | "code" | "name" | "buy_in_amount" | "host_name" | "status">;
  inviter: Pick<Profile, "id" | "username" | "display_name" | "avatar_url"> | null;
}
