import { useId, useState, type KeyboardEvent } from 'react';
import {
  binancePegStats,
  THREE_WAY_COMPARISON,
  visibilityData,
  type VisibilityActor,
} from '../data/projectData.js';

type InspectorTab = 'comparison' | 'visibility' | 'leak';

const ACTOR_LABELS: Record<VisibilityActor, string> = {
  public: 'Public',
  counterparty: 'Counterparty',
  watcher: 'Watcher',
  prover: 'Prover',
  lightwalletd: 'Lightwalletd',
  auditor: 'Auditor',
};

const TABS: readonly { id: InspectorTab; label: string }[] = [
  { id: 'comparison', label: '3-Way Architecture Comparison' },
  { id: 'visibility', label: 'Selective Visibility (visibility.json)' },
  { id: 'leak', label: 'BSC Binance-Peg ZEC Leak Data' },
];

function DailyLeakChart() {
  const entries = Object.entries(binancePegStats.daily_counts_utc);
  const maxVal = Math.max(...entries.map(([, v]) => v), 1);
  const width = 560;
  const height = 175;
  const padX = 12;
  const padBottom = 26;
  const usableH = height - padBottom - 20;
  const barGap = 8;
  const barW = (width - padX * 2 - barGap * (entries.length - 1)) / entries.length;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Daily public Transfer events for Binance-Peg ZEC on BSC from Dec 7 to Dec 18, 2026"
      style={{ width: '100%', height: 'auto', display: 'block' }}
    >
      {entries.map(([day, count], idx) => {
        const barH = Math.max(4, (count / maxVal) * usableH);
        const x = padX + idx * (barW + barGap);
        const y = height - padBottom - barH;
        const shortDay = day.slice(5);
        return (
          <g key={day}>
            <rect
              x={x}
              y={y}
              width={barW}
              height={barH}
              rx={2}
              fill={count > 50_000 ? '#C0302B' : '#141518'}
            />
            <text
              x={x + barW / 2}
              y={y - 5}
              textAnchor="middle"
              fontSize="9"
              fontFamily="var(--font-mono)"
              fill="#484640"
            >
              {(count / 1000).toFixed(0)}k
            </text>
            <text
              x={x + barW / 2}
              y={height - 8}
              textAnchor="middle"
              fontSize="9"
              fontFamily="var(--font-mono)"
              fill="#6C675E"
            >
              {shortDay}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function BalanceTimelineSparkline() {
  const history = binancePegStats.example_anonymized.balance_history;
  const balances = history.map((row) => row[3]);
  const maxBal = Math.max(...balances, 1);
  const width = 460;
  const height = 140;
  const pad = 14;
  const points = balances
    .map((bal, i) => {
      const x = pad + (i / Math.max(balances.length - 1, 1)) * (width - pad * 2);
      const y = height - pad - (bal / maxBal) * (height - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Reconstructed public ZEC balance timeline for anonymised BSC address 0xcec9...542e"
      style={{ width: '100%', height: 'auto', display: 'block' }}
    >
      <rect x={0} y={0} width={width} height={height} rx={6} fill="#141518" />
      <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} stroke="#2C3038" />
      <polyline
        fill="none"
        stroke="#E0A21B"
        strokeWidth="2.2"
        strokeLinejoin="round"
        points={points}
      />
      <text x={pad} y={20} fontSize="10" fontFamily="var(--font-mono)" fill="#A6A197">
        Peak: {maxBal.toFixed(2)} ZEC · 53 public transfers (31 in / 22 out)
      </text>
    </svg>
  );
}

export function PrivacyInspector() {
  const [activeTab, setActiveTab] = useState<InspectorTab>('comparison');
  const [selectedActor, setSelectedActor] = useState<VisibilityActor | 'all'>('all');
  const compCaptionId = useId();
  const visCaptionId = useId();

  function handleTabKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const idx = TABS.findIndex((t) => t.id === activeTab);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveTab(TABS[(idx + 1) % TABS.length]!.id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveTab(TABS[(idx - 1 + TABS.length) % TABS.length]!.id);
    }
  }

  const displayedActors: readonly VisibilityActor[] =
    selectedActor === 'all' ? visibilityData.actors : [selectedActor];

  const stats = binancePegStats;
  const example = stats.example_anonymized;

  return (
    <section id="privacy" className="section-plaster" aria-labelledby="privacy-heading">
      <div className="container">
        <div className="section-head">
          <div>
            <span className="section-kicker">Demo Priority 03 · Privacy Inspector &amp; Leak Evidence</span>
            <h2 id="privacy-heading" className="section-title">
              What BSC Sees vs. What Stays Shielded
            </h2>
            <p className="section-desc">
              Backed directly by <code>visibility.json</code> and our 11-day measurement of
              Binance-Peg ZEC on BNB Smart Chain (blocks{' '}
              {stats.window.first_block.toLocaleString()}–{stats.window.last_block.toLocaleString()}).
              No Zcash txid, address, or viewing key ever touches BSC; masked orders hide the ZEC
              amount behind <code>M = (Z + R) mod 2^64</code>.
            </p>
          </div>
          <span className="badge badge--jade">Source: visibility.json + stats.json</span>
        </div>

        {/* Accessible Tabs (modern-web-guidance: tabs) */}
        <div
          className="tab-bar"
          role="tablist"
          aria-label="Privacy inspector views"
          onKeyDown={handleTabKeyDown}
          {...({ focusgroup: 'tablist nomemory' } as Record<string, string>)}
        >
          {TABS.map((tab) => {
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`privacy-tab-${tab.id}`}
                type="button"
                role="tab"
                className="tab-btn"
                aria-selected={isSelected}
                data-testid={`privacy-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                {...(isSelected ? { focusgroupstart: '' } : {})}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Tab 1: 3-Way Comparison */}
        <div
          role="tabpanel"
          aria-labelledby="privacy-tab-comparison"
          hidden={activeTab !== 'comparison'}
        >
          <div className="tab-panel-inner">
            <div
              tabIndex={0}
              role="region"
              aria-labelledby={compCaptionId}
              className="table-wrapper"
            >
              <table className="data-table">
                <caption id={compCaptionId}>
                  Transparent Binance-Peg ZEC vs. Custodial Oracle Bridge vs. Zeckout (Masked Mode)
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Privacy / Enforcement Dimension</th>
                    <th scope="col">Binance-Peg ZEC (BEP-20)</th>
                    <th scope="col">Centralized Oracle / Swap Bridge</th>
                    <th scope="col">Zeckout (Shielded ZEC -&gt; BSC)</th>
                  </tr>
                </thead>
                <tbody>
                  {THREE_WAY_COMPARISON.map((row) => (
                    <tr key={row.dimension}>
                      <th scope="row">{row.dimension}</th>
                      <td data-label="Binance-Peg ZEC">{row.binancePeg}</td>
                      <td data-label="Centralized Oracle">{row.centralOracle}</td>
                      <td data-label="Zeckout" className="col-zeckout">
                        {row.zeckout}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Tab 2: Selective Visibility Matrix from visibility.json */}
        <div
          role="tabpanel"
          aria-labelledby="privacy-tab-visibility"
          hidden={activeTab !== 'visibility'}
        >
          <div className="tab-panel-inner">
            <div>
              <div className="actor-filter-row" role="group" aria-label="Filter visibility by actor">
                <button
                  type="button"
                  className="chip-btn"
                  aria-pressed={selectedActor === 'all'}
                  onClick={() => setSelectedActor('all')}
                >
                  All 6 Actors
                </button>
                {visibilityData.actors.map((actor) => (
                  <button
                    key={actor}
                    type="button"
                    className="chip-btn"
                    aria-pressed={selectedActor === actor}
                    onClick={() => setSelectedActor(actor)}
                  >
                    {ACTOR_LABELS[actor]}
                  </button>
                ))}
              </div>

              <div
                tabIndex={0}
                role="region"
                aria-labelledby={visCaptionId}
                className="table-wrapper"
              >
                <table className="data-table">
                  <caption id={visCaptionId}>
                    Selective visibility matrix loaded directly from visibility.json ({visibilityData.facts.length} facts)
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Fact</th>
                      {displayedActors.map((actor) => (
                        <th key={actor} scope="col">
                          {ACTOR_LABELS[actor]}
                        </th>
                      ))}
                      <th scope="col">Mechanism</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibilityData.facts.map((entry) => (
                      <tr key={entry.fact}>
                        <th scope="row">{entry.fact}</th>
                        {displayedActors.map((actor) => {
                          const isVisible = entry.visible_to.includes(actor);
                          const isGranted = entry.granted_to?.includes(actor) ?? false;
                          return (
                            <td key={actor} data-label={ACTOR_LABELS[actor]}>
                              {isVisible ? (
                                <span className="badge badge--neutral">Visible</span>
                              ) : isGranted ? (
                                <span className="badge badge--amber">Per-Order UIVK</span>
                              ) : (
                                <span className="badge badge--jade">Hidden</span>
                              )}
                            </td>
                          );
                        })}
                        <td data-label="Mechanism" style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)' }}>
                          {entry.how}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        {/* Tab 3: Binance-Peg ZEC 11-Day Empirical Leak Evidence */}
        <div role="tabpanel" aria-labelledby="privacy-tab-leak" hidden={activeTab !== 'leak'}>
          <div className="tab-panel-inner">
            <div className="stat-grid-4">
              <div className="stat-card">
                <span className="stat-card__label">Public Transfer Events (11.1d)</span>
                <span className="stat-card__number">
                  {stats.transfers.count.toLocaleString()}
                </span>
                <span className="stat-card__sub">
                  Across {stats.transfers.unique_tx.toLocaleString()} BSC transactions
                </span>
              </div>
              <div className="stat-card">
                <span className="stat-card__label">Public ZEC Flow Volume</span>
                <span className="stat-card__number">
                  {Math.round(stats.transfers.total_volume_zec).toLocaleString()} ZEC
                </span>
                <span className="stat-card__sub">
                  ≈ ${(stats.transfers.total_volume_usd / 1_000_000).toFixed(1)}M at $
                  {stats.price_usd}/ZEC
                </span>
              </div>
              <div className="stat-card">
                <span className="stat-card__label">Exposed BSC Addresses</span>
                <span className="stat-card__number">
                  {stats.transfers.unique_addresses.toLocaleString()}
                </span>
                <span className="stat-card__sub">
                  {stats.dex_overlap.wallets_trading_with_those_pools.toLocaleString()} (
                  {(stats.dex_overlap.share_of_all_addresses * 100).toFixed(1)}%) hit 6 Pancake
                  pools directly
                </span>
              </div>
              <div className="stat-card">
                <span className="stat-card__label">Large Public Transfers</span>
                <span className="stat-card__number">
                  {stats.size_dist.count_over_1000_usd.toLocaleString()}
                </span>
                <span className="stat-card__sub">
                  Transfers &gt; $1,000 ({stats.size_dist.count_over_10000_usd} &gt; $10,000; max{' '}
                  {stats.size_dist.max_zec.toLocaleString()} ZEC)
                </span>
              </div>
            </div>

            <div className="leak-two-col">
              <div className="chart-panel">
                <h3>Daily Binance-Peg ZEC Transfer Events on BSC</h3>
                <p>
                  Contract <code>{stats.token.address}</code> · Window 2026-12-07 to 2026-12-18 UTC
                  (500k event cap; 63% of total supply moved publicly in 11 days).
                </p>
                <DailyLeakChart />
              </div>

              <div className="chart-panel">
                <h3>Single-Address Portfolio Exposure ({example.address_anon})</h3>
                <p>
                  Reading public BEP-20 logs for one ordinary address exposes{' '}
                  <strong>
                    {example.zec_transfers_in_window} ZEC transfers ({example.in} in / {example.out}{' '}
                    out)
                  </strong>{' '}
                  across {example.distinct_zec_counterparties} counterparties, plus{' '}
                  <strong>
                    {example.other_token_erc20_transfer_events_in_window} transfers of{' '}
                    {example.distinct_other_tokens} other BEP-20 tokens
                  </strong>{' '}
                  and {example.outgoing_txs_in_window_nonce_delta} outgoing transactions in the same
                  11 days.
                </p>
                <BalanceTimelineSparkline />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
