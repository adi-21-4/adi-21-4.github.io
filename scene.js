import * as THREE from './assets/vendor/three.min.js';

/*
 * Two scenes, both drawn from facts already in the page markup:
 *   1. graph: projects and the tools they share. Pull, turn, pick.
 *   2. world: one set of blocks on one fixed canvas. Scrolling carries it from chapter to chapter:
 *      a computer, the six projects, the career tower (one slab per month), a keyboard (one key per
 *      tool), a map pin, and the computer again.
 * Block positions are a pure function of scroll position, so every flight also runs backwards.
 * Both scenes render only while something is moving.
 */
const root = document.documentElement;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = THREE.MathUtils.clamp;
const damp = THREE.MathUtils.damp;

/* Theme colours are OKLCH tokens in CSS; a 1px canvas turns them into sRGB for Three.js. */
const swatch = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
const token = (name) => {
  swatch.clearRect(0, 0, 1, 1);
  swatch.fillStyle = getComputedStyle(root).getPropertyValue(name).trim();
  swatch.fillRect(0, 0, 1, 1);
  const [r, g, b] = swatch.getImageData(0, 0, 1, 1).data;
  return new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
};

const createStage = (canvas, { fov = 32, frame, resize, theme }) => {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 1, .1, 200);
  const rig = new THREE.Group();
  const sun = new THREE.DirectionalLight(0xffffff, 2.1);
  sun.position.set(-3, 6, 7);
  scene.add(rig, sun, new THREE.HemisphereLight(0xffffff, 0x9aa58a, 1.7));

  const stage = { renderer, scene, camera, rig, width: 1, height: 1 };
  let onScreen = false;
  let running = false;
  let last = 0;
  const tick = (now) => {
    const dt = last ? Math.min((now - last) / 1000, .05) : 1 / 60;
    last = now;
    const moving = frame(dt);
    renderer.render(scene, camera);
    if (!moving || !onScreen) { running = false; renderer.setAnimationLoop(null); }
  };
  stage.wake = () => {
    if (running || !onScreen) return;
    running = true;
    last = 0;
    renderer.setAnimationLoop(tick);
  };
  const measure = () => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    Object.assign(stage, { width, height });
    camera.aspect = width / height;
    renderer.setSize(width, height, false);
    resize(stage);
    camera.updateProjectionMatrix();
    frame(0);
    renderer.render(scene, camera);
    stage.wake();
  };
  stage.start = () => {
    theme();
    new ResizeObserver(measure).observe(canvas);
    new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; stage.wake(); }).observe(canvas);
    new MutationObserver(() => { theme(); frame(0); renderer.render(scene, camera); stage.wake(); })
      .observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    canvas.addEventListener('webglcontextrestored', measure);
    reduceMotion.addEventListener('change', stage.wake);
  };
  const point = new THREE.Vector3();
  stage.toScreen = (vector, parent) => {
    point.copy(vector);
    parent.localToWorld(point).project(camera);
    return { x: (point.x * .5 + .5) * stage.width, y: (-point.y * .5 + .5) * stage.height, depth: point.z };
  };
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  stage.rayAt = (x, y) => {
    raycaster.setFromCamera(ndc.set((x / stage.width) * 2 - 1, 1 - (y / stage.height) * 2), camera);
    return raycaster;
  };
  return stage;
};

/* Turning by drag, with inertia. home = null keeps the angle; otherwise it eases back. */
const createTurn = (yaw, pitch, { home = true, limit = .7 } = {}) => ({
  yaw, pitch, vy: 0, held: false,
  drag(dx, dy) {
    this.yaw += dx * .008;
    this.pitch = clamp(this.pitch + dy * .006, pitch - limit, pitch + limit);
    this.vy = dx * .008 * 60;
  },
  reset() { this.vy = 0; this.returning = true; },
  update(dt, group) {
    if (!this.held) {
      if (reduceMotion.matches) this.vy = 0;
      this.yaw += this.vy * dt;
      this.vy = damp(this.vy, 0, 4, dt);
      if (home || this.returning) {
        const speed = reduceMotion.matches ? 1000 : 3;
        this.yaw = damp(this.yaw, yaw, speed, dt);
        this.pitch = damp(this.pitch, pitch, speed, dt);
        if (Math.abs(this.yaw - yaw) + Math.abs(this.pitch - pitch) < .002) this.returning = false;
      }
    }
    group.rotation.set(this.pitch, this.yaw, 0);
    const away = home || this.returning ? Math.abs(this.yaw - yaw) + Math.abs(this.pitch - pitch) : 0;
    return Math.abs(this.vy) > .01 || (away > .002 && !this.held);
  },
});

/* One pointer contract for all scenes: down, drag, tap, hover. */
const bindPointer = (canvas, { down, drag, up, tap, hover, leave }) => {
  let active = null;
  const locate = (event) => {
    const box = canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top, touch: event.pointerType === 'touch' };
  };
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || active) return;
    const at = locate(event);
    active = { id: event.pointerId, start: at, last: at, moved: false };
    canvas.setPointerCapture(event.pointerId);
    down?.(at);
  });
  canvas.addEventListener('pointermove', (event) => {
    const at = locate(event);
    if (!active) { hover?.(at); return; }
    if (event.pointerId !== active.id) return;
    if (!active.moved && Math.hypot(at.x - active.start.x, at.y - active.start.y) < 6) return;
    active.moved = true;
    drag?.(at, at.x - active.last.x, at.y - active.last.y);
    active.last = at;
  });
  const finish = (event) => {
    if (!active || event.pointerId !== active.id) return;
    const { moved, last } = active;
    active = null;
    up?.();
    if (!moved && event.type === 'pointerup') tap?.(last);
  };
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);
  canvas.addEventListener('pointerleave', () => { if (!active) leave?.(); });
};

const listText = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
const projectCards = [...document.querySelectorAll('.project')];

