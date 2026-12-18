import { formatZatoshiAsZec, MAX_MEMO_BYTES, parseZecToZatoshi } from './crypto.js';

export interface Zip321RequestParams {
  address: string;
  zatoshi: bigint;
  memo: string;
  /** Optional UI label (NOTE per SPEC G19: wallets treat deadline hints in labels as informational only). */
  label?: string;
  message?: string;
}

export interface ParsedZip321Request {
  address: string;
  amountZec: string;
  zatoshi: bigint;
  memo?: string;
  label?: string;
  message?: string;
}

function toBase64UrlNoPad(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  const b64 = typeof Buffer !== 'undefined' ? Buffer.from(bytes).toString('base64') : btoa(binary);
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64UrlNoPad(b64url: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(b64url)) {
    throw new Error('Invalid base64url characters in ZIP 321 memo');
  }
  const padLen = (4 - (b64url.length % 4)) % 4;
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  if (typeof Buffer !== 'undefined') {
    return Uint8Array.from(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Builds a ZIP 321 payment request URI (`zcash:<ua>?amount=...&memo=<base64url>`).
 * Used as the universal fallback when NoirWallet is unavailable (SPEC §8).
 */
export function buildZip321Uri(params: Zip321RequestParams): string {
  if (!params.address || params.address.trim().length === 0) {
    throw new Error('ZIP 321 address is required');
  }
  if (!/^[A-Za-z0-9]+$/.test(params.address)) {
    throw new Error('ZIP 321 address contains disallowed characters');
  }
  const amountZec = formatZatoshiAsZec(params.zatoshi);
  const memoBytes = new TextEncoder().encode(params.memo);
  if (memoBytes.length > MAX_MEMO_BYTES) {
    throw new Error(`ZIP 321 memo exceeds ${MAX_MEMO_BYTES} bytes`);
  }

  const parts: string[] = [`amount=${amountZec}`, `memo=${toBase64UrlNoPad(memoBytes)}`];
  if (params.label) parts.push(`label=${encodeURIComponent(params.label)}`);
  if (params.message) parts.push(`message=${encodeURIComponent(params.message)}`);
  return `zcash:${params.address}?${parts.join('&')}`;
}

export function parseZip321Uri(uri: string): ParsedZip321Request {
  if (!uri.startsWith('zcash:')) {
    throw new Error('ZIP 321 URI must start with "zcash:"');
  }
  const rest = uri.slice('zcash:'.length);
  const qIdx = rest.indexOf('?');
  if (qIdx <= 0) throw new Error('ZIP 321 URI must include address and query parameters');
  const address = rest.slice(0, qIdx);
  const query = rest.slice(qIdx + 1);

  const kv = new Map<string, string>();
  for (const pair of query.split('&')) {
    const eq = pair.indexOf('=');
    if (eq <= 0) throw new Error(`Malformed ZIP 321 query param: ${pair}`);
    const k = pair.slice(0, eq);
    const v = pair.slice(eq + 1);
    if (kv.has(k)) throw new Error(`Duplicate ZIP 321 parameter: ${k}`);
    kv.set(k, v);
  }

  const amountZec = kv.get('amount');
  if (!amountZec) throw new Error('ZIP 321 URI missing amount');
  const zatoshi = parseZecToZatoshi(amountZec);

  const result: ParsedZip321Request = { address, amountZec, zatoshi };
  const memoB64 = kv.get('memo');
  if (memoB64 !== undefined) {
    const memoBytes = fromBase64UrlNoPad(memoB64);
    if (memoBytes.length > MAX_MEMO_BYTES) throw new Error('ZIP 321 memo exceeds 512 bytes');
    result.memo = new TextDecoder('utf-8', { fatal: true }).decode(memoBytes);
  }
  const label = kv.get('label');
  if (label !== undefined) {
    try {
      result.label = decodeURIComponent(label);
    } catch {
      throw new Error('Invalid percent-encoding in ZIP 321 label parameter');
    }
  }
  const message = kv.get('message');
  if (message !== undefined) {
    try {
      result.message = decodeURIComponent(message);
    } catch {
      throw new Error('Invalid percent-encoding in ZIP 321 message parameter');
    }
  }
  return result;
}
