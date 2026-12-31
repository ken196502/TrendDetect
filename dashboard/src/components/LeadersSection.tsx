import React from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Crown,
  Download,
  ExternalLink,
  Filter,
  PanelRightOpen,
  RotateCcw,
} from 'lucide-react';
import type { Tier, WeeklyPick, WeeklyPicksData } from '../types';
import { CitationText } from './CitationText';
import { MiniKline } from './MiniKline';
import { StockDetailPanel } from './StockDetailPanel';
import { useIsWideScreen } from '../utils/useMediaQuery';
import {
  buildStockCodeMap,
  exportFilteredPicksCsv,
  formatNetAmtWan,
  formatPct,
  formatShortDate,
  getControlLevelTagClass,
  getMaPullbackLabels,
  getPositionStageTagClass,
  getSectorMaxScore,
  getSectorTier,
  getTierTagClass,
  getXueqiuStockUrl,
  isLeaderPick,
} from '../utils/format';

type LeadersViewKey = 'all' | 'latest' | 'high';
type SortKey =
  | 'maxBoardCount'
  | 'finalScore'
  | 'momentumScore'
  | 'newsScore'
  | 'lhbControlScore'
  | 'latestLimitUpDate';

interface LeadersSectionProps {
  data: WeeklyPicksData;
  onSelectPick: (pick: WeeklyPick) => void;
  onOpenSector: (sector: string) => void;
}

const SECTOR_SUFFIX_AFTER_STOCK_RE = /^(?:概念|板块|产业链|产业|行业|主题|方向|主线|赛道|指数|期货)/;

function isStockMentionedInText(text: string, name: string): boolean {
  if (!text || name.length < 2) return false;
  let from = 0;
  while (from < text.length) {
    const idx = text.indexOf(name, from);
    if (idx < 0) return false;
    const after = text.slice(idx + name.length);
    if (!SECTOR_SUFFIX_AFTER_STOCK_RE.test(after)) return true;
    from = idx + name.length;
  }
  return false;
}

