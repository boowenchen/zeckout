import { blake2b } from '@noble/hashes/blake2b';
import { sha256 } from '@noble/hashes/sha256';
import { bytesEqual, bytesToHex, hexToBytesStrict, type Bytes32 } from '@zeckout/sdk';
import type {
  CompactBlockHit,
  DecryptedNote,
  MerkleProofStep,
  TransactionInclusionProof,
} from './types.js';

const BLOCK_COMMIT_PERSONALIZATION = new TextEncoder().encode('ZcashBlockCommit'); // 16 bytes (ZIP 244 / 248)
const TX_BINDING_PERSONALIZATION = new TextEncoder().encode('ZeckoutTxBindV01'); // 16 bytes (Gate-5 H3)
const TX_PAYLOAD_MAGIC = new TextEncoder().encode('ZECKOUT_RAW_TX_V1'); // 17 bytes
const MAX_UINT32 = 0xffff_ffff;
const MAX_UINT64 = (1n << 64n) - 1n;
const MAX_MEMO_BYTES = 512;
const ZERO_32 = new Uint8Array(32);

export interface BoundTxFields {
  txVersion: number;
  branchId: number;
  actionIndex: number;
  ironwoodOnly: boolean;
  valueZatoshi: bigint;
  memo: Uint8Array | string;
  receiver43: Uint8Array;
}

function writeU32Le(view: DataView, offset: number, value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > MAX_UINT32) {
    throw new Error(`${label} must be a uint32 (got ${value})`);
  }
  view.setUint32(offset, value, true);
}

/**
 * Encodes canonical raw-transaction payload bytes binding all payment-critical note fields
 * (`txVersion`, `branchId`, `actionIndex`, `ironwoodOnly`, `valueZatoshi`, `receiver43`, `memo`)
 * for deterministic txid binding verification in the TypeScript watcher (Gate-5 H3).
 */
export function encodeBoundRawTx(fields: BoundTxFields): Uint8Array {
  if (!(fields.receiver43 instanceof Uint8Array) || fields.receiver43.length !== 43) {
    throw new Error('receiver43 must be exactly 43 bytes');
  }
  if (fields.valueZatoshi < 0n || fields.valueZatoshi > MAX_UINT64) {
    throw new Error(`valueZatoshi must be a uint64 (got ${fields.valueZatoshi})`);
  }
  const memoBytes =
    typeof fields.memo === 'string' ? new TextEncoder().encode(fields.memo) : fields.memo;
  if (!(memoBytes instanceof Uint8Array) || memoBytes.length > MAX_MEMO_BYTES) {
    throw new Error(`memo must be at most ${MAX_MEMO_BYTES} bytes`);
  }

  const totalLen = TX_PAYLOAD_MAGIC.length + 4 + 4 + 4 + 1 + 8 + 43 + 4 + memoBytes.length;
  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);

  let offset = 0;
  out.set(TX_PAYLOAD_MAGIC, offset);
  offset += TX_PAYLOAD_MAGIC.length;

  writeU32Le(view, offset, fields.txVersion, 'txVersion');
  offset += 4;
  writeU32Le(view, offset, fields.branchId, 'branchId');
  offset += 4;
  writeU32Le(view, offset, fields.actionIndex, 'actionIndex');
  offset += 4;

  out[offset] = fields.ironwoodOnly ? 1 : 0;
  offset += 1;

  view.setBigUint64(offset, fields.valueZatoshi, true);
  offset += 8;

  out.set(fields.receiver43, offset);
  offset += 43;

  writeU32Le(view, offset, memoBytes.length, 'memoLength');
  offset += 4;

  out.set(memoBytes, offset);
  return out;
}

/**
 * Computes the deterministic 32-byte transaction binding digest over `rawTx`:
 *   BLAKE2b-256("ZeckoutTxBindV01", SHA-256(rawTx))
 */
export function computeBoundTxid(rawTx: Uint8Array): Bytes32 {
  if (!(rawTx instanceof Uint8Array) || rawTx.length === 0) {
    throw new Error('rawTx must be a non-empty Uint8Array');
  }
  const digest = blake2b(sha256(rawTx), {
    dkLen: 32,
    personalization: TX_BINDING_PERSONALIZATION,
  });
  return bytesToHex(digest) as Bytes32;
}

/**
 * Default strict built-in transaction-binding verifier (Gate-5 H3):
 * - Verifies `rawTx` is non-empty and matches the exact canonical encoding of
 *   `{txVersion, branchId, actionIndex, ironwoodOnly, valueZatoshi, memo, receiver43}` from `note`
 * - Verifies `hit` metadata (`txVersion`, `branchId`, `actionIndex`, `txid`) matches `note`
 * - Verifies `computeBoundTxid(rawTx)` equals `normalizeTxidToBytes32(hit.txid)`
 *
 * Any forged `{valueZatoshi, memo, receiver43}` paired with a real block txid + valid Merkle proof
 * is rejected. Production Rust deployments override this via `ZeckoutWatcherConfig.verifyTxBinding`
 * invoking `seam_payment::verify` (Orchard/Ironwood trial decryption + ZIP 244/248 txid digest).
 */
