'use client';

// College basketball results: paper-unit record by tier, by day, plus the
// current system weights. Forward = captured live; Backfill = rebuilt from
// PredictionTracker's season file using that file's final line.

import { useEffect, useMemo, useState } from 'react';
import { sbFetch } from '../../../lib/supabase';
import { BET_LABEL, BET_TIERS, C, CARD_TEST_START, FH, FM, TIER_COLOR, f1, fmtDay, pct, units } from '../../../lib/cbb';

// The card: totals from cbb_card_results_daily rows. tier = 'Top 3' | 'Qualifier' | 'all'; period = 'test' | 'replay' | 'all'.
function cardSum(rows, tier, period = 'all') {
  const t = { w: 0, l: 0, p: 0, u: 0 };
  rows.filter((r) => (tier === 'all' || r.card_tier === tier) && (period === 'all' || r.period === period)).forEach((r) => {
    t.w += Number(r.w || 0); t.l += Number(r.l || 0); t.p += Number(r.p || 0); t.u += Number(r.units || 0);
  });
  return t;
}

// Bet tiers: totals per tier from cbb_bet_results_daily rows (units at stake; Big edge in 1u paper units).
function tierSum(rows, tier) {
  const t = { w: 0, l: 0, p: 0, u: 0, flat: 0 };
  rows.filter((r) => tier === 'card' ? BET_TIERS.includes(r.bet_tier) : r.bet_tier === tier).forEach((r) => {
    t.w += Number(r.w || 0); t.l += Number(r.l || 0); t.p += Number(r.p || 0);
    t.u += Number(r.units || 0); t.flat += Number(r.flat_units || 0);
  });
  return t;
}
const rec = (t) => (t.w + t.l + t.p ? `${t.w}-${t.l}${t.p ? `-${t.p}` : ''}` : '—');

const cell = { padding: '8px 10px', borderBottom: `1px solid ${C.border}`, fontSize: 13, whiteSpace: 'nowrap' };
const head = { ...cell, fontSize: 11, textTransform: 'uppercase', letterSpacing: '.05em', color: C.sub, textAlign: 'left' };
const n = (v) => Number(v || 0);

function sum(rows) {
  const t = { games: 0, w: 0, l: 0, play_w: 0, play_l: 0, play_units: 0, top5_w: 0, top5_l: 0, top5_units: 0, lean_w: 0, lean_l: 0 };
  rows.forEach((r) => Object.keys(t).forEach((k) => { t[k] += n(r[k]); }));
  return t;
}

function Stat({ label, w, l, u, note, color }) {
  return (
    <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderTop: color ? `3px solid ${color}` : undefined, borderRadius: 8, padding: '12px 14px' }}>
      <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '.05em', color: C.sub }}>{label}</div>
      <div style={{ ...FH, fontSize: 20, fontWeight: 700, margin: '2px 0' }}>{w}-{l} <span style={{ fontSize: 13, color: C.sub }}>{pct(w, l)}</span></div>
      <div style={{ ...FM, fontSize: 12, color: u === undefined ? C.sub : u >= 0 ? C.green : C.warn }}>
        {u === undefined ? note : units(u)}
      </div>
    </div>
  );
}

