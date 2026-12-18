import type { Address, Bytes32 } from './types.js';

export const ZECKOUT_EIP712_DOMAIN_NAME = 'Zeckout';
export const ZECKOUT_EIP712_DOMAIN_VERSION = '1';

export const ZECKOUT_RELEASE_TYPES = {
  Release: [
    { name: 'orderId', type: 'bytes32' },
    { name: 'paymentRef', type: 'bytes32' },
    { name: 'validUntil', type: 'uint64' },
  ],
} as const;

export interface ReleaseTypedDataInput {
  chainId: number;
  verifyingContract: Address;
  orderId: Bytes32;
  paymentRef: Bytes32;
  validUntil: bigint;
}

export function buildReleaseTypedData(input: ReleaseTypedDataInput) {
  return {
    domain: {
      name: ZECKOUT_EIP712_DOMAIN_NAME,
      version: ZECKOUT_EIP712_DOMAIN_VERSION,
      chainId: input.chainId,
      verifyingContract: input.verifyingContract,
    },
    types: ZECKOUT_RELEASE_TYPES,
    primaryType: 'Release' as const,
    message: {
      orderId: input.orderId,
      paymentRef: input.paymentRef,
      validUntil: input.validUntil,
    },
  };
}

export const ZECKOUT_ORDERS_ABI = [
  {
    type: 'function',
    name: 'order',
    stateMutability: 'view',
    inputs: [{ name: 'orderId', type: 'bytes32' }],
    outputs: [
      {
        name: '',
        type: 'tuple',
        components: [
          { name: 'opener', type: 'address' },
          { name: 'assetKind', type: 'uint8' },
          { name: 'asset', type: 'address' },
          { name: 'amountOrTokenId', type: 'uint256' },
          { name: 'payee', type: 'address' },
          { name: 'receiverCommitment', type: 'bytes32' },
          { name: 'masked', type: 'bool' },
          { name: 'zatoshiOrMask', type: 'uint64' },
          { name: 'deadline', type: 'uint64' },
          { name: 'droppedAt', type: 'uint64' },
          { name: 'releaseKey', type: 'address' },
          { name: 'mode', type: 'uint8' },
          { name: 'notify', type: 'address' },
          { name: 'status', type: 'uint8' },
          { name: 'settlementKind', type: 'uint8' },
        ],
      },
    ],
  },
  {
    type: 'function',
    name: 'orderIdOf',
    stateMutability: 'pure',
    inputs: [
      { name: 'opener', type: 'address' },
      { name: 'openNonce', type: 'bytes32' },
    ],
    outputs: [{ name: '', type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'paymentRefOf',
    stateMutability: 'view',
    inputs: [{ name: 'orderId', type: 'bytes32' }],
    outputs: [{ name: '', type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'releaseWithSig',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'orderId', type: 'bytes32' },
      { name: 'validUntil', type: 'uint64' },
      { name: 'signature', type: 'bytes' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'prove',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'orderId', type: 'bytes32' },
      { name: 'journal', type: 'bytes' },
      { name: 'seal', type: 'bytes' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'finalize',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'orderId', type: 'bytes32' }],
    outputs: [],
  },
  {
    type: 'function',
    name: 'refund',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'orderId', type: 'bytes32' }],
    outputs: [],
  },
  {
    type: 'function',
    name: 'releaseDigest',
    stateMutability: 'view',
    inputs: [
      { name: 'orderId', type: 'bytes32' },
      { name: 'validUntil', type: 'uint64' },
    ],
    outputs: [{ name: '', type: 'bytes32' }],
  },
] as const;
