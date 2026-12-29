/* Aditya Joshi — the live windows.
   Every stage on the page holds a small working interface instead of a picture: an editor in the hero,
   each project's own screen in the work section, a commit graph for the career, a terminal for the toolkit,
   a locator for the about section and a message being written at the end.
   The windows are decoration: every fact they show is also written in the page beside them. */
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => 1 - (1 - t) ** 3;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const rnd = (i) => { const x = Math.sin(i * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
const turnTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const rupees = new Intl.NumberFormat('en-IN');
const $ = (id) => document.getElementById(id);

// Markup helpers: appear at a point in the scene, type between two points, count up from a point.
const r = (at, speed) => `data-r style="--at:${at}${speed ? `;--sp:${speed}` : ''}"`;
const type = (text, a, b, clear) => `<span data-type="${text}" data-a="${a}" data-b="${b}"${clear ? ` data-clear="${clear}"` : ''}></span><i class="caret"></i>`;
const count = (to, a, pre = '') => `<b data-count="${to}" data-a="${a}" data-pre="${pre}">${pre}0</b>`;

// Canvases are drawn at the screen's real pixel density, so nothing in a window looks soft.
const fit = (canvas) => {
  const scale = Math.min(3, devicePixelRatio || 1);
  const w = Math.round(canvas.clientWidth * scale);
  const h = Math.round(canvas.clientHeight * scale);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  return scale;
};

/* ASCII Habitat's koi, after the extension's own code: each fish is a bending spine, its outline and
   pattern are sampled cell by cell against that spine, and a tap drops food that nearby koi swim to. */
const koiPond = (el, pointer) => {
  const canvas = el.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const clock = el.querySelector('[data-clock]');
  const date = el.querySelector('[data-date]');
  const NODES = 12;
  const INKS = { white: [244, 240, 230], red: [222, 66, 40], black: [40, 40, 48], gold: [238, 182, 64], orange: [236, 124, 44], fin: [226, 216, 204], food: [232, 178, 104] };
  const KINDS = ['kohaku', 'chagoi', 'sanke', 'ogon', 'showa'];
  const course = -.62;
  const halfWidth = (s) => {
    if (s < .12) return .1 * Math.sin((s / .12) * Math.PI / 2) ** .6;
    if (s < .35) return .1 + .016 * Math.sin(((s - .12) / .23) * Math.PI / 2);
    if (s < .82) return .116 - .088 * smooth(.35, .82, s);
    return .028 + ((s - .82) / .18) * .1;
  };
  const blotch = (s, a, seed) => Math.sin(s * 11 + seed) * Math.cos(a * 22 + seed * 1.3) + .6 * Math.sin(s * 23 + a * 15 + seed * 2.1) + .35 * Math.sin(s * 5 - seed * .7);
  const fish = Array.from({ length: 11 }, (_, i) => ({
    id: i + 1, x: (i * .381966 + .1) % 1, y: (i * .618034 + .25) % 1, heading: course + (rnd(i + 9) - .5) * .7, depth: .35 + rnd(i + 2) * .65,
    kind: KINDS[i % KINDS.length], phase: rnd(i) * 6, nodes: new Float32Array(NODES * 2), laid: false, show: 0, lap: 0,
  }));
  const spine = new Float32Array(NODES * 2);
  const arc = new Float32Array(NODES);
  let food = [];
  let rings = [];
  let nextDrop = 2.6;
  let cell = 8;

  const drop = (x, y, t) => {
    for (let i = 0; i < 8; i++) {
      const a = rnd(t * 7 + i) * 6.2832;
      const d = cell * 9 * Math.sqrt(rnd(t * 3 + i * 5));
      food.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, born: t });
    }
    rings.push({ x, y, born: t, size: 1 });
    food = food.slice(-40);
  };

  const draw = (one, w, h, fog) => {
    const L = one.span;
    for (let i = 0; i < NODES; i++) {
      const s = i / (NODES - 1);
      const a = Math.max(0, i - 1);
      const b = Math.min(NODES - 1, i + 1);
      let tx = one.nodes[a * 2] - one.nodes[b * 2];
      let ty = one.nodes[a * 2 + 1] - one.nodes[b * 2 + 1];
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl; ty /= tl;
      const off = L * .06 * s ** 1.6 * Math.sin(one.phase - s * 4.5);
      spine[i * 2] = one.nodes[i * 2] - ty * off;
      spine[i * 2 + 1] = one.nodes[i * 2 + 1] + tx * off;
      arc[i] = i ? arc[i - 1] + Math.hypot(spine[i * 2] - spine[i * 2 - 2], spine[i * 2 + 1] - spine[i * 2 - 1]) : 0;
    }
    const total = arc[NODES - 1] || 1;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < NODES; i++) { x0 = Math.min(x0, spine[i * 2]); x1 = Math.max(x1, spine[i * 2]); y0 = Math.min(y0, spine[i * 2 + 1]); y1 = Math.max(y1, spine[i * 2 + 1]); }
    const pad = L * .2;
    const c0 = Math.max(0, Math.floor((x0 - pad) / cell)), c1 = Math.min(Math.ceil(w / cell), Math.ceil((x1 + pad) / cell));
    const r0 = Math.max(0, Math.floor((y0 - pad) / cell)), r1 = Math.min(Math.ceil(h / cell), Math.ceil((y1 + pad) / cell));
    const seed = one.id * 1.37;
    const finBeat = .8 + .2 * Math.sin(one.phase * .7);
    const gap = Math.max(1, cell * .1);
    for (let row = r0; row < r1; row++) {
      for (let col = c0; col < c1; col++) {
        const px = (col + .5) * cell, py = (row + .5) * cell;
        let best = Infinity, s = 0, a = 0, past = false;
        for (let i = 0; i < NODES - 1; i++) {
          const ax = spine[i * 2], ay = spine[i * 2 + 1];
          const sx = spine[i * 2 + 2] - ax, sy = spine[i * 2 + 3] - ay;
          const len2 = sx * sx + sy * sy || 1;
          const raw = ((px - ax) * sx + (py - ay) * sy) / len2;
          const q = clamp(raw);
          const d2 = (px - ax - sx * q) ** 2 + (py - ay - sy * q) ** 2;
          if (d2 < best) { best = d2; s = (arc[i] + q * Math.sqrt(len2)) / total; a = (Math.sqrt(d2) / L) * (sx * (py - ay) - sy * (px - ax) >= 0 ? 1 : -1); past = i === NODES - 2 && raw > 1; }
        }
        if (past) continue;
        const aa = Math.abs(a);
        const wide = halfWidth(s);
        let ink = null, glyph = '';
        if (aa > wide) {
          const pect = s > .17 && s < .34 && aa < wide + .1 * finBeat * Math.sin(((s - .17) / .17) * Math.PI);
          const pelvic = s > .48 && s < .6 && aa < wide + .05 * Math.sin(((s - .48) / .12) * Math.PI);
          if (!pect && !pelvic) continue;
          glyph = (col + row) % 2 ? '-' : '=';
        } else if (s > .82) {
          if (s > .93 && aa < ((s - .93) / .07) * .06) continue;
          glyph = s > .9 ? (a > 0 ? '/' : '\\') : '=';
        } else {
          const patch = blotch(s, a, seed) > .25;
          if (one.kind === 'kohaku') ink = patch && s < .8 ? INKS.red : INKS.white;
          else if (one.kind === 'sanke') ink = rnd(Math.round(s * 30) * 31 + Math.round(a * 60) * 17 + one.id) > .9 && s > .15 ? INKS.black : patch && s < .8 ? INKS.red : INKS.white;
          else if (one.kind === 'showa') ink = blotch(s, a, seed + 4) > .55 ? INKS.white : patch ? INKS.red : INKS.black;
          else ink = one.kind === 'ogon' ? INKS.gold : INKS.orange;
        }
        if (ink) {
          const shade = 1 - .22 * (aa / wide) + .08 * Math.sin(one.phase + s * 9);
          ctx.fillStyle = `rgb(${ink[0] * shade} ${ink[1] * shade} ${ink[2] * shade} / ${fog})`;
          ctx.fillRect(col * cell + gap, row * cell + gap, cell - gap, cell - gap);
          if (cell > 9) { ctx.fillStyle = `rgb(0 0 0 / ${fog * .26})`; ctx.fillText((col * 7 + row * 3) % 5 ? '=' : '#', col * cell + cell * .56, row * cell + cell * .56); }
        } else {
          ctx.fillStyle = `rgb(${INKS.fin} / ${fog * .62})`;
          ctx.fillText(glyph, col * cell + cell * .56, row * cell + cell * .56);
        }
      }
    }
    // Glossy eyes on the bigger fish.
    const across = halfWidth(.09) * .6 * L;
    if (across * 2 >= cell) {
      const dx = (spine[2] - spine[0]) / (arc[1] || 1), dy = (spine[3] - spine[1]) / (arc[1] || 1);
      const hx = spine[0] + dx * .09 * total, hy = spine[1] + dy * .09 * total;
      [-1, 1].forEach((side) => {
        const ex = Math.floor((hx - dy * across * side) / cell) * cell, ey = Math.floor((hy + dx * across * side) / cell) * cell;
        ctx.fillStyle = `rgb(14 12 16 / ${fog})`;
        ctx.fillRect(ex + gap, ey + gap, cell - gap, cell - gap);
        ctx.fillStyle = `rgb(255 252 246 / ${fog})`;
        ctx.fillRect(ex + cell * .5, ey + cell * .25, cell * .24, cell * .24);
      });
    }
  };

  return (p, t, dt) => {
    fit(canvas);
    const { width: w, height: h } = canvas;
    cell = w / 132;
    const now = new Date();
    const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    if (clock.textContent !== time) { clock.textContent = time; date.textContent = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }); }

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgb(255 255 255 / .045)';
    for (let x = 0; x < w; x += cell) ctx.fillRect(Math.round(x), 0, 1, h);
    for (let y = 0; y < h; y += cell) ctx.fillRect(0, Math.round(y), w, 1);
    ctx.font = `${Math.round(cell * 1.05)}px "DM Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Food: a visitor's tap, or a handful dropped now and then so the pond is never still.
    if (pointer.tap) { drop(pointer.x * w, pointer.y * h, t); pointer.tap = false; nextDrop = t + 6; }
    if (t > nextDrop && p > .3) { drop(w * (.25 + rnd(t) * .5), h * (.3 + rnd(t + 4) * .45), t); nextDrop = t + 5.5; }
    food = food.filter((pellet) => t - pellet.born < 12);
    rings = rings.filter((ring) => t - ring.born < 1.6);

    rings.forEach((ring) => {
      const age = (t - ring.born) / 1.6;
      const radius = cell * (1 + age * 9 * ring.size);
      for (let k = 0; k < 30; k++) {
        const a = (k / 30) * 6.2832;
        ctx.fillStyle = `rgb(150 190 230 / ${(1 - age) * .55})`;
        ctx.fillText(k % 2 ? '·' : '~', Math.floor((ring.x + Math.cos(a) * radius) / cell) * cell + cell * .56, Math.floor((ring.y + Math.sin(a) * radius) / cell) * cell + cell * .56);
      }
    });
    food.forEach((pellet) => {
      const age = (t - pellet.born) / 12;
      ctx.fillStyle = `rgb(${INKS.food} / ${Math.min(1, (1 - age) * 3)})`;
      ctx.fillText(age < .7 ? 'o' : '.', Math.floor(pellet.x / cell) * cell + cell * .56, Math.floor(pellet.y / cell) * cell + cell * .56);
    });

    const shown = 5 + Math.round(p * 6);
    fish.forEach((one, i) => {
      one.span = cell * lerp(13, 34, one.depth);
      const seg = one.span / (NODES - 1);
      const lay = () => { for (let k = 0; k < NODES; k++) { one.nodes[k * 2] = one.x - Math.cos(one.heading) * seg * k; one.nodes[k * 2 + 1] = one.y - Math.sin(one.heading) * seg * k; } };
      if (!one.laid) { one.x *= w; one.y *= h; lay(); one.laid = true; }
      one.show += ((i < shown ? 1 : 0) - one.show) * Math.min(1, dt * 2);

      let meal = null, near = cell * 22;
      food.forEach((pellet) => { const d = Math.hypot(pellet.x - one.x, pellet.y - one.y); if (d < near) { near = d; meal = pellet; } });
      const hunger = meal ? .25 + .75 * (1 - near / (cell * 22)) : 0;
      let want = meal ? Math.atan2(meal.y - one.y, meal.x - one.x) : course + (rnd(one.id + 9) - .5) * .5 + .34 * Math.sin(t * .35 + one.id * 1.7);
      // Koi keep their distance: each one steers away from any neighbour that swims too close.
      let ax = 0, ay = 0;
      fish.forEach((other) => {
        if (other === one || other.show < .02 || !other.laid) return;
        const dx = one.x - other.x, dy = one.y - other.y;
        const d = Math.hypot(dx, dy) || 1;
        const room = (one.span + other.span) * .62;
        if (d < room) { ax += dx / d * (1 - d / room); ay += dy / d * (1 - d / room); }
      });
      if (ax || ay) want = Math.atan2(Math.sin(want) + ay * (meal ? 1 : 2.2), Math.cos(want) + ax * (meal ? 1 : 2.2));
      const turn = lerp(1.1, 2.8, hunger) * dt;
      one.heading += clamp(turnTo(one.heading, want), -turn, turn);
      const speed = cell * lerp(4.4, 8.5, one.depth) * lerp(.85 + .25 * Math.sin(t * .5 + one.id), 1.9, hunger);
      one.x += Math.cos(one.heading) * speed * dt;
      one.y += Math.sin(one.heading) * speed * dt;
      one.phase += dt * (2.4 + speed / (cell * 3));
      one.nodes[0] = one.x; one.nodes[1] = one.y;
      let prev = one.heading + Math.PI;
      for (let k = 1; k < NODES; k++) {
        let a = Math.atan2(one.nodes[k * 2 + 1] - one.nodes[k * 2 - 1], one.nodes[k * 2] - one.nodes[k * 2 - 2]);
        a = prev + clamp(turnTo(prev, a), -.24, .24);
        one.nodes[k * 2] = one.nodes[k * 2 - 2] + Math.cos(a) * seg;
        one.nodes[k * 2 + 1] = one.nodes[k * 2 - 1] + Math.sin(a) * seg;
        prev = a;
      }
      if (meal && near < one.span * .1 + cell) { food.splice(food.indexOf(meal), 1); rings.push({ x: meal.x, y: meal.y, born: t, size: .35 }); }
      // A fish that leaves the pond comes back in along the left or the bottom edge.
      if (one.x > w + one.span * 1.2 || one.y < -one.span * 1.2 || one.x < -one.span * 1.4 || one.y > h + one.span * 1.4) {
        one.lap += 1;
        const where = ((one.id * .618034 + one.lap * .381966) % 1) * 1.7;
        one.x = where < 1 ? -one.span * .2 : (where - 1) * w * .9;
        one.y = where < 1 ? h * (.3 + where * .8) : h + one.span * .2;
        one.heading = course + (rnd(one.id + one.lap) - .5) * .5;
        lay();
      }
      if (one.show > .02) draw(one, w, h, one.show * lerp(.42, 1, one.depth));
    });
  };
};

/* Ratings and similarity scores are the real ones from the project's sample data. */
const MOVIES = [{"t":"Toy Story","y":"1995","r":[5.0,4.0,3.0,0,4.5,0,0,5.0],"s":0.26},{"t":"Jumanji","y":"1995","r":[3.5,0,0,0,3.5,0,3.0,0],"s":0.0},{"t":"Heat","y":"1995","r":[0,5.0,0,4.0,0,0,0,0],"s":0.86},{"t":"GoldenEye","y":"1995","r":[0,4.5,0,0,0,4.0,0,0],"s":0.82},{"t":"Sense and Sensibility","y":"1995","r":[0,0,5.0,0,0,0,4.5,0],"s":0.0},{"t":"Toy Story 2","y":"1999","r":[4.5,0,0,0,5.0,0,0,4.0],"s":0.0},{"t":"The Matrix","y":"1999","r":[0,0,0,5.0,0,4.5,0,0],"s":0.77},{"t":"Pride and Prejudice","y":"2005","r":[0,0,4.5,0,0,0,5.0,0],"s":0.0},{"t":"Die Hard","y":"1988","r":[0,5.0,0,4.5,0,4.0,0,0],"s":1},{"t":"Finding Nemo","y":"2003","r":[4.0,0,0,0,4.5,0,0,4.5],"s":0.0}];
const POSTERS = [['#ff9d5c', '#b3263c'], ['#5ec8ff', '#2a3f9e'], ['#7dffb0', '#0f6b5c']];

/* Counting Stars' own art: the village and icons rendered from the clan site's 3D kit. Figures there use plain thousands. */
const art = (name, w = 256, h = 256) => `<img data-src="assets/counting-stars/${name}.webp" alt="" width="${w}" height="${h}" decoding="async">`;
const tally = (to, a, b) => `<b data-n="${to}" data-a="${a}" data-b="${b}">0</b>`;
const figures = new Intl.NumberFormat('en-US');

const PROJECTS = {
  salescope: {
    bar: 'salescope · sales overview',
    vars: '--bar:#1c3f3e;--bar-ink:#dfecea;--glow:#e2552d;--body:#f5ece8',
    html: `
      <aside class="sc-side">
        <b class="sc-logo">salescope<i>.</i></b>
        <span class="sc-import">Import sales</span>
        <span class="sc-file" ${r(.03, 14)}>salescope sample sales<small>900 sales</small></span>
        <ul><li class="on">Overview</li><li>Compare periods</li><li>What if…</li><li>Unusual days</li><li>Insights</li><li>Ask a question</li></ul>
      </aside>
      <div class="sc-main">
        <h4 ${r(.08)}>Sales overview</h4>
        <div class="sc-kpis">
          <div class="sc-card" ${r(.12)}><small>Revenue</small>${count(1230223, .14, '₹')}</div>
          <div class="sc-card" ${r(.16)}><small>Transactions</small>${count(900, .18)}</div>
          <div class="sc-card" ${r(.2)}><small>Average sale</small>${count(1367, .22, '₹')}</div>
          <div class="sc-card" ${r(.24)}><small>Gross profit</small>${count(742107, .26, '₹')}</div>
        </div>
        <div class="sc-row">
          <div class="sc-card sc-chart" ${r(.26)}><small>Revenue over time</small>
            <div class="sc-plot">
              <svg viewBox="0 0 700 220" preserveAspectRatio="none">
                <g class="sc-grid"><path d="M0 20H700M0 86H700M0 152H700M0 218H700"/></g>
                <polygon class="sc-fc sc-range" points="580,70 602,46 700,46 700,142 612,142 592,104"/>
                <path class="sc-line" pathLength="1" d="M0,172 C25,130 45,128 75,128 S115,140 125,125 S150,170 165,150 S180,92 198,96 S235,112 258,124 S290,150 305,134 S330,126 348,116 S372,86 388,96 S415,134 430,128 S452,96 466,104 S478,128 492,112 S506,8 520,10 S534,96 548,118 S568,122 580,70"/>
                <path class="sc-fc sc-dash" d="M580,70 L602,94 L700,94"/>
              </svg>
              <i class="sc-dot"></i>
            </div>
          </div>
          <div class="sc-card sc-forecast" ${r(.76)}><small>Revenue forecast · next week</small>${count(54154, .78, '₹')}<p>Likely between ₹36,757 and ₹71,552</p></div>
        </div>
      </div>`,
    init(el) {
      const line = el.querySelector('.sc-line');
      const dot = el.querySelector('.sc-dot');
      const length = line.getTotalLength();
      return (p) => {
        const k = ease(clamp((p - .3) * 2.3));
        const point = line.getPointAtLength(length * k);
        line.style.strokeDashoffset = 1 - k;
        dot.style.cssText = `left:${point.x / 7}%;top:${point.y / 2.2}%;opacity:${k > 0 ? 1 : 0}`;
      };
    },
  },

  'counting-stars': {
    bar: 'counting stars · clan hq',
    vars: '--bar:#0c1530;--bar-ink:#d9e0f4;--glow:#5a74bd;--body:#14203f',
    time: 8400,
    html: `
      <header class="cs-nav">${art('shield')}<span class="cs-name"><b>Counting Stars</b><small>#29QCLVURL</small></span>
        <nav><span>Home</span><span>Members</span><span>Wars</span><span>Stats</span><span>Admin Dashboard</span></nav><span class="cs-btn gold">Join Us</span></header>
      <div class="cs-pages">
        <section class="cs-home">
          <div class="cs-hero">
            ${[0, 1].map((layer) => `<i class="cs-sky" style="box-shadow:${Array.from({ length: 24 }, (_, i) => `${(rnd(i + layer * 50 + 3) * 62).toFixed(1)}em ${(rnd(i + layer * 50 + 31) * 19).toFixed(1)}em 0 ${(rnd(i + layer * 50 + 77) * .07).toFixed(2)}em rgb(223 232 255/${(.4 + rnd(i + layer * 50 + 5) * .5).toFixed(2)})`).join(',')}"></i>`).join('')}
            <div class="cs-isle"><div>${art('village', 800, 538)}</div>${[[20, .1, 0, .09], [43, -3.3, -1.1, .11], [73, 4.6, -2, .13]].map(([x, y, delay, at]) => `<span class="cs-gold" data-flip="${at}" style="--x:${x}%;--y:${y}em;--d:${delay}s">${art('star')}</span>`).join('')}</div>
            <div class="cs-copy"><h4 class="cs-let" ${r(.02)}>Counting<br>Stars</h4><p ${r(.04)}>A competitive Clash of Clans community focused on wars, Clan Games, Clan Capital and building a strong team together.</p>
              <div class="cs-acts" ${r(.06)}><span class="cs-btn gold">Join the clan</span><span class="cs-btn night">#29QCLVURL<i class="cs-clip"></i></span></div></div>
            <i class="cs-wall"></i>
          </div>
          <div class="cs-hud">${[['Clan level', 'castle', tally(30, .1, .2)], ['Members', 'helmet', `${tally(42, .13, .23)} / 50`], ['War wins', 'swords', tally(343, .16, .27)], ['Clan points', 'trophy', tally(127750, .19, .31)]].map(([name, icon, value], i) => `<div class="cs-res" style="--at:${(.1 + i * .03).toFixed(2)}">${art(icon)}<span><small>${name}</small><i class="cs-skel"></i><b class="cs-num">${value}</b></span></div>`).join('')}</div>
        </section>
        <section class="cs-war">
          <div class="cs-score" data-flip=".41">
            ${[['us', 'Counting Stars', 30, 54, 93], ['them', 'Night Raiders', 28, 47, 88]].map(([side, name, level, stars, wrecked]) => `<div class="cs-team ${side}"><div class="cs-who">${art('shield')}<span><b class="cs-let">${name}</b><small>Level ${level}</small></span></div>
              <div class="cs-big">${art('star')}<b class="cs-let">${tally(stars, .41, .55)}</b></div>
              <div class="cs-dest"><span>Destruction</span><b class="cs-num">${tally(wrecked, .41, .55)}%</b></div><span class="cs-bar"><u style="--w:${wrecked / 100}"></u></span></div>`).join('')}
            <div class="cs-status" ${r(.5)}><b>We are ahead</b><small>Battle Day, 20 vs 20</small></div>
          </div>
          <h5 ${r(.43)}>Member performance</h5>
          <div class="cs-fighters">${[['BATMAN', [3, 100], [3, 100]], ['MrAnaerobic', [3, 100], [2, 86]], ['Athena', [2, 74], null]].map(([name, ...attacks], row) => `<div class="cs-fighter" ${r((.45 + row * .025).toFixed(3))}><i>${row + 1}</i>${art('helmet')}<b>${name}</b>${attacks.map((attack, slot) => {
    if (!attack) return `<span class="cs-atk">No attack ${slot + 1}</span>`;
    const at = .5 + row * .036 + slot * .018;
    return `<span class="cs-atk"><span class="cs-stars">${[0, 1, 2].map((i) => (i < attack[0] ? `<span class="cs-st" data-flip="${(at + i * .008).toFixed(3)}">${art('star-empty')}${art('star')}</span>` : `<span class="cs-st">${art('star-empty')}</span>`)).join('')}</span><em ${r((at + .016).toFixed(3), 20)}>${attack[1]}%</em></span>`;
  }).join('')}</div>`).join('')}</div>
        </section>
        <section class="cs-join">
          <div class="cs-ph"><div><h4 class="cs-let">Join the clan</h4><p>Looking for an active and competitive clan? Tell us about yourself and send an application to Counting Stars.</p></div>${art('scroll')}<i class="cs-wall"></i></div>
          <div class="cs-cols">
            <div class="cs-asks"><h5>Current requirements</h5>
              ${[['castle', 'Minimum Town Hall', 'Town Hall 15'], ['shield', 'Minimum Ranked League', 'P.E.K.K.A 22'], ['coins', 'Expected donations', '1,000'], ['swords', 'War participation', 'Required']].map(([icon, name, value]) => `<div class="cs-ask">${art(icon)}<span><small>${name}</small><b>${value}</b></span></div>`).join('')}
            </div>
            <div class="cs-paper" data-flip=".955">
              <div class="cs-form"><h5>Your application</h5>
                <div class="cs-two"><span><small>Player name *</small><span class="cs-field">${type('Crispy', .77, .8)}</span></span><span><small>Town Hall *</small><span class="cs-field pick"><span data-swap=".82" data-to="TH16">Select</span></span></span></div>
                <span><small>Why do you want to join? *</small><span class="cs-field tall">${type('Active every day, and I never miss a war attack.', .84, .92)}</span></span>
                <span class="cs-btn green" data-flip=".935">Submit application</span>
              </div>
              <div class="cs-sent">${art('star')}<h5>Application submitted</h5><p>Thanks for applying to Counting Stars. Your application has been received by the clan leadership team.</p></div>
            </div>
          </div>
        </section>
      </div>`,
    init(el) {
      const tabs = [...el.querySelectorAll('.cs-nav nav span')];
      const join = el.querySelector('.cs-nav .cs-btn');
      const tallies = [...el.querySelectorAll('[data-n]')].map((node) => ({ node, to: Number(node.dataset.n), a: Number(node.dataset.a), b: Number(node.dataset.b) }));
      const fields = [...el.querySelectorAll('.cs-field [data-type]')].map((node) => ({ field: node.parentElement, a: Number(node.dataset.a), b: Number(node.dataset.b) }));
      // The art is fetched once the work section is a screen away, not with the page.
      const pictures = [...el.querySelectorAll('img[data-src]')];
      new IntersectionObserver((entries, watch) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        pictures.forEach((picture) => { picture.src = picture.dataset.src; });
        watch.disconnect();
      }, { rootMargin: '100% 0px' }).observe(el.closest('.show'));
      return (p) => {
        const page = p < .34 ? 0 : p < .68 ? 1 : 2;
        el.style.setProperty('--page', page);
        tabs.forEach((tab, i) => { tab.classList.toggle('on', i === [0, 2, -1][page]); tab.classList.toggle('tap', i === 2 && p > .31 && p < .34); });
        join.classList.toggle('tap', p > .65 && p < .68);
        tallies.forEach(({ node, to, a, b }) => {
          const shown = figures.format(Math.round(to * ease(clamp((p - a) / (b - a)))));
          if (node.textContent !== shown) node.textContent = shown;
        });
        fields.forEach(({ field, a, b }) => field.classList.toggle('on', p > a - .01 && p < b + .015));
      };
    },
  },

  'graph-rag': {
    bar: 'scheme assistant · graph rag',
    vars: '--bar:#070919;--bar-ink:#cfd0ff;--glow:#5d63ff;--body:#0d1028',
    html: `
      <aside><b>✺ Scheme Assistant</b><span class="gr-new">＋ New chat</span><small>Your chats</small><span class="gr-chat" data-swap=".46" data-to="Schemes for farmers in…">New chat</span><footer><b>4,687 schemes</b><small>Collected in July 2026</small></footer></aside>
      <div class="gr-main">
        <div class="gr-top"><span data-swap=".46" data-to="Schemes for farmers in Bihar">New chat</span><span class="gr-lang"><b>English</b>मराठी</span></div>
        <canvas class="gr-cloud"></canvas>
        <div class="gr-ask">
          <h4>What do you need help with?</h4><p>Say who you are, where you live or what you need.</p>
          <div class="gr-input">${type('Schemes for farmers in Bihar', .08, .32)}<b>↑</b></div>
          <div class="gr-elig"><span><b>Not sure what you can get?</b><small>Answer up to 6 short questions.</small></span><i>Check my eligibility</i></div>
        </div>
        <div class="gr-answer">
          <div class="gr-col">
            <span class="gr-me" ${r(.46)}>Schemes for farmers in Bihar</span>
            <p ${r(.54)}>I found 24 schemes for farmers in Bihar. Another 52 are for all of India.</p>
            <span class="gr-chip" ${r(.62)}>Showing 24 schemes</span>
          </div>
          <div class="gr-list"><h5 ${r(.58)}>24 schemes</h5>
            ${[['Beej Masaale Ki Yojana', 'Encourages farmers to grow identified seed spices.', 'Agriculture Department'], ['Bihar Rajya Fasal Sahayata Yojna', 'Financial support after crop loss from natural calamities.', 'Co-operative Department'], ['Chai Vikas Yojana', 'Subsidies for planting material and machinery for tea farmers.', 'Agriculture Department']]
    .map(([name, what, who], i) => `<div class="gr-item" ${r(.66 + i * .08)}><span>${i + 1}</span><div><b>${name}</b><p>${what}</p><small>All of Bihar · ${who}</small></div></div>`).join('')}
          </div>
        </div>
      </div>`,
    init(el) {
      const canvas = el.querySelector('canvas');
      const ctx = canvas.getContext('2d');
      const N = 1500;
      const hot = new Set(Array.from({ length: 24 }, (_, i) => Math.floor(rnd(i + 3) * N * .8) + 40));
      return (p, t) => {
        fit(canvas);
        const { width: w, height: h } = canvas;
        ctx.clearRect(0, 0, w, h);
        const R = Math.min(w * .47, h * .66);
        const search = clamp((p - .32) / .14);
        const found = clamp((p - .46) / .08);
        for (let i = 0; i < N; i++) {
          const rad = Math.sqrt(i / N);
          const angle = i * 2.39996 + t * .1;
          const ripple = search > 0 && search < 1 ? Math.exp(-((rad - search) ** 2) * 70) * .1 : 0;
          const lift = Math.sin(rad * 9 - t * 1.4) * .025 + (1 - rad) ** 2 * .2 + ripple;
          const glow = hot.has(i) ? found : 0;
          const warm = Math.max(clamp(1 - rad / .26), glow);
          ctx.fillStyle = `rgb(${Math.round(140 + warm * 115)} ${Math.round(146 + warm * 40)} ${Math.round(255 - warm * 185)} / ${Math.min(1, .7 + (1 - rad) * .3 + glow)})`;
          ctx.beginPath();
          ctx.arc(w * .5 + Math.cos(angle) * rad * R, h * .56 + Math.sin(angle) * rad * R * .5 - lift * R, (2 + (1 - rad) * 1.2 + glow * 1.8 * (1 + Math.sin(t * 4 + i) * .25)) * w / 560, 0, 6.2832);
          ctx.fill();
        }
      };
    },
  },

  'ascii-habitat': {
    bar: 'ascii habitat · new tab',
    vars: '--bar:#05060a;--bar-ink:#c8ccd8;--glow:#ff6a3d;--body:#0b0d13',
    html: `
      <canvas></canvas>
      <div class="ah-clock"><b data-clock></b><small data-date></small></div>
      <div class="ah-top"><span class="ah-pill"><i></i><b>Koi</b>⌄</span><span class="ah-pill"><span>Gmail</span><span>YouTube</span><span>GitHub</span><span>Notion</span></span></div>
      <span class="ah-pill ah-tweaks">Tweaks</span>
      <div class="ah-hello" ${r(.05)}>Hello, Aditya</div>
      <div class="ah-search" ${r(.12)}><span>⌕</span>${type('Search the web…', .2, .36)}<b>↑</b></div>
      <div class="ah-hint" ${r(.5)}>Click the pond to drop food</div>`,
    init: koiPond,
  },

  'movie-recommender': {
    bar: 'movie recommender · collaborative filtering',
    vars: '--bar:#120a18;--bar-ink:#f1d9e4;--glow:#ff5c9a;--body:#1c1022',
    html: `
      <div class="mr-left">
        <small>Ratings · each row a movie, each column a viewer</small>
        <div class="mr-rows">${MOVIES.map((movie, i) => `<div class="mr-row${movie.s === 1 ? ' pick' : ''}" style="--at:${(.26 + i * .028).toFixed(3)};--s:${movie.s}"><span>${movie.t}</span><span class="mr-cells">${movie.r.map((v) => `<i style="--v:${v / 5}"></i>`).join('')}</span><span class="mr-sim">${movie.s === 1 ? '<em>your pick</em>' : `<u></u><em>${movie.s.toFixed(2)}</em>`}</span></div>`).join('')}</div>
      </div>
      <div class="mr-right">
        <div ${r(.03)}><small>Pick a movie you liked</small><div class="mr-select">${type('Die Hard (1988)', .08, .2)}</div></div>
        <small ${r(.7)}>Because viewers who liked it also liked</small>
        <div class="mr-recs">${MOVIES.filter((movie) => movie.s < 1).sort((a, b) => b.s - a.s).slice(0, 3).map((movie, i) => `<div class="mr-rec" ${r(.74 + i * .07)}><i style="--a:${POSTERS[i][0]};--b:${POSTERS[i][1]}"></i><span><b>${movie.t}</b><small>${movie.y}</small></span><em>${Math.round(movie.s * 100)}% match</em></div>`).join('')}</div>
      </div>`,
  },

  'student-bot': {
    bar: 'student query bot',
    vars: '--bar:#151617;--bar-ink:#e9e4da;--glow:#f88b10;--body:#232526',
    html: `
      <aside><small>What it knows</small><span class="sb-file">faculty_info.json</span><span class="sb-file">club_info.json</span><span class="sb-file" data-flip=".6">document_info.json</span></aside>
      <div class="sb-main">
        <header><i></i><b>Student Query Bot</b><small>online</small></header>
        <div class="sb-chat">
          <p class="sb-bot" ${r(.02)}>Hi! Ask me about documents, faculty or clubs.</p>
          <p class="sb-me" ${r(.3, 14)}>How do I get a bonafide certificate?</p>
          <div class="sb-tokens" data-flip=".52">${['how', 'do', 'i', 'get', 'a', 'bonafide', 'certificate'].map((word, i) => `<span class="sb-tok${i > 4 ? ' key' : ''}" ${r(.36 + i * .018, 20)}>${word}</span>`).join('')}</div>
          <div class="sb-bot sb-steps" ${r(.7)}><b>Bonafide certificate</b><ol><li ${r(.75)}>Open the certificate section of the student portal.</li><li ${r(.81)}>Send a request for the certificate.</li><li ${r(.87)}>Collect it from the Students Section once notified.</li></ol></div>
        </div>
        <div class="sb-input">${type('How do I get a bonafide certificate?', .06, .28, .3)}<b>➤</b></div>
      </div>`,
  },
};

/* One window: its frame, its scenes, and the small set of things a scene can ask for. */
const build = (slot, scenes, kind = '') => {
  const show = document.createElement('div');
  show.className = `show ${kind}`;
  show.setAttribute('aria-hidden', 'true');
  show.innerHTML = `<div class="show-glow"></div><div class="win"><div class="win-bar"><i></i><i></i><i></i><span></span></div>${scenes.map((scene) => `<div class="scene s-${scene.id}">${scene.def.html}</div>`).join('')}</div>`;
  slot.prepend(show);
  const win = show.querySelector('.win');
  const pointer = { x: .5, y: .5, inside: false, tap: false };
  slot.addEventListener('pointermove', (event) => {
    const box = win.getBoundingClientRect();
    pointer.x = (event.clientX - box.left) / box.width;
    pointer.y = (event.clientY - box.top - box.height * .064) / (box.height * .936);
    pointer.inside = pointer.x > 0 && pointer.x < 1 && pointer.y > 0 && pointer.y < 1;
  });
  slot.addEventListener('pointerleave', () => { pointer.inside = false; });
  win.addEventListener('pointerdown', (event) => {
    const box = win.getBoundingClientRect();
    pointer.x = (event.clientX - box.left) / box.width;
    pointer.y = (event.clientY - box.top - box.height * .064) / (box.height * .936);
    pointer.tap = true;
  });
  scenes.forEach((scene, i) => {
    const el = show.querySelectorAll('.scene')[i];
    scene.el = el;
    scene.p = 0;
    scene.types = [...el.querySelectorAll('[data-type]')].map((node) => ({ node, text: node.dataset.type, a: Number(node.dataset.a), b: Number(node.dataset.b), clear: Number(node.dataset.clear) || 9 }));
    scene.counts = [...el.querySelectorAll('[data-count]')].map((node) => ({ node, to: Number(node.dataset.count), a: Number(node.dataset.a), pre: node.dataset.pre }));
    scene.flips = [...el.querySelectorAll('[data-flip]')].map((node) => ({ node, at: Number(node.dataset.flip) }));
    scene.swaps = [...el.querySelectorAll('[data-swap]')].map((node) => ({ node, at: Number(node.dataset.swap), from: node.textContent, to: node.dataset.to }));
    // Code is typed through its syntax colours: every text node fills in turn, and the caret follows.
    scene.codes = [...el.querySelectorAll('[data-code]')].map((node) => {
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      const parts = [];
      while (walker.nextNode()) parts.push({ node: walker.currentNode, text: walker.currentNode.textContent });
      const caret = Object.assign(document.createElement('i'), { className: 'caret' });
      return { parts, caret, total: parts.reduce((sum, part) => sum + part.text.length, 0), a: Number(node.dataset.a), b: Number(node.dataset.b), shown: -1 };
    });
  });
  const use = (scene) => {
    pointer.tap = false;
    win.style.cssText = scene.def.vars;
    // On the glow alone: it fades between colours, and on the whole show that would restyle every scene for each frame.
    show.querySelector('.show-glow').style.setProperty('--glow', scene.def.vars.match(/--glow:([^;]+)/)[1]);
    show.querySelector('.win-bar span').textContent = scene.def.bar;
    scene.el.classList.add('is-on');
  };
  scenes.forEach((scene) => { scene.tick = scene.def.init?.(scene.el, pointer, scene); });
  return { show, win, pointer, use };
};

const paint = (scene, t, dt) => {
  const p = scene.p;
  scene.el.style.setProperty('--p', p.toFixed(4));
  scene.types.forEach(({ node, text, a, b, clear }) => {
    const shown = p > clear ? '' : text.slice(0, Math.round(text.length * clamp((p - a) / (b - a))));
    if (node.textContent !== shown) node.textContent = shown;
  });
  scene.counts.forEach(({ node, to, a, pre }) => {
    const shown = pre + rupees.format(Math.round(to * ease(clamp((p - a) / .3))));
    if (node.textContent !== shown) node.textContent = shown;
  });
  scene.flips.forEach(({ node, at }) => node.classList.toggle('is-flipped', p > at));
  scene.swaps.forEach(({ node, at, from, to }) => { const shown = p > at ? to : from; if (node.textContent !== shown) node.textContent = shown; });
  scene.codes.forEach((code) => {
    const shown = Math.round(code.total * clamp((p - code.a) / (code.b - code.a)));
    if (shown === code.shown) return;
    code.shown = shown;
    let left = shown;
    let last = code.parts[0];
    code.parts.forEach((part) => {
      const take = clamp(left, 0, part.text.length);
      part.node.textContent = part.text.slice(0, take);
      if (take > 0) last = part;
      left -= part.text.length;
    });
    last.node.after(code.caret);
  });
  scene.tick?.(p, t, dt);
};

// A window only works while it is on screen and the tab is in front.
const run = (slot, step, threshold = .25) => {
  let seen = false;
  let running = false;
  let last = 0;
  const frame = (now) => {
    running = seen && !document.hidden;
    if (running) requestAnimationFrame(frame);
    const dt = Math.min(.05, (now - last) / 1000 || 0);
    last = now;
    step(now, dt);
  };
  const wake = () => { if (!running && seen) { running = true; last = performance.now(); requestAnimationFrame(frame); } };
  new IntersectionObserver(([entry]) => { const was = seen; seen = entry.isIntersecting; if (seen && !was) { step.enter?.(performance.now()); wake(); } }, { threshold }).observe(slot);
  document.addEventListener('visibilitychange', wake);
  reduce.addEventListener('change', wake);
  return wake;
};

/* The work stage: one window, a scene per project, changed by the card that is being read. */
const workStage = $('work-stage');
const cards = [...document.querySelectorAll('.project')];
if (workStage && cards.length) {
  const scenes = cards.map((card) => ({ card, id: card.id.replace('project-', ''), def: PROJECTS[card.id.replace('project-', '')] })).filter((scene) => scene.def);
  const { win, use } = build(workStage, scenes);
  document.documentElement.classList.add('has-show');
  let active = null;
  let since = 0;
  let clock = 0;
  const wake = run(workStage, (now, dt) => {
    clock += dt;
    const line = innerHeight * (innerWidth > 900 ? .5 : .56);
    let current = null;
    let box = null;
    scenes.forEach((scene) => {
      if (scene.card.hidden) return;
      const rect = scene.card.getBoundingClientRect();
      if (!current || rect.top < line) { current = scene; box = rect; }
    });
    if (!current) return;
    if (current !== active) {
      if (active) { active.el.classList.remove('is-on'); active.p = 0; }
      active = current;
      since = now;
      use(active);
      win.classList.remove('is-new');
      void win.offsetWidth;
      win.classList.add('is-new');
    }
    // A scene plays through on its own once it is on stage; scrolling only ever moves it forward faster.
    const scrolled = clamp((line - box.top) / (box.height * .7));
    const target = reduce.matches ? 1 : Math.max(scrolled, (now - since) / (active.def.time || 5600));
    active.p = reduce.matches ? 1 : active.p + (clamp(target) - active.p) * Math.min(1, dt * 5);
    paint(active, clock, dt);
  });
  document.addEventListener('projects:change', wake);
}

/* A window with one scene that plays each time it comes on screen. */
const solo = (slot, id, def, kind) => {
  if (!slot) return;
  const scene = { id, def };
  const { use } = build(slot, [scene], `solo ${kind || ''}`);
  use(scene);
  let since = 0;
  let clock = 0;
  const step = (now, dt) => {
    clock += dt;
    scene.p = reduce.matches ? 1 : clamp((now - since) / def.time);
    paint(scene, clock, dt);
  };
  step.enter = (now) => { since = now; };
  run(slot, step);
};

/* Hero: the introduction, typed into an editor that hangs below the headline. Scrolling stands it up,
   runs its last command, and splits it into six tiles that turn over into the projects.
   Everything is a function of scroll position, so it all runs backwards too. */
const code = (lines) => lines.map((line) => `<div class="l">${line}</div>`).join('');
const EDITOR = {
  bar: 'aditya.ts — portfolio',
  vars: '--bar:#0c1009;--bar-ink:#b9c4a6;--glow:#b6f03c;--body:#10150c',
  html: `
    <div class="ed-tabs"><b>aditya.ts</b><span>projects.json</span><span>README.md</span></div>
    <div class="ed-code" data-code data-a=".03" data-b=".66">${code([
    '<i class="c">// the short version</i>',
    '<i class="k">const</i> aditya = {',
    '  role: <i class="s">"Computer engineer"</i>,',
    '  based: <i class="s">"Pune, India"</i>,',
    '  builds: [<i class="s">"full-stack products"</i>, <i class="s">"data"</i>, <i class="s">"applied AI"</i>],',
    '  now: <i class="s">"Frontend Associate"</i>,',
    '};',
    '',
    '<i class="k">export default</i> aditya;',
  ])}</div>
    <div class="ed-term"><div><i class="p">~/portfolio $</i> ${type('ship --all', .7, .8)}</div>
      <p ${r(.84, 14)}><i class="ok">✓</i> 6 projects</p><p ${r(.89, 14)}><i class="ok">✓</i> 4 roles, 1 degree</p><p ${r(.94, 14)}><i class="ok">✓</i> ready. Opening projects.</p></div>`,
};
const heroStage = $('hero-stage');
if (heroStage && cards.length) {
  const hero = $('top');
  const pin = hero.querySelector('.hero-pin');
  const bits = hero.querySelector('.hero-bits');
  const copy = hero.querySelector('.hero-copy');
  const layers = [...hero.querySelectorAll('[data-depth]')].map((el) => ({ el, depth: Number(el.dataset.depth), lift: Number(el.dataset.lift) }));
  const scene = { id: 'editor', def: EDITOR };
  const { show, win, use } = build(heroStage, [scene], 'solo');
  use(scene);
  const sheet = Object.assign(document.createElement('div'), { className: 'tiles' });
  heroStage.append(sheet);

  let tiles = [];
  let size = null;
  let travel = 1; // how far the hero stays pinned
  let pinH = 1;
  let since = 0;
  let clock = 0;
  let q = 0;
  let mx = 0;
  let my = 0;
  let turn = 0;
  const aim = { x: 0, y: 0 };

  // Each tile has a piece of the finished editor on its front and a project's own window on its back.
  const makeTiles = () => {
    scene.p = 1;
    paint(scene, 0, 0);
    tiles = cards.map((card, i) => {
      const el = Object.assign(document.createElement('div'), { className: 'tile' });
      const front = Object.assign(document.createElement('div'), { className: 'tile-front' });
      const piece = win.cloneNode(true);
      piece.style.transform = '';
      front.append(piece);
      const back = Object.assign(document.createElement('a'), { className: 'tile-back', href: `#${card.id}`, tabIndex: -1 });
      const screen = Object.assign(document.createElement('div'), { className: 'tile-screen' });
      const name = Object.assign(document.createElement('b'), { textContent: card.dataset.short || card.querySelector('h3').textContent });
      const kind = Object.assign(document.createElement('span'), { textContent: card.querySelector('.project-facts dd').textContent });
      back.append(screen, name, kind);
      el.append(front, back);
      sheet.append(el);
      const id = card.id.replace('project-', '');
      const mini = { id, def: PROJECTS[id] };
      build(screen, [mini], 'mini').use(mini);
      return { el, front, piece, back, mini, near: .4 + rnd(i + 3) * .6, spin: rnd(i + 8) - .5 };
    });
  };

  const measure = () => {
    if (!win.offsetWidth) return;
    pinH = pin.offsetHeight;
    travel = hero.offsetHeight - pinH;
    const small = innerWidth <= 900;
    const cols = small ? 2 : 3;
    const rows = Math.ceil(cards.length / cols);
    const W = win.offsetWidth;
    const H = win.offsetHeight;
    const stageW = heroStage.clientWidth;
    const stageH = heroStage.clientHeight;
    const gap = small ? 12 : 22;
    const caption = small ? 40 : 72;
    // Finished cards fill the stage: as wide as the columns allow, unless the rows would then be too tall.
    const cardW = Math.min((stageW * (small ? .92 : .9) - gap * (cols - 1)) / cols, ((stageH * .94 - gap * (rows - 1)) / rows - caption) * 16 / 11);
    const cardH = cardW * 11 / 16 + caption;
    const top = show.offsetTop + win.offsetTop;
    size = { W, H, cols, rows, cardW, cardH, gap, small, drop: copy.offsetTop + copy.offsetHeight + (small ? 28 : 44) - heroStage.offsetTop - top };
    Object.assign(sheet.style, { left: `${show.offsetLeft + win.offsetLeft}px`, top: `${top}px`, width: `${W}px`, height: `${H}px` });
    tiles.forEach(({ el, piece }, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const sx = cardW / (W / cols);
      const sy = cardH / (H / rows);
      Object.assign(el.style, { width: `${cardW}px`, height: `${cardH}px`, left: `${W / 2 - cardW / 2}px`, top: `${H / 2 - cardH / 2}px` });
      Object.assign(piece.style, { width: `${W}px`, height: `${H}px`, transform: `scale(${sx},${sy}) translate(${-col * W / cols}px,${-row * H / rows}px)` });
    });
  };

  const TILT = 40;
  const DEPTH = 1500;
  const place = (still) => {
    const { W, H, cols, rows, cardW, cardH, gap, small, drop } = size;
    const rise = still ? 0 : smooth(0, .42, q);
    const split = still ? 0 : clamp((q - .56) / .36);
    // Once the pin lets go the cards gather and sink towards the project map below.
    const leave = still ? 0 : clamp((scrollY - travel) / pinH);

    layers.forEach(({ el, depth, lift }) => { el.style.transform = `translate3d(${(-mx * depth).toFixed(2)}px,${(-my * depth - q * lift).toFixed(2)}px,0)`; });
    const fade = 1 - smooth(.1, .32, q);
    copy.style.opacity = still ? '' : fade.toFixed(3);
    copy.style.pointerEvents = fade < .3 && !still ? 'none' : '';
    copy.style.transform = still ? '' : `translate3d(${(mx * 8).toFixed(2)}px,${(my * 5 - rise * 150).toFixed(2)}px,0) scale(${(1 - rise * .12).toFixed(4)})`;
    // Set on the element itself: a variable on the pin would restyle every window inside it, every frame.
    if (bits) bits.style.opacity = still ? '' : fade.toFixed(3);

    const tilt = still ? 0 : (1 - rise) * TILT;
    const zoom = lerp(small ? .94 : .9, 1, still ? 0 : rise);
    // Where the leaning window's top edge lands on screen, so it always hangs just under the buttons.
    const rad = tilt * Math.PI / 180;
    const edge = H / 2 * zoom * Math.cos(rad) * DEPTH / (DEPTH + H / 2 * zoom * Math.sin(rad));
    const y = (drop - H / 2 + edge) * (1 - rise);
    const pose = `translate3d(0,${y.toFixed(2)}px,0) perspective(${DEPTH}px) rotateX(${(tilt - my * 3).toFixed(3)}deg) rotateY(${(mx * 4).toFixed(3)}deg) scale(${zoom.toFixed(4)})`;
    win.style.transform = pose;
    sheet.style.transform = pose;
    const open = split > 0;
    // Scenes set their own visibility, so the swap is done with opacity.
    win.style.opacity = open ? '0' : '';
    sheet.classList.toggle('is-open', open);
    if (!open) { sheet.style.opacity = '0'; return; }

    const gather = smooth(0, .75, leave);
    sheet.style.opacity = (1 - smooth(.25, .7, leave)).toFixed(3);
    tiles.forEach(({ el, front, near, spin }, i) => {
      const col = i % cols - (cols - 1) / 2;
      const row = Math.floor(i / cols) - (rows - 1) / 2;
      const t = smooth(0, 1, (split - (i % cols + Math.floor(i / cols)) * .12) / .64);
      const air = Math.sin(t * Math.PI);
      const x = lerp(col * W / cols, col * (cardW + gap), t) * (1 + air * .22) * (1 - gather * .7) - mx * near * 14 * t;
      const down = lerp(row * H / rows, row * (cardH + gap), t) * (1 + air * .3) * (1 - gather * .7) - my * near * 10 * t + gather * pinH * (.2 + near * .25);
      const sx = lerp(W / cols / cardW, 1, t) * (1 - gather * .5);
      const sy = lerp(H / rows / cardH, 1, t) * (1 - gather * .5);
      el.style.transform = `translate3d(${x.toFixed(2)}px,${down.toFixed(2)}px,${(air * near * (small ? 90 : 260)).toFixed(1)}px) rotateX(${(air * spin * 40).toFixed(2)}deg) rotateY(${(t * 180).toFixed(2)}deg) rotateZ(${(air * spin * 24 + gather * spin * 30).toFixed(2)}deg) scale(${sx.toFixed(4)},${sy.toFixed(4)})`;
      front.style.borderRadius = `${(t * 14).toFixed(1)}px`;
    });
  };

  const step = (now, dt) => {
    clock += dt;
    if (!size) return;
    const still = reduce.matches;
    // The cards have faded out on the way to the map: nothing left to move.
    if (!still && q === 1 && scrollY - travel > pinH * .75) {
      if (sheet.style.opacity !== '0') { sheet.style.opacity = '0'; sheet.classList.remove('is-open'); }
      return;
    }
    const goal = clamp(scrollY / Math.max(1, travel));
    const pull = Math.min(1, dt * 11);
    q = Math.abs(goal - q) < .0004 ? goal : q + (goal - q) * pull;
    mx += ((still ? 0 : aim.x) - mx) * Math.min(1, dt * 5);
    my += ((still ? 0 : aim.y) - my) * Math.min(1, dt * 5);
    // The code types itself; the command waits for the scroll.
    const typed = Math.min(.68, (now - since) / 6500);
    scene.p = still ? 1 : Math.max(typed, clamp(q / .25) * .68 + clamp((q - .25) / .27) * .32);
    if (q < .6 || still) paint(scene, clock, dt);
    else {
      // One small window is redrawn per frame, so six of them cost what one does.
      const { mini } = tiles[turn = (turn + 1) % tiles.length];
      mini.p = lerp(.4, .94, smooth(.62, .9, q));
      paint(mini, clock, dt * tiles.length);
    }
    place(still);
  };
  step.enter = (now) => { since = now; };

  makeTiles();
  measure();
  new ResizeObserver(measure).observe(pin);
  new ResizeObserver(measure).observe(copy);
  if (matchMedia('(hover: hover)').matches) {
    pin.addEventListener('pointermove', (event) => { aim.x = event.clientX / innerWidth * 2 - 1; aim.y = event.clientY / innerHeight * 2 - 1; });
    pin.addEventListener('pointerleave', () => { aim.x = 0; aim.y = 0; });
  }
  // Tabbing back to the buttons must never land on something that has faded out.
  copy.addEventListener('focusin', () => { if (q > .1) scrollTo({ top: 0, behavior: 'instant' }); });
  run(hero, step, 0);
}

