// The 3D cast. Everybody is built from a few soft shapes, so there are no model files to download or to credit.
// Sizes are the same as in the cartoon. Up is up here, so every height has the opposite sign.
import {
  BoxGeometry, BufferAttribute, CanvasTexture, CapsuleGeometry, CubicBezierCurve, CubicBezierCurve3, CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  PlaneGeometry, QuadraticBezierCurve3, Shape, SphereGeometry, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector2, Vector3, type BufferGeometry, type Material, type MeshPhysicalMaterialParameters, type Object3D,
} from 'three';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Picture } from '../../shared/pictures.ts';
import type { Face } from './acting.ts';
import { ART, TONES } from './art.ts';
import { screenFace } from './face.ts';
import type { Person } from './people.ts';

const INK = '#12201d';
/** Light makes colours brighter, so this is a little darker than the blue of the page. */
export const BLUE = '#1b48c6';
const vinyl = (color: string, more: MeshPhysicalMaterialParameters = {}) => new MeshPhysicalMaterial({ color, roughness: 0.46, clearcoat: 0.35, clearcoatRoughness: 0.35, ...more });

/** The same, but a little darker, because the light is strong on large soft shapes. */
const cloth = (color: string, more: MeshPhysicalMaterialParameters) => { const m = vinyl(color, more); m.color.multiplyScalar(0.7); return m; };

/* ---------- soft shapes ---------- */

const smooth = (from: number, to: number, v: number) => { const x = Math.min(1, Math.max(0, (v - from) / (to - from))); return x * x * (3 - 2 * x); };
const power = (v: number, n: number) => Math.sign(v) * Math.abs(v) ** n;

/** A soft box. `edge` is how square it looks from the front and `side` how square from above: 2 is round, 8 is almost a box. */
function puff(w: number, h: number, d: number, edge = 3, side = edge, fine = 14, mould?: (at: Vector3, out: Vector3) => void): BufferGeometry {
  const g = new BoxGeometry(2, 2, 2, fine, fine, fine), spots = g.getAttribute('position') as BufferAttribute, normals = g.getAttribute('normal') as BufferAttribute, v = new Vector3(), out = new Vector3();
  for (let i = 0; i < spots.count; i++) {
    v.set(...[spots.getX(i), spots.getY(i), spots.getZ(i)].map(x => Math.tan(x * Math.PI / 4)) as [number, number, number]).normalize();
    const flat = Math.abs(v.x) ** edge + Math.abs(v.y) ** edge;
    v.multiplyScalar((flat ** (side / edge) + Math.abs(v.z) ** side) ** (-1 / side));
    const level = Math.abs(v.x) ** edge + Math.abs(v.y) ** edge, lean = level > 1e-9 ? level ** (side / edge - 1) : 0;
    out.set(lean * power(v.x, edge - 1) / w, lean * power(v.y, edge - 1) / h, power(v.z, side - 1) / d).normalize();
    v.set(v.x * w / 2, v.y * h / 2, v.z * d / 2);
    mould?.(v, out);
    spots.setXYZ(i, v.x, v.y, v.z); normals.setXYZ(i, out.x, out.y, out.z);
  }
  if (!mould) return g;
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  const whole = mergeVertices(g, 1e-3); whole.computeVertexNormals(); g.dispose();
  return whole;
}

function add(to: Object3D, shape: BufferGeometry, material: Material, x = 0, y = 0, z = 0) {
  const mesh = new Mesh(shape, material);
  mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true; to.add(mesh);
  return mesh;
}
const UP = new Vector3(0, 1, 0);
/** A finger or a stick with round ends. */
function limb(to: Object3D, a: [number, number, number], b: [number, number, number], r: number, material: Material) {
  const from = new Vector3(...a), way = new Vector3(...b).sub(from), mesh = add(to, new CapsuleGeometry(r, way.length(), 8, 18), material);
  mesh.position.copy(from).addScaledVector(way, 0.5); mesh.quaternion.setFromUnitVectors(UP, way.normalize());
  return mesh;
}
const roundedRect = (w: number, h: number, r: number) => { const s = new Shape(), x = w / 2, y = h / 2; s.moveTo(-x + r, -y).lineTo(x - r, -y).quadraticCurveTo(x, -y, x, -y + r).lineTo(x, y - r).quadraticCurveTo(x, y, x - r, y).lineTo(-x + r, y).quadraticCurveTo(-x, y, -x, y - r).lineTo(-x, -y + r).quadraticCurveTo(-x, -y, -x + r, -y); return s; };

