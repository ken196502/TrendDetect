import React from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
} from 'lucide-react';
import type { WeeklyPicksData } from '../types';
import type { AppRoute } from '../utils/router';
import { getXueqiuStockUrl } from '../utils/format';
import { StockDetailPanel } from './StockDetailPanel';

interface StockDetailPageProps {
  data: WeeklyPicksData;
  code: string;
  from?: string;
  onNavigate: (route: AppRoute) => void;
  onGoBack: () => void;
}

export const StockDetailPage: React.FC<StockDetailPageProps> = ({
  data,
  code,
  from,
  onNavigate,
  onGoBack,
}) => {
  const { picks } = data;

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

      <StockDetailPanel
        data={data}
        pick={pick}
        mode="page"
        onOpenSector={(sector) => onNavigate({ kind: 'sector', sector })}
      />
    </div>
  );
};
