import React from 'react';
import {
  Activity,
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Crown,
  Database,
  Download,
  Flame,
  Layers,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import type { WeeklyPick, WeeklyPicksData } from './types';
import { csvDownloadUrl, fetchWeeklyPicks } from './utils/dataSource';
import { formatDateTime, getSectorMaxScore, getSectorTier, isLeaderPick } from './utils/format';
import {
  getActivePrimarySection,
  useAppRouter,
  type AppRoute,
  type PicksViewKey,
  type PrimarySection,
} from './utils/router';
import { OverviewPage } from './components/OverviewPage';
import { RotationSection } from './components/RotationSection';
import { LeadersSection } from './components/LeadersSection';
import { AnalysisSection } from './components/AnalysisSection';
import { PicksTableSection } from './components/PicksTableSection';
import { ReferencesSection } from './components/ReferencesSection';
import { SectorDetailPage } from './components/SectorDetailPage';
import { StockDetailPage } from './components/StockDetailPage';

interface BreadcrumbItem {
  label: string;
  route?: AppRoute;
  icon?: React.ReactNode;
}

const NAV_ITEMS: { key: PrimarySection; label: string; icon: React.ReactNode }[] = [
  { key: 'overview', label: '总览首页', icon: <LayoutDashboard size={14} /> },
  { key: 'rotation', label: '板块轮动', icon: <Layers size={14} /> },
  { key: 'leaders', label: '龙头一览', icon: <Crown size={14} /> },
  { key: 'analysis', label: '宏观与策略', icon: <Compass size={14} /> },
  { key: 'picks', label: '下周潜力榜单', icon: <Database size={14} /> },
  { key: 'references', label: '参考信源', icon: <BookOpen size={14} /> },
];

export const App: React.FC = () => {
  const [data, setData] = React.useState<WeeklyPicksData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [mobileHeaderOpen, setMobileHeaderOpen] = React.useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState<boolean>(() => {
    try {
      return window.localStorage.getItem('trenddetect:left-sidebar-collapsed') === '1';
    } catch {
      return false;
    }
  });

  const toggleSidebar = React.useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('trenddetect:left-sidebar-collapsed', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const { route, navigate, goBack } = useAppRouter();

  React.useEffect(() => {
    if (!mobileHeaderOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileHeaderOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileHeaderOpen]);

  const fetchData = React.useCallback(async (isManual = false) => {
    try {
      if (isManual) setRefreshing(true);
      const json = await fetchWeeklyPicks();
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

  const navigateAndCloseMobile = React.useCallback(
    (next: AppRoute, options?: { replace?: boolean; preserveScroll?: boolean }) => {
      setMobileHeaderOpen(false);
      navigate(next, options);
    },
    [navigate],
  );

  const navigatePrimary = React.useCallback(
    (section: PrimarySection) => {
      navigateAndCloseMobile({ kind: section } as AppRoute);
    },
    [navigateAndCloseMobile],
  );

  const handleOpenSector = React.useCallback(
    (sector: string, date?: string) => {
      navigateAndCloseMobile({ kind: 'sector', sector, date });
    },
    [navigateAndCloseMobile],
  );

  const handleOpenStockByCode = React.useCallback(
    (code: string, from?: string) => {
      navigateAndCloseMobile({ kind: 'stock', code, from });
    },
    [navigateAndCloseMobile],
  );

  const handleOpenStockFromPicks = React.useCallback(
    (pick: WeeklyPick) => {
      navigateAndCloseMobile({ kind: 'stock', code: pick.code, from: 'picks' });
    },
    [navigateAndCloseMobile],
  );

  const handleOpenStockFromAnalysis = React.useCallback(
    (pick: WeeklyPick) => {
      navigateAndCloseMobile({ kind: 'stock', code: pick.code, from: 'analysis' });
    },
    [navigateAndCloseMobile],
  );

  const handleOpenStockFromLeaders = React.useCallback(
    (pick: WeeklyPick) => {
      navigateAndCloseMobile({ kind: 'stock', code: pick.code, from: 'leaders' });
    },
    [navigateAndCloseMobile],
  );

  const handleFilterUnmatched = React.useCallback(
    (date?: string) => {
      navigateAndCloseMobile({ kind: 'picks', sector: '__unmatched__', date });
    },
    [navigateAndCloseMobile],
  );

  const updatePicksFilters = React.useCallback(
    (patch: { view?: PicksViewKey; sector?: string; date?: string }) => {
      if (route.kind !== 'picks') return;
      navigate(
        {
          kind: 'picks',
          view: patch.view !== undefined ? patch.view : route.view,
          sector: patch.sector !== undefined ? patch.sector || undefined : route.sector,
          date: patch.date !== undefined ? patch.date || undefined : route.date,
        },
        { replace: true, preserveScroll: true },
      );
    },
    [route, navigate],
  );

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

  const activeSection = getActivePrimarySection(route);
  const isDetailRoute = route.kind === 'sector' || route.kind === 'stock';
  const leaderCount = data.picks.filter((p) => isLeaderPick(p) || p.maxBoardCount >= 2).length;

  // Compute fallback parent route & hierarchical breadcrumbs
  const currentStock =
    route.kind === 'stock' ? data.picks.find((p) => p.code === route.code) : undefined;

  const parentFallback: AppRoute = (() => {
    if (route.kind === 'sector') return { kind: 'rotation' };
    if (route.kind === 'stock') {
      if (route.from?.startsWith('sector:')) {
        return { kind: 'sector', sector: route.from.slice('sector:'.length) };
      }
      if (route.from === 'overview') return { kind: 'overview' };
      if (route.from === 'leaders') return { kind: 'leaders' };
      if (route.from === 'analysis') return { kind: 'analysis' };
      return { kind: 'picks' };
    }
    return { kind: 'overview' };
  })();

  const breadcrumbs: BreadcrumbItem[] = (() => {
    switch (route.kind) {
      case 'overview':
        return [{ label: '总览首页', icon: <LayoutDashboard size={14} strokeWidth={2.2} /> }];
      case 'rotation':
        return [
          { label: '总览', route: { kind: 'overview' } },
          { label: '板块轮动', icon: <Layers size={14} strokeWidth={2.2} /> },
        ];
      case 'leaders':
        return [
          { label: '总览', route: { kind: 'overview' } },
          { label: '龙头一览', icon: <Crown size={14} strokeWidth={2.2} /> },
        ];
      case 'analysis':
        return [
          { label: '总览', route: { kind: 'overview' } },
          { label: '宏观与策略', icon: <Compass size={14} strokeWidth={2.2} /> },
        ];
      case 'picks':
        return [
          { label: '总览', route: { kind: 'overview' } },
          { label: '下周潜力榜单', icon: <Database size={14} strokeWidth={2.2} /> },
        ];
      case 'references':
        return [
          { label: '总览', route: { kind: 'overview' } },
          { label: '参考信源', icon: <BookOpen size={14} strokeWidth={2.2} /> },
        ];
      case 'sector':
        return [
          { label: '总览', route: { kind: 'overview' } },
          { label: '板块轮动', route: { kind: 'rotation' } },
          { label: route.sector },
        ];
      case 'stock': {
        const stockLabel = currentStock ? `${currentStock.name} (${currentStock.code})` : route.code;
        if (route.from?.startsWith('sector:')) {
          const secName = route.from.slice('sector:'.length);
          return [
            { label: '总览', route: { kind: 'overview' } },
            { label: '板块轮动', route: { kind: 'rotation' } },
            { label: secName, route: { kind: 'sector', sector: secName } },
            { label: stockLabel },
          ];
        }
        if (route.from === 'leaders') {
          return [
            { label: '总览', route: { kind: 'overview' } },
            { label: '龙头一览', route: { kind: 'leaders' } },
            { label: stockLabel },
          ];
        }
        if (route.from === 'analysis') {
          return [
            { label: '总览', route: { kind: 'overview' } },
            { label: '宏观与策略', route: { kind: 'analysis' } },
            { label: stockLabel },
          ];
        }
        if (route.from === 'overview') {
          return [
            { label: '总览', route: { kind: 'overview' } },
            { label: stockLabel },
          ];
        }
        return [
          { label: '总览', route: { kind: 'overview' } },
          { label: '下周潜力榜单', route: { kind: 'picks' } },
          { label: stockLabel },
        ];
      }
    }
  })();

  const currentTitle = breadcrumbs[breadcrumbs.length - 1]?.label ?? '总览首页';

  return (
    <div className="app-shell">
      {/* Left Notion Sidebar */}
      <aside className={`sidebar ${sidebarCollapsed ? 'is-collapsed' : ''}`} aria-hidden={sidebarCollapsed}>
        <div className="sidebar-header-row">
          <button
            type="button"
            className="sidebar-brand sidebar-brand-btn"
            onClick={() => navigatePrimary('overview')}
            title="返回总览首页"
          >
            <div className="sidebar-brand-icon">
              <TrendingUp size={13} />
            </div>
            <div style={{ minWidth: 0, textAlign: 'left' }}>
              <div className="sidebar-brand-title">TrendDetect</div>
              <div className="sidebar-brand-sub">Weekly Picks Dashboard</div>
            </div>
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon-only sidebar-collapse-btn"
            onClick={toggleSidebar}
            title="收起导航侧边栏"
            aria-label="收起导航侧边栏"
          >
            <PanelLeftClose size={14} />
          </button>
        </div>

        <div className="sidebar-section-label">工作区导航</div>
        <nav style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {NAV_ITEMS.map((item) => {
            const isActive =
              activeSection === item.key &&
              !(route.kind === 'sector' && item.key === 'rotation') &&
              !(route.kind === 'stock');
            const isParentActive =
              activeSection === item.key && (route.kind === 'sector' || route.kind === 'stock');
            return (
              <button
                key={item.key}
                type="button"
                className={`nav-item ${isActive ? 'active' : isParentActive ? 'parent-active' : ''}`}
                onClick={() => navigatePrimary(item.key)}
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
                {item.key === 'leaders' && (
                  <span className="nav-item-count">{leaderCount}</span>
                )}
                {item.key === 'references' && (
                  <span className="nav-item-count">{data.references.length}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-section-label">热点板块详情</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {data.sectors.map((sec) => {
            const tier = getSectorTier(sec.sector, data.conclusion);
            const dotColor =
              tier === '主攻'
                ? 'var(--tag-green-dot)'
                : tier === '观察'
                  ? 'var(--tag-amber-dot)'
                  : 'var(--tag-red-dot)';
            const isActive =
              (route.kind === 'sector' && route.sector === sec.sector) ||
              (route.kind === 'stock' && route.from === `sector:${sec.sector}`);
            return (
              <button
                key={sec.sector}
                type="button"
                className={`nav-item ${isActive ? 'active' : ''}`}
                onClick={() => handleOpenSector(sec.sector)}
                title={`${sec.sector} (${tier} · ${sec.total_score}/${getSectorMaxScore(sec.scores)})`}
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
      </aside>

      {/* Main Area */}
      <div className="main-area">
        {mobileHeaderOpen && (
          <div
            className="topbar-mobile-backdrop"
            aria-hidden="true"
            onClick={() => setMobileHeaderOpen(false)}
          />
        )}

        <header className={`topbar ${mobileHeaderOpen ? 'is-expanded' : ''}`}>
          <div className="topbar-row">
            {/* Mobile left: optional Back button + clickable header trigger */}
            <div className="topbar-mobile-left">
              {isDetailRoute && (
                <button
                  type="button"
                  className="btn btn-ghost btn-icon-only"
                  onClick={() => goBack(parentFallback)}
                  aria-label="返回上一级"
                >
                  <ArrowLeft size={15} />
                </button>
              )}
              <button
                type="button"
                className="topbar-mobile-trigger"
                aria-expanded={mobileHeaderOpen}
                aria-label={mobileHeaderOpen ? '收起顶部导航与概览' : '展开顶部导航与概览'}
                onClick={() => setMobileHeaderOpen((prev) => !prev)}
              >
                <span className="topbar-mobile-title">
                  <span>{currentTitle}</span>
                </span>
                <ChevronDown
                  size={14}
                  className={`topbar-chevron ${mobileHeaderOpen ? 'open' : ''}`}
                />
              </button>
            </div>

            {/* Desktop left area: real clickable Breadcrumb trail */}
            <div className="topbar-left topbar-desktop-only">
              {sidebarCollapsed && (
                <button
                  type="button"
                  className="btn btn-ghost btn-icon-only"
                  onClick={toggleSidebar}
                  title="展开导航侧边栏"
                  aria-label="展开导航侧边栏"
                >
                  <PanelLeftOpen size={14} />
                </button>
              )}
              {isDetailRoute && (
                <button
                  type="button"
                  className="btn btn-ghost btn-icon-only"
                  onClick={() => goBack(parentFallback)}
                  title="返回上一级"
                  aria-label="返回上一级"
                >
                  <ArrowLeft size={14} />
                </button>
              )}
              <nav className="breadcrumb" aria-label="页面层级路径">
                {breadcrumbs.map((crumb, idx) => {
                  const isLast = idx === breadcrumbs.length - 1;
                  return (
                    <React.Fragment key={`${crumb.label}-${idx}`}>
                      {idx > 0 && <ChevronRight size={12} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />}
                      {isLast || !crumb.route ? (
                        <span className="breadcrumb-current">
                          {crumb.icon}
                          <span>{crumb.label}</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="breadcrumb-link"
                          onClick={() => navigateAndCloseMobile(crumb.route!)}
                        >
                          {crumb.label}
                        </button>
                      )}
                    </React.Fragment>
                  );
                })}
              </nav>

              {(route.kind === 'overview' || route.kind === 'rotation') && (
                <span className="tag tag-green" style={{ fontSize: 11 }}>
                  <Flame size={10} />
                  主攻: {data.conclusion.focus_sectors.join(' / ')}
                </span>
              )}
              {route.kind === 'analysis' && (
                <span className="tag tag-red" style={{ fontSize: 11 }}>
                  <Activity size={10} />
                  {data.globalMarket.regime} · {data.globalMarket.a_share_cycle}
                </span>
              )}
              {route.kind === 'picks' && (
                <span className="tag tag-gray mono" style={{ fontSize: 11 }}>
                  主攻 {data.stats.focusMatchedCount} / 观察 {data.stats.watchMatchedCount} / 规避 {data.stats.avoidMatchedCount}
                </span>
              )}
              {route.kind === 'leaders' && (
                <span className="tag tag-blue mono" style={{ fontSize: 11 }}>
                  <Crown size={10} />
                  龙头与连板 {leaderCount} 只
                </span>
              )}
            </div>

            {/* Desktop actions */}
            <div className="topbar-actions topbar-desktop-only">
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
                <RefreshCw size={12} className={refreshing ? 'spin' : undefined} />
                {refreshing ? '刷新中' : '刷新'}
              </button>
              <a href={csvDownloadUrl()} className="btn" download>
                <Download size={12} />
                CSV
              </a>
            </div>

            {/* Mobile compact quick actions */}
            <div className="topbar-mobile-quick">
              <button
                type="button"
                className="btn btn-compact"
                onClick={() => fetchData(true)}
                disabled={refreshing}
                aria-label="刷新数据"
              >
                <RefreshCw size={12} className={refreshing ? 'spin' : undefined} />
                <span>{refreshing ? '刷新中' : '刷新'}</span>
              </button>
              <a href={csvDownloadUrl()} className="btn btn-compact" download aria-label="下载 CSV">
                <Download size={12} />
                <span>CSV</span>
              </a>
            </div>
          </div>

          {/* Mobile expandable panel */}
          {mobileHeaderOpen && (
            <div className="topbar-mobile-panel">
              <div className="topbar-mobile-section">
                <div className="topbar-mobile-label">工作区导航</div>
                <div className="topbar-mobile-nav-grid">
                  {NAV_ITEMS.map((item) => {
                    const isActive = activeSection === item.key && !isDetailRoute;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        className={`topbar-mobile-nav-btn ${isActive ? 'active' : ''}`}
                        onClick={() => navigatePrimary(item.key)}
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
                        {item.key === 'leaders' && (
                          <span className="nav-item-count">{leaderCount}</span>
                        )}
                        {item.key === 'references' && (
                          <span className="nav-item-count">{data.references.length}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="topbar-mobile-section">
                <div className="topbar-mobile-label">当前状态</div>
                <div className="topbar-mobile-tags">
                  <span className="tag tag-green topbar-mobile-wrap-tag">
                    <Flame size={10} style={{ flexShrink: 0 }} />
                    <span>主攻: {data.conclusion.focus_sectors.join(' / ')}</span>
                  </span>
                  <span className="tag tag-red">
                    <Activity size={10} style={{ flexShrink: 0 }} />
                    <span>{data.globalMarket.regime} · {data.globalMarket.a_share_cycle}</span>
                  </span>
                </div>
              </div>

              {data.sectors.length > 0 && (
                <div className="topbar-mobile-section">
                  <div className="topbar-mobile-label">热点板块详情</div>
                  <div className="topbar-mobile-sectors">
                    {data.sectors.map((sec) => {
                      const tier = getSectorTier(sec.sector, data.conclusion);
                      const dotColor =
                        tier === '主攻'
                          ? 'var(--tag-green-dot)'
                          : tier === '观察'
                            ? 'var(--tag-amber-dot)'
                            : 'var(--tag-red-dot)';
                      const isActive = route.kind === 'sector' && route.sector === sec.sector;
                      return (
                        <button
                          key={sec.sector}
                          type="button"
                          className={`topbar-mobile-sector-chip ${isActive ? 'active' : ''}`}
                          onClick={() => handleOpenSector(sec.sector)}
                        >
                          <span
                            className="tag-dot"
                            style={{ background: dotColor }}
                          />
                          <span>{sec.sector}</span>
                          <span className="nav-item-count">{sec.total_score}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="topbar-mobile-meta">
                <span className="mono">
                  {data.params.direction.toUpperCase()} · {Math.round(data.params.momentumWeight * 100)}/{Math.round(data.params.newsWeight * 100)}/{Math.round(data.params.activityWeight * 100)}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Clock size={11} />
                  {formatDateTime(data.generatedAt)}
                </span>
              </div>
            </div>
          )}
        </header>

        <main className="content-container">
          {route.kind === 'overview' && (
            <OverviewPage data={data} onNavigate={navigateAndCloseMobile} />
          )}

          {route.kind === 'rotation' && (
            <RotationSection
              data={data}
              onOpenSector={handleOpenSector}
              onOpenStock={handleOpenStockByCode}
              onFilterUnmatched={handleFilterUnmatched}
            />
          )}

          {route.kind === 'leaders' && (
            <LeadersSection
              data={data}
              onSelectPick={handleOpenStockFromLeaders}
              onOpenSector={handleOpenSector}
            />
          )}

          {route.kind === 'analysis' && (
            <AnalysisSection
              data={data}
              onSelectPick={handleOpenStockFromAnalysis}
              onOpenSector={handleOpenSector}
            />
          )}

          {route.kind === 'picks' && (
            <PicksTableSection
              data={data}
              onSelectPick={handleOpenStockFromPicks}
              onOpenSector={handleOpenSector}
              view={route.view ?? 'all'}
              onViewChange={(view) => updatePicksFilters({ view })}
              sectorFilter={route.sector ?? ''}
              onSectorFilterChange={(sector) => updatePicksFilters({ sector })}
              dateFilter={route.date ?? ''}
              onDateFilterChange={(date) => updatePicksFilters({ date })}
            />
          )}

          {route.kind === 'references' && (
            <ReferencesSection references={data.references} />
          )}

          {route.kind === 'sector' && (
            <SectorDetailPage
              data={data}
              sectorName={route.sector}
              dateFilter={route.date}
              onNavigate={navigateAndCloseMobile}
              onGoBack={() => goBack(parentFallback)}
            />
          )}

          {route.kind === 'stock' && (
            <StockDetailPage
              data={data}
              code={route.code}
              from={route.from}
              onNavigate={navigateAndCloseMobile}
              onGoBack={() => goBack(parentFallback)}
            />
          )}
        </main>
      </div>
    </div>
  );
};

export default App;
