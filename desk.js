import * as THREE from './assets/vendor/three.min.js';

/*
 * The desk at the top of the page. A figure of the site's owner sits at a laptop and looks at the pointer.
 * Scrolling carries the camera round, over the shoulder and into the laptop's screen. That screen is a hole in
 * this canvas: the real project map lies behind it, laid onto the screen in perspective, until it fills the page.
 * Everything is a function of the scroll position, so it also runs backwards.
 */
const root = document.documentElement;
const $ = (id) => document.getElementById(id);
const hero = $('top');
const pin = hero.querySelector('.hero-pin');
const map = $('map');
const canvas = $('desk-canvas');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const phone = matchMedia('(max-width: 900px)');
const coarse = matchMedia('(pointer: coarse)').matches;
const { clamp, damp, lerp: mix, smoothstep } = THREE.MathUtils;
const part = (from, to, v) => smoothstep(v, from, to);

/* The figure: one gzip file made by the sculpting script. Positions in 16 bits, normals in 8, all as differences. */
const readModel = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const file = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const length = new DataView(file).getUint32(0, true);
  const parts = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, length)));
  const bytes = new Uint8Array(file, 4 + length);
  const columns = (at, count, n) => {
    const out = new Int16Array(count * n);
    for (let k = 0; k < n; k += 1) {
      let last = 0;
      for (let i = 0; i < count; i += 1) {
        const z = bytes[at + k * count + i] | bytes[at + (n + k) * count + i] << 8;
        last = last + (z >> 1 ^ -(z & 1)) << 16 >> 16;
        out[i * n + k] = last;
      }
    }
    return out;
  };
  const geometry = ({ at, points, corners, min, step }) => {
    const place = columns(at, points, 3);
    const normal = Int8Array.from(columns(at + points * 6, points, 3));
    const index = new Uint32Array(corners);
    let cursor = at + points * 12;
    let next = 0;
    for (let i = 0; i < corners; i += 1) {
      let back = 0;
      let shift = 0;
      let byte;
      do { byte = bytes[cursor]; cursor += 1; back |= (byte & 127) << shift; shift += 7; } while (byte & 128);
      index[i] = next - back;
      if (!back) next += 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(place, (v, i) => min[i % 3] + v * step), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(normal, 3, true));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    return g;
  };
  const { hairs, ...solids } = parts;
  return { solids: Object.fromEntries(Object.entries(solids).map(([name, info]) => [name, geometry(info)])), hairs: columns(hairs.at, hairs.points, 7) };
};

/* The laptop. The lid leans back from its hinge; the screen's own axes are used to lay the map onto it. */
const DESK_TOP = -3.9;
const LEAN = .33;
const LID = { hinge: new THREE.Vector3(0, DESK_TOP + .13, 3.75), width: 3.9, height: 2.5 };
const SCREEN = { width: 3.62, height: 2.1 };
const CHIN = .27; // the thick strip under the screen
const screenUp = new THREE.Vector3(0, Math.cos(LEAN), Math.sin(LEAN));
const screenRight = new THREE.Vector3(-1, 0, 0);
const screenOut = new THREE.Vector3().crossVectors(screenRight, screenUp);
const screenAt = LID.hinge.clone().addScaledVector(screenUp, CHIN + SCREEN.height / 2).addScaledVector(screenOut, .045);

