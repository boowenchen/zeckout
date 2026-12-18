# Zeckout Core Contracts, SDK, NoirWallet Adapter & Watcher Verification Report

Date: 2026-12-18 (updated post-Gate-4 hardening)  
Scope: `zeckout/contracts/`, `zeckout/packages/sdk/`, `zeckout/services/watcher/`  
Spec alignment: `docs/SPEC.md` (v1.0), `THREAT-MODEL.md` (v1.0), & `docs/REDTEAM-REPORT.md`

---

## 1. Deliverables Summary

| Component | Path | Key Capabilities Verified |
|---|---|---|
| BSC Escrow & Verifiers | `contracts/src/ZeckoutOrders.sol`, `IZeckoutOrders.sol`, `ZcashPaymentVerifier.sol`, `ZcashMaskedPaymentVerifier.sol`, `ZcashFinalityGate.sol` | `orderId = keccak256(abi.encode(opener, openNonce))`, `paymentRef = keccak256(abi.encode(chainId, address(this), orderId))`; BEP-20 (exact transfer, rejects fee-on-transfer), Native BNB, ERC-721 (incl. tokenId 0); 3 modes (`PayerEnforceable`, `OpenerTrusted`, `ProofOnly`); EIP-712 `releaseWithSig`; dual plain (v1) & masked (v2) Seam verifiers; `prove -> Pending -> finalize/finalizeTo` with `stallGrace` & `drop` reopen; `refund/refundTo`; single `_settle` choke point; return-bomb-safe `notify`; immutable / no owner / no upgrade; zero Zcash txid/address/viewing-key on-chain. |
| BSC Testnet Deploy Script | `contracts/script/DeployZeckout.s.sol` | Dry-run verified on live BSC Testnet fork (chainId 97); deploys `ZcashPaymentVerifier`, `ZcashMaskedPaymentVerifier`, and `ZeckoutOrders` pinned to NU8 branch `0x42E13092`. Never broadcasted to live chain. |
| TypeScript SDK + NoirWallet Adapter | `packages/sdk/src/` | Real `@rhea-finance/zcash-wallet-adapter@0.2.12` (`NoirZcashWalletAdapter` headless `/noir-wallet` & `/core` exports, `connect`, `signAndSendTransaction({ to, amount, memo, fundingSource: 'shielded' })`); ZIP 316 Bech32m + F4Jumble Orchard-only UA (G11) & UIVK parser; ZIP 321 URI fallback (G19); Seam `masked.rs`-compatible 64-bit integer amount masking; full SPEC §3 A3 pre-checkout gate hard-locking Pay on commitment/UIVK/chain/contract/deadline/relay/mask/memo mismatches. |
| Watcher & Keeper Service | `services/watcher/src/` | Compact block Ironwood scan (field 9, NU8 branch `0x42E13092`, v6/v7 per Day-1 `research/day1/` measurements); `seam1:<64 lowercase hex>` memo parser; single-note amount check; non-Ironwood-only -> `manual_review`; native BSC relay inclusion + `minWork` + deadline check (defeats lying lightwalletd, TM A15); at-most-once EIP-712 `Release` signing; separated `ZeckoutKeeper` submitter (SPEC §9 G15); strict log redaction (zero plaintext UIVK/keys/UAs); Day-1 read-only testnet config (`testnet.zec.rocks:443`, BSC testnet RPC). |

---

## 2. Foundry Contract Verification

Toolchain: `forge 1.8.6`, `solc 0.8.28`, EVM `cancun`, `optimizer_runs = 200`.

### 2.1 Unit, Adversarial, Cross-Stack Parity & Invariant Tests

Command: `forge test --no-match-path "test/*Fork*.t.sol" -vv` (in `zeckout/contracts`)

