import rawVisibility from '../../../../visibility.json';
import rawEvidence from '../../../../evidence.json';
import rawBinancePegStats from '../../../../research/data/binance-peg-zec/stats.json';

export type VisibilityActor =
  | 'public'
  | 'counterparty'
  | 'watcher'
  | 'prover'
  | 'lightwalletd'
  | 'auditor';

export interface VisibilityFact {
  fact: string;
  visible_to: VisibilityActor[];
  granted_to?: VisibilityActor[];
  how: string;
}

export interface VisibilityMatrix {
  actors: VisibilityActor[];
  facts: VisibilityFact[];
}

export interface EvidenceRecord {
  kind: string;
  chain: string;
  ref: string;
  what: string;
  at: string;
}

export interface BinancePegStats {
  window: {
    first_block: number;
    last_block: number;
    first_ts_utc: string;
    last_ts_utc: string;
    blocks: number;
  };
  price_usd: number;
  transfers: {
    count: number;
    total_volume_zec: number;
    total_volume_usd: number;
    unique_senders: number;
    unique_receivers: number;
    unique_addresses: number;
    unique_tx: number;
  };
  daily_counts_utc: Record<string, number>;
  size_dist: {
    median_zec: number;
    p90_zec: number;
    p99_zec: number;
    max_zec: number;
    median_usd: number;
    p90_usd: number;
    p99_usd: number;
    count_over_1000_usd: number;
    count_over_10000_usd: number;
  };
  dex_overlap: {
    verified_pancake_pools_in_top25: string[];
    wallets_trading_with_those_pools: number;
    share_of_all_addresses: number;
  };
  example_anonymized: {
    address_anon: string;
    zec_transfers_in_window: number;
    in: number;
    out: number;
    distinct_zec_counterparties: number;
    other_token_erc20_transfer_events_in_window: number;
    distinct_other_tokens: number;
    outgoing_txs_in_window_nonce_delta: number;
    balance_history: [string, 'in' | 'out', number, number, string][];
  };
  token: {
    address: string;
    symbol: string;
    total_supply_zec: number;
  };
}

export const visibilityData = rawVisibility as VisibilityMatrix;
export const evidenceData = rawEvidence as EvidenceRecord[];
export const binancePegStats = rawBinancePegStats as unknown as BinancePegStats;

export const MEASURED_BENCHMARKS = {
  bscGroth16VerifierGas: 237_811,
  bscGroth16EstimateGas: 256_483,
  bscBlake2bPrecompileGas: 4_398,
  openOrderAvgGas: 233_790,
  releaseWithSigAvgGas: 48_954,
  finalizeAvgGas: 40_391,
  foundryUnitTests: 23,
  foundryInvariantSuites: 1,
  foundryInvariantTests: 4,
  foundryLocalTests: 24,
  foundryInvariantCalls: 2_048,
  foundryBscForkTests: 4,
  foundryTotalTests: 28,
  mutationsKilled: 5,
  mutationsTotal: 5,
  slitherGenuineVulns: 0,
  sdkTests: 18,
  watcherTests: 8,
  nu8BranchId: '0x42E13092',
  day1FaucetTxid: '8f71f63e6cb9dcef7d7c93e66d4c192fca2ba3391e2a995daea4ede27bd63a49',
  day1FaucetHeight: 4_758_582,
  day1FaucetAmountTaz: '0.125 TAZ',
} as const;

export interface LiveContractDeployment {
  name: string;
  role: string;
  address: string;
  deployTx: string;
  verification: string;
  sourcifyUrl?: string;
}

