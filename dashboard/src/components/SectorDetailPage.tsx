import React from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Crown,
  Database,
  ExternalLink,
  Flame,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import type { WeeklyPicksData } from '../types';
import type { AppRoute } from '../utils/router';
import {
  DIMENSION_LABELS,
  formatNetAmtWan,
  formatShortDate,
  getActiveDimensionKeys,
  getControlLevelTagClass,
  getPositionStageTagClass,
  getSectorMaxScore,
  getSectorTier,
  getTierTagClass,
  getXueqiuStockUrl,
} from '../utils/format';
import { CitationText } from './CitationText';
import { MiniKline } from './MiniKline';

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
  const sectorIdx = sectors.findIndex((s) => s.sector === sectorName);
  const sector = sectorIdx >= 0 ? sectors[sectorIdx] : null;
  const prevSector = sectorIdx > 0 ? sectors[sectorIdx - 1] : null;
  const nextSector = sectorIdx >= 0 && sectorIdx < sectors.length - 1 ? sectors[sectorIdx + 1] : null;

  const activeDimKeys = React.useMemo(() => getActiveDimensionKeys(sectors), [sectors]);

  const sectorPicksAll = React.useMemo(
    () => picks.filter((p) => p.matchedSector?.sector === sectorName),
    [picks, sectorName],
  );

  const sectorPicks = React.useMemo(() => {
    if (!dateFilter) return sectorPicksAll;
    return sectorPicksAll.filter((p) => p.latestLimitUpDate === dateFilter);
  }, [sectorPicksAll, dateFilter]);

  const dateBreakdown = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of sectorPicksAll) {
      if (!p.latestLimitUpDate) continue;
      counts.set(p.latestLimitUpDate, (counts.get(p.latestLimitUpDate) ?? 0) + 1);
    }
    const entries = Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    const maxCount = entries.reduce((m, [, c]) => Math.max(m, c), 1);
    return { entries, maxCount };
  }, [sectorPicksAll]);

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
    <div className="section-block" style={{ gap: 16 }}>
      {/* Top Action & Prev/Next Bar */}
      <div className="detail-nav-row">
        <button type="button" className="btn" onClick={onGoBack}>
          <ArrowLeft size={13} />
          返回上一级
        </button>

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

      {/* Hero Header Card */}
      <div className="card detail-hero">
        <div className="detail-hero-top">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="tag tag-gray mono">板块 #{sector.rank}</span>
              <span className={getTierTagClass(tier)}>
                {tier === '主攻' ? <Flame size={10} /> : <span className="tag-dot" />}
                {tier}主线
              </span>
            </div>
            <h1 className="detail-title">{sector.sector}</h1>
          </div>

          <div className="detail-score-summary">
            <div className="detail-score-pill">
              <span className="detail-score-label">综合评分</span>
              <span className="detail-score-val mono">
                {sector.total_score}
                <span className="detail-score-max">/{maxScore}</span>
              </span>
            </div>
            <div className="detail-score-pill">
              <span className="detail-score-label">维度均分</span>
              <span className="detail-score-val mono">{sector.average_score.toFixed(1)}</span>
            </div>
            <div className="detail-score-pill">
              <span className="detail-score-label">关联候选</span>
              <span className="detail-score-val mono">{stats.count}</span>
            </div>
            <div className="detail-score-pill">
              <span className="detail-score-label">最高连板</span>
              <span className="detail-score-val mono">{stats.maxBoard}板</span>
            </div>
            <div className="detail-score-pill">
              <span className="detail-score-label">标的均分</span>
              <span className="detail-score-val mono">{stats.count > 0 ? stats.avgFinal.toFixed(1) : '-'}</span>
            </div>
          </div>
        </div>

        {/* Catalyst & Risk */}
        <div className="grid-2" style={{ marginTop: 12 }}>
          <div className="callout" style={{ padding: '10px 12px' }}>
            <TrendingUp size={15} className="callout-icon" />
            <div className="callout-body">
              <div className="callout-title">龙头梯队与核心催化</div>
              <div>
                <CitationText text={sector.leaders_or_catalyst} references={references} />
              </div>
            </div>
          </div>

          <div className="callout callout-warn" style={{ padding: '10px 12px' }}>
            <AlertTriangle size={15} className="callout-icon" style={{ color: '#93291e' }} />
            <div className="callout-body">
              <div className="callout-title" style={{ color: '#93291e' }}>板块风险与退潮警示</div>
              <div>
                <CitationText text={sector.risk} references={references} />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Date Activity Filter Strip */}
      {dateBreakdown.entries.length > 0 && (
        <div className="section-block" style={{ gap: 8 }}>
          <div className="section-heading">
            <h2 className="section-title">
              <Calendar size={14} />
              板块涨停日期分布
            </h2>
            <span className="section-subtitle">点击日期可筛选下方该板块当日最近涨停标的</span>
          </div>
          <div className="date-strip">
            <button
              type="button"
              className={`date-pill ${!dateFilter ? 'active' : ''}`}
              onClick={() => onNavigate({ kind: 'sector', sector: sector.sector }, { replace: true, preserveScroll: true })}
            >
              <span>全部日期</span>
              <span className="mono date-pill-count">{sectorPicksAll.length}</span>
            </button>
            {dateBreakdown.entries.map(([d, count]) => {
              const isActive = dateFilter === d;
              const pct = Math.round((count / dateBreakdown.maxCount) * 100);
              return (
                <button
                  key={d}
                  type="button"
                  className={`date-pill ${isActive ? 'active' : ''}`}
                  onClick={() =>
                    onNavigate(
                      { kind: 'sector', sector: sector.sector, date: isActive ? undefined : d },
                      { replace: true, preserveScroll: true },
                    )
                  }
                >
                  <span className="mono">{formatShortDate(d)}</span>
                  <span className="mono date-pill-count">{count}只</span>
                  <span className="date-pill-bar">
                    <span style={{ width: `${pct}%` }} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Associated Candidate Stocks Table */}
      <div className="section-block" style={{ gap: 8 }}>
        <div className="section-heading">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h2 className="section-title">
              <Database size={15} />
              板块关联候选股 ({sectorPicks.length})
            </h2>
            {dateFilter && (
              <span className="tag tag-blue" style={{ gap: 5 }}>
                涨停日: {dateFilter}
                <button
                  type="button"
                  onClick={() => onNavigate({ kind: 'sector', sector: sector.sector }, { replace: true, preserveScroll: true })}
                  style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', display: 'inline-flex' }}
                  aria-label="清除日期筛选"
                >
                  <X size={11} />
                </button>
              </span>
            )}
          </div>
          <span className="section-subtitle">点击个股进入深度详情页</span>
        </div>

        <div className="table-wrap">
          <table className="notion-table">
            <thead>
              <tr>
                <th style={{ width: 50 }}>排名</th>
                <th style={{ minWidth: 126 }}>股票</th>
                <th className="text-right" style={{ width: 84 }}>综合分</th>
                <th className="text-right" style={{ width: 60 }}>动量</th>
                <th className="text-right" style={{ width: 60 }}>活跃</th>
                <th style={{ width: 80 }}>日K</th>
                <th style={{ minWidth: 126 }}>龙虎榜控盘</th>
                <th style={{ minWidth: 100 }}>位置 / 风险</th>
                <th className="text-right" style={{ width: 76 }}>板数/次</th>
                <th className="text-right" style={{ width: 62 }}>最近</th>
                <th style={{ minWidth: 180 }}>涨停原因</th>
                <th style={{ width: 28 }} />
              </tr>
            </thead>
            <tbody>
              {sectorPicks.length === 0 ? (
                <tr>
                  <td colSpan={12} style={{ textAlign: 'center', padding: '24px 12px', color: 'var(--text-muted)' }}>
                    该筛选条件下暂无关联候选股
                  </td>
                </tr>
              ) : (
                sectorPicks.map((p) => {
                  const isLeader = p.matchedSector?.isDirectLeader || p.tags.includes('报告点名龙头');
                  return (
                    <tr
                      key={p.code}
                      className="clickable-row"
                      onClick={() => onNavigate({ kind: 'stock', code: p.code, from: `sector:${sector.sector}` })}
                    >
                      <td className="mono" style={{ color: 'var(--text-muted)' }}>
                        #{p.rank}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                          <span style={{ fontWeight: 600 }}>{p.name}</span>
                          {isLeader && (
                            <span className="tag tag-blue" style={{ padding: '0 4px', fontSize: 10 }}>
                              <Crown size={9} />
                              龙头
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
                        <MiniKline bars={p.klines?.day} label="日" />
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
                      <td style={{ textAlign: 'right', color: 'var(--text-muted)' }}>
                        <ArrowRight size={13} />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Multi-Dimensional Score Breakdown */}
      <div className="section-block" style={{ gap: 10 }}>
        <div className="section-heading">
          <h2 className="section-title">
            <Sparkles size={15} />
            {activeDimKeys.length} 维评分深度依据
          </h2>
          <span className="section-subtitle">角标数字可直接跳转至对应原始资讯</span>
        </div>

        <div className="grid-2">
          {activeDimKeys.map((k) => {
            const dim = sector.scores[k];
            if (!dim) return null;
            const barColor =
              dim.score >= 4 ? '#2f7d4d' : dim.score <= 2 ? '#df5452' : '#d9730d';
            return (
              <div key={k} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontWeight: 600, fontSize: 13 }}>{DIMENSION_LABELS[k]}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div
                      style={{
                        width: 56,
                        height: 5,
                        borderRadius: 99,
                        background: 'var(--border)',
                        overflow: 'hidden',
                      }}
                    >
                      <div style={{ width: `${(dim.score / 5) * 100}%`, height: '100%', background: barColor }} />
                    </div>
                    <span
                      className="mono"
                      style={{
                        fontWeight: 700,
                        fontSize: 12,
                        color: dim.score >= 4 ? 'var(--tag-green-fg)' : dim.score <= 2 ? 'var(--tag-red-fg)' : 'var(--text-primary)',
                      }}
                    >
                      {dim.score}/5
                    </span>
                  </div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                  <CitationText text={dim.reason} references={references} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