- **`ZeckoutOrdersTest` (`test/ZeckoutOrders.t.sol`)**: **23/23 PASS**
  - Constructor validation (zero verifier, zero minWork, zero/oversized windows, `MIN_STALL_GRACE = 24 hours` floor via `StallGraceTooShort`, mismatched masked verifier relay)
  - Multi-asset custody (`Erc20`, `Native`, `Erc721` incl. `tokenId == 0`), `orderId` / `paymentRef` binding, duplicate `openNonce` revert (G01 / A8), fee-on-transfer refusal (G07 / A16)
  - Plain zatoshi range `1..2.1e15` & masked `uint64` full range (`0`..`type(uint64).max`)
  - All 3 modes:
    - `ProofOnly`: blocks both direct `opener` `release()` AND cryptographically valid `releaseWithSig()`; settles via `prove -> finalize` as `PaymentProven`
    - `OpenerTrusted`: blocks `prove()` (`ProofNotAllowed`); settles via `release` / `releaseWithSig` as `ReceiverReleased`
    - `PayerEnforceable`: supports release while `Open` OR ZK proof -> `Pending` -> `finalize`/`finalizeTo`; once `Pending`, both `release()` and `releaseWithSig()` revert `SettlementIsPending` (`ZK-RT-05`) so `PaymentProven` receipts and `finalizeTo` redirections cannot be preempted
  - Gate 4 security regressions: `test_zkRt04_stallGraceFloorAndBestChainFinalityGate` (24h `MIN_STALL_GRACE` + explicit `ZcashFinalityGate.AnchorNotInBestChain`), `test_zkRt05_pendingBlocksOpenerReleaseAndReleaseWithSig`, and `test_zkRt11_notifyUnderGasGriefingReverts` (`InsufficientGasForNotify`)
  - EIP-712 `releaseWithSig` adversarial suite (A3 / A14): forged signer, opener key != releaseKey, cross-order replay, tampered `validUntil`, expired signature, cross-deployment replay, cross-chain (`chainId = 97` vs `31337`) replay, same-order replay, unset `releaseKey`, releaseKey cannot call `refundTo`
  - ZK proof path (uses clearly marked `MockRiscZeroVerifier` & `MockHeaderRelay` for state-machine unit testing): plain overpayment accepted / underpayment rejected; masked exact `M` enforced (`M+1` / `M-1` revert); wrong `paymentRef`, wrong `receiverCommitment`, anchor header time > `deadline` (A9), `anchorWork < minWork`, closed proof window all revert
  - Liveness & reorg recovery: `stallGrace` (>= 24h) unblocks finalize when relay stalls while anchor stays on best chain and final (G09 / A18 / `ZK-RT-04`); `drop` on reorg reopens `proveGrace` window and allows re-prove; `refund` blocked while pending (`SettlementIsPending`) or stale (`SettlementIsStale`, A5); `finalizeTo` & `refundTo` recover reverting recipients
  - Notify & reentrancy (A16 / A20 / `ZK-RT-11`): normal notify, under-gas caller guard (`InsufficientGasForNotify`), reverting notify (`NotifyFailed`), 64 KB return-bomb notify (`NotifyFailed`, no OOG), reentrant native/notify/ERC-721 attacker blocked (`reentrySucceeded == false`)
  - **Cross-stack cryptographic parity (`test_crossStackParity_tsWatcherSignatureSettlesOnChain`)**: exact `orderId`, `paymentRef`, EIP-712 digest, and EIP-712 signature generated by `@zeckout/sdk` + `@zeckout/watcher` on `chainId = 97` verified and settled directly on-chain!

- **`ZeckoutOrdersInvariantTest` (`test/ZeckoutOrders.invariant.t.sol`)**: **4/4 Invariants PASS** (1 Foundry invariant suite entry; 64 runs × 32 depth = **2,048 randomized calls**, 0 handler reverts)
  - Total local Foundry tests: **27/27 PASS** across 24 Foundry entries (23 unit & Gate 4 regression tests + 4 stateful invariants); **31/31 PASS** total including the 4 live BSC Testnet fork tests below.
  - `invariant_assetConservation` (exact ERC-20, Native BNB, and ERC-721 custody conservation)
  - `invariant_modeEnforcement` (`ProofOnly` never `ReceiverReleased`; `OpenerTrusted` never `Pending`/`PaymentProven`)
  - `invariant_pendingCoherence` (`status == Pending` iff `pending.anchor != 0`)
  - `invariant_singleTerminalState` (terminal status & `settlementKind` immutable; `Settled` and `Refunded` mutually exclusive)

