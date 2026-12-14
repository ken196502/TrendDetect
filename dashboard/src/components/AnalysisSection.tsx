import React from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Compass,
  Crosshair,
  Globe,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import type { Tier, WeeklyPick, WeeklyPicksData } from '../types';
import {
  DIMENSION_LABELS,
  getActiveDimensionKeys,
  getSectorMaxScore,
  getSectorTier,
  getSignalTagClass,
  getTierTagClass,
} from '../utils/format';
import { CitationText } from './CitationText';

interface AnalysisSectionProps {
  data: WeeklyPicksData;
  onSelectPick: (pick: WeeklyPick) => void;
}

const TIER_DOT_COLORS: Record<Tier, string> = {
  主攻: '#2f7d4d',
  观察: '#d9730d',
  规避: '#df5452',
  未命中: '#9b9a97',
};

export const AnalysisSection: React.FC<AnalysisSectionProps> = ({ data, onSelectPick }) => {
  const { globalMarket, conclusion, sectors, picks, references } = data;
  const activeDimKeys = React.useMemo(() => getActiveDimensionKeys(sectors), [sectors]);
  const [expandedSectors, setExpandedSectors] = React.useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    if (sectors[0]) init[sectors[0].sector] = true;
    if (sectors[1]) init[sectors[1].sector] = true;
    return init;
  });
  const [hoveredPick, setHoveredPick] = React.useState<WeeklyPick | null>(null);
  const [scatterTierFilter, setScatterTierFilter] = React.useState<Tier | 'ALL'>('ALL');

  const toggleSector = (name: string) => {
    setExpandedSectors((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const scatterPicks = React.useMemo(() => {
    if (scatterTierFilter === 'ALL') return picks;
    return picks.filter((p) => p.tier === scatterTierFilter);
  }, [picks, scatterTierFilter]);

  // SVG Scatter geometry
  const W = 560;
  const H = 260;
  const PAD = { top: 20, right: 20, bottom: 32, left: 38 };
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  const toX = (newsScore: number) => PAD.left + (Math.max(0, Math.min(100, newsScore)) / 100) * plotW;
  const toY = (momentumScore: number) => PAD.top + plotH - (Math.max(0, Math.min(100, momentumScore)) / 100) * plotH;

  return (
    <div className="section-block" style={{ gap: 18 }}>
      {/* Executive Conclusion & Strategy Callouts */}
      <div className="grid-2">
        <div className="callout">
          <Compass size={16} className="callout-icon" />
          <div className="callout-body">
            <div className="callout-title">核心研判结论</div>
            <div>
              <CitationText text={conclusion.summary} references={references} />
            </div>
          </div>
        </div>

        <div className="callout callout-warn">
          <ShieldAlert size={16} className="callout-icon" style={{ color: '#93291e' }} />
          <div className="callout-body">
            <div className="callout-title" style={{ color: '#93291e' }}>
              次日 / 下周作战策略与风控失效信号
            </div>
            <div>
              <CitationText text={conclusion.next_day_strategy} references={references} />
            </div>
          </div>
        </div>
      </div>

      {/* Global Market & A-Share Cycle */}
      <div className="section-block">
        <div className="section-heading">
          <h2 className="section-title">
            <Globe size={15} />
            全球宏观与 A 股情绪传导
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span className="tag tag-gray">格局: {globalMarket.regime}</span>
            <span className="tag tag-amber">风险偏好: {globalMarket.risk_appetite}</span>
            <span className="tag tag-red">A股周期: {globalMarket.a_share_cycle}</span>
          </div>
        </div>

        <div className="grid-2">
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 12.5, color: 'var(--text-primary)', lineHeight: 1.6 }}>
              <CitationText text={globalMarket.summary} references={references} />
            </div>
            <div
              style={{
                borderTop: '1px solid var(--border)',
                paddingTop: 8,
                fontSize: 12,
                color: 'var(--text-secondary)',
                lineHeight: 1.6,
              }}
            >
              <strong style={{ color: 'var(--text-primary)' }}>A股情绪传导：</strong>
              <CitationText text={globalMarket.a_share_impact} references={references} />
            </div>
          </div>

          <div className="table-wrap">
            <table className="notion-table">
              <thead>
                <tr>
                  <th style={{ width: 100 }}>资产</th>
                  <th style={{ width: 62 }}>信号</th>
                  <th>表现与驱动</th>
                </tr>
              </thead>
              <tbody>
                {globalMarket.assets.map((item) => (
                  <tr key={item.asset}>
                    <td style={{ fontWeight: 600, verticalAlign: 'top' }}>{item.asset}</td>
                    <td style={{ verticalAlign: 'top' }}>
                      <span className={getSignalTagClass(item.signal)}>
                        <span className="tag-dot" />
                        {item.signal}
                      </span>
                    </td>
                    <td style={{ lineHeight: 1.5 }}>
                      <div>
                        <CitationText text={item.performance} references={references} />
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                        <CitationText text={item.driver} references={references} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Momentum vs News Quadrant Scatter Plot */}
      <div className="section-block">
        <div className="section-heading">
          <h2 className="section-title">
            <Crosshair size={15} />
            动量分 × 资讯分 四象限分布
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
            {(['ALL', '主攻', '观察', '规避', '未命中'] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={`btn ${scatterTierFilter === t ? 'btn-primary' : 'btn-ghost'}`}
                style={{ padding: '2px 8px', fontSize: 11.5 }}
                onClick={() => setScatterTierFilter(t)}
              >
                {t === 'ALL' ? '全部' : t}
              </button>
            ))}
          </div>
        </div>

        <div className="card" style={{ padding: '12px 14px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
            <div style={{ flex: '1 1 480px', minWidth: 280 }}>
              <svg
                viewBox={`0 0 ${W} ${H}`}
                style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
              >
                {/* Quadrant background */}
                <rect
                  x={toX(60)}
                  y={PAD.top}
                  width={toX(100) - toX(60)}
                  height={toY(60) - PAD.top}
                  fill="rgba(47, 125, 77, 0.045)"
                />
                {/* Grid lines */}
                {[0, 20, 40, 60, 80, 100].map((v) => (
                  <g key={v}>
                    <line
                      x1={toX(v)}
                      y1={PAD.top}
                      x2={toX(v)}
                      y2={PAD.top + plotH}
                      stroke={v === 60 ? '#d2d2cc' : '#efefed'}
                      strokeDasharray={v === 60 ? '3 3' : undefined}
                    />
                    <line
                      x1={PAD.left}
                      y1={toY(v)}
                      x2={PAD.left + plotW}
                      y2={toY(v)}
                      stroke={v === 60 ? '#d2d2cc' : '#efefed'}
                      strokeDasharray={v === 60 ? '3 3' : undefined}
                    />
                    <text
                      x={toX(v)}
                      y={H - 12}
                      textAnchor="middle"
                      fontSize="10"
                      fill="#9b9a97"
                      fontFamily="var(--font-mono)"
                    >
                      {v}
                    </text>
                    <text
                      x={PAD.left - 8}
                      y={toY(v) + 3}
                      textAnchor="end"
                      fontSize="10"
                      fill="#9b9a97"
                      fontFamily="var(--font-mono)"
                    >
                      {v}
                    </text>
                  </g>
                ))}

                {/* Axis labels */}
                <text x={PAD.left + plotW / 2} y={H - 1} textAnchor="middle" fontSize="10.5" fill="#6b6a65">
                  资讯催化分 (News Score)
                </text>
                <text
                  x={11}
                  y={PAD.top + plotH / 2}
                  textAnchor="middle"
                  fontSize="10.5"
                  fill="#6b6a65"
                  transform={`rotate(-90, 11, ${PAD.top + plotH / 2})`}
                >
                  多头动量分 (Momentum)
                </text>

                {/* Quadrant annotations */}
                <text x={toX(98)} y={PAD.top + 13} textAnchor="end" fontSize="10" fill="#2f7d4d" fontWeight="600">
                  双高核心区 (强动量 + 强主线)
                </text>
                <text x={PAD.left + 6} y={PAD.top + 13} textAnchor="start" fontSize="10" fill="#787774">
                  独立强动量区
                </text>
                <text x={toX(98)} y={PAD.top + plotH - 6} textAnchor="end" fontSize="10" fill="#787774">
                  主线低位潜伏区
                </text>

                {/* Data points */}
                {scatterPicks.map((p) => {
                  const cx = toX(p.newsScore);
                  const cy = toY(p.momentumScore);
                  const r = Math.min(8, 3.2 + p.maxBoardCount * 0.75);
                  const isHovered = hoveredPick?.code === p.code;
                  return (
                    <circle
                      key={p.code}
                      cx={cx}
                      cy={cy}
                      r={isHovered ? r + 2 : r}
                      fill={TIER_DOT_COLORS[p.tier]}
                      fillOpacity={isHovered ? 0.95 : 0.65}
                      stroke={isHovered ? '#37352f' : '#ffffff'}
                      strokeWidth={isHovered ? 1.5 : 0.8}
                      style={{ cursor: 'pointer' }}
                      onMouseEnter={() => setHoveredPick(p)}
                      onMouseLeave={() => setHoveredPick(null)}
                      onClick={() => onSelectPick(p)}
                    />
                  );
                })}
              </svg>
            </div>

            {/* Right Hover Inspector */}
            <div
              style={{
                flex: '0 0 230px',
                borderLeft: '1px solid var(--border)',
                paddingLeft: 14,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                minHeight: 190,
              }}
            >
              <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                点位说明与悬停预览
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 11 }}>
                {(['主攻', '观察', '规避', '未命中'] as Tier[]).map((t) => (
                  <span key={t} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 99,
                        background: TIER_DOT_COLORS[t],
                        display: 'inline-block',
                      }}
                    />
                    {t}
                  </span>
                ))}
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                圆点大小代表近 2 周最高连板高度，点击任意点位将在新窗口打开雪球个股页。
              </div>

              {hoveredPick ? (
                <div
                  style={{
                    marginTop: 4,
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <strong>
                      #{hoveredPick.rank} {hoveredPick.name}
                    </strong>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {hoveredPick.code}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 6, fontSize: 11.5 }} className="mono">
                    <span>综合 {hoveredPick.finalScore.toFixed(1)}</span>
                    <span>动量 {hoveredPick.momentumScore.toFixed(1)}</span>
                    <span>资讯 {hoveredPick.newsScore.toFixed(0)}</span>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    {hoveredPick.matchedSector?.sector ?? '未命中主线'} · 最高 {hoveredPick.maxBoardCount} 板
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    marginTop: 4,
                    padding: '10px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px dashed var(--border)',
                    fontSize: 11.5,
                    color: 'var(--text-muted)',
                  }}
                >
                  将鼠标移至左侧散点查看标的评分
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Sectors Detailed Multi-Dim Breakdown (Notion Toggle List) */}
      <div className="section-block">
        <div className="section-heading">
          <h2 className="section-title">
            <TrendingUp size={15} />
            热点板块 {activeDimKeys.length} 维深度拆解
          </h2>
          <span className="section-subtitle">点击展开每条评分依据与风险提示，文中数字角标可直接跳转原始信源</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {sectors.map((sec) => {
            const isOpen = !!expandedSectors[sec.sector];
            const tier = getSectorTier(sec.sector, conclusion);
            const secMax = getSectorMaxScore(sec.scores);
            return (
              <div key={sec.sector} className="toggle-item">
                <button
                  type="button"
                  className="toggle-header"
                  onClick={() => toggleSector(sec.sector)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    {isOpen ? (
                      <ChevronDown size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                    ) : (
                      <ChevronRight size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                    )}
                    <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>
                      #{sec.rank}
                    </span>
                    <span style={{ fontWeight: 600, fontSize: 13.5 }}>{sec.sector}</span>
                    <span className={getTierTagClass(tier)}>
                      <span className="tag-dot" />
                      {tier}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                    <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>
                      {sec.total_score}/{secMax}
                    </span>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      均分 {sec.average_score.toFixed(1)}
                    </span>
                  </div>
                </button>

                {isOpen && (
                  <div className="toggle-body">
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                      <strong style={{ color: 'var(--text-primary)' }}>龙头与催化：</strong>
                      <CitationText text={sec.leaders_or_catalyst} references={references} />
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {activeDimKeys.map((k) => {
                        const dim = sec.scores[k];
                        if (!dim) return null;
                        return (
                          <div
                            key={k}
                            style={{
                              display: 'grid',
                              gridTemplateColumns: '84px 54px 1fr',
                              gap: 10,
                              alignItems: 'baseline',
                              fontSize: 12,
                              background: 'var(--bg)',
                              border: '1px solid var(--border)',
                              borderRadius: 'var(--radius-sm)',
                              padding: '6px 10px',
                            }}
                          >
                            <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                              {DIMENSION_LABELS[k]}
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                              <span className="mono" style={{ fontWeight: 600 }}>
                                {dim.score}/5
                              </span>
                              <div
                                style={{
                                  width: 24,
                                  height: 4,
                                  background: 'var(--border)',
                                  borderRadius: 99,
                                  overflow: 'hidden',
                                }}
                              >
                                <div
                                  style={{
                                    width: `${(dim.score / 5) * 100}%`,
                                    height: '100%',
                                    background:
                                      dim.score >= 4
                                        ? '#2f7d4d'
                                        : dim.score <= 2
                                          ? '#df5452'
                                          : '#6b6a65',
                                  }}
                                />
                              </div>
                            </div>
                            <span style={{ color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                              <CitationText text={dim.reason} references={references} />
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 6,
                        fontSize: 12,
                        color: '#93291e',
                        background: '#fff5f4',
                        border: '1px solid #f7dcd8',
                        borderRadius: 'var(--radius-sm)',
                        padding: '7px 10px',
                      }}
                    >
                      <AlertTriangle size={13} style={{ marginTop: 2, flexShrink: 0 }} />
                      <span>
                        <strong>风险提示：</strong>
                        <CitationText text={sec.risk} references={references} />
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