/* ---------- the coach ---------- */

/** The belly, from the top to the bottom: distance from the middle, height. */
const BELLY = [new CubicBezierCurve(new Vector2(3, -9), new Vector2(10, -9), new Vector2(12.6, -14), new Vector2(12, -20)), new CubicBezierCurve(new Vector2(12, -20), new Vector2(11.4, -26.5), new Vector2(7, -30.8), new Vector2(0, -30.8))]
  .flatMap((c, i) => c.getPoints(28).slice(i));
const bellyAt = (y: number) => BELLY.reduce((a, b) => (Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a)).x;

/** A light on the belly. It follows the curve and can grow to the right. */
function belt(to: Object3D, y: number, material: Material) {
  const r = 1.35, g = new CapsuleGeometry(r, 1, 10, 24, 10).rotateZ(-Math.PI / 2), pill = (g.getAttribute('position') as BufferAttribute).clone(), curve = bellyAt(y) - 0.35, mesh = add(to, g, material, 0, y, 0);
  mesh.castShadow = false;
  return (from: number, long: number) => {
    const spots = g.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < pill.count; i++) {
      const x = pill.getX(i), middle = Math.min(0.5, Math.max(-0.5, x)), turn = (from + r + (middle + 0.5) * (long - 2 * r) + x - middle) / curve, out = curve + pill.getZ(i) * 0.75;
      spots.setXYZ(i, Math.sin(turn) * out, pill.getY(i), Math.cos(turn) * out);
    }
    spots.needsUpdate = true;
  };
}

const PIXELS = 44;
/** The face is drawn on a small canvas that becomes the picture on the coach's screen. */
function faceScreen() {
  const canvas = document.createElement('canvas'), w = 16.4, h = 11.6;
  canvas.width = w * PIXELS; canvas.height = h * PIXELS;
  const pen = canvas.getContext('2d')!, texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace; texture.anisotropy = 4;
  let last = '';
  return {
    w, h, texture,
    draw(face: Face) {
      const lines = screenFace(face), key = lines.map(l => l.d).join();
      if (key === last) return;
      last = key;
      pen.setTransform(1, 0, 0, 1, 0, 0); pen.clearRect(0, 0, canvas.width, canvas.height);
      pen.setTransform(PIXELS, 0, 0, PIXELS, canvas.width / 2, canvas.height / 2 + 0.2 * PIXELS); pen.lineCap = pen.lineJoin = 'round';
      for (const l of lines) { const p = new Path2D(l.d); if (l.fill) { pen.fillStyle = l.fill; pen.fill(p); } if (l.stroke) { pen.strokeStyle = l.stroke; pen.lineWidth = l.width!; pen.stroke(p); } }
      texture.needsUpdate = true;
    },
  };
}