/* 1. The project graph */
const startGraph = () => {
  const wrap = document.getElementById('graph');
  const canvas = document.getElementById('graph-canvas');
  const labels = document.getElementById('graph-labels');
  const status = document.getElementById('graph-status');
  const link = document.getElementById('graph-link');
  const resetButton = document.getElementById('graph-reset');
  const intro = status.textContent;

  const nodes = [];
  const edges = [];
  const tools = new Map();
  projectCards.forEach((card) => {
    const project = { kind: 'project', name: card.querySelector('h3').textContent, short: card.dataset.short, id: card.id, near: [] };
    nodes.push(project);
    card.querySelectorAll('.stack li').forEach(({ textContent: name }) => {
      if (!tools.has(name)) { tools.set(name, { kind: 'tool', name, near: [] }); nodes.push(tools.get(name)); }
      const tool = tools.get(name);
      edges.push([project, tool]);
      project.near.push(tool);
      tool.near.push(project);
    });
  });
  nodes.forEach((node, i) => {
    node.shared = node.kind === 'tool' && node.near.length > 1;
    node.radius = node.kind === 'project' ? .42 : .13 + .07 * (node.near.length - 1);
    // Fibonacci start: deterministic, so the map looks the same on every visit.
    const y = 1 - (2 * i + 1) / nodes.length;
    const a = i * 2.39996;
    node.home = new THREE.Vector3(Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y)).multiplyScalar(3);
    node.velocity = new THREE.Vector3();
  });
  const delta = new THREE.Vector3();
  for (let step = 0; step < 420; step += 1) {
    const heat = .09 * (1 - step / 420) + .004;
    nodes.forEach((node) => node.velocity.copy(node.home).multiplyScalar(-.42).setZ(node.home.z * -1.1));
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        delta.subVectors(nodes[i].home, nodes[j].home);
        const both = nodes[i].kind === 'project' && nodes[j].kind === 'project';
        delta.multiplyScalar((both ? 11 : 2.1) / Math.max(delta.lengthSq(), .08) / Math.max(delta.length(), .3));
        nodes[i].velocity.add(delta);
        nodes[j].velocity.sub(delta);
      }
    }
    edges.forEach(([a, b]) => {
      delta.subVectors(b.home, a.home);
      delta.multiplyScalar(2.2 * (1 - 1.25 / Math.max(delta.length(), .01)));
      a.velocity.add(delta);
      b.velocity.sub(delta);
    });
    nodes.forEach((node) => node.home.addScaledVector(node.velocity.clampLength(0, 6), heat));
  }
  const centre = nodes.reduce((sum, node) => sum.add(node.home), new THREE.Vector3()).divideScalar(nodes.length);
  const bounds = new THREE.Vector3();
  nodes.forEach((node) => {
    node.home.sub(centre);
    node.velocity.set(0, 0, 0);
    node.position = node.home.clone().multiplyScalar(reduceMotion.matches ? 1 : .55);
    bounds.max(delta.set(Math.abs(node.home.x), Math.abs(node.home.y), Math.abs(node.home.z)));
  });

  let selected = null;
  let held = null;
  let packetTime = Infinity;
  const colors = {};
  const turn = createTurn(-.25, .12, { home: false, limit: 1 });
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const scale = new THREE.Vector3();
  const middle = new THREE.Vector3();
  const force = new THREE.Vector3();
  const plane = new THREE.Plane();

  const material = () => new THREE.MeshStandardMaterial({ roughness: .62, metalness: 0 });
  const balls = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 32, 20), material(), nodes.length);
  const rods = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8, 1, true), material(), edges.length);
  const packets = new THREE.InstancedMesh(new THREE.SphereGeometry(.075, 12, 8), new THREE.MeshBasicMaterial(), 6);
  balls.frustumCulled = rods.frustumCulled = packets.frustumCulled = false;

  const isLit = (node) => !selected || node === selected || selected.near.includes(node);
  const paint = () => {
    nodes.forEach((node, i) => {
      node.color ??= new THREE.Color();
      node.color.copy(node === selected ? colors.signal : node.kind === 'project' ? colors.node : colors.soft);
      if (!isLit(node)) node.color.lerp(colors.field, .72);
      balls.setColorAt(i, node.color);
    });
    edges.forEach(([a, b], i) => {
      const lit = selected && (a === selected || b === selected);
      const color = new THREE.Color().copy(lit ? colors.signal : colors.soft).lerp(colors.field, lit ? 0 : selected ? .78 : .3);
      rods.setColorAt(i, color);
    });
    balls.instanceColor.needsUpdate = rods.instanceColor.needsUpdate = true;
    packets.material.color.copy(colors.signal);
  };

  const simulate = (dt) => {
    if (!dt) return 0;
    let energy = 0;
    const steps = 4;
    const h = dt / steps;
    for (let s = 0; s < steps; s += 1) {
      nodes.forEach((node) => {
        if (node === held) return;
        force.subVectors(node.home, node.position).multiplyScalar(16);
        node.near.forEach((other) => {
          force.addScaledVector(other.position, 34).addScaledVector(other.home, -34)
            .addScaledVector(node.position, -34).addScaledVector(node.home, 34);
        });
        node.velocity.addScaledVector(force, h).multiplyScalar(Math.exp(-5.5 * h));
      });
      nodes.forEach((node) => { if (node !== held) node.position.addScaledVector(node.velocity, h); });
    }
    if (reduceMotion.matches) {
      // Same end state, no springing.
      nodes.forEach((node) => { if (node !== held) { node.position.copy(node.home); node.velocity.set(0, 0, 0); } });
      return 0;
    }
    nodes.forEach((node) => { energy = Math.max(energy, node.velocity.length(), node === held ? 0 : node.position.distanceTo(node.home)); });
    return energy;
  };

  nodes.forEach((node) => {
    const real = node.kind === 'project' || node.shared;
    const label = document.createElement(real ? 'button' : 'span');
    label.className = 'node-label';
    label.dataset.kind = node.kind;
    label.textContent = node.short || node.name;
    if (real) {
      label.type = 'button';
      label.setAttribute('aria-pressed', 'false');
      label.addEventListener('click', () => select(node === selected ? null : node));
    } else label.setAttribute('aria-hidden', 'true');
    labels.append(label);
    node.label = label;
  });
  const measureLabels = () => nodes.forEach((node) => { node.size = [node.label.offsetWidth, node.label.offsetHeight]; });

  const order = () => [...nodes].sort((a, b) => (b === selected) - (a === selected)
    || Boolean(selected) * (isLit(b) - isLit(a))
    || (b.kind === 'project') - (a.kind === 'project') || b.near.length - a.near.length);
  let labelOrder = order();
  const placeLabels = () => {
    const pxPerUnit = stage.height / (2 * Math.tan(THREE.MathUtils.degToRad(stage.camera.fov / 2)) * stage.camera.position.z);
    const spots = new Map(nodes.map((node) => [node, stage.toScreen(node.position, stage.rig)]));
    // Nodes are obstacles too, so no label is printed across a dot; the small ones only if there is room.
    const taken = nodes.map((node) => {
      const { x, y } = spots.get(node);
      const r = node.radius * pxPerUnit;
      return { dot: true, minor: node.kind === 'tool' && !node.shared, x: x - r, y: y - r, w: r * 2, h: r * 2 };
    });
    const free = (box, skip) => box.y > 0 && box.y + box.h < stage.height && !taken.some((o) => !(skip && o[skip])
      && box.x < o.x + o.w && box.x + box.w > o.x && box.y < o.y + o.h && box.y + box.h > o.y);
    labelOrder.forEach((node) => {
      const { x, y } = spots.get(node);
      const r = node.radius * pxPerUnit;
      const [w, h] = node.size;
      const inset = (left) => clamp(left, 4, stage.width - w - 4);
      const wanted = node.kind === 'project' || node.shared || (selected && isLit(node));
      const boxes = wanted ? [[x - w / 2, y + r + 2], [x - w / 2, y - r - h - 2], [x + r + 2, y - h / 2], [x - r - w - 2, y - h / 2],
        [x - r, y - r - h - 2], [x + r - w, y - r - h - 2], [x - r, y + r + 2], [x + r - w, y + r + 2]]
        .map(([left, top]) => ({ x: inset(left), y: top, w, h })) : [];
      const spot = boxes.find((box) => free(box)) ?? boxes.find((box) => free(box, 'minor'))
        // A project, or a tool of the selected one, may cross a dot rather than go unnamed.
        ?? (node.kind === 'project' || (selected && isLit(node)) ? boxes.find((box) => free(box, 'dot')) : undefined);
      node.label.toggleAttribute('data-off', !spot);
      if (!spot) return;
      taken.push(spot);
      node.label.style.transform = `translate(${spot.x.toFixed(1)}px,${spot.y.toFixed(1)}px)`;
    });
  };

  const stage = createStage(canvas, {
    fov: 30,
    theme() {
      Object.assign(colors, { field: token('--field'), node: token('--node'), soft: token('--node-soft'), signal: token('--signal') });
      paint();
    },
    resize({ camera, width, height }) {
      // Leave room for the caption below and the labels at the sides.
      const usableW = Math.max(width - 130, width * .78);
      const usableH = height - (width > 620 ? 190 : 70);
      const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const spreadX = Math.hypot(bounds.x, bounds.z * .5);
      camera.position.z = Math.max((bounds.y + .4) * height / usableH / half, (spreadX + .4) * height / usableW / half);
      camera.position.y = width > 620 ? -(height * .035) * (2 * half * camera.position.z) / height : 0;
      measureLabels();
    },
    frame(dt) {
      const energy = simulate(dt);
      const turning = turn.update(dt, stage.rig);
      stage.rig.updateMatrixWorld(true);
      nodes.forEach((node, i) => {
        const r = node.radius * (node === selected ? 1.15 : 1);
        balls.setMatrixAt(i, matrix.compose(node.position, quaternion.identity(), scale.setScalar(r)));
      });
      edges.forEach(([a, b], i) => {
        delta.subVectors(b.position, a.position);
        const length = delta.length();
        quaternion.setFromUnitVectors(up, delta.divideScalar(length || 1));
        const lit = selected && (a === selected || b === selected);
        rods.setMatrixAt(i, matrix.compose(middle.addVectors(a.position, b.position).multiplyScalar(.5), quaternion, scale.set(lit ? .03 : .018, length, lit ? .03 : .018)));
      });
      // On selection, each tool sends one bead into the project it builds.
      packetTime += dt;
      const t = packetTime / .9;
      const flowing = selected && t < 1 && !reduceMotion.matches;
      packets.visible = Boolean(flowing);
      if (flowing) {
        packets.count = Math.min(6, selected.near.length);
        selected.near.slice(0, 6).forEach((other, i) => {
          const [from, to] = selected.kind === 'project' ? [other, selected] : [selected, other];
          packets.setMatrixAt(i, matrix.makeTranslation(middle.lerpVectors(from.position, to.position, t * t * (3 - 2 * t))));
        });
        packets.instanceMatrix.needsUpdate = true;
      }
      balls.instanceMatrix.needsUpdate = rods.instanceMatrix.needsUpdate = true;
      placeLabels();
      return energy > .004 || turning || flowing;
    },
  });
  stage.rig.add(balls, rods, packets);

  const select = (node) => {
    selected = node;
    packetTime = 0;
    labelOrder = order();
    nodes.forEach((item) => {
      item.label.toggleAttribute('data-on', item === selected);
      item.label.toggleAttribute('data-dim', !isLit(item));
      if (item.label.type === 'button') item.label.setAttribute('aria-pressed', String(item === selected));
    });
    const names = selected?.near.map((item) => item.name) ?? [];
    status.textContent = !selected ? intro : selected.kind === 'project'
      ? `${selected.name} is built with ${listText(names)}.`
      : `${selected.name} is used in ${listText(names)}.`;
    link.hidden = selected?.kind !== 'project';
    if (!link.hidden) { link.href = `#${selected.id}`; link.textContent = `See ${selected.short || selected.name}`; }
    resetButton.hidden = !selected && !turned;
    paint();
    stage.wake();
  };

  let turned = false;
  const pick = ({ x, y, touch }) => {
    let best = null;
    let bestGap = touch ? 20 : 9;
    nodes.forEach((node) => {
      const at = stage.toScreen(node.position, stage.rig);
      const r = node.radius * stage.height / (2 * Math.tan(THREE.MathUtils.degToRad(stage.camera.fov / 2)) * stage.camera.position.z);
      const gap = Math.hypot(at.x - x, at.y - y) - r;
      if (gap < bestGap) { best = node; bestGap = gap; }
    });
    return best;
  };
  const hit = new THREE.Vector3();
  const facing = new THREE.Vector3();
  bindPointer(canvas, {
    down(at) {
      held = pick(at);
      if (held) {
        stage.rig.localToWorld(hit.copy(held.position));
        plane.setFromNormalAndCoplanarPoint(stage.camera.getWorldDirection(facing), hit);
      } else { turn.held = true; turn.vy = 0; turn.returning = false; }
      wrap.classList.add('is-dragging');
    },
    drag(at, dx, dy) {
      if (held) {
        if (stage.rayAt(at.x, at.y).ray.intersectPlane(plane, hit)) {
          held.position.copy(stage.rig.worldToLocal(hit));
          held.velocity.set(0, 0, 0);
        }
      } else {
        turn.drag(dx, dy);
        turned = true;
        resetButton.hidden = false;
      }
      stage.wake();
    },
    up() { held = null; turn.held = false; wrap.classList.remove('is-dragging'); stage.wake(); },
    tap(at) { const node = pick(at); select(node === selected ? null : node); },
    hover(at) { wrap.classList.toggle('is-hover', Boolean(pick(at))); },
    leave() { wrap.classList.remove('is-hover'); },
  });
  resetButton.addEventListener('click', () => {
    turned = false;
    turn.reset();
    select(null);
    labels.querySelector('button')?.focus({ preventScroll: true });
  });
  document.fonts?.ready.then(() => { measureLabels(); stage.wake(); });
  stage.start();
};

