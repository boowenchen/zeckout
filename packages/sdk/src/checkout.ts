import {
  bytesEqual,
  bytesToHex,
  computeCheckoutPayloadDigest,
  computeMaskedAmount,
  computeOrderId,
  computePaymentRef,
  computeReceiverCommitment,
  deriveAccountIndex,
  hexToBytesStrict,
  MAX_ZATOSHI,
  normalizeAddress,
  parsePaymentMemo,
} from './crypto.js';
import { extractOrchardIvk64, extractOrchardOnlyReceiver43 } from './zip316.js';
import type {
  Address,
  CheckoutCheckError,
  CheckoutPayload,
  CheckoutVerificationResult,
  OnChainOrder,
  RelayHealth,
  UivkReceiverDeriver,
  VerifiedCheckoutSnapshot,
  ZcashNetwork,
} from './types.js';

export interface VerifyCheckoutInput {
  payload: CheckoutPayload;
  onChain: OnChainOrder;
  expectedChainId: number;
  expectedContractAddress: Address;
  expectedZcashNetwork: ZcashNetwork;
  /** Current unix timestamp in seconds. Defaults to Math.floor(Date.now() / 1000). */
  nowSeconds?: number;
  /** Safety margin before on-chain deadline for Zcash block + anchor confirmation (SPEC G13). Default 600s. */
  deadlineSafetyMarginSeconds?: number;
  /**
   * Whether the BSC `open` transaction is finalized (SPEC §3 A3, TM A11, ZK-RT-02).
   * Fails CLOSED (`false`) by default — caller must explicitly verify BSC finality.
   */
  bscOpenFinalized?: boolean;
  /** Relay health — REQUIRED (fail-closed) for PayerEnforceable and ProofOnly modes (SPEC G09, TM A18, ZK-RT-02). */
  relayHealth?: RelayHealth;
  /**
   * Cryptographic UIVK -> 43-byte Orchard receiver deriver (e.g., WASM/Rust `orchard`).
   * REQUIRED (fail-closed) for PayerEnforceable and ProofOnly modes (TM A6, ZK-RT-02).
   */
  uivkDeriver?: UivkReceiverDeriver;
  /** Optional set of previously used ZIP 32 account indices for this opener (TM A21). */
  usedAccountIndices?: ReadonlySet<number>;
}

const DEFAULT_DEADLINE_SAFETY_MARGIN_SECONDS = 600;

/**
 * Buyer pre-checkout verification gate (SPEC §3 A3, hardened per Gate 3 ZK-RT-02 & ZK-RT-03).
 * Fails closed on unfinalized BSC `open`, missing/stale relay health, missing `uivkDeriver`,
 * mismatched Zcash network, non-Orchard-only UA (G11), UIVK -> receiver43 mismatch (G02/A6),
 * and on-chain `keccak256(salt32 || receiver43) != onChain.receiverCommitment`.
 *
 * Pay button MUST stay hard-locked unless `result.payEnabled === true`.
 */
