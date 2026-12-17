'use client';

// THE Bobby Model — college basketball daily board.
//
// Reads cbb_board for one date. The database pulls PredictionTracker and
// recomputes on a schedule, so there is nothing to upload or run here.
// This is a tracking and research surface with paper units.

import { useCallback, useEffect, useMemo, useState } from 'react';
import RefreshButton from '../_ui/RefreshButton';
import GameDetail from '../_ui/GameDetail';
import TagsCell from '../../_scout/TagsCell';
import { crowdFor } from '../../../lib/scout-client';
import { tagSummary } from '../../../lib/scout-research';
import {
  BET_LABEL, BET_TIERS, C, CARD_LABEL, CARD_TIERS, FH, FM, LIVE_COLOR, TIER_COLOR, f1, fmtDay, fmtET, isCard, lastRun, latestBoardDate, loadBoard, shiftDate, spreadFor, todayET, units,
} from '../../../lib/cbb';

const SORTS = {
  rank: { label: 'Rank', fn: (a, b) => (a.card_rank ?? 999) - (b.card_rank ?? 999) || (a.bet_rank ?? 999) - (b.bet_rank ?? 999) },
  edge: { label: 'Edge', fn: (a, b) => Math.abs(b.edge ?? 0) - Math.abs(a.edge ?? 0) },
  agree: { label: 'Agreement', fn: (a, b) => (b.vote_share ?? 0) - (a.vote_share ?? 0) },
  spread: { label: 'Tightest', fn: (a, b) => (a.std_dev ?? 99) - (b.std_dev ?? 99) },
  tip: { label: 'Tip time', fn: (a, b) => String(a.tip_time ?? '9999').localeCompare(String(b.tip_time ?? '9999')) },
  game: { label: 'Matchup', fn: (a, b) => a.home.localeCompare(b.home) },
  tags: { label: 'Outside picks', fn: (a, b) => (b._tags?.total ?? 0) - (a._tags?.total ?? 0) || (b._tags?.withN ?? 0) - (a._tags?.withN ?? 0) },
};

const modelSide = (r) => (r.edge > 0 ? 'home' : r.edge < 0 ? 'away' : null);

// Case- and punctuation-insensitive, so "st johns" finds "St. John's".
// Tip time in ET, from ESPN. Blank when ESPN has no time for the game.
const fmtTip = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-US', {
  timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit',
}) : '—');

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, '');

const cell = { padding: '9px 10px', borderBottom: `1px solid ${C.border}`, fontSize: 13, whiteSpace: 'nowrap' };
const head = { ...cell, fontSize: 11, textTransform: 'uppercase', letterSpacing: '.05em', color: C.sub, textAlign: 'left' };
const btn = {
  background: C.surface, border: `1px solid ${C.border}`, color: C.text, borderRadius: 6,
  padding: '7px 11px', fontSize: 13, cursor: 'pointer',
};

function ResultTag({ row }) {
  if (!row.result || row.result === 'NP') return null;
  const color = row.result === 'W' ? C.green : row.result === 'L' ? C.warn : C.sub;
  const u = isCard(row) ? ` ${units(row.card_result)}` : '';
  return (
    <span style={{ ...FM, fontSize: 11, fontWeight: 700, color, border: `1px solid ${color}`, borderRadius: 4, padding: '1px 6px' }}>
      {row.result}{u}
    </span>
  );
}

// Old 3U/2U/1U tiers: paper only, shown muted for comparison.
function TierBadge({ row }) {
  const t = row.bet_tier || 'No tier';
  if (t === 'No tier') return <span style={{ color: C.sub }}>—</span>;
  return <span title={BET_LABEL[t]} style={{ ...FM, fontSize: 11, color: C.sub }}>{t}</span>;
}

function CardBadge({ row }) {
  if (!isCard(row)) return <span style={{ color: C.sub }}>—</span>;
  const col = TIER_COLOR[row.card_tier];
  return (
    <span title={CARD_LABEL[row.card_tier]} style={{ ...FM, fontSize: 11, fontWeight: 700, color: col, border: `1px solid ${col}`, background: `${col}22`, borderRadius: 4, padding: '1px 6px' }}>
      {row.card_tier === 'Top 3' ? `Top 3 · ${f1(row.card_stake, 0)}u` : `${f1(row.card_stake, 0)}u`}
    </span>
  );
}