/* Project shapes as small bitmaps: # block, o signal, - alternate. */
const SPRITES = {
  'counting-stars': [
    '...........##...........', '...........##...........', '..........####..........', '..........####..........',
    '.....################...', '......##############....', '.......############.....', '........##########......',
    '.......############.....', '.......#####.#####......', '......####.....####.....', '......##.........##.....',
    '........................', '..oo.......oo.......oo..', '.oooo.....oooo.....oooo.', '..oo.......oo.......oo..'],
  'ascii-habitat': [
    '....##..........##......', '....###........###......', '....####......####......', '....##############......',
    '...################.....', '...###oo######oo###.....', '...###oo######oo###.....', '-..################..-..',
    '.--#######--#######--...', '...######----######.....', '.--################--...', '-...##############...-..',
    '......##########.....##.', '.....############.....##', '....##############...##.', '....##################..'],
  'movie-recommender': [
    '########################', '#.##.##.##.##.##.##.##.#', '########################', '#......##......##......#',
    '#......##.oooo.##......#', '#..--..##.oooo.##..--..#', '#.----.##.oooo.##.----.#', '#.----.##.oooo.##.----.#',
    '#..--..##.oooo.##..--..#', '#......##.oooo.##......#', '#......##......##......#', '########################',
    '#.##.##.##.##.##.##.##.#', '########################'],
  'student-bot': [
    '...##################...', '..####################..', '.########oooooo########.', '.#######oo####oo#######.',
    '.#############oo#######.', '.############oo########.', '.##########oo##########.', '.##########oo##########.',
    '.######################.', '.##########oo##########.', '..#########oo#########..', '...##################...',
    '.....####...............', '.....###................', '.....#..................'],
};

/* 2. The block world. Shapes are lists of cells: [x, y, z, kind, scaleX, scaleY, scaleZ].
   Kinds index PALETTE. Every shape stands on the floor at y = 0. */
const PALETTE = ['--block', '--block-alt', '--signal', '--block-pale', '--block-tint', '--block-case'];
const LIME = 0, DARK = 1, BLUE = 2, PALE = 3, TINT = 4, CASE = 5;

const sprite = (rows, depth = 3) => {
  const cells = [];
  rows.forEach((row, y) => [...row].forEach((mark, x) => {
    if (mark === '.') return;
    const kind = mark === 'o' ? BLUE : mark === '-' ? DARK : LIME;
    for (let z = 0; z < depth; z += 1) cells.push([x - (row.length - 1) / 2, rows.length - 1 - y, z - (depth - 1) / 2 + (kind ? .5 : 0), kind]);
  }));
  return cells;
};

