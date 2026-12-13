import React from 'react';
import type { ReferenceItem } from '../types';

interface CitationTextProps {
  text: string;
  references: ReferenceItem[];
}

export const CitationText: React.FC<CitationTextProps> = ({ text, references }) => {
  const refMap = React.useMemo(() => {
    const map = new Map<number, ReferenceItem>();
    for (const r of references) {
      map.set(r.id, r);
    }
    return map;
  }, [references]);

  const parts = text.split(/(\[\d+\])/g);

  return (
    <>
      {parts.map((part, idx) => {
        const match = /^\[(\d+)\]$/.exec(part);
        if (!match) return <React.Fragment key={idx}>{part}</React.Fragment>;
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
          >
            {id}
          </a>
        );
      })}
    </>
  );
};
