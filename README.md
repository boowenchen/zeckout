# Zeckout — Shielded ZEC Checkout for BNB Chain

**Track:** Shielded Labs × NoirWallet ("Bringing ZEC to BNB Chain") · BNB Chain Privacy Hackathon  
**Repository:** [https://github.com/boowenchen/zeckout](https://github.com/boowenchen/zeckout)  
**Live Site:** [https://zeckout.sidecoo.com](https://zeckout.sidecoo.com)  
**Demo Video (1:24):** [https://youtu.be/aGtz1IDqgYA](https://youtu.be/aGtz1IDqgYA) *(synthesized English narration)*  
**License:** [MIT](LICENSE) · **Status:** Testnets Only · Not Externally Audited

Zeckout lets any BNB Chain merchant accept **shielded ZEC** (via **NoirWallet** or any ZIP 321 shielded wallet) and deliver **BEP-20, native BNB, or ERC-721** assets directly on BSC — with **no bridge, no wrapped ZEC, and no custodian**.

---

## 1. Target Users & Problem Measured on BSC

### Who Uses Zeckout
- **BNB Chain merchants, API/RPC vendors, and NFT/pass issuers** who want to accept shielded ZEC without operating a centralized custodial bridge or exposing their ZEC treasury.
- **Zcash holders (NoirWallet & ZIP 321 wallets)** who want to purchase BSC assets or credentials without holding BNB gas or exposing their multi-token BSC portfolio through transparent Binance-Peg ZEC.

### Measured ZEC Leakage on BSC Today
Holding or paying with ZEC on BNB Chain today means **Binance-Peg ZEC** (`0x1ba42e5193dfa8b03d15dd1b86a3113bbbef8eeb`), a fully transparent BEP-20. Over an 11.1-day window (`2026-12-07` to `2026-12-18`, blocks `137,890,916–140,028,249`, full dataset in [`research/data/binance-peg-zec.md`](research/data/binance-peg-zec.md)):

| Measured Metric (11.1 Days, Public BSC Logs) | Value |
|---|---|
| Public Transfer events / transactions | **499,999** / **371,749** |
| Public ZEC volume exposed | **138,408 ZEC ≈ $89.5M** (63% of 220k total supply at $646.44) |
| Exposed BSC addresses | **6,778** (`1,811` / 26.7% trading directly with 6 verified PancakeSwap pools) |
| Transfers above $1,000 / $10,000 | **5,671** / **792** (max single transfer: 5,000 ZEC) |
| Single ordinary address (`0xcec9…542e`) | 53 ZEC transfers + **224 transfers across 92 other BEP-20 tokens** in 11 days |

---

## 2. Chains & Contract Addresses

Deployer (BSC Testnet, Chain 97): `0x75E18886E41C186D26588b65d7978Bd718302117` · Broadcast records in [`contracts/broadcast/`](contracts/broadcast/).

| Network | Contract / Component | Address | Explorer / Source Verification | Status |
|---|---|---|---|---|
| **BSC Mainnet (56)** | Binance-Peg ZEC (baseline leak measurement only — not deployed by Zeckout) | `0x1ba42e5193dfa8b03d15dd1b86a3113bbbef8eeb` | [BscScan](https://bscscan.com/token/0x1ba42e5193dfa8b03d15dd1b86a3113bbbef8eeb) (verified) | Third-party reference |
| **BSC Mainnet (56)** | Zeckout contracts | None — mainnet deployment out of scope | — | Out of scope (testnets only) |
| **BSC Testnet (97)** | `ZeckoutOrders` (inherits `ZcashFinalityGate`) | `0xE13F97DF5Ad1F5E214286595b6F5C6008F8589eF` | [BscScan Testnet](https://testnet.bscscan.com/address/0xE13F97DF5Ad1F5E214286595b6F5C6008F8589eF) · [Sourcify `exact_match`](https://repo.sourcify.dev/97/0xE13F97DF5Ad1F5E214286595b6F5C6008F8589eF) | **`OpenerTrusted` release live & active on Chain 97** ([deploy tx](https://testnet.bscscan.com/tx/0x6697ac7bb42614d1e985565e06dbd4d741ab540fc7fdc10132018f2d32649ac3); live [`open`](https://testnet.bscscan.com/tx/0x025ca9953786c42d2d1c63e06d45e0dc95bdc1517f0abbe5c918d157ea876d93) + [`release`](https://testnet.bscscan.com/tx/0xdc8d55ec60a37a3322d123656953952c95c28be324b9d0a4a29aac5b7a18ecb8) smoke verified); **`PayerEnforceable` / `ProofOnly` ZK proof path Inactive on Chain-97** (pre-NU8 placeholder `imageId` + standalone v3.0.0 verifier; full `PayerEnforceable` settlement verified in local Foundry/fork tests; mainnet/production requires Seam NU8 guest `imageId` + RISC Zero 3.1.0 `RiscZeroVerifierRouter` with emergency stop) |
| **BSC Testnet (97)** | `ZcashPaymentVerifier` (journal v1, allowlists NU8 `0x42E13092`, pins pre-NU8 `0x783f02ce…`) | `0x880f00A744724A1D98fE4c767F95fE2709Bb88eA` | [BscScan Testnet](https://testnet.bscscan.com/address/0x880f00A744724A1D98fE4c767F95fE2709Bb88eA) · [Sourcify `exact_match`](https://repo.sourcify.dev/97/0x880f00A744724A1D98fE4c767F95fE2709Bb88eA) | **Inactive on Chain-97** ([deploy tx](https://testnet.bscscan.com/tx/0x77d618ab87f856a1d6e2d3b098482b9750cd355e337eb430a31e1a6237f5bf71)) — pins Seam pre-NU8 placeholder `imageId` `0x783f02ce…` while allowlisting NU8 `0x42E13092`; requires Seam NU8 guest `imageId` + RISC Zero 3.1.0 `RiscZeroVerifierRouter` with emergency stop |
| **BSC Testnet (97)** | `ZcashMaskedPaymentVerifier` (journal v2, allowlists NU8 `0x42E13092`, pins risc0 3.1.0 `0x482f76d7…`) | `0x59e099aA68dED52b7037D3b283005347c37eB38f` | [BscScan Testnet](https://testnet.bscscan.com/address/0x59e099aA68dED52b7037D3b283005347c37eB38f) · [Sourcify `exact_match`](https://repo.sourcify.dev/97/0x59e099aA68dED52b7037D3b283005347c37eB38f) | **Inactive on Chain-97** ([deploy tx](https://testnet.bscscan.com/tx/0x738c77c14622d75ba31f7d007a3c6d16c5536abdb86834b8684e80e08f53cac6)) — pins risc0 3.1.0 `imageId` `0x482f76d7…` against standalone v3.0.0 verifier (`0x73c457ba`); requires Seam NU8 guest `imageId` + RISC Zero 3.1.0 `RiscZeroVerifierRouter` with emergency stop |
| **BSC Testnet (97)** | `ZcashHeaderRelay` (Seam `main` HEAD `ce78b77`, post-`v0.2.0` Unreleased, Zcash Testnet light client) | `0x89e3bAEd5F17AFA360D4754a42326B240593bB2c` | [BscScan Testnet](https://testnet.bscscan.com/address/0x89e3bAEd5F17AFA360D4754a42326B240593bB2c) · [Sourcify `exact_match`](https://repo.sourcify.dev/97/0x89e3bAEd5F17AFA360D4754a42326B240593bB2c) | Live on Chain 97 ([deploy tx](https://testnet.bscscan.com/tx/0x14467a47d2bd41fc11d27a4b34bebb4e8baa2604469b1733570ca1f484cb3750)); live Equihash (200,9) [`submitHeader` #4,488,000](https://testnet.bscscan.com/tx/0x455339c10e38d6df583d8cfbbef23e6aa6ee8dca36785fa161fa184f10717f82) (`658,920 gas`) |
| **BSC Testnet (97)** | `ZcashEquihash` (Seam `main` HEAD `ce78b77`, post-`v0.2.0` Unreleased, Equihash via `0x09` BLAKE2b) | `0x40Fc1cEa4D06CC0a215E4F1BFa8e9dff1D7FE5B6` | [BscScan Testnet](https://testnet.bscscan.com/address/0x40Fc1cEa4D06CC0a215E4F1BFa8e9dff1D7FE5B6) · [Sourcify `exact_match`](https://repo.sourcify.dev/97/0x40Fc1cEa4D06CC0a215E4F1BFa8e9dff1D7FE5B6) | Live on Chain 97 ([deploy tx](https://testnet.bscscan.com/tx/0x9e10038ee92a7f108bc9d83279aac775d03ff6b1bbcb54df2858d6df5388c6fb)) |
| **BSC Testnet (97)** | `RiscZeroGroth16Verifier` (RISC Zero v3.0.0 standalone runtime, `0x73c457ba` — retired by 3.1.0) | `0xdDa3731b783ff912EBAe09b4De3210Cd6f166974` | [BscScan Testnet](https://testnet.bscscan.com/address/0xdDa3731b783ff912EBAe09b4De3210Cd6f166974) · Runtime bytecode match (`5,313 bytes`, raw deployment) | **Testnet-only standalone v3.0.0** ([deploy tx](https://testnet.bscscan.com/tx/0xc97b47a6afa2792015fe1115353bbb9c473ec4d966d528476934c28c1d9dd203)); retired by RISC Zero 3.1.0 due to soundness fixes and deployed without emergency-stop `RiscZeroVerifierRouter`; live `verify()` passed against Seam pre-NU8 seal only; production requires RISC Zero 3.1.0 `RiscZeroVerifierRouter` with emergency stop |
| **Zcash NU8 Testnet** | Branch `0x42E13092` (`testnet.zec.rocks:443`) | Disposable demo receiver (Day-1 faucet tx `8f71f63e...`) | Voluntarily disclosed in [`evidence.json`](evidence.json) | Live NU8 compact-block scan measured (0.125 TAZ, height `4,758,582`) |

---

## 3. What Is Private vs. What Remains Public

Full actor-by-actor matrix (6 actors × 11 facts, cell-aligned with the live web Privacy Inspector): [`THREAT-MODEL.md`](THREAT-MODEL.md) §1 and [`visibility.json`](visibility.json).

- **Protected (Private):**
  - Payer's Zcash address, shielded balance, and spend history (never revealed by a shielded Ironwood note).
  - Opener's Zcash receiver for each order (only `keccak256(salt32 || receiver43)` is stored on BSC; fresh ZIP 32 account index `uint31(keccak256(orderId))` per order).
  - Which Zcash transaction paid which BSC order (zero Zcash txids, addresses, or viewing keys ever touch BSC).
  - ZEC payment amount in masked mode (`M = (Z + R) mod 2^64`, uniform without the 32-byte secret salt).
- **Remains Public (Out of Scope to Hide):**
  - BSC order existence, escrowed BSC asset and amount, opener/payee/gas-payer BSC addresses (a fresh payee BSC address is recommended), order timestamps, `paymentRef`, `settlementKind`, and proof anchor header.
  - Public Zcash transaction existence and timing on Zcash; `lightwalletd` observes raw txid fetches; plain-mode orders (`masked = false`) publish the minimum zatoshi threshold.

### Three Settlement Trust Modes (Shown Before Paying)

| Mode | Settles By | What the Buyer Must Trust | Chain-97 Live Status |
|---|---|---|---|
| **`PayerEnforceable`** | Seller EIP-712 release (while `Open`) **OR** anyone's Groth16 `prove() -> finalize()` | Nothing about the seller once paid before the safe cutoff; Zcash PoW, RISC Zero, header relay. Once `Pending`, seller cannot front-run `finalize()`/`finalizeTo()` (`ZK-RT-05`). | **ZK proof path Inactive on Chain-97** (pre-NU8 placeholder `imageId` + standalone v3.0.0 verifier; full `PayerEnforceable` settlement verified in local Foundry/fork tests; mainnet/production requires Seam NU8 guest `imageId` + RISC Zero 3.1.0 `RiscZeroVerifierRouter` with emergency stop) |
| **`ProofOnly`** (`releaseAllowed = false`) | Groth16 `prove() -> finalize()` only | Same as `PayerEnforceable`; seller cannot release early or censor. | **Inactive on Chain-97** (same NU8 guest `imageId` + RISC Zero 3.1.0 `RiscZeroVerifierRouter` prerequisite) |
| **`OpenerTrusted`** (active on Chain-97) | Seller release only | Seller honesty (requires EOA or receiving-capable payee). | **Live & active on Chain-97** (`open` + `release` smoke verified on BSC Testnet) |

---

## 4. Verified Engineering Scorecard & Security Audit

All figures trace directly to [`evidence.json`](evidence.json), [`docs/verify/CORE-SDK-VERIFY.md`](docs/verify/CORE-SDK-VERIFY.md), and [`docs/REDTEAM-REPORT.md`](docs/REDTEAM-REPORT.md):

| Suite / Benchmark | Result | Details |
|---|---|---|
| **Foundry Contracts** (`contracts/`) | **24/24 local (+ 4 fork = 28/28)** | 23 unit/fuzz/adversarial/Gate-4 regression tests + 1 invariant suite (`ZeckoutOrdersInvariantTest` of 4 invariants across 2,048 randomized calls, 0 reverts) + 4 BSC Testnet fork tests |
| **Mutation Testing** (`contracts/scripts/run-mutations.py`) | **5/5 KILLED (100%)** | `ProofOnly` bypass, EIP-712 expiry, masked `M` exact check, anchor deadline, pending refund lock |
| **Slither Static Analysis** | **0 genuine vulns** | 30 contracts, 102 detectors |
| **Independent Red-Team -> Hardening** | **Gate-4 (8/8 C/H/M) + Gate-5 (H1/H2/H3/L1/L3) Fixed** | Full remediation of `ZK-RT-01`..`ZK-RT-12` and Gate-5 H1/H2/H3/L1/L3 in [`docs/REDTEAM-REPORT.md`](docs/REDTEAM-REPORT.md) |
| **BSC Testnet Fork Gas (Pre-NU8 Seam Fixture)** | **237,811 gas** | Standalone RISC Zero 3.0.0 Groth16 runtime + `ZcashPaymentVerifier` on BSC Testnet fork; BLAKE2b F (`0x09`) **4,398 gas**. NU8 zkVM guest port + RISC Zero 3.1.0 `RiscZeroVerifierRouter` are `[plan]`. |
| **Escrow Fast Path Gas** | **48,954 avg gas** | EIP-712 `releaseWithSig`; `open` **233,790 avg gas**; `finalize` **40,391 avg gas**; `MIN_STALL_GRACE = 24 hours` |
| **TypeScript SDK** (`packages/sdk/`) | **18/18 PASS** | `tsc --noEmit` 0 errors; fail-closed A3 gate (`bscOpenFinalized=false`, mandatory `uivkDeriver` + `relayHealth`), immutable `verifiedSnapshot`, live clock expiry, strict ZIP 316/321 |
| **Watcher & Keeper** (`services/watcher/`) | **8/8 PASS** | `tsc --noEmit` 0 errors; relay-header finality + double-SHA256 Merkle + ZIP 244/248 `blockCommitments` + mandatory `verifyTxBinding` hook (built-in `verifyDefaultTxBinding` checks synthetic `ZECKOUT_RAW_TX_V1` test envelope; production ZIP-244 + Rust `seam_payment::verify` Orchard decryption is a planned pluggable hook not bundled in this repo) + `receiverCommitment` (`ZK-RT-01`), atomic JSON state store, poll fault isolation, allowlist redaction. |
| **Web Storefront & `<zeckout-checkout>`** (`apps/web/`) | **12/12 PASS** | `tsc --noEmit` 0 errors; live-clock A19 countdown, `SIMULATED DEMO RECEIPT` labeling, static `dist/` + standalone `dist/zeckout-element.js`, 0 external CDN |
| **BSC Testnet Live Deployment & Smoke (Chain 97)** | **6 live contracts · 5/5 Sourcify `exact_match`** | `OpenerTrusted` release live & active (`open` `195,933 gas` -> `release` `54,606 gas`, `0.0001 tBNB`); `ZcashHeaderRelay.submitHeader` #4,488,000 (`658,920 gas`, Equihash + BLAKE2b `0x09`); `PayerEnforceable`/`ProofOnly` ZK proof path **Inactive on Chain-97** pending Seam NU8 guest `imageId` + RISC Zero 3.1.0 `RiscZeroVerifierRouter` with emergency stop |
| **Day-1 NU8 Testnet Shielded Tx** | **0.125 TAZ** | [`8f71f63e6cb9dcef7d7c93e66d4c192fca2ba3391e2a995daea4ede27bd63a49`](evidence.json) · height `4,758,582` · v6 · NU8 `0x42E13092` · Ironwood-only |

---

## 5. Known Limitations, Trust Assumptions, Abuse Risks & Next Milestones

- **Known Limitations:**
  - **Chain-97 Live ZK Proof Path Status (`Inactive on Chain-97`):** On the live BSC Testnet (Chain 97) deployment today, **`OpenerTrusted` release is live and active**, whereas the **`PayerEnforceable` / `ProofOnly` ZK proof path is Inactive on Chain-97**: `RiscZeroGroth16Verifier` (`0xdDa3…974`) is standalone RISC Zero v3.0.0 (`selector 0x73c457ba`, retired by 3.1.0 due to soundness fixes and deployed without an emergency-stop `RiscZeroVerifierRouter`), `ZcashPaymentVerifier` pins Seam pre-NU8 placeholder `imageId 0x783f02ce…` while allowlisting NU8 `0x42E13092`, and `ZcashMaskedPaymentVerifier` pins risc0 3.1.0 `imageId 0x482f76d7…` against the v3.0.0 selector. Full `PayerEnforceable` settlement is verified in local Foundry/fork tests (`237,811 gas` on Seam's pre-NU8 fixture); mainnet/production requires Seam NU8 guest `imageId` + RISC Zero 3.1.0 `RiscZeroVerifierRouter` with emergency stop.
  - **Watcher TypeScript vs. Rust Boundary (Gate-5 H3):** The TypeScript watcher (`services/watcher/`) enforces BSC relay header finality + double-SHA256 Merkle inclusion + ZIP 244/248 `blockCommitments` + a fail-closed `verifyTxBinding` hook. The built-in default `verifyDefaultTxBinding` validates Zeckout's synthetic `ZECKOUT_RAW_TX_V1` test envelope (`BLAKE2b("ZeckoutTxBindV01", SHA256(rawTx))`, proving the watcher rejects tampered `{valueZatoshi, memo, receiver43}` against a bound `txid` in test harnesses), **not** live Zcash ZIP-244 binary transactions. Production Zcash ZIP-244 txid computation and Rust `seam_payment::verify` Orchard/Ironwood trial-decryption are a planned pluggable verifier hook (not bundled in this repo), and `LightwalletScanner` is a pluggable interface, not a bundled gRPC client or full node.
  - **Browser WASM Pallas UIVK Deriver (`[plan]`):** `UivkReceiverDeriver` accepts `(uivk, expectedNetwork, diversifier11)` and fails closed if absent; the demo storefront uses a ZIP 316 test-vector deriver until the Rust/WASM `orchard` module is bundled.
  - **Testnet Security:** Testnet proof of work provides no economic security; BSC Testnet contracts are not yet externally audited.
  - **Relay Feeding Economics:** A continuous BSC Zcash header relay consumes ~626k gas/header (~0.22 tBNB/day at 0.1 gwei on testnet; ~3,456 headers/day on mainnet) and requires redundant feeders on mainnet.
- **Trust Assumptions:** Opener-trusted mode relies on seller release; proof-capable modes rely on Zcash PoW (`minWork`), RISC Zero Groth16 soundness (requiring 3.1.0 `RiscZeroVerifierRouter` with emergency stop in production), honest relay checkpointing/feeding, and (if chosen by buyer) privacy of the selected prover and `lightwalletd` server. See [`THREAT-MODEL.md`](THREAT-MODEL.md) §3.
- **Abuse Risks:** Zeckout neither adds nor removes compliance obligations parties already have. Selective disclosure is scoped per order via `(UIVK, salt)` rather than exposing an account-wide UFVK.
- **Next Milestones:**
  1. Complete the NU8 Rust zkVM guest port (v6/v7 Ironwood per [`docs/SPEC.md`](docs/SPEC.md) §7), deploy RISC Zero 3.1.0 `RiscZeroVerifierRouter` (with emergency stop) + a fresh checkpointed `ZcashHeaderRelay` at the live NU8 tip, and record a live end-to-end ZEC NU8 -> Groth16 `prove()` -> `finalize()` settlement on BSC Testnet.
  2. Bundle the Rust/WASM `orchard` Pallas UIVK deriver and host the A3 verification UI inside a cross-origin `<iframe>` (or NoirWallet-native confirmation) for full A6 isolation against malicious merchant pages (`ZK-RT-12`).
  3. Complete external smart-contract & zkVM security audit prior to any mainnet consideration.

---

## 6. Drop-In Merchant Integration (8 Lines)

Build the standalone Web Component bundle with `cd apps/web && npm run build` (outputs both the static storefront in `dist/` and `dist/zeckout-element.js`), pre-wired to the live BSC Testnet `ZeckoutOrders` contract (`0xE13F97DF5Ad1F5E214286595b6F5C6008F8589eF`). Use `mode="OpenerTrusted"` for live Chain-97 usage today (`PayerEnforceable` requires Seam NU8 guest `imageId` + RISC Zero 3.1.0 `RiscZeroVerifierRouter` with emergency stop):

```html
<script type="module" src="./zeckout-element.js"></script>
<zeckout-checkout
  product-id="bep20-quota"
  mode="OpenerTrusted"
  data-chain-id="97"
  data-contract="0xE13F97DF5Ad1F5E214286595b6F5C6008F8589eF"
  data-zcash-network="testnet"
></zeckout-checkout>
```

---

## 7. Simulated / Testnet / Self-Operated Component Disclosure

- **Simulated Components (Web Demo):** The hosted storefront catalog (`apps/web/src/data/catalog.ts`), the Demo Testnet NoirWallet Provider fallback (when `window.noir` is absent; explicitly badged `SIMULATED DEMO RECEIPT`), the ZIP 316 test-vector UIVK deriver, and the interactive Watcher-Off Force-Settle Lab are browser simulations exercising the real `@zeckout/sdk` logic without live RPC broadcasts.
- **Testnet / Self-Operated Components:** Watcher, keeper, header feeder, public prover, verifier deployments (unmodified RISC Zero 3.0.0 source), and demo storefront are self-operated testnet components.
- **Voluntary Demo Disclosure (SPEC G16):** The Day-1 Zcash testnet faucet txid (`8f71f63e...`) belongs to a disposable demo account disclosed solely for verification.

---

## 8. Shared Underlying Components, Third-Party Dependencies & AI Disclosure

- **Shared Components Across Submissions:** None of Zeckout's Solidity contracts, TypeScript SDK, watcher/keeper, or `<zeckout-checkout>` Web Component code is shared with other hackathon submissions; only the top-level documentation conventions (`THREAT-MODEL.md`, `visibility.json`, `evidence.json`) follow a common reporting schema.
- **Third-Party Dependencies & Licenses:**
  - Seam `main` HEAD (`ce78b77`, post-`v0.2.0` Unreleased — `ZcashHeaderRelay` / `ZcashEquihash` / `ZcashPow` / `ShieldedPaymentEscrow` & verifier patterns, MIT, cited per file)
  - RISC Zero Groth16 Verifier 3.0.0 (`Apache-2.0`, standalone Chain-97 testnet deployment; retired by 3.1.0 — production requires RISC Zero 3.1.0 `RiscZeroVerifierRouter` with emergency stop)
  - OpenZeppelin Contracts `5.7.0` (`MIT`)
  - `@rhea-finance/zcash-wallet-adapter@0.2.12` (`NoirZcashWalletAdapter`, MIT)
  - `viem`, `@noble/hashes`, `qrcode`, `react`, `vite`, `vitest`, `Foundry` (MIT / Apache-2.0)
- **AI Assistance & Demo Narration Disclosure:** AI coding assistants were used during specification, implementation, and security review; any spoken narration in the submitted demo video uses AI-generated voiceover.

---

## 9. Reproduce & Verify Locally

### Prerequisites
- **Node.js:** `>= 22` (tested on `v24.22.1`) & `npm >= 11`
- **Foundry:** `forge >= 1.8.6` (`solc 0.8.28`, EVM `cancun`)
- **Python:** `>= 3.10` (for `contracts/scripts/run-mutations.py`)

### Environment Variables (Names Only — No Secrets Committed)
- Contract deployment (`contracts/script/DeployZeckout.s.sol`): `ZECKOUT_RELAY`, `ZECKOUT_RISC0_VERIFIER`, `ZECKOUT_PLAIN_IMAGE_ID`, `ZECKOUT_MASKED_IMAGE_ID`, `ZECKOUT_MIN_WORK`, `ZECKOUT_FINALIZE_DEPTH`, `ZECKOUT_FINALIZE_DELAY`, `ZECKOUT_PROVE_GRACE`, `ZECKOUT_STALL_GRACE`
- Mutation script (`contracts/scripts/run-mutations.py`): `FORGE_BIN` (optional override; auto-detects `forge` from `PATH`)
- Watcher config (`services/watcher/src/config.ts`): `LIGHTWALLETD_URL`, `BSC_RPC_URL`

### Commands

```bash
# 1. Smart contracts (Foundry: 24/24 local tests [23 unit/fuzz + 1 invariant suite of 4 invariants] + 5/5 mutation kill rate)
cd contracts
forge test --no-match-path "test/*Fork*.t.sol" -vv
python scripts/run-mutations.py

# Optional BSC Testnet fork tests (4/4; requires public BSC Testnet RPC)
forge test --match-contract BscTestnetForkTest --fork-url https://data-seed-prebsc-1-s1.bnbchain.org:8545 -vv

# 2. TypeScript SDK (18/18) & Watcher (8/8)
cd ..
npm install
npm run typecheck
npm run build
npm test

# 3. Web storefront, <zeckout-checkout> (12/12) & static dist/ + zeckout-element.js build
cd apps/web
npm install
npm run typecheck
npm test
npm run build
npm run preview
```

---

## 10. Repository Map

- [`contracts/`](contracts/) — `ZeckoutOrders.sol` (24h `MIN_STALL_GRACE`, `Pending` release lock, under-gas notify guard), `ZcashFinalityGate.sol`, `ZcashPaymentVerifier.sol`, `ZcashMaskedPaymentVerifier.sol`, `relay/ZcashHeaderRelay.sol` + `ZcashEquihash.sol` + `ZcashPow.sol` (vendored from Seam `main` HEAD `ce78b77`, post-`v0.2.0` Unreleased, MIT), deploy scripts (`DeployRelay.s.sol`, `DeployZeckout.s.sol`), BSC Testnet broadcast records (`broadcast/*/97/`), Foundry unit/invariant/fork tests, and mutation harness.
- [`packages/sdk/`](packages/sdk/) — `@zeckout/sdk`: strict ZIP 316 Bech32m + F4Jumble Orchard-only UA & UIVK parser, 64-bit amount masking (`M = (Z + R) mod 2^64`), fail-closed SPEC §3 A3 verifier, immutable `verifiedSnapshot`, live-clock `ZeckoutNoirClient`, and hardened ZIP 321 fallback.
- [`services/watcher/`](services/watcher/) — `@zeckout/watcher`: pluggable `LightwalletScanner` and `verifyTxBinding` interfaces, relay-header finality + double-SHA256 Merkle & ZIP 244/248 `blockCommitments` + fail-closed `verifyDefaultTxBinding` test-envelope check (`ZECKOUT_RAW_TX_V1`; production ZIP-244 + Rust `seam_payment::verify` hook planned/not bundled) + `receiverCommitment` verifier, atomic JSON state store, live on-chain status check, at-most-once EIP-712 signer with expiry recovery, deduplicating keeper, and allowlist log redactor.
- [`apps/web/`](apps/web/) — Static Vite + React + TypeScript storefront, standalone `<zeckout-checkout>` Shadow DOM custom element (`dist/zeckout-element.js`), interactive Watcher-Off Force-Settle Lab, Privacy Inspector (`visibility.json` + Binance-Peg ZEC 11-day leak charts), and Verification Ledger (`evidence.json`).
- [`docs/SPEC.md`](docs/SPEC.md) · [`THREAT-MODEL.md`](THREAT-MODEL.md) · [`visibility.json`](visibility.json) · [`evidence.json`](evidence.json) · [`docs/verify/CORE-SDK-VERIFY.md`](docs/verify/CORE-SDK-VERIFY.md) · [`docs/REDTEAM-REPORT.md`](docs/REDTEAM-REPORT.md) · [`LICENSE`](LICENSE)