/* Skills: a terminal that lists the toolkit, and answers when a project, role or tool is picked below. */
const skillsStage = $('skills-stage');
if (skillsStage) {
  const tools = [...document.querySelectorAll('.skill-grid li')].map((item) => item.textContent.trim());
  const groups = [...document.querySelectorAll('.skill-grid > div')].map((group) => ({ name: group.querySelector('dt').textContent, items: [...group.querySelectorAll('li')].map((item) => item.textContent.trim()) }));
  const slug = (text) => text.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  let queue = null;
  document.addEventListener('kit:change', (event) => {
    const picked = document.querySelector('.kit [aria-pressed="true"]');
    queue = picked ? { cmd: `stack --used-with "${picked.textContent.trim()}"`, items: event.detail.map((i) => tools[i]).filter((tool) => tool !== picked.textContent.trim()), hold: 1e9 } : { next: true };
  });
  solo(skillsStage, 'terminal', {
    bar: 'toolkit — zsh',
    vars: '--bar:#0a0d08;--bar-ink:#b9c4a6;--glow:#b6f03c;--body:#0d1109',
    time: 1,
    html: '<div class="tm-log"></div>',
    init(el) {
      const log = el.querySelector('.tm-log');
      let job = null;
      let started = 0;
      let index = -1;
      let chips = [];
      let typed = null;
      const start = (next, t) => {
        job = next;
        started = t;
        const block = document.createElement('div');
        block.className = 'tm-block';
        block.innerHTML = `<div class="tm-cmd"><i class="p">~/toolkit $</i> <span></span><i class="caret"></i></div><div class="tm-chips">${job.items.map((item) => `<span>${item}</span>`).join('')}</div><div class="tm-note">${job.items.length} ${job.items.length === 1 ? 'tool' : 'tools'}</div>`;
        log.querySelector('.is-live')?.classList.remove('is-live');
        block.classList.add('is-live');
        log.append(block);
        while (log.children.length > 2) log.firstChild.remove();
        typed = block.querySelector('.tm-cmd span');
        chips = [...block.querySelectorAll('.tm-chips span, .tm-note')];
      };
      return (p, t) => {
        if (queue) {
          if (queue.next) job = null; else { start(queue, t); }
          queue = null;
        }
        const still = reduce.matches;
        const age = job ? t - started : 0;
        const typing = job ? job.cmd.length * .035 : 0;
        if (!job || age > typing + job.items.length * .07 + job.hold) {
          index = (index + 1) % groups.length;
          start({ cmd: `ls stack/${slug(groups[index].name)}`, items: groups[index].items, hold: 2.6 }, t);
          return;
        }
        const text = still ? job.cmd : job.cmd.slice(0, Math.floor(age / .035));
        if (typed.textContent !== text) typed.textContent = text;
        chips.forEach((chip, i) => chip.classList.toggle('on', still || age > typing + .15 + i * .07));
      };
    },
  }, 'wide');
}