/* The screen is 19 by 12 pixels: a monogram on arrival, a smile at the end. */
const SCREENS = {
  monogram: [
    '...................', '...................',
    '...###......###....', '..#...#......#.....', '..#...#......#.....', '..#####......#.....',
    '..#...#..#...#.....', '..#...#..#...#.....', '..#...#...###..ooo.',
    '...................', '...................', '...................'],
  smile: [
    '...................', '...................',
    '....##.......##....', '....##.......##....', '....##.......##....',
    '...................',
    '..#.............#..', '..##...........##..', '...####.....####...', '.....#########.....',
    '...................', '...................'],
};
const computer = (screen) => () => {
  const cells = [];
  for (let x = 0; x < 21; x += 1) for (let y = 0; y < 14; y += 1) {
    const edge = x === 0 || x === 20 || y === 0 || y === 13;
    const mark = edge ? '' : SCREENS[screen][12 - y][x - 1];
    const lit = mark === '#' || mark === 'o';
    cells.push([x - 10, y + 5, edge ? .6 : lit ? .25 : 0, edge ? PALE : mark === '#' ? LIME : mark === 'o' ? BLUE : DARK]);
    cells.push([x - 10, y + 5, -1, PALE]);
    if (x > 3 && x < 17 && y > 2 && y < 11) cells.push([x - 10, y + 5, -2, PALE]);
  }
  for (let x = -2; x <= 2; x += 1) for (let y = 1; y < 5; y += 1) cells.push([x, y, -1, PALE]);
  for (let x = -5; x <= 5; x += 1) for (let z = -3; z <= 1; z += 1) cells.push([x, 0, z, PALE]);
  for (let x = -8; x <= 6; x += 1) for (let z = 0; z < 5; z += 1) {
    const space = z === 4 && x > -5 && x < 3;
    cells.push([x, 0, z + 5, space ? LIME : (x === 6 && z === 1) ? BLUE : DARK, .92, .8, .92]);
  }
  for (let x = 0; x < 2; x += 1) for (let z = 0; z < 3; z += 1) cells.push([x + 9, 0, z + 6, z ? PALE : LIME]);
  return cells;
};

