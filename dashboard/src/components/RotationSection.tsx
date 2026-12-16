import React from 'react';
import {
  ArrowRight,
  Flame,
  Layers,
  Radar,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { Tier, WeeklyPick, WeeklyPicksData } from '../types';
import {
  DIMENSION_LABELS,
  formatShortDate,
  getActiveDimensionKeys,
  getSectorMaxScore,
  getSectorTier,
  getTierTagClass,
} from '../utils/format';

interface RotationSectionProps {
  data: WeeklyPicksData;
  onOpenSector: (sector: string, date?: string) => void;
  onOpenStock: (code: string, from?: string) => void;
  onFilterUnmatched: (date?: string) => void;
}

export const RotationSection: React.FC<RotationSectionProps> = ({
  data,
  onOpenSector,
  onOpenStock,
  onFilterUnmatched,
}) => {
  const { sectors, conclusion, picks } = data;
  const activeDimKeys = React.useMemo(() => getActiveDimensionKeys(sectors), [sectors]);
  const activeMaxScore = activeDimKeys.length * 5;

  // Compute per-sector stats from picks
  const sectorStats = React.useMemo(() => {
    const map = new Map<
      string,
      {
        count: number;
        avgFinal: number;
        avgMomentum: number;
        maxBoard: number;
        board1: number;
        board2: number;
        board3Plus: number;
        topPicks: WeeklyPick[];
      }
    >();

    for (const p of picks) {
      const key = p.matchedSector?.sector ?? '未命中主线';
      const entry = map.get(key) ?? {
        count: 0,
        avgFinal: 0,
        avgMomentum: 0,
        maxBoard: 0,
        board1: 0,
        board2: 0,
        board3Plus: 0,
        topPicks: [],
      };
      entry.count += 1;
      entry.avgFinal += p.finalScore;
      entry.avgMomentum += p.momentumScore;
      entry.maxBoard = Math.max(entry.maxBoard, p.maxBoardCount);
      if (p.maxBoardCount >= 3) entry.board3Plus += 1;
      else if (p.maxBoardCount === 2) entry.board2 += 1;
      else entry.board1 += 1;
      if (entry.topPicks.length < 4) entry.topPicks.push(p);
      map.set(key, entry);
    }

    for (const entry of map.values()) {
      if (entry.count > 0) {
        entry.avgFinal /= entry.count;
        entry.avgMomentum /= entry.count;
      }
    }
    return map;
  }, [picks]);

  // Build Date x Sector rotation heatmap from picks
  const heatmap = React.useMemo(() => {
    const dates = Array.from(new Set(picks.map((p) => p.latestLimitUpDate)))
      .filter(Boolean)
      .sort();

    const rowNames = [...sectors.map((s) => s.sector), '未命中主线'];
    const matrix: Record<string, Record<string, number>> = {};
    const dateTotals: Record<string, number> = {};
    let maxCell = 1;

    for (const r of rowNames) {
      matrix[r] = {};
      for (const d of dates) matrix[r][d] = 0;
    }
    for (const d of dates) dateTotals[d] = 0;

    for (const p of picks) {
      const row = p.matchedSector?.sector ?? '未命中主线';
      const d = p.latestLimitUpDate;
      if (!matrix[row] || !d) continue;
      matrix[row][d] = (matrix[row][d] ?? 0) + 1;
      dateTotals[d] = (dateTotals[d] ?? 0) + 1;
      if (matrix[row][d] > maxCell) maxCell = matrix[row][d];
    }

    return { dates, rowNames, matrix, dateTotals, maxCell };
  }, [picks, sectors]);

  const tierGroups: { tier: Tier; title: string; subtitle: string; icon: React.ReactNode; names: string[] }[] = [
    {
      tier: '主攻',
      title: '主攻主线',
      subtitle: '资金共识最强、优先布局',
      icon: <Flame size={14} />,
      names: conclusion.focus_sectors,
    },
    {
      tier: '观察',
      title: '轮动观察',
      subtitle: '分支轮动、择机低吸',
      icon: <Radar size={14} />,
      names: conclusion.watch_sectors,
    },
    {
      tier: '规避',
      title: '防退潮规避',
      subtitle: '高位审美疲劳或筹码松动',
      icon: <ShieldAlert size={14} />,
      names: conclusion.avoid_sectors,
    },
  ];

  const getHeatCellBg = (count: number, tier: Tier, maxCell: number): string => {
    if (count === 0) return 'transparent';
    const intensity = Math.min(1, 0.22 + (count / maxCell) * 0.78);
    if (tier === '主攻') return `rgba(47, 125, 77, ${(intensity * 0.34).toFixed(2)})`;
    if (tier === '观察') return `rgba(217, 115, 13, ${(intensity * 0.32).toFixed(2)})`;
    if (tier === '规避') return `rgba(223, 84, 82, ${(intensity * 0.3).toFixed(2)})`;
    return `rgba(120, 119, 116, ${(intensity * 0.22).toFixed(2)})`;
  };

  return (
    <div className="section-block" style={{ gap: 16 }}>
      {/* Tier Swimlanes */}
      <div className="section-block">
        <div className="section-heading">
          <h2 className="section-title">
            <Layers size={15} />
            主线轮动梯队
          </h2>
          <span className="section-subtitle">
            按 {activeDimKeys.length} 维评分与资金共识划分三层定位，点击板块进入深度详情
          </span>
        </div>

        <div className="grid-3">
          {tierGroups.map((group) => (
            <div key={group.tier} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className={getTierTagClass(group.tier)}>
                  {group.icon}
                  {group.title}
                </span>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{group.subtitle}</span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {group.names.map((sectorName) => {
                  const sec = sectors.find((s) => s.sector === sectorName);
                  const stat = sectorStats.get(sectorName);
                  return (
                    <div
                      key={sectorName}
                      style={{
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-sm)',
                        padding: '8px 10px',
                        background: 'var(--bg-elevated)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <button
                          type="button"
                          onClick={() => onOpenSector(sectorName)}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            padding: 0,
                            cursor: 'pointer',
                            fontWeight: 600,
                            fontSize: 13,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            textAlign: 'left',
                          }}
                          title="点击进入该板块深度详情页"
                        >
                          {sectorName}
                          <ArrowRight size={12} style={{ color: 'var(--text-muted)' }} />
                        </button>
                        {sec && (
                          <span className="mono" style={{ fontSize: 11.5, fontWeight: 600 }}>
                            {sec.total_score}/{getSectorMaxScore(sec.scores)}
                          </span>
                        )}
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          fontSize: 11.5,
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <span className="tabular">候选 {stat?.count ?? 0} 只</span>
                        <span className="tabular">均分 {stat ? stat.avgFinal.toFixed(1) : '-'}</span>
                        <span className="tabular">最高 {stat?.maxBoard ?? 0} 板</span>
                      </div>

                      {stat && stat.topPicks.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          {stat.topPicks.map((p) => (
                            <button
                              key={p.code}
                              type="button"
                              onClick={() => onOpenStock(p.code, `sector:${sectorName}`)}
                              className="btn"
                              style={{
                                padding: '1px 6px',
                                fontSize: 11,
                                height: 22,
                                background: 'var(--bg)',
                              }}
                              title={`查看个股深度详情：${p.name} (${p.code})`}
                            >
                              <span>{p.name}</span>
                              <span className="mono" style={{ color: 'var(--text-muted)' }}>
                                {p.finalScore.toFixed(0)}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Rotation Heatmap */}
      <div className="section-block">
        <div className="section-heading">
          <h2 className="section-title">
            <TrendingUp size={15} />
            近 2 周板块涨停轮动热力矩阵
          </h2>
          <span className="section-subtitle">
            按候选股最近涨停日聚合，点击单元格可跳转到对应板块与日期的标的
          </span>
        </div>

        <div className="table-wrap">
          <table className="heatmap-table">
            <thead>
              <tr>
                <th style={{ textAlign: 'left', paddingLeft: 10, minWidth: 165 }}>板块 / 定位</th>
                {heatmap.dates.map((d) => (
                  <th key={d} className="mono" style={{ minWidth: 46 }}>
                    {formatShortDate(d)}
                  </th>
                ))}
                <th className="mono" style={{ minWidth: 48 }}>合计</th>
              </tr>
            </thead>
            <tbody>
              {heatmap.rowNames.map((row) => {
                const tier = row === '未命中主线' ? '未命中' : getSectorTier(row, conclusion);
                const rowTotal = heatmap.dates.reduce((acc, d) => acc + (heatmap.matrix[row]?.[d] ?? 0), 0);
                return (
                  <tr key={row}>
                    <td className="sector-col">
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <button
                          type="button"
                          className="inline-text-link"
                          style={{ fontWeight: 500, fontSize: 11.5 }}
                          onClick={() =>
                            row === '未命中主线' ? onFilterUnmatched() : onOpenSector(row)
                          }
                        >
                          {row}
                        </button>
                        <span className={getTierTagClass(tier)} style={{ fontSize: 10, padding: '0 4px' }}>
                          {tier}
                        </span>
                      </div>
                    </td>
                    {heatmap.dates.map((d) => {
                      const count = heatmap.matrix[row]?.[d] ?? 0;
                      return (
                        <td
                          key={d}
                          className="heatmap-cell mono"
                          style={{
                            background: getHeatCellBg(count, tier, heatmap.maxCell),
                            color: count > 0 ? 'var(--text-primary)' : 'var(--text-muted)',
                            fontWeight: count >= 4 ? 600 : 400,
                          }}
                          onClick={() => {
                            if (count > 0) {
                              if (row === '未命中主线') {
                                onFilterUnmatched(d);
                              } else {
                                onOpenSector(row, d);
                              }
                            }
                          }}
                          title={count > 0 ? `${row} · ${d}：${count} 只标的最近涨停（点击查看详情）` : `${row} · ${d}：0`}
                        >
                          {count > 0 ? count : '·'}
                        </td>
                      );
                    })}
                    <td className="mono" style={{ fontWeight: 600, background: 'var(--bg-subtle)' }}>
                      {rowTotal}
                    </td>
                  </tr>
                );
              })}
              <tr>
                <td className="sector-col" style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
                  当日候选总计
                </td>
                {heatmap.dates.map((d) => (
                  <td
                    key={d}
                    className="mono"
                    style={{ background: 'var(--bg-subtle)', fontWeight: 600, color: 'var(--text-secondary)' }}
                  >
                    {heatmap.dateTotals[d]}
                  </td>
                ))}
                <td className="mono" style={{ background: 'var(--bg-subtle)', fontWeight: 700 }}>
                  {picks.length}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Dimension Matrix + Board Height Distribution */}
      <div className="section-block">
        <div className="section-heading">
          <h2 className="section-title">
            <Sparkles size={15} />
            {activeDimKeys.length} 维评分对比与连板梯队分布
          </h2>
          <span className="section-subtitle">
            单项满分 5 分、总分 {activeMaxScore} 分；右侧展示各板块 1板 / 2板 / 3板+ 结构
          </span>
        </div>

        <div className="table-wrap">
          <table className="notion-table">
            <thead>
              <tr>
                <th style={{ width: 42 }}>排名</th>
                <th>板块</th>
                <th>定位</th>
                {activeDimKeys.map((k) => (
                  <th key={k} className="text-right">
                    {DIMENSION_LABELS[k]}
                  </th>
                ))}
                <th className="text-right">总分</th>
                <th style={{ minWidth: 160 }}>连板梯队 (1板 / 2板 / 3板+)</th>
              </tr>
            </thead>
            <tbody>
              {sectors.map((sec) => {
                const tier = getSectorTier(sec.sector, conclusion);
                const stat = sectorStats.get(sec.sector);
                const total = stat?.count ?? 0;
                const b1 = stat?.board1 ?? 0;
                const b2 = stat?.board2 ?? 0;
                const b3 = stat?.board3Plus ?? 0;
                const secMax = getSectorMaxScore(sec.scores);
                return (
                  <tr
                    key={sec.sector}
                    className="clickable-row"
                    onClick={() => onOpenSector(sec.sector)}
                    title={`进入板块详情：${sec.sector}`}
                  >
                    <td className="mono" style={{ color: 'var(--text-muted)' }}>
                      #{sec.rank}
                    </td>
                    <td style={{ fontWeight: 600 }}>{sec.sector}</td>
                    <td>
                      <span className={getTierTagClass(tier)}>
                        <span className="tag-dot" />
                        {tier}
                      </span>
                    </td>
                    {activeDimKeys.map((k) => {
                      const dim = sec.scores[k];
                      if (!dim) {
                        return (
                          <td key={k} className="text-right mono" style={{ color: 'var(--text-muted)' }}>
                            -
                          </td>
                        );
                      }
                      const score = dim.score;
                      return (
                        <td key={k} className="text-right mono">
                          <span
                            style={{
                              display: 'inline-block',
                              minWidth: 22,
                              textAlign: 'center',
                              borderRadius: 3,
                              padding: '0 4px',
                              background:
                                score >= 4
                                  ? 'var(--tag-green-bg)'
                                  : score <= 2
                                    ? 'var(--tag-red-bg)'
                                    : 'var(--tag-gray-bg)',
                              color:
                                score >= 4
                                  ? 'var(--tag-green-fg)'
                                  : score <= 2
                                    ? 'var(--tag-red-fg)'
                                    : 'var(--text-primary)',
                              fontWeight: score >= 4 ? 600 : 400,
                            }}
                          >
                            {score}
                          </span>
                        </td>
                      );
                    })}
                    <td className="text-right mono" style={{ fontWeight: 700 }}>
                      {sec.total_score}
                      <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>/{secMax}</span>
                    </td>
                    <td>
                      {total > 0 ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <div
                            style={{
                              flex: 1,
                              height: 6,
                              borderRadius: 99,
                              overflow: 'hidden',
                              display: 'flex',
                              background: 'var(--border)',
                            }}
                          >
                            {b1 > 0 && (
                              <div
                                style={{
                                  width: `${(b1 / total) * 100}%`,
                                  background: '#c9c8c3',
                                }}
                                title={`1板: ${b1}`}
                              />
                            )}
                            {b2 > 0 && (
                              <div
                                style={{
                                  width: `${(b2 / total) * 100}%`,
                                  background: '#6e9dc0',
                                }}
                                title={`2板: ${b2}`}
                              />
                            )}
                            {b3 > 0 && (
                              <div
                                style={{
                                  width: `${(b3 / total) * 100}%`,
                                  background: '#2f7d4d',
                                }}
                                title={`3板+: ${b3}`}
                              />
                            )}
                          </div>
                          <span className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                            {b1}/{b2}/{b3}
                          </span>
                        </div>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>-</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