/* About: where to find him, with the time there. */
solo($('about-stage'), 'locator', {
  bar: 'whereabouts',
  vars: '--bar:#0c1009;--bar-ink:#b9c4a6;--glow:#b6f03c;--body:#10150c',
  time: 3200,
  html: `
    <svg class="lo-map" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice">
      <g class="lo-lines">${Array.from({ length: 7 }, (_, i) => `<ellipse cx="205" cy="150" rx="${40 + i * 44}" ry="${26 + i * 30}" style="--i:${i}"/>`).join('')}</g>
      <g class="lo-pin"><circle cx="205" cy="150" r="10"/><circle cx="205" cy="150" r="10"/><circle cx="205" cy="150" r="5"/></g>
    </svg>
    <div class="lo-card" ${r(.2)}><small>Based in</small><b>Pune, India</b><span>18.52° N, 73.86° E</span></div>
    <div class="lo-card lo-time" ${r(.5)}><small>Local time</small><b data-ist></b><span data-day></span></div>`,
  init(el) {
    const time = el.querySelector('[data-ist]');
    const day = el.querySelector('[data-day]');
    return () => {
      const now = new Date();
      const text = now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit' });
      if (time.textContent !== text) { time.textContent = text; day.textContent = now.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'long' }); }
    };
  },
});

/* Contact: a note being written. */
solo($('contact-stage'), 'compose', {
  bar: 'new message',
  vars: '--bar:#0c1009;--bar-ink:#b9c4a6;--glow:#b6f03c;--body:#10150c',
  time: 8200,
  html: `
    <div class="co-row"><small>To</small><span class="co-to" ${r(.04, 14)}>Aditya Joshi</span></div>
    <div class="co-row"><small>Subject</small><b>${type('Let’s build something', .12, .3)}</b></div>
    <div class="co-body" data-code data-a=".34" data-b=".86">${code(['Hi Aditya,', '', 'I saw your work and I’d like to talk about', 'something we are building.', '', 'Do you have time this week?'])}</div>
    <div class="co-foot"><span class="co-send" data-flip=".9">Send <i>➤</i></span><small ${r(.92)}>Your turn: “Send me a note” opens a real one.</small></div>`,
});