export function makeCoach() {
  const root = new Group(), body = new Group(), head = new Group(), blue = vinyl(BLUE), deep = vinyl('#143896'), ink = vinyl(INK, { roughness: 0.38 }), pad = vinyl('#2f403b', { roughness: 0.8, clearcoat: 0 });
  root.add(body, head);
  add(body, new LatheGeometry([...BELLY].reverse(), 64), blue);
  const voice = belt(body, -17.35, vinyl('#f4f7ff', { emissive: '#cfdcff', emissiveIntensity: 0.45 })), ear = belt(body, -21.65, vinyl('#ff7d61', { emissive: '#ff5a38', emissiveIntensity: 0.4 }));

  head.position.y = -8; // it turns around the neck
  const at = (shape: BufferGeometry, material: Material, x: number, y: number, z: number) => add(head, shape, material, x, y + 8, z);
  at(new CylinderGeometry(3.4, 3.8, 5, 32), deep, 0, -9, 0);
  at(puff(22.6, 18, 17.6, 3.3, 2.7, 18), blue, 0, 0.2, 0);
  const glass = { w: 18.8, h: 13.2, d: 7, edge: 3.8, side: 2.4, z: 6.7 };
  at(puff(glass.w, glass.h, glass.d, glass.edge, glass.side, 18), vinyl(INK, { roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08 }), 0, 0.2, glass.z);
  const face = faceScreen(), skin = new PlaneGeometry(face.w, face.h, 26, 18), spots = skin.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < spots.count; i++) {
    const level = Math.abs(spots.getX(i) / glass.w * 2) ** glass.edge + Math.abs(spots.getY(i) / glass.h * 2) ** glass.edge;
    spots.setZ(i, glass.d / 2 * Math.max(0, 1 - level ** (glass.side / glass.edge)) ** (1 / glass.side) + 0.06);
  }
  const screen = at(skin, new MeshBasicMaterial({ map: face.texture, transparent: true, toneMapped: false }), 0, 0.2, glass.z);
  screen.castShadow = screen.receiveShadow = false;

  const band = at(new TorusGeometry(12, 0.85, 14, 56, Math.PI), ink, 0, 0.6, -0.6); band.scale.set(1, 1.02, 2.1);
  for (const side of [-1, 1]) {
    at(puff(10.6, 10.6, 4.4, 2, 3, 12), ink, side * 12.4, 0.1, -0.6).rotation.y = Math.PI / 2;
    at(puff(9, 9, 2.6, 2, 2.6, 10), pad, side * 10.7, 0.1, -0.6).rotation.y = Math.PI / 2;
  }
  at(new TubeGeometry(new CubicBezierCurve3(new Vector3(-13, -3.5, 1.5), new Vector3(-13.6, -9.5, 4), new Vector3(-11, -11, 8.5), new Vector3(-6.4, -10.4, 10.4)), 32, 0.5, 10), ink, 0, 0, 0);
  limb(head, [-6.4, -2.4, 10.4], [-4.7, -2.2, 10.8], 1.15, pad);

  return {
    root,
    pose(o: { x: number; y: number; size: number; tilt: number; voice: number; listening: number; face: Face }) {
      const rad = Math.PI / 180;
      root.position.set(o.x, -o.y, 0); root.scale.setScalar(o.size);
      body.rotation.set(0, o.face.look.x * 0.16, 0); body.rotation.z = -o.tilt * 0.35 * rad;
      head.rotation.set(o.face.look.y * 0.2, o.face.look.x * 0.36, -o.tilt * rad);
      voice(-6.5, 6 + o.voice * 4); ear(-3.2, 6 + o.listening * 3);
      face.draw(o.face);
    },
  };
}

/* ---------- hands ---------- */

