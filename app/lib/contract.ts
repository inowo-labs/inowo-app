import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Networks,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

export const CONTRACT_ID =
  process.env.NEXT_PUBLIC_CONTRACT_ID ??
  "CCWFDV2MIDV7QOEUJNZDFRRJY75O7S65JPVJ2S2WNARJ4INEMDTCNOPV";
export const RPC_URL =
  process.env.NEXT_PUBLIC_STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org";
export const NETWORK_PASSPHRASE =
  process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE ?? Networks.TESTNET;

/** Signs a transaction envelope (base64 XDR) and returns the signed XDR. */
export type Signer = (txXdr: string) => Promise<string>;

export interface InvokeResult {
  hash: string;
  value: unknown;
}

const server = () => new rpc.Server(RPC_URL);
const contract = () => new Contract(CONTRACT_ID);

const u32 = (n: number) => nativeToScVal(n, { type: "u32" });
const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });
const address = (a: string) => new Address(a).toScVal();
const str = (s: string) => nativeToScVal(s, { type: "string" });
const u64 = (n: bigint) => nativeToScVal(n, { type: "u64" });
/** Soroban's `Option<T>` is void for None, or T's own ScVal for Some. */
const optionalStr = (s: string | null) => (s === null ? xdr.ScVal.scvVoid() : str(s));

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}
/** Encodes a hex-encoded SHA-256 digest as a `BytesN<32>`. */
const receiptHash = (hex: string) => nativeToScVal(hexToBytes(hex));

export interface TierInput {
  name: string;
  /** Price in stroops. */
  price: bigint;
  supplyCap: number;
}

export interface Ticket {
  eventId: number;
  tierIndex: number;
  owner: string;
  redeemed: boolean;
  /** USDC stroops paid for the ticket. */
  pricePaid: bigint;
  refunded: boolean;
}

/** Shape scValToNative returns for a Soroban `Ticket` struct — snake_case, i128 as bigint. */
interface RawTicket {
  event_id: number;
  tier_index: number;
  owner: string;
  redeemed: boolean;
  price_paid: bigint;
  refunded: boolean;
}

export interface NewEvent {
  name: string;
  description: string;
  venue: string;
  /** Unix seconds. */
  dateUnix: number;
  /** Funding goal in stroops. */
  fundingGoal: bigint;
  /** Unix seconds. Must be in the future and on or before dateUnix. */
  fundingDeadline: number;
  tiers: TierInput[];
}

// A #[contracttype] struct is encoded as a map with symbol keys in sorted order.
const tierInput = (t: TierInput) =>
  xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("name"), val: str(t.name) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("price"), val: i128(t.price) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("supply_cap"), val: u32(t.supplyCap) }),
  ]);

/** Simulates, signs, submits, and waits for a contract call to complete. */
export async function invoke(
  source: string,
  method: string,
  args: xdr.ScVal[],
  sign: Signer
): Promise<InvokeResult> {
  const rpcServer = server();
  const account = await rpcServer.getAccount(source);
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract().call(method, ...args))
    .setTimeout(60)
    .build();

  // Simulation fills in the footprint, auth, and resource fees, and fails
  // early (before any signature) if the contract would reject the call.
  const prepared = await rpcServer.prepareTransaction(tx);
  const signed = TransactionBuilder.fromXDR(
    await sign(prepared.toXDR()),
    NETWORK_PASSPHRASE
  );

  const sent = await rpcServer.sendTransaction(signed);
  if (sent.status === "ERROR") {
    throw new Error("The network rejected the transaction. Please try again.");
  }

  const result = await rpcServer.pollTransaction(sent.hash, { attempts: 30 });
  if (result.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new Error(`Transaction ${result.status.toLowerCase()}`);
  }
  return {
    hash: sent.hash,
    value: result.returnValue ? scValToNative(result.returnValue) : undefined,
  };
}

/** Runs a read-only contract call through simulation. No signature needed. */
async function read(method: string, args: xdr.ScVal[]): Promise<unknown> {
  // Simulation does not check the source account, so a placeholder works.
  const source = new Account(
    "GCSOXELWBWKPQHSOUTEPGBUHR6W72V3ZCBO7DNBXRSEXZ3UN54CGVESY",
    "0"
  );
  const tx = new TransactionBuilder(source, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract().call(method, ...args))
    .setTimeout(30)
    .build();

  const sim = await server().simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) {
    throw new Error((sim as rpc.Api.SimulateTransactionErrorResponse).error);
  }
  return sim.result ? scValToNative(sim.result.retval) : undefined;
}

