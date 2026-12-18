# ZEC on BNB Smart Chain is fully transparent today

Dataset: `research/data/binance-peg-zec/` (`stats.json`, `SOURCE.md`, `example_anonymized.json`; the
26 MB raw Transfer log is reproducible with any BSC archive RPC as `SOURCE.md` describes). Public BSC data only. Re-checked by S4 on 2026-12-18 from the raw file (row count, volume,
addresses, size thresholds all match `stats.json`).

| | |
|---|---|
| Token | Binance-Peg Zcash (BEP-20) `0x1ba42e5193dfa8b03d15dd1b86a3113bbbef8eeb`, symbol ZEC, 18 decimals, total supply ≈ 219,999.9987 ZEC (read on-chain) |
| Window | blocks 137,890,916 – 140,028,249, **2026-12-07 04:28 – 12-18 07:51 UTC (11.1 days)** — the latest 499,999 Transfer events (a 500,000-event cap; a full 30 days would be ≈1.4 million, extrapolated) |
| Price snapshot | ZEC = USD 646.44 (CoinGecko simple/price, 2026-12-18 07:12 UTC), used for every USD figure |

**What anyone can read, in 11 days:**

| Measure | Value |
|---|---|
| Transfer events / transactions | 499,999 / 371,749 |
| Volume | 138,408 ZEC ≈ USD 89.5 million (63 % of supply; much of it pools, bots and arbitrage cycling — inferred from the top counterparties) |
| Addresses with their ZEC flows exposed | 6,778 (4,817 senders, 5,622 receivers; includes contracts) |
| Transfer size | median 0.0436 ZEC (≈ $28), p90 0.289 ZEC, p99 1.72 ZEC, max 5,000 ZEC |
| Transfers above $1,000 / $10,000 | 5,671 / 792 |
| Wallets trading directly with six verified PancakeSwap pools among the top 25 counterparties | 1,811 (26.7 % of addresses) |

**One address, from public data alone** (anonymised `0xcec9…542e`, chosen among externally owned accounts with 25–60
ZEC transfers and > 5 ZEC volume, not random): 53 ZEC transfers (31 in, 22 out) with 10 counterparties and its full
ZEC balance history, plus 224 transfers of 92 other tokens (70 of them USDT) and 74 outgoing transactions in the same
11 days. Holding "the privacy coin" on BSC exposes the holder's whole portfolio.

Limits: holder count and concentration not measured (no valid cheap method); DEX overlap counts only direct transfers
with six verified Pancake pools; the example is illustrative, not a sample.
