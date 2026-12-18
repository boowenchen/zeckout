import { encodeAbiParameters, keccak256, toBytes, toHex } from 'viem';
import type { Address, Bytes32, CheckoutPayload, Hex } from './types.js';

export const MAX_ZATOSHI = 2_100_000_000_000_000n;
export const ZATOSHI_PER_ZEC = 100_000_000n;
export const UINT64_MASK = (1n << 64n) - 1n;
export const MEMO_PREFIX = 'seam1:';
export const MEMO_BINDING_LENGTH = 70; // "seam1:" (6) + 64 lowercase hex
export const MAX_MEMO_BYTES = 512;

const MASK_DOMAIN_BYTES = new TextEncoder().encode('seam/amount-mask/v1');

export function hexToBytesStrict(hex: string, expectedBytes: number, label: string): Uint8Array {
  if (!/^0x[0-9a-fA-F]+$/.test(hex)) {
    throw new Error(`${label} must be a 0x-prefixed hex string`);
  }
  const body = hex.slice(2);
  if (body.length !== expectedBytes * 2) {
    throw new Error(`${label} must be exactly ${expectedBytes} bytes (got ${body.length / 2})`);
  }
  return toBytes(hex as Hex);
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export function normalizeAddress(addr: string): Address {
  if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) {
    throw new Error(`Invalid EVM address: ${addr}`);
  }
  return addr.toLowerCase() as Address;
}

/**
 * Matches ZeckoutOrders.orderIdOf(opener, openNonce):
 *   keccak256(abi.encode(opener, openNonce))
 */
export function computeOrderId(opener: Address, openNonce: Bytes32): Bytes32 {
  const encoded = encodeAbiParameters(
    [
      { name: 'opener', type: 'address' },
      { name: 'openNonce', type: 'bytes32' },
    ],
    [opener, openNonce],
  );
  return keccak256(encoded);
}

/**
 * Matches ZeckoutOrders.paymentRefOf(orderId):
 *   keccak256(abi.encode(chainId, contractAddress, orderId))
 */
export function computePaymentRef(chainId: number | bigint, contractAddress: Address, orderId: Bytes32): Bytes32 {
  const encoded = encodeAbiParameters(
    [
      { name: 'chainId', type: 'uint256' },
      { name: 'contractAddress', type: 'address' },
      { name: 'orderId', type: 'bytes32' },
    ],
    [BigInt(chainId), contractAddress, orderId],
  );
  return keccak256(encoded);
}

/**
 * Matches Seam & SPEC §3 A3:
 *   keccak256(salt32 || receiver43)
 */
export function computeReceiverCommitment(salt32: Uint8Array | Bytes32, receiver43: Uint8Array | Hex): Bytes32 {
  const saltBytes = typeof salt32 === 'string' ? hexToBytesStrict(salt32, 32, 'salt32') : salt32;
  const recvBytes = typeof receiver43 === 'string' ? hexToBytesStrict(receiver43, 43, 'receiver43') : receiver43;
  if (saltBytes.length !== 32) throw new Error(`salt32 must be 32 bytes (got ${saltBytes.length})`);
  if (recvBytes.length !== 43) throw new Error(`receiver43 must be 43 bytes (got ${recvBytes.length})`);
  const buf = new Uint8Array(75);
  buf.set(saltBytes, 0);
  buf.set(recvBytes, 32);
  return keccak256(buf);
}

/**
 * Matches Seam `crates/seam-payment/src/masked.rs`:
 *   R = u64_be(keccak256("seam/amount-mask/v1" || salt32 || paymentRef32)[0..8])
 */
export function computeAmountMask(salt32: Uint8Array | Bytes32, paymentRef: Uint8Array | Bytes32): bigint {
  const saltBytes = typeof salt32 === 'string' ? hexToBytesStrict(salt32, 32, 'salt32') : salt32;
  const refBytes = typeof paymentRef === 'string' ? hexToBytesStrict(paymentRef, 32, 'paymentRef') : paymentRef;
  if (saltBytes.length !== 32) throw new Error('salt32 must be 32 bytes');
  if (refBytes.length !== 32) throw new Error('paymentRef must be 32 bytes');

  const preimage = new Uint8Array(MASK_DOMAIN_BYTES.length + 32 + 32);
  preimage.set(MASK_DOMAIN_BYTES, 0);
  preimage.set(saltBytes, MASK_DOMAIN_BYTES.length);
  preimage.set(refBytes, MASK_DOMAIN_BYTES.length + 32);

  const hashBytes = toBytes(keccak256(preimage));
  let r = 0n;
  for (let i = 0; i < 8; i++) {
    r = (r << 8n) | BigInt(hashBytes[i] ?? 0);
  }
  return r;
}

/** M = (Z + R) mod 2^64 (strict 64-bit integer arithmetic). */
export function computeMaskedAmount(
  zatoshi: bigint,
  salt32: Uint8Array | Bytes32,
  paymentRef: Uint8Array | Bytes32,
): bigint {
  if (zatoshi < 1n || zatoshi > MAX_ZATOSHI) {
    throw new Error(`zatoshi out of valid range [1, ${MAX_ZATOSHI}]: ${zatoshi}`);
  }
  const r = computeAmountMask(salt32, paymentRef);
  return (zatoshi + r) & UINT64_MASK;
}

/** Z = (M - R) mod 2^64. */
export function unmaskAmount(
  maskedAmount: bigint,
  salt32: Uint8Array | Bytes32,
  paymentRef: Uint8Array | Bytes32,
): bigint {
  if (maskedAmount < 0n || maskedAmount > UINT64_MASK) {
    throw new Error(`maskedAmount must be a uint64: ${maskedAmount}`);
  }
  const r = computeAmountMask(salt32, paymentRef);
  return (maskedAmount - r) & UINT64_MASK;
}

