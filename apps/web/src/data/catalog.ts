import {
  bytesEqual,
  computeMaskedAmount,
  computeOrderId,
  computePaymentRef,
  computeReceiverCommitment,
  deriveAccountIndex,
  encodeOrchardOnlyUa,
  encodeOrchardOnlyUivk,
  encodeZip316,
  extractOrchardIvk64,
  formatPaymentMemo,
  formatZatoshiAsZec,
  type Address,
  type Bytes32,
  type CheckoutPayload,
  type OnChainOrder,
  type OrderMode,
  type RelayHealth,
  type UivkReceiverDeriver,
  type ZcashNetwork,
} from '@zeckout/sdk';

export const BSC_TESTNET_CHAIN_ID = 97;
export const ZECKOUT_ORDERS_TESTNET: Address = '0xE13F97DF5Ad1F5E214286595b6F5C6008F8589eF';
export const SELLER_OPENER_ADDRESS: Address = '0x1111000000000000000000000000000000005e11';
export const SELLER_RELEASE_KEY: Address = '0x555500000000000000000000000000000000e12e';
export const DEMO_PAYEE_ADDRESS: Address = '0x222200000000000000000000000000000000b07e';
export const TEST_USDC_ADDRESS: Address = '0x33330000000000000000000000000000000000dC';
export const TEST_ACCESS_NFT_ADDRESS: Address = '0x7210000000000000000000000000000000000721';
export const ZERO_ADDRESS: Address = '0x0000000000000000000000000000000000000000';
export const DAY1_NU8_FAUCET_TXID =
  '8f71f63e6cb9dcef7d7c93e66d4c192fca2ba3391e2a995daea4ede27bd63a49';

export type TamperScenario =
  | 'honest'
  | 'tamper-uivk'
  | 'tamper-commitment'
  | 'tamper-mask'
  | 'multi-receiver-ua'
  | 'stale-relay';

export interface StoreProduct {
  id: string;
  sku: string;
  category: string;
  title: string;
  subtitle: string;
  bscAssetLabel: string;
  bscDeliverySpec: string;
  zecPriceDisplay: string;
  defaultMode: OrderMode;
  masked: boolean;
  zatoshi: bigint;
  assetKind: OnChainOrder['assetKind'];
  asset: Address;
  amountOrTokenId: bigint;
  openNonce: Bytes32;
  saltHex: Bytes32;
  receiverSeed: number;
  uivkSeed: number;
  memoTag: string;
  highlights: readonly string[];
}

export interface OrderBundle {
  product: StoreProduct;
  payload: CheckoutPayload;
  onChain: OnChainOrder;
  receiver43: Uint8Array;
  uivkDeriver: UivkReceiverDeriver;
  relayHealth: RelayHealth;
  accountIndex: number;
  nowSeconds: number;
}

export const STORE_PRODUCTS: readonly StoreProduct[] = [
  {
    id: 'bep20-quota',
    sku: 'ZK-BEP20-01',
    category: 'BEP-20 ESCROW',
    title: 'RPC & Prover API Quota Pack',
    subtitle: '250 tUSDC escrowed on BSC Testnet. Settled privately with masked ZEC amount.',
    bscAssetLabel: '250 tUSDC',
    bscDeliverySpec: 'BEP-20 exact-transfer escrow (fee-on-transfer rejected)',
    zecPriceDisplay: '0.125 TAZ',
    defaultMode: 'PayerEnforceable',
    masked: true,
    zatoshi: 12_500_000n,
    assetKind: 'Erc20',
    asset: TEST_USDC_ADDRESS,
    amountOrTokenId: 250_000_000_000_000_000_000n,
    openNonce: ('0x' + 'a1'.repeat(32)) as Bytes32,
    saltHex: ('0x' + 'c1'.repeat(32)) as Bytes32,
    receiverSeed: 17,
    uivkSeed: 73,
    memoTag: 'api-quota-250',
    highlights: [
      'Masked amount M = (Z + R) mod 2^64 hides ZEC price on BSC',
      'Matches Day-1 NU8 Ironwood testnet amount (0.125 TAZ)',
      'Fast EIP-712 release OR permissionless Groth16 proof',
    ],
  },
  {
    id: 'native-bnb-pass',
    sku: 'ZK-BNB-02',
    category: 'NATIVE BNB · PROOF-ONLY',
    title: 'Validator Relay Gas Credential',
    subtitle: '0.05 tBNB escrowed natively in ProofOnly mode — seller cannot release early.',
    bscAssetLabel: '0.05 tBNB',
    bscDeliverySpec: 'Native BNB custody with finalizeTo recovery path',
    zecPriceDisplay: '0.25 TAZ',
    defaultMode: 'ProofOnly',
    masked: false,
    zatoshi: 25_000_000n,
    assetKind: 'Native',
    asset: ZERO_ADDRESS,
    amountOrTokenId: 50_000_000_000_000_000n,
    openNonce: ('0x' + 'b2'.repeat(32)) as Bytes32,
    saltHex: ('0x' + 'd2'.repeat(32)) as Bytes32,
    receiverSeed: 43,
    uivkSeed: 111,
    memoTag: 'bnb-relay-pass',
    highlights: [
      'ProofOnly (releaseAllowed = false): settles strictly via Groth16',
      'Plain zatoshi journal v1 for public fixed-rate credentials',
      'Zero reliance on seller watcher or keeper uptime',
    ],
  },
  {
    id: 'erc721-access-key',
    sku: 'ZK-NFT-03',
    category: 'ERC-721 ACCESS PASS',
    title: 'Private Archive Node Key #0',
    subtitle: 'ERC-721 tokenId #0 escrowed directly on BSC Testnet without wrapped bridges.',
    bscAssetLabel: 'NFT #0',
    bscDeliverySpec: 'ERC-721 safeTransferFrom escrow (supports tokenId == 0)',
    zecPriceDisplay: '0.5 TAZ',
    defaultMode: 'PayerEnforceable',
    masked: true,
    zatoshi: 50_000_000n,
    assetKind: 'Erc721',
    asset: TEST_ACCESS_NFT_ADDRESS,
    amountOrTokenId: 0n,
    openNonce: ('0x' + 'e3'.repeat(32)) as Bytes32,
    saltHex: ('0x' + 'f3'.repeat(32)) as Bytes32,
    receiverSeed: 89,
    uivkSeed: 157,
    memoTag: 'node-key-0',
    highlights: [
      'Explicitly exercises ERC-721 tokenId == 0 custody invariant',
      'Fresh ZIP 32 per-order account index uint31(keccak256(orderId))',
      'Buyer receives per-order UIVK prior to sending shielded ZEC',
    ],
  },
];

