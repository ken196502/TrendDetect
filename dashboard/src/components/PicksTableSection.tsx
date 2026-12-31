import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Filter,
  PanelRightOpen,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { Tier, WeeklyPick, WeeklyPicksData } from '../types';
import { MiniKline } from './MiniKline';
import { StockDetailPanel } from './StockDetailPanel';
import { csvDownloadUrl } from '../utils/dataSource';
import { useIsWideScreen } from '../utils/useMediaQuery';
import {
  exportFilteredPicksCsv,
  formatNetAmtWan,
  formatPct,
  formatShortDate,
  getControlLevelTagClass,
  getPositionStageTagClass,
  getSectorMaxScore,
  getTierTagClass,
  getXueqiuStockUrl,
  isLeaderPick,
  getMaPullbackLabels,
} from '../utils/format';

import type { PicksViewKey } from '../utils/router';

export type { PicksViewKey };

type SortKey =
  | 'rank'
  | 'finalScore'
  | 'momentumScore'
  | 'newsScore'
  | 'activityScore'
  | 'lhbControlScore'
  | 'bullBearEdge'
  | 'maxBoardCount'
  | 'limitUpCount'
  | 'latestLimitUpDate';

interface PicksTableSectionProps {
  data: WeeklyPicksData;
  onSelectPick: (pick: WeeklyPick) => void;
  onOpenSector: (sector: string) => void;
  view: PicksViewKey;
  onViewChange: (view: PicksViewKey) => void;
  sectorFilter: string;
  onSectorFilterChange: (sector: string) => void;
  dateFilter: string;
  onDateFilterChange: (date: string) => void;
}

