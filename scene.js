import * as THREE from './assets/vendor/three.min.js';

/*
 * Three interactive scenes, all drawn from facts already in the page markup:
 *   1. graph: projects and the tools they share. Pull, turn, pick.
 *   2. blocks: one field of blocks that rebuilds into each project.
 *   3. tower: roles stacked on a real calendar, block height = months.
 * Every scene renders only while something is moving.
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

/* 2. The block field. Each shape is a small bitmap: # block, o signal, - alternate. */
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
const spriteCells = (rows) => {
  const cells = [];
  rows.forEach((row, y) => [...row].forEach((mark, x) => {
    if (mark === '.') return;
    const kind = mark === 'o' ? 2 : mark === '-' ? 1 : 0;
    [-.5, .5].forEach((z) => cells.push([x - (row.length - 1) / 2, (rows.length - 1) / 2 - y, z + (kind ? .7 : 0), kind]));
  }));
  return cells;
};
const shapes = {
  // A chart standing up out of a flat sheet of cells: spreadsheet in, picture out.
  salescope: () => {
    const cells = [];
    const heights = [3, 5, 4, 7, 6, 9, 8, 12];
    for (let x = 0; x < 16; x += 1) for (let z = 0; z < 8; z += 1) cells.push([(x - 7.5) * 1.15, -7, (z - 3.5) * 1.15, 1]);
    heights.forEach((height, i) => {
      for (let y = 0; y < height; y += 1) for (let a = 0; a < 4; a += 1) {
        cells.push([(i * 2 + (a % 2) - 7.5) * 1.15, y - 5.8, (Math.floor(a / 2) - .5) * 1.15, i === heights.length - 1 ? 2 : 0]);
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
        if (d <= r + .3 && d > r - 1.1) cells.push([cx + x, cy + y, cz + z, kind]);
      }
    };
    ball(0, 0, 0, 3, 2);
    [[-9, 0, 0], [9, 0, 0], [-4.5, 6, -3], [4.5, 6, 3], [-4.5, -6, 3], [4.5, -6, -3]].forEach(([x, y, z], i) => {
      ball(x, y, z, 1.5, 0);
      const length = Math.hypot(x, y, z);
      for (let s = 4; s < length - 2; s += 1) cells.push([x * s / length, y * s / length, z * s / length, i < 2 ? 2 : 1]);
    });
    return cells;
  },
};
Object.entries(SPRITES).forEach(([name, rows]) => { shapes[name] = () => spriteCells(rows); });

/* The item being read. On small screens the scene is pinned above the text, so an item takes over
   only when its title has nearly reached the scene and the one before it has nearly gone. */
const smallScreen = matchMedia('(max-width: 900px)');
const itemInView = (items, scene) => {
  if (smallScreen.matches) {
    const edge = clamp(scene.getBoundingClientRect().bottom, 0, innerHeight);
    const line = edge + (innerHeight - edge) * .2;
    return items.findLast((item) => item.querySelector('h3').getBoundingClientRect().top <= line) ?? items[0];
  }
  const line = innerHeight * .5;
  const gap = (item) => { const box = item.getBoundingClientRect(); return Math.max(box.top - line, line - box.bottom, 0); };
  return items.reduce((best, item) => (!best || gap(item) < gap(best) ? item : best), null);
};

const startBlocks = () => {
  const canvas = document.getElementById('work-canvas');
  const built = Object.fromEntries(Object.entries(shapes).map(([name, make]) => [name, make()]));
  const count = Math.max(...Object.values(built).map((cells) => cells.length));
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(.9, .9, .9), new THREE.MeshStandardMaterial({ roughness: .7 }), count);
  mesh.frustumCulled = false;
  const blocks = Array.from({ length: count }, () => ({
    position: new THREE.Vector3(), target: new THREE.Vector3(), push: new THREE.Vector3(),
    color: new THREE.Color(), size: 0, targetSize: 0, kind: 0, delay: 0,
  }));
  const colors = [];
  const turn = createTurn(-.42, .2, { limit: .8 });
  const poke = new THREE.Vector3();
  const pokePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const inverse = new THREE.Matrix4();
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const drawn = new THREE.Vector3();
  let poking = false;
  let clock = 0;
  let current = '';

  const show = (name) => {
    if (name === current || !built[name]) return;
    const cells = built[name];
    const first = !current;
    current = name;
    canvas.dataset.shape = name;
    clock = 0;
    blocks.forEach((block, i) => {
      // Spread the spare blocks evenly so every part of the old shape contributes to the new one.
      const cell = cells[Math.floor(i * cells.length / count)];
      const spare = i > 0 && Math.floor(i * cells.length / count) === Math.floor((i - 1) * cells.length / count);
      block.target.set(cell[0], cell[1], cell[2]);
      block.targetSize = spare ? 0 : 1;
      block.kind = cell[3];
      block.delay = (i % 97) / 97 * .28;
      if (first) { block.position.copy(block.target); block.size = block.targetSize; block.color.copy(colors[block.kind]); }
    });
    stage.wake();
  };

  const stage = createStage(canvas, {
    fov: 28,
    theme() {
      colors.splice(0, 3, token('--block'), token('--block-alt'), token('--signal'));
      blocks.forEach((block) => block.color.copy(colors[block.kind]));
    },
    resize({ camera, width, height }) {
      const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      camera.position.z = Math.max(10.5 / half, 14 / (half * width / height));
    },
    frame(dt) {
      clock += dt;
      const turning = turn.update(dt, stage.rig);
      stage.rig.updateMatrixWorld(true);
      let moving = clock < .3;
      const still = reduceMotion.matches;
      blocks.forEach((block, i) => {
        const speed = still ? 1000 : clock > block.delay ? 6.5 : 0;
        block.position.lerp(block.target, 1 - Math.exp(-speed * dt));
        block.size = damp(block.size, block.targetSize, speed, dt);
        block.color.lerp(colors[block.kind], 1 - Math.exp(-speed * dt));
        // Blocks near the pointer step back out of its way.
        drawn.set(0, 0, 0);
        if (poking && !still) {
          const dx = block.position.x - poke.x;
          const dy = block.position.y - poke.y;
          const near = Math.max(0, 1 - Math.hypot(dx, dy) / 4.2);
          drawn.set(dx * near * .55, dy * near * .55, -near * near * 4.5);
        }
        block.push.lerp(drawn, 1 - Math.exp(-10 * dt));
        if (block.position.distanceToSquared(block.target) > .0004 || block.push.distanceToSquared(drawn) > .0004
          || Math.abs(block.size - block.targetSize) > .01) moving = true;
        mesh.setMatrixAt(i, matrix.compose(drawn.addVectors(block.position, block.push), quaternion, scale.setScalar(Math.max(block.size, .0001))));
        mesh.setColorAt(i, block.color);
      });
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
      return moving || turning;
    },
  });
  stage.rig.add(mesh);

  const pokeAt = (at) => {
    const ray = stage.rayAt(at.x, at.y).ray.applyMatrix4(inverse.copy(stage.rig.matrixWorld).invert());
    poking = Boolean(ray.intersectPlane(pokePlane, poke));
    stage.wake();
  };
  const release = () => { poking = false; stage.wake(); };
  bindPointer(canvas, {
    down(at) { turn.held = true; if (at.touch) pokeAt(at); },
    drag(at, dx, dy) { poking = false; turn.drag(dx, dy); stage.wake(); },
    up() { turn.held = false; release(); },
    hover(at) { if (!at.touch) pokeAt(at); },
    leave: release,
  });

  /* The shape follows whichever project is being read. */
  let queued = false;
  const follow = () => {
    queued = false;
    const best = itemInView([...projectCards].filter((card) => !card.hidden), canvas);
    if (best) show(best.dataset.shape);
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(follow); } };
  addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue, { passive: true });
  document.addEventListener('projects:change', queue);
  projectCards.forEach((card) => card.addEventListener('focusin', () => show(card.dataset.shape)));
  stage.start();
  follow();
};