export function makeHand(main: string, cuffColor: string) {
  const glove = vinyl(main), cuff = vinyl(cuffColor), root = new Group(), point = new Group(), open = new Group(), hold = new Group();
  root.add(point, open, hold);

  // The finger tip is at 0, 0 and the hand is to its right.
  limb(point, [1.45, 0, 0], [9, -0.1, 0], 1.45, glove);
  add(point, puff(8.6, 7.8, 6.2, 2.8, 2.6), glove, 10, -1.1, -0.2);
  [[-1.9, 2.6], [-3.9, 2.1], [-4.6, 0.2]].forEach(([y, z], i) => limb(point, [6.6 + i * 0.5, y, z], [10.4, y, z], 1.25, glove));
  limb(point, [11.4, 1.6, 2.4], [7, 2.3, 2.2], 1.3, glove);
  add(point, puff(6.8, 6.6, 3.2, 2, 3.4), cuff, 14.4, -1.1, -0.2).rotation.y = Math.PI / 2;

  // Seen from the palm. 0, 0 is its middle.
  add(open, puff(7.6, 8.2, 3.8, 2.8, 2.2), glove, 0, -1.2, 0);
  for (const [x, y, long, turn] of [[-2.6, 1.2, 5.2, -17], [-0.9, 1.8, 6.2, -5], [0.9, 1.8, 6, 6], [2.6, 1.2, 4.9, 18]]) { const a = turn * Math.PI / 180, r = 1; limb(open, [x, y - 1, 0], [x + Math.sin(a) * (long - r), y + Math.cos(a) * (long - r), 0.7], r, glove); }
  limb(open, [2.2, -1.4, 0.6], [5.4, 1.1, 1.5], 1.1, glove);
  add(open, puff(6.4, 5, 2.8, 2, 3.4), cuff, 0, -5.8, 0).rotation.x = Math.PI / 2;

  // Fingers in front of the lower edge of a card, and the palm behind it.
  add(hold, puff(7.8, 7.4, 3.8, 2.8, 2.4), glove, 0, -2.8, -0.6);
  for (const x of [-2.9, -0.97, 0.97, 2.9]) { limb(hold, [x, -1.6, 1.4], [x, 1.9, 1.7], 0.95, glove); }
  add(hold, puff(6.4, 5, 2.8, 2, 3.4), cuff, 0, -7, -0.6).rotation.x = Math.PI / 2;

  return {
    root, tint(color: string, edge: string) { glove.color.set(color); cuff.color.set(edge); },
    pose(shape: 'open' | 'point' | 'hold', turn: number) { point.visible = shape === 'point'; open.visible = shape === 'open'; hold.visible = shape === 'hold'; root.rotation.z = -turn * Math.PI / 180; },
  };
}

/* ---------- the pictures ---------- */

export function makeCard() {
  const root = new Group(), paper = vinyl('#ffffff', { roughness: 0.6, clearcoat: 0.15 }), tones = Object.fromEntries(Object.entries(TONES).map(([k, c]) => [k, vinyl(c, { roughness: 0.75, clearcoat: 0, specularIntensity: 0.25, envMapIntensity: 0.6 })])) as Record<keyof typeof TONES, MeshPhysicalMaterial>, known = new Map<Picture, Group>();
  add(root, new ExtrudeGeometry(roundedRect(23.4, 23.4, 3.6), { depth: 0.8, bevelThickness: 0.3, bevelSize: 0.3, bevelSegments: 4, curveSegments: 12 }), paper, 0, 0, -1.1);
  const picture = (name: Picture) => {
    const found = known.get(name);
    if (found) return found;
    const group = new Group();
    ART[name].forEach(([tone, d], i) => {
      const path = new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${d}"/></svg>`).paths[0];
      for (const shape of path.toShapes()) add(group, new ExtrudeGeometry(shape, { depth: 0.55, bevelThickness: 0.22, bevelSize: 0.16, bevelOffset: -0.16, bevelSegments: 3, curveSegments: 14 }), tones[tone], 0, 0, i * 0.17);
    });
    // The drawings count down from the top left corner, so they are turned over.
    group.scale.set(0.717, -0.717, 0.9); group.position.set(-8.6, 8.6, 0.25); group.traverse(o => { o.layers.mask = root.layers.mask; }); root.add(group); known.set(name, group);
    return group;
  };
  return { root, show(name: Picture) { const now = picture(name); for (const g of known.values()) g.visible = g === now; } };
}

/** Your voice, on its way to the coach. */
export function makeWaves() {
  const root = new Group(), red = new MeshBasicMaterial({ color: '#cf341b', toneMapped: false });
  for (const [r, x] of [[4.4, 3.6], [8.2, 3.8]]) add(root, new TorusGeometry(r, 0.72, 10, 28, 1.7), red, x, 0, 0).rotation.z = Math.PI - 0.85;
  return { root, tint: (color: string) => red.color.set(color) };
}

/* ---------- the colleague ---------- */