export function verifyDefaultTxBinding(
  rawTx: Uint8Array,
  hit: CompactBlockHit,
  note: DecryptedNote,
): boolean {
  try {
    if (!(rawTx instanceof Uint8Array) || rawTx.length === 0) return false;
    if (
      hit.txVersion !== note.txVersion ||
      hit.branchId !== note.branchId ||
      hit.actionIndex !== note.actionIndex
    ) {
      return false;
    }

    const expectedRawTx = encodeBoundRawTx({
      txVersion: note.txVersion,
      branchId: note.branchId,
      actionIndex: note.actionIndex,
      ironwoodOnly: note.ironwoodOnly,
      valueZatoshi: note.valueZatoshi,
      memo: note.memo,
      receiver43: note.receiver43,
    });
    if (!bytesEqual(rawTx, expectedRawTx)) return false;

    const computedTxid = hexToBytesStrict(computeBoundTxid(rawTx), 32, 'computedTxid');
    const hitTxid = hexToBytesStrict(normalizeTxidToBytes32(hit.txid), 32, 'hitTxid');
    const noteTxid = hexToBytesStrict(normalizeTxidToBytes32(note.txid), 32, 'noteTxid');
    return bytesEqual(computedTxid, hitTxid) && bytesEqual(computedTxid, noteTxid);
  } catch {
    return false;
  }
}

function doubleSha256(data: Uint8Array): Uint8Array {
  return sha256(sha256(data));
}

export function normalizeTxidToBytes32(txid: string): Bytes32 {
  const clean = txid.startsWith('0x') || txid.startsWith('0X') ? txid.slice(2) : txid;
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    throw new Error(`Invalid 32-byte txid hex: ${txid}`);
  }
  return `0x${clean.toLowerCase()}` as Bytes32;
}

/**
 * Computes the Zcash/Bitcoin double-SHA256 Merkle root from a transaction leaf hash
 * and its sibling authentication path.
 */
export function computeTxMerkleRoot(
  txidHash: Bytes32,
  branch: readonly MerkleProofStep[],
): Bytes32 {
  let current = hexToBytesStrict(txidHash, 32, 'txidHash');
  const pair = new Uint8Array(64);

  for (const step of branch) {
    const sibling = hexToBytesStrict(step.sibling, 32, 'merkleSibling');
    if (step.isRight) {
      pair.set(current, 0);
      pair.set(sibling, 32);
    } else {
      pair.set(sibling, 0);
      pair.set(current, 32);
    }
    current = doubleSha256(pair);
  }

  return bytesToHex(current) as Bytes32;
}

/**
 * Verifies a Zcash transaction Merkle inclusion proof against the canonical `header.merkleRoot`
 * read from the BSC `ZcashHeaderRelay` (ZK-RT-01).
 */
export function verifyTxMerkleRoot(
  txidHash: Bytes32,
  branch: readonly MerkleProofStep[],
  expectedMerkleRoot: Bytes32,
): boolean {
  try {
    const computed = hexToBytesStrict(computeTxMerkleRoot(txidHash, branch), 32, 'computedMerkleRoot');
    const expected = hexToBytesStrict(expectedMerkleRoot, 32, 'expectedMerkleRoot');
    return bytesEqual(computed, expected);
  } catch {
    return false;
  }
}

/**
 * Computes the ZIP 244 / 248 `hashBlockCommitments` digest:
 *   BLAKE2b-256("ZcashBlockCommit", historyRoot || authDataRoot || terminator)
 */
export function computeZcashBlockCommitments(
  historyRoot: Bytes32,
  authDataRoot: Bytes32,
  terminator?: Bytes32,
): Bytes32 {
  const hist = hexToBytesStrict(historyRoot, 32, 'historyRoot');
  const auth = hexToBytesStrict(authDataRoot, 32, 'authDataRoot');
  const term = terminator ? hexToBytesStrict(terminator, 32, 'terminator') : ZERO_32;

  const input = new Uint8Array(96);
  input.set(hist, 0);
  input.set(auth, 32);
  input.set(term, 64);

  const digest = blake2b(input, {
    dkLen: 32,
    personalization: BLOCK_COMMIT_PERSONALIZATION,
  });
  return bytesToHex(digest) as Bytes32;
}

/**
 * Verifies the ZIP 244 / 248 `blockCommitments` header commitment against the canonical
 * `header.blockCommitments` read from the BSC `ZcashHeaderRelay` (ZK-RT-01).
 */
export function verifyBlockCommitments(
  proof: TransactionInclusionProof,
  expectedBlockCommitments: Bytes32,
): boolean {
  try {
    const computed = hexToBytesStrict(
      computeZcashBlockCommitments(proof.historyRoot, proof.authDataRoot, proof.terminator),
      32,
      'computedBlockCommitments',
    );
    const expected = hexToBytesStrict(expectedBlockCommitments, 32, 'expectedBlockCommitments');
    return bytesEqual(computed, expected);
  } catch {
    return false;
  }
}