- **Gas measurements (`ZeckoutOrders`)**:
  - Deployment size: `17,901 bytes` (deployment gas `3,461,609`)
  - `open`: avg `233,790` (median `245,940`, target ≈ 230k)
  - `releaseWithSig`: avg `48,954` (max `106,543`, target ≈ 90k)
  - `finalize`: avg `40,391` (max `103,268`, target ≈ 100k)
  - `ZcashPaymentVerifier` / `ZcashMaskedPaymentVerifier`: `3,817 bytes` each (`593,758` deploy gas)

### 2.2 Live BSC Testnet Fork Tests (`BscTestnetForkTest`)

Command: `forge test --match-contract BscTestnetForkTest --fork-url https://data-seed-prebsc-1-s1.bnbchain.org:8545 -vv`

- **4/4 PASS** on live BSC Testnet fork (`chainId = 97`):
  1. `test_bscFork_blake2bPrecompileVector5` — EIP-152 BLAKE2b F (`0x09`) matches test vector 5 (`4,398 gas`)
  2. `test_bscFork_realRiscZeroGroth16Verifier` — Official RISC Zero 3.0.0 Groth16 verifier runtime bytecode verifies Seam's real Zcash testnet Groth16 payment seal on BSC testnet BN254 precompiles and reverts on tampered journal and tampered `imageId`
  3. `test_bscFork_realZcashPaymentVerifierEndToEnd` — Real `ZcashPaymentVerifier` wired to the etched RISC Zero 3.0.0 verifier verifies the real Seam journal & seal (`verify` max `237,811 gas`, decoded `zatoshi = 1_000_000`, `anchorWork = 423_543_202`)
  4. `test_bscFork_deployScriptDryRun` — `DeployZeckout.s.sol` dry-run deploys `ZcashPaymentVerifier`, `ZcashMaskedPaymentVerifier`, and `ZeckoutOrders` cleanly on the BSC Testnet fork (NU8 branch `0x42E13092` enabled)

### 2.3 Substantive Mutation Testing (`contracts/scripts/run-mutations.py`)

Command: `python contracts/scripts/run-mutations.py`  
Result: **5/5 KILLED (100% kill rate)**; original `src/ZeckoutOrders.sol` SHA-256 (`76258539b324861d6bf9489a8830896eef7b5b6e7e137c29a087e47c7fc7e8c5`) verified restored.

| Mutation ID | Broken Invariant | Status | Caught By |
|---|---|---|---|
| `M1_PROOF_ONLY_RELEASE_BYPASS` | Remove `ProofOnly` check in `releaseWithSig` | KILLED | `test_mode_proofOnlyBlocksOpenerReleaseAndReleaseWithSig` + `invariant_modeEnforcement` |
| `M2_EIP712_EXPIRY_BYPASS` | Remove `validUntil` expiry check in `releaseWithSig` | KILLED | `test_releaseWithSig_adversarialSuite` |
| `M3_MASKED_AMOUNT_EXACT_BYPASS` | Relax `maskedAmount !=` to `<` in `prove` | KILLED | `test_prove_masked_exactMatchRequired` |
| `M4_ANCHOR_DEADLINE_BYPASS` | Remove `anchorTime > o.deadline` check in `prove` | KILLED | `test_prove_rejectsWrongRef_WrongReceiver_LateAnchor_LowWork_ClosedWindow` |
| `M5_PENDING_REFUND_BYPASS` | Allow `refund` while order is `Pending` | KILLED | `test_drop_onReorgReopensGraceWindowAndAllowsReProve` + `invariant_pendingCoherence` |

### 2.4 Slither Static Analysis

