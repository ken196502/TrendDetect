import React from 'react';
import {
  Activity,
  BarChart3,
  Clock,
  Compass,
  Database,
  Download,
  Flame,
  Layers,
  LayoutDashboard,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import type { WeeklyPick, WeeklyPicksData } from './types';
import { formatDateTime, getSectorTier } from './utils/format';
import { RotationSection } from './components/RotationSection';
import { AnalysisSection } from './components/AnalysisSection';
import { PicksTableSection } from './components/PicksTableSection';
import { StockDrawer } from './components/StockDrawer';
import { ReferencesSection } from './components/ReferencesSection';

type NavTab = 'overview' | 'rotation' | 'analysis' | 'picks';

const NAV_ITEMS: { key: NavTab; label: string; icon: React.ReactNode }[] = [
  { key: 'overview', label: '总览全景', icon: <LayoutDashboard size={14} /> },
  { key: 'rotation', label: '板块轮动', icon: <Layers size={14} /> },
  { key: 'analysis', label: '宏观与分析', icon: <Compass size={14} /> },
  { key: 'picks', label: '下周潜力榜单', icon: <Database size={14} /> },
];

export const App: React.FC = () => {
  const [data, setData] = React.useState<WeeklyPicksData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [activeTab, setActiveTab] = React.useState<NavTab>('overview');
  const [selectedPick, setSelectedPick] = React.useState<WeeklyPick | null>(null);
  const [sectorFilter, setSectorFilter] = React.useState<string>('');
  const [dateFilter, setDateFilter] = React.useState<string>('');

  const picksRef = React.useRef<HTMLDivElement | null>(null);

  const fetchData = React.useCallback(async (isManual = false) => {
    try {
      if (isManual) setRefreshing(true);
      const res = await fetch('/api/weekly-picks', { cache: 'no-store' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      const json: WeeklyPicksData = await res.json();
      setData(json);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载数据失败');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Auto-refresh when Vite backend detects output/weekly-picks.json or csv changed
  React.useEffect(() => {
    if (import.meta.hot) {
      const handler = () => {
        fetchData(true);
      };
      import.meta.hot.on('weekly-picks:updated', handler);
      return () => {
        import.meta.hot?.off('weekly-picks:updated', handler);
      };
    }
  }, [fetchData]);

  const handleFilterBySector = (sector: string, date?: string) => {
    setSectorFilter(sector);
    setDateFilter(date ?? '');
    if (activeTab === 'rotation' || activeTab === 'analysis') {
      setActiveTab('picks');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (picksRef.current) {
      picksRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const selectedIndex = React.useMemo(() => {
    if (!data || !selectedPick) return -1;
    return data.picks.findIndex((p) => p.code === selectedPick.code);
  }, [data, selectedPick]);

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', gap: 8, color: 'var(--text-secondary)' }}>
        <RefreshCw size={15} className="spin" />
        <span>正在读取 output/weekly-picks.json ...</span>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div style={{ maxWidth: 480, margin: '80px auto', padding: 20 }}>
        <div className="callout callout-warn">
          <ShieldAlert size={16} className="callout-icon" style={{ color: '#93291e' }} />
          <div className="callout-body">
            <div className="callout-title" style={{ color: '#93291e' }}>无法加载榜单数据</div>
            <p style={{ margin: '4px 0 10px' }}>{error || '未知错误'}</p>
            <button type="button" className="btn btn-primary" onClick={() => fetchData(true)}>
              <RefreshCw size={12} />
              重新加载
            </button>
          </div>
        </div>
      </div>
    );
  }

  const pageTitleMap: Record<NavTab, { title: string; icon: React.ReactNode }> = {
    overview: { title: '总览全景', icon: <BarChart3 size={14} strokeWidth={2.2} /> },
    rotation: { title: '板块轮动', icon: <Layers size={14} strokeWidth={2.2} /> },
    analysis: { title: '宏观与策略分析', icon: <Compass size={14} strokeWidth={2.2} /> },
    picks: { title: '下周潜力榜单', icon: <Database size={14} strokeWidth={2.2} /> },
  };
  const activePage = pageTitleMap[activeTab];

  return (
    <div className="app-shell">
      {/* Left Notion Sidebar */}
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="sidebar-brand-icon">
            <TrendingUp size={13} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="sidebar-brand-title">TrendDetect</div>
            <div className="sidebar-brand-sub">Weekly Picks Dashboard</div>
          </div>
        </div>

        <div className="sidebar-section-label">工作区视图</div>
        <nav style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {NAV_ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`nav-item ${activeTab === item.key ? 'active' : ''}`}
              onClick={() => {
                setActiveTab(item.key);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <span className="nav-item-left">
                {item.icon}
                <span>{item.label}</span>
              </span>
              {item.key === 'picks' && (
                <span className="nav-item-count">{data.stats.outputCount}</span>
              )}
              {item.key === 'rotation' && (
                <span className="nav-item-count">{data.sectors.length}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-section-label">热点板块直达</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {data.sectors.map((sec) => {
            const tier = getSectorTier(sec.sector, data.conclusion);
            const dotColor =
              tier === '主攻'
                ? 'var(--tag-green-dot)'
                : tier === '观察'
                  ? 'var(--tag-amber-dot)'
                  : 'var(--tag-red-dot)';
            const isActive = sectorFilter === sec.sector && activeTab === 'picks';
            return (
              <button
                key={sec.sector}
                type="button"
                className={`nav-item ${isActive ? 'active' : ''}`}
                onClick={() => handleFilterBySector(sec.sector)}
                title={`${sec.sector} (${tier} · ${sec.total_score}/25)`}
              >
                <span className="nav-item-left">
                  <span
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: 99,
                      background: dotColor,
                      flexShrink: 0,
                    }}
                  />
                  <span
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      fontSize: 12,
                    }}
                  >
                    {sec.sector}
                  </span>
                </span>
                <span className="nav-item-count">{sec.total_score}</span>
              </button>
            );
          })}
        </div>

        <div className="sidebar-meta">
          <div className="sidebar-meta-row">
            <span>数据源</span>
            <span className="mono">weekly-picks.json</span>
          </div>
          <div className="sidebar-meta-row">
            <span>CSV 行数</span>
            <span className="mono">{data._meta?.csvRowCount ?? data.stats.outputCount}</span>
          </div>
          <div className="sidebar-meta-row">
            <span>权重</span>
            <span className="mono">
              {Math.round(data.params.momentumWeight * 100)}/
              {Math.round(data.params.newsWeight * 100)}/
              {Math.round(data.params.activityWeight * 100)}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Area */}
      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <div className="breadcrumb">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--text-primary)', fontWeight: 600, fontSize: 13 }}>
                {activePage.icon}
                {activePage.title}
              </span>
            </div>
            {(activeTab === 'overview' || activeTab === 'rotation') && (
              <span className="tag tag-green" style={{ fontSize: 11 }}>
                <Flame size={10} />
                主攻: {data.conclusion.focus_sectors.join(' / ')}
              </span>
            )}
            {activeTab === 'analysis' && (
              <span className="tag tag-red" style={{ fontSize: 11 }}>
                <Activity size={10} />
                {data.globalMarket.regime} · {data.globalMarket.a_share_cycle}
              </span>
            )}
            {activeTab === 'picks' && (
              <span className="tag tag-gray mono" style={{ fontSize: 11 }}>
                主攻 {data.stats.focusMatchedCount} / 观察 {data.stats.watchMatchedCount} / 规避 {data.stats.avoidMatchedCount}
              </span>
            )}
          </div>

          <div className="topbar-actions">
            <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {data.params.direction.toUpperCase()} · {Math.round(data.params.momentumWeight * 100)}/{Math.round(data.params.newsWeight * 100)}/{Math.round(data.params.activityWeight * 100)}
            </span>
            <span style={{ fontSize: 11, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Clock size={11} />
              {formatDateTime(data.generatedAt)}
            </span>
            <button
              type="button"
              className="btn"
              onClick={() => fetchData(true)}
              disabled={refreshing}
            >
              <RefreshCw size={12} />
              {refreshing ? '刷新中' : '刷新'}
            </button>
            <a href="/api/weekly-picks.csv?download=1" className="btn">
              <Download size={12} />
              CSV
            </a>
          </div>
        </header>

        <main className="content-container">
          {activeTab === 'overview' && (
            <div className="metric-bar">
              <span className="metric-item">
                <span className="metric-label">样本</span>
                <span className="metric-val mono">{data.stats.totalRecords}</span>
              </span>

              <span className="metric-divider" />

              <span className="metric-item">
                <span className="metric-label">候选</span>
                <span className="metric-val mono">{data.stats.outputCount}</span>
                <span className="metric-muted mono">(命中 {data.stats.matchedCount})</span>
              </span>

              <span className="metric-divider" />

              <span className="metric-item">
                <span className="tag-dot" style={{ background: 'var(--tag-green-dot)' }} />
                <span className="metric-label">主攻</span>
                <span className="metric-val mono" style={{ color: 'var(--tag-green-fg)' }}>
                  {data.stats.focusMatchedCount}
                </span>
                <span className="metric-muted mono">
                  {((data.stats.focusMatchedCount / Math.max(1, data.stats.outputCount)) * 100).toFixed(0)}%
                </span>
              </span>

              <span className="metric-item">
                <span className="tag-dot" style={{ background: 'var(--tag-amber-dot)' }} />
                <span className="metric-label">观察</span>
                <span className="metric-val mono" style={{ color: 'var(--tag-amber-fg)' }}>
                  {data.stats.watchMatchedCount}
                </span>
              </span>

              <span className="metric-item">
                <span className="tag-dot" style={{ background: 'var(--tag-red-dot)' }} />
                <span className="metric-label">规避</span>
                <span className="metric-val mono" style={{ color: 'var(--tag-red-fg)' }}>
                  {data.stats.avoidMatchedCount}
                </span>
              </span>

              {data.picks[0] && (
                <>
                  <span className="metric-divider" />
                  <button
                    type="button"
                    onClick={() => setSelectedPick(data.picks[0])}
                    className="metric-item"
                    style={{
                      border: 'none',
                      background: 'transparent',
                      padding: 0,
                      cursor: 'pointer',
                    }}
                    title="点击查看榜首标的详情"
                  >
                    <TrendingUp size={12} style={{ color: 'var(--text-secondary)' }} />
                    <span className="metric-label">榜首</span>
                    <span className="metric-val mono">{data.picks[0].finalScore.toFixed(1)}</span>
                    <span className="metric-val">{data.picks[0].name}</span>
                    <span className="metric-muted mono">{data.picks[0].code}</span>
                  </button>
                </>
              )}
            </div>
          )}

          {/* Active Views */}
          {(activeTab === 'overview' || activeTab === 'rotation') && (
            <RotationSection
              data={data}
              onSelectPick={setSelectedPick}
              onFilterBySector={handleFilterBySector}
            />
          )}

          {(activeTab === 'overview' || activeTab === 'analysis') && (
            <AnalysisSection data={data} onSelectPick={setSelectedPick} />
          )}

          {(activeTab === 'overview' || activeTab === 'picks') && (
            <div ref={picksRef}>
              <PicksTableSection
                data={data}
                selectedCode={selectedPick?.code ?? null}
                onSelectPick={setSelectedPick}
                sectorFilter={sectorFilter}
                onSectorFilterChange={setSectorFilter}
                dateFilter={dateFilter}
                onDateFilterChange={setDateFilter}
              />
            </div>
          )}

          {/* References */}
          <ReferencesSection references={data.references} />
        </main>
      </div>

      {/* Notion Side Peek Stock Drawer */}
      <StockDrawer
        pick={selectedPick}
        references={data.references}
        onClose={() => setSelectedPick(null)}
        onPrev={
          selectedIndex > 0
            ? () => setSelectedPick(data.picks[selectedIndex - 1])
            : undefined
        }
        onNext={
          selectedIndex >= 0 && selectedIndex < data.picks.length - 1
            ? () => setSelectedPick(data.picks[selectedIndex + 1])
            : undefined
        }
      />
    </div>
  );
};

export default App;