const start = ({ solids, hairs }) => {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, .12, 80);

  /* Light: a warm key from the front left, the site's lime from behind, and the glow of the screen. */
  {
    const room = new THREE.Scene();
    room.background = new THREE.Color(.16, .17, .15);
    const panel = (x, y, z, w, h, r, g, b) => {
      const light = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side: THREE.DoubleSide }));
      light.position.set(x, y, z);
      light.lookAt(0, 0, 0);
      room.add(light);
    };
    panel(-6, 5, 6, 6, 6, 5, 4.7, 4.3);
    panel(7, 2, 3, 3, 8, 1.5, 1.6, 1.7);
    panel(0, 9, -2, 9, 5, 2.4, 2.5, 2.2);
    panel(5, 1, -7, 4, 8, 1.8, 2.8, .5);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(room, .04).texture;
    scene.environmentIntensity = .55;
    pmrem.dispose();
  }
  const sun = (color, power, x, y, z, size) => {
    const light = new THREE.DirectionalLight(color, power);
    light.position.set(x, y, z);
    scene.add(light);
    if (size) {
      light.castShadow = true;
      light.shadow.mapSize.setScalar(coarse ? size / 2 : size);
      Object.assign(light.shadow.camera, { left: -5.5, right: 5.5, top: 5, bottom: -6, near: 1, far: 26 });
      light.shadow.radius = 5;
      light.shadow.bias = -.0008;
      light.shadow.normalBias = .03;
    }
    return light;
  };
  const key = sun(0xffead2, 2.5, -5, 6.2, 9, 2048);
  sun(0xbcd0ff, .55, 5, .5, 4);
  const rim = sun(0xc8f53c, 3.2, 6.5, 3.8, -8, 1024);
  key.shadow.autoUpdate = rim.shadow.autoUpdate = false; // they take turns, see frame()
  let turn = 0;
  sun(0xdfe8ff, 1.5, -5, 3, -4.5);
  const glow = new THREE.PointLight(0xd8f5a0, 5, 7, 1.6);
  glow.position.copy(screenAt).addScaledVector(screenOut, .9);
  scene.add(glow);

  /* Backdrop: the page's own field colour, a soft lime glow and the dot grid, drifting slower than the desk. */
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: { field: { value: new THREE.Vector3() }, view: { value: new THREE.Vector4(1, 1, 1, 0) }, drift: { value: new THREE.Vector2() } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 1., 1.); }',
    fragmentShader: `uniform vec3 field; uniform vec4 view; uniform vec2 drift;
      void main() {
        vec2 px = gl_FragCoord.xy / view.z, at = px / view.xy;
        float middle = exp(-dot((at - vec2(.5, .42)) * vec2(1.9, 1.7), (at - vec2(.5, .42)) * vec2(1.9, 1.7)) * 2.6);
        vec2 cell = mod(px + drift, 28.) - 14.;
        float dots = smoothstep(1.7, .7, length(cell)) * exp(-dot(at - .5, at - .5) * 7.);
        vec3 color = field + (vec3(.42, .56, .12) * middle * .42 + vec3(.6, .64, .5) * dots * .22) * view.w;
        gl_FragColor = vec4(color + (fract(sin(dot(px, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255., 1.);
      }`,
  }));
  backdrop.frustumCulled = false;
  backdrop.renderOrder = -1;
  scene.add(backdrop);

  /* The figure */
  const mat = (color, o = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: .6, ...o });
  const skin = mat('#cf9f7e', { roughness: .56, sheen: .3, sheenColor: new THREE.Color('#f0a585'), sheenRoughness: .5 });
  const dark = mat('#0f0c0c', { roughness: .5, sheen: .25, sheenColor: new THREE.Color('#6a5a55') });
  const mats = { skin, lips: mat('#ad7065', { roughness: .45, clearcoat: .15, clearcoatRoughness: .5 }), brows: mat('#1a1310', { roughness: .7 }), beard: mat('#1a1310', { roughness: .8 }), hair: dark, };
  skin.vertexColors = true;
  mats.lips.onBeforeCompile = (shader) => { // the line where they meet
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <color_fragment>', `#include <color_fragment>
      { float x = abs(vAt.x) / .262, line = -.5705 + .071 * pow(x, 2.4) - .004 * exp(-x * x * 60.);
        diffuseColor.rgb *= mix(vec3(1.), vec3(.3, .2, .19), exp(-pow((vAt.y - line) / .0075, 2.)));
        diffuseColor.rgb *= vAt.y > line ? .86 : 1.; }`);
  };
  const lidSkin = skin.clone(); lidSkin.vertexColors = false; lidSkin.color.set('#bf9070');
  dark.onBeforeCompile = (sh) => { // fine strands that follow the sculpted clumps
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vAt;
      float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
      float n1(float x) { float i = floor(x), f = fract(x); return mix(h1(i), h1(i + 1.), f * f * (3. - 2. * f)); }
      float strandAt(vec3 p) {
        vec3 d = (p - vec3(0., .35, -.12)) / vec3(.84, .95, 1.02);
        float u = degrees(asin(clamp(d.x / max(length(d), .2), -1., 1.))), v = degrees(atan(d.y, d.z)); if (v < -90.) v += 360.;
        float top = u / 14.5 + .3 * sin(u * .11 + 2.) + .85 * sin(v * .036 + u * .04 + .6) + .34 * sin(v * .083 + u * .06 + 1.3);
        float phi = atan(p.x, -(p.z + .1)), low = phi * 4.6 + .35 * sin(p.y * 3.2 + phi * 2.);
        return mix(top, low, smoothstep(.1, -.25, p.y));
      }`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { float c = strandAt(vAt), cx = dFdx(c), cy = dFdy(c), w = abs(cx) + abs(cy);
        vec3 q = (vAt - vec3(0., .35, -.12)) / vec3(.84, .95, 1.02);
        float k = 1. - smoothstep(.86, .97, abs(q.x) / max(length(q), .2)) * step(.1, vAt.y); // calm where the strands meet above the ear
        float a1 = .0085 * k * smoothstep(.07, .015, w), a2 = .0035 * k * smoothstep(.022, .006, w);
        #define HAIR(t) (n1((t) * 15.) * a1 + n1((t) * 38.) * a2)
        float h0 = HAIR(c), hx = HAIR(c + cx) - h0, hy = HAIR(c + cy) - h0;
        vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), r1 = cross(py, normal), r2 = cross(normal, px);
        float det = dot(px, r1); vec3 g = sign(det) * (hx * r1 + hy * r2);
        normal = normalize(abs(det) * normal - g); }`);
  };
  const person = new THREE.Group();
  const head = new THREE.Group();
  const inHead = new THREE.Group();
  const pivot = new THREE.Vector3(0, -1.1, -.2);
  head.position.copy(pivot);
  inHead.position.copy(pivot).negate();
  head.add(inHead);
  person.add(head);
  scene.add(person);
  const handSkin = lidSkin.clone();
  handSkin.color.set('#cf9f7e');
  const solid = (geometry, material, parent = scene) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  { // stubble above the beard, warmth in the nose, cheeks and ears
    const g = solids.skin;
    const p = g.attributes.position, c = new Float32Array(p.count * 3), soft = (a, b, v) => THREE.MathUtils.smoothstep(v, a, b);
    for (let i = 0; i < p.count; i += 1) {
      const x = Math.abs(p.getX(i)), y = p.getY(i), z = p.getZ(i), near = (X, Y, Z, r) => Math.exp(-((x - X) ** 2 + (y - Y) ** 2 + (z - Z) ** 2) / (r * r));
      const cheek = -.72 + .75 * Math.min(1.2, Math.atan2(x, z + .1)), beard = soft(.22, -.04, y - cheek) * soft(-1.35, -1.1, y) * soft(-.1, .15, z) * soft(.1, .32, x);
      const red = .16 * near(0, -.28, 1.15, .2) + .13 * near(.45, -.2, .85, .25) + .2 * near(1, 0, -.1, .28);
      c.set([1 - beard * .42, 1 - beard * .42 - red, 1 - beard * .38 - red], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  Object.keys(mats).forEach((name) => solid(solids[name], mats[name], inHead));
  const hands = [1, -1].map((s) => {
    const group = new THREE.Group();
    group.scale.x = s;
    solid(solids.hand, handSkin, group);
    person.add(group);
    return group;
  });
  // An open blue shirt over a white T-shirt
  const cloth = (color) => mat(color, { roughness: .92, sheen: .5, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), .4), sheenRoughness: .6 });
  solid(solids.tee, cloth('#ece6d6'), person);
  solid(solids.overshirt, cloth('#3f5f86'), person);
  { // short hairs of the beard, moustache and brows
    const count = hairs.length / 7;
    const mesh = new THREE.InstancedMesh(new THREE.ConeGeometry(.0052, .95, 3, 1, true).translate(0, .4, 0), mats.beard, count);
    const one = new THREE.Object3D();
    const up = new THREE.Vector3(0, 1, 0);
    const way = new THREE.Vector3();
    for (let i = 0; i < count; i += 1) {
      const [x, y, z, dx, dy, dz, length] = hairs.subarray(i * 7, i * 7 + 7);
      one.position.set(x / 8000 - 2, y / 8000 - 2, z / 8000 - 2);
      one.quaternion.setFromUnitVectors(up, way.set(dx, dy, dz).normalize());
      const fine = i >= count - 2300 ? .72 : 1; // the moustache comes last
      one.scale.set(fine, length / 2000, fine);
      one.updateMatrix();
      mesh.setMatrixAt(i, one.matrix);
    }
    inHead.add(mesh);
  }
  /* Eyes */
  const EYE = { x: .335, y: .025, z: .735, r: .198 };
  const eyes = [1, -1].map((s) => {
    const g = new THREE.Group(); g.position.set(s * EYE.x, EYE.y, EYE.z); inHead.add(g);
    const ball = new THREE.Group(); g.add(ball);
    const add = (geo, m, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.z = z; ball.add(o); return o; };
    const cap = (r, a) => new THREE.SphereGeometry(r, 40, 20, 0, Math.PI * 2, 0, a).rotateX(Math.PI / 2);
    add(new THREE.SphereGeometry(EYE.r, 40, 30), mat('#f1ece4', { roughness: .3 })).receiveShadow = true;
    add(cap(EYE.r + .003, .5), mat('#3a2216', { roughness: .3 })); add(cap(EYE.r + .006, .27), mat('#0a0706', { roughness: .2 }));
    add(cap(EYE.r + .012, .56), mat('#ffffff', { transparent: true, opacity: .14, roughness: .02, clearcoat: 1 }));
    const glint = add(new THREE.SphereGeometry(.02, 12, 10), new THREE.MeshBasicMaterial({ color: '#fff' })); glint.position.set(-.05, .056, EYE.r - .01);
    const lid = (from) => { const m = new THREE.Mesh(new THREE.SphereGeometry(EYE.r + .022, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), lidSkin); m.castShadow = m.receiveShadow = true; m.rotation.x = from; const p = new THREE.Group(); p.rotation.z = -s * .07; p.add(m); g.add(p); return m; };
    const lash = new THREE.Mesh(new THREE.TorusGeometry(EYE.r + .02, .013, 8, 40, Math.PI), mat('#120c0a')); lash.rotation.x = Math.PI / 2;
    const upper = lid(0); upper.add(lash);
    const lower = lid(0);
    return { ball, upper, lower };
  });
  /* Glasses: rounded, slightly angular rims in black over gold */
  const gold = mat('#d9a866', { metalness: 1, roughness: .24 }), black = mat('#0c0c0d', { roughness: .22, clearcoat: 1 });
  const rimPts = [[-.285, .13], [-.2, .235], [0, .262], [.2, .235], [.285, .13], [.27, -.06], [.165, -.235], [0, -.272], [-.165, -.235], [-.27, -.06]];
  const specs = new THREE.Group(); specs.scale.set(.95, .93, 1); specs.position.y = .005; inHead.add(specs);
  const GZ = 1.13;
  const tube = (pts, r, m, closed) => { const o = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed, 'catmullrom', .35), 120, r, 12, closed), m); o.castShadow = true; specs.add(o); return o; };
  [1, -1].forEach((s) => {
    const bend = (x) => GZ - .16 * Math.max(0, Math.abs(x) - .1) ** 1.6;
    const ring = (k, dz) => rimPts.map(([x, y]) => { const X = s * (.365 + x * k * (x * 1 > 0 ? 1 : 1)); return [X, .02 + y * k, bend(X) + dz]; });
    tube(ring(1, 0), .024, black, true); tube(ring(.93, .004), .011, gold, true);
    const shape = new THREE.Shape(new THREE.CatmullRomCurve3(rimPts.map(([x, y]) => new THREE.Vector3(x * .95, y * .95, 0)), true, 'catmullrom', .35).getPoints(80).map((p) => new THREE.Vector2(p.x, p.y)));
    const lens = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshPhysicalMaterial({ color: '#dfe8ff', transparent: true, opacity: .1, roughness: .03, metalness: 0, clearcoat: 1, envMapIntensity: 1.6, depthWrite: false }));
    lens.position.set(s * .365, .02, bend(.365)); lens.rotation.y = s * .11; specs.add(lens);
    tube([[s * .645, .13, bend(.645)], [s * .73, .135, bend(.7) - .03], [s * .8, .13, .82], [s * .88, .1, .3], [s * .93, .08, -.05], [s * .93, -.05, -.25]], .018, gold);
  });
  tube([[-.085, .1, GZ + .005], [-.04, .128, GZ + .035], [.04, .128, GZ + .035], [.085, .1, GZ + .005]], .017, gold);

  // The silver bracelet and the red thread on one wrist
  const band = (z, radius, thick, material) => {
    const ring = solid(new THREE.TorusGeometry(radius, thick, 10, 48), material, hands[0]);
    ring.position.set(1.05 - (z - 1.75) * .49, -3.475, z);
    ring.rotation.y = -.46;
    ring.scale.y = .92;
  };
  band(2.0, .172, .026, mat('#d9dcdf', { metalness: 1, roughness: .22 }));
  band(1.91, .172, .013, mat('#a3262a', { roughness: .8 }));

  /* The desk */
  const slab = (w, d, h, r, bevel = .03, fine = 3) => { // a rounded board lying flat, its top at y = 0
    const shape = new THREE.Shape();
    const [x, y] = [w / 2 - bevel, d / 2 - bevel];
    shape.moveTo(-x + r, -y).lineTo(x - r, -y).quadraticCurveTo(x, -y, x, -y + r).lineTo(x, y - r).quadraticCurveTo(x, y, x - r, y).lineTo(-x + r, y).quadraticCurveTo(-x, y, -x, y - r).lineTo(-x, -y + r).quadraticCurveTo(-x, -y, -x + r, -y);
    return new THREE.ExtrudeGeometry(shape, { depth: h - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: fine, curveSegments: fine * 3 }).rotateX(-Math.PI / 2).translate(0, -h + bevel, 0);
  };
  const wood = mat('#6d4a33', { roughness: .52, clearcoat: .25, clearcoatRoughness: .5 });
  wood.onBeforeCompile = (shader) => { // a quiet grain
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <color_fragment>', `#include <color_fragment>
      { float g = vAt.z * 5. + sin(vAt.x * .55) * .8 + sin(vAt.x * 1.7 + vAt.z * 2.) * .22;
        diffuseColor.rgb *= .9 + .13 * sin(g * 3.1) * sin(g * 1.3 + 1.) + .05 * sin(g * 17.); }`);
  };
  const desk = solid(slab(11, 4.6, .26, .35, .05), wood);
  desk.position.set(0, DESK_TOP, 3.02);
  const casing = mat('#17181a', { metalness: .55, roughness: .5 });
  const ink = mat('#0b0b0c', { roughness: .6 });
  const RED = '#ff3b45';
  // Flat drawings laid on the laptop: `draw` gets a pen whose units are the scene's own.
  const drawings = [];
  const flat = (w, h, density, material, draw) => {
    const art = document.createElement('canvas');
    art.width = Math.round(w * density);
    art.height = Math.round(h * density);
    const map = new THREE.CanvasTexture(art);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const pen = art.getContext('2d');
    drawings.push(() => { pen.setTransform(density, 0, 0, density, 0, 0); pen.clearRect(0, 0, w, h); draw(pen, w, h); map.needsUpdate = true; });
    drawings.at(-1)();
    material.map = map;
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  };
  // Lying on the deck and read by the person typing: their left is +x, the screen is +z.
  const onDeck = (mesh, x, y, z, turn = 0) => {
    mesh.geometry.rotateX(-Math.PI / 2).rotateY(Math.PI + turn);
    mesh.position.set(x, DESK_TOP + y, z);
    scene.add(mesh);
    return mesh;
  };
  const brushed = (pen, w, h) => {
    pen.fillStyle = '#fff';
    pen.fillRect(0, 0, w, h);
    for (let i = 0; i < 1100; i += 1) {
      const at = Math.sin(i * 91.7) * 43758.5;
      pen.fillStyle = `rgba(0,0,0,${(.012 + (i * 37 % 17) / 420).toFixed(3)})`;
      pen.fillRect((at - Math.floor(at)) * w, 0, .004 + (i % 3) * .002, h);
    }
  };
  const onLid = []; // stickers for the back of the lid: seen in the opening view, before any arm covers them
  const base = solid(slab(LID.width, 2.5, .13, .1), casing);
  base.position.set(0, DESK_TOP + .13, 2.52);
  onDeck(flat(LID.width - .1, 1.6, 260, mat('#4a4b4e', { metalness: .75, roughness: .42 }), brushed), 0, .1315, 2.94).receiveShadow = true;
  {
    const pad = solid(slab(1.2, .74, .01, .05, .004), mat('#1d1e20', { metalness: .4, roughness: .35 }));
    pad.position.set(.18, DESK_TOP + .136, 1.72);
    // The keyboard, sixteen units wide, read from the top left. A name with a number is a wider key.
    const U = .214;
    const ROWS = [
      'esc f1 f2 f3 f4 f5 f6 f7 f8 f9 f10 f11 f12 prt del'.split(' ').map((name) => [name, 16 / 15]),
      [['~', .9], ...'1234567890-='.split('').map((name) => [name, 1]), ['backspace', 2.1], ['home', 1]],
      [['tab', 1.4], ...'QWERTYUIOP[]'.split('').map((name) => [name, 1]), ['\\', 1.6], ['pgup', 1]],
      [['caps lock', 1.6], ...'ASDFGHJKL;\''.split('').map((name) => [name, 1]), ['enter', 2.4], ['pgdn', 1]],
      [['shift', 2.1], ...'ZXCVBNM,./'.split('').map((name) => [name, 1]), ['shift', 1.9], ['\u2191', 1], ['end', 1]],
      [['ctrl', 1.5], ['', 1], ['alt', 1], ['\u2014  \u2014', 5.5], ['\\', 1], ['alt gr', 1], ['fn', 1], ['ctrl', 1], ['\u2190', 1], ['\u2193', 1], ['\u2192', 1]],
    ];
    const W = 16 * U;
    const H = U * .62 + U * 5;
    const caps = [];
    ROWS.forEach((row, r) => {
      const h = r ? U : U * .62;
      const y = r ? U * .62 + (r - 1) * U : 0;
      let x = 0;
      row.forEach(([name, units]) => { caps.push({ name, x, y, w: units * U, h, small: !r || name.length > 1 }); x += units * U; });
    });
    const middle = 2.88;
    const M = .06;
    const box = (pen, { x, y, w, h }, gap, r) => { pen.beginPath(); pen.roundRect(x + M + gap, y + M + gap, w - gap * 2, h - gap * 2, r); };
    // Red light coming up round every key
    onDeck(flat(W + M * 2, H + M * 2, 300, new THREE.MeshBasicMaterial({ toneMapped: false }), (pen, w, h) => {
      pen.fillStyle = '#0d0607';
      pen.fillRect(0, 0, w, h);
      pen.shadowColor = RED;
      pen.shadowBlur = 5;
      pen.fillStyle = '#c9202b';
      caps.forEach((key) => { box(pen, key, .008, .03); pen.fill(); });
      pen.shadowBlur = 0;
    }), 0, .134, middle);
    const keys = new THREE.InstancedMesh(slab(1, 1, .03, .12, .03, 1), mat('#141416', { roughness: .62 }), caps.length);
    const at = new THREE.Matrix4();
    const none = new THREE.Quaternion();
    caps.forEach(({ x, y, w, h }, i) => keys.setMatrixAt(i, at.compose(new THREE.Vector3(W / 2 - x - w / 2, DESK_TOP + .162, middle + H / 2 - y - h / 2), none, new THREE.Vector3(w - .026, 1, h - .026))));
    keys.receiveShadow = true;
    scene.add(keys);
    onDeck(flat(W + M * 2, H + M * 2, 560, new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, depthWrite: false }), (pen) => {
      pen.fillStyle = pen.strokeStyle = RED;
      pen.textAlign = 'center';
      pen.textBaseline = 'middle';
      caps.forEach(({ name, x, y, w, h, small }) => {
        const [cx, cy] = [x + M + w / 2, y + M + h / 2 + .004];
        if (!name) { pen.lineWidth = .012; pen.strokeRect(cx - .03, cy - .034, .06, .06); return; }
        pen.font = `700 ${small ? .046 : .098}px "Space Grotesk", sans-serif`;
        pen.fillText(name.toUpperCase(), cx, cy, w - .05);
      });
    }), 0, .1635, middle);

    /* Stickers, cut out with a white edge */
    const lidSticker = (w, h, x, y, turn, size, draw) => {
      const one = flat(w, h, 520, mat('#ffffff', { transparent: true, roughness: .45 }), draw);
      one.rotation.set(0, Math.PI, turn);
      one.scale.setScalar(size);
      one.position.set(-x, y + (phone.matches ? .42 : 0), -.058); // clear of the button on phones
      one.receiveShadow = true;
      onLid.push(one);
    };
    const sticker = (w, h, x, z, turn, draw) => onDeck(flat(w, h, 420, mat('#ffffff', { transparent: true, roughness: .45 }), draw), x, .1345, z, turn).receiveShadow = true;
    lidSticker(.62, .27, 1.28, .42, .07, 1.35, (pen, w, h) => { // side quest, with an hourglass
      const plate = (inset, cut, color) => {
        const [l, t, r, b] = [inset, inset, w - inset, h - inset];
        pen.beginPath();
        [[l + cut, t], [r - cut, t], [r, t + cut], [r, b - cut], [r - cut, b], [l + cut, b], [l, b - cut], [l, t + cut]].forEach(([x, y]) => pen.lineTo(x, y));
        pen.closePath();
        pen.fillStyle = color;
        pen.fill();
      };
      plate(0, .05, '#f6f5f0');
      plate(.022, .04, '#15160f');
      plate(.042, .03, '#e6d02c');
      pen.fillStyle = '#f7ec8a';
      pen.fillRect(.07, .055, .16, .014);
      pen.fillStyle = '#15160f';
      pen.textBaseline = 'middle';
      pen.font = '700 .092px "Space Grotesk", sans-serif';
      pen.fillText('side quest', .07, h / 2 + .006, .4);
      const [x, y] = [.525, h / 2];
      pen.fillStyle = '#fff';
      pen.strokeStyle = '#15160f';
      pen.lineWidth = .012;
      pen.beginPath(); pen.moveTo(x - .032, y - .06); pen.lineTo(x + .032, y - .06); pen.lineTo(x - .032, y + .06); pen.lineTo(x + .032, y + .06); pen.closePath(); pen.fill(); pen.stroke();
      pen.fillStyle = '#15160f';
      pen.fillRect(x - .044, y - .074, .088, .018);
      pen.fillRect(x - .044, y + .056, .088, .018);
    });
    lidSticker(.17, .2, 1.72, .2, -.1, 1.35, (pen) => { // a pointer
      pen.beginPath();
      [[.045, .03], [.045, .145], [.075, .118], [.095, .162], [.12, .15], [.1, .108], [.138, .104]].forEach(([x, y]) => pen.lineTo(x, y));
      pen.closePath();
      pen.lineJoin = 'round';
      pen.strokeStyle = '#f6f5f0'; pen.lineWidth = .05; pen.stroke();
      pen.strokeStyle = '#15160f'; pen.lineWidth = .014; pen.stroke();
      pen.fillStyle = '#fff'; pen.fill();
    });
    sticker(.36, .36, 1.6, 1.98, .12, (pen, w) => { // a dizzy smiley
      const c = w / 2;
      [[.178, '#f6f5f0'], [.158, '#e6e23a'], [.138, '#15160f']].forEach(([r, color]) => { pen.beginPath(); pen.arc(c, c, r, 0, 7); pen.fillStyle = color; pen.fill(); });
      pen.strokeStyle = '#e6e23a';
      pen.lineWidth = .015;
      pen.lineCap = 'round';
      [-.05, .05].forEach((x) => { pen.beginPath(); pen.moveTo(c + x - .02, c - .06); pen.lineTo(c + x + .02, c - .02); pen.moveTo(c + x + .02, c - .06); pen.lineTo(c + x - .02, c - .02); pen.stroke(); });
      pen.beginPath(); pen.arc(c, c + .01, .078, .25, Math.PI - .25); pen.stroke();
      pen.beginPath(); pen.arc(c + .045, c + .082, .02, -.4, Math.PI - .2); pen.stroke();
    });
    // The hinge bar, and the vents beside it at the back
    const bar = solid(new THREE.CylinderGeometry(.075, .075, LID.width - .5, 20).rotateZ(Math.PI / 2), casing);
    bar.position.set(0, DESK_TOP + .15, 3.75);
    const vents = new THREE.InstancedMesh(new THREE.BoxGeometry(.055, .05, .02), ink, 24);
    for (let i = 0; i < 24; i += 1) vents.setMatrixAt(i, at.makeTranslation((i < 12 ? 1 : -1) * (.75 + (i % 12) * .082), DESK_TOP + .065, 3.768));
    scene.add(vents);
  }
  const lid = new THREE.Group();
  lid.position.copy(LID.hinge);
  lid.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(screenRight, screenUp, screenOut));
  scene.add(lid);
  {
    const shell = solid(slab(LID.width, LID.height, .07, .09, .02).rotateX(Math.PI / 2), casing, lid);
    shell.position.set(0, LID.height / 2 - .02, .02);
    const bezel = new THREE.Mesh(slab(LID.width - .06, LID.height - .06, .012, .07, .004).rotateX(Math.PI / 2), ink);
    bezel.position.set(0, LID.height / 2 - .02, .027);
    lid.add(bezel);
    const back = flat(LID.width - .1, LID.height - .1, 260, mat('#37393d', { metalness: .35, roughness: .5 }), brushed);
    back.rotation.y = Math.PI;
    back.position.set(0, LID.height / 2 - .02, -.053);
    back.receiveShadow = true;
    lid.add(back);
    // The hole: draws nothing at all, not even the backdrop.
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN.width, SCREEN.height), new THREE.ShaderMaterial({
      blending: THREE.NoBlending, toneMapped: false,
      vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'void main() { gl_FragColor = vec4(0.); }',
    }));
    glass.position.set(0, CHIN + SCREEN.height / 2, .045);
    lid.add(glass);
    // Initials on the back, where the maker's badge would be
    const mark = flat(.8, .5, 320, new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false }), (pen, w, h) => {
      pen.fillStyle = '#e8303a';
      pen.font = '700 .44px "Space Grotesk", sans-serif';
      pen.textAlign = 'center';
      pen.textBaseline = 'middle';
      pen.fillText('AJ', w / 2, h / 2 + .03);
    });
    mark.rotation.y = Math.PI;
    mark.position.set(0, LID.height * .64, -.057);
    lid.add(mark, ...onLid);
    document.fonts?.load('700 40px "Space Grotesk"').then(() => { drawings.forEach((draw) => draw()); wake(); });
  }
  { // a mug, a small plant and two books
    const lime = mat('#b9dd3a', { roughness: .35, clearcoat: .6, clearcoatRoughness: .3 });
    const mug = new THREE.Group();
    solid(new THREE.LatheGeometry([[0, 0], [.27, 0], [.31, .04], [.32, .7], [.29, .72], [.27, .68], [.26, .1], [0, .08]].map(([x, y]) => new THREE.Vector2(x, y)), 40), lime, mug);
    solid(new THREE.CylinderGeometry(.268, .268, .02, 32).translate(0, .56, 0), mat('#2a1710', { roughness: .5 }), mug);
    solid(new THREE.TorusGeometry(.2, .045, 12, 32, Math.PI * 1.2).rotateZ(-Math.PI * .6).translate(.33, .37, 0), lime, mug);
    mug.position.set(-2.75, DESK_TOP, 2.9);
    mug.rotation.y = 2.5;
    const plant = new THREE.Group();
    solid(new THREE.LatheGeometry([[0, 0], [.33, 0], [.42, .62], [.36, .62], [.34, .52], [0, .52]].map(([x, y]) => new THREE.Vector2(x, y)), 40), mat('#ded8c6', { roughness: .8 }), plant);
    const leaf = new THREE.SphereGeometry(1, 14, 12).scale(.13, .62, .035).translate(0, .56, 0);
    const bend = leaf.attributes.position;
    for (let i = 0; i < bend.count; i += 1) bend.setZ(i, bend.getZ(i) + bend.getY(i) ** 2 * .2);
    leaf.computeVertexNormals();
    const green = mat('#4d7a2c', { roughness: .5, sheen: .3 });
    for (let i = 0; i < 12; i += 1) {
      const one = solid(leaf, green, plant);
      one.position.y = .48;
      one.rotation.set(0, i * 2.4, 0);
      one.rotateX(.12 + (i % 4) * .22);
      one.scale.setScalar(.75 + (i % 3) * .18);
    }
    plant.position.set(3.3, DESK_TOP + .36, 3.1);
    [['#2f4a86', .02, 1.35], ['#e8e2d0', -.12, 1.25]].forEach(([color, turn, w], i) => {
      const book = solid(slab(w, 1.0, .17, .03, .012), mat(color, { roughness: .7 }));
      book.position.set(3.3, DESK_TOP + .18 * (i + 1), 3.1);
      book.rotation.y = turn;
    });
    scene.add(mug, plant);
  }
  const place = (thing, x, z, turn, y = 0) => { thing.position.set(x, DESK_TOP + y, z); thing.rotation.y = turn; scene.add(thing); return thing; };
  const chrome = mat('#dfe3e6', { metalness: 1, roughness: .2 });
  { // A model of a rear-engined sports car, sculpted in metres and scaled down. Its windows, gaps and lights are drawn by its paint.
    const car = new THREE.Group();
    const paint = mat('#f3f2ee', { roughness: .3, clearcoat: 1, clearcoatRoughness: .05 });
    paint.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt; varying vec3 vOut;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position; vOut = normal;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vAt; varying vec3 vOut;
        const vec2 pane[8] = vec2[8](vec2(.7,.955), vec2(.47,1.085), vec2(.2,1.185), vec2(-.12,1.215), vec2(-.55,1.17), vec2(-.93,1.06), vec2(-1.1,.985), vec2(-1.02,.95));
        float inside(vec2 p) { // signed distance to the side window
          float d = 9., s = 1.;
          for (int i = 0, j = 7; i < 8; j = i, i++) {
            vec2 e = pane[j] - pane[i], w = p - pane[i], b = w - e * clamp(dot(w, e) / dot(e, e), 0., 1.);
            d = min(d, dot(b, b));
            bvec3 c = bvec3(p.y >= pane[i].y, p.y < pane[j].y, e.x * w.y > e.y * w.x);
            if (all(c) || all(not(c))) s = -s;
          }
          return s * sqrt(d);
        }
        float gap(vec2 p, vec2 a, vec2 b) { vec2 e = b - a, w = p - a; return length(w - e * clamp(dot(w, e) / dot(e, e), 0., 1.)); }
        float cut(float d) { float f = max(fwidth(d), .0015); return 1. - smoothstep(-f, f, d); }
        float glassHere, redHere;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 p = vAt, n = normalize(vOut); float az = abs(p.z);
          float side = cut(inside(p.xy)) * step(.35, abs(n.z));
          float screen = cut(max(az - mix(.665, .5, clamp((p.y - .93) / .28, 0., 1.)), max(.945 - p.y, p.y - 1.215))) * step(.2, p.x) * step(.25, n.x);
          float back = cut(max(az - mix(.27, .43, clamp((p.x + 1.45) / .7, 0., 1.)), max(-1.4 - p.x, p.x + .8))) * step(.98, p.y);
          glassHere = max(side, max(screen, back));
          float lines = 9.;
          if (abs(n.z) > .45) {
            lines = min(lines, min(gap(p.xy, vec2(.66,.93), vec2(.7,.42)), gap(p.xy, vec2(.7,.42), vec2(.62,.27))));
            lines = min(lines, min(gap(p.xy, vec2(.62,.27), vec2(-.36,.27)), min(gap(p.xy, vec2(-.36,.27), vec2(-.52,.5)), gap(p.xy, vec2(-.52,.5), vec2(-.46,.95)))));
          }
          if (n.y > .4 && p.x > .8) lines = min(lines, min(abs(az - mix(.36, .56, clamp((2. - p.x) / 1., 0., 1.))) + step(2., p.x), gap(vec2(p.x, az), vec2(2., 0.), vec2(2., .36))));
          float dark = cut(lines - .006) * .8;
          float grille = cut(max(az - .36, max(-1.93 - p.x, p.x + 1.52))) * step(.3, n.y);
          dark = max(dark, grille * (.35 + .6 * step(.5, fract(p.x * 17.))));
          float nose = step(1.7, p.x) * cut(max(abs(p.y - .33) - .055, max(.3 - az, az - .74)));
          nose = max(nose, step(1.7, p.x) * cut(max(abs(p.y - .3) - .028, az - .26)));
          float tailEnd = step(p.x, -1.9) * cut(p.y - .36);
          float sill = cut(p.y - .215);
          dark = max(dark, max(nose, max(tailEnd, sill)) * .95);
          float door = cut(max(abs(p.y - .80) - .014, abs(p.x + .28) - .1)) * step(.45, abs(n.z));
          dark = max(dark, door * .35);
          redHere = step(p.x, -1.86) * cut(abs(p.y - .725) - .03 - .02 * smoothstep(.45, .8, az));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012), dark);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.01, .014, .018), glassHere);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.5, .012, .015), redHere);
        }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .06, glassHere);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(.55, .01, .012) * redHere;');
    };
    solid(solids.car, paint, car);
    const rubber = mat('#121213', { roughness: .85 });
    const alloy = mat('#c3c7cb', { metalness: .9, roughness: .28 });
    const inner = mat('#1b1c1e', { roughness: .7 });
    const tyre = new THREE.LatheGeometry([[.225, -.12], [.3, -.125], [.328, -.1], [.337, -.05], [.337, .05], [.328, .1], [.3, .125], [.225, .12]].map(([r, y]) => new THREE.Vector2(r, y)), 48).rotateX(Math.PI / 2);
    const rim = new THREE.LatheGeometry([[.205, .06], [.228, .118], [.238, .122], [.238, .1]].map(([r, y]) => new THREE.Vector2(r, y)), 48).rotateX(Math.PI / 2);
    const spokes = [];
    for (let i = 0; i < 10; i += 1) { // five pairs
      const turn = Math.floor(i / 2) * Math.PI * .4 + (i % 2 ? .17 : -.17);
      spokes.push(new THREE.BoxGeometry(.034, .2, .03).rotateX(-.16).translate((i % 2 ? .012 : -.012), .125, .092).rotateZ(turn));
    }
    [[1.28, .81], [-1.17, .835]].forEach(([x, out]) => [1, -1].forEach((s) => {
      const wheel = new THREE.Group();
      solid(tyre, rubber, wheel);
      solid(rim, alloy, wheel).material.side = THREE.DoubleSide;
      solid(new THREE.CylinderGeometry(.215, .215, .02, 32).rotateX(Math.PI / 2), inner, wheel);
      solid(new THREE.CylinderGeometry(.165, .165, .02, 32).rotateX(Math.PI / 2).translate(0, 0, .035), chrome, wheel);
      spokes.forEach((g) => solid(g, alloy, wheel));
      solid(new THREE.CylinderGeometry(.034, .042, .03, 20).rotateX(Math.PI / 2).translate(0, 0, .105), alloy, wheel);
      wheel.position.set(x, .337, s * out);
      if (s < 0) wheel.rotation.y = Math.PI;
      car.add(wheel);
    }));
    const glass = mat('#ffffff', { transparent: true, opacity: .25, roughness: .02, clearcoat: 1 });
    const light = mat('#fffdf2', { roughness: .2, emissive: '#fff7df', emissiveIntensity: .9 });
    [1, -1].forEach((s) => {
      const lamp = new THREE.Group(); // round, leaning back into the wing
      solid(new THREE.SphereGeometry(.13, 32, 16).scale(1, 1, .2), mat('#2a2d31', { roughness: .25, metalness: .6 }), lamp);
      solid(new THREE.TorusGeometry(.137, .012, 8, 40), alloy, lamp);
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => solid(new THREE.SphereGeometry(.027, 12, 8), light, lamp).position.set(a * .047, b * .047, .03));
      const cover = solid(new THREE.SphereGeometry(.13, 32, 16).scale(1, 1, .46), glass, lamp);
      cover.castShadow = false;
      lamp.position.set(2.043, .722, s * .667);
      lamp.rotation.order = 'YXZ';
      lamp.rotation.set(-.44, Math.PI / 2 - s * .12, 0);
      car.add(lamp);
      const mirror = solid(new THREE.SphereGeometry(1, 20, 14).scale(.075, .06, .105), paint.clone(), car);
      mirror.material.onBeforeCompile = () => {};
      mirror.position.set(.55, .99, s * .89);
      const arm = solid(new THREE.BoxGeometry(.05, .025, .16), inner, car);
      arm.position.set(.55, .955, s * .78);
      [.14, .26].forEach((z) => solid(new THREE.CylinderGeometry(.042, .042, .1, 20, 1, true).rotateZ(Math.PI / 2), chrome, car).position.set(-2.2, .27, s * z));
    });
    car.scale.setScalar(.33);
    place(car, phone.matches ? 2.12 : 2.62, phone.matches ? 4.4 : 4.55, phone.matches ? -1 : -.62);
  }

  { // headphones, lying down
    const set = new THREE.Group();
    const shellOf = mat('#22252a', { roughness: .45, clearcoat: .4 });
    const pads = mat('#c9b79a', { roughness: .9 });
    solid(new THREE.TorusGeometry(.5, .05, 12, 40, Math.PI).scale(1, 1.15, 1.5).rotateX(-.75).translate(0, .24, .12), shellOf, set);
    [1, -1].forEach((side) => {
      solid(new THREE.CylinderGeometry(.21, .24, .12, 28).rotateZ(side * -Math.PI / 2).translate(side * .5, .24, .12), shellOf, set);
      solid(new THREE.TorusGeometry(.16, .06, 12, 28).rotateY(Math.PI / 2).translate(side * .42, .24, .12), pads, set);
    });
    place(set, -4.0, 3.85, -.45);
  }
  { // a sticky note and a pen, where the person at the desk can read them
    onDeck(flat(.72, .72, 300, mat('#ffffff', { roughness: .9 }), (pen, w, h) => {
      pen.fillStyle = '#f7e36a';
      pen.fillRect(0, 0, w, h);
      pen.fillStyle = 'rgba(0,0,0,.06)';
      pen.fillRect(0, 0, w, .12);
      pen.fillStyle = '#2b2a1e';
      pen.textAlign = 'center';
      pen.font = '700 .16px "Space Grotesk", sans-serif';
      pen.fillText('ship it,', w / 2, .36);
      pen.fillText('then nap', w / 2, .54);
    }), 2.6, .006, 2.05, -.14).receiveShadow = true;
    const pen = new THREE.Group();
    solid(new THREE.CylinderGeometry(.032, .032, .78, 16).rotateZ(Math.PI / 2), mat('#1c4fa0', { roughness: .3, clearcoat: .6 }), pen);
    solid(new THREE.ConeGeometry(.032, .1, 16).rotateZ(-Math.PI / 2).translate(.44, 0, 0), chrome, pen);
    place(pen, 2.62, 1.45, .2, .034);
  }
  { // the chair's back, seen when the camera comes round
    const back = solid(slab(2.5, 2.7, .3, .7, .1).rotateX(Math.PI / 2), mat('#27331f', { roughness: .85, sheen: .4 }));
    back.position.set(0, -3.55, -1.12);
    back.rotation.x = -.06;
  }

  /* The journey: where the camera is, what it looks at, and how wide it sees. The last stop squares up to the screen. */
  const END_FOV = 54;
  const path = { from: null, to: null };
  let detail = 1; // lowered on machines that cannot keep up
  let [vw, vh, play, span, shift, unitsPerPixel] = [1, 1, 0, 1, 0, 1];
  const plan = () => {
    vw = canvas.clientWidth || innerWidth;
    vh = canvas.clientHeight || innerHeight;
    play = hero.offsetHeight - pin.offsetHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, coarse ? 1.5 : 1.75) * detail);
    renderer.setSize(vw, vh, false);
    camera.aspect = vw / vh;
    // Fit head to desk under the text above it.
    const above = hero.querySelector(phone.matches ? '.hero-lead' : '.hero-title');
    const top = above.offsetTop + above.offsetHeight + (phone.matches ? 14 : 10);
    const room = Math.max(vh - top, 200);
    const tan = Math.tan(THREE.MathUtils.degToRad(13));
    const far = Math.max(6.5 * vh / room / 2, (phone.matches ? 5.4 : 9) * vh / vw / 2) / tan;
    shift = vh / 2 - (top + room / 2);
    unitsPerPixel = Math.min(SCREEN.width / vw, SCREEN.height / vh);
    const close = vh * unitsPerPixel / 2 / Math.tan(THREE.MathUtils.degToRad(END_FOV / 2));
    const front = new THREE.Vector3(.12, .06, 1).normalize().multiplyScalar(far).add(new THREE.Vector3(0, -1.55, 1));
    const wide = Math.max(1, .8 / camera.aspect);
    const end = screenAt.clone().addScaledVector(screenOut, close);
    path.from = new THREE.CatmullRomCurve3([front, new THREE.Vector3(9.4 * wide, 1.6, 5.2), new THREE.Vector3(5.2 * wide, 1.7, -5.6 * wide), new THREE.Vector3(2.15, -.55, -1.0), end], false, 'centripetal');
    path.to = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -1.55, 1), new THREE.Vector3(0, -1.9, 1.3), new THREE.Vector3(0, -2.5, 2.7), screenAt.clone().addScaledVector(screenOut, .1), screenAt.clone()], false, 'centripetal');
  };

  /* Lay the map onto the screen: page pixels to the screen's plane, through the camera, back to page pixels. */
  const lay = new THREE.Matrix4();
  const toPixels = new THREE.Matrix4();
  const layMap = () => {
    const u = unitsPerPixel;
    const corner = screenAt.clone().addScaledVector(screenRight, -vw / 2 * u).addScaledVector(screenUp, vh / 2 * u);
    lay.set(screenRight.x * u, -screenUp.x * u, 0, corner.x, screenRight.y * u, -screenUp.y * u, 0, corner.y, screenRight.z * u, -screenUp.z * u, 0, corner.z, 0, 0, 0, 1);
    lay.premultiply(camera.matrixWorldInverse).premultiply(camera.projectionMatrix);
    lay.premultiply(toPixels.set(vw / 2, 0, 0, vw / 2, 0, -vh / 2, 0, vh / 2, 0, 0, 0, 0, 0, 0, 0, 1));
    const e = lay.elements;
    e[10] = 1; // flat, but still invertible
    const scale = 1 / (e[15] || 1);
    return `matrix3d(${e.map((v) => +(v * scale).toFixed(9)).join(',')})`;
  };

  /* Attention: the eyes get there first, the head follows. While the camera travels, back to work. */
  const aim = { x: 0, y: 0, at: -9 };
  const now = { x: 0, y: 0, ex: 0, ey: 0 };
  let smooth = play ? scrollY : 0;
  let clock = 0;
  let blinkAt = 1.4;
  let told = '';
  const look = new THREE.Vector3();
  const frame = (dt) => {
    const still = reduceMotion.matches || play < 40;
    clock += dt;
    smooth = still || Math.abs(scrollY - smooth) > vh * 4 ? Math.min(scrollY, play) : damp(smooth, Math.min(scrollY, play), 8, dt);
    // Scrolled past the end before the camera got there: it hurries, and the picture stays in place meanwhile.
    // The map underneath is pinned a little longer than the picture; beyond that there is nothing to wait for.
    const past = still ? 0 : scrollY - play;
    if (past > 0) smooth = past > vh * .36 ? play : damp(smooth, play, 14, dt);
    if (Math.abs(Math.min(scrollY, play) - smooth) < (past > 0 ? 3 : .4)) smooth = Math.min(scrollY, play);
    const p = still ? 0 : clamp(smooth / play, 0, 1);
    hero.style.setProperty('--gone', p.toFixed(4));

    const open = p >= 1;
    pin.style.transform = past > 0 && !open ? `translateY(${past.toFixed(1)}px)` : '';
    pin.toggleAttribute('data-open', open);
    map.toggleAttribute('data-waiting', !still && p < .985);

    // Camera
    const s = mix(p, smoothstep(p, 0, 1), .65);
    path.from.getPoint(s, camera.position);
    path.to.getPoint(s, look);
    const settled = 1 - part(0, .3, p);
    if (!still) { camera.position.x += now.x * .5 * settled; camera.position.y -= now.y * .25 * settled; }
    camera.fov = mix(26, END_FOV, part(.42, 1, s));
    camera.lookAt(look);
    camera.setViewOffset(vw, vh, 0, shift * (1 - part(0, .42, p)), vw, vh);
    camera.updateMatrixWorld();

    // The page behind the screen
    const facing = look.subVectors(camera.position, screenAt).dot(screenOut) > .3;
    const lies = still || open ? '' : facing ? layMap() : 'scale(0)';
    if (lies !== told) { map.style.transform = lies; told = lies; }

    // The figure
    const free = coarse || clock - aim.at > 6;
    const idleX = Math.sin(clock * .5) * .35 * (free ? 1 : 0);
    const work = part(.04, .22, p);
    const glance = free && Math.sin(clock * .5 + 1) > .55 ? 1 : 0; // now and then down at the screen
    const gx = still ? 0 : mix(free ? idleX : aim.x, 0, work);
    const gy = still ? 0 : mix(free ? glance * .8 : aim.y, 1.15, work);
    now.x = damp(now.x, gx, 4, dt); now.y = damp(now.y, gy, 4, dt);
    now.ex = damp(now.ex, gx, 14, dt); now.ey = damp(now.ey, gy, 14, dt);
    const breath = still ? 0 : Math.sin(clock * 1.3);
    head.rotation.set(now.y * .24 - .05 * (1 - work) + breath * .006, now.x * .42 + .06 * (1 - work), now.x * -.05);
    head.position.y = pivot.y + breath * .008;
    if (clock > blinkAt + .2) blinkAt = clock + 2 + Math.random() * 3.5;
    const shut = still ? 0 : Math.max(0, 1 - Math.abs(clock - blinkAt - .08) / .08);
    eyes.forEach(({ ball, upper, lower }) => {
      ball.rotation.set(now.ey * .22, (now.ex - now.x * .5) * .38, 0);
      upper.rotation.x = -.4 + now.ey * .16 + shut * .6;
      lower.rotation.x = Math.PI + .36 - shut * .22;
    });
    // Typing in bursts
    const busy = still ? 0 : part(-.1, .5, Math.sin(clock * .9) + Math.sin(clock * .37)) * .02;
    hands.forEach((hand, i) => { hand.position.y = Math.abs(Math.sin(clock * (9.1 + i * 1.7) + i)) * busy; });

    backdrop.material.uniforms.drift.value.set(p * 180 - now.x * 8, p * -90 + now.y * 6);
    backdrop.material.uniforms.view.value.set(vw, vh, renderer.getPixelRatio(), 1);
    // From behind, the lime light would fall straight on the skin: it steps back as the camera comes round.
    rim.intensity = mix(3.2, .55, part(.16, .4, p));
    turn += 1;
    key.shadow.needsUpdate = !dt || turn % 2 === 0;
    rim.shadow.needsUpdate = !dt || turn % 2 === 1;
    if (!open) renderer.render(scene, camera);
    return !still && (!open || smooth !== Math.min(scrollY, play));
  };

  let running = false;
  let last = 0;
  let near = true;
  let slow = 0;
  const tick = (ms) => {
    const dt = last ? Math.min((ms - last) / 1000, .05) : 1 / 60;
    // Half a second of slow frames in a row costs a little sharpness, down to a floor.
    if (last && !document.hidden) slow = ms - last > 24 && ms - last < 200 ? slow + 1 : Math.max(0, slow - 2);
    last = ms;
    if (slow > 20 && detail > .6) { slow = 0; detail *= .85; plan(); }
    if (!frame(dt) || !near) { running = false; renderer.setAnimationLoop(null); }
  };
  function wake() {
    if (running || !near) return;
    running = true;
    last = 0;
    renderer.setAnimationLoop(tick);
  }
  const swatch = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const paint = () => {
    swatch.fillStyle = getComputedStyle(root).getPropertyValue('--field').trim();
    swatch.fillRect(0, 0, 1, 1);
    const [r, g, b] = swatch.getImageData(0, 0, 1, 1).data;
    backdrop.material.uniforms.field.value.set(r / 255, g / 255, b / 255);
  };
  const measure = () => { plan(); frame(0); wake(); };

  addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    aim.x = event.clientX / innerWidth * 2 - 1;
    aim.y = event.clientY / innerHeight * 2 - 1;
    aim.at = clock;
  }, { passive: true });
  addEventListener('scroll', wake, { passive: true });
  new IntersectionObserver(([entry]) => { near = entry.isIntersecting; if (near) wake(); else frame(1); }).observe(pin);
  new ResizeObserver(measure).observe(canvas);
  new MutationObserver(() => { paint(); wake(); }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  canvas.addEventListener('webglcontextrestored', measure);
  reduceMotion.addEventListener('change', measure);
  document.fonts?.ready.then(measure);
  // Tabbing must never land on something out of sight: go back for the button, and through for the map.
  hero.querySelector('.hero-copy').addEventListener('focusin', () => { if (play > 40 && scrollY > play * .04) scrollTo({ top: 0, behavior: 'instant' }); });
  map.addEventListener('focusin', () => { if (play > 40 && scrollY < play) scrollTo({ top: play, behavior: 'instant' }); });
  paint();
  measure();
  root.classList.add('desk-ready');
  return { renderer, scene, camera, frame };
};

/* If anything is missing, the page falls back to its plain opening and the map below it. */
try {
  if (!root.classList.contains('desk')) throw new Error('no 3D here');
  start(await readModel(new URL('./assets/models/avatar.bin', import.meta.url)));
} catch (error) {
  console.warn('The desk scene is not shown:', error.message);
  root.classList.remove('desk', 'desk-ready');
  map.style.transform = '';
}
