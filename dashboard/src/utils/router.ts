import React from 'react';

export type PrimarySection = 'overview' | 'rotation' | 'leaders' | 'analysis' | 'picks' | 'references';

export type PicksViewKey = 'all' | 'focus' | 'leaders' | 'watch' | 'avoid' | 'unmatched';

export type AppRoute =
  | { kind: 'overview' }
  | { kind: 'rotation' }
  | { kind: 'leaders' }
  | { kind: 'analysis' }
  | { kind: 'picks'; sector?: string; date?: string; view?: PicksViewKey }
  | { kind: 'references' }
  | { kind: 'sector'; sector: string; date?: string }
  | { kind: 'stock'; code: string; from?: string };

const VALID_PICKS_VIEWS = new Set<PicksViewKey>(['all', 'focus', 'leaders', 'watch', 'avoid', 'unmatched']);

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parseHash(rawHash: string): AppRoute {
  const cleaned = rawHash.replace(/^#/, '');
  if (!cleaned || cleaned === '/' || cleaned === '/overview') {
    return { kind: 'overview' };
  }

  const qIdx = cleaned.indexOf('?');
  const pathPart = qIdx >= 0 ? cleaned.slice(0, qIdx) : cleaned;
  const queryPart = qIdx >= 0 ? cleaned.slice(qIdx + 1) : '';
  const params = new URLSearchParams(queryPart);

  if (pathPart === '/rotation') {
    return { kind: 'rotation' };
  }

  if (pathPart === '/leaders') {
    return { kind: 'leaders' };
  }

  if (pathPart === '/analysis') {
    return { kind: 'analysis' };
  }

  if (pathPart === '/references') {
    return { kind: 'references' };
  }

  if (pathPart.startsWith('/sectors/')) {
    const sector = safeDecode(pathPart.slice('/sectors/'.length));
    if (sector) {
      const date = params.get('date') || undefined;
      return { kind: 'sector', sector, date };
    }
    return { kind: 'rotation' };
  }

  if (pathPart.startsWith('/picks/')) {
    const code = safeDecode(pathPart.slice('/picks/'.length));
    if (code) {
      const from = params.get('from') || undefined;
      return { kind: 'stock', code, from };
    }
    return { kind: 'picks' };
  }

  if (pathPart === '/picks') {
    const sector = params.get('sector') || undefined;
    const date = params.get('date') || undefined;
    const rawView = params.get('view') as PicksViewKey | null;
    const view = rawView && VALID_PICKS_VIEWS.has(rawView) ? rawView : undefined;
    return { kind: 'picks', sector, date, view };
  }

  return { kind: 'overview' };
}

export function buildHash(route: AppRoute): string {
  switch (route.kind) {
    case 'overview':
      return '#/overview';
    case 'rotation':
      return '#/rotation';
    case 'leaders':
      return '#/leaders';
    case 'analysis':
      return '#/analysis';
    case 'references':
      return '#/references';
    case 'picks': {
      const params = new URLSearchParams();
      if (route.view && route.view !== 'all') params.set('view', route.view);
      if (route.sector) params.set('sector', route.sector);
      if (route.date) params.set('date', route.date);
      const qs = params.toString();
      return qs ? `#/picks?${qs}` : '#/picks';
    }
    case 'sector': {
      const base = `#/sectors/${encodeURIComponent(route.sector)}`;
      if (route.date) {
        const params = new URLSearchParams();
        params.set('date', route.date);
        return `${base}?${params.toString()}`;
      }
      return base;
    }
    case 'stock': {
      const base = `#/picks/${encodeURIComponent(route.code)}`;
      if (route.from) {
        const params = new URLSearchParams();
        params.set('from', route.from);
        return `${base}?${params.toString()}`;
      }
      return base;
    }
  }
}

export function getActivePrimarySection(route: AppRoute): PrimarySection {
  switch (route.kind) {
    case 'overview':
      return 'overview';
    case 'rotation':
    case 'sector':
      return 'rotation';
    case 'leaders':
      return 'leaders';
    case 'analysis':
      return 'analysis';
    case 'picks':
    case 'stock':
      if (route.kind === 'stock' && route.from?.startsWith('sector:')) {
        return 'rotation';
      }
      if (route.kind === 'stock' && route.from === 'leaders') {
        return 'leaders';
      }
      if (route.kind === 'stock' && route.from === 'analysis') {
        return 'analysis';
      }
      if (route.kind === 'stock' && route.from === 'overview') {
        return 'overview';
      }
      return 'picks';
    case 'references':
      return 'references';
  }
}

export function useAppRouter() {
  const [route, setRoute] = React.useState<AppRoute>(() => parseHash(window.location.hash));

  React.useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHash(window.location.hash));
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = React.useCallback((next: AppRoute, options?: { replace?: boolean; preserveScroll?: boolean }) => {
    const nextHash = buildHash(next);
    const sameHash = window.location.hash === nextHash;

    if (options?.replace) {
      window.history.replaceState(null, '', nextHash);
      setRoute(next);
    } else if (!sameHash) {
      window.location.hash = nextHash;
      setRoute(next);
    } else {
      setRoute(next);
    }

    if (!options?.preserveScroll) {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, []);

  const goBack = React.useCallback(
    (parentRoute: AppRoute) => {
      navigate(parentRoute);
    },
    [navigate],
  );

  return { route, navigate, goBack };
}
