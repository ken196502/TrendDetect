import React from 'react';
import type { ReferenceItem } from '../types';
import { getXueqiuStockUrl } from '../utils/format';

interface CitationTextProps {
  text: string;
  references: ReferenceItem[];
  /** 可选「股票简称 → 6位代码」映射，命中后自动渲染为雪球行情链接 */
  stockCodes?: Record<string, string>;
  /** 为 true 时隐藏 [编号] 角标（适用于卡片摘要预览） */
  stripCitations?: boolean;
}

const SECTOR_SUFFIX_AFTER_STOCK_RE = /^(?:概念|板块|产业链|产业|行业|主题|方向|主线|赛道|指数|期货)/;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderTextWithStockLinks(
  text: string,
  stockRegex: RegExp | null,
  stockCodes: Record<string, string> | undefined,
  keyPrefix: string,
): React.ReactNode {
  if (!stockRegex || !stockCodes || !text) return text;

  const nodes: React.ReactNode[] = [];
  stockRegex.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let hitIdx = 0;

  while ((match = stockRegex.exec(text)) !== null) {
    const name = match[0];
    const start = match.index;
    const end = start + name.length;
    const code = stockCodes[name];
    const after = text.slice(end);

    // 避免把「机器人概念」等板块词误识别为同名个股
    if (!code || SECTOR_SUFFIX_AFTER_STOCK_RE.test(after)) {
      continue;
    }

    if (start > lastIndex) {
      nodes.push(text.slice(lastIndex, start));
    }

    nodes.push(
      <a
        key={`${keyPrefix}-s-${hitIdx++}`}
        href={getXueqiuStockUrl(code)}
        target="_blank"
        rel="noopener noreferrer"
        className="stock-inline-link"
        title={`在雪球查看 ${name} (${code})`}
        onClick={(e) => e.stopPropagation()}
      >
        {name}
      </a>,
    );
    lastIndex = end;
  }

  if (nodes.length === 0) return text;
  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

export const CitationText: React.FC<CitationTextProps> = ({
  text,
  references,
  stockCodes,
  stripCitations = false,
}) => {
  const refMap = React.useMemo(() => {
    const map = new Map<number, ReferenceItem>();
    for (const r of references) {
      map.set(r.id, r);
    }
    return map;
  }, [references]);

  const stockRegex = React.useMemo(() => {
    if (!stockCodes) return null;
    const names = Object.keys(stockCodes)
      .filter((n) => n.trim().length >= 2)
      .sort((a, b) => b.length - a.length);
    if (names.length === 0) return null;
    return new RegExp(names.map(escapeRegExp).join('|'), 'g');
  }, [stockCodes]);

  const parts = text.split(/(\[\d+\])/g);

  return (
    <>
      {parts.map((part, idx) => {
        const match = /^\[(\d+)\]$/.exec(part);
        if (!match) {
          return (
            <React.Fragment key={idx}>
              {renderTextWithStockLinks(part, stockRegex, stockCodes, String(idx))}
            </React.Fragment>
          );
        }
        if (stripCitations) return null;
        const id = Number(match[1]);
        const ref = refMap.get(id);
        if (!ref) {
          return (
            <span key={idx} className="cite-chip">
              {id}
            </span>
          );
        }
        return (
          <a
            key={idx}
            href={ref.url}
            target="_blank"
            rel="noreferrer"
            className="cite-chip"
            title={`${ref.title}`}
            onClick={(e) => e.stopPropagation()}
          >
            {id}
          </a>
        );
      })}
    </>
  );
};
