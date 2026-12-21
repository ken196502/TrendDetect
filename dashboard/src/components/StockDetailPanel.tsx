import React from 'react';
import {
  Activity,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Flame,
  Layers,
  Maximize2,
  PanelRightClose,
  ShieldAlert,
  Sparkles,
  Star,
} from 'lucide-react';
import type { WeeklyPick, WeeklyPicksData } from '../types';
import {
  buildStockCodeMap,
  formatNetAmtWan,
  formatPct,
  formatShortDate,
  getControlLevelTagClass,
  getPositionStageTagClass,
  getSectorMaxScore,
  getTierTagClass,
  getXueqiuStockUrl,
  isLeaderPick,
} from '../utils/format';
import { CitationText } from './CitationText';
import { RealtimeKlineChart } from './RealtimeKlineChart';

interface StockDetailPanelProps {
  data: WeeklyPicksData;
  pick: WeeklyPick;
  mode: 'page' | 'sidebar';
  onOpenSector: (sector: string) => void;
  onOpenFullPage?: () => void;
  onCollapse?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  prevTitle?: string;
  nextTitle?: string;
  currentSectorContext?: string;
}

export const StockDetailPanel: React.FC<StockDetailPanelProps> = ({
  data,
  pick,
  mode,
  onOpenSector,
  onOpenFullPage,
  onCollapse,
  onPrev,
  onNext,
  prevTitle,
  nextTitle,
  currentSectorContext,
}) => {
  const { sectors, references } = data;
  const stockCodes = React.useMemo(() => buildStockCodeMap(data), [data]);
  const isSidebar = mode === 'sidebar';

  const isLeader = isLeaderPick(pick);
  const conceptList = pick.latestSectors
    ? pick.latestSectors
        .split(/[、,，/]/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const fullSectorReport = pick.matchedSector
    ? sectors.find((s) => s.sector === pick.matchedSector!.sector)
    : undefined;

  const isSameSectorContext = Boolean(
    currentSectorContext && pick.matchedSector?.sector === currentSectorContext,
  );

  const extraTags = pick.tags.filter((t) => t !== '报告点名龙头' && t !== pick.positionStage);

  const renderLimitUpCard = () => (
    <div className={isSidebar ? 'detail-sidebar-section' : 'card'} style={{ display: 'flex', flexDirection: 'column', gap: isSidebar ? 8 : 10 }}>
      <div className="section-heading">
        <h2 className={isSidebar ? 'sidebar-sub-title' : 'section-title'}>
          <Sparkles size={13} />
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
          <span className="kv-val mono">{formatShortDate(pick.latestLimitUpDate)}</span>
        </div>
      </div>

      <div style={{ fontSize: 12, lineHeight: 1.6, color: 'var(--text-primary)' }}>
        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 2 }}>涨停原因</div>
        <div>{pick.latestReason || '暂无记录'}</div>
      </div>

      {conceptList.length > 0 && (
        <div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>所属概念标签</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {conceptList.map((c) => (
              <span key={c} className="tag tag-gray">
                {c}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  const renderLhbCard = () => (
    <div className={isSidebar ? 'detail-sidebar-section' : 'card'} style={{ display: 'flex', flexDirection: 'column', gap: isSidebar ? 8 : 10 }}>
      <div className="section-heading">
        <h2 className={isSidebar ? 'sidebar-sub-title' : 'section-title'}>
          <Activity size={13} />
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
              <span className="kv-label">上榜 / 净比</span>
              <span className="kv-val mono">
                {pick.lhbControl.appearances}次 · {pick.lhbControl.latestNetRatio.toFixed(1)}%
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11.5 }}>
            <span className="tag tag-blue">{pick.lhbControl.latestSignalTag}</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, color: '#d9730d' }}>
              {Array.from({ length: 5 }).map((_, i) => (
                <Star
                  key={i}
                  size={11}
                  fill={i < pick.lhbControl!.rating ? '#d9730d' : 'none'}
                  stroke="#d9730d"
                />
              ))}
            </span>
            <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {pick.lhbControl.latestDate}
              {pick.lhbControl.latestSuccessRate !== null && ` · 胜率 ${pick.lhbControl.latestSuccessRate.toFixed(1)}%`}
            </span>
          </div>

          <div
            style={{
              fontSize: 11.5,
              color: 'var(--text-secondary)',
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              padding: '7px 9px',
              lineHeight: 1.55,
            }}
          >
            <div>
              <strong style={{ color: 'var(--text-primary)' }}>龙虎榜解读：</strong>
              {pick.lhbControl.latestExplain}
            </div>
            {pick.lhbControl.note && <div style={{ marginTop: 4 }}>{pick.lhbControl.note}</div>}
          </div>
        </>
      ) : (
        <div style={{ padding: isSidebar ? '12px 8px' : '22px 10px', color: 'var(--text-muted)', fontSize: 12, textAlign: 'center' }}>
          近 10 个交易日未登上龙虎榜
        </div>
      )}
    </div>
  );

  const renderSectorCard = () => {
    if (!pick.matchedSector) return null;

    if (isSidebar && isSameSectorContext) {
      const otherSectors = pick.allMatchedSectors.filter((s) => s !== currentSectorContext);
      if (pick.matchedSector.matchedKeywords.length === 0 && otherSectors.length === 0) {
        return null;
      }
      return (
        <div className="detail-sidebar-section" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {pick.matchedSector.matchedKeywords.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', fontSize: 11 }}>
              <span style={{ color: 'var(--text-muted)' }}>命中关键词：</span>
              {pick.matchedSector.matchedKeywords.map((kw) => (
                <span key={kw} className="tag tag-gray">
                  {kw}
                </span>
              ))}
            </div>
          )}
          {otherSectors.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', fontSize: 11 }}>
              <span style={{ color: 'var(--text-muted)' }}>同时关联：</span>
              {otherSectors.map((secName) => (
                <button
                  key={secName}
                  type="button"
                  className="btn"
                  style={{ padding: '1px 6px', fontSize: 11, height: 22 }}
                  onClick={() => onOpenSector(secName)}
                >
                  {secName}
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }

    return (
      <div
        className={isSidebar ? 'detail-sidebar-section' : 'card interactive-card'}
        style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
        onClick={!isSidebar ? () => onOpenSector(pick.matchedSector!.sector) : undefined}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Layers size={14} style={{ color: 'var(--text-secondary)' }} />
            <button
              type="button"
              className="inline-text-link"
              style={{ fontWeight: 600, fontSize: isSidebar ? 12.5 : 13.5 }}
              onClick={(e) => {
                e.stopPropagation();
                onOpenSector(pick.matchedSector!.sector);
              }}
            >
              {isSidebar ? pick.matchedSector.sector : `归属主线板块：${pick.matchedSector.sector}`}
            </button>
            <span className={getTierTagClass(pick.matchedSector.tier)}>
              <span className="tag-dot" />
              {pick.matchedSector.tier}
            </span>
            <span className="mono" style={{ fontSize: 11.5, fontWeight: 600 }}>
              #{pick.matchedSector.rank} · {pick.matchedSector.totalScore}/
              {fullSectorReport
                ? getSectorMaxScore(fullSectorReport.scores)
                : getSectorMaxScore(pick.matchedSector.dimensionScores)}
            </span>
          </div>
          {isSidebar ? (
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: '2px 6px', fontSize: 11 }}
              onClick={() => onOpenSector(pick.matchedSector!.sector)}
            >
              板块详情
              <ArrowRight size={11} />
            </button>
          ) : (
            <span className="btn" style={{ pointerEvents: 'none' }}>
              进入板块深度详情
              <ArrowRight size={12} />
            </span>
          )}
        </div>

        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
          <CitationText
            text={pick.matchedSector.leadersOrCatalyst}
            references={references}
            stockCodes={stockCodes}
            stripCitations
          />
        </div>

        {pick.matchedSector.matchedKeywords.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', fontSize: 11 }}>
            <span style={{ color: 'var(--text-muted)' }}>命中关键词：</span>
            {pick.matchedSector.matchedKeywords.map((kw) => (
              <span key={kw} className="tag tag-gray">
                {kw}
              </span>
            ))}
          </div>
        )}

        {pick.allMatchedSectors.length > 1 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', fontSize: 11 }}>
            <span style={{ color: 'var(--text-muted)' }}>同时关联：</span>
            {pick.allMatchedSectors.map((secName) => (
              <button
                key={secName}
                type="button"
                className="btn"
                style={{ padding: '1px 6px', fontSize: 11, height: 22 }}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenSector(secName);
                }}
              >
                {secName}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderBlockTopInfoCard = () => {
    const info = pick.reasonInfo?.trim();
    if (!info) return null;
    return (
      <div
        className={isSidebar ? 'detail-sidebar-section' : 'card'}
        style={{ display: 'flex', flexDirection: 'column', gap: isSidebar ? 8 : 10 }}
      >
        <div className="section-heading">
          <h2 className={isSidebar ? 'sidebar-sub-title' : 'section-title'}>
            <FileText size={isSidebar ? 13 : 15} />
            个股介绍说明
          </h2>
          <span className="tag tag-gray" style={{ fontSize: 10.5 }}>
            同花顺
          </span>
        </div>
        <div
          style={{
            fontSize: isSidebar ? 11.5 : 12.5,
            lineHeight: 1.65,
            color: 'var(--text-secondary)',
            whiteSpace: 'pre-line',
            wordBreak: 'break-word',
          }}
        >
          {info}
        </div>
      </div>
    );
  };

  if (isSidebar) {
    return (
      <aside className="detail-sidebar" aria-label={`个股详情：${pick.name}`}>
        {/* Sidebar Header */}
        <div className="detail-sidebar-header">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0, flexWrap: 'wrap' }}>
              <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                #{pick.rank}
              </span>
              <h3 className="detail-sidebar-title">{pick.name}</h3>
              {isLeader && (
                <span className="leader-badge" title="报告点名龙头" aria-label="报告点名龙头">
                  🐲
                </span>
              )}
              <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                {pick.code}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
              {(onPrev || onNext) && (
                <div className="btn-group" style={{ gap: 2 }}>
                  <button
                    type="button"
                    className="btn btn-icon-only"
                    disabled={!onPrev}
                    onClick={onPrev}
                    title={prevTitle || '上一只'}
                    aria-label={prevTitle || '上一只'}
                  >
                    <ChevronLeft size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-icon-only"
                    disabled={!onNext}
                    onClick={onNext}
                    title={nextTitle || '下一只'}
                    aria-label={nextTitle || '下一只'}
                  >
                    <ChevronRight size={13} />
                  </button>
                </div>
              )}
              {onOpenFullPage && (
                <button
                  type="button"
                  className="btn btn-icon-only"
                  onClick={onOpenFullPage}
                  title="在独立页面打开详情"
                  aria-label="在独立页面打开详情"
                >
                  <Maximize2 size={12} />
                </button>
              )}
              {onCollapse && (
                <button
                  type="button"
                  className="btn btn-icon-only"
                  onClick={onCollapse}
                  title="收起详情侧边栏"
                  aria-label="收起详情侧边栏"
                >
                  <PanelRightClose size={13} />
                </button>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
              <span className={getTierTagClass(pick.tier)}>
                {pick.tier === '主攻' ? <Flame size={10} /> : <span className="tag-dot" />}
                {pick.tier}
              </span>
              {pick.positionStage && (
                <span className={getPositionStageTagClass(pick.positionStage)}>
                  {pick.positionStage}
                </span>
              )}
              {extraTags.map((tag) => (
                <span key={tag} className={`tag ${tag.includes('规避') ? 'tag-red' : 'tag-gray'}`}>
                  {tag}
                </span>
              ))}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <a
                href={getXueqiuStockUrl(pick.code)}
                target="_blank"
                rel="noopener noreferrer"
                className="btn"
                style={{ padding: '2px 7px', fontSize: 11 }}
              >
                <ExternalLink size={11} />
                雪球
              </a>
              {pick.lhbControl?.detailUrl && (
                <a
                  href={pick.lhbControl.detailUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn"
                  style={{ padding: '2px 7px', fontSize: 11 }}
                >
                  <ExternalLink size={11} />
                  龙虎榜
                </a>
              )}
            </div>
          </div>

          {(pick.riskPenalty ?? 0) > 0 && (
            <div className="callout callout-warn" style={{ padding: '6px 9px', gap: 7 }}>
              <ShieldAlert size={13} className="callout-icon" style={{ color: '#93291e' }} />
              <div className="callout-body" style={{ fontSize: 11.5, lineHeight: 1.45 }}>
                <strong style={{ color: '#93291e' }}>风险扣分 -{pick.riskPenalty!.toFixed(1)}：</strong>
                <span>{pick.riskReasons?.join('；') || '高位连板或风险题材折减'}</span>
              </div>
            </div>
          )}
        </div>

        {/* Sidebar Scrollable Body */}
        <div className="detail-sidebar-body">
          {/* K-Line */}
          <div className="detail-sidebar-section" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <RealtimeKlineChart
              code={pick.code}
              fallbackKlines={pick.klines}
              limitUpDate={pick.latestLimitUpDate}
              lhbDate={pick.lhbControl?.latestDate}
              compact
            />

            <div className="momentum-strip" style={{ gap: '4px 10px', fontSize: 11, paddingTop: 6 }}>
              <span className="momentum-chip">
                <span className="metric-label">方向</span>
                <span className="mono metric-val">{pick.direction}</span>
              </span>
              <span className="momentum-chip">
                <span className="metric-label">多/空</span>
                <span className="mono metric-val">
                  {pick.bullTotal.toFixed(1)}/{pick.bearTotal.toFixed(1)}
                </span>
              </span>
              <span className="momentum-chip">
                <span className="metric-label">日/周/月</span>
                <span className="mono metric-val">
                  {pick.dayBull.toFixed(1)}/{pick.weekBull.toFixed(1)}/{pick.monthBull.toFixed(1)}
                </span>
              </span>
            </div>
          </div>

          {renderLimitUpCard()}
          {renderLhbCard()}
          {renderSectorCard()}
          {renderBlockTopInfoCard()}
        </div>
      </aside>
    );
  }

  // Full page mode (used by StockDetailPage on narrow screens or direct route)
  return (
    <>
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
                  🐲 报告点名龙头
                </span>
              )}
              {extraTags.map((tag) => (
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
        <RealtimeKlineChart
          code={pick.code}
          fallbackKlines={pick.klines}
          limitUpDate={pick.latestLimitUpDate}
          lhbDate={pick.lhbControl?.latestDate}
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
        {renderLimitUpCard()}
        {renderLhbCard()}
      </div>

      {/* Matched Sector Link Card */}
      {renderSectorCard()}

      {/* BlockTop Stock Intro */}
      {renderBlockTopInfoCard()}
    </>
  );
};
