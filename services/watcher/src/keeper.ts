import { computePaymentRef, type Address, type Bytes32, type Hex } from '@zeckout/sdk';
import { verifyReleaseSignature } from './signer.js';
import type { SignedReleasePayload } from './types.js';

export interface ReleaseSubmitter {
  submitReleaseWithSig(params: {
    verifyingContract: Address;
    orderId: Bytes32;
    validUntil: bigint;
    signature: Hex;
  }): Promise<Hex>;
}

/**
 * Separated Keeper module (SPEC §9 G15, hardened per ZK-RT-06):
 * Holds ONLY a BSC gas submitter — zero UIVKs, zero release signing keys, zero Zcash spending keys.
 * Verifies expiry, canonical `paymentRef` binding, EIP-712 signature validity, and submission
 * deduplication locally before spending gas to call `releaseWithSig`.
 */
export class ZeckoutKeeper {
  private readonly submitter: ReleaseSubmitter;
  private readonly nowSeconds: () => number;
  private readonly submittedOrders = new Map<string, Hex>();

  constructor(submitter: ReleaseSubmitter, nowSeconds?: () => number) {
    this.submitter = submitter;
    this.nowSeconds = nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  }

  hasSubmitted(orderId: Bytes32): boolean {
    return this.submittedOrders.has(orderId.toLowerCase());
  }

  async submitVerifiedRelease(
    release: SignedReleasePayload,
    expectedReleaseKey: Address,
  ): Promise<{ txHash: Hex; deduplicated?: boolean }> {
    const key = release.orderId.toLowerCase();
    const existingTx = this.submittedOrders.get(key);
    if (existingTx) {
      return { txHash: existingTx, deduplicated: true };
    }

    const now = BigInt(this.nowSeconds());
    if (now > release.validUntil) {
      throw new Error(`Refusing to submit expired release signature (validUntil=${release.validUntil}, now=${now})`);
    }

    // ZK-RT-06: verify canonical paymentRef before spending BSC gas
    const expectedPaymentRef = computePaymentRef(
      release.chainId,
      release.verifyingContract,
      release.orderId,
    );
    if (release.paymentRef.toLowerCase() !== expectedPaymentRef.toLowerCase()) {
      throw new Error(
        `Refusing to submit release with mismatched paymentRef (got ${release.paymentRef}, expected ${expectedPaymentRef})`,
      );
    }

    const valid = await verifyReleaseSignature(release, expectedReleaseKey);
    if (!valid) {
      throw new Error('Refusing to submit invalid EIP-712 release signature');
    }

    const txHash = await this.submitter.submitReleaseWithSig({
      verifyingContract: release.verifyingContract,
      orderId: release.orderId,
      validUntil: release.validUntil,
      signature: release.signature,
    });
    this.submittedOrders.set(key, txHash);
    return { txHash };
  }
}