/* 3. The career tower */
const startTower = () => {
  const wrap = document.getElementById('tower');
  const canvas = document.getElementById('tower-canvas');
  const labels = document.getElementById('tower-labels');
  const FIRST = 2022;
  const today = new Date();
  // The calendar gains a year every January; the tower keeps its height, so each year gets a little shorter.
  const YEARS = Math.max(5, today.getFullYear() - FIRST + 1);
  const TOTAL = 11;
  const UNIT = TOTAL / YEARS;
  const monthAt = (value, end) => { const [y, m] = value.split('-').map(Number); return (y - FIRST) * 12 + m - (end ? 0 : 1); };
  const nowMonth = (today.getFullYear() - FIRST) * 12 + today.getMonth() + 1;
  const heightOf = (months) => (months / 12) * UNIT - TOTAL / 2;

  const colors = {};
  const turn = createTurn(.6, .3, { limit: .5 });
  const box = new THREE.BoxGeometry(1, 1, 1);
  const material = () => new THREE.MeshStandardMaterial({ roughness: .7 });
  const parts = [...document.querySelectorAll('.role')].map((element, i) => {
    const degree = 'degree' in element.dataset;
    const from = monthAt(element.dataset.from);
    const to = element.dataset.to === 'now' ? Math.max(nowMonth, from + 1) : monthAt(element.dataset.to, true);
    const mesh = new THREE.Mesh(box, material());
    const y = (heightOf(from) + heightOf(to)) / 2;
    mesh.scale.set(degree ? 1.5 : 1.9, heightOf(to) - heightOf(from) - (degree ? 0 : .05), degree ? 1.5 : 1.9);
    // Roles sit on alternate sides of the degree they ran alongside.
    const rest = degree ? new THREE.Vector3(0, y, 0) : new THREE.Vector3(i % 2 ? 1.05 : -1.05, y, .45);
    mesh.position.copy(rest);
    return { element, mesh, rest, degree, to, lift: 0 };
  });
  const floors = new THREE.InstancedMesh(box, material(), YEARS + 1);
  // Year plates mark the degree column, so they stop where it does.
  floors.count = Math.floor((parts.find((part) => part.degree)?.to ?? YEARS * 12) / 12) + 1;
  const years = Array.from({ length: YEARS + 1 }, (_, i) => {
    floors.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(0, i * UNIT - TOTAL / 2, 0), new THREE.Quaternion(), new THREE.Vector3(1.62, .035, 1.62)));
    if (i === YEARS) return null;
    const label = document.createElement('span');
    label.className = 'year';
    label.setAttribute('aria-hidden', 'true');
    label.textContent = FIRST + i;
    labels.append(label);
    return { label, at: new THREE.Vector3(0, (i + .5) * UNIT - TOTAL / 2, 0) };
  }).filter(Boolean);
  let active = null;
  let hovered = null;

  const stage = createStage(canvas, {
    fov: 26,
    theme() {
      Object.assign(colors, { role: token('--block'), degree: token('--block-alt'), signal: token('--signal'), floor: token('--paper') });
      parts.forEach((part) => part.mesh.material.color.copy(part === active ? colors.signal : part.degree ? colors.degree : colors.role));
      floors.material.color.copy(colors.floor);
    },
    resize({ camera, width, height }) {
      const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      camera.position.z = Math.max(6.9 / half, 4.2 / (half * width / height));
    },
    frame(dt) {
      const turning = turn.update(dt, stage.rig);
      let moving = false;
      parts.forEach((part) => {
        const goal = part === active ? 1 : part === hovered ? .4 : 0;
        part.lift = damp(part.lift, goal, reduceMotion.matches ? 1000 : 7, dt);
        if (Math.abs(part.lift - goal) > .003) moving = true;
        if (!part.degree) part.mesh.position.set(part.rest.x * (1 + part.lift * .45), part.rest.y, part.rest.z + part.lift * .5);
        part.mesh.material.color.copy(part.degree ? colors.degree : colors.role).lerp(colors.signal, clamp(part.lift, 0, 1));
      });
      stage.rig.updateMatrixWorld(true);
      const pxPerUnit = stage.height / (2 * Math.tan(THREE.MathUtils.degToRad(stage.camera.fov / 2)) * stage.camera.position.z);
      years.forEach(({ label, at }) => {
        const spot = stage.toScreen(at, stage.rig);
        label.style.transform = `translate(${(stage.width / 2 - Math.max(3.5 * pxPerUnit, 2.7 * pxPerUnit + 40)).toFixed(1)}px,${(spot.y - 8).toFixed(1)}px)`;
      });
      return moving || turning;
    },
  });
  stage.rig.add(floors, ...parts.map((part) => part.mesh));

  const activate = (part) => {
    if (part === active) return;
    active = part;
    parts.forEach((item) => item.element.toggleAttribute('data-active', item === part));
    stage.wake();
  };
  const pick = (at) => {
    const [first] = stage.rayAt(at.x, at.y).intersectObjects(parts.map((part) => part.mesh), false);
    return parts.find((part) => part.mesh === first?.object) ?? null;
  };
  let lockedUntil = 0;
  bindPointer(canvas, {
    down() { turn.held = true; },
    drag(at, dx, dy) { turn.drag(dx, dy); stage.wake(); },
    up() { turn.held = false; stage.wake(); },
    tap(at) {
      const part = pick(at);
      if (!part) return;
      lockedUntil = performance.now() + 900;
      activate(part);
      part.element.scrollIntoView({ block: smallScreen.matches ? 'start' : 'center', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    },
    hover(at) {
      hovered = pick(at);
      wrap.classList.toggle('is-hover', Boolean(hovered));
      stage.wake();
    },
    leave() { hovered = null; wrap.classList.remove('is-hover'); stage.wake(); },
  });
  let queued = false;
  const follow = () => {
    queued = false;
    if (performance.now() < lockedUntil) return;
    const element = itemInView(parts.map((part) => part.element), canvas);
    activate(parts.find((part) => part.element === element));
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(follow); } };
  addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue, { passive: true });
  stage.start();
  follow();
};

/* Scenes below the fold are built only when the reader gets close to them. */
const whenNear = (element, start) => new IntersectionObserver(([entry], observer) => {
  if (!entry.isIntersecting) return;
  observer.disconnect();
  start();
}, { rootMargin: '600px 0px' }).observe(element);

const supported = (() => {
  try {
    const context = document.createElement('canvas').getContext('webgl2');
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(context);
  } catch { return false; }
})();
if (supported) {
  startGraph();
  whenNear(document.getElementById('work-stage'), startBlocks);
  whenNear(document.getElementById('tower'), startTower);
} else {
  // Everything the scenes show is also written out in the page.
  root.classList.add('no-webgl');
  document.getElementById('graph').hidden = true;
}
