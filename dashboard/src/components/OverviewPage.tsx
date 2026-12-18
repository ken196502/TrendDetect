import React from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Compass,
  Database,
  ExternalLink,
  Flame,
  Globe,
  Layers,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import type { WeeklyPick, WeeklyPicksData } from '../types';
import type { AppRoute } from '../utils/router';
import {
  buildStockCodeMap,
  formatNetAmtWan,
  getControlLevelTagClass,
  getPositionStageTagClass,
  getSectorMaxScore,
  getSectorTier,
  getSignalTagClass,
  getTierTagClass,
  getXueqiuStockUrl,
} from '../utils/format';
import { CitationText } from './CitationText';
import { MiniKline } from './MiniKline';

interface OverviewPageProps {
  data: WeeklyPicksData;
  onNavigate: (route: AppRoute) => void;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({ data, onNavigate }) => {
  const { stats, globalMarket, conclusion, sectors, picks, references } = data;
  const stockCodes = React.useMemo(() => buildStockCodeMap(data), [data]);

  const sectorStatsMap = React.useMemo(() => {
    const map = new Map<string, { count: number; maxBoard: number; avgFinal: number; topPicks: WeeklyPick[] }>();
    for (const p of picks) {
      const key = p.matchedSector?.sector;
      if (!key) continue;
      const entry = map.get(key) ?? { count: 0, maxBoard: 0, avgFinal: 0, topPicks: [] };
      entry.count += 1;
      entry.avgFinal += p.finalScore;
      entry.maxBoard = Math.max(entry.maxBoard, p.maxBoardCount);
      if (entry.topPicks.length < 3) entry.topPicks.push(p);
      map.set(key, entry);
    }
    for (const entry of map.values()) {
      if (entry.count > 0) entry.avgFinal /= entry.count;
    }
    return map;
  }, [picks]);

  const topPicks = React.useMemo(() => picks.slice(0, 8), [picks]);

  return (
    <div className="section-block" style={{ gap: 18 }}>
      {/* Executive KPI Bar with clickable drill-downs */}
      <div className="metric-bar">
        <button
          type="button"
          className="metric-item metric-link"
          onClick={() => onNavigate({ kind: 'picks' })}
          title="查看全部潜力榜单"
        >
          <span className="metric-label">候选</span>
          <span className="metric-val mono">{stats.outputCount}</span>
          <span className="metric-muted mono">/ 样本 {stats.totalRecords}</span>
        </button>

        <span className="metric-divider" />

        <button
          type="button"
          className="metric-item metric-link"
          onClick={() => onNavigate({ kind: 'picks', view: 'focus' })}
          title="筛选主攻主线标的"
        >
          <span className="tag-dot" style={{ background: 'var(--tag-green-dot)' }} />
          <span className="metric-label">主攻</span>
          <span className="metric-val mono" style={{ color: 'var(--tag-green-fg)' }}>
            {stats.focusMatchedCount}
          </span>
          <span className="metric-muted mono">
            {((stats.focusMatchedCount / Math.max(1, stats.outputCount)) * 100).toFixed(0)}%
          </span>
        </button>

        <button
          type="button"
          className="metric-item metric-link"
          onClick={() => onNavigate({ kind: 'picks', view: 'watch' })}
          title="筛选轮动观察标的"
        >
          <span className="tag-dot" style={{ background: 'var(--tag-amber-dot)' }} />
          <span className="metric-label">观察</span>
          <span className="metric-val mono" style={{ color: 'var(--tag-amber-fg)' }}>
            {stats.watchMatchedCount}
          </span>
        </button>

        <button
          type="button"
          className="metric-item metric-link"
          onClick={() => onNavigate({ kind: 'picks', view: 'avoid' })}
          title="筛选规避标的"
        >
          <span className="tag-dot" style={{ background: 'var(--tag-red-dot)' }} />
          <span className="metric-label">规避</span>
          <span className="metric-val mono" style={{ color: 'var(--tag-red-fg)' }}>
            {stats.avoidMatchedCount}
          </span>
        </button>

        {picks[0] && (
          <>
            <span className="metric-divider" />
            <button
              type="button"
              className="metric-item metric-link"
              onClick={() => onNavigate({ kind: 'stock', code: picks[0].code, from: 'overview' })}
              title={`查看榜首个股详情：${picks[0].name}`}
            >
              <TrendingUp size={12} style={{ color: 'var(--text-secondary)' }} />
              <span className="metric-label">榜首</span>
              <span className="metric-val mono">{picks[0].finalScore.toFixed(1)}</span>
              <span className="metric-val">{picks[0].name}</span>
              <span className="metric-muted mono">{picks[0].code}</span>
              <ArrowRight size={11} style={{ color: 'var(--text-muted)' }} />
            </button>
          </>
        )}
      </div>

      {/* Macro & Strategy Summary Strip */}
      <div className="section-block" style={{ gap: 10 }}>
        <div className="section-heading">
          <h2 className="section-title">
            <Compass size={15} />
            本期核心研判与策略
          </h2>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => onNavigate({ kind: 'analysis' })}
          >
            <span>宏观情绪与四象限分析</span>
            <ArrowRight size={12} />
          </button>
        </div>

        <div className="grid-2">
          <div className="callout">
            <Compass size={15} className="callout-icon" />
            <div className="callout-body">
              <div className="callout-title">核心研判结论</div>
              <div>
                <CitationText text={conclusion.summary} references={references} />
              </div>
              {globalMarket.short_term_sentiment && (
                <div
                  style={{
                    marginTop: 6,
                    paddingTop: 6,
                    borderTop: '1px solid var(--border)',
                    fontSize: 12,
                    color: 'var(--text-secondary)',
                  }}
                >
                  <strong style={{ color: 'var(--text-primary)' }}>短线情绪：</strong>
                  <CitationText text={globalMarket.short_term_sentiment} references={references} />
                </div>
              )}
            </div>
          </div>

          <div className="callout callout-warn">
            <ShieldAlert size={15} className="callout-icon" style={{ color: '#93291e' }} />
            <div className="callout-body">
              <div className="callout-title" style={{ color: '#93291e' }}>
                次日 / 下周作战策略
              </div>
              <div>
                <CitationText text={conclusion.next_day_strategy} references={references} />
              </div>
            </div>
          </div>
        </div>

        {/* Compact Global Market Pulse Bar */}
        <div
          className="card interactive-card"
          style={{
            padding: '9px 12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
          }}
          onClick={() => onNavigate({ kind: 'analysis' })}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 600, fontSize: 12 }}>
              <Globe size={13} style={{ color: 'var(--text-secondary)' }} />
              全球宏观脉搏
            </span>
            <span className="tag tag-gray">{globalMarket.regime}</span>
            <span className="tag tag-amber">偏好: {globalMarket.risk_appetite}</span>
            <span className="tag tag-red">
              <Activity size={10} />
              {globalMarket.a_share_cycle}
            </span>
            {globalMarket.assets.slice(0, 4).map((a) => (
              <span key={a.asset} className={getSignalTagClass(a.signal)} style={{ fontSize: 10.5 }}>
                {a.asset} · {a.signal}
              </span>
            ))}
          </div>
          <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            查看详情
            <ArrowRight size={12} />
          </span>
        </div>
      </div>

      {/* Hot Sectors Grid (Drills down to L3 SectorDetailPage) */}
      <div className="section-block" style={{ gap: 10 }}>
        <div className="section-heading">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h2 className="section-title">
              <Layers size={15} />
              热点主线板块
            </h2>
            <span className="section-subtitle">点击任意板块进入深度拆解与关联个股</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => onNavigate({ kind: 'rotation' })}
          >
            <span>板块轮动与热力矩阵</span>
            <ArrowRight size={12} />
          </button>
        </div>

        <div className="overview-sector-grid">
          {sectors.map((sec) => {
            const tier = getSectorTier(sec.sector, conclusion);
            const stat = sectorStatsMap.get(sec.sector);
            const maxScore = getSectorMaxScore(sec.scores);
            return (
              <div
                key={sec.sector}
                className="card interactive-card"
                style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
                onClick={() => onNavigate({ kind: 'sector', sector: sec.sector })}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      #{sec.rank}
                    </span>
                    <span style={{ fontWeight: 600, fontSize: 13.5 }}>{sec.sector}</span>
                    <span className={getTierTagClass(tier)}>
                      {tier === '主攻' && <Flame size={10} />}
                      {tier}
                    </span>
                  </div>
                  <span className="mono" style={{ fontSize: 12, fontWeight: 700, flexShrink: 0 }}>
                    {sec.total_score}
                    <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>/{maxScore}</span>
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  <span className="tabular">候选 <strong>{stat?.count ?? 0}</strong> 只</span>
                  <span className="tabular">均分 <strong>{stat ? stat.avgFinal.toFixed(1) : '-'}</strong></span>
                  <span className="tabular">最高 <strong>{stat?.maxBoard ?? 0}</strong> 板</span>
                </div>

                <div
                  style={{
                    fontSize: 11.5,
                    color: 'var(--text-secondary)',
                    lineHeight: 1.5,
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  <CitationText
                    text={sec.leaders_or_catalyst}
                    references={references}
                    stockCodes={stockCodes}
                    stripCitations
                  />
                </div>

                {stat && stat.topPicks.length > 0 && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      paddingTop: 6,
                      borderTop: '1px solid var(--border)',
                      marginTop: 'auto',
                    }}
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {stat.topPicks.map((p) => (
                        <button
                          key={p.code}
                          type="button"
                          className="btn"
                          style={{ padding: '1px 6px', fontSize: 11, height: 22 }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onNavigate({ kind: 'stock', code: p.code, from: `sector:${sec.sector}` });
                          }}
                          title={`查看 ${p.name} 详情`}
                        >
                          <span>{p.name}</span>
                          <span className="mono" style={{ color: 'var(--text-muted)' }}>
                            {p.finalScore.toFixed(0)}
                          </span>
                        </button>
                      ))}
                    </div>
                    <ArrowRight size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Top Picks Preview Table (Drills down to L3 StockDetailPage) */}
      <div className="section-block" style={{ gap: 10 }}>
        <div className="section-heading">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h2 className="section-title">
              <Database size={15} />
              下周潜力榜单精选 Top {topPicks.length}
            </h2>
            <span className="section-subtitle">点击个股行进入多周期 K 线与龙虎榜深度详情</span>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onNavigate({ kind: 'picks' })}
          >
            <span>查看全部 {picks.length} 只候选</span>
            <ArrowRight size={12} />
          </button>
        </div>

        <div className="table-wrap">
          <table className="notion-table">
            <thead>
              <tr>
                <th style={{ width: 50 }}>排名</th>
                <th style={{ minWidth: 126 }}>股票</th>
                <th className="text-right" style={{ width: 86 }}>综合分</th>
                <th style={{ width: 80 }}>日K</th>
                <th style={{ minWidth: 150 }}>命中板块 &amp; 定位</th>
                <th style={{ minWidth: 126 }}>龙虎榜控盘</th>
                <th style={{ minWidth: 96 }}>位置阶段</th>
                <th style={{ minWidth: 180 }}>涨停原因</th>
                <th style={{ width: 32 }} />
              </tr>
            </thead>
            <tbody>
              {topPicks.map((p) => {
                const isLeader = p.matchedSector?.isDirectLeader || p.tags.includes('报告点名龙头');
                return (
                  <tr
                    key={p.code}
                    className="clickable-row"
                    onClick={() => onNavigate({ kind: 'stock', code: p.code, from: 'overview' })}
                    title={`查看个股详情：${p.name} (${p.code})`}
                  >
                    <td className="mono" style={{ color: 'var(--text-muted)' }}>
                      #{p.rank}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span style={{ fontWeight: 600 }}>{p.name}</span>
                        {isLeader && (
                          <span className="leader-badge" title="报告点名龙头" aria-label="报告点名龙头">
                            🐲
                          </span>
                        )}
                        <a
                          href={getXueqiuStockUrl(p.code)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          title={`在新窗口打开雪球：${p.name}`}
                          className="icon-link-subtle"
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
                    <td>
                      <MiniKline bars={p.klines?.day} label="日" count={10} />
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                        <span className={getTierTagClass(p.tier)}>
                          <span className="tag-dot" />
                          {p.tier}
                        </span>
                        {p.matchedSector ? (
                          <button
                            type="button"
                            className="inline-text-link"
                            onClick={(e) => {
                              e.stopPropagation();
                              onNavigate({ kind: 'sector', sector: p.matchedSector!.sector });
                            }}
                            title={`查看板块详情：${p.matchedSector.sector}`}
                          >
                            {p.matchedSector.sector}
                          </button>
                        ) : (
                          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>未命中主线</span>
                        )}
                      </div>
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
                            {formatNetAmtWan(p.lhbControl.totalNetAmtWan)}
                          </span>
                        </div>
                      ) : (
                        <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>未上榜</span>
                      )}
                    </td>
                    <td>
                      {p.positionStage ? (
                        <span className={getPositionStageTagClass(p.positionStage)}>
                          {p.positionStage}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>-</span>
                      )}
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
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Quick Footer Entry to References */}
      {references.length > 0 && (
        <div
          className="card interactive-card"
          style={{
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
          onClick={() => onNavigate({ kind: 'references' })}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <BookOpen size={14} style={{ color: 'var(--text-secondary)' }} />
            <span style={{ fontWeight: 600, fontSize: 12.5 }}>参考信源与行情原始链接</span>
            <span className="tag tag-gray mono">{references.length} 条</span>
          </div>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            全部信源
            <ArrowRight size={12} />
          </span>
        </div>
      )}
    </div>
  );
};
