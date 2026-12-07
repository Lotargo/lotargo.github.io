(function () {
  const root = document.documentElement;
  const storageKey = 'lotargo-header-edge';
  const edges = ['top', 'right', 'bottom', 'left'];
  const horizontal = matchMedia('(max-width: 1080px)');
  const vertical = matchMedia('(max-width: 760px), (max-height: 740px)');

  function readEdge() {
    try {
      const edge = localStorage.getItem(storageKey);
      if (edges.includes(edge)) return edge;
    } catch {}
    return 'top';
  }

  function showEdge(edge) {
    root.dataset.dockEdge = edge;
    root.toggleAttribute('data-dock-compact', (edge === 'left' || edge === 'right' ? vertical : horizontal).matches);
  }

  const edge = readEdge();
  root.dataset.headerEdge = edge;
  showEdge(edge);
  for (const query of [horizontal, vertical]) {
    query.addEventListener('change', () => showEdge(root.dataset.dockEdge));
  }

  const requestedLang = new URLSearchParams(location.search).get('lang');
  if (requestedLang === 'en' || requestedLang === 'ru') root.lang = requestedLang;
  try {
    if (requestedLang === 'en' || requestedLang === 'ru') {
      localStorage.setItem('lotargo-lang', requestedLang);
    } else {
      const lang = localStorage.getItem('lotargo-lang');
      if (lang === 'en' || lang === 'ru') root.lang = lang;
    }
    if (localStorage.getItem('lotargo-theme') === 'dark') {
      root.dataset.theme = 'dark';
      document.querySelector('meta[name="theme-color"]').content = '#000000';
    }
  } catch {}

  window.LOTARGO_HEADER = { storageKey, readEdge, showEdge };
})();