export const LeadersSection: React.FC<LeadersSectionProps> = ({
  data,
  onSelectPick,
  onOpenSector,
}) => {
  const { picks, sectors, conclusion, references } = data;
  const isWide = useIsWideScreen();
  const stockCodes = React.useMemo(() => buildStockCodeMap(data), [data]);

  const [view, setView] = React.useState<LeadersViewKey>('all');
  const [sectorFilter, setSectorFilter] = React.useState<string>('');
  const [tierFilter, setTierFilter] = React.useState<string>('');
  const [onlyMaPullback, setOnlyMaPullback] = React.useState<boolean>(false);
  const [sortKey, setSortKey] = React.useState<SortKey>('maxBoardCount');
  const [sortDir, setSortDir] = React.useState<'asc' | 'desc'>('desc');
  const [selectedCode, setSelectedCode] = React.useState<string | null>(null);
  const [detailCollapsed, setDetailCollapsed] = React.useState<boolean>(() => {
    try {
      return window.localStorage.getItem('trenddetect:detail-sidebar-collapsed') === '1';
    } catch {
      return false;
    }
  });

  const updateDetailCollapsed = React.useCallback((next: boolean) => {
    setDetailCollapsed(next);
    try {
      window.localStorage.setItem('trenddetect:detail-sidebar-collapsed', next ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, []);

  const pickByCode = React.useMemo(() => new Map(picks.map((p) => [p.code, p])), [picks]);
  const pickCodeSet = React.useMemo(() => new Set(picks.map((p) => p.code)), [picks]);
  const pickNameSet = React.useMemo(() => new Set(picks.map((p) => p.name)), [picks]);

  // 仅保留报告点名龙头；连板数高但未被报告点名的跟风股不算龙头
  const leaderPool = React.useMemo(() => picks.filter(isLeaderPick), [picks]);

  // 榜单中最新一个涨停日，用于区分「最新交易日仍涨停」与「近期已断板」的龙头
  const latestDate = React.useMemo(
    () => picks.reduce((max, p) => (p.latestLimitUpDate > max ? p.latestLimitUpDate : max), ''),
    [picks],
  );

  const counts = React.useMemo(() => {
    let latest = 0;
    let high = 0;
    for (const p of leaderPool) {
      if (p.latestLimitUpDate === latestDate) latest += 1;
      if (p.maxBoardCount >= 3) high += 1;
    }
    return { all: leaderPool.length, latest, high };
  }, [leaderPool, latestDate]);

  const sectorCards = React.useMemo(() => {
    const sortedSectors = [...sectors].sort((a, b) => a.rank - b.rank);
    const allMentionedNonPickCodes = new Set<string>();

    const cards = sortedSectors.map((sec) => {
      const tier = getSectorTier(sec.sector, conclusion);
      const sectorLeaders = picks
        .filter((p) => p.matchedSector?.sector === sec.sector && isLeaderPick(p))
        .sort((a, b) => {
          const al = isLeaderPick(a) ? 1 : 0;
          const bl = isLeaderPick(b) ? 1 : 0;
          if (bl !== al) return bl - al;
          if (b.maxBoardCount !== a.maxBoardCount) return b.maxBoardCount - a.maxBoardCount;
          return b.finalScore - a.finalScore;
        });

      const mentionedOnly: { name: string; code: string }[] = [];
      for (const [name, code] of Object.entries(stockCodes)) {
        if (pickCodeSet.has(code) || pickNameSet.has(name)) continue;
        if (isStockMentionedInText(sec.leaders_or_catalyst, name)) {
          mentionedOnly.push({ name, code });
          allMentionedNonPickCodes.add(code);
        }
      }

      return {
        sector: sec,
        tier,
        sectorLeaders,
        mentionedOnly,
      };
    });

    return { cards, mentionedNonPickCount: allMentionedNonPickCodes.size };
  }, [sectors, conclusion, picks, stockCodes, pickCodeSet, pickNameSet]);

  const filteredPicks = React.useMemo(() => {
    const list = leaderPool.filter((p) => {
      if (view === 'latest' && p.latestLimitUpDate !== latestDate) return false;
      if (view === 'high' && p.maxBoardCount < 3) return false;

      if (sectorFilter) {
        if (sectorFilter === '__unmatched__') {
          if (p.matchedSector !== null) return false;
        } else if (p.matchedSector?.sector !== sectorFilter) {
          return false;
        }
      }

      if (tierFilter && p.tier !== tierFilter) return false;
      if (onlyMaPullback && getMaPullbackLabels(p).length === 0) return false;
      return true;
    });

    const dir = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      let va: number | string;
      let vb: number | string;
      if (sortKey === 'lhbControlScore') {
        va = a.lhbControl?.controlScore ?? -1;
        vb = b.lhbControl?.controlScore ?? -1;
      } else {
        va = a[sortKey];
        vb = b[sortKey];
      }
      if (typeof va === 'string' && typeof vb === 'string') {
        const cmp = va.localeCompare(vb) * dir;
        if (cmp !== 0) return cmp;
      } else {
        const diff = ((va as number) - (vb as number)) * dir;
        if (diff !== 0) return diff;
      }
      return b.finalScore - a.finalScore;
    });
  }, [leaderPool, latestDate, view, sectorFilter, tierFilter, onlyMaPullback, sortKey, sortDir]);

  const activePick = React.useMemo(() => {
    if (selectedCode) {
      const fromFiltered = filteredPicks.find((p) => p.code === selectedCode);
      if (fromFiltered) return fromFiltered;
      const fromAll = pickByCode.get(selectedCode);
      if (fromAll) return fromAll;
    }
    return filteredPicks[0] ?? null;
  }, [filteredPicks, selectedCode, pickByCode]);

  const activeIdx = React.useMemo(
    () => (activePick ? filteredPicks.findIndex((p) => p.code === activePick.code) : -1),
    [filteredPicks, activePick],
  );
  const prevPick = activeIdx > 0 ? filteredPicks[activeIdx - 1] : null;
  const nextPick = activeIdx >= 0 && activeIdx < filteredPicks.length - 1 ? filteredPicks[activeIdx + 1] : null;

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown size={11} style={{ color: 'var(--text-muted)' }} />;
    return sortDir === 'desc' ? <ArrowDown size={11} /> : <ArrowUp size={11} />;
  };

  const viewTabs: { key: LeadersViewKey; label: string; count: number }[] = [
    { key: 'all', label: '报告点名龙头', count: counts.all },
    { key: 'latest', label: `最新涨停日 (${latestDate.slice(5) || '-'})`, count: counts.latest },
    { key: 'high', label: '高位龙头 (≥3板)', count: counts.high },
  ];

  const hasActiveFilters = Boolean(sectorFilter || tierFilter || onlyMaPullback || view !== 'all');

  const handleInspectPick = (pick: WeeklyPick) => {
    if (isWide) {
      setSelectedCode(pick.code);
      if (detailCollapsed) updateDetailCollapsed(false);
    } else {
      onSelectPick(pick);
    }
  };

  return (
    <div className="section-block" style={{ gap: 16 }}>
      {/* Metric Bar */}
      <div className="metric-bar">
        <button
          type="button"
          className="metric-item metric-link"
          onClick={() => setView('all')}
          title="仅查看报告点名龙头"
        >
          <span className="metric-label">报告点名龙头</span>
          <span className="metric-val mono">{counts.all}</span>
          <span className="metric-muted">只</span>
        </button>

        <span className="metric-divider" />

        <button
          type="button"
          className="metric-item metric-link"
          onClick={() => setView('high')}
          title="查看高位连板标的 (≥3板)"
        >
          <span className="tag-dot" style={{ background: 'var(--tag-red-dot)' }} />
          <span className="metric-label">高位龙头 (≥3板)</span>
          <span className="metric-val mono" style={{ color: 'var(--tag-red-fg)' }}>
            {counts.high}
          </span>
        </button>

        <button
          type="button"
          className="metric-item metric-link"
          onClick={() => setView('latest')}
          title="最新涨停日仍在涨停的龙头"
        >
          <span className="tag-dot" style={{ background: 'var(--tag-amber-dot)' }} />
          <span className="metric-label">最新涨停日在板</span>
          <span className="metric-val mono">{counts.latest}</span>
        </button>

        <span className="metric-divider" />

        <div className="metric-item">
          <span className="metric-label">板块提及未入围</span>
          <span className="metric-val mono">{sectorCards.mentionedNonPickCount}</span>
          <span className="metric-muted">只</span>
        </div>
      </div>

      {/* Section 1: Per-Sector Leader Ladder Overview */}
      <div className="section-block" style={{ gap: 10 }}>
        <div className="section-heading">
          <h2 className="section-title">
            <Crown size={15} />
            分板块龙头梯队与点名总览
          </h2>
          <span className="section-subtitle">
            来源：LLM 评估报告板块 `leaders_or_catalyst` 点名的龙头（未入围高动量榜的提及股提供雪球直达）
          </span>
        </div>

        <div className="leaders-sector-strip">
          {sectorCards.cards.map(({ sector: sec, tier, sectorLeaders, mentionedOnly }) => (
            <div
              key={sec.sector}
              className="card leaders-sector-card"
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <span className={getTierTagClass(tier)} style={{ flexShrink: 0 }}>
                    <span className="tag-dot" />
                    {tier}
                  </span>
                  <button
                    type="button"
                    className="inline-text-link"
                    style={{
                      fontWeight: 650,
                      fontSize: 13,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    onClick={() => onOpenSector(sec.sector)}
                    title={`查看板块详情：${sec.sector}`}
                  >
                    {sec.sector}
                  </button>
                </div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                  <span className="mono" style={{ fontSize: 11.5, fontWeight: 600 }}>
                    {sec.total_score}/{getSectorMaxScore(sec.scores)}
                  </span>
                  <button
                    type="button"
                    className="icon-link-subtle"
                    onClick={() => onOpenSector(sec.sector)}
                    title="进入板块详情页"
                  >
                    <ArrowRight size={12} />
                  </button>
                </div>
              </div>

              <div className="leaders-sector-catalyst">
                <CitationText
                  text={sec.leaders_or_catalyst}
                  references={references}
                  stockCodes={stockCodes}
                />
              </div>

              {(sectorLeaders.length > 0 || mentionedOnly.length > 0) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 'auto' }}>
                  {sectorLeaders.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                      {sectorLeaders.map((p) => {
                        const direct = isLeaderPick(p);
                        const isSelected = isWide && !detailCollapsed && activePick?.code === p.code;
                        return (
                          <button
                            key={p.code}
                            type="button"
                            className={`btn ${isSelected ? 'btn-primary' : ''}`}
                            style={{ height: 24, padding: '0 8px', fontSize: 11.5 }}
                            onClick={() => handleInspectPick(p)}
                            title={`${p.name} (${p.code}) · 综合 ${p.finalScore.toFixed(1)} · ${p.latestBoards || `${p.maxBoardCount}板`}`}
                          >
                            {direct && <span>🐲</span>}
                            <span style={{ fontWeight: 600 }}>{p.name}</span>
                            <span className="mono" style={{ opacity: 0.78 }}>
                              {p.maxBoardCount}板·{p.finalScore.toFixed(0)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {mentionedOnly.length > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 5 }}>
                      <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>未入围榜:</span>
                      {mentionedOnly.map((m) => (
                        <a
                          key={m.code}
                          href={getXueqiuStockUrl(m.code)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="tag tag-gray"
                          style={{ textDecoration: 'none', fontSize: 11 }}
                          title={`在雪球查看 ${m.name} (${m.code})`}
                        >
                          <span>{m.name}</span>
                          <span className="mono" style={{ opacity: 0.7 }}>{m.code}</span>
                          <ExternalLink size={10} />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Section 2: Master-Detail Leader Database */}
      <div className="section-block" style={{ gap: 10 }}>
        <div className="section-heading">
          <h2 className="section-title">
            <Crown size={15} />
            报告点名龙头明细
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {isWide && activePick && detailCollapsed && (
              <button
                type="button"
                className="btn"
                onClick={() => updateDetailCollapsed(false)}
                title="展开右侧个股详情栏"
              >
                <PanelRightOpen size={12} />
                展开详情
              </button>
            )}
            <button
              type="button"
              className="btn"
              onClick={() => exportFilteredPicksCsv(filteredPicks, 'weekly-picks-leaders.csv')}
              title="导出当前筛选后的龙头与连板标的"
            >
              <Download size={12} />
              导出当前 ({filteredPicks.length})
            </button>
          </div>
        </div>

        <div className="db-toolbar">
          <div className="db-views">
            <div className="db-view-tabs">
              {viewTabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  className={`db-view-tab ${view === tab.key ? 'active' : ''}`}
                  onClick={() => setView(tab.key)}
                >
                  <span>{tab.label}</span>
                  <span className="db-view-count">{tab.count}</span>
                </button>
              ))}
            </div>
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)', paddingBottom: 4, whiteSpace: 'nowrap' }}>
              当前显示 <strong style={{ color: 'var(--text-primary)' }}>{filteredPicks.length}</strong> / {leaderPool.length}
            </span>
          </div>

          <div className="db-filters">
            <select
              className="select"
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              aria-label="按板块筛选"
            >
              <option value="">全部板块</option>
              {sectors.map((s) => (
                <option key={s.sector} value={s.sector}>
                  {s.sector} ({s.total_score}/{getSectorMaxScore(s.scores)})
                </option>
              ))}
              <option value="__unmatched__">未命中主线</option>
            </select>

            <select
              className="select"
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value)}
              aria-label="按梯队定位筛选"
            >
              <option value="">全部定位</option>
              <option value="主攻">主攻</option>
              <option value="观察">观察</option>
              <option value="规避">规避</option>
              <option value="未命中">未命中</option>
            </select>

            <button
              type="button"
              className={`btn ${onlyMaPullback ? 'btn-primary' : ''}`}
              onClick={() => setOnlyMaPullback((v) => !v)}
              title="只显示最新日K最低价跌破且收盘价站回 MA5/MA10/MA20（且未创5日新高）的标的"
            >
              <Filter size={12} />
              仅看回踩
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setView('all');
                  setSectorFilter('');
                  setTierFilter('');
                  setOnlyMaPullback(false);
                }}
              >
                <RotateCcw size={12} />
                重置筛选
              </button>
            )}
          </div>
        </div>

        <div className="master-detail-layout">
          <div className="master-pane">
            <div className="table-wrap">
              <table className="notion-table">
                <thead>
                  <tr>
                    <th style={{ width: 52 }}>排名</th>
                    <th style={{ minWidth: 128 }}>股票</th>
                    <th className="text-right sortable" onClick={() => handleSort('maxBoardCount')}>
                      <span className="th-inner">板高/形态 {renderSortIcon('maxBoardCount')}</span>
                    </th>
                    <th className="text-right sortable" onClick={() => handleSort('finalScore')}>
                      <span className="th-inner">综合 {renderSortIcon('finalScore')}</span>
                    </th>
                    <th className="text-right sortable" onClick={() => handleSort('momentumScore')}>
                      <span className="th-inner">动量 {renderSortIcon('momentumScore')}</span>
                    </th>
                    <th className="text-right sortable" onClick={() => handleSort('newsScore')}>
                      <span className="th-inner">资讯 {renderSortIcon('newsScore')}</span>
                    </th>
                    <th title="日K最低价跌破且收盘价站回均线（MA5/10/20），+5分">
                      <span className="th-inner">回踩</span>
                    </th>
                    <th>日K</th>
                    <th>周K</th>
                    <th>月K</th>
                    <th className="text-right">净优势</th>
                    <th style={{ minWidth: 150 }}>命中板块与定位</th>
                    <th className="sortable" style={{ minWidth: 130 }} onClick={() => handleSort('lhbControlScore')}>
                      <span className="th-inner">龙虎榜控盘 {renderSortIcon('lhbControlScore')}</span>
                    </th>
                    <th style={{ minWidth: 100 }}>位阶与风控</th>
                    <th className="text-right sortable" onClick={() => handleSort('latestLimitUpDate')}>
                      <span className="th-inner">最近 {renderSortIcon('latestLimitUpDate')}</span>
                    </th>
                    <th style={{ minWidth: 200 }}>涨停原因</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPicks.length === 0 ? (
                    <tr>
                      <td colSpan={16} style={{ textAlign: 'center', padding: '28px 12px', color: 'var(--text-muted)' }}>
                        没有符合当前筛选条件的龙头标的
                      </td>
                    </tr>
                  ) : (
                    filteredPicks.map((p) => {
                      const direct = isLeaderPick(p);
                      const isSelected = isWide && !detailCollapsed && activePick?.code === p.code;
                      const xueqiuUrl = getXueqiuStockUrl(p.code);
                      return (
                        <tr
                          key={p.code}
                          className={`clickable-row ${isSelected ? 'is-selected' : ''}`}
                          onClick={() => handleInspectPick(p)}
                          title={
                            isWide
                              ? `在右侧栏查看详情：${p.name} (${p.code})`
                              : `点击进入个股深度详情：${p.name} (${p.code})`
                          }
                        >
                          <td className="mono" style={{ color: 'var(--text-muted)' }}>
                            #{p.rank}
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                              <span style={{ fontWeight: 600 }}>{p.name}</span>
                              {direct && (
                                <span
                                  className="leader-badge"
                                  title="报告点名龙头"
                                  aria-label="报告点名龙头"
                                >
                                  🐲
                                </span>
                              )}
                              <a
                                href={xueqiuUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="icon-link-subtle"
                                title={`在新窗口打开雪球：${p.name} (${p.code})`}
                              >
                                <ExternalLink size={11} />
                              </a>
                            </div>
                            <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                              {p.code}
                            </div>
                          </td>
                          <td className="text-right">
                            <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                              <span
                                className={`tag ${p.maxBoardCount >= 3 ? 'tag-red' : p.maxBoardCount === 2 ? 'tag-amber' : 'tag-blue'}`}
                                style={{ fontWeight: 600 }}
                              >
                                {p.maxBoardCount}板 · {p.limitUpCount}次
                              </span>
                              {p.latestBoards && (
                                <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                                  {p.latestBoards}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="text-right">
                            <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: 3 }}>
                              <span className="mono" style={{ fontWeight: 700, fontSize: 12.5 }}>
                                {p.finalScore.toFixed(1)}
                              </span>
                              <div className="score-bar-track">
                                <div
                                  className="score-bar-fill"
                                  style={{
                                    width: `${Math.min(100, Math.max(0, p.finalScore))}%`,
                                    background:
                                      p.tier === '主攻'
                                        ? '#2f7d4d'
                                        : p.tier === '观察'
                                          ? '#d9730d'
                                          : p.tier === '规避'
                                            ? '#df5452'
                                            : '#787774',
                                  }}
                                />
                              </div>
                            </div>
                          </td>
                          <td
                            className="text-right mono"
                            style={{
                              color: p.momentumScore >= 80 ? 'var(--tag-green-fg)' : undefined,
                              fontWeight: p.momentumScore >= 80 ? 600 : 400,
                            }}
                          >
                            {p.momentumScore.toFixed(1)}
                          </td>
                          <td className="text-right mono">{p.newsScore.toFixed(0)}</td>
                          <td>
                            {(() => {
                              const labels = getMaPullbackLabels(p);
                              return labels.length > 0 ? (
                                <span
                                  className="tag tag-green"
                                  style={{ fontSize: 10.5, whiteSpace: 'nowrap' }}
                                  title={`均线回踩 +${p.maPullbackBonus ?? 5}分：最低价跌破且收盘价站回 ${labels.join('、')}`}
                                >
                                  {labels.join('/')}
                                </span>
                              ) : (
                                <span style={{ color: 'var(--text-muted)' }}>—</span>
                              );
                            })()}
                          </td>
                          <td>
                            <MiniKline bars={p.klines?.day} label="日" count={10} />
                          </td>
                          <td>
                            <MiniKline bars={p.klines?.week} label="周" />
                          </td>
                          <td>
                            <MiniKline bars={p.klines?.month} label="月" />
                          </td>
                          <td
                            className="text-right mono"
                            style={{
                              color: p.bullBearEdge >= 0.5 ? 'var(--tag-green-fg)' : 'var(--text-secondary)',
                            }}
                          >
                            {formatPct(p.bullBearEdge, 1)}
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                              <span className={getTierTagClass(p.tier as Tier)}>
                                <span className="tag-dot" />
                                {p.tier}
                              </span>
                              {p.matchedSector ? (
                                <button
                                  type="button"
                                  className="inline-text-link"
                                  style={{ fontSize: 11.5 }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenSector(p.matchedSector!.sector);
                                  }}
                                  title={`进入板块详情：${p.matchedSector.sector}`}
                                >
                                  {p.matchedSector.sector}
                                </button>
                              ) : (
                                <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                                  未命中主线
                                </span>
                              )}
                            </div>
                          </td>
                          <td>
                            {p.lhbControl ? (
                              <div
                                style={{ display: 'flex', flexDirection: 'column', gap: 2 }}
                                title={`解读: ${p.lhbControl.latestExplain} | 累计净买: ${formatNetAmtWan(p.lhbControl.totalNetAmtWan)} | 上榜 ${p.lhbControl.appearances} 次`}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                  <span className={getControlLevelTagClass(p.lhbControl.controlLevel)}>
                                    {p.lhbControl.controlLevel}
                                  </span>
                                  <span className="mono" style={{ fontSize: 11, fontWeight: 600 }}>
                                    {p.lhbControl.controlScore.toFixed(0)}
                                  </span>
                                </div>
                                <div
                                  style={{
                                    fontSize: 10.5,
                                    color: 'var(--text-muted)',
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    maxWidth: 136,
                                  }}
                                >
                                  {p.lhbControl.latestSignalTag} · {formatNetAmtWan(p.lhbControl.totalNetAmtWan)}
                                </div>
                              </div>
                            ) : (
                              <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>未上榜</span>
                            )}
                          </td>
                          <td>
                            <div
                              style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}
                              title={p.riskReasons?.join('；') || undefined}
                            >
                              {p.positionStage && (
                                <span className={getPositionStageTagClass(p.positionStage)}>
                                  {p.positionStage}
                                </span>
                              )}
                              {(p.riskPenalty ?? 0) > 0 && (
                                <span className="mono" style={{ fontSize: 11, color: 'var(--tag-red-fg)', fontWeight: 600 }}>
                                  -{p.riskPenalty!.toFixed(1)}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="text-right mono" style={{ color: 'var(--text-secondary)' }}>
                            {formatShortDate(p.latestLimitUpDate)}
                          </td>
                          <td>
                            <div className="reason-cell" title={p.latestReason}>
                              {p.latestReason || '-'}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {isWide && activePick && !detailCollapsed && (
            <div className="detail-sidebar-pane">
              <StockDetailPanel
                data={data}
                pick={activePick}
                mode="sidebar"
                onOpenSector={onOpenSector}
                onOpenFullPage={() => onSelectPick(activePick)}
                onCollapse={() => updateDetailCollapsed(true)}
                onPrev={prevPick ? () => setSelectedCode(prevPick.code) : undefined}
                onNext={nextPick ? () => setSelectedCode(nextPick.code) : undefined}
                prevTitle={prevPick ? `上一只：${prevPick.name}` : '已是第一只'}
                nextTitle={nextPick ? `下一只：${nextPick.name}` : '已是最后一只'}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
