import {
  BSC_TESTNET_CHAIN_ID,
  DEFAULT_BSC_TESTNET_RPC,
  DEFAULT_TESTNET_LIGHTWALLETD,
  NU8_BRANCH_ID,
} from './types.js';

export interface TestnetReadOnlyConfig {
  lightwalletdEndpoint: string;
  bscRpcUrl: string;
  bscChainId: number;
  expectedBranchId: number;
  readOnly: true;
}

/**
 * Default read-only testnet configuration matching Day-1 verified endpoints
 * (`research/day1/lwd-check.log` & `research/day1/precompile_check.result.json`).
 * Never contains private keys, UIVKs, or spending keys.
 */
export function getTestnetReadOnlyConfig(
  env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {},
): TestnetReadOnlyConfig {
  return {
    lightwalletdEndpoint: env['ZECKOUT_LIGHTWALLETD_URL'] ?? DEFAULT_TESTNET_LIGHTWALLETD,
    bscRpcUrl: env['ZECKOUT_BSC_RPC_URL'] ?? DEFAULT_BSC_TESTNET_RPC,
    bscChainId: env['ZECKOUT_BSC_CHAIN_ID'] ? Number(env['ZECKOUT_BSC_CHAIN_ID']) : BSC_TESTNET_CHAIN_ID,
    expectedBranchId: NU8_BRANCH_ID,
    readOnly: true,
  };
}