export const PicksTableSection: React.FC<PicksTableSectionProps> = ({
  data,
  onSelectPick,
  onOpenSector,
  view,
  onViewChange,
  sectorFilter,
  onSectorFilterChange,
  dateFilter,
  onDateFilterChange,
}) => {
  const { picks, sectors, params } = data;
  const isWide = useIsWideScreen();

  const [minBoards, setMinBoards] = React.useState<number>(0);
  const [hideHighRisk, setHideHighRisk] = React.useState<boolean>(false);
  const [onlyMaPullback, setOnlyMaPullback] = React.useState<boolean>(false);
  const [sortKey, setSortKey] = React.useState<SortKey>('finalScore');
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

  // Optional custom weight simulator
  const [showWeights, setShowWeights] = React.useState(false);
  const [wMomentum, setWMomentum] = React.useState(Math.round(params.momentumWeight * 100));
  const [wNews, setWNews] = React.useState(Math.round(params.newsWeight * 100));
  const [wActivity, setWActivity] = React.useState(Math.round(params.activityWeight * 100));

  const isCustomWeights =
    wMomentum !== Math.round(params.momentumWeight * 100) ||
    wNews !== Math.round(params.newsWeight * 100) ||
    wActivity !== Math.round(params.activityWeight * 100);

  const resetWeights = () => {
    setWMomentum(Math.round(params.momentumWeight * 100));
    setWNews(Math.round(params.newsWeight * 100));
    setWActivity(Math.round(params.activityWeight * 100));
  };

  const computeScore = React.useCallback(
    (p: WeeklyPick): number => {
      if (!isCustomWeights) return p.finalScore;
      const totalW = wMomentum + wNews + wActivity;
      if (totalW <= 0) return p.finalScore;
      const raw =
        (p.momentumScore * wMomentum + p.newsScore * wNews + p.activityScore * wActivity) / totalW;
      return Math.max(0, Math.min(100, raw + (p.maPullbackBonus ?? 0) - (p.riskPenalty ?? 0)));
    },
    [isCustomWeights, wMomentum, wNews, wActivity],
  );

  const viewCounts = React.useMemo(() => {
    let focus = 0;
    let leaders = 0;
    let watch = 0;
    let avoid = 0;
    let unmatched = 0;
    for (const p of picks) {
      if (p.tier === '主攻') focus += 1;
      if (p.tier === '观察') watch += 1;
      if (p.tier === '规避') avoid += 1;
      if (p.tier === '未命中') unmatched += 1;
      if (isLeaderPick(p)) leaders += 1;
    }
    return { all: picks.length, focus, leaders, watch, avoid, unmatched };
  }, [picks]);

  const filteredPicks = React.useMemo(() => {
    const list = picks.filter((p) => {
      if (view === 'focus' && p.tier !== '主攻') return false;
      if (view === 'watch' && p.tier !== '观察') return false;
      if (view === 'avoid' && p.tier !== '规避') return false;
      if (view === 'unmatched' && p.tier !== '未命中') return false;
      if (view === 'leaders' && !(isLeaderPick(p))) {
        return false;
      }

      if (sectorFilter) {
        if (sectorFilter === '__unmatched__') {
          if (p.matchedSector !== null) return false;
        } else if (p.matchedSector?.sector !== sectorFilter) {
          return false;
        }
      }

      if (dateFilter && p.latestLimitUpDate !== dateFilter) return false;
      if (minBoards > 0 && p.maxBoardCount < minBoards) return false;
      if (hideHighRisk && (p.positionStage === '高位预警' || p.maxBoardCount >= 3)) return false;
      if (onlyMaPullback && getMaPullbackLabels(p).length === 0) return false;

      return true;
    });

    const dir = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      let va: number | string;
      let vb: number | string;
      if (sortKey === 'finalScore') {
        va = computeScore(a);
        vb = computeScore(b);
      } else if (sortKey === 'lhbControlScore') {
        va = a.lhbControl?.controlScore ?? -1;
        vb = b.lhbControl?.controlScore ?? -1;
      } else {
        va = a[sortKey];
        vb = b[sortKey];
      }
      if (typeof va === 'string' && typeof vb === 'string') {
        return va.localeCompare(vb) * dir;
      }
      return ((va as number) - (vb as number)) * dir;
    });
  }, [picks, view, sectorFilter, dateFilter, minBoards, hideHighRisk, onlyMaPullback, sortKey, sortDir, computeScore]);

  const activePick = React.useMemo(() => {
    if (filteredPicks.length === 0) return null;
    if (selectedCode) {
      const found = filteredPicks.find((p) => p.code === selectedCode);
      if (found) return found;
    }
    return filteredPicks[0];
  }, [filteredPicks, selectedCode]);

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
      setSortDir(key === 'rank' ? 'asc' : 'desc');
    }
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown size={11} style={{ color: 'var(--text-muted)' }} />;
    return sortDir === 'desc' ? <ArrowDown size={11} /> : <ArrowUp size={11} />;
  };

  const viewTabs: { key: PicksViewKey; label: string; count: number }[] = [
    { key: 'all', label: '全部候选', count: viewCounts.all },
    { key: 'focus', label: '主攻主线', count: viewCounts.focus },
    { key: 'leaders', label: '报告点名龙头', count: viewCounts.leaders },
    { key: 'watch', label: '轮动观察', count: viewCounts.watch },
    { key: 'avoid', label: '防退潮规避', count: viewCounts.avoid },
    { key: 'unmatched', label: '未命中高动量', count: viewCounts.unmatched },
  ];

  const hasActiveFilters = Boolean(sectorFilter || dateFilter || minBoards > 0 || hideHighRisk || onlyMaPullback || view !== 'all');

  return (
    <div className="section-block" style={{ gap: 10 }}>
      <div className="section-heading">
        <h2 className="section-title">
          <FileSpreadsheet size={15} />
          下周潜力榜单数据库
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
            className={`btn ${showWeights || isCustomWeights ? 'btn-primary' : ''}`}
            onClick={() => setShowWeights((v) => !v)}
          >
            <SlidersHorizontal size={12} />
            权重试算
            {isCustomWeights && <span className="mono">({wMomentum}/{wNews}/{wActivity})</span>}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => exportFilteredPicksCsv(filteredPicks)}
            title="导出当前筛选后的结果"
          >
            <Download size={12} />
            导出当前 ({filteredPicks.length})
          </button>
          <a
            href={csvDownloadUrl()}
            className="btn"
            download
            title="直接下载榜单原始 CSV"
          >
            <FileSpreadsheet size={12} />
            原始 CSV
          </a>
        </div>
      </div>

      {/* Notion Database Views */}
      <div className="db-toolbar">
        <div className="db-views">
          <div className="db-view-tabs">
            {viewTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                className={`db-view-tab ${view === tab.key ? 'active' : ''}`}
                onClick={() => onViewChange(tab.key)}
              >
                <span>{tab.label}</span>
                <span className="db-view-count">{tab.count}</span>
              </button>
            ))}
          </div>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)', paddingBottom: 4, whiteSpace: 'nowrap' }}>
            当前显示 <strong style={{ color: 'var(--text-primary)' }}>{filteredPicks.length}</strong> / {picks.length}
          </span>
        </div>

        {/* Weight Simulator Panel */}
        {showWeights && (
          <div className="weight-panel">
            <span style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>综合分权重实时试算</span>
            <label className="weight-control">
              <span>动量</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={wMomentum}
                onChange={(e) => setWMomentum(Number(e.target.value))}
              />
              <span className="mono" style={{ width: 28 }}>{wMomentum}</span>
            </label>
            <label className="weight-control">
              <span>资讯</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={wNews}
                onChange={(e) => setWNews(Number(e.target.value))}
              />
              <span className="mono" style={{ width: 28 }}>{wNews}</span>
            </label>
            <label className="weight-control">
              <span>活跃度</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={wActivity}
                onChange={(e) => setWActivity(Number(e.target.value))}
              />
              <span className="mono" style={{ width: 28 }}>{wActivity}</span>
            </label>
            {isCustomWeights && (
              <button type="button" className="btn btn-ghost" onClick={resetWeights}>
                <RotateCcw size={12} />
                恢复默认
              </button>
            )}
          </div>
        )}

        {/* Filter Bar */}
        <div className="db-filters">
          <select
            className="select"
            value={sectorFilter}
            onChange={(e) => onSectorFilterChange(e.target.value)}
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
            value={minBoards}
            onChange={(e) => setMinBoards(Number(e.target.value))}
            aria-label="最低板数筛选"
          >
            <option value={0}>全部板数</option>
            <option value={2}>最高 &gt;= 2板</option>
            <option value={3}>最高 &gt;= 3板</option>
            <option value={4}>最高 &gt;= 4板</option>
          </select>

          <button
            type="button"
            className={`btn ${hideHighRisk ? 'btn-primary' : ''}`}
            onClick={() => setHideHighRisk((v) => !v)}
            title="过滤掉 3 板及以上或高位预警标的，专注低位潜力"
          >
            <ShieldCheck size={12} />
            隐藏高位预警
          </button>

          <button
            type="button"
            className={`btn ${onlyMaPullback ? 'btn-primary' : ''}`}
            onClick={() => setOnlyMaPullback((v) => !v)}
            title="只显示最新日K最低价跌破且收盘价站回 MA5/MA10/MA20（且未创5日新高）的标的"
          >
            <Filter size={12} />
            仅看回踩
          </button>

          {dateFilter && (
            <span className="tag tag-blue" style={{ gap: 5, padding: '2px 7px' }}>
              <Filter size={11} />
              涨停日: {dateFilter}
              <button
                type="button"
                onClick={() => onDateFilterChange('')}
                style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', display: 'inline-flex' }}
                aria-label="清除日期筛选"
              >
                <X size={11} />
              </button>
            </span>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                onViewChange('all');
                onSectorFilterChange('');
                onDateFilterChange('');
                setMinBoards(0);
                setHideHighRisk(false);
                setOnlyMaPullback(false);
              }}
            >
              <X size={12} />
              重置筛选
            </button>
          )}
        </div>
      </div>

      {/* Main Dense Table + Widescreen Right Detail Sidebar */}
      <div className={isWide && !detailCollapsed ? 'master-detail-layout' : undefined}>
        <div className={isWide && !detailCollapsed ? 'master-pane' : undefined}>
          <div className="table-wrap" style={{ maxHeight: isWide ? 'calc(100vh - 200px)' : 620, overflowY: 'auto' }}>
            <table className="notion-table">
              <thead>
                <tr>
                  <th className="sortable" onClick={() => handleSort('rank')} style={{ width: 52 }}>
                    <span className="th-inner">排名 {renderSortIcon('rank')}</span>
                  </th>
                  <th style={{ minWidth: 108 }}>股票</th>
              <th className="sortable text-right" onClick={() => handleSort('finalScore')} style={{ width: 92 }}>
                <span className="th-inner">{isCustomWeights ? '试算分' : '综合分'} {renderSortIcon('finalScore')}</span>
              </th>
              <th className="sortable text-right" onClick={() => handleSort('momentumScore')} style={{ width: 64 }}>
                <span className="th-inner">动量 {renderSortIcon('momentumScore')}</span>
              </th>
              <th className="sortable text-right" onClick={() => handleSort('newsScore')} style={{ width: 64 }}>
                <span className="th-inner">资讯 {renderSortIcon('newsScore')}</span>
              </th>
              <th className="sortable text-right" onClick={() => handleSort('activityScore')} style={{ width: 64 }}>
                <span className="th-inner">活跃 {renderSortIcon('activityScore')}</span>
              </th>
              <th style={{ width: 96 }} title="日K最低价跌破且收盘价站回均线（MA5/10/20），+5分">
                <span className="th-inner">回踩</span>
              </th>
              <th style={{ width: 82 }} title="近 5 根日 K">
                <span className="th-inner">日K</span>
              </th>
              <th style={{ width: 82 }} title="近 5 根周 K">
                <span className="th-inner">周K</span>
              </th>
              <th style={{ width: 82 }} title="近 5 根月 K">
                <span className="th-inner">月K</span>
              </th>
              <th className="sortable text-right" onClick={() => handleSort('bullBearEdge')} style={{ width: 78 }}>
                <span className="th-inner">净优势 {renderSortIcon('bullBearEdge')}</span>
              </th>
              <th style={{ minWidth: 162 }}>命中板块 &amp; 定位</th>
              <th
                className="sortable"
                onClick={() => handleSort('lhbControlScore')}
                style={{ minWidth: 132 }}
                title="基于东方财富龙虎榜解读列清洗评判的主力控盘度"
              >
                <span className="th-inner">龙虎榜控盘 {renderSortIcon('lhbControlScore')}</span>
              </th>
              <th style={{ minWidth: 112 }}>位置 / 风险</th>
              <th className="sortable text-right" onClick={() => handleSort('maxBoardCount')} style={{ width: 78 }}>
                <span className="th-inner">板数/次 {renderSortIcon('maxBoardCount')}</span>
              </th>
              <th className="sortable text-right" onClick={() => handleSort('latestLimitUpDate')} style={{ width: 66 }}>
                <span className="th-inner">最近 {renderSortIcon('latestLimitUpDate')}</span>
              </th>
              <th style={{ minWidth: 200 }}>涨停原因</th>
            </tr>
          </thead>
          <tbody>
            {filteredPicks.length === 0 ? (
              <tr>
                <td colSpan={17} style={{ textAlign: 'center', padding: '28px 12px', color: 'var(--text-muted)' }}>
                  没有符合当前筛选条件的标的
                </td>
              </tr>
            ) : (
              filteredPicks.map((p) => {
                const displayScore = computeScore(p);
                const isLeader = isLeaderPick(p);
                const hasAvoidTag = p.tags.includes('含规避题材');
                const xueqiuUrl = getXueqiuStockUrl(p.code);
                const isSelected = isWide && !detailCollapsed && activePick?.code === p.code;
                return (
                  <tr
                    key={p.code}
                    className={`clickable-row ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => {
                      if (isWide) {
                        setSelectedCode(p.code);
                        if (detailCollapsed) updateDetailCollapsed(false);
                      } else {
                        onSelectPick(p);
                      }
                    }}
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
                        {isLeader && (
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
                      <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: 3 }}>
                        <span className="mono" style={{ fontWeight: 700, fontSize: 12.5 }}>
                          {displayScore.toFixed(1)}
                        </span>
                        <div className="score-bar-track">
                          <div
                            className="score-bar-fill"
                            style={{
                              width: `${Math.min(100, Math.max(0, displayScore))}%`,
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
                    <td className="text-right mono" style={{ color: p.momentumScore >= 80 ? 'var(--tag-green-fg)' : undefined, fontWeight: p.momentumScore >= 80 ? 600 : 400 }}>
                      {p.momentumScore.toFixed(1)}
                    </td>
                    <td className="text-right mono">{p.newsScore.toFixed(0)}</td>
                    <td className="text-right mono">{p.activityScore.toFixed(0)}</td>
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
                        {hasAvoidTag && (
                          <span className="tag tag-red" style={{ padding: '0 4px', fontSize: 10 }}>
                            含规避
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      {p.lhbControl ? (
                        <div
                          style={{ display: 'flex', flexDirection: 'column', gap: 2 }}
                          title={`解读: ${p.lhbControl.latestExplain} | 累计净买: ${formatNetAmtWan(p.lhbControl.totalNetAmtWan)} | 上榜 ${p.lhbControl.appearances} 次${p.lhbControl.note ? ` | ${p.lhbControl.note}` : ''}`}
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
                    <td className="text-right mono">
                      <span style={{ fontWeight: p.maxBoardCount >= 3 ? 600 : 400 }}>
                        {p.maxBoardCount}板
                      </span>
                      <span style={{ color: 'var(--text-muted)' }}>/{p.limitUpCount}次</span>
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
  );
};
