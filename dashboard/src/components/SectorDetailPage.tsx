import React from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Database,
  ExternalLink,
  Filter,
  Flame,
  PanelRightOpen,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { WeeklyPicksData } from '../types';
import type { AppRoute } from '../utils/router';
import {
  buildStockCodeMap,
  DIMENSION_LABELS,
  formatNetAmtWan,
  formatShortDate,
  getActiveDimensionKeys,
  getControlLevelTagClass,
  getMaPullbackLabels,
  getPositionStageTagClass,
  getSectorMaxScore,
  getSectorTier,
  getTierTagClass,
  getXueqiuStockUrl,
  isLeaderPick,
} from '../utils/format';
import { useIsWideScreen } from '../utils/useMediaQuery';
import { CitationText } from './CitationText';
import { MiniKline } from './MiniKline';
import { StockDetailPanel } from './StockDetailPanel';

type SortKey =
  | 'rank'
  | 'finalScore'
  | 'momentumScore'
  | 'activityScore'
  | 'lhbControlScore'
  | 'maxBoardCount'
  | 'latestLimitUpDate';

interface SectorDetailPageProps {
  data: WeeklyPicksData;
  sectorName: string;
  dateFilter?: string;
  onNavigate: (route: AppRoute, options?: { replace?: boolean; preserveScroll?: boolean }) => void;
  onGoBack: () => void;
}