function deterministicBytes(length: number, seed: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = (seed * 31 + i * 17 + ((i * i) & 0xff)) & 0xff;
  }
  return out;
}

/**
 * Demo test-vector UIVK deriver (ZK-RT-02):
 * Decodes the actual ZIP 316 Bech32m + F4Jumble Orchard IVK bytes and validates `diversifier11`
 * against the demo catalog vector. If a lying merchant substitutes ANY other UIVK bytes, this
 * derives a mismatched 43-byte receiver so `@zeckout/sdk` hard-locks Pay with `UIVK_RECEIVER_MISMATCH`.
 *
 * Production deployments plug in the Rust/WASM `orchard` Pallas curve implementation
 * (`pk_d = [ivk] * DiversifyHash(d)`) via the same `UivkReceiverDeriver` interface.
 */
export function createDemoOrchardVectorDeriver(
  expectedIvk64: Uint8Array,
  expectedReceiver43: Uint8Array,
): UivkReceiverDeriver {
  return {
    deriveOrchardReceiver43(
      uivk: string,
      expectedNetwork: ZcashNetwork,
      diversifier11: Uint8Array,
    ): Uint8Array {
      const decodedIvk64 = extractOrchardIvk64(uivk, expectedNetwork);
      if (diversifier11.length !== 11) {
        throw new Error(`Invalid Orchard diversifier length: expected 11, got ${diversifier11.length}`);
      }
      if (!bytesEqual(decodedIvk64, expectedIvk64)) {
        // Derive a deterministic distinct pk_d from the substituted UIVK bytes (fails commitment & UA match)
        const mismatched = new Uint8Array(43);
        mismatched.set(diversifier11, 0);
        for (let i = 0; i < 32; i++) {
          mismatched[11 + i] = ((decodedIvk64[i] ?? 0) ^ (decodedIvk64[32 + i] ?? 0) ^ 0xa5) & 0xff;
        }
        return mismatched;
      }
      const derived = new Uint8Array(43);
      derived.set(diversifier11, 0);
      derived.set(expectedReceiver43.subarray(11), 11);
      return derived;
    },
  };
}