export default function CbbResults() {
  const [daily, setDaily] = useState([]);
  const [betDaily, setBetDaily] = useState([]);
  const [cardDaily, setCardDaily] = useState([]);
  const [systems, setSystems] = useState([]);
  const [scope, setScope] = useState('all');
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      sbFetch('cbb_results_daily?season=eq.2026&order=game_date.desc'),
      sbFetch('cbb_system_board?order=rank.asc'),
      sbFetch('cbb_bet_results_daily?season=eq.2026&order=game_date.desc'),
      sbFetch('cbb_card_results_daily?season=eq.2026&order=game_date.desc'),
    ]).then(([d, s, b, c]) => { setDaily(d); setSystems(s); setBetDaily(b); setCardDaily(c); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const rows = useMemo(() => (scope === 'all' ? daily : daily.filter((r) => r.source === scope)), [daily, scope]);
  const t = useMemo(() => sum(rows), [rows]);
  const betRows = useMemo(() => (scope === 'all' ? betDaily : betDaily.filter((r) => r.source === scope)), [betDaily, scope]);
  const byDay = useMemo(() => {
    const m = new Map();
    rows.forEach((r) => m.set(r.game_date, [...(m.get(r.game_date) || []), r]));
    return [...m.entries()].map(([d, rs]) => {
      const b = betRows.filter((x) => x.game_date === d);
      const c = cardDaily.filter((x) => x.game_date === d);
      return { d, ...sum(rs), card: cardSum(c, 'all'), top3: cardSum(c, 'Top 3'), qual: cardSum(c, 'Qualifier'), old: tierSum(b, 'card'),
        ...Object.fromEntries(['3U', '2U', '1U', 'Big edge'].map((t) => [t, tierSum(b, t)])) };
    });
  }, [rows, betRows, cardDaily]);

  return (
    <main style={{ maxWidth: 1080, margin: '0 auto', padding: '20px 16px 72px', color: C.text }}>
      <h1 style={{ ...FH, fontSize: 21, margin: '0 0 12px' }}>College Basketball — Results</h1>
      {error && <div className="error-msg">{error}</div>}
      {loading && <div className="loading">Loading…</div>}

      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        {[['all', 'All'], ['live', 'Forward (live)'], ['archive', 'Backfill']].map(([k, label]) => (
          <button key={k} onClick={() => setScope(k)} style={{
            background: C.surface, border: `1px solid ${scope === k ? C.green : C.border}`, color: C.text,
            borderRadius: 6, padding: '5px 11px', fontSize: 12, cursor: 'pointer',
          }}>{label}</button>
        ))}
      </div>

      <h2 style={{ ...FH, fontSize: 15, margin: '0 0 8px' }}>The card: test period (from {fmtDay(CARD_TEST_START)})</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 8 }}>
        {(() => { const c = cardSum(cardDaily, 'Top 3', 'test'); return <Stat label="Top 3 (2u)" w={c.w} l={c.l} u={c.u} color={TIER_COLOR['Top 3']} />; })()}
        {(() => { const c = cardSum(cardDaily, 'Qualifier', 'test'); return <Stat label="Other qualifiers (1u)" w={c.w} l={c.l} u={c.u} color={TIER_COLOR.Qualifier} />; })()}
        {(() => { const c = cardSum(cardDaily, 'all', 'test'); return <Stat label="Full card" w={c.w} l={c.l} u={c.u} color={C.green} />; })()}
      </div>
      <div style={{ fontSize: 12, color: C.sub, marginBottom: 12 }}>
        Edge 1.5 to under 3, 60%+ agreement, ranked by how far the line moved against the pick before the noon lock. Top 3 at 2u, the rest at 1u; a loss costs 1.1&times; the stake. Review after about 150 Top 3 bets.
      </div>
      <h3 style={{ ...FH, fontSize: 13, margin: '0 0 8px', color: C.sub }}>Same rule replayed on Nov 1 – Dec 17 (rule was chosen from this data, so expect the test to run lower)</h3>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 22 }}>
        {(() => { const c = cardSum(cardDaily, 'Top 3', 'replay'); return <Stat label="Top 3 (2u), replay" w={c.w} l={c.l} u={c.u} />; })()}
        {(() => { const c = cardSum(cardDaily, 'Qualifier', 'replay'); return <Stat label="Qualifiers (1u), replay" w={c.w} l={c.l} u={c.u} />; })()}
        {(() => { const c = cardSum(cardDaily, 'all', 'replay'); return <Stat label="Full card, replay" w={c.w} l={c.l} u={c.u} />; })()}
      </div>

      <h2 style={{ ...FH, fontSize: 15, margin: '0 0 8px' }}>Old betting tiers (paper since Dec 18)</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 8 }}>
        {(() => { const c = tierSum(betRows, 'card'); return <Stat label="Old card (3U + 2U + 1U)" w={c.w} l={c.l} u={c.u} />; })()}
        {BET_TIERS.map((tr) => { const s = tierSum(betRows, tr); return <Stat key={tr} label={`${BET_LABEL[tr]} (${tr})`} w={s.w} l={s.l} u={s.u} color={TIER_COLOR[tr]} />; })}
        {(() => { const s = tierSum(betRows, 'Big edge'); return <Stat label="Big edge (1u paper)" w={s.w} l={s.l} u={s.flat} color={TIER_COLOR['Big edge']} />; })()}
      </div>
      <div style={{ fontSize: 12, color: C.sub, marginBottom: 22 }}>
        Paper units at each old tier&rsquo;s stake (3u / 2u / 1u). Big edge at 1u paper units.
      </div>

      <h2 style={{ ...FH, fontSize: 15, margin: '0 0 8px' }}>Old tiers, for comparison</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 22 }}>
        <Stat label="Plays (flat 1u)" w={t.play_w} l={t.play_l} u={t.play_units} />
        <Stat label="Top 5 each day" w={t.top5_w} l={t.top5_l} u={t.top5_units} />
        <Stat label="Leans" w={t.lean_w} l={t.lean_l} note="record only" />
        <Stat label="Model side, all games" w={t.w} l={t.l} note="breakeven is 52.4%" />
      </div>

      <h2 style={{ ...FH, fontSize: 15, margin: '0 0 8px' }}>By day</h2>
      <div style={{ overflowX: 'auto', border: `1px solid ${C.border}`, borderRadius: 8, background: C.surface, marginBottom: 24 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['Date', 'Games', 'Top 3 (2u)', 'Qualifiers (1u)', 'Card units', 'Old 3U', 'Old 2U', 'Old 1U', 'Big edge (paper)', 'Old plays', 'All games'].map((h) => <th key={h} style={head}>{h}</th>)}</tr></thead>
          <tbody>
            {byDay.map((r) => (
              <tr key={r.d}>
                <td style={cell}><a href="/cbb/dashboard" style={{ color: C.text }}>{fmtDay(r.d)}</a>{r.d < CARD_TEST_START ? <span style={{ color: C.sub, fontSize: 11 }}> replay</span> : null}</td>
                <td style={{ ...cell, ...FM }}>{r.games}</td>
                <td style={{ ...cell, ...FM }}>{rec(r.top3)}</td>
                <td style={{ ...cell, ...FM }}>{rec(r.qual)}</td>
                <td style={{ ...cell, ...FM, color: r.card.u >= 0 ? C.green : C.warn }}>{r.card.w + r.card.l + r.card.p ? units(r.card.u) : '—'}</td>
                {BET_TIERS.map((tr) => <td key={tr} style={{ ...cell, ...FM, color: C.sub }}>{rec(r[tr])}{r[tr].w + r[tr].l ? ` ${units(r[tr].u)}` : null}</td>)}
                <td style={{ ...cell, ...FM, color: C.sub }}>{rec(r['Big edge'])}{r['Big edge'].w + r['Big edge'].l ? ` ${units(r['Big edge'].flat)}` : ''}</td>
                <td style={{ ...cell, ...FM, color: C.sub }}>{r.play_w}-{r.play_l} {units(r.play_units)}</td>
                <td style={{ ...cell, ...FM }}>{r.w}-{r.l}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 style={{ ...FH, fontSize: 15, margin: '0 0 4px' }}>Systems</h2>
      <div style={{ fontSize: 12, color: C.sub, marginBottom: 8 }}>
        Season to date{systems[0] ? `, as of ${fmtDay(systems[0].as_of_date)}` : ''}. Weight goes to systems with lower error than the median system; recalculated every morning.
      </div>
      <div style={{ overflowX: 'auto', border: `1px solid ${C.border}`, borderRadius: 8, background: C.surface }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['Rank', 'System', 'Games', 'ATS', 'ATS %', 'Avg error', 'Bias', 'Weight'].map((h) => <th key={h} style={head}>{h}</th>)}</tr></thead>
          <tbody>
            {systems.map((s) => (
              <tr key={s.col} style={{ opacity: n(s.weight) > 0 ? 1 : 0.6 }}>
                <td style={{ ...cell, ...FM }}>{s.rank}</td>
                <td style={cell}>{s.name}{s.status !== 'include' ? ` (${s.status})` : ''}</td>
                <td style={{ ...cell, ...FM }}>{s.games}</td>
                <td style={{ ...cell, ...FM }}>{s.wins}-{s.losses}-{s.pushes}</td>
                <td style={{ ...cell, ...FM }}>{f1(100 * n(s.ats_pct))}%</td>
                <td style={{ ...cell, ...FM }}>{f1(s.mae, 2)}</td>
                <td style={{ ...cell, ...FM }}>{f1(s.bias, 2)}</td>
                <td style={{ ...cell, ...FM }}>{n(s.weight) > 0 ? `${f1(100 * n(s.weight) / systems.reduce((a, x) => a + n(x.weight), 0), 0)}%` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