export async function verifyCheckoutOrder(input: VerifyCheckoutInput): Promise<CheckoutVerificationResult> {
  const {
    payload,
    onChain,
    expectedChainId,
    expectedContractAddress,
    expectedZcashNetwork,
    nowSeconds = Math.floor(Date.now() / 1000),
    deadlineSafetyMarginSeconds = DEFAULT_DEADLINE_SAFETY_MARGIN_SECONDS,
    bscOpenFinalized = false,
    relayHealth,
    uivkDeriver,
    usedAccountIndices,
  } = input;

  const errors: CheckoutCheckError[] = [];
  const warnings: string[] = [];

  const normExpectedContract = normalizeAddress(expectedContractAddress);
  const normPayloadContract = normalizeAddress(payload.contractAddress);

  // 1. BSC finality & chain / contract / Zcash network identity (fail-closed)
  if (!bscOpenFinalized) {
    errors.push({ code: 'BSC_NOT_FINALIZED', message: 'BSC open() transaction is not finalized yet' });
  }
  if (payload.chainId !== expectedChainId) {
    errors.push({
      code: 'WRONG_CHAIN',
      message: `Chain ID mismatch: expected ${expectedChainId}, got ${payload.chainId}`,
    });
  }
  if (normPayloadContract !== normExpectedContract) {
    errors.push({
      code: 'WRONG_CONTRACT',
      message: `Contract address mismatch: expected ${normExpectedContract}, got ${normPayloadContract}`,
    });
  }
  if (payload.zcashNetwork !== expectedZcashNetwork) {
    errors.push({
      code: 'WRONG_ZCASH_NETWORK',
      message: `Zcash network mismatch: expected ${expectedZcashNetwork}, payload claims ${payload.zcashNetwork}`,
    });
  }

  // 2. Deterministic orderId & paymentRef
  const computedOrderId = computeOrderId(payload.opener, payload.openNonce);
  if (computedOrderId.toLowerCase() !== payload.orderId.toLowerCase()) {
    errors.push({
      code: 'ORDER_ID_MISMATCH',
      message: `orderId does not match keccak256(opener, openNonce)`,
    });
  }
  const computedPaymentRef = computePaymentRef(expectedChainId, normExpectedContract, payload.orderId);
  const accountIndex = deriveAccountIndex(payload.orderId);

  if (usedAccountIndices?.has(accountIndex)) {
    errors.push({
      code: 'ACCOUNT_INDEX_REUSED',
      message: `Per-order account index ${accountIndex} was already used by a previous order`,
    });
  }

  // 3. On-chain order state & field equality
  if (onChain.status !== 'Open') {
    errors.push({
      code: 'ORDER_NOT_OPEN',
      message: `On-chain order is not Open (status: ${onChain.status})`,
    });
  }
  if (normalizeAddress(onChain.opener) !== normalizeAddress(payload.opener)) {
    errors.push({ code: 'OPENER_MISMATCH', message: 'Opener address does not match on-chain order' });
  }
  if (normalizeAddress(onChain.payee) !== normalizeAddress(payload.payee)) {
    errors.push({ code: 'PAYEE_MISMATCH', message: 'Payee address does not match on-chain order' });
  }
  if (
    onChain.assetKind !== payload.assetKind ||
    normalizeAddress(onChain.asset) !== normalizeAddress(payload.asset)
  ) {
    errors.push({ code: 'ASSET_MISMATCH', message: 'Escrowed asset does not match on-chain order' });
  }
  if (onChain.amountOrTokenId !== payload.amountOrTokenId) {
    errors.push({
      code: 'AMOUNT_MISMATCH',
      message: `Escrowed amount/tokenId mismatch: expected ${onChain.amountOrTokenId}, got ${payload.amountOrTokenId}`,
    });
  }
  if (onChain.mode !== payload.mode) {
    errors.push({
      code: 'MODE_MISMATCH',
      message: `Settlement mode mismatch: on-chain is ${onChain.mode}, payload claims ${payload.mode}`,
    });
  }
  if (onChain.deadline !== payload.deadline) {
    errors.push({
      code: 'DEADLINE_MISMATCH',
      message: `Deadline mismatch: on-chain ${onChain.deadline}, payload ${payload.deadline}`,
    });
  }

  // 4. Deadline & safe latest pay time (SPEC G13)
  const deadlineSec = Number(onChain.deadline);
  const latestSafePayTime = deadlineSec - deadlineSafetyMarginSeconds;
  if (!Number.isFinite(nowSeconds) || nowSeconds >= deadlineSec) {
    errors.push({ code: 'ORDER_EXPIRED', message: `Order deadline (${deadlineSec}) has already passed` });
  } else if (nowSeconds > latestSafePayTime) {
    errors.push({
      code: 'PAST_SAFE_PAY_TIME',
      message: `Current time (${nowSeconds}) is past latest safe payment time (${latestSafePayTime})`,
    });
  }

  // 5. Fail-closed relay health for proof-capable modes (SPEC G09, TM A18, ZK-RT-02)
  if (onChain.mode !== 'OpenerTrusted') {
    if (!relayHealth) {
      errors.push({
        code: 'MISSING_RELAY_HEALTH',
        message: `Mode ${onChain.mode} requires live ZcashHeaderRelay health before enabling Pay`,
      });
    } else if (
      !Number.isFinite(relayHealth.lagSeconds) ||
      !Number.isFinite(relayHealth.maxAllowedLagSeconds) ||
      !Number.isFinite(relayHealth.tipTime) ||
      relayHealth.lagSeconds < 0 ||
      relayHealth.maxAllowedLagSeconds < 0
    ) {
      errors.push({
        code: 'INVALID_RELAY_HEALTH',
        message: 'Relay health metrics must be finite, non-negative numbers',
      });
    } else {
      const wallLag = Math.max(0, nowSeconds - relayHealth.tipTime);
      const effectiveLag = Math.max(relayHealth.lagSeconds, wallLag);
      if (effectiveLag > relayHealth.maxAllowedLagSeconds) {
        errors.push({
          code: 'RELAY_LAGGING',
          message: `Zcash header relay lag (${effectiveLag}s) exceeds maximum allowed (${relayHealth.maxAllowedLagSeconds}s)`,
        });
      }
    }
  }

  // 6. Memo binding check
  const parsedMemoRef = parsePaymentMemo(payload.memo);
  if (!parsedMemoRef) {
    errors.push({
      code: 'INVALID_MEMO',
      message: 'Memo must start with "seam1:" followed by 64 lowercase hex digits and be <= 512 UTF-8 bytes',
    });
  } else if (parsedMemoRef.toLowerCase() !== computedPaymentRef.toLowerCase()) {
    errors.push({
      code: 'MEMO_REF_MISMATCH',
      message: `Memo paymentRef (${parsedMemoRef}) does not match on-chain paymentRef (${computedPaymentRef})`,
    });
  }

  // 7. Salt, plain/masked ZEC amount validation (SPEC §5 G05, TM A7)
  let saltBytes: Uint8Array | undefined;
  try {
    saltBytes = hexToBytesStrict(payload.saltHex, 32, 'saltHex');
  } catch (err) {
    errors.push({ code: 'INVALID_SALT', message: (err as Error).message });
  }

  if (payload.zatoshi < 1n || payload.zatoshi > MAX_ZATOSHI) {
    errors.push({
      code: 'INVALID_ZATOSHI',
      message: `ZEC amount in zatoshi out of valid range [1, ${MAX_ZATOSHI}]: ${payload.zatoshi}`,
    });
  } else if (onChain.masked !== payload.masked) {
    errors.push({
      code: 'MASKED_AMOUNT_MISMATCH',
      message: `Masked flag mismatch: on-chain ${onChain.masked}, payload ${payload.masked}`,
    });
  } else if (!onChain.masked) {
    if (onChain.zatoshiOrMask !== payload.zatoshi || payload.zatoshiOrMask !== payload.zatoshi) {
      errors.push({
        code: 'AMOUNT_MISMATCH',
        message: `Plain zatoshi mismatch: on-chain ${onChain.zatoshiOrMask}, payload ${payload.zatoshi}`,
      });
    }
  } else if (saltBytes) {
    const expectedM = computeMaskedAmount(payload.zatoshi, saltBytes, computedPaymentRef);
    if (expectedM !== onChain.zatoshiOrMask || expectedM !== payload.zatoshiOrMask) {
      errors.push({
        code: 'MASKED_AMOUNT_MISMATCH',
        message: `Masked amount M mismatch: computed ${expectedM}, on-chain ${onChain.zatoshiOrMask}`,
      });
    }
  }

  // 8. Orchard-only UA + UIVK + receiverCommitment verification (SPEC §3 A3, G02, G11, TM A6, ZK-RT-02)
  let uaReceiver43: Uint8Array | undefined;
  try {
    uaReceiver43 = extractOrchardOnlyReceiver43(payload.receiverUa, expectedZcashNetwork);
  } catch (err) {
    const msg = (err as Error).message;
    const isNotOrchardOnly = msg.includes('Orchard-only') || msg.includes('not Orchard');
    errors.push({
      code: isNotOrchardOnly ? 'UA_NOT_ORCHARD_ONLY' : 'INVALID_UA',
      message: msg,
    });
  }

  let effectiveReceiver43: Uint8Array | undefined;

  if (onChain.mode !== 'OpenerTrusted') {
    if (!payload.uivk || payload.uivk.trim().length === 0) {
      errors.push({
        code: 'MISSING_UIVK',
        message: `Mode ${onChain.mode} requires the per-order UIVK before paying so the payer can self-prove`,
      });
    } else {
      try {
        extractOrchardIvk64(payload.uivk, expectedZcashNetwork);
        if (!uivkDeriver) {
          errors.push({
            code: 'MISSING_UIVK_DERIVER',
            message: `Mode ${onChain.mode} requires a cryptographic uivkDeriver to verify UIVK -> receiver43 derivation (fail-closed per TM A6)`,
          });
        } else if (uaReceiver43) {
          const diversifier11 = uaReceiver43.subarray(0, 11);
          const derived = await uivkDeriver.deriveOrchardReceiver43(
            payload.uivk,
            expectedZcashNetwork,
            diversifier11,
          );
          if (derived.length !== 43) {
            errors.push({
              code: 'INVALID_UIVK',
              message: `Derived Orchard receiver must be 43 bytes (got ${derived.length})`,
            });
          } else {
            effectiveReceiver43 = derived;
            if (!bytesEqual(derived, uaReceiver43)) {
              errors.push({
                code: 'UIVK_RECEIVER_MISMATCH',
                message: 'Receiver derived from UIVK does not match the checkout Unified Address',
              });
            }
          }
        }
      } catch (err) {
        errors.push({ code: 'INVALID_UIVK', message: (err as Error).message });
      }
    }
  } else {
    effectiveReceiver43 = uaReceiver43;
    warnings.push(
      'OpenerTrusted mode: settlement relies on the seller releasing the order (no on-chain ZK proof path). Payee must be an EOA or receiving-capable contract.',
    );
  }

  let computedCommitment: CheckoutVerificationResult['computedCommitment'];
  let derivedReceiver43Hex: CheckoutVerificationResult['derivedReceiver43Hex'];

  if (effectiveReceiver43 && saltBytes) {
    derivedReceiver43Hex = bytesToHex(effectiveReceiver43);
    computedCommitment = computeReceiverCommitment(saltBytes, effectiveReceiver43);
    if (computedCommitment.toLowerCase() !== onChain.receiverCommitment.toLowerCase()) {
      errors.push({
        code: 'COMMITMENT_MISMATCH',
        message: `keccak256(salt32 || receiver43) (${computedCommitment}) != on-chain receiverCommitment (${onChain.receiverCommitment})`,
      });
    }
  }

  const ok = errors.length === 0;
  let verifiedSnapshot: Readonly<VerifiedCheckoutSnapshot> | undefined;
  if (ok) {
    verifiedSnapshot = Object.freeze({
      orderId: computedOrderId,
      paymentRef: computedPaymentRef,
      receiverUa: payload.receiverUa,
      zatoshi: payload.zatoshi,
      memo: payload.memo,
      zcashNetwork: payload.zcashNetwork,
      latestSafePayTime,
      payloadDigest: computeCheckoutPayloadDigest(payload),
    });
  }

  return {
    ok,
    payEnabled: ok,
    errors,
    warnings,
    mode: onChain.mode,
    computedOrderId,
    computedPaymentRef,
    ...(derivedReceiver43Hex ? { derivedReceiver43Hex } : {}),
    ...(computedCommitment ? { computedCommitment } : {}),
    latestSafePayTime,
    accountIndex,
    ...(verifiedSnapshot ? { verifiedSnapshot } : {}),
  };
}