const SKULL = { w: 15.8, h: 21.6, d: 17 };
/** The head, and on top of it everything that grows out of it: hair and beard are the same shape, pushed out where they should show. */
const skull = (fine: number, push?: (at: Vector3) => number) => puff(SKULL.w, SKULL.h, SKULL.d, 2.25, 2.2, fine, (at, out) => {
  const extra = push?.(at) ?? 0, chin = smooth(2, -11, at.y);
  at.x *= 1 - 0.2 * chin; at.z = at.z * (1 - 0.1 * chin) + 0.5 * chin;
  at.addScaledVector(out, extra);
});
const HIDDEN = -1.2;
/** Where hair starts, seen from the side: high above the face, low at the back. */
const hairline = (at: Vector3, front: number, back: number, temple = 0) => front + (back - front) * smooth(3.5, -3.5, at.z) + temple * smooth(4, 7.6, Math.abs(at.x)) * smooth(-2, 3, at.z);

const HAIR: Record<Person['cut'], (at: Vector3) => number> = {
  short: at => HIDDEN + smooth(-0.7, 1.1, at.y - hairline(at, 5.4 + at.x * 0.09, -6, -2)) * (2.5 + 1.5 * smooth(6, 11, at.y) + 0.8 * smooth(0, 7, at.z) * smooth(5, 9, at.y)),
  bun: at => HIDDEN + smooth(-0.6, 0.9, at.y - hairline(at, 6.2 - Math.abs(at.x) * 0.12, -7, -2.6)) * 2.1,
  bob: at => HIDDEN + smooth(-0.7, 1, at.y - hairline(at, 5.6 + Math.abs(at.x + 2.2) * -0.42, -10, -9)) * (3 + 1.2 * smooth(3, -8, at.y)),
  waves: at => HIDDEN + smooth(-0.7, 1, at.y - hairline(at, 5.8 + Math.abs(at.x - 2) * -0.4, -10, -9)) * (3.3 + 0.55 * Math.sin(at.y * 1.15 + at.x * 0.4) + 1.1 * smooth(3, -8, at.y)),
};

