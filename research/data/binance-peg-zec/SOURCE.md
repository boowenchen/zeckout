# Binance-Peg ZEC (BEP-20) on BSC: Transfer events, last ~11 days

> Copy for this repository. The fetch and analysis scripts it names are in the team data store; a portable version (plain RPC, no internal tools) is planned.


- Token: 0x1ba42e5193dfa8b03d15dd1b86a3113bbbef8eeb. getCode non-empty; symbol() = ZEC; decimals() = 18; totalSupply() = 219,999.9987 ZEC.
- Purpose: BNB Chain Privacy Hackathon, ZEC track. How much a ZEC holder exposes on BSC from public data alone.
- Fetched: 2026-12-18 about 15:40-15:56 Taipei (07:40-07:56 UTC). Head at start of fetch: block 140,028,254.

## Window actually covered (NOT the full 30 days)
- Blocks 137,890,916 to 140,028,249 (2,137,334 blocks), 2026-12-07 04:28:42 UTC to 2026-12-18 07:51:18 UTC, about 11.1 days.
- Reason: the 500,000-event cap in the task. Fetch walked backward from head in 100,000-block segments until >= 500,000 events (524,243 fetched), then kept the newest 499,999 events and dropped the partially covered oldest block (137,890,907). Full 30 days would be about 1.4M events (inferred from event density).
- Pre-flight: the first-choice source, HyperSync, was unusable. All 5 shared tokens return HTTP 403 "Your token has been revoked" (checked 2026-12-18 07:2x UTC). Not fixed here.

## Method
- `chainsrc logs (any BSC archive RPC eth_getLogs works) --address <ZEC> --topic0 <Transfer> --need archive` (routes to NodeReal eth_getLogs, 50,000-block auto-split), see `fetch_zec.sh`, `fetch_zec.log`. Includes blockTimestamp. Dedup by (tx hash, log index); removed logs ignored.
- Stats: `analyze_zec.py <price>` (reads the segment files, since merged into `transfers.csv.gz`; the script was run before they were deleted). Example: `example_zec.py <address>`.
- Price snapshot: CoinGecko simple/price, id=zcash: USD 646.44, last_updated_at 1797577923 (2026-12-18 07:12:03 UTC). One fixed price applied to all USD figures; no per-day price.
- Router addresses verified on developer.pancakeswap.finance on 2026-12-18: v2 Router 0x10ED43C718714eb63d5aA57B78B54704E256024E (BSC); Smart Router 0x13f4EA83D0bd40E75C8222255bc855a974568Dd4 (BSC, ETH). Both have code on BSC.
- Pool check: top-25 counterparties by transfer count; contract test by eth_getCode; factory() (0xc45a0155) compared to PancakeSwap V2 factory 0xcA143Ce3... and V3 factory 0x0BFbCF9f... (docs page above). Pools whose factory() is not Pancake (other DEXes) or not readable are NOT counted as Pancake.

## Files
- `transfers.csv.gz`: the 499,999 events (block, timestamp, tx_hash, log_index, from, to, value_wei).
- `stats.json`: every number reported. `example_anonymized.json`: one anonymized address (first 6 + last 4 chars).
- `fetch_zec.sh`, `fetch_zec.log`, `analyze_zec.py`, `example_zec.py`.
- `collect_zec.py` was NOT used (SQD attempt abandoned, see limits).

## Limits
- Window is 11.1 days, not 30. Newest-first, so it reflects today's behaviour.
- Dominated by contracts: 5 of top-25 counterparties carry most events (top one 137,823 transfers). Volume (138,408 ZEC, about 63% of supply) is mostly pool/bot/arbitrage churn (inferred), not holders moving funds. Address counts include contracts.
- DEX overlap (item 3) is only direct Transfer counterparties of Pancake-verified pools (6 pools among top-25) and the two routers. It is NOT the tx-level "also used the router" overlap: HyperSync was down; routers move tokens through pools, so they rarely appear in Transfer events (12 wallets directly).
- Holder count / top-10 share (item 4): skipped. Balance reconstruction from a window of logs is not valid for holders; BscScan holder page not scraped.
- Single example address, hand-picked from EOAs with 25-60 ZEC transfers, volume > 5 ZEC (not random).
- An SQD portal attempt returned 403 for the default client UA; I did not work around it. No file from it is kept.