export const inowo = {
  sponsorEvent: (sponsor: string, eventId: number, amount: bigint, sign: Signer) =>
    invoke(sponsor, "sponsor_event", [address(sponsor), u32(eventId), i128(amount)], sign),

  buyTicket: (buyer: string, eventId: number, tierIndex: number, sign: Signer) =>
    invoke(buyer, "buy_ticket", [address(buyer), u32(eventId), u32(tierIndex)], sign),

  refundSponsorship: (sponsor: string, eventId: number, sign: Signer) =>
    invoke(sponsor, "refund_sponsorship", [address(sponsor), u32(eventId)], sign),

  /** Claims back the price paid for a ticket to a cancelled event. Returns the refunded amount. */
  refundTicket: (owner: string, eventId: number, ticketId: number, sign: Signer) =>
    invoke(
      owner,
      "refund_ticket",
      [address(owner), u32(eventId), u32(ticketId)],
      sign
    ),

  sponsorTotal: async (eventId: number, sponsor: string): Promise<bigint> =>
    BigInt((await read("get_sponsor_total", [u32(eventId), address(sponsor)])) as bigint),

  /** Reads a ticket straight from the contract — always current, unlike the API's cached reads. */
  getTicket: async (eventId: number, ticketId: number): Promise<Ticket> => {
    const raw = (await read("get_ticket", [u32(eventId), u32(ticketId)])) as RawTicket;
    return {
      eventId: Number(raw.event_id),
      tierIndex: Number(raw.tier_index),
      owner: String(raw.owner),
      redeemed: Boolean(raw.redeemed),
      pricePaid: BigInt(raw.price_paid),
      refunded: Boolean(raw.refunded),
    };
  },

  /**
   * Hands a ticket to another address, e.g. when the current owner can no
   * longer attend. Only while the event is Active and the ticket hasn't
   * been checked in; the ticket keeps its price paid, so a later refund
   * goes to whoever owns it at that point.
   */
  transferTicket: (from: string, eventId: number, ticketId: number, to: string, sign: Signer) =>
    invoke(
      from,
      "transfer_ticket",
      [address(from), u32(eventId), u32(ticketId), address(to)],
      sign
    ),

  redeemTicket: (organizer: string, eventId: number, ticketId: number, sign: Signer) =>
    invoke(
      organizer,
      "redeem_ticket",
      [address(organizer), u32(eventId), u32(ticketId)],
      sign
    ),

  endEvent: (organizer: string, eventId: number, sign: Signer) =>
    invoke(organizer, "end_event", [address(organizer), u32(eventId)], sign),

  cancelEvent: (organizer: string, eventId: number, sign: Signer) =>
    invoke(organizer, "cancel_event", [address(organizer), u32(eventId)], sign),

  /** Creates an event and returns its ID. */
  createEvent: async (organizer: string, event: NewEvent, sign: Signer) => {
    const result = await invoke(
      organizer,
      "create_event",
      [
        address(organizer),
        str(event.name),
        str(event.description),
        str(event.venue),
        u64(BigInt(event.dateUnix)),
        i128(event.fundingGoal),
        u64(BigInt(event.fundingDeadline)),
        xdr.ScVal.scvVec(event.tiers.map(tierInput)),
      ],
      sign
    );
    return { ...result, eventId: Number(result.value) };
  },

  /**
   * Cancels an Active event that missed its funding deadline, opening
   * refunds. The contract needs no authorization for this — anyone can call
   * it — but the transaction still needs a funded account to submit it.
   */
  expireEvent: (caller: string, eventId: number, sign: Signer) =>
    invoke(caller, "expire_event", [u32(eventId)], sign),

  /** Pays a budget line's recipient from escrow; never more than the line's remaining amount. */
  releaseFunds: (organizer: string, eventId: number, lineId: number, amount: bigint, sign: Signer) =>
    invoke(
      organizer,
      "release_funds",
      [address(organizer), u32(eventId), u32(lineId), i128(amount)],
      sign
    ),

  /**
   * Publishes a planned disbursement. Only while the event is Active and
   * before its first sponsorship or ticket sale — the budget a sponsor
   * sees before paying can't change afterward. Returns the line ID.
   */
  addBudgetLine: (
    organizer: string,
    eventId: number,
    recipient: string,
    amount: bigint,
    purpose: string,
    sign: Signer
  ) =>
    invoke(
      organizer,
      "add_budget_line",
      [address(organizer), u32(eventId), address(recipient), i128(amount), str(purpose)],
      sign
    ),

  /**
   * Removes a budget line published by mistake. Allowed under the same
   * conditions as addBudgetLine; frees its amount back against the funding
   * goal. The line ID is never reused.
   */
  removeBudgetLine: (organizer: string, eventId: number, lineId: number, sign: Signer) =>
    invoke(
      organizer,
      "remove_budget_line",
      [address(organizer), u32(eventId), u32(lineId)],
      sign
    ),

  /**
   * Corrects an event's name, description, or venue. Only while the event
   * is Active and before its first sponsorship or ticket sale.
   */
  updateEventDetails: (
    organizer: string,
    eventId: number,
    name: string,
    description: string,
    venue: string,
    sign: Signer
  ) =>
    invoke(
      organizer,
      "update_event_details",
      [address(organizer), u32(eventId), str(name), str(description), str(venue)],
      sign
    ),

  /** Attaches a SHA-256 receipt hash (hex-encoded) to a payout, once, as proof of spend. */
  attachReceipt: (
    organizer: string,
    eventId: number,
    payoutId: number,
    receiptHashHex: string,
    receiptUri: string | null,
    sign: Signer
  ) =>
    invoke(
      organizer,
      "attach_receipt",
      [
        address(organizer),
        u32(eventId),
        u32(payoutId),
        receiptHash(receiptHashHex),
        optionalStr(receiptUri),
      ],
      sign
    ),
};