// DraftKings line right now (from ESPN, refreshed hourly) and whether the pick still clears the edge there.
function LiveBadge({ row }) {
  if (!row.live_status) return null;
  const col = LIVE_COLOR[row.live_status] || C.sub;
  const tip = row.live_status === 'Still live' ? `Edge ${f1(row.live_edge)} at the current DraftKings line`
    : row.live_status === 'Gone' ? `Edge is ${f1(row.live_edge)} at the current DraftKings line (needs 1.5). Skip unless you got the earlier number.` : '';
  return (
    <span title={tip} style={{ ...FM, fontSize: 10.5, fontWeight: 700, color: col, border: `1px solid ${col}`, borderRadius: 4, padding: '1px 6px' }}>
      {row.live_status}
    </span>
  );
}

function Flags({ flags }) {
  if (!flags.length) return null;
  return (
    <span style={{ display: 'inline-flex', gap: 5, flexWrap: 'wrap' }}>
      {flags.map((f) => (
        <span key={f} style={{ fontSize: 10.5, color: C.gold, border: `1px solid ${C.border}`, borderRadius: 4, padding: '1px 6px' }}>{f}</span>
      ))}
    </span>
  );
}

function TopSpot({ row, n, onOpen }) {
  const t = row._tags;
  return (
    <button onClick={onOpen} title="Open the full breakdown" style={{ textAlign: 'left', color: C.text, cursor: 'pointer', background: C.surface, border: `1px solid ${C.border}`, borderLeft: `3px solid ${TIER_COLOR[row.card_tier] || C.green}`, borderRadius: 8, padding: '12px 14px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <span style={{ display: 'inline-flex', gap: 6, alignItems: 'baseline' }}>
          <CardBadge row={row} />
          <span style={{ ...FM, fontSize: 11, color: C.sub }}>#{n}{row.tip_time ? ` · ${fmtTip(row.tip_time)}` : ''}</span>
        </span>
        <ResultTag row={row} />
      </div>
      <div style={{ ...FH, fontSize: 17, fontWeight: 700, margin: '2px 0 2px' }}>
        {row.pick_team} <span style={{ color: C.green }}>{spreadFor(row.pick_side, row.line)}</span>
      </div>
      <div style={{ fontSize: 12, color: C.sub, marginBottom: 8 }}>{row.road} @ {row.home}{row.neutral ? ' (neutral)' : ''}</div>
      <div style={{ ...FM, fontSize: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', rowGap: 3 }}>
        <span>Model {spreadFor(row.pick_side, row.consensus)}</span>
        <span>Edge {f1(Math.abs(row.edge))}</span>
        <span>Agree {f1(100 * row.vote_share, 0)}%</span>
        <span>Line move {row.move_vs_pick === null ? '—' : `${f1(row.move_vs_pick)}`}</span>
      </div>
      {row.live_status && (
        <div style={{ ...FM, fontSize: 12, marginTop: 6, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>DK now {row.live_line === null ? '—' : spreadFor(row.pick_side, row.live_line)}</span>
          {row.live_edge !== null && <span style={{ color: C.sub }}>edge {f1(row.live_edge)}</span>}
          <LiveBadge row={row} />
        </div>
      )}
      {t && t.withN !== null && (
        <div style={{ ...FM, fontSize: 11.5, marginTop: 6, color: t.tone === 'with' ? C.green : t.tone === 'against' ? C.warn : C.gold }}>
          Outside picks: {t.withN} with · {t.againstN} against
        </div>
      )}
      <div style={{ marginTop: 8 }}><Flags flags={[...row.bet_tags, ...row.flags]} /></div>
    </button>
  );
}

export default function CbbDashboard() {
  const [date, setDate] = useState(null);
  const [rows, setRows] = useState([]);
  const [run, setRun] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [sort, setSort] = useState('rank');
  const [tierFilter, setTierFilter] = useState('all');
  const [teamQuery, setTeamQuery] = useState('');
  const [open, setOpen] = useState(null);
  const [crowd, setCrowd] = useState(new Map());

  useEffect(() => {
    latestBoardDate().then(setDate).catch(() => setDate(todayET()));
    lastRun().then(setRun).catch(() => {});
  }, []);

  const [tick, setTick] = useState(0);
  const onRefreshed = (r) => { setRun(r); setTick((t) => t + 1); };

  useEffect(() => {
    if (!date) return;
    let live = true;
    setLoading(true);
    setError(null);
    loadBoard(date)
      .then((r) => {
        if (!live) return;
        setRows(r);
        crowdFor('cbb', r.map((x) => x.game_id)).then((m) => { if (live) setCrowd(m); }).catch(() => {});
      })
      .catch((e) => { if (live) setError(e.message); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [date, tick]);

  const tagged = useMemo(() => rows.map((r) => ({ ...r, _tags: tagSummary(crowd.get(`${r.game_id}|side`), modelSide(r)) })), [rows, crowd]);
  const plays = useMemo(() => tagged.filter(isCard), [tagged]);
  const openRow = open ? tagged.find((r) => r.game_id === open) || null : null;
  const closeDetail = useCallback(() => setOpen(null), []);
  const top = useMemo(() => [...plays].sort(SORTS.rank.fn), [plays]);
  const shown = useMemo(() => {
    const q = norm(teamQuery).trim();
    const base = (tierFilter === 'all' ? tagged
      : CARD_TIERS.includes(tierFilter) ? tagged.filter((r) => r.card_tier === tierFilter)
        : tagged.filter((r) => (r.bet_tier || 'No tier') === tierFilter))
      .filter((r) => !q || norm(r.home).includes(q) || norm(r.road).includes(q));
    return [...base].sort(SORTS[sort].fn);
  }, [tagged, sort, tierFilter, teamQuery]);

  const cardCount = (t) => rows.filter((r) => r.card_tier === t).length;
  const staked = plays.reduce((a, r) => a + Number(r.card_stake || 0), 0);
  const graded = plays.filter((r) => r.result === 'W' || r.result === 'L');
  const pw = graded.filter((r) => r.result === 'W').length;
  const pu = plays.reduce((a, r) => a + Number(r.card_result || 0), 0);
  const gone = plays.filter((r) => r.live_status === 'Gone').length;

  return (
    <main style={{ maxWidth: 1180, margin: '0 auto', padding: '20px 16px 72px', color: C.text }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap', marginBottom: 4 }}>
        <h1 style={{ ...FH, fontSize: 21, margin: 0 }}>THE Bobby Model — College Basketball</h1>
        <span style={{ ...FM, fontSize: 12, color: C.sub }}>{fmtDay(date)}</span>
      </div>
      <div style={{ ...FM, fontSize: 11.5, color: C.sub, marginBottom: 14 }}>
        {run ? (
          <>
            Last pull {fmtET(run.started_at)} ET ({run.trigger})
            {' · '}{run.status === 'error' ? <span style={{ color: C.warn }}>error: {run.error}</span> : run.status}
            {run.page_stamp ? ` · PredictionTracker: ${run.page_stamp}` : ''}
            {run.live_status === 'stale' ? ' · PredictionTracker has not posted today yet' : ''}
            {' · '}<a href="/cbb/log">pull log</a>
          </>
        ) : 'Checking last pull…'}
      </div>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 16 }}>
        <button style={btn} onClick={() => setDate(shiftDate(date, -1))} aria-label="Previous day">←</button>
        <input type="date" value={date || ''} onChange={(e) => e.target.value && setDate(e.target.value)}
          style={{ ...btn, colorScheme: 'dark' }} />
        <button style={btn} onClick={() => setDate(shiftDate(date, 1))} aria-label="Next day">→</button>
        <button style={btn} onClick={() => setDate(todayET())}>Today</button>
        <RefreshButton onDone={onRefreshed} />
        <span style={{ ...FM, fontSize: 12, color: C.sub, marginLeft: 6 }}>
          {rows.length} games · {cardCount('Top 3')} Top 3 · {cardCount('Qualifier')} qualifiers · {f1(staked, 0)}u on the card
          {gone ? ` · ${gone} gone at the current line` : ''}
          {graded.length ? ` · card ${pw}-${graded.length - pw} (${units(pu)})` : ''}
        </span>
      </div>

      {error && <div className="error-msg">{error}</div>}
      {loading && <div className="loading">Loading…</div>}
      {!loading && !error && rows.length === 0 && (
        <div className="empty">No games loaded for this date.</div>
      )}

      {!loading && top.length > 0 && (
        <>
          <h2 style={{ ...FH, fontSize: 15, margin: '0 0 10px' }}>Today&rsquo;s card <span style={{ ...FM, fontSize: 12, color: C.sub, fontWeight: 400 }}>ranked by how far the line moved against the pick before the lock; Top 3 at 2u, the rest at 1u</span></h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(215px, 1fr))', gap: 10, marginBottom: 22 }}>
            {top.map((r, i) => <TopSpot key={r.game_id} row={r} n={i + 1} onOpen={() => setOpen(r.game_id)} />)}
          </div>
        </>
      )}

      {!loading && rows.length > 0 && (
        <>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
            <h2 style={{ ...FH, fontSize: 15, margin: 0, marginRight: 6 }}>All games</h2>
            {['all', ...CARD_TIERS, ...BET_TIERS, 'Big edge', 'No tier'].map((t) => (
              <button key={t} onClick={() => setTierFilter(t)}
                style={{ ...btn, padding: '4px 10px', fontSize: 12, borderColor: tierFilter === t ? (TIER_COLOR[t] || C.green) : C.border, color: CARD_TIERS.includes(t) || t === 'all' ? C.text : C.sub }}>
                {t === 'all' ? 'All' : CARD_TIERS.includes(t) || t === 'No tier' ? t : `${t} (paper)`}
              </button>
            ))}
            <span style={{ flex: 1 }} />
            <input type="search" value={teamQuery} onChange={(e) => setTeamQuery(e.target.value)}
              placeholder="Search team…" aria-label="Search by team"
              style={{ ...btn, padding: '4px 10px', fontSize: 12, width: 170, cursor: 'text', colorScheme: 'dark' }} />
            <label style={{ fontSize: 12, color: C.sub }}>Sort{' '}
              <select value={sort} onChange={(e) => setSort(e.target.value)} style={{ ...btn, padding: '4px 8px', fontSize: 12 }}>
                {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </label>
          </div>
          <div style={{ overflowX: 'auto', border: `1px solid ${C.border}`, borderRadius: 8, background: C.surface }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  {['#', 'Tip (ET)', 'Matchup', 'Card', 'Pick', 'Tags', 'Line', 'Open', 'DK now', 'Model', 'Edge', 'Agree', 'SD', 'Old tier', 'Flags', 'Final'].map((h) => (
                    <th key={h} style={head}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                    <tr key={r.game_id} onClick={() => setOpen(r.game_id)} style={{ cursor: 'pointer' }} title="Open the full breakdown">
                      <td style={{ ...cell, ...FM, color: C.sub }}>{isCard(r) ? r.card_rank : '—'}</td>
                      <td style={{ ...cell, ...FM, color: C.sub }}>{fmtTip(r.tip_time)}</td>
                      <td style={cell}>{r.road} @ {r.home}{r.neutral ? ' (N)' : ''}</td>
                      <td style={cell}><CardBadge row={r} /></td>
                      <td style={{ ...cell, fontWeight: 600 }}>{r.pick_team ? `${r.pick_team} ${spreadFor(r.pick_side, r.line)}` : '—'}</td>
                      <td style={cell}><TagsCell summary={r._tags} labelFor={(s) => (s === 'home' ? r.home : r.road)} /></td>
                      <td style={{ ...cell, ...FM }}>{r.home} {spreadFor('home', r.line)}</td>
                      <td style={{ ...cell, ...FM, color: C.sub }}>{spreadFor('home', r.open_line)}</td>
                      <td style={{ ...cell, ...FM }}>
                        {r.live_line === null ? <span style={{ color: C.sub }}>—</span> : spreadFor('home', r.live_line)}
                        {r.live_status ? <> <LiveBadge row={r} /></> : null}
                      </td>
                      <td style={{ ...cell, ...FM }}>{spreadFor('home', r.consensus)}</td>
                      <td style={{ ...cell, ...FM }}>{r.edge === null ? '—' : f1(Math.abs(r.edge))}</td>
                      <td style={{ ...cell, ...FM }}>{r.vote_share === null ? '—' : `${f1(100 * r.vote_share, 0)}%`}</td>
                      <td style={{ ...cell, ...FM }}>{f1(r.std_dev)}</td>
                      <td style={cell}><TierBadge row={r} /></td>
                      <td style={cell}><Flags flags={[...r.bet_tags, ...r.flags]} /></td>
                      <td style={{ ...cell, ...FM }}>
                        {r.home_score === null ? '' : `${r.road_score}-${r.home_score} `}<ResultTag row={r} />
                      </td>
                    </tr>

                ))}
                {shown.length === 0 && (
                  <tr><td colSpan={16} style={{ ...cell, color: C.sub }}>{teamQuery.trim() ? `No games match “${teamQuery.trim()}”.` : 'No games in this filter.'}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      <details style={{ marginTop: 22, fontSize: 13, color: C.sub, lineHeight: 1.6 }}>
        <summary style={{ cursor: 'pointer', color: C.text }}>How to read this board</summary>
        <p><b style={{ color: C.text }}>Model</b> is the weighted average of the PredictionTracker systems that have beaten the median system on error this season. <b style={{ color: C.text }}>Edge</b> is the gap between that number and the line. <b style={{ color: C.text }}>Agree</b> is the share of system weight on the pick side. <b style={{ color: C.text }}>SD</b> is how spread out the systems are.</p>
        <p><b style={{ color: C.text }}>The card</b> (from Dec 18): every game with an edge of 1.5 to just under 3.0 points, 60%+ agreement, 3+ weighted systems and 70%+ coverage. These are ranked by <b style={{ color: C.text }}>line move</b>: how far the line moved against the pick between the opener and the noon lock (more negative ranks higher; ties go to the bigger edge). <b style={{ color: TIER_COLOR['Top 3'] }}>Top 3</b> are staked at 2u, every other <b style={{ color: TIER_COLOR.Qualifier }}>qualifier</b> at 1u. A win pays the stake, a loss costs 1.1&times; the stake. The rule is on trial for about 150 Top 3 bets.</p>
        <p><b style={{ color: C.text }}>DK now</b> is the DraftKings spread from ESPN, refreshed hourly until tip. The card itself stays frozen at the noon line. <b style={{ color: LIVE_COLOR['Still live'] }}>Still live</b> means the pick still has an edge of 1.5+ at the current DraftKings number; <b style={{ color: LIVE_COLOR.Gone }}>Gone</b> means the market has moved back and the edge is no longer there, so only bet it if you already have the earlier number.</p>
        <p><b style={{ color: C.text }}>Old tier</b> shows the previous 3U/2U/1U/Big edge rules. They are paper only now and kept on the Results page for comparison. <b style={{ color: C.text }}>Spread 10+</b>, <b style={{ color: C.text }}>Close spread</b> (under 5) and <b style={{ color: C.text }}>Underdog</b> are labels to watch, not filters.</p>
        <p><b style={{ color: C.text }}>Tags</b> counts outside sites with a pick on this game (spread or moneyline): sites on the model&rsquo;s side / sites against it. <span style={{ color: C.green }}>Green</span> = more with the model, <span style={{ color: C.warn }}>red</span> = more against, <span style={{ color: C.gold }}>gold</span> = split. Each site counts once, toward the side most of its experts picked. See <a href="/cbb/research">Research</a> for the breakdown.</p>
        <p>PredictionTracker lines and predictions freeze at noon ET on game day. Results are graded the next morning against the frozen line. Tap any game for the full breakdown: the read, the opening-line gap, every system with its season accuracy, both teams&rsquo; form and rest, and how similar spots have done.</p>
      </details>

      {openRow && <GameDetail row={openRow} onClose={closeDetail} />}
    </main>
  );
}
