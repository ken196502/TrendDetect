import React from 'react';
import { BookOpen, ExternalLink, Search, X } from 'lucide-react';
import type { ReferenceItem } from '../types';

interface ReferencesSectionProps {
  references: ReferenceItem[];
}

export const ReferencesSection: React.FC<ReferencesSectionProps> = ({ references }) => {
  const [query, setQuery] = React.useState('');

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return references;
    return references.filter(
      (r) =>
        String(r.id).includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.url.toLowerCase().includes(q),
    );
  }, [references, query]);

  if (!references.length) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: '28px 16px', color: 'var(--text-muted)' }}>
        当前报告暂无外部参考信源
      </div>
    );
  }

  return (
    <div className="section-block" style={{ gap: 12 }}>
      <div className="section-heading">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h2 className="section-title">
            <BookOpen size={15} />
            参考信源与行情原始链接
          </h2>
          <span className="tag tag-gray mono">{references.length} 条</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div className="input-wrap" style={{ minWidth: 220, maxWidth: 280 }}>
            <Search size={13} className="input-icon" />
            <input
              type="text"
              className="input"
              placeholder="搜索编号、标题或来源域名..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {query && (
            <button type="button" className="btn btn-ghost" onClick={() => setQuery('')}>
              <X size={12} />
              清除
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '24px 12px', color: 'var(--text-muted)' }}>
          未匹配到包含「{query}」的参考信源
        </div>
      ) : (
        <div className="references-grid">
          {filtered.map((ref) => {
            let host = '';
            try {
              host = new URL(ref.url).hostname.replace(/^www\./, '');
            } catch {
              host = '';
            }
            return (
              <a
                key={ref.id}
                href={ref.url}
                target="_blank"
                rel="noopener noreferrer"
                className="card interactive-card reference-card"
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                  <span className="cite-chip" style={{ flexShrink: 0 }}>
                    [{ref.id}]
                  </span>
                  <ExternalLink size={12} style={{ color: 'var(--text-muted)', flexShrink: 0, marginTop: 2 }} />
                </div>
                <div className="reference-title" title={ref.title}>
                  {ref.title}
                </div>
                {host && (
                  <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 'auto' }}>
                    {host}
                  </div>
                )}
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
};