export function buildOrderBundle(
  product: StoreProduct,
  options?: {
    modeOverride?: OrderMode;
    nowSeconds?: number;
    deadlineOffsetSeconds?: number;
    payee?: Address;
  },
): OrderBundle {
  const nowSeconds = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  const mode = options?.modeOverride ?? product.defaultMode;
  const payee = options?.payee ?? DEMO_PAYEE_ADDRESS;
  const deadline = BigInt(nowSeconds + (options?.deadlineOffsetSeconds ?? 3600));

  const orderId = computeOrderId(SELLER_OPENER_ADDRESS, product.openNonce);
  const paymentRef = computePaymentRef(BSC_TESTNET_CHAIN_ID, ZECKOUT_ORDERS_TESTNET, orderId);
  const receiver43 = deterministicBytes(43, product.receiverSeed);
  const ivk64 = deterministicBytes(64, product.uivkSeed);

  const receiverCommitment = computeReceiverCommitment(product.saltHex, receiver43);
  const zatoshiOrMask = product.masked
    ? computeMaskedAmount(product.zatoshi, product.saltHex, paymentRef)
    : product.zatoshi;

  const receiverUa = encodeOrchardOnlyUa('testnet', receiver43);
  const uivk = encodeOrchardOnlyUivk('testnet', ivk64);
  const memo = formatPaymentMemo(paymentRef, product.memoTag);
  const accountIndex = deriveAccountIndex(orderId);

  const onChain: OnChainOrder = {
    opener: SELLER_OPENER_ADDRESS,
    assetKind: product.assetKind,
    asset: product.asset,
    amountOrTokenId: product.amountOrTokenId,
    payee,
    receiverCommitment,
    masked: product.masked,
    zatoshiOrMask,
    deadline,
    droppedAt: 0n,
    releaseKey: mode === 'ProofOnly' ? ZERO_ADDRESS : SELLER_RELEASE_KEY,
    mode,
    notify: ZERO_ADDRESS,
    status: 'Open',
    settlementKind: 'None',
  };

  const payload: CheckoutPayload = {
    chainId: BSC_TESTNET_CHAIN_ID,
    contractAddress: ZECKOUT_ORDERS_TESTNET,
    orderId,
    openNonce: product.openNonce,
    opener: SELLER_OPENER_ADDRESS,
    payee,
    assetKind: product.assetKind,
    asset: product.asset,
    amountOrTokenId: product.amountOrTokenId,
    masked: product.masked,
    zatoshi: product.zatoshi,
    zatoshiOrMask,
    saltHex: product.saltHex,
    receiverUa,
    ...(mode === 'OpenerTrusted' ? {} : { uivk }),
    deadline,
    mode,
    memo,
    zcashNetwork: 'testnet',
  };

  const uivkDeriver = createDemoOrchardVectorDeriver(ivk64, receiver43);

  const relayHealth: RelayHealth = {
    tipHeight: 4_758_582n,
    tipTime: nowSeconds - 42,
    lagSeconds: 42,
    maxAllowedLagSeconds: 600,
  };

  return {
    product,
    payload,
    onChain,
    receiver43,
    uivkDeriver,
    relayHealth,
    accountIndex,
    nowSeconds,
  };
}

export function applyTamperScenario(bundle: OrderBundle, scenario: TamperScenario): OrderBundle {
  if (scenario === 'honest') {
    return bundle;
  }

  const nextPayload: CheckoutPayload = { ...bundle.payload };
  const nextOnChain: OnChainOrder = { ...bundle.onChain };
  let nextRelay: RelayHealth = { ...bundle.relayHealth };

  if (scenario === 'tamper-uivk') {
    // Lying merchant substitutes a syntactically valid ZIP 316 UIVK from a DIFFERENT account (TM A6 / ZK-RT-02)
    nextPayload.uivk = encodeOrchardOnlyUivk('testnet', deterministicBytes(64, 251));
  } else if (scenario === 'tamper-commitment') {
    // On-chain receiverCommitment does not match keccak256(salt32 || receiver43)
    nextOnChain.receiverCommitment = ('0x' + 'de'.repeat(32)) as Bytes32;
  } else if (scenario === 'tamper-mask') {
    // Lying merchant alters on-chain M or zatoshi by +1 (TM A7)
    nextOnChain.zatoshiOrMask = (nextOnChain.zatoshiOrMask + 1n) & ((1n << 64n) - 1n);
  } else if (scenario === 'multi-receiver-ua') {
    // Merchant injects a Sapling + Orchard multi-receiver UA violating SPEC G11
    nextPayload.receiverUa = encodeZip316('utest', [
      { typecode: 0x02, data: deterministicBytes(43, 5) },
      { typecode: 0x03, data: bundle.receiver43 },
    ]);
  } else if (scenario === 'stale-relay') {
    // Header relay lags past maxAllowedLagSeconds (SPEC G09)
    nextRelay = {
      ...bundle.relayHealth,
      lagSeconds: 1420,
      tipTime: bundle.nowSeconds - 1420,
    };
  }

  return {
    ...bundle,
    payload: nextPayload,
    onChain: nextOnChain,
    relayHealth: nextRelay,
  };
}

export function formatZecAmount(zatoshi: bigint): string {
  return `${formatZatoshiAsZec(zatoshi)} TAZ`;
}

export function truncateHex(value: string, lead = 10, tail = 6): string {
  if (value.length <= lead + tail + 3) return value;
  return `${value.slice(0, lead)}…${value.slice(-tail)}`;
}
