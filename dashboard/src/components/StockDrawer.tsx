import React from 'react';
import {
  Activity,
  AlertTriangle,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Crown,
  Flame,
  Hash,
  Layers,
  Tag,
  TrendingUp,
  X,
} from 'lucide-react';
import type { ReferenceItem, WeeklyPick } from '../types';
import {
  DIMENSION_KEYS,
  DIMENSION_LABELS,
  formatPct,
  getPositionStageTagClass,
  getTierTagClass,
} from '../utils/format';
import { CitationText } from './CitationText';

interface StockDrawerProps {
  pick: WeeklyPick | null;
  references: ReferenceItem[];
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
}

export const StockDrawer: React.FC<StockDrawerProps> = ({
  pick,
  references,
  onClose,
  onPrev,
  onNext,
}) => {
  React.useEffect(() => {
    if (!pick) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pick, onClose]);

  if (!pick) return null;

  const isLeader = pick.matchedSector?.isDirectLeader || pick.tags.includes('报告点名龙头');

  return (
    <>
      <div className="drawer-backdrop" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label={`${pick.name} 详情`}>
        <div className="drawer-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button type="button" className="btn btn-ghost" onClick={onClose} title="关闭 (Esc)">
              <X size={14} />
            </button>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>侧边预览 · #{pick.rank}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {onPrev && (
              <button type="button" className="btn btn-ghost" onClick={onPrev} title="上一只">
                <ChevronLeft size={14} />
              </button>
            )}
            {onNext && (
              <button type="button" className="btn btn-ghost" onClick={onNext} title="下一只">
                <ChevronRight size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="drawer-content">
          {/* Header */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>{pick.name}</h2>
                <span className="mono" style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  {pick.code}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                {isLeader && (
                  <span className="tag tag-blue">
                    <Crown size={10} />
                    报告点名龙头
                  </span>
                )}
                <span className={getTierTagClass(pick.tier)}>
                  <span className="tag-dot" />
                  {pick.tier}
                </span>
              </div>
            </div>

            {pick.tags.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {pick.tags.map((t) => (
                  <span
                    key={t}
                    className={`tag ${t.includes('规避') ? 'tag-red' : t.includes('主攻') ? 'tag-green' : t.includes('龙头') ? 'tag-blue' : 'tag-gray'}`}
                  >
                    {t}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Score Breakdown */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>综合潜力评分</span>
              <span className="mono" style={{ fontSize: 22, fontWeight: 700 }}>
                {pick.finalScore.toFixed(1)}
              </span>
            </div>

            {[
              { label: '多头动量分 (45%)', val: pick.momentumScore, color: '#2f7d4d' },
              { label: '资讯持续性分 (45%)', val: pick.newsScore, color: '#2383e2' },
              { label: '低位位置/活跃分 (10%)', val: pick.activityScore, color: '#d9730d' },
            ].map((item) => (
              <div key={item.label} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
                  <span style={{ color: 'var(--text-secondary)' }}>{item.label}</span>
                  <span className="mono" style={{ fontWeight: 600 }}>{item.val.toFixed(1)}</span>
                </div>
                <div style={{ height: 5, background: 'var(--border)', borderRadius: 99, overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${Math.min(100, Math.max(0, item.val))}%`,
                      height: '100%',
                      background: item.color,
                      borderRadius: 99,
                    }}
                  />
                </div>
              </div>
            ))}

            <div
              style={{
                borderTop: '1px solid var(--border)',
                paddingTop: 8,
                display: 'flex',
                flexDirection: 'column',
                gap: 5,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11.5 }}>
                <span style={{ color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  位置与追高风控
                  {pick.positionStage && (
                    <span className={getPositionStageTagClass(pick.positionStage)}>
                      {pick.positionStage}
                    </span>
                  )}
                </span>
                <span
                  className="mono"
                  style={{
                    fontWeight: 600,
                    color: (pick.riskPenalty ?? 0) > 0 ? 'var(--tag-red-fg)' : 'var(--tag-green-fg)',
                  }}
                >
                  {(pick.riskPenalty ?? 0) > 0 ? `-${pick.riskPenalty!.toFixed(1)} 分` : '无扣分'}
                </span>
              </div>
              {pick.riskReasons && pick.riskReasons.length > 0 && (
                <div style={{ fontSize: 11, color: '#93291e', lineHeight: 1.5 }}>
                  {pick.riskReasons.join('；')}
                </div>
              )}
            </div>
          </div>

          {/* Properties (Notion Page Properties style) */}
          <div className="prop-list" style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
            <div className="prop-row">
              <span className="prop-key"><Layers size={12} /> 命中主线</span>
              <span className="prop-val" style={{ fontWeight: 500 }}>
                {pick.matchedSector
                  ? `${pick.matchedSector.sector} (#${pick.matchedSector.rank} · ${pick.matchedSector.totalScore}/25)`
                  : '未命中热点主线'}
              </span>
            </div>
            <div className="prop-row">
              <span className="prop-key"><Flame size={12} /> 涨停基因</span>
              <span className="prop-val mono">
                最高 {pick.maxBoardCount} 板 · 近 2 周 {pick.limitUpCount} 次 ({pick.latestBoards || '-'})
              </span>
            </div>
            <div className="prop-row">
              <span className="prop-key"><Calendar size={12} /> 最近涨停</span>
              <span className="prop-val mono">{pick.latestLimitUpDate || '-'}</span>
            </div>
            <div className="prop-row">
              <span className="prop-key"><Activity size={12} /> 涨停原因</span>
              <span className="prop-val">{pick.latestReason || '-'}</span>
            </div>
            <div className="prop-row">
              <span className="prop-key"><Tag size={12} /> 所属概念</span>
              <span className="prop-val" style={{ color: 'var(--text-secondary)' }}>
                {pick.latestSectors || '-'}
              </span>
            </div>
          </div>

          {/* Momentum Metrics */}
          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5 }}>
              <TrendingUp size={13} />
              多空动量指标
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
              {[
                { label: '多空净优势', val: formatPct(pick.bullBearEdge, 2) },
                { label: '总多头分', val: formatPct(pick.bullTotal, 2) },
                { label: '总空头分', val: formatPct(pick.bearTotal, 2) },
                { label: '日多头', val: formatPct(pick.dayBull, 2) },
                { label: '周多头', val: formatPct(pick.weekBull, 2) },
                { label: '月多头', val: formatPct(pick.monthBull, 2) },
              ].map((m) => (
                <div
                  key={m.label}
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '6px 8px',
                    background: 'var(--bg-elevated)',
                  }}
                >
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{m.label}</div>
                  <div className="mono" style={{ fontSize: 12.5, fontWeight: 600, marginTop: 2 }}>
                    {m.val}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Matched Sector Deep Info */}
          {pick.matchedSector && (
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5 }}>
                <Hash size={13} />
                所属主线分析 · {pick.matchedSector.sector}
              </div>

              {pick.matchedSector.matchedKeywords.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>命中词:</span>
                  {pick.matchedSector.matchedKeywords.map((kw) => (
                    <span key={kw} className="tag tag-purple">
                      {kw}
                    </span>
                  ))}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 5 }}>
                {DIMENSION_KEYS.map((k) => {
                  const s = pick.matchedSector!.dimensionScores[k].score;
                  return (
                    <div
                      key={k}
                      style={{
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-sm)',
                        padding: '5px 4px',
                        textAlign: 'center',
                        background: 'var(--bg-subtle)',
                      }}
                    >
                      <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{DIMENSION_LABELS[k]}</div>
                      <div className="mono" style={{ fontSize: 13, fontWeight: 700, marginTop: 2 }}>
                        {s}/5
                      </div>
                    </div>
                  );
                })}
              </div>

              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                <strong style={{ color: 'var(--text-primary)' }}>板块龙头与催化：</strong>
                <CitationText text={pick.matchedSector.leadersOrCatalyst} references={references} />
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 6,
                  fontSize: 11.5,
                  color: '#93291e',
                  background: '#fff5f4',
                  border: '1px solid #f7dcd8',
                  borderRadius: 'var(--radius-sm)',
                  padding: '7px 9px',
                  lineHeight: 1.5,
                }}
              >
                <AlertTriangle size={13} style={{ marginTop: 2, flexShrink: 0 }} />
                <span>
                  <CitationText text={pick.matchedSector.risk} references={references} />
                </span>
              </div>
            </div>
          )}
        </div>
      </aside>
    </>
  );
};