const random = (seed) => { const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

const shapes = {
  computer: computer('monogram'),
  goodbye: computer('smile'),
  // Loose blocks drifting at both sides, clear of the project map, its title and its caption.
  ring: () => Array.from({ length: 150 }, (_, i) => {
    const a = (random(i) - .5) * 1.75;
    const r = 1 + random(i + 200) * .6;
    const size = .5 + random(i + 900) * 1.3;
    return [(i % 2 ? 1 : -1) * Math.cos(a) * 26 * r, 13 + Math.sin(a) * 15 * r, -8 + random(i + 400) * 16, i % 13 ? TINT : PALE, size, size, size, true];
  }),
  // A chart standing up out of a flat sheet of cells: spreadsheet in, picture out.
  salescope: () => {
    const cells = [];
    const heights = [3, 5, 4, 7, 6, 9, 8, 12];
    for (let x = 0; x < 18; x += 1) for (let z = 0; z < 10; z += 1) cells.push([x - 8.5, 0, z - 4.5, (x + z) % 2 ? DARK : CASE, 1, .5, 1]);
    heights.forEach((height, i) => {
      for (let y = 0; y < height; y += 1) for (let a = 0; a < 4; a += 1) {
        cells.push([i * 2 + (a % 2) - 7.5, y + .75, Math.floor(a / 2) - .5, i === heights.length - 1 ? BLUE : LIME]);
      }
    });
    return cells;
  },
  // A question node wired through a hub to the records around it.
  'graph-rag': () => {
    const cells = [];
    const ball = (cx, cy, cz, r, kind) => {
      for (let x = -r; x <= r; x += 1) for (let y = -r; y <= r; y += 1) for (let z = -r; z <= r; z += 1) {
        const d = Math.hypot(x, y, z);
        if (d <= r + .3 && d > r - 1.1) cells.push([cx + x, cy + y + 10, cz + z, kind]);
      }
    };
    ball(0, 0, 0, 3, BLUE);
    [[-9, 0, 0], [9, 0, 0], [-4.5, 6, -3], [4.5, 6, 3], [-4.5, -6, 3], [4.5, -6, -3]].forEach(([x, y, z], i) => {
      ball(x, y, z, 1.5, LIME);
      const length = Math.hypot(x, y, z);
      for (let s = 4; s < length - 2; s += .8) cells.push([x * s / length, y * s / length + 10, z * s / length, i < 2 ? BLUE : DARK, .6, .6, .6]);
    });
    return cells;
  },
  // Based in Pune: a map pin, hollow, turned on a lathe.
  pin: () => {
    const cells = [];
    for (let y = 0; y <= 19; y += 1) {
      const r = y < 11 ? .2 + y * .43 : Math.sqrt(Math.max(0, 5.6 ** 2 - (y - 14) ** 2));
      for (let x = -6; x <= 6; x += 1) for (let z = -6; z <= 6; z += 1) {
        const d = Math.hypot(x, z);
        const cap = y >= 18;
        if (d > r + .2 || (!cap && d < r - 1.3)) continue;
        cells.push([x, y, z, Math.hypot(x, y - 14) < 2.5 ? DARK : LIME]);
      }
    }
    return cells;
  },
};
Object.entries(SPRITES).forEach(([name, rows]) => { shapes[name] = () => sprite(rows); });

/* A keyboard with exactly one key per tool listed in the page. */
const toolItems = [...document.querySelectorAll('.skill-grid li')];
const keyRows = 5;
const keysPerRow = Math.ceil(toolItems.length / keyRows);
shapes.keyboard = () => {
  const pitch = 1.9;
  const cells = toolItems.map((_, i) => {
    const row = Math.floor(i / keysPerRow);
    const inRow = Math.min(keysPerRow, toolItems.length - row * keysPerRow);
    // Every row spans the full width, so a shorter last row gets wider keys.
    const width = keysPerRow * pitch / inRow;
    return [(i % keysPerRow + .5) * width - keysPerRow * pitch / 2, 1.45, (row - (keyRows - 1) / 2) * pitch, PALE, width - .2, 1, pitch - .2];
  });
  const w = Math.ceil(keysPerRow * pitch / 2) + 1;
  for (let x = -w; x <= w; x += 1) for (let z = -6; z <= 6; z += 1) cells.push([x, .25, z, CASE, 1, Math.abs(x) === w || Math.abs(z) === 6 ? 1.6 : 1, 1]);
  return cells;
};

/* The tower: one slab per month on a real calendar, the degree as the core, roles beside it. */
const FIRST_YEAR = 2022;
const today = new Date();
const YEARS = Math.max(5, today.getFullYear() - FIRST_YEAR + 1);
const MONTH = 25 / (YEARS * 12); // The calendar gains a year every January; the tower keeps its height.
const monthAt = (value, end) => { const [y, m] = value.split('-').map(Number); return (y - FIRST_YEAR) * 12 + m - (end ? 0 : 1); };
const nowMonth = (today.getFullYear() - FIRST_YEAR) * 12 + today.getMonth() + 1;
const roles = [...document.querySelectorAll('.role')].map((element, i) => {
  const from = monthAt(element.dataset.from);
  const to = element.dataset.to === 'now' ? Math.max(nowMonth, from + 1) : monthAt(element.dataset.to, true);
  return { element, from, to, degree: 'degree' in element.dataset, side: i % 2 ? 1 : -1, middle: (from + to) / 2 * MONTH };
});
const towerCells = (active) => roles.flatMap((role, r) => {
  const on = r === active;
  return Array.from({ length: role.to - role.from }, (_, m) => {
    const month = role.from + m;
    const y = (month + .5) * MONTH;
    const kind = on ? BLUE : role.degree ? (month % 12 ? DARK : PALE) : LIME;
    if (role.degree) return [0, y, 0, kind, 5, MONTH, 5];
    return [role.side * (on ? 5.6 : 4.4), y, on ? 1.6 : .6, kind, 3.6, MONTH, 3.6];
  });
});

/* A cube with softened edges, so it catches the light like a real toy block. */
const softCube = () => {
  const geometry = new THREE.BoxGeometry(1, 1, 1, 5, 5, 5);
  const { position, normal } = geometry.attributes;
  const point = new THREE.Vector3();
  const core = new THREE.Vector3();
  const edge = .1;
  for (let i = 0; i < position.count; i += 1) {
    // Only the outer ring of each face bends; the middle stays flat.
    point.fromBufferAttribute(position, i);
    ['x', 'y', 'z'].forEach((axis) => { if (Math.abs(Math.abs(point[axis]) - .3) < .01) point[axis] = Math.sign(point[axis]) * (.5 - edge); });
    core.copy(point).clampScalar(edge - .5, .5 - edge);
    point.sub(core).normalize();
    normal.setXYZ(i, point.x, point.y, point.z);
    point.multiplyScalar(edge).add(core);
    position.setXYZ(i, point.x, point.y, point.z);
  }
  return geometry;
};

const smallScreen = matchMedia('(max-width: 900px)');
const mix = THREE.MathUtils.lerp;
const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const unit = (t) => clamp(t, 0, 1);

const startWorld = () => {
  const $ = (id) => document.getElementById(id);
  const world = $('world');
  const canvas = $('world-canvas');
  const coarse = matchMedia('(pointer: coarse)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const FOV = 26;
  const TAN = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 400);

  /* Light: one warm window from the upper left, and a soft room for reflections. */
  const sun = new THREE.DirectionalLight(0xfff3dc, 2.7);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(coarse ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 110 });
  sun.shadow.bias = -.0006;
  sun.shadow.normalBias = .05;
  sun.shadow.radius = 5;
  const sunFrom = new THREE.Vector3(-20, 34, 26);
  scene.add(sun, sun.target);
  {
    const room = new THREE.Scene();
    room.background = new THREE.Color(.42, .43, .4);
    const panel = (x, y, z, w, h, power) => {
      const light = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(power, power, power * .95), side: THREE.DoubleSide }));
      light.position.set(x, y, z);
      light.lookAt(0, 0, 0);
      room.add(light);
    };
    panel(0, 10, 0, 12, 12, 2.6);
    panel(-10, 5, 6, 7, 9, 3);
    panel(11, 3, 2, 3, 10, 1.6);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(room, .03).texture;
    scene.environmentIntensity = .72;
    pmrem.dispose();
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ color: 0x17210c, opacity: .3 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  // Window blinds that are never drawn, only their shadow is. They open and close with the scroll.
  const blinds = new THREE.InstancedMesh(new THREE.BoxGeometry(38, 1, .1), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), 9);
  blinds.castShadow = true;
  blinds.frustumCulled = false;
  scene.add(blinds);

  /* The chapters, in reading order. Each one says what to build, in which box, and from where to look. */
  const cards = projectCards.map((element, i) => ({
    name: element.dataset.shape, shape: element.dataset.shape, slot: $('work-stage'), element, card: true,
    yaw: i % 2 ? .5 : -.5, pitch: .2, sweep: i % 2 ? -.8 : .8, pad: 1.24, shadow: .3,
  }));
  const chapters = [
    { name: 'hero', shape: 'computer', slot: $('hero-stage'), yaw: -.5, pitch: .24, sweep: .42, push: .3, pad: 1.1, shadow: .2, blinds: 1, blindsX: 15 },
    { name: 'map', shape: 'ring', slot: $('graph'), yaw: 0, pitch: 0, sweep: .25, pad: .86, shadow: 0, fit: [13.5, 21] },
    ...cards,
    ...roles.map((role, i) => ({
      name: `role-${i}`, shape: `tower-${i}`, slot: $('tower'), element: role.element, role,
      yaw: role.degree ? .65 : role.side * -.35 + .2, pitch: role.degree ? .16 : .3, sweep: .2, pad: 1.16, shadow: .15,
      ...(role.degree ? {} : { aim: role.middle, fit: [8.5, 10] }),
    })),
    { name: 'skills', shape: 'keyboard', slot: $('skills-stage'), yaw: -.42, pitch: .82, sweep: .34, pad: 1.12, shadow: .45, centred: true, arrive: .7 },
    { name: 'about', shape: 'pin', slot: $('about-stage'), yaw: -.5, pitch: .16, sweep: .8, pad: 1.34, shadow: .3, centred: true, arrive: .74 },
    { name: 'contact', shape: 'goodbye', slot: $('contact-stage'), yaw: .4, pitch: .2, sweep: -.35, pad: 1.16, shadow: .2, centred: true, blinds: 1, blindsX: -13 },
  ];
  roles.forEach((_, i) => { shapes[`tower-${i}`] = () => towerCells(i); });

  /* Bake every shape into one pose per block. */
  const cellsOf = Object.fromEntries(chapters.map(({ shape }) => [shape, shapes[shape]()]));
  const COUNT = Math.max(...Object.values(cellsOf).map((cells) => cells.length));
  const euler = new THREE.Euler();
  const quaternion = new THREE.Quaternion();
  const poses = Object.fromEntries(Object.entries(cellsOf).map(([name, cells]) => {
    const pose = { position: new Float32Array(COUNT * 3), rotation: new Float32Array(COUNT * 4), scale: new Float32Array(COUNT * 3), kind: new Uint8Array(COUNT), cell: new Int16Array(COUNT) };
    let halfW = 0;
    let top = 0;
    cells.forEach(([x, y, z, , , sy = 1]) => { halfW = Math.max(halfW, Math.hypot(x, z * .6) + .5); top = Math.max(top, y + sy / 2 + .5); });
    let loose = 0;
    for (let i = 0; i < COUNT; i += 1) {
      const c = Math.floor(i * cells.length / COUNT);
      const spare = i > 0 && c === Math.floor((i - 1) * cells.length / COUNT);
      let [x, y, z, kind, sx = 1, sy = 1, sz = 1, tumbled] = cells[c];
      y += .5;
      quaternion.identity();
      if (tumbled) quaternion.setFromEuler(euler.set(random(i) * 6, random(i + 50) * 6, random(i + 99) * 6));
      if (spare) {
        // A few spare blocks lie around on the floor; the rest hide inside the shape.
        const visible = !smallScreen.matches && !tumbled && loose < 16 && random(i + 7) < .12;
        sx = sy = sz = visible ? .55 + random(i + 3) * .5 : 0;
        if (visible) {
          const a = loose * 2.4 + .4;
          const r = halfW * (1.02 + random(i + 11) * .22);
          x = Math.cos(a) * r; y = sx / 2; z = Math.sin(a) * r * .8 + 1;
          kind = loose % 5 ? kind : DARK;
          quaternion.setFromEuler(euler.set(0, random(i + 21) * 6, 0));
          loose += 1;
        }
      }
      pose.position.set([x, y, z], i * 3);
      quaternion.toArray(pose.rotation, i * 4);
      // Shapes made of touching slabs or cubes keep a hairline gap so each block stays readable.
      pose.scale.set([sx * .955, sy * .955, sz * .955], i * 3);
      pose.kind[i] = kind;
      pose.cell[i] = spare ? -1 : c;
    }
    pose.halfW = halfW;
    pose.top = top;
    return [name, pose];
  }));
  chapters.forEach((chapter) => {
    const pose = poses[chapter.shape];
    [chapter.halfH, chapter.halfW] = chapter.fit ?? [pose.top / 2, pose.halfW];
    chapter.aim ??= chapter.fit ? 13 : pose.top / 2;
  });

  const mesh = new THREE.InstancedMesh(softCube(), new THREE.MeshStandardMaterial({ roughness: .42, metalness: 0 }), COUNT);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color());
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 12, 0), 90);
  scene.add(mesh);
  // Each block's own character in flight: when it leaves, which way it swings, how it tumbles.
  const flights = Array.from({ length: COUNT }, (_, i) => ({
    delay: random(i + 1) * .34,
    swing: new THREE.Vector3(random(i + 2) - .5, random(i + 3) * .7, random(i + 4) - .3).multiplyScalar(17),
    axis: new THREE.Vector3(random(i + 5) - .5, random(i + 6) - .5, random(i + 8) - .5).normalize(),
  }));

  // No two toy blocks are quite the same shade.
  const shade = Float32Array.from({ length: COUNT }, (_, i) => 1 + (random(i + 31) - .5) * .13);

  /* The screen is alive: the cursor blinks a few times on arrival, and the smile looks at your pointer. */
  const pixelOf = (shape) => Array.from({ length: COUNT }, (_, i) => {
    const cell = cellsOf[shape][poses[shape].cell[i]];
    return cell && cell[4] === undefined && cell[2] >= 0 && cell[2] < .5 && cell[1] > 5 ? [cell[0] + 9, 17 - cell[1]] : null;
  });
  const helloPixels = pixelOf('computer');
  const smilePixels = pixelOf('goodbye');
  let cursorOff = false;
  let blinks = 0;

  let palette = [];
  const paint = () => { palette = PALETTE.map(token); };

  /* Where each chapter arrives, in page coordinates, and how much scrolling its flight takes. */
  let stops = [];
  let vw = 1;
  let vh = 1;
  const plan = () => {
    vw = canvas.clientWidth;
    vh = canvas.clientHeight;
    const small = smallScreen.matches;
    const still = reduceMotion.matches;
    const maxScroll = document.documentElement.scrollHeight - vh;
    const topOf = (element) => element.getBoundingClientRect().top + scrollY;
    const listed = chapters.filter((chapter) => !chapter.element?.hidden);
    const firstCard = listed.find((chapter) => chapter.card);
    stops = listed.map((chapter) => {
      const { slot, element } = chapter;
      let at = 0;
      let span = .8;
      if (chapter.name === 'map') at = topOf(slot.parentElement) - vh * .12;
      else if (element && small) {
        // The stage is pinned above the text: change once the next title is close under it.
        at = topOf(element) - slot.offsetHeight - (vh - slot.offsetHeight) * .3;
        span = .32;
      } else if (chapter === firstCard) { at = topOf($('work')) + vh * .05; span = .8; }
      else if (chapter.card) { at = topOf(element) - vh * .1; span = .75; }
      else if (element) { at = topOf(element) + element.offsetHeight / 2 - vh * .56; span = .42; }
      else if (chapter.centred) { at = topOf(slot) + slot.offsetHeight / 2 - vh * (small ? .62 : chapter.arrive ?? .56); span = .44; }
      return { chapter, at: Math.min(at, maxScroll - 4), span: still ? .02 : span };
    });
    stops.forEach((stop, i) => {
      if (!i) { stop.span = 0; return; }
      const before = stops[i - 1].at;
      stop.at = Math.max(stop.at, before + 40);
      stop.span = Math.min(stop.span * vh, (stop.at - before) * .92);
    });
  };

  const locate = (y) => {
    let i = stops.findLastIndex((stop) => y >= stop.at);
    if (i < 0) i = 0;
    const from = stops[i];
    const to = stops[i + 1] ?? from;
    const leave = to === from ? Infinity : to.at - to.span;
    const t = to === from ? 0 : unit((y - leave) / Math.max(to.span, 1));
    // How far through its own stay the chapter is: drives the slow turn while its text is pinned.
    const stay = Number.isFinite(leave) ? unit((y - from.at) / Math.max(leave - from.at, 1)) : 1;
    return { from: from.chapter, to: to.chapter, t, stay };
  };

  /* Pointer: a light parallax everywhere, and blocks that step out of the way. */
  const pointer = { x: 0, y: 0, sx: 0, sy: 0, force: 0, wanted: 0, spin: 0, tilt: 0, vy: 0, held: false };
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const aimRay = (x, y) => { raycaster.setFromCamera(ndc.set(x / vw * 2 - 1, 1 - y / vh * 2), camera); return raycaster; };

  const keyLift = new Float32Array(toolItems.length);
  const keyGoal = new Float32Array(toolItems.length);
  let hoveredKey = -1;

  const yearLabels = Array.from({ length: YEARS }, (_, i) => {
    const label = document.createElement('span');
    label.className = 'year';
    label.setAttribute('aria-hidden', 'true');
    label.textContent = FIRST_YEAR + i;
    $('tower-labels').append(label);
    return { label, at: new THREE.Vector3(0, (i + .5) * 12 * MONTH + .5, 0) };
  });

  const slotBox = (chapter) => {
    const box = chapter.slot.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2, w: box.width, h: box.height, top: box.top, bottom: box.bottom };
  };
  const view = { yaw: 0, pitch: 0, dist: 40, aim: 0, x: 0, y: 0 };
  const poseOf = (chapter, box, stay) => {
    const far = Math.max(chapter.halfH * chapter.pad * vh / Math.max(box.h, 1), chapter.halfW * chapter.pad * vh / Math.max(box.w, 1)) / TAN;
    return {
      yaw: chapter.yaw + chapter.sweep * (reduceMotion.matches ? 0 : stay),
      pitch: chapter.pitch,
      dist: far * (1 - (chapter.push ?? 0) * (reduceMotion.matches ? 0 : ease(stay))),
      aim: chapter.aim, x: box.x, y: box.y, shadow: chapter.shadow, blinds: smallScreen.matches ? 0 : chapter.blinds ?? 0, blindsX: chapter.blindsX ?? 0,
    };
  };

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const qa = new THREE.Quaternion();
  const qb = new THREE.Quaternion();
  const spin = new THREE.Quaternion();
  const color = new THREE.Color();
  const target = new THREE.Vector3();
  const ray = { o: new THREE.Vector3(), d: new THREE.Vector3() };
  const away = new THREE.Vector3();

  let smoothY = scrollY;
  let intro = reduceMotion.matches ? 1 : 0;
  let here = null;
  let drawn = true;

  const draw = (dt) => {
    const still = reduceMotion.matches;
    // A little weight: the scene trails the scrollbar slightly, but scrolling itself is untouched.
    smoothY = still || Math.abs(scrollY - smoothY) > vh * 4 ? scrollY : damp(smoothY, scrollY, 9, dt);
    if (Math.abs(scrollY - smoothY) < .3) smoothY = scrollY;
    here = locate(smoothY);
    const { from, to, stay } = here;
    const t = still ? Math.round(here.t) : here.t;
    world.dataset.chapter = t < .5 ? from.name : to.name;
    intro = Math.min(1, intro + dt / 1.7);

    const boxA = slotBox(from);
    const boxB = to.slot === from.slot ? boxA : slotBox(to);
    const a = poseOf(from, boxA, stay);
    const b = poseOf(to, boxB, 0);
    const e = ease(t);
    // On small screens the flight happens out of sight, so blocks never cross the text.
    const hop = smallScreen.matches && from.slot !== to.slot;
    const k = hop ? Number(t > .5) : e;
    // There the scene is also kept inside its stage, and the crowded little map goes without the ring.
    const small = smallScreen.matches;
    const bare = small && (t < .5 ? from : to).name === 'map';
    world.style.opacity = bare ? '0' : hop ? String(unit(Math.abs(t - .5) * 5 - .6)) : '1';
    world.style.clipPath = small ? `inset(0 0 ${Math.max(0, vh - (t < .5 ? boxA : boxB).bottom).toFixed(0)}px 0)` : '';
    ['yaw', 'pitch', 'aim', 'x', 'y', 'shadow', 'blinds'].forEach((key) => { view[key] = mix(a[key], b[key], hop && (key === 'x' || key === 'y') ? k : e); });
    // The blinds belong to the first and last scene only; they are gone early and arrive late.
    view.blinds = a.blinds * unit(1 - e * 3) + b.blinds * unit(e * 3 - 2);
    view.blindsX = b.blinds && e > .5 ? b.blindsX : a.blindsX;
    view.dist = Math.exp(mix(Math.log(a.dist), Math.log(b.dist), e));

    // Nothing to show while the stage in use is well off screen.
    const offscreen = (box) => box.bottom < -vh * .25 || box.top > vh * 1.25;
    const visible = t > 0 && t < 1 ? true : !offscreen(t < .5 ? boxA : boxB);

    if (!pointer.held) {
      pointer.spin += pointer.vy * dt;
      pointer.vy = still ? 0 : damp(pointer.vy, 0, 4, dt);
      pointer.spin = damp(pointer.spin, 0, still ? 1000 : 2.4, dt);
      pointer.tilt = damp(pointer.tilt, 0, still ? 1000 : 2.4, dt);
    }
    pointer.sx = still ? 0 : damp(pointer.sx, pointer.x, 4, dt);
    pointer.sy = still ? 0 : damp(pointer.sy, pointer.y, 4, dt);
    pointer.force = still ? 0 : damp(pointer.force, pointer.wanted, 8, dt);
    let keysMoving = false;
    keyLift.forEach((lift, i) => {
      const goal = Math.max(keyGoal[i], i === hoveredKey ? .45 : 0);
      keyLift[i] = damp(lift, goal, still ? 1000 : 10, dt);
      if (Math.abs(keyLift[i] - goal) > .004) keysMoving = true;
    });

    const moving = smoothY !== scrollY || intro < 1 || keysMoving || pointer.held || Math.abs(pointer.vy) > .01
      || Math.abs(pointer.spin) + Math.abs(pointer.tilt) > .002 || Math.abs(pointer.force - pointer.wanted) > .004
      || (!still && Math.abs(pointer.sx - pointer.x) + Math.abs(pointer.sy - pointer.y) > .004);
    if (!visible) {
      if (drawn) { renderer.clear(); drawn = false; }
      return moving;
    }
    drawn = true;

    /* Camera: orbit the shape, then shift the picture so it lands in the middle of the stage. */
    const yaw = view.yaw - pointer.spin + pointer.sx * .1;
    const pitch = clamp(view.pitch + pointer.tilt + pointer.sy * .05, .02, 1.3);
    target.set(0, view.aim, 0);
    camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(view.dist).add(target);
    camera.lookAt(target);
    camera.setViewOffset(vw, vh, vw / 2 - view.x, vh / 2 - view.y, vw, vh);
    camera.updateMatrixWorld();
    aimRay((pointer.sx * .5 + .5) * vw, (pointer.sy * .5 + .5) * vh);
    ray.o.copy(raycaster.ray.origin);
    ray.d.copy(raycaster.ray.direction);
    const reach = view.dist * TAN * .2;

    sun.target.position.set(0, view.aim * .6, 0);
    sun.position.copy(sunFrom).add(sun.target.position);
    floor.material.opacity = view.shadow;
    floor.visible = view.shadow > .01;
    blinds.visible = view.blinds > .02;
    if (blinds.visible) {
      qa.setFromUnitVectors(away.set(0, 0, 1), target.copy(sunFrom).normalize());
      for (let i = 0; i < 9; i += 1) {
        position.set(view.blindsX, (i - 4) * 5.2 + (1 - view.blinds) * 6, 0).applyQuaternion(qa).addScaledVector(target, 32).add(sun.target.position);
        blinds.setMatrixAt(i, matrix.compose(position, qa, scale.set(1, 1.9 * view.blinds, 1)));
      }
      blinds.instanceMatrix.needsUpdate = true;
    }

    const look = (value) => Math.round(clamp(value, -1, 1));
    const lookX = still ? 0 : look(((pointer.sx * .5 + .5) * vw - view.x) / (vw * .22));
    const lookY = still ? 0 : look(((pointer.sy * .5 + .5) * vh - view.y) / (vh * .3));
    const A = poses[from.shape];
    const B = poses[to.shape];
    for (let i = 0; i < COUNT; i += 1) {
      const i3 = i * 3;
      const flight = flights[i];
      const p = ease(unit((t - flight.delay) / .66));
      const dx = B.position[i3] - A.position[i3];
      const dy = B.position[i3 + 1] - A.position[i3 + 1];
      const dz = B.position[i3 + 2] - A.position[i3 + 2];
      position.set(A.position[i3] + dx * p, A.position[i3 + 1] + dy * p, A.position[i3 + 2] + dz * p);
      // Pieces the next shape has no use for vanish early, and extra ones appear late, so the air never fills up.
      const s = !B.scale[i3] ? unit(p * 2.4) : !A.scale[i3] ? unit(p * 2.4 - 1.4) : p;
      scale.set(mix(A.scale[i3], B.scale[i3], s), mix(A.scale[i3 + 1], B.scale[i3 + 1], s), mix(A.scale[i3 + 2], B.scale[i3 + 2], s));
      qa.fromArray(A.rotation, i * 4);
      if (p > 0) {
        qa.slerp(qb.fromArray(B.rotation, i * 4), p);
        // Blocks that barely move, like the tower between two roles, slide instead of flying.
        const arc = 4 * p * (1 - p) * unit((Math.abs(dx) + Math.abs(dy) + Math.abs(dz) - 2) / 8);
        position.addScaledVector(flight.swing, arc);
        // In the air every piece is a small cube, so a crowd in flight stays light and text stays readable.
        const small = unit(arc * 2.5);
        scale.set(mix(scale.x, Math.min(scale.x, .62), small), mix(scale.y, Math.min(scale.y, .62), small), mix(scale.z, Math.min(scale.z, .62), small));
        qa.premultiply(spin.setFromAxisAngle(flight.axis, arc * 2.6));
      }
      if (intro < 1) {
        // Arrival: the computer is poured in from above, bottom rows first.
        const fall = unit((intro * 1.7 - (position.y * .045 + flight.delay * .5)) / .62);
        const drop = 1 - fall * fall;
        position.y += drop * 30;
        position.addScaledVector(flight.swing, drop * .35);
        qa.premultiply(spin.setFromAxisAngle(flight.axis, drop * 3));
        if (!fall) scale.setScalar(0);
      }
      color.copy(palette[A.kind[i]]);
      if (p > 0) color.lerp(palette[B.kind[i]], p);
      if (t === 0) {
        const pixel = from.name === 'hero' ? helloPixels[i] : from.name === 'contact' ? smilePixels[i] : null;
        if (pixel && from.name === 'hero') { if (cursorOff && A.kind[i] === BLUE) color.copy(palette[DARK]); }
        else if (pixel && pixel[1] < 6) color.copy(palette[SCREENS.smile[pixel[1] - lookY]?.[pixel[0] - lookX] === '#' && pixel[1] - lookY < 6 ? LIME : DARK]);
      }
      color.multiplyScalar(shade[i]);
      const key = from.shape === 'keyboard' ? A.cell[i] : to.shape === 'keyboard' ? B.cell[i] : -1;
      if (key >= 0 && key < keyLift.length && keyLift[key] > .001) {
        const lift = keyLift[key] * (from.shape === 'keyboard' ? 1 - p : p);
        position.y += lift * 1.1;
        color.lerp(palette[LIME], unit(lift * 1.4));
      }
      if (pointer.force > .01 && t === 0 && from.shape !== 'keyboard' && !from.role) {
        away.subVectors(position, ray.o);
        away.addScaledVector(ray.d, -away.dot(ray.d));
        const near = 1 - away.length() / reach;
        if (near > 0) position.addScaledVector(away.normalize(), near * reach * .55 * pointer.force).addScaledVector(ray.d, -near * near * 2.4 * pointer.force);
      }
      mesh.setMatrixAt(i, matrix.compose(position, qa, scale));
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
    renderer.render(scene, camera);

    /* Labels that live in the page, placed from the scene. */
    const tower = Boolean(from.role && (to.role || t < .4)) || Boolean(to.role && t > .75);
    $('tower-labels').hidden = !tower;
    if (tower) {
      const edge = $('tower-labels').getBoundingClientRect();
      const pxPerUnit = vh / (2 * TAN * view.dist);
      yearLabels.forEach(({ label, at }) => {
        position.copy(at).project(camera);
        const x = clamp(view.x - edge.left - 10.5 * pxPerUnit, smallScreen.matches ? 16 : 28, edge.width);
        label.style.transform = `translate(${x.toFixed(1)}px,${((.5 - position.y * .5) * vh - edge.top - 8).toFixed(1)}px)`;
      });
    }
    const keyLabel = $('key-label');
    keyLabel.hidden = hoveredKey < 0 || t !== 0 || from.name !== 'skills';
    if (!keyLabel.hidden) {
      const [x, y, z] = cellsOf.keyboard[hoveredKey];
      position.set(x, y + 2.4, z).project(camera);
      keyLabel.style.transform = `translate(${((position.x * .5 + .5) * vw - boxA.x + boxA.w / 2).toFixed(1)}px,${((.5 - position.y * .5) * vh - boxA.top).toFixed(1)}px) translate(-50%,-100%)`;
    }
    return moving;
  };

  let running = false;
  let last = 0;
  const tick = (now) => {
    const dt = last ? Math.min((now - last) / 1000, .05) : 1 / 60;
    last = now;
    if (!draw(dt)) { running = false; renderer.setAnimationLoop(null); }
  };
  const wake = () => {
    if (running) return;
    running = true;
    last = 0;
    renderer.setAnimationLoop(tick);
  };
  const activeRole = () => {
    const name = world.dataset.chapter;
    roles.forEach(({ element }, i) => element.toggleAttribute('data-active', name === `role-${i}`));
  };
  new MutationObserver(activeRole).observe(world, { attributes: true, attributeFilter: ['data-chapter'] });

  const measure = () => {
    plan();
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, coarse ? 1.5 : 1.75));
    renderer.setSize(vw, vh, false);
    camera.aspect = vw / vh;
    camera.updateProjectionMatrix();
    draw(0);
    wake();
  };

  /* Hands on: every stage can be turned; the tower and keyboard can also be picked. */
  const instanceAt = (at, box) => {
    const [hit] = aimRay(at.x + box.left, at.y + box.top).intersectObject(mesh, false);
    return hit && here ? poses[here.t < .5 ? here.from.shape : here.to.shape].cell[hit.instanceId] : -1;
  };
  const roleOfCell = (cell) => {
    let start = 0;
    return cell < 0 ? undefined : roles.find((role) => { start += role.to - role.from; return cell < start; });
  };
  const keyAt = (at) => { const cell = instanceAt(at, $('skills-stage').getBoundingClientRect()); return cell < toolItems.length ? cell : -1; };
  const turnable = {
    down() { pointer.held = true; pointer.vy = 0; pointer.wanted = 0; },
    drag(at, dx, dy) {
      pointer.spin += dx * .008;
      pointer.tilt = clamp(pointer.tilt + dy * .005, -.5, .7);
      pointer.vy = dx * .008 * 40;
      wake();
    },
    up() { pointer.held = false; wake(); },
    leave() { pointer.wanted = 0; wake(); },
  };
  const pushes = { ...turnable, hover(at) { pointer.wanted = at.touch ? 0 : 1; wake(); } };
  [$('hero-stage'), $('work-stage'), $('about-stage'), $('contact-stage')].forEach((stage) => bindPointer(stage, pushes));
  const towerStage = $('tower');
  bindPointer(towerStage, {
    ...turnable,
    tap(at) {
      const role = roleOfCell(instanceAt(at, towerStage.getBoundingClientRect()));
      role?.element.scrollIntoView({ block: smallScreen.matches ? 'start' : 'center', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    },
    hover(at) { towerStage.classList.toggle('is-hover', Boolean(roleOfCell(instanceAt(at, towerStage.getBoundingClientRect())))); },
  });
  const keyStage = $('skills-stage');
  const hoverKey = (index) => {
    if (index === hoveredKey) return;
    hoveredKey = index;
    if (index >= 0) $('key-label').textContent = toolItems[index].textContent;
    keyStage.classList.toggle('is-hover', index >= 0);
    wake();
  };
  bindPointer(keyStage, {
    ...turnable,
    tap(at) { const index = keyAt(at); hoverKey(index); toolItems[index]?.querySelector('button')?.click(); },
    hover(at) { hoverKey(keyAt(at)); },
    leave() { hoverKey(-1); },
  });
  document.addEventListener('kit:change', ({ detail }) => { keyGoal.fill(0); detail.forEach((i) => { keyGoal[i] = 1; }); wake(); });
  addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    pointer.x = event.clientX / innerWidth * 2 - 1;
    pointer.y = event.clientY / innerHeight * 2 - 1;
    wake();
  }, { passive: true });

  addEventListener('scroll', wake, { passive: true });
  new ResizeObserver(measure).observe(canvas);
  new ResizeObserver(() => { plan(); wake(); }).observe(document.body);
  document.addEventListener('projects:change', () => { plan(); wake(); });
  new MutationObserver(() => { paint(); draw(0); wake(); }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  canvas.addEventListener('webglcontextrestored', measure);
  reduceMotion.addEventListener('change', measure);
  const blink = setInterval(() => {
    if (reduceMotion.matches || blinks >= 7) { clearInterval(blink); cursorOff = false; wake(); return; }
    if (intro < 1 || here?.from.name !== 'hero' || document.hidden) return;
    blinks += 1;
    cursorOff = !cursorOff;
    wake();
  }, 560);
  paint();
  measure();
};

const supported = (() => {
  try {
    const context = document.createElement('canvas').getContext('webgl2');
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(context);
  } catch { return false; }
})();
if (supported) {
  startWorld();
  startGraph();
} else {
  // Everything the scenes show is also written out in the page.
  root.classList.add('no-webgl');
}
