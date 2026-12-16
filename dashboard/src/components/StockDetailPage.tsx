import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Crown,
  ExternalLink,
  Flame,
  Layers,
  ShieldAlert,
  Sparkles,
  Star,
  TrendingUp,
} from 'lucide-react';
import type { PickKLine, WeeklyPicksData } from '../types';
import type { AppRoute } from '../utils/router';
import {
  formatNetAmtWan,
  formatPct,
  formatShortDate,
  getControlLevelTagClass,
  getPositionStageTagClass,
  getSectorMaxScore,
  getTierTagClass,
  getXueqiuStockUrl,
} from '../utils/format';

interface StockDetailPageProps {
  data: WeeklyPicksData;
  code: string;
  from?: string;
  onNavigate: (route: AppRoute) => void;
  onGoBack: () => void;
}

type KlinePeriod = 'day' | 'week' | 'month';

const DetailedKlineChart: React.FC<{ bars: PickKLine[]; periodLabel: string }> = ({
  bars,
  periodLabel,
}) => {
  const [hoveredIdx, setHoveredIdx] = React.useState<number | null>(null);

  if (!bars || bars.length === 0) {
    return (
      <div style={{ padding: '28px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
        暂无{periodLabel} K 线数据
      </div>
    );
  }

  const W = 680;
  const H = 220;
  const PAD = { top: 14, right: 48, bottom: 24, left: 10 };
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  let min = Infinity;
  let max = -Infinity;
  for (const b of bars) {
    min = Math.min(min, b.low, b.open, b.close);
    max = Math.max(max, b.high, b.open, b.close);
  }
  const range = max - min;
  const padPrice = range > 0 ? range * 0.06 : Math.max(0.5, min * 0.05);
  min -= padPrice;
  max += padPrice;

  const toY = (price: number) => PAD.top + plotH - ((price - min) / (max - min)) * plotH;
  const slot = plotW / bars.length;
  const bodyW = Math.max(4, Math.min(18, slot * 0.62));

  const activeBar = hoveredIdx !== null ? bars[hoveredIdx] : bars[bars.length - 1];
  const prevBar =
    hoveredIdx !== null
      ? hoveredIdx > 0
        ? bars[hoveredIdx - 1]
        : null
      : bars.length > 1
        ? bars[bars.length - 2]
        : null;
  const refClose = prevBar?.close ?? activeBar.open;
  const chgPct = refClose > 0 ? ((activeBar.close - refClose) / refClose) * 100 : 0;

  const gridLevels = [0, 0.25, 0.5, 0.75, 1].map((t) => min + t * (max - min));
  const tickStep = Math.max(1, Math.ceil(bars.length / 6));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {/* OHLC Readout Bar */}
      <div className="kline-readout mono">
        <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{activeBar.date}</span>
        <span>开 {activeBar.open.toFixed(2)}</span>
        <span>高 {activeBar.high.toFixed(2)}</span>
        <span>低 {activeBar.low.toFixed(2)}</span>
        <span>收 {activeBar.close.toFixed(2)}</span>
        <span style={{ fontWeight: 600, color: chgPct > 0 ? '#df5452' : chgPct < 0 ? '#2f7d4d' : 'var(--text-secondary)' }}>
          {chgPct > 0 ? '+' : ''}
          {chgPct.toFixed(2)}%
        </span>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{ width: '100%', height: 'auto', display: 'block', userSelect: 'none' }}
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {/* Horizontal Grid & Right Price Axis */}
        {gridLevels.map((price, idx) => {
          const y = toY(price);
          return (
            <g key={idx}>
              <line x1={PAD.left} x2={PAD.left + plotW} y1={y} y2={y} stroke="#efefed" strokeWidth={1} />
              <text
                x={PAD.left + plotW + 6}
                y={y + 3}
                fontSize={10}
                fill="#9b9a97"
                fontFamily="var(--font-mono)"
              >
                {price.toFixed(2)}
              </text>
            </g>
          );
        })}

        {/* Candlesticks */}
        {bars.map((bar, idx) => {
          const cx = PAD.left + slot * idx + slot / 2;
          const up = bar.close >= bar.open;
          const flat = bar.close === bar.open;
          const color = flat ? '#787774' : up ? '#df5452' : '#2f7d4d';
          const yOpen = toY(bar.open);
          const yClose = toY(bar.close);
          const bodyTop = Math.min(yOpen, yClose);
          const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
          const isHovered = hoveredIdx === idx;

          return (
            <g
              key={`${bar.date}-${idx}`}
              onMouseEnter={() => setHoveredIdx(idx)}
              style={{ cursor: 'crosshair' }}
            >
              {/* Invisible hover column hit target */}
              <rect
                x={PAD.left + slot * idx}
                y={PAD.top}
                width={slot}
                height={plotH}
                fill={isHovered ? 'rgba(55, 53, 47, 0.05)' : 'transparent'}
              />
              {isHovered && (
                <line
                  x1={cx}
                  x2={cx}
                  y1={PAD.top}
                  y2={PAD.top + plotH}
                  stroke="#b4b3ae"
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
              )}
              <line x1={cx} x2={cx} y1={toY(bar.high)} y2={toY(bar.low)} stroke={color} strokeWidth={1.2} />
              <rect x={cx - bodyW / 2} y={bodyTop} width={bodyW} height={bodyH} fill={color} rx={0.8} />

              {(idx % tickStep === 0 || idx === bars.length - 1) && (
                <text
                  x={cx}
                  y={H - 6}
                  textAnchor="middle"
                  fontSize={9.5}
                  fill="#9b9a97"
                  fontFamily="var(--font-mono)"
                >
                  {formatShortDate(bar.date)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const StockDetailPage: React.FC<StockDetailPageProps> = ({
  data,
  code,
  from,
  onNavigate,
  onGoBack,
}) => {
  const { picks, sectors } = data;
  const [klinePeriod, setKlinePeriod] = React.useState<KlinePeriod>('day');

  // If entered from a specific sector, prev/next iterates within that sector; otherwise all picks
  const fromSectorName = from?.startsWith('sector:') ? from.slice('sector:'.length) : undefined;
  const peerList = React.useMemo(() => {
    if (fromSectorName) {
      const inSector = picks.filter((p) => p.matchedSector?.sector === fromSectorName);
      if (inSector.length > 0) return inSector;
    }
    return picks;
  }, [picks, fromSectorName]);

  const pick = React.useMemo(() => picks.find((p) => p.code === code) ?? null, [picks, code]);
  const peerIdx = React.useMemo(() => peerList.findIndex((p) => p.code === code), [peerList, code]);
  const prevPick = peerIdx > 0 ? peerList[peerIdx - 1] : null;
  const nextPick = peerIdx >= 0 && peerIdx < peerList.length - 1 ? peerList[peerIdx + 1] : null;

  if (!pick) {
    return (
      <div className="section-block" style={{ gap: 14 }}>
        <div className="detail-nav-row">
          <button type="button" className="btn" onClick={onGoBack}>
            <ArrowLeft size={13} />
            返回上一级
          </button>
        </div>
        <div className="callout callout-warn">
          <AlertTriangle size={16} className="callout-icon" style={{ color: '#93291e' }} />
          <div className="callout-body">
            <div className="callout-title" style={{ color: '#93291e' }}>未找到该个股数据</div>
            <p style={{ margin: '4px 0 10px' }}>当前榜单中不存在代码为「{code}」的标的。</p>
            <button type="button" className="btn btn-primary" onClick={() => onNavigate({ kind: 'picks' })}>
              返回完整潜力榜单
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isLeader = pick.matchedSector?.isDirectLeader || pick.tags.includes('报告点名龙头');
  const conceptList = pick.latestSectors
    ? pick.latestSectors
        .split(/[、,，/]/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const fullSectorReport = pick.matchedSector
    ? sectors.find((s) => s.sector === pick.matchedSector!.sector)
    : undefined;

  const currentBars: PickKLine[] =
    klinePeriod === 'day'
      ? pick.klines?.day ?? []
      : klinePeriod === 'week'
        ? pick.klines?.week ?? []
        : pick.klines?.month ?? [];

  return (
    <div className="section-block" style={{ gap: 16 }}>
      {/* Top Action & Prev/Next Bar */}
      <div className="detail-nav-row">
        <button type="button" className="btn" onClick={onGoBack}>
          <ArrowLeft size={13} />
          {fromSectorName ? `返回 ${fromSectorName}` : '返回上一级'}
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <a
            href={getXueqiuStockUrl(pick.code)}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary"
          >
            <ExternalLink size={12} />
            雪球行情
          </a>
          {pick.lhbControl?.detailUrl && (
            <a
              href={pick.lhbControl.detailUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn"
            >
              <ExternalLink size={12} />
              龙虎榜明细
            </a>
          )}
          <div className="btn-group">
            <button
              type="button"
              className="btn"
              disabled={!prevPick}
              onClick={() => prevPick && onNavigate({ kind: 'stock', code: prevPick.code, from })}
              title={prevPick ? `上一只：${prevPick.name}` : '已是第一只'}
            >
              <ChevronLeft size={13} />
              <span className="hide-xs">{prevPick ? prevPick.name : '上一只'}</span>
            </button>
            <button
              type="button"
              className="btn"
              disabled={!nextPick}
              onClick={() => nextPick && onNavigate({ kind: 'stock', code: nextPick.code, from })}
              title={nextPick ? `下一只：${nextPick.name}` : '已是最后一只'}
            >
              <span className="hide-xs">{nextPick ? nextPick.name : '下一只'}</span>
              <ChevronRight size={13} />
            </button>
          </div>
        </div>
      </div>

      {/* Stock Hero Card */}
      <div className="card detail-hero">
        <div className="detail-hero-top">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span className="tag tag-gray mono">榜单 #{pick.rank}</span>
              <span className={getTierTagClass(pick.tier)}>
                {pick.tier === '主攻' ? <Flame size={10} /> : <span className="tag-dot" />}
                {pick.tier}
              </span>
              {pick.positionStage && (
                <span className={getPositionStageTagClass(pick.positionStage)}>
                  {pick.positionStage}
                </span>
              )}
              {isLeader && (
                <span className="tag tag-blue">
                  <Crown size={10} />
                  报告点名龙头
                </span>
              )}
              {pick.tags
                .filter((t) => t !== '报告点名龙头' && t !== pick.positionStage)
                .map((tag) => (
                  <span key={tag} className={`tag ${tag.includes('规避') ? 'tag-red' : 'tag-gray'}`}>
                    {tag}
                  </span>
                ))}
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
              <h1 className="detail-title">{pick.name}</h1>
              <span className="mono" style={{ fontSize: 14, color: 'var(--text-muted)' }}>
                {pick.code}
              </span>
            </div>
          </div>

          <div className="detail-score-summary">
            <div className="detail-score-pill">
              <span className="detail-score-label">综合分</span>
              <span className="detail-score-val mono" style={{ color: 'var(--text-primary)' }}>
                {pick.finalScore.toFixed(1)}
              </span>
            </div>
            <div className="detail-score-pill">
              <span className="detail-score-label">动量分</span>
              <span
                className="detail-score-val mono"
                style={{ color: pick.momentumScore >= 80 ? 'var(--tag-green-fg)' : undefined }}
              >
                {pick.momentumScore.toFixed(1)}
              </span>
            </div>
            <div className="detail-score-pill">
              <span className="detail-score-label">资讯分</span>
              <span className="detail-score-val mono">{pick.newsScore.toFixed(0)}</span>
            </div>
            <div className="detail-score-pill">
              <span className="detail-score-label">活跃度</span>
              <span className="detail-score-val mono">{pick.activityScore.toFixed(0)}</span>
            </div>
            <div className="detail-score-pill">
              <span className="detail-score-label">多空净优势</span>
              <span
                className="detail-score-val mono"
                style={{ color: pick.bullBearEdge >= 0.5 ? 'var(--tag-green-fg)' : undefined }}
              >
                {formatPct(pick.bullBearEdge, 1)}
              </span>
            </div>
          </div>
        </div>

        {(pick.riskPenalty ?? 0) > 0 && (
          <div className="callout callout-warn" style={{ marginTop: 12, padding: '8px 12px' }}>
            <ShieldAlert size={14} className="callout-icon" style={{ color: '#93291e' }} />
            <div className="callout-body" style={{ fontSize: 12 }}>
              <strong style={{ color: '#93291e' }}>
                风险扣分 -{pick.riskPenalty!.toFixed(1)} 分：
              </strong>
              <span>{pick.riskReasons?.join('；') || '高位连板或风险题材折减'}</span>
            </div>
          </div>
        )}
      </div>

      {/* Interactive Multi-Period K-Line Panel */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="section-heading">
          <h2 className="section-title">
            <TrendingUp size={15} />
            多周期 K 线走势
          </h2>
          <div className="btn-group">
            {(
              [
                { key: 'day', label: `日K (${pick.klines?.day?.length ?? 0})` },
                { key: 'week', label: `周K (${pick.klines?.week?.length ?? 0})` },
                { key: 'month', label: `月K (${pick.klines?.month?.length ?? 0})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                className={`btn ${klinePeriod === tab.key ? 'btn-primary' : ''}`}
                onClick={() => setKlinePeriod(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <DetailedKlineChart
          key={`${pick.code}-${klinePeriod}`}
          bars={currentBars}
          periodLabel={klinePeriod === 'day' ? '日' : klinePeriod === 'week' ? '周' : '月'}
        />

        {/* Momentum Sub-Metrics */}
        <div className="momentum-strip">
          <div className="momentum-chip">
            <span className="metric-label">趋势方向</span>
            <span className="mono metric-val">{pick.direction}</span>
          </div>
          <div className="momentum-chip">
            <span className="metric-label">多头总分</span>
            <span className="mono metric-val">{pick.bullTotal.toFixed(2)}</span>
          </div>
          <div className="momentum-chip">
            <span className="metric-label">空头总分</span>
            <span className="mono metric-val">{pick.bearTotal.toFixed(2)}</span>
          </div>
          <div className="momentum-chip">
            <span className="metric-label">日/周/月多头</span>
            <span className="mono metric-val">
              {pick.dayBull.toFixed(2)} / {pick.weekBull.toFixed(2)} / {pick.monthBull.toFixed(2)}
            </span>
          </div>
        </div>
      </div>

      {/* 2-Column Details: Limit-Up Catalyst + LHB Control */}
      <div className="grid-2">
        {/* Limit-Up DNA */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="section-heading">
            <h2 className="section-title">
              <Sparkles size={14} />
              涨停基因与催化逻辑
            </h2>
            <span className="tag tag-gray mono">{pick.latestBoards || `${pick.maxBoardCount}板`}</span>
          </div>

          <div className="kv-grid">
            <div className="kv-item">
              <span className="kv-label">近 2 周涨停</span>
              <span className="kv-val mono">{pick.limitUpCount} 次</span>
            </div>
            <div className="kv-item">
              <span className="kv-label">最高连板</span>
              <span className="kv-val mono">{pick.maxBoardCount} 板</span>
            </div>
            <div className="kv-item">
              <span className="kv-label">最近涨停日</span>
              <span className="kv-val mono">{pick.latestLimitUpDate || '-'}</span>
            </div>
          </div>

          <div style={{ fontSize: 12.5, lineHeight: 1.6, color: 'var(--text-primary)' }}>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 3 }}>涨停原因</div>
            <div>{pick.latestReason || '暂无记录'}</div>
          </div>

          {conceptList.length > 0 && (
            <div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 5 }}>所属概念标签</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {conceptList.map((c) => (
                  <span key={c} className="tag tag-gray">
                    {c}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* LHB Control Card */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="section-heading">
            <h2 className="section-title">
              <Activity size={14} />
              龙虎榜主力控盘评估
            </h2>
            {pick.lhbControl && (
              <span className={getControlLevelTagClass(pick.lhbControl.controlLevel)}>
                {pick.lhbControl.controlLevel}
              </span>
            )}
          </div>

          {pick.lhbControl ? (
            <>
              <div className="kv-grid">
                <div className="kv-item">
                  <span className="kv-label">控盘分</span>
                  <span className="kv-val mono">{pick.lhbControl.controlScore.toFixed(0)}</span>
                </div>
                <div className="kv-item">
                  <span className="kv-label">累计净买</span>
                  <span className="kv-val mono">{formatNetAmtWan(pick.lhbControl.totalNetAmtWan)}</span>
                </div>
                <div className="kv-item">
                  <span className="kv-label">上榜次数 / 净比</span>
                  <span className="kv-val mono">
                    {pick.lhbControl.appearances}次 · {pick.lhbControl.latestNetRatio.toFixed(2)}%
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12 }}>
                <span className="tag tag-blue">{pick.lhbControl.latestSignalTag}</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, color: '#d9730d' }}>
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star
                      key={i}
                      size={12}
                      fill={i < pick.lhbControl!.rating ? '#d9730d' : 'none'}
                      stroke="#d9730d"
                    />
                  ))}
                </span>
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  最近上榜 {pick.lhbControl.latestDate}
                  {pick.lhbControl.latestSuccessRate !== null && ` · 历史胜率 ${pick.lhbControl.latestSuccessRate.toFixed(1)}%`}
                </span>
              </div>

              <div
                style={{
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '8px 10px',
                  lineHeight: 1.55,
                }}
              >
                <div>
                  <strong style={{ color: 'var(--text-primary)' }}>龙虎榜解读：</strong>
                  {pick.lhbControl.latestExplain}
                </div>
                {pick.lhbControl.note && (
                  <div style={{ marginTop: 4 }}>{pick.lhbControl.note}</div>
                )}
              </div>
            </>
          ) : (
            <div style={{ padding: '22px 10px', color: 'var(--text-muted)', fontSize: 12, textAlign: 'center' }}>
              近 10 个交易日未登上龙虎榜
            </div>
          )}
        </div>
      </div>

      {/* Matched Sector Link Card (Drills into L3 SectorDetailPage) */}
      {pick.matchedSector && (
        <div
          className="card interactive-card"
          style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
          onClick={() => onNavigate({ kind: 'sector', sector: pick.matchedSector!.sector })}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Layers size={15} style={{ color: 'var(--text-secondary)' }} />
              <span style={{ fontWeight: 600, fontSize: 13.5 }}>
                归属主线板块：{pick.matchedSector.sector}
              </span>
              <span className={getTierTagClass(pick.matchedSector.tier)}>
                <span className="tag-dot" />
                {pick.matchedSector.tier}
              </span>
              <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>
                #{pick.matchedSector.rank} · {pick.matchedSector.totalScore}/
                {fullSectorReport ? getSectorMaxScore(fullSectorReport.scores) : getSectorMaxScore(pick.matchedSector.dimensionScores)}
              </span>
            </div>
            <span className="btn" style={{ pointerEvents: 'none' }}>
              进入板块深度详情
              <ArrowRight size={12} />
            </span>
          </div>

          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            {pick.matchedSector.leadersOrCatalyst.replace(/\[\d+\]/g, '')}
          </div>

          {pick.matchedSector.matchedKeywords.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11 }}>
              <span style={{ color: 'var(--text-muted)' }}>命中关键词：</span>
              {pick.matchedSector.matchedKeywords.map((kw) => (
                <span key={kw} className="tag tag-gray">
                  {kw}
                </span>
              ))}
            </div>
          )}

          {pick.allMatchedSectors.length > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11 }}>
              <span style={{ color: 'var(--text-muted)' }}>同时关联板块：</span>
              {pick.allMatchedSectors.map((secName) => (
                <button
                  key={secName}
                  type="button"
                  className="btn"
                  style={{ padding: '1px 7px', fontSize: 11, height: 22 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onNavigate({ kind: 'sector', sector: secName });
                  }}
                >
                  {secName}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
