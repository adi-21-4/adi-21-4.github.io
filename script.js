(() => {
  const root = document.documentElement;
  const $ = (id) => document.getElementById(id);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  /* Theme: the new theme spreads from the toggle with an uneven, organic edge. */
  const themeToggle = $('theme-toggle');
  const syncTheme = () => {
    const light = root.dataset.theme === 'light';
    themeToggle?.setAttribute('aria-label', light ? 'Switch to dark theme' : 'Switch to light theme');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#cdf545' : '#232e18');
  };
  const setTheme = (theme) => {
    root.dataset.theme = theme;
    syncTheme();
    try { localStorage.setItem('portfolio-theme', theme); } catch { /* The theme still works for this visit. */ }
  };
  const edgePath = (x, y, radius, t) => {
    const count = 72;
    const points = Array.from({ length: count }, (_, i) => {
      const a = (i / count) * Math.PI * 2;
      const r = radius * (1 + .06 * Math.sin(a * 5 + t * 4) + .035 * Math.sin(a * 11 - t * 3 + .8));
      return [x + Math.cos(a) * r, y + Math.sin(a) * r];
    });
    const at = (i) => points[(i + count) % count];
    let d = `M ${at(0)[0].toFixed(1)} ${at(0)[1].toFixed(1)}`;
    for (let i = 0; i < count; i += 1) {
      const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      d += ` C ${[p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]].map((n) => n.toFixed(1)).join(' ')}`;
    }
    return `path("${d} Z")`;
  };
  themeToggle?.addEventListener('click', () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    if (!document.startViewTransition || reduceMotion.matches) { setTheme(next); return; }
    const box = themeToggle.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) * 1.15;
    const transition = document.startViewTransition(() => setTheme(next));
    transition.ready.then(() => {
      const steps = 24;
      const clipPath = Array.from({ length: steps + 1 }, (_, i) => {
        const t = i / steps;
        return edgePath(x, y, reach * t * t * (3 - 2 * t), t);
      });
      root.animate({ clipPath }, { duration: 1100, pseudoElement: '::view-transition-new(root)' });
    }).catch(() => { /* A skipped transition still changes the theme. */ });
  });
  syncTheme();

  /* Project filter */
  const filters = [...document.querySelectorAll('[data-filter]')];
  const projects = [...document.querySelectorAll('.project')];
  const applyFilter = (category) => {
    filters.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.filter === category)));
    projects.forEach((card) => { card.hidden = category !== 'all' && card.dataset.category !== category; });
    const shown = projects.filter((card) => !card.hidden).length;
    $('results-count').textContent = `Showing ${shown} ${shown === 1 ? 'project' : 'projects'}`;
    document.dispatchEvent(new CustomEvent('projects:change'));
  };
  filters.forEach((button) => button.addEventListener('click', () => applyFilter(button.dataset.filter)));
  // A link from the project map must work even when the filter has hidden its target.
  document.addEventListener('click', (event) => {
    const hash = event.target.closest?.('a[href^="#project-"]')?.hash;
    if (hash && document.querySelector(hash)?.hidden) applyFilter('all');
  });

  /* Toolkit: a project or role lights its tools; a tool lights the places it was used. */
  const kitStatus = $('kit-status');
  const kitIntro = kitStatus.textContent;
  const picks = [...document.querySelectorAll('.kit-pick')];
  const kitTools = [...document.querySelectorAll('.skill-grid [data-in]')].map((item) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'kit-tool';
    button.textContent = item.textContent;
    button.setAttribute('aria-pressed', 'false');
    item.replaceChildren(button);
    return { button, places: item.dataset.in.split(' ') };
  });
  const joinNames = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
  let kitChoice = null;
  const chooseKit = (button) => {
    kitChoice = button === kitChoice ? null : button;
    const place = kitChoice?.dataset.pick;
    const tool = kitTools.find((item) => item.button === kitChoice);
    const usedIn = picks.filter((pick) => tool?.places.includes(pick.dataset.pick));
    const uses = kitTools.filter((item) => item.places.includes(place));
    picks.forEach((pick) => {
      pick.setAttribute('aria-pressed', String(pick === kitChoice));
      pick.toggleAttribute('data-lit', usedIn.includes(pick));
    });
    kitTools.forEach((item) => {
      item.button.setAttribute('aria-pressed', String(item.button === kitChoice));
      item.button.toggleAttribute('data-lit', uses.includes(item));
    });
    if (place) kitStatus.textContent = `${kitChoice.textContent}: ${uses.length} of these tools, lit below.`;
    else if (tool) kitStatus.textContent = `I used ${kitChoice.textContent} in ${joinNames(usedIn.map((pick) => pick.textContent))}.`;
    else kitStatus.textContent = kitIntro;
  };
  [...picks, ...kitTools.map((item) => item.button)].forEach((button) => button.addEventListener('click', () => chooseKit(button)));

  /* Mobile navigation */
  const menuToggle = $('menu-toggle');
  const mobileNav = $('mobile-nav');
  const setMenu = (open) => {
    menuToggle.setAttribute('aria-expanded', String(open));
    menuToggle.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
    mobileNav.hidden = !open;
  };
  menuToggle.addEventListener('click', () => setMenu(mobileNav.hidden));
  mobileNav.addEventListener('click', (event) => { if (event.target.closest('a')) setMenu(false); });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || mobileNav.hidden) return;
    setMenu(false);
    menuToggle.focus();
  });
  matchMedia('(min-width: 901px)').addEventListener('change', () => setMenu(false));

  $('current-year').textContent = String(new Date().getFullYear());
})();
