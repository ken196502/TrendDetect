import React from 'react';
import { BookOpen } from 'lucide-react';
import type { ReferenceItem } from '../types';

interface ReferencesSectionProps {
  references: ReferenceItem[];
}

export const ReferencesSection: React.FC<ReferencesSectionProps> = ({ references }) => {
  if (!references.length) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: '28px 16px', color: 'var(--text-muted)' }}>
        当前报告暂无外部参考信源
      </div>
    );
  }

  return (
    <div className="section-block" style={{ gap: 10 }}>
      <div className="section-heading">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h2 className="section-title">
            <BookOpen size={15} />
            参考信源
          </h2>
          <span className="tag tag-gray mono">{references.length} 条</span>
        </div>
      </div>

      <ol className="reference-list">
        {references.map((ref) => (
          <li key={ref.id} className="reference-item">
            <span className="reference-num mono">{ref.id}.</span>
            <a
              href={ref.url}
              target="_blank"
              rel="noopener noreferrer"
              className="reference-link"
            >
              {ref.title}
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
};