export const SectorDetailPage: React.FC<SectorDetailPageProps> = ({
  data,
  sectorName,
  dateFilter,
  onNavigate,
  onGoBack,
}) => {
  const { sectors, conclusion, picks, references } = data;
  const isWide = useIsWideScreen();
  const [selectedCode, setSelectedCode] = React.useState<string | null>(null);
  const [sortKey, setSortKey] = React.useState<SortKey>('finalScore');
  const [sortDir, setSortDir] = React.useState<'asc' | 'desc'>('desc');
  const [detailCollapsed, setDetailCollapsed] = React.useState<boolean>(() => {
    try {
      return window.localStorage.getItem('trenddetect:detail-sidebar-collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [onlyMaPullback, setOnlyMaPullback] = React.useState<boolean>(false);

  const updateDetailCollapsed = React.useCallback((next: boolean) => {
    setDetailCollapsed(next);
    try {
      window.localStorage.setItem('trenddetect:detail-sidebar-collapsed', next ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, []);
  const sectorIdx = sectors.findIndex((s) => s.sector === sectorName);
  const sector = sectorIdx >= 0 ? sectors[sectorIdx] : null;
  const prevSector = sectorIdx > 0 ? sectors[sectorIdx - 1] : null;
  const nextSector = sectorIdx >= 0 && sectorIdx < sectors.length - 1 ? sectors[sectorIdx + 1] : null;

  const activeDimKeys = React.useMemo(() => getActiveDimensionKeys(sectors), [sectors]);
  const stockCodes = React.useMemo(() => buildStockCodeMap(data), [data]);

  const sectorPicksAll = React.useMemo(
    () => picks.filter((p) => p.matchedSector?.sector === sectorName),
    [picks, sectorName],
  );

  const sectorPicks = React.useMemo(() => {
    let list = dateFilter
      ? sectorPicksAll.filter((p) => p.latestLimitUpDate === dateFilter)
      : sectorPicksAll;
    if (onlyMaPullback) {
      list = list.filter((p) => getMaPullbackLabels(p).length > 0);
    }
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      let diff = 0;
      if (sortKey === 'lhbControlScore') {
        const va = a.lhbControl?.controlScore ?? -1;
        const vb = b.lhbControl?.controlScore ?? -1;
        diff = (va - vb) * dir;
      } else if (sortKey === 'maxBoardCount') {
        diff = (a.maxBoardCount - b.maxBoardCount) * dir;
        if (diff === 0) diff = (a.limitUpCount - b.limitUpCount) * dir;
      } else {
        const va = a[sortKey];
        const vb = b[sortKey];
        if (typeof va === 'string' && typeof vb === 'string') {
          diff = va.localeCompare(vb) * dir;
        } else {
          diff = ((va as number) - (vb as number)) * dir;
        }
      }
      if (diff !== 0) return diff;
      return b.finalScore - a.finalScore;
    });
  }, [sectorPicksAll, dateFilter, onlyMaPullback, sortKey, sortDir]);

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

  const dateBreakdown = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of sectorPicksAll) {
      if (!p.latestLimitUpDate) continue;
      counts.set(p.latestLimitUpDate, (counts.get(p.latestLimitUpDate) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [sectorPicksAll]);

  const activePick = React.useMemo(() => {
    if (sectorPicks.length === 0) return null;
    if (selectedCode) {
      const found = sectorPicks.find((p) => p.code === selectedCode);
      if (found) return found;
    }
    return sectorPicks[0];
  }, [sectorPicks, selectedCode]);

  const activeIdx = React.useMemo(
    () => (activePick ? sectorPicks.findIndex((p) => p.code === activePick.code) : -1),
    [sectorPicks, activePick],
  );
  const prevPick = activeIdx > 0 ? sectorPicks[activeIdx - 1] : null;
  const nextPick = activeIdx >= 0 && activeIdx < sectorPicks.length - 1 ? sectorPicks[activeIdx + 1] : null;

  const stats = React.useMemo(() => {
    const count = sectorPicksAll.length;
    const avgFinal = count > 0 ? sectorPicksAll.reduce((acc, p) => acc + p.finalScore, 0) / count : 0;
    const avgMomentum = count > 0 ? sectorPicksAll.reduce((acc, p) => acc + p.momentumScore, 0) / count : 0;
    const maxBoard = sectorPicksAll.reduce((m, p) => Math.max(m, p.maxBoardCount), 0);
    const lhbCount = sectorPicksAll.filter((p) => Boolean(p.lhbControl)).length;
    return { count, avgFinal, avgMomentum, maxBoard, lhbCount };
  }, [sectorPicksAll]);

  if (!sector) {
    return (
      <div className="section-block" style={{ gap: 14 }}>
        <div className="detail-nav-row">
          <button type="button" className="btn" onClick={onGoBack}>
            <ArrowLeft size={13} />
            返回板块轮动
          </button>
        </div>
        <div className="callout callout-warn">
          <AlertTriangle size={16} className="callout-icon" style={{ color: '#93291e' }} />
          <div className="callout-body">
            <div className="callout-title" style={{ color: '#93291e' }}>未找到该板块数据</div>
            <p style={{ margin: '4px 0 10px' }}>当前榜单中不存在板块「{sectorName}」，可能已在最新一期轮动中更新。</p>
            <button type="button" className="btn btn-primary" onClick={() => onNavigate({ kind: 'rotation' })}>
              查看当前全部板块
            </button>
          </div>
        </div>
      </div>
    );
  }

  const tier = getSectorTier(sector.sector, conclusion);
  const maxScore = getSectorMaxScore(sector.scores);

  return (
    <div className="section-block" style={{ gap: 12 }}>
      {/* Top Action & Inline Sector Title Bar */}
      <div className="detail-nav-row">
        <div className="sector-nav-left">
          <button type="button" className="btn" onClick={onGoBack}>
            <ArrowLeft size={13} />
            返回上一级
          </button>
          <h1 className="sector-inline-title">{sector.sector}</h1>
          <span className="tag tag-gray mono">#{sector.rank}</span>
          <span className={getTierTagClass(tier)}>
            {tier === '主攻' ? <Flame size={10} /> : <span className="tag-dot" />}
            {tier}主线
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn"
            onClick={() => onNavigate({ kind: 'picks', sector: sector.sector, date: dateFilter })}
          >
            <Database size={12} />
            在完整榜单中筛选
          </button>
          <div className="btn-group">
            <button
              type="button"
              className="btn"
              disabled={!prevSector}
              onClick={() => prevSector && onNavigate({ kind: 'sector', sector: prevSector.sector })}
              title={prevSector ? `上一板块：${prevSector.sector}` : '已是第一个板块'}
            >
              <ChevronLeft size={13} />
              <span className="hide-xs">{prevSector ? prevSector.sector : '上一板块'}</span>
            </button>
            <button
              type="button"
              className="btn"
              disabled={!nextSector}
              onClick={() => nextSector && onNavigate({ kind: 'sector', sector: nextSector.sector })}
              title={nextSector ? `下一板块：${nextSector.sector}` : '已是最后一个板块'}
            >
              <span className="hide-xs">{nextSector ? nextSector.sector : '下一板块'}</span>
              <ChevronRight size={13} />
            </button>
          </div>
        </div>
      </div>

      {/* Two-Column Sector Summary: Left (N-Dim Breakdown) | Right (Catalyst + Risk + Key Metrics) */}
      <div className="sector-summary-grid">
        {/* Left Column */}
        <div className="sector-summary-col">
          <div className="card sector-dims-card">
            <div className="sector-dims-header">
              <span className="sidebar-sub-title">
                <Sparkles size={13} />
                {activeDimKeys.length} 维评分深度依据
              </span>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>角标可跳转原始资讯</span>
            </div>

            <ol className="sector-dims-list">
              {activeDimKeys.map((k, idx) => {
                const dim = sector.scores[k];
                if (!dim) return null;
                const scoreCls =
                  dim.score >= 4 ? 'tag tag-green' : dim.score <= 2 ? 'tag tag-red' : 'tag tag-gray';
                return (
                  <li key={k} className="sector-dim-row">
                    <div className="sector-dim-meta">
                      <span className="sector-dim-index mono">{idx + 1}</span>
                      <span className="sector-dim-label">{DIMENSION_LABELS[k]}</span>
                      <span className={`${scoreCls} mono sector-dim-score`}>{dim.score}/5</span>
                    </div>
                    <div className="sector-dim-reason">
                      <CitationText text={dim.reason} references={references} />
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>

        {/* Right Column */}
        <div className="sector-summary-col">
          <div className="callout" style={{ padding: '9px 12px' }}>
            <TrendingUp size={14} className="callout-icon" />
            <div className="callout-body" style={{ fontSize: 12 }}>
              <div className="callout-title" style={{ marginBottom: 3 }}>龙头梯队与核心催化</div>
              <div>
                <CitationText
                  text={sector.leaders_or_catalyst}
                  references={references}
                  stockCodes={stockCodes}
                />
              </div>
            </div>
          </div>

          <div className="callout callout-warn" style={{ padding: '9px 12px' }}>
            <AlertTriangle size={14} className="callout-icon" style={{ color: '#93291e' }} />
            <div className="callout-body" style={{ fontSize: 12 }}>
              <div className="callout-title" style={{ color: '#93291e', marginBottom: 3 }}>
                板块风险与退潮警示
              </div>
              <div>
                <CitationText text={sector.risk} references={references} />
              </div>
            </div>
          </div>

          <div className="card sector-metrics-card">
            <div className="sector-metric-row">
              <span className="sector-metric-label">综合评分</span>
              <span className="sector-metric-val mono">
                {sector.total_score}
                <span className="detail-score-max">/{maxScore}</span>
              </span>
            </div>
            <div className="sector-metric-row">
              <span className="sector-metric-label">维度均分</span>
              <span className="sector-metric-val mono">{sector.average_score.toFixed(1)}</span>
            </div>
            <div className="sector-metric-row">
              <span className="sector-metric-label">关联候选</span>
              <span className="sector-metric-val mono">{stats.count}</span>
            </div>
            <div className="sector-metric-row">
              <span className="sector-metric-label">最高连板</span>
              <span className="sector-metric-val mono">{stats.maxBoard}板</span>
            </div>
            <div className="sector-metric-row">
              <span className="sector-metric-label">标的均分</span>
              <span className="sector-metric-val mono">
                {stats.count > 0 ? stats.avgFinal.toFixed(1) : '-'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Associated Candidate Stocks Table */}
      <div className="section-block" style={{ gap: 8 }}>
        <div className="section-heading">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h2 className="section-title">
              <Database size={15} />
              板块关联候选股 ({sectorPicks.length})
            </h2>
            {dateBreakdown.length > 0 && (
              <div className="date-tag-strip" role="group" aria-label="按涨停日期筛选">
                <button
                  type="button"
                  className={`date-tag ${!dateFilter ? 'active' : ''}`}
                  onClick={() =>
                    onNavigate({ kind: 'sector', sector: sector.sector }, { replace: true, preserveScroll: true })
                  }
                >
                  <span>全部</span>
                  <span className="mono date-tag-count">{sectorPicksAll.length}</span>
                </button>
                {dateBreakdown.map(([d, count]) => {
                  const isActive = dateFilter === d;
                  return (
                    <button
                      key={d}
                      type="button"
                      className={`date-tag ${isActive ? 'active' : ''}`}
                      onClick={() =>
                        onNavigate(
                          { kind: 'sector', sector: sector.sector, date: isActive ? undefined : d },
                          { replace: true, preserveScroll: true },
                        )
                      }
                      title={`${d} 最近涨停 ${count} 只`}
                    >
                      <span className="mono">{formatShortDate(d)}</span>
                      <span className="mono date-tag-count">{count}</span>
                    </button>
                  );
                })}
              </div>
            )}
            <button
              type="button"
              className={`btn ${onlyMaPullback ? 'btn-primary' : ''}`}
              onClick={() => setOnlyMaPullback((v) => !v)}
              title="只显示最新日K最低价跌破且收盘价站回 MA5/MA10/MA20（且未创5日新高）的标的"
            >
              <Filter size={12} />
              仅看回踩
            </button>
          </div>
          {!isWide && <span className="section-subtitle">点击个股进入深度详情页</span>}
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
        </div>

        <div className={isWide && !detailCollapsed ? 'master-detail-layout' : undefined}>
          <div className={isWide && !detailCollapsed ? 'master-pane' : undefined}>
            <div className="table-wrap">
              <table className="notion-table">
                <thead>
                  <tr>
                    <th className="sortable" onClick={() => handleSort('rank')} style={{ width: 52 }}>
                      <span className="th-inner">排名 {renderSortIcon('rank')}</span>
                    </th>
                    <th style={{ minWidth: 108 }}>股票</th>
                    <th className="sortable text-right" onClick={() => handleSort('finalScore')} style={{ width: 92 }}>
                      <span className="th-inner">综合分 {renderSortIcon('finalScore')}</span>
                    </th>
                    <th className="sortable text-right" onClick={() => handleSort('momentumScore')} style={{ width: 64 }}>
                      <span className="th-inner">动量 {renderSortIcon('momentumScore')}</span>
                    </th>
                    <th className="sortable text-right" onClick={() => handleSort('activityScore')} style={{ width: 64 }}>
                      <span className="th-inner">活跃 {renderSortIcon('activityScore')}</span>
                    </th>
                    <th style={{ width: 96 }} title="日K最低价跌破且收盘价站回均线（MA5/10/20），+5分">
                      <span className="th-inner">回踩</span>
                    </th>
                    <th style={{ width: 80 }}>日K</th>
                    <th
                      className="sortable"
                      onClick={() => handleSort('lhbControlScore')}
                      style={{ minWidth: 132 }}
                      title="基于东方财富龙虎榜解读列清洗评判的主力控盘度"
                    >
                      <span className="th-inner">龙虎榜控盘 {renderSortIcon('lhbControlScore')}</span>
                    </th>
                    <th style={{ minWidth: 100 }}>位置 / 风险</th>
                    <th className="sortable text-right" onClick={() => handleSort('maxBoardCount')} style={{ width: 78 }}>
                      <span className="th-inner">板数/次 {renderSortIcon('maxBoardCount')}</span>
                    </th>
                    <th className="sortable text-right" onClick={() => handleSort('latestLimitUpDate')} style={{ width: 66 }}>
                      <span className="th-inner">最近 {renderSortIcon('latestLimitUpDate')}</span>
                    </th>
                    <th style={{ minWidth: 180 }}>涨停原因</th>
                    {!isWide && <th style={{ width: 28 }} />}
                  </tr>
                </thead>
                <tbody>
                  {sectorPicks.length === 0 ? (
                    <tr>
                      <td colSpan={isWide ? 12 : 13} style={{ textAlign: 'center', padding: '24px 12px', color: 'var(--text-muted)' }}>
                        该筛选条件下暂无关联候选股
                      </td>
                    </tr>
                  ) : (
                    sectorPicks.map((p) => {
                      const isLeader = isLeaderPick(p);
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
                              onNavigate({ kind: 'stock', code: p.code, from: `sector:${sector.sector}` });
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
                                href={getXueqiuStockUrl(p.code)}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="icon-link-subtle"
                                title={`在新窗口打开雪球：${p.name}`}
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
                              <span className="mono" style={{ fontWeight: 700 }}>{p.finalScore.toFixed(1)}</span>
                              <div className="score-bar-track">
                                <div
                                  className="score-bar-fill"
                                  style={{
                                    width: `${Math.min(100, Math.max(0, p.finalScore))}%`,
                                    background: tier === '主攻' ? '#2f7d4d' : tier === '观察' ? '#d9730d' : '#df5452',
                                  }}
                                />
                              </div>
                            </div>
                          </td>
                          <td className="text-right mono" style={{ color: p.momentumScore >= 80 ? 'var(--tag-green-fg)' : undefined }}>
                            {p.momentumScore.toFixed(1)}
                          </td>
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
                            {p.lhbControl ? (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                  <span className={getControlLevelTagClass(p.lhbControl.controlLevel)}>
                                    {p.lhbControl.controlLevel}
                                  </span>
                                  <span className="mono" style={{ fontSize: 11, fontWeight: 600 }}>
                                    {p.lhbControl.controlScore.toFixed(0)}
                                  </span>
                                </div>
                                <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                                  {p.lhbControl.latestSignalTag} · {formatNetAmtWan(p.lhbControl.totalNetAmtWan)}
                                </span>
                              </div>
                            ) : (
                              <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>未上榜</span>
                            )}
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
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
                            <span style={{ fontWeight: p.maxBoardCount >= 3 ? 600 : 400 }}>{p.maxBoardCount}板</span>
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
                          {!isWide && (
                            <td style={{ textAlign: 'right', color: 'var(--text-muted)' }}>
                              <ArrowRight size={13} />
                            </td>
                          )}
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
                currentSectorContext={sector.sector}
                onOpenSector={(secName) => onNavigate({ kind: 'sector', sector: secName })}
                onOpenFullPage={() =>
                  onNavigate({ kind: 'stock', code: activePick.code, from: `sector:${sector.sector}` })
                }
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
