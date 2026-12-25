// The 3D cast on its set. Loaded only when somebody picks this look, because three.js is the largest part of the app.
import { useEffect, useLayoutEffect, useRef } from 'react';
import {
  BufferAttribute, DirectionalLight, DoubleSide, Mesh, MeshStandardMaterial, NeutralToneMapping, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, ShadowMaterial, WebGLRenderer, type Material, type Object3D, type Texture,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Act } from './acting.ts';
import { SKY } from './face.ts';
import { loop } from './loop.ts';
import { BLUE, makeCard, makeCoach, makeGuest, makeHand, makeWaves } from './models.ts';
import type { Person } from './people.ts';

export type Show = { act: Act; height: number; /** the words stand on a dark background */ dark: boolean; /** a pink room, for the sentence you say */ warm: boolean };

/** How far away the camera is, in hundredths of the frame width. */
const AWAY = 135, NEAR = 20, FAR = 420;
/** The words and the room are drawn one after the other. The pointing hand is in both, so it can cross the edge. */
const WORDS = 1, ROOM = 2;

function theatre(host: HTMLElement, person: Person, onLost: () => void) {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' }), canvas = renderer.domElement;
  renderer.autoClear = false; renderer.shadowMap.enabled = true; renderer.toneMapping = NeutralToneMapping; renderer.toneMappingExposure = 1.02;
  host.append(canvas);
  canvas.addEventListener('webglcontextlost', onLost);

  const scene = new Scene(), camera = new PerspectiveCamera(), maker = new PMREMGenerator(renderer), light = maker.fromScene(new RoomEnvironment(), 0.03);
  scene.environment = light.texture; scene.environmentIntensity = 0.55; maker.dispose();
  const key = new DirectionalLight('#ffffff', 2.3), rim = new DirectionalLight('#a9caff', 1.2);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 5; key.shadow.bias = -0.0006; key.shadow.normalBias = 0.08;
  for (const l of [key, rim]) { l.layers.enableAll(); scene.add(l, l.target); }

  const inside = (o: Object3D, ...layers: number[]) => { o.traverse(x => { x.layers.set(layers[0]); for (const l of layers.slice(1)) x.layers.enable(l); }); scene.add(o); return o; };
  const paper = new Mesh(new PlaneGeometry(260, 260), new ShadowMaterial({ opacity: 0.24, color: '#0b1f3c' })); paper.receiveShadow = true; inside(paper, WORDS);

  // The set: a floor that bends up into a wall, as in a photo studio.
  const steps = 40, shape = new PlaneGeometry(260, 1, 1, steps), spots = shape.getAttribute('position') as BufferAttribute, bend = 13, back = -19;
  for (let i = 0; i < spots.count; i++) {
    const s = Math.floor(i / 2) / steps, turn = Math.min(1, Math.max(0, (s - 0.3) / 0.4)) * Math.PI / 2;
    const y = s < 0.3 ? 0 : s <= 0.7 ? bend * (1 - Math.cos(turn)) : bend + (s - 0.7) / 0.3 * 160, z = s < 0.3 ? 90 - (90 - back - bend) * (s / 0.3) : back + bend * (1 - Math.sin(turn));
    spots.setXYZ(i, spots.getX(i), y, z);
  }
  shape.computeVertexNormals();
  const paint = new MeshStandardMaterial({ color: '#dbe8ff', roughness: 0.95, side: DoubleSide }), set = new Mesh(shape, paint); set.receiveShadow = true; inside(set, ROOM);

  const coach = makeCoach(), guest = makeGuest(person), card = makeCard(), waves = makeWaves(), left = makeHand(BLUE, SKY), right = makeHand(BLUE, SKY);
  for (const o of [coach.root, guest.root, card.root, right.root]) inside(o, ROOM);
  for (const o of [left.root, waves.root]) inside(o, WORDS, ROOM);

  let width = 0, tall = 0;
  return {
    draw({ act, height, dark, warm }: Show) {
      const w = host.clientWidth, h = host.clientHeight, ratio = Math.min(2, devicePixelRatio), { room, coach: c, hands: [l, r] } = act, u = c.size;
      if (!w || !h) return;
      if (w !== width || h !== tall || ratio !== renderer.getPixelRatio()) { width = w; tall = h; renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); }

      // The camera stands in front of the coach. The frame around it is moved instead, so nobody near the edge looks stretched.
      const eye = { x: room.x + room.width / 2, y: -c.y + 7 * u }, k = NEAR / AWAY;
      camera.position.set(eye.x, eye.y, AWAY);
      camera.projectionMatrix.makePerspective(-eye.x * k, (100 - eye.x) * k, -eye.y * k, (-height - eye.y) * k, NEAR, FAR); camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      /** Closer to the camera, and still at the same place in the frame. */
      const put = (o: Object3D, x: number, y: number, z: number, size: number) => { const s = (AWAY - z) / AWAY; o.position.set(eye.x + (x - eye.x) * s, eye.y + (-y - eye.y) * s, z); o.scale.setScalar(size * s); };

      const middle = { x: 50, y: -height / 2 }, reach = Math.max(58, height * 0.6), eyes = key.shadow.camera;
      key.target.position.set(middle.x, middle.y, 0); key.position.set(middle.x - 38, middle.y + 62, 88); rim.target.position.copy(key.target.position); rim.position.set(middle.x + 55, middle.y + 35, -45);
      if (eyes.right !== reach) { eyes.left = eyes.bottom = -reach; eyes.right = eyes.top = reach; eyes.near = 10; eyes.far = 260; eyes.updateProjectionMatrix(); }

      set.position.set(eye.x, act.guest ? -height - 14 : -(c.y + 33.5 * u), 0); paint.color.set(warm ? '#ffdde0' : '#d6e6ff');
      coach.pose(c);
      guest.root.visible = !!act.guest;
      if (act.guest) guest.pose(act.guest);

      const pointing = l.shape === 'point';
      left.pose(l.shape, l.turn); left.tint(dark && pointing ? '#4f95ff' : BLUE, dark && pointing ? '#dfecff' : SKY); put(left.root, l.x, l.y, pointing ? 3.2 : 7 * u, u);
      if (pointing) left.root.rotation.set(0.12, -0.16, left.root.rotation.z);
      else left.root.rotation.set(-0.15, 0.3, left.root.rotation.z);
      right.pose(r.shape, r.turn); put(right.root, r.x, r.y, r.shape === 'hold' ? 7 : 7 * u, u); right.root.scale.x *= -1;
      right.root.rotation.set(-0.15, -0.2, right.root.rotation.z);

      card.root.visible = !!act.card;
      if (act.card) { const { x, y, size, picture, flip, show } = act.card, half = flip < 0.5 ? flip : flip - 1; card.show(picture); put(card.root, x, y, 7, size / 24 * show); card.root.rotation.set(-0.06, half * Math.PI + (flip === 1 ? c.face.look.x * 0.12 - 0.16 : 0), -4 * Math.PI / 180); }
      waves.root.visible = c.listening > 0.02;
      if (waves.root.visible) { put(waves.root, l.x - 5 * u, l.y - 1.5 * u, 6, u * c.listening); waves.tint(act.waves); }

      renderer.setScissorTest(false); renderer.clear(); renderer.setScissorTest(true);
      const px = w / 100, edge = room.x ? Math.round(room.x * px) : Math.round(room.height * px);
      if (room.x) renderer.setScissor(0, 0, edge, h); else renderer.setScissor(0, 0, w, h - edge);
      camera.layers.set(WORDS); renderer.render(scene, camera);
      if (room.x) renderer.setScissor(edge, 0, w - edge, h); else renderer.setScissor(0, h - edge, w, edge);
      camera.layers.set(ROOM); renderer.render(scene, camera);
    },
    close() {
      canvas.removeEventListener('webglcontextlost', onLost);
      scene.traverse(o => { if (o instanceof Mesh) { o.geometry.dispose(); for (const m of [o.material].flat() as (Material & { map?: Texture | null })[]) { m.map?.dispose(); m.dispose(); } } });
      light.dispose(); renderer.dispose(); renderer.forceContextLoss(); canvas.remove();
    },
  };
}

/** `live` reads the newest moment by itself, once for every picture on the screen. Without it, every render is drawn once. */
export function Theatre({ show, live, person, onLost }: { show: () => Show; live: boolean; person: Person; onLost: () => void }) {
  const host = useRef<HTMLDivElement>(null), stage = useRef<ReturnType<typeof theatre> | null>(null), newest = useRef(show);
  newest.current = show;
  useLayoutEffect(() => {
    try { stage.current = theatre(host.current!, person, onLost); } catch { onLost(); return; } // no WebGL on this computer
    return () => { stage.current?.close(); stage.current = null; };
  }, [person]);
  useLayoutEffect(() => { if (!live) stage.current?.draw(show()); });
  useEffect(() => (live ? loop(() => stage.current?.draw(newest.current())) : undefined), [live]);
  return <div className="cast" ref={host} aria-hidden="true" />;
}