export const LIVE_BSC_TESTNET_CONTRACTS: readonly LiveContractDeployment[] = [
  {
    name: 'ZeckoutOrders',
    role: 'Escrow & ZcashFinalityGate — OpenerTrusted release live on Chain-97; PayerEnforceable/ProofOnly ZK proof path Inactive on Chain-97 (pre-NU8 placeholder imageId + standalone v3.0.0 verifier; full PayerEnforceable verified in local Foundry/fork tests)',
    address: '0xE13F97DF5Ad1F5E214286595b6F5C6008F8589eF',
    deployTx: '0x6697ac7bb42614d1e985565e06dbd4d741ab540fc7fdc10132018f2d32649ac3',
    verification: 'Sourcify exact_match',
    sourcifyUrl: 'https://repo.sourcify.dev/97/0xE13F97DF5Ad1F5E214286595b6F5C6008F8589eF',
  },
  {
    name: 'ZcashPaymentVerifier',
    role: 'Inactive on Chain-97 — pins Seam pre-NU8 placeholder imageId (0x783f02ce…) while allowlisting NU8 0x42E13092; production requires Seam NU8 guest imageId + RISC Zero 3.1.0 VerifierRouter with emergency stop',
    address: '0x880f00A744724A1D98fE4c767F95fE2709Bb88eA',
    deployTx: '0x77d618ab87f856a1d6e2d3b098482b9750cd355e337eb430a31e1a6237f5bf71',
    verification: 'Sourcify exact_match',
    sourcifyUrl: 'https://repo.sourcify.dev/97/0x880f00A744724A1D98fE4c767F95fE2709Bb88eA',
  },
  {
    name: 'ZcashMaskedPaymentVerifier',
    role: 'Inactive on Chain-97 — pins risc0 3.1.0 placeholder imageId (0x482f76d7…) against standalone v3.0.0 selector 0x73c457ba; production requires Seam NU8 guest imageId + RISC Zero 3.1.0 VerifierRouter with emergency stop',
    address: '0x59e099aA68dED52b7037D3b283005347c37eB38f',
    deployTx: '0x738c77c14622d75ba31f7d007a3c6d16c5536abdb86834b8684e80e08f53cac6',
    verification: 'Sourcify exact_match',
    sourcifyUrl: 'https://repo.sourcify.dev/97/0x59e099aA68dED52b7037D3b283005347c37eB38f',
  },
  {
    name: 'ZcashHeaderRelay',
    role: 'Seam main HEAD (ce78b77, post-v0.2.0 Unreleased) Zcash Testnet PoW light client (tip 4,488,000)',
    address: '0x89e3bAEd5F17AFA360D4754a42326B240593bB2c',
    deployTx: '0x14467a47d2bd41fc11d27a4b34bebb4e8baa2604469b1733570ca1f484cb3750',
    verification: 'Sourcify exact_match',
    sourcifyUrl: 'https://repo.sourcify.dev/97/0x89e3bAEd5F17AFA360D4754a42326B240593bB2c',
  },
  {
    name: 'ZcashEquihash',
    role: 'Seam main HEAD (ce78b77, post-v0.2.0 Unreleased) Equihash (200, 9) verifier via BLAKE2b precompile 0x09',
    address: '0x40Fc1cEa4D06CC0a215E4F1BFa8e9dff1D7FE5B6',
    deployTx: '0x9e10038ee92a7f108bc9d83279aac775d03ff6b1bbcb54df2858d6df5388c6fb',
    verification: 'Sourcify exact_match',
    sourcifyUrl: 'https://repo.sourcify.dev/97/0x40Fc1cEa4D06CC0a215E4F1BFa8e9dff1D7FE5B6',
  },
  {
    name: 'RiscZeroGroth16Verifier',
    role: 'Standalone RISC Zero v3.0.0 runtime (selector 0x73c457ba, retired by 3.1.0 due to soundness fixes, no emergency-stop router; Inactive for Chain-97 NU8 proofs — mainnet/production requires 3.1.0 VerifierRouter)',
    address: '0xdDa3731b783ff912EBAe09b4De3210Cd6f166974',
    deployTx: '0xc97b47a6afa2792015fe1115353bbb9c473ec4d966d528476934c28c1d9dd203',
    verification: 'Bytecode match (5,313 bytes)',
  },
] as const;

export const LIVE_BSC_TESTNET_SMOKE_TXS = [
  {
    label: 'ZcashHeaderRelay.submitHeader (#4,488,000)',
    txHash: '0x455339c10e38d6df583d8cfbbef23e6aa6ee8dca36785fa161fa184f10717f82',
    detail: '658,920 gas · Equihash (200,9) + BLAKE2b 0x09 verified on Chain 97',
  },
  {
    label: 'ZeckoutOrders.open (0.0001 tBNB, masked)',
    txHash: '0x025ca9953786c42d2d1c63e06d45e0dc95bdc1517f0abbe5c918d157ea876d93',
    detail: '195,933 gas · Smoke order opened on Chain 97 (settled via release; ZK proof path Inactive on Chain-97)',
  },
  {
    label: 'ZeckoutOrders.release (ReceiverReleased)',
    txHash: '0xdc8d55ec60a37a3322d123656953952c95c28be324b9d0a4a29aac5b7a18ecb8',
    detail: '54,606 gas · Live OpenerTrusted release settled order & delivered 0.0001 tBNB to payee',
  },
] as const;

export const THREE_WAY_COMPARISON = [
  {
    dimension: 'Zcash txid written to BSC',
    binancePeg: 'N/A — transparent BEP-20 transfer log on BSC',
    centralOracle: 'Often logged or held by bridge custodian',
    zeckout: 'Zero — never written to BSC',
  },
  {
    dimension: 'Zcash address on BSC',
    binancePeg: 'Full 0x address + balance history public',
    centralOracle: 'Transparent deposit address or operator mapping',
    zeckout: 'Zero — only keccak256(salt32 || receiver43)',
  },
  {
    dimension: 'Viewing key exposure',
    binancePeg: 'Everything globally readable by default',
    centralOracle: 'Operator sees every customer deposit',
    zeckout: 'Zero on-chain; per-order UIVK isolated to 1 order',
  },
  {
    dimension: 'ZEC payment amount',
    binancePeg: 'Exact public ERC-20 value in every Transfer event',
    centralOracle: 'Visible to bridge + on-chain mint amount',
    zeckout: 'Masked M = (Z + R) mod 2^64 (uniform without salt)',
  },
  {
    dimension: 'If seller / operator vanishes',
    binancePeg: 'Custodial peg relies on Binance reserves',
    centralOracle: 'Buyer funds stuck — must trust operator to release',
    zeckout: 'Buyer self-proves via RISC Zero Groth16 + UIVK',
  },
  {
    dimension: 'Cross-token portfolio linkage',
    binancePeg: 'Exposed (e.g. 0xcec9…542e leaked 92 tokens / 224 txs)',
    centralOracle: 'Deposit address reuse links payer identity',
    zeckout: 'Shielded Ironwood spend hides payer Zcash history',
  },
] as const;
