import { verifyTypedData, hashTypedData } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  buildReleaseTypedData,
  type Address,
  type Bytes32,
  type Hex,
} from '@zeckout/sdk';
import type { SignedReleasePayload } from './types.js';

export interface ReleaseSigner {
  readonly address: Address;
  signRelease(params: {
    chainId: number;
    verifyingContract: Address;
    orderId: Bytes32;
    paymentRef: Bytes32;
    validUntil: bigint;
    verifiedBlockHeight: number;
  }): Promise<SignedReleasePayload>;
}

/**
 * Local hot release-key EIP-712 signer (holds ONLY the per-opener release key;
 * no BSC gas key and no Zcash spending key — SPEC §9 G15).
 */
export function createReleaseSigner(releasePrivateKey: Hex): ReleaseSigner {
  const account = privateKeyToAccount(releasePrivateKey);
  return {
    address: account.address as Address,
    async signRelease(params) {
      const typedData = buildReleaseTypedData({
        chainId: params.chainId,
        verifyingContract: params.verifyingContract,
        orderId: params.orderId,
        paymentRef: params.paymentRef,
        validUntil: params.validUntil,
      });
      const signature = await account.signTypedData(typedData);
      return {
        orderId: params.orderId,
        paymentRef: params.paymentRef,
        validUntil: params.validUntil,
        signature,
        signer: account.address as Address,
        chainId: params.chainId,
        verifyingContract: params.verifyingContract,
        verifiedBlockHeight: params.verifiedBlockHeight,
      };
    },
  };
}

export async function verifyReleaseSignature(
  payload: SignedReleasePayload,
  expectedReleaseKey: Address,
): Promise<boolean> {
  const typedData = buildReleaseTypedData({
    chainId: payload.chainId,
    verifyingContract: payload.verifyingContract,
    orderId: payload.orderId,
    paymentRef: payload.paymentRef,
    validUntil: payload.validUntil,
  });
  return verifyTypedData({
    ...typedData,
    address: expectedReleaseKey,
    signature: payload.signature,
  });
}

export function computeReleaseDigest(params: {
  chainId: number;
  verifyingContract: Address;
  orderId: Bytes32;
  paymentRef: Bytes32;
  validUntil: bigint;
}): Bytes32 {
  const typedData = buildReleaseTypedData(params);
  return hashTypedData(typedData);
}