export function makeGuest(who: Person) {
  const root = new Group(), body = new Group(), head = new Group(), skin = cloth(who.skin, { roughness: 0.55, clearcoat: 0.12 }), shade = cloth(who.shade, { roughness: 0.55, clearcoat: 0.12 }), hair = vinyl(who.hair, { roughness: 0.62, clearcoat: 0.2 }), wear = cloth(who.wear, { roughness: 0.82, clearcoat: 0 }), trim = vinyl(who.trim, { roughness: 0.8, clearcoat: 0 }), ink = vinyl(INK, { roughness: 0.2, clearcoat: 1 });
  root.add(body, head);
  add(body, puff(35, 56, 18, 2.7, 2.3, 18), wear, 0, -41.5, -1);
  const collar = add(body, new TorusGeometry(5.2, 1.9, 16, 44), trim, 0, -15.2, -0.3); collar.rotation.x = Math.PI / 2 + 0.34;

  head.position.y = -9;
  const at = (shape: BufferGeometry, material: Material, x: number, y: number, z: number) => add(head, shape, material, x, y + 9, z), front = (x: number, y: number) => SKULL.d / 2 * Math.sqrt(Math.max(0, 1 - (x / SKULL.w * 2) ** 2 - ((y - 1) / SKULL.h * 2) ** 2));
  at(new CylinderGeometry(3.7, 4.3, 12, 32), skin, 0, -10, -0.8);
  at(skull(20), skin, 0, 1, 0);
  at(skull(44, HAIR[who.cut]), hair, 0, 1, 0);
  for (const side of [-1, 1]) at(puff(2.4, 4.6, 3, 2, 2, 8), who.cut === 'bob' || who.cut === 'waves' ? skin : shade, side * 7.9, -0.3, -0.6);
  if (who.cut === 'bun') { at(new SphereGeometry(4.6, 32, 24), hair, 0, 14.6, -2.4); at(new TorusGeometry(3, 0.7, 10, 28), trim, 0, 11.7, -1.8).rotation.x = Math.PI / 2; }
  if (who.cut === 'waves' || who.cut === 'bob') at(puff(19.5, who.cut === 'waves' ? 19 : 12, 9, 2.6, 2.2, 14), hair, 0, who.cut === 'waves' ? -6 : -3.4, -5);
  if (who.beard) at(skull(44, p => HIDDEN + smooth(0, 2.4, p.z + 3) * smooth(0.9, -0.9, p.y - (-3.4 + 2.4 * smooth(3.4, 7, Math.abs(p.x)))) * 2.3), hair, 0, 1, 0);

  const look = new Group(), eyes: Mesh[] = [], brows: Mesh[] = [];
  head.add(look);
  const on = (shape: BufferGeometry, material: Material, x: number, y: number, out: number) => add(look, shape, material, x, y + 9, front(x, y) + out);
  for (const side of [-1, 1]) {
    eyes.push(on(puff(1.95, 2.7, 1.3, 2, 2, 8), ink, side * 3.2, 1, 0.05));
    const z = front(3.2, 4.2) + 0.25, brow = add(look, new TubeGeometry(new QuadraticBezierCurve3(new Vector3(-1.55, -0.35, -0.2), new Vector3(0, 0.75, 0.3), new Vector3(1.55, -0.35, -0.2)), 14, 0.44, 8), who.hair === '#c9cdca' ? shade : hair, side * 3.3, 13.2, z);
    brow.rotation.z = side * -0.1; brows.push(brow);
    if (who.glasses) on(new TorusGeometry(2.7, 0.34, 10, 36), ink, side * 3.3, 0.9, 1.15);
  }
  if (who.glasses) limb(look, [-0.7, 10.2, front(0, 1) + 1], [0.7, 10.2, front(0, 1) + 1], 0.32, ink);
  on(puff(2.6, 2.9, 2.6, 2, 2, 8), shade, 0, -1.7, 0.15);
  add(look, new TubeGeometry(new QuadraticBezierCurve3(new Vector3(-2.2, 0.5, -0.55), new Vector3(0, -1.15, 0.45), new Vector3(2.2, 0.5, -0.55)), 18, 0.4, 8), vinyl(who.beard ? '#f3d9cd' : '#6b2a20'), 0, 3.6, front(0, -5.4) + (who.beard ? 1.25 : 0.1));

  // The arm: shoulder, elbow, hand. The two sticks between them are stretched to fit.
  const joints = [3.6, 3.3].map(r => add(root, new SphereGeometry(r, 24, 18), wear)), sticks = [3.45, 3.2].map(r => add(root, new CylinderGeometry(r, r, 1, 24), wear)), hand = makeHand(who.skin, who.trim), a = new Vector3(), b = new Vector3(), c = new Vector3();
  hand.root.scale.setScalar(0.92); root.add(hand.root);
  const stretch = (mesh: Mesh, from: Vector3, to: Vector3) => { const way = to.clone().sub(from); mesh.position.copy(from).addScaledVector(way, 0.5); mesh.scale.y = way.length(); mesh.quaternion.setFromUnitVectors(UP, way.normalize()); };
  return {
    root,
    pose(o: { x: number; y: number; size: number; tilt: number; raise: number; face: Face }) {
      const rad = Math.PI / 180;
      root.position.set(o.x, -o.y, -7); root.scale.setScalar(o.size);
      body.rotation.z = -o.tilt * 0.4 * rad; head.rotation.set(o.face.look.y * 0.1, o.face.look.x * 0.9, -o.tilt * rad);
      look.position.x = o.face.look.x * 0.5;
      for (const e of eyes) e.scale.y = 1 - 0.86 * o.face.blink;
      brows.forEach(x => { x.position.y = 13.2 + o.raise * 0.55; });
      a.set(-13.6, -23.5, 1.5); b.set(-20.5, -36 - 4 * (1 - o.raise), 8); c.set(-6.8 - 0.5 * o.raise, -44 + 18 * o.raise, 13);
      joints[0].position.copy(a); joints[1].position.copy(b); stretch(sticks[0], a, b); stretch(sticks[1], b, c.clone().add(new Vector3(0, -6, -1)));
      hand.root.position.copy(c); hand.pose('open', -10);
    },
  };
}
