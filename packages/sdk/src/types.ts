export type Hex = `0x${string}`;
export type Address = `0x${string}`;
export type Bytes32 = `0x${string}`;

export type ZcashNetwork = 'testnet' | 'mainnet';

export type OrderMode = 'PayerEnforceable' | 'OpenerTrusted' | 'ProofOnly';
export const ORDER_MODE_TO_CODE: Record<OrderMode, 0 | 1 | 2> = {
  PayerEnforceable: 0,
  OpenerTrusted: 1,
  ProofOnly: 2,
};
export const CODE_TO_ORDER_MODE: Record<0 | 1 | 2, OrderMode> = {
  0: 'PayerEnforceable',
  1: 'OpenerTrusted',
  2: 'ProofOnly',
};

export type AssetKind = 'Erc20' | 'Native' | 'Erc721';
export const ASSET_KIND_TO_CODE: Record<AssetKind, 0 | 1 | 2> = {
  Erc20: 0,
  Native: 1,
  Erc721: 2,
};
export const CODE_TO_ASSET_KIND: Record<0 | 1 | 2, AssetKind> = {
  0: 'Erc20',
  1: 'Native',
  2: 'Erc721',
};

export type OrderStatus = 'None' | 'Open' | 'Pending' | 'Settled' | 'Refunded';
export const CODE_TO_ORDER_STATUS: Record<0 | 1 | 2 | 3 | 4, OrderStatus> = {
  0: 'None',
  1: 'Open',
  2: 'Pending',
  3: 'Settled',
  4: 'Refunded',
};

export type SettlementKind = 'None' | 'ReceiverReleased' | 'PaymentProven';
export const CODE_TO_SETTLEMENT_KIND: Record<0 | 1 | 2, SettlementKind> = {
  0: 'None',
  1: 'ReceiverReleased',
  2: 'PaymentProven',
};

export interface OnChainOrder {
  opener: Address;
  assetKind: AssetKind;
  asset: Address;
  amountOrTokenId: bigint;
  payee: Address;
  receiverCommitment: Bytes32;
  masked: boolean;
  zatoshiOrMask: bigint;
  deadline: bigint;
  droppedAt: bigint;
  releaseKey: Address;
  mode: OrderMode;
  notify: Address;
  status: OrderStatus;
  settlementKind: SettlementKind;
}

export interface CheckoutPayload {
  chainId: number;
  contractAddress: Address;
  orderId: Bytes32;
  openNonce: Bytes32;
  opener: Address;
  payee: Address;
  assetKind: AssetKind;
  asset: Address;
  amountOrTokenId: bigint;
  masked: boolean;
  /** Plain ZEC payment threshold in zatoshi (1..2_100_000_000_000_000). */
  zatoshi: bigint;
  /** Published on-chain zatoshi (plain) or M = (Z + R) mod 2^64 (masked). */
  zatoshiOrMask: bigint;
  /** 32-byte random salt hex (0x + 64 hex chars). Never put in URLs or logs. */
  saltHex: Bytes32;
  /** Per-order Orchard-only Zcash Unified Address (utest1... or u1...). */
  receiverUa: string;
  /** Per-order Zcash Unified Incoming Viewing Key (uivktest1... or uivk1...). */
  uivk?: string;
  deadline: bigint;
  mode: OrderMode;
  /** Full memo string starting with `seam1:` + 64 lowercase hex paymentRef. */
  memo: string;
  zcashNetwork: ZcashNetwork;
}

export interface RelayHealth {
  tipHeight: bigint;
  tipTime: number;
  lagSeconds: number;
  maxAllowedLagSeconds: number;
}

/**
 * Pluggable cryptographic deriver that derives the 43-byte raw Orchard receiver
 * (d[11] || pk_d[32]) from a ZIP 316 UIVK and 11-byte diversifier (e.g., backed by Rust/WASM `orchard`).
 * Production implementations MUST compute `pk_d = [ivk] * DiversifyHash(d)` on the Pallas curve.
 */
export interface UivkReceiverDeriver {
  deriveOrchardReceiver43(
    uivk: string,
    expectedNetwork: ZcashNetwork,
    diversifier11: Uint8Array,
  ): Uint8Array | Promise<Uint8Array>;
}

export type CheckoutErrorCode =
  | 'BSC_NOT_FINALIZED'
  | 'WRONG_CHAIN'
  | 'WRONG_CONTRACT'
  | 'WRONG_ZCASH_NETWORK'
  | 'ORDER_NOT_OPEN'
  | 'ORDER_ID_MISMATCH'
  | 'OPENER_MISMATCH'
  | 'PAYEE_MISMATCH'
  | 'ASSET_MISMATCH'
  | 'AMOUNT_MISMATCH'
  | 'MODE_MISMATCH'
  | 'DEADLINE_MISMATCH'
  | 'ORDER_EXPIRED'
  | 'PAST_SAFE_PAY_TIME'
  | 'MISSING_RELAY_HEALTH'
  | 'INVALID_RELAY_HEALTH'
  | 'RELAY_LAGGING'
  | 'INVALID_ZATOSHI'
  | 'MASKED_AMOUNT_MISMATCH'
  | 'INVALID_MEMO'
  | 'MEMO_REF_MISMATCH'
  | 'INVALID_SALT'
  | 'INVALID_UA'
  | 'UA_NOT_ORCHARD_ONLY'
  | 'MISSING_UIVK'
  | 'MISSING_UIVK_DERIVER'
  | 'INVALID_UIVK'
  | 'UIVK_RECEIVER_MISMATCH'
  | 'COMMITMENT_MISMATCH'
  | 'ACCOUNT_INDEX_REUSED';

export interface CheckoutCheckError {
  code: CheckoutErrorCode;
  message: string;
}

/**
 * Immutable snapshot bound to a passing pre-checkout verification (ZK-RT-03).
 * Prevents post-verification payload mutation or swapping before wallet signing / ZIP 321 URI generation.
 */
export interface VerifiedCheckoutSnapshot {
  readonly orderId: Bytes32;
  readonly paymentRef: Bytes32;
  readonly receiverUa: string;
  readonly zatoshi: bigint;
  readonly memo: string;
  readonly zcashNetwork: ZcashNetwork;
  readonly latestSafePayTime: number;
  readonly payloadDigest: Bytes32;
}

export interface CheckoutVerificationResult {
  ok: boolean;
  /** Hard lock for the checkout Pay button (SPEC §3 A3). True iff `errors.length === 0`. */
  payEnabled: boolean;
  errors: CheckoutCheckError[];
  warnings: string[];
  mode: OrderMode;
  computedOrderId: Bytes32;
  computedPaymentRef: Bytes32;
  derivedReceiver43Hex?: Hex;
  computedCommitment?: Bytes32;
  latestSafePayTime: number;
  accountIndex: number;
  verifiedSnapshot?: Readonly<VerifiedCheckoutSnapshot>;
}