Command: `slither . --filter-paths "lib/|test/|script/"` (Slither `0.11.6`, 30 contracts, 102 detectors)  
Result: **0 genuine vulnerabilities** (15 informational/low/false-positive items audited):
- `arbitrary-send-eth` (`_transferAsset`): recipient is strictly `o.payee`, `o.opener`, or `finalizeTo`/`refundTo` guarded by `NotPayee`/`NotOpener`, `nonReentrant`, and CEI terminal state write.
- `incorrect-equality` (`_finalize`): enum & `bytes32(0)` check, not balance equality.
- `uninitialized-local` (`ZcashPaymentVerifier` / `ZcashMaskedPaymentVerifier` `uint32[4] memory b`): Solidity zero-initializes memory arrays; `0` is explicitly disallowed as a branch ID.
- `unused-return`: intentional tuple destructuring of `ECDSA.tryRecover` and `relay.bestChainTip()`.
- `timestamp`: intentional deadline/grace windows (minutes/hours/days vs 15s validator drift).
- `assembly`: 3-line bounded-gas zero-returndata-copy call for `notify` preventing return-bomb griefing.
- `low-level-calls`: standard `to.call{value: amount}("")` for native BNB transfer.

---

## 3. TypeScript SDK (`@zeckout/sdk`) & Watcher (`@zeckout/watcher`) Verification

Toolchain: `node v24.22.1`, `npm 11.19.1`, `typescript 5.8.2` (strict mode: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), `vitest 3.2.7`, `@rhea-finance/zcash-wallet-adapter@0.2.12`.

- **Typecheck (`npm run typecheck`)**:
  - `@zeckout/sdk`: `tsc -p tsconfig.json --noEmit` — **0 errors**
  - `@zeckout/watcher`: `tsc -p tsconfig.json --noEmit` — **0 errors**
- **SDK Unit & Adversarial Tests (`packages/sdk/test/sdk.test.ts`)**: **18/18 PASS**
  - Seam `masked.rs` 64-bit modular masking parity (`M = (Z + R) mod 2^64`, `R = u64_be(keccak256("seam/amount-mask/v1" || salt32 || paymentRef)[0..8])`)
  - Exact 64-bit integer zatoshi <-> ZEC string formatting (no float precision loss)
  - `seam1:<64 lowercase hex>` memo formatting & strict parser (rejects uppercase, wrong prefix, >512 bytes)
  - Strict ZIP 316 F4Jumble + Bech32m ascending typecodes, Orchard-only UA (G11) & Orchard-only UIVK decoding (`ZK-RT-09`)
  - Hardened ZIP 321 URI round-trip with address injection block & clean percent-decoding error handling (`ZK-RT-09`)
  - Fail-closed pre-checkout verifier (`ZK-RT-02`): `bscOpenFinalized` defaults `false`, mandatory `uivkDeriver` with `diversifier11`, mandatory finite `relayHealth` reconciled against `nowSeconds - tipTime`, `payload.zcashNetwork` check, immutable `verifiedSnapshot` (`ZK-RT-03`)
  - Real `NoirZcashWalletAdapter` integration (`connect`, `signAndSendTransaction({ to, amount, memo, fundingSource: 'shielded' })`), payload digest binding, live wall-clock expiry check, network mismatch rejection
- **Watcher & Keeper Tests (`services/watcher/test/watcher.test.ts`)**: **6/6 PASS**
  - Day-1 read-only testnet config (`testnet.zec.rocks:443`, `chainId = 97`, `NU8_BRANCH_ID = 0x42e13092`)
  - Day-1 NU8 v6/v7 Ironwood compact-hit scan -> full note decrypt -> `receiverCommitment` check + double-SHA256 Merkle inclusion + ZIP 244/248 `blockCommitments` verification (`ZK-RT-01`) -> at-most-once EIP-712 `Release` signing -> `ZeckoutKeeper` handoff (`paymentRef` check + dedup + expiry rejection)
  - Lying lightwalletd defense (TM A15 / G04 / `ZK-RT-01`): rejects forged canonical `blockHash`, invalid Merkle root, mismatched `blockCommitments`, forged `receiver43`, `hit`/`note` mismatch, not in best chain, low work, or late header
  - Durable atomic `FileWatcherStateStore`, live finalized on-chain status check, expired-signature recovery while `Open`, per-order `pollOnce()` fault isolation (`ZK-RT-06`)
  - Strict allowlist + JSON-safe / snake_case / legacy & regtest Zcash key redaction (`ZK-RT-07`)
