// Shapes returned by inowo-api. Amounts are strings of USDC stroops
// (1 USDC = 10_000_000) because i128 exceeds JavaScript's safe integer range.

export type EventStatus = "Active" | "Ended" | "Cancelled";

export interface InowoEvent {
  id: number;
  organizer: string;
  name: string;
  description: string;
  venue: string;
  date_unix: number;
  funding_goal: string;
  /**
   * Unix seconds; past this, anyone can call expire_event if the goal is
   * unmet. Null for an event created before this field existed on the
   * deployed contract.
   */
  funding_deadline: number | null;
  balance: string;
  status: EventStatus;
}

export interface TicketTier {
  name: string;
  price: string;
  supply_cap: number;
  tickets_sold: number;
}

export interface Sponsorship {
  sponsor: string;
  amount: string;
}

export interface BudgetLine {
  id: number;
  recipient: string;
  amount: string;
  purpose: string;
  /** Total released against this line so far. */
  released: string;
}

export interface Payout {
  id: number;
  recipient: string;
  amount: string;
  /** The budget line this was released against. */
  line_id: number;
  memo: string;
  timestamp: number;
  /** Hex-encoded SHA-256 of a receipt document; null until attach_receipt is called. */
  receipt_hash: string | null;
  /** Where to find the receipt document, e.g. an IPFS CID; null if never set. */
  receipt_uri: string | null;
}

export interface OrganizerStats {
  events_created: number;
  events_ended: number;
  events_cancelled: number;
  total_raised: string;
  total_released: string;
  total_refunded: string;
}

export type FeedEventType =
  | "event_created"
  | "sponsored"
  | "ticket_purchased"
  | "funds_released"
  | "ticket_refunded"
  | "sponsorship_refunded";

export interface FeedItem {
  type: FeedEventType;
  event_id: number;
  address: string;
  /** Present for every type except event_created. */
  amount?: string;
  /** Present only for ticket_purchased and ticket_refunded. */
  ticket_id?: number;
  ledger: number;
  /** Ledger close time (ISO 8601). */
  timestamp: string;
  tx_hash: string;
}

export interface PlatformStats {
  total_events: number;
  total_sponsored: string;
  total_ticket_sales: string;
  total_released: string;
  total_refunded: string;
}

export interface FeedPage {
  data: FeedItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface EventTicket {
  id: number;
  event_id: number;
  tier_index: number;
  owner: string;
  redeemed: boolean;
  price_paid: string;
  refunded: boolean;
}

export interface EventBalance {
  event_id: number;
  balance: string;
  funding_goal: string;
  total_released: string;
}