/** Mirrors MAX_MEMO_LEN in the contract; the limit is in bytes, not characters. */
export const MAX_MEMO_BYTES = 200;

/** Mirrors MAX_RECEIPT_URI_LEN in the contract. */
export const MAX_RECEIPT_URI_BYTES = 200;

export function memoBytes(memo: string): number {
  return new TextEncoder().encode(memo).length;
}

export function isValidReceiptHash(value: string): boolean {
  return /^[0-9a-fA-F]{64}$/.test(value.trim());
}

export function isStellarAddress(value: string): boolean {
  return StrKey.isValidEd25519PublicKey(value.trim());
}

const CONTRACT_ERRORS: Record<number, string> = {
  3: "This event no longer exists.",
  4: "There's no ticket with that ID for this event.",
  5: "Only the event's organizer can do this.",
  6: "This event is no longer open.",
  7: "Add at least one ticket tier.",
  8: "The funding goal must be greater than zero.",
  9: "Every ticket price must be greater than zero.",
  10: "Every tier needs at least one ticket.",
  11: "That ticket tier doesn't exist.",
  12: "That ticket tier is sold out.",
  13: "This ticket has already been checked in.",
  14: "Enter an amount greater than zero.",
  15: "Refunds open only when an event is cancelled.",
  16: "This ticket doesn't belong to the connected wallet.",
  17: "This ticket has already been refunded.",
  18: "You have no sponsorship to refund for this event.",
  19: "Funds can only be released after the event has ended.",
  20: "That's more than the event holds in escrow.",
  21: "The memo must be between 1 and 200 bytes.",
  22: "There's no payout with that ID for this event.",
  23: "A ticket can't be transferred to its current owner.",
  24: "This payout already has a receipt attached.",
  25: "The receipt URI is longer than 200 bytes.",
  26: "The funding deadline must be in the future and on or before the event date.",
  27: "This event's funding deadline hasn't passed yet.",
  28: "This event already reached its funding goal.",
  29: "Budget lines can only be added before the event's first sponsorship or ticket sale.",
  30: "There's no budget line with that ID for this event.",
  31: "That would release more than this budget line allows.",
  32: "That would push the published budget past the event's funding goal.",
  33: "This tier already has a sale, so it can no longer be edited.",
  34: "That would push the event's balance past its funding goal.",
  35: "This event's details can no longer be edited once it has a sponsorship or ticket sale.",
};

/**
 * Pulls the numeric error code out of a simulation failure, for callers that
 * need to branch on *which* error it was rather than just show a message
 * (e.g. the check-in page treating "already redeemed" differently from any
 * other rejection). Returns null for anything that isn't a contract error.
 */
export function contractErrorCode(err: unknown): number | null {
  const message = err instanceof Error ? err.message : String(err);
  if (/trustline|balance/i.test(message)) return null; // these reuse the same error shape for token errors
  const match = /Error\(Contract, #(\d+)\)/.exec(message);
  return match ? Number(match[1]) : null;
}

/** Turns RPC, contract, token, and wallet errors into a sentence a user can act on. */
export function friendlyError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);

  const code = /Error\(Contract, #(\d+)\)/.exec(message);
  if (code && !/trustline|balance/i.test(message)) {
    return CONTRACT_ERRORS[Number(code[1])] ?? `The contract rejected this (error ${code[1]}).`;
  }
  if (/trustline entry is missing/i.test(message)) {
    return "Your account can't hold USDC yet. Add Circle's testnet USDC to your wallet, then get some from faucet.circle.com.";
  }
  if (/balance is not sufficient|not within the allowed range|insufficient/i.test(message)) {
    return "Not enough USDC in your wallet. Get testnet USDC from faucet.circle.com.";
  }
  if (/account not found|Account not found/i.test(message)) {
    return "Your account isn't funded on testnet yet. Fund it with Friendbot from the Freighter wallet.";
  }
  if (/declined|rejected by the user|User declined/i.test(message)) {
    return "You declined the request in Freighter.";
  }
  return message.length > 200 ? `${message.slice(0, 200)}…` : message;
}

const STROOPS_PER_USDC = BigInt(10_000_000);

/** Parses a user-entered USDC amount ("2.5") into stroops, or null if invalid. */
export function parseUsdc(input: string): bigint | null {
  const match = /^(\d+)(?:\.(\d{1,7}))?$/.exec(input.trim());
  if (!match) return null;
  const whole = BigInt(match[1]) * STROOPS_PER_USDC;
  const fraction = BigInt((match[2] ?? "").padEnd(7, "0") || "0");
  return whole + fraction;
}

export function txUrl(hash: string): string {
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}