/**
 * Deterministic per-order ZIP 32 hardened account index (SPEC §3, TM A21):
 *   uint31(keccak256(orderId))
 */
export function deriveAccountIndex(orderId: Bytes32): number {
  const hashBytes = toBytes(keccak256(orderId));
  // Low 31 bits of the 32-byte big-endian hash (matches Solidity uint31(uint256(h))).
  const b28 = hashBytes[28] ?? 0;
  const b29 = hashBytes[29] ?? 0;
  const b30 = hashBytes[30] ?? 0;
  const b31 = hashBytes[31] ?? 0;
  const val = (((b28 & 0x7f) << 24) | (b29 << 16) | (b30 << 8) | b31) >>> 0;
  return val;
}

/**
 * Formats the Seam payment memo: `seam1:` + 64 lowercase hex of paymentRef (+ optional short label).
 * Enforces <= 512 UTF-8 bytes.
 */
export function formatPaymentMemo(paymentRef: Bytes32, optionalSuffix?: string): string {
  hexToBytesStrict(paymentRef, 32, 'paymentRef');
  const hexLower = paymentRef.slice(2).toLowerCase();
  const base = `${MEMO_PREFIX}${hexLower}`;
  const full = optionalSuffix && optionalSuffix.length > 0 ? `${base} ${optionalSuffix}` : base;
  const encodedLen = new TextEncoder().encode(full).length;
  if (encodedLen > MAX_MEMO_BYTES) {
    throw new Error(`Memo exceeds ${MAX_MEMO_BYTES} UTF-8 bytes (got ${encodedLen})`);
  }
  return full;
}

/**
 * Parses and validates the first 70 bytes of a Zcash note memo per Seam statement §5:
 *   `seam1:` + 64 strictly lowercase hex digits.
 * Returns normalized `0x...` Bytes32 paymentRef, or `null` if invalid.
 */
export function parsePaymentMemo(memo: string | Uint8Array): Bytes32 | null {
  const bytes = typeof memo === 'string' ? new TextEncoder().encode(memo) : memo;
  if (bytes.length < MEMO_BINDING_LENGTH || bytes.length > MAX_MEMO_BYTES) return null;
  const head = new TextDecoder('ascii', { fatal: false }).decode(bytes.subarray(0, MEMO_BINDING_LENGTH));
  if (!head.startsWith(MEMO_PREFIX)) return null;
  const hexPart = head.slice(MEMO_PREFIX.length);
  if (!/^[0-9a-f]{64}$/.test(hexPart)) return null;
  return `0x${hexPart}` as Bytes32;
}

/**
 * Exact 64-bit integer zatoshi -> ZEC decimal string (<= 8 decimal places, no float precision loss).
 * Compatible with `@rhea-finance/zcash-wallet-adapter` `validateSendRequest` and ZIP 321.
 */
export function formatZatoshiAsZec(zatoshi: bigint): string {
  if (zatoshi < 1n || zatoshi > MAX_ZATOSHI) {
    throw new Error(`zatoshi out of valid range [1, ${MAX_ZATOSHI}]: ${zatoshi}`);
  }
  const whole = zatoshi / ZATOSHI_PER_ZEC;
  const frac = zatoshi % ZATOSHI_PER_ZEC;
  if (frac === 0n) return whole.toString();
  const fracStr = frac.toString().padStart(8, '0').replace(/0+$/, '');
  return `${whole.toString()}.${fracStr}`;
}

/**
 * Parses a positive ZEC decimal string (<= 8 decimal places) into exact bigint zatoshi.
 */
export function parseZecToZatoshi(zec: string): bigint {
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,8})?$/.test(zec)) {
    throw new Error(`Invalid ZEC decimal string: ${zec}`);
  }
  const [wholePart, fracPart = ''] = zec.split('.');
  const paddedFrac = fracPart.padEnd(8, '0');
  const zatoshi = BigInt(wholePart ?? '0') * ZATOSHI_PER_ZEC + BigInt(paddedFrac);
  if (zatoshi < 1n || zatoshi > MAX_ZATOSHI) {
    throw new Error(`ZEC amount out of valid range: ${zec}`);
  }
  return zatoshi;
}

export function bytesToHex(bytes: Uint8Array): Hex {
  return toHex(bytes);
}

/**
 * Computes a domain-separated digest binding all payment-critical fields of a CheckoutPayload (ZK-RT-03).
 */
export function computeCheckoutPayloadDigest(payload: CheckoutPayload): Bytes32 {
  const canonical = [
    'zeckout/checkout-payload/v1',
    String(payload.chainId),
    payload.contractAddress.toLowerCase(),
    payload.orderId.toLowerCase(),
    payload.openNonce.toLowerCase(),
    payload.opener.toLowerCase(),
    payload.payee.toLowerCase(),
    payload.assetKind,
    payload.asset.toLowerCase(),
    payload.amountOrTokenId.toString(),
    payload.masked ? '1' : '0',
    payload.zatoshi.toString(),
    payload.zatoshiOrMask.toString(),
    payload.saltHex.toLowerCase(),
    payload.receiverUa,
    payload.uivk ?? '',
    payload.deadline.toString(),
    payload.mode,
    payload.memo,
    payload.zcashNetwork,
  ].join('|');
  return keccak256(new TextEncoder().encode(canonical));
}
