import * as T from 'three';
import { Temporada } from '../../../shared/ui/temporada';

/**
 * Escena del login, a pantalla completa detrás del formulario:
 * - Normal: un campo de puntos verdes que ondula, como una señal de voz.
 * - Navidad: árbol de partículas con cinta, estrella y nieve, en el hueco `.nv-arbol`.
 * - Año Nuevo: el año en luces doradas, centrado en ese hueco, con fuegos al azar en toda la pantalla.
 * Sigue el tema (clase `dark` de <html>) y respeta «reducir movimiento». Copia del artifact del login por temporada.
 */
export interface EscenaLogin {
  destruye(): void;
}

type TipoArbol = 'verde' | 'oro' | 'rojo' | 'cinta2';
type TipoAnio = 'oro' | 'champan' | 'blanco';
interface Punto<K> { p: number[]; tipo: K; k: number; s: number; d: number; }
interface Zona { x0: number; x1: number; y0: number; y1: number; piso: number; maxR: number; }

// El dibujo se ajustó con los colores tal cual (sin gestión de color), como en three r128 del artifact.
T.ColorManagement.enabled = false;

const VS = `
  attribute vec3 aStart; attribute vec3 aColor; attribute float aSize; attribute float aPhase; attribute float aDelay; attribute float aTipo;
  uniform float uTime; uniform float uProg; uniform float uPx; uniform float uClaro;
  varying vec3 vColor; varying float vAlpha; varying float vTipo;
  void main() {
    float p = clamp((uProg - aDelay) / 0.7, 0.0, 1.0);
    p = 1.0 - pow(1.0 - p, 3.0);
    vec3 pos = mix(aStart, position, p);
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    float tw = 0.55 + 0.45 * sin(uTime * 2.0 + aPhase);
    // En claro: la mitad de las bolas pasan a ser luces de color, el follaje se agranda
    // para que el árbol se lea lleno, y solo titilan las luces.
    float t2 = aTipo, k = 1.0;
    if (uClaro > 0.5) {
      if (aTipo > 0.5 && aTipo < 1.5 && fract(aPhase * 7.31) > 0.45) { t2 = 2.0; k = 0.9; }
      else if (aTipo > 1.5 && aTipo < 2.5) k = 1.5;
      else if (aTipo > 0.5 && aTipo < 1.5) k = 0.85;
      else k = 1.45;
      if (abs(t2 - 2.0) > 0.5) tw = 1.0;
    }
    gl_PointSize = aSize * k * uPx * (0.75 + 0.35 * tw) * (95.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
    vColor = aColor; vAlpha = p * (0.6 + 0.4 * tw); vTipo = t2;
  }`;
const VS_NIEVE = `
  attribute float aSize; attribute float aPhase; attribute float aSpeed;
  uniform float uTime; uniform float uPx; uniform vec3 uBox;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    p.y = mod(p.y - uTime * aSpeed + uBox.y, 2.0 * uBox.y) - uBox.y;
    p.x += sin(uTime * 0.5 + aPhase) * 0.4;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = aSize * uPx * (60.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
    vAlpha = clamp(1.0 - (-mv.z - 8.0) / 18.0, 0.25, 1.0);
  }`;
const FS = `
  uniform sampler2D uTex; uniform float uOpac; uniform float uClaro;
  varying vec3 vColor; varying float vAlpha; varying float vTipo;
  void main() {
    if (uClaro < 0.5) {
      float a = texture2D(uTex, gl_PointCoord).a * vAlpha * uOpac; if (a < 0.01) discard;
      gl_FragColor = vec4(vColor, a); return;
    }
    vec2 q = gl_PointCoord * 2.0 - 1.0; float r = length(q);
    if (r > 1.0) discard;
    vec3 col = vColor; float a;
    if (vTipo > 0.5 && vTipo < 1.5) {
      vec2 e = q / 0.6; float z = sqrt(max(0.0, 1.0 - dot(e, e)));
      float luz = max(dot(normalize(vec3(e.x, -e.y, z + 0.001)), normalize(vec3(-0.5, 0.6, 0.65))), 0.0);
      col = vColor * (0.5 + 0.65 * luz) + vec3(pow(luz, 24.0) * 0.85);
      float d = smoothstep(0.62, 0.54, r);
      a = d + (1.0 - d) * exp(-r * 4.0) * 0.18;
    } else if (vTipo > 1.5 && vTipo < 2.5) {
      float core = smoothstep(0.3, 0.14, r);
      col = mix(vColor, vec3(1.0, 0.98, 0.9), core * 0.7);
      a = core + (1.0 - core) * exp(-r * 3.4) * 0.5;
    } else {
      a = (smoothstep(0.55, 0.38, r) + exp(-r * 5.0) * 0.1) * 0.85;
      if (vTipo > 2.5) a *= 0.4;
    }
    a *= vAlpha * uOpac; if (a < 0.01) discard;
    gl_FragColor = vec4(col, a);
  }`;
const FS_NIEVE = `
  uniform sampler2D uTex; uniform vec3 uColor; uniform float uOpac;
  varying float vAlpha;
  void main() { float a = texture2D(uTex, gl_PointCoord).a * vAlpha * uOpac; if (a < 0.01) discard; gl_FragColor = vec4(uColor, a); }`;

// Paletas: en claro no hay brillo aditivo, así que van más oscuras y opacas.
const PAL = {
  oscuro: { verde: ['#10b981', '#34d399', '#059669', '#6ee7b7'], oro: '#ffd46b', rojo: '#ff5c74', cinta2: '#e6fff4', nieve: '#ffffff', cinta: '#ffcf5a' },
  claro: { verde: ['#065f46', '#047857', '#0f766e', '#15803d'], oro: '#e09a0b', rojo: '#d4213a', cinta2: '#f59e0b', nieve: '#a7b4c6', cinta: '#c98a12' },
};
const PAL_A: Record<'oscuro' | 'claro', Record<TipoAnio, string>> = {
  oscuro: { oro: '#ffcf5a', champan: '#fff0c8', blanco: '#ffffff' },
  claro: { oro: '#a86a08', champan: '#c4870f', blanco: '#8c5606' },
};

function atributo(geo: T.BufferGeometry, nombre: string, datos: Float32Array, n: number): T.BufferAttribute {
  const a = new T.BufferAttribute(datos, n);
  geo.setAttribute(nombre, a);
  return a;
}

export function creaEscena(cv: HTMLCanvasElement, hueco: HTMLElement, modo: Temporada, anioNuevo: number): EscenaLogin | null {
  let renderer: T.WebGLRenderer;
  try {
    renderer = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: 'low-power' });
  } catch {
    return null;
  }
  renderer.outputColorSpace = T.LinearSRGBColorSpace;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 0.4, 16);
  const arbol = new T.Group();
  scene.add(arbol);
  const part = new T.Group();
  arbol.add(part);
  const desechables: { dispose(): void }[] = [];

  const tex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.3, 'rgba(255,255,255,.8)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    return new T.CanvasTexture(c);
  })();
  desechables.push(tex);

  const U = { uTime: { value: 0 }, uProg: { value: 0 }, uPx: { value: renderer.getPixelRatio() }, uTex: { value: tex }, uOpac: { value: 1 }, uClaro: { value: 0 } };
  const matArbol = new T.ShaderMaterial({ uniforms: U, vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, blending: T.AdditiveBlending });

  const H = 7, R = 2.7, Y0 = -3.4, TAU = Math.PI * 2;
  const pts: Punto<TipoArbol>[] = [];
  const rnd = Math.random;
  const lejos = () => [(rnd() - .5) * 18, -7 - rnd() * 5, (rnd() - .5) * 8];
  // Espiral blanca
  for (let i = 0; i < 520; i++) {
    const t = i / 520, a = t * 7 * TAU + Math.PI, r = R * (1 - t) * 1.03 + .04;
    pts.push({ p: [r * Math.cos(a), Y0 + H * t, r * Math.sin(a)], tipo: 'cinta2', k: 2, s: 1 + rnd() * .5, d: t * .8 + rnd() * .1 });
  }
  // Destellos dorados sobre la cinta
  for (let i = 0; i < 260; i++) {
    const t = rnd(), a = t * 7 * TAU, r = R * (1 - t) * 1.05 + .06;
    pts.push({ p: [r * Math.cos(a), Y0 + H * t, r * Math.sin(a)], tipo: 'oro', k: 2, s: 1.1 + rnd() * .9, d: t * .8 + .1 });
  }
  // Follaje: más denso abajo, con algunas bolas rojas y doradas
  for (let i = 0; i < 1350; i++) {
    const t = 1 - Math.sqrt(rnd()), a = rnd() * TAU, r = R * (1 - t) * (.5 + .5 * Math.sqrt(rnd()));
    const q = rnd(), tipo: TipoArbol = q < .07 ? 'rojo' : q < .12 ? 'oro' : 'verde';
    pts.push({ p: [r * Math.cos(a), Y0 + H * t + (rnd() - .5) * .15, r * Math.sin(a)], tipo, k: tipo === 'verde' ? 0 : 1, s: tipo === 'verde' ? .6 + rnd() * .9 : 1.9 + rnd() * 1.1, d: t * .8 + rnd() * .2 });
  }
  // Brillo del suelo
  for (let i = 0; i < 320; i++) {
    const a = rnd() * TAU, r = .4 + Math.sqrt(rnd()) * 3.4;
    pts.push({ p: [r * Math.cos(a), Y0 - .1, r * Math.sin(a) * .9], tipo: 'verde', k: 3, s: .5 + rnd() * .5, d: rnd() * .3 });
  }
  const N = pts.length;
  const pos = new Float32Array(N * 3), ini = new Float32Array(N * 3), col = new Float32Array(N * 3);
  const tam = new Float32Array(N), fase = new Float32Array(N), ret = new Float32Array(N), tip = new Float32Array(N);
  pts.forEach((o, i) => {
    pos.set(o.p, i * 3); ini.set(lejos(), i * 3);
    tam[i] = o.s; fase[i] = rnd() * TAU; ret[i] = o.d; tip[i] = o.k;
  });
  const gArbol = new T.BufferGeometry();
  atributo(gArbol, 'position', pos, 3);
  atributo(gArbol, 'aStart', ini, 3);
  const colArbol = atributo(gArbol, 'aColor', col, 3);
  atributo(gArbol, 'aSize', tam, 1);
  atributo(gArbol, 'aPhase', fase, 1);
  atributo(gArbol, 'aDelay', ret, 1);
  atributo(gArbol, 'aTipo', tip, 1);
  part.add(new T.Points(gArbol, matArbol));

  // Cinta dorada continua
  const curva = new T.CatmullRomCurve3(Array.from({ length: 240 }, (_, i) => {
    const t = i / 239, a = t * 7 * TAU, r = R * (1 - t) * 1.05 + .06;
    return new T.Vector3(r * Math.cos(a), Y0 + H * t, r * Math.sin(a));
  }));
  const matCinta = new T.MeshBasicMaterial({ color: PAL.oscuro.cinta, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false });
  const gCinta = new T.TubeGeometry(curva, 600, .022, 6, false);
  part.add(new T.Mesh(gCinta, matCinta));

  // Estrella
  const forma = new T.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? .2 : .48;
    if (i) forma.lineTo(r * Math.cos(a), r * Math.sin(a)); else forma.moveTo(r * Math.cos(a), r * Math.sin(a));
  }
  const matEstrella = new T.MeshBasicMaterial({ color: PAL.oscuro.oro, transparent: true, opacity: 0 });
  const estrella = new T.Mesh(new T.ExtrudeGeometry(forma, { depth: .1, bevelEnabled: true, bevelThickness: .04, bevelSize: .04, bevelSegments: 2 }), matEstrella);
  estrella.geometry.center();
  estrella.position.y = Y0 + H + .45;
  part.add(estrella);
  const matHalo = new T.SpriteMaterial({ map: tex, color: PAL.oscuro.oro, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false });
  const halo = new T.Sprite(matHalo);
  halo.scale.set(2.2, 2.2, 1); halo.position.y = estrella.position.y;
  const matBrillo = new T.SpriteMaterial({ map: tex, color: '#fde68a', transparent: true, opacity: 0, depthWrite: false });
  const brillo = new T.Sprite(matBrillo);
  brillo.scale.set(8, 10, 1); brillo.position.set(0, Y0 + H * .42, -2.5); brillo.renderOrder = -1;
  part.add(brillo);
  part.add(halo);

  // Nieve
  const NN = 560, BOX = [13, 8, 7] as const;
  const nPos = new Float32Array(NN * 3), nTam = new Float32Array(NN), nFase = new Float32Array(NN), nVel = new Float32Array(NN);
  for (let i = 0; i < NN; i++) {
    const z = (rnd() * 2 - 1) * BOX[2];
    nPos.set([(rnd() * 2 - 1) * BOX[0], (rnd() * 2 - 1) * BOX[1], z], i * 3);
    const cerca = (z + BOX[2]) / (2 * BOX[2]);
    nTam[i] = .7 + cerca * 1.3 + rnd() * .3; nFase[i] = rnd() * TAU; nVel[i] = .35 + cerca * .55 + rnd() * .15;
  }
  const gNieve = new T.BufferGeometry();
  atributo(gNieve, 'position', nPos, 3);
  atributo(gNieve, 'aSize', nTam, 1);
  atributo(gNieve, 'aPhase', nFase, 1);
  atributo(gNieve, 'aSpeed', nVel, 1);
  const UN = { uTime: U.uTime, uPx: U.uPx, uTex: U.uTex, uBox: { value: new T.Vector3(...BOX) }, uColor: { value: new T.Color('#ffffff') }, uOpac: { value: .85 } };
  const matNieve = new T.ShaderMaterial({ uniforms: UN, vertexShader: VS_NIEVE, fragmentShader: FS_NIEVE, transparent: true, depthWrite: false });
  const nieve = new T.Points(gNieve, matNieve);
  nieve.frustumCulled = false;
  scene.add(nieve);
  const texCopo = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d')!;
    g.translate(64, 64); g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineWidth = 7;
    g.shadowColor = 'rgba(255,255,255,.8)'; g.shadowBlur = 6;
    for (let i = 0; i < 6; i++) {
      g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -52);
      g.moveTo(0, -24); g.lineTo(-14, -36); g.moveTo(0, -24); g.lineTo(14, -36);
      g.moveTo(0, -40); g.lineTo(-9, -48); g.moveTo(0, -40); g.lineTo(9, -48);
      g.stroke(); g.rotate(Math.PI / 3);
    }
    return new T.CanvasTexture(c);
  })();
  desechables.push(texCopo);
  const NC = 30;
  const cPos = new Float32Array(NC * 3), cTam = new Float32Array(NC), cFase = new Float32Array(NC), cVel = new Float32Array(NC);
  for (let i = 0; i < NC; i++) {
    const z = rnd() * BOX[2];
    cPos.set([(rnd() * 2 - 1) * BOX[0], (rnd() * 2 - 1) * BOX[1], z], i * 3);
    cTam[i] = 2.6 + rnd() * 1.8; cFase[i] = rnd() * TAU; cVel[i] = .25 + rnd() * .2;
  }
  const gCopo = new T.BufferGeometry();
  atributo(gCopo, 'position', cPos, 3);
  atributo(gCopo, 'aSize', cTam, 1);
  atributo(gCopo, 'aPhase', cFase, 1);
  atributo(gCopo, 'aSpeed', cVel, 1);
  const matCopo = new T.ShaderMaterial({
    uniforms: { uTime: U.uTime, uPx: U.uPx, uBox: UN.uBox, uColor: UN.uColor, uOpac: UN.uOpac, uCopo: { value: texCopo } },
    vertexShader: VS_NIEVE.replace('varying float vAlpha;', 'varying float vAlpha; varying float vRot;').replace('vAlpha = clamp', 'vRot = aPhase + uTime * (0.25 + 0.15 * sin(aPhase)); vAlpha = clamp'),
    fragmentShader: `
      uniform sampler2D uCopo; uniform vec3 uColor; uniform float uOpac;
      varying float vAlpha; varying float vRot;
      void main() {
        vec2 c = gl_PointCoord - 0.5; float s = sin(vRot), k = cos(vRot);
        c = mat2(k, -s, s, k) * c + 0.5;
        float a = texture2D(uCopo, c).a * vAlpha * uOpac; if (a < 0.01) discard;
        gl_FragColor = vec4(uColor, a);
      }`,
    transparent: true, depthWrite: false,
  });
  const copos = new T.Points(gCopo, matCopo);
  copos.frustumCulled = false;
  scene.add(copos);

  // ---------- Año Nuevo: el año en luces doradas y fuegos artificiales ----------
  let oscuroAct = true, kFuegos = 1, colFuegos = ['#ffd46b'];
  const anio = new T.Group();
  scene.add(anio);
  const ptsA: Punto<TipoAnio>[] = [];
  let gAnio: T.BufferGeometry | null = null, colA: T.BufferAttribute | null = null, tipA: T.BufferAttribute | null = null, tamA: T.BufferAttribute | null = null;
  let ANCHO_A = 8, ALTO_A = 2.4;
  const armaAnio = () => {
    if (!vivo) return;
    const W = 1100, Hc = 320, c2 = document.createElement('canvas'); c2.width = W; c2.height = Hc;
    const g = c2.getContext('2d')!;
    g.font = '800 250px "Plus Jakarta Sans", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#fff'; g.fillText(String(anioNuevo), W / 2, Hc / 2 + 10);
    const d = g.getImageData(0, 0, W, Hc).data, muestra: [number, number][] = [];
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let y = 0; y < Hc; y += 6) for (let x = 0; x < W; x += 6) if (d[(y * W + x) * 4 + 3] > 128) {
      muestra.push([x, y]); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, k = 1 / 100;
    ANCHO_A = (x1 - x0) * k; ALTO_A = (y1 - y0) * k;
    muestra.forEach(([x, y]) => {
      const q = rnd();
      ptsA.push({ p: [(x - cx) * k + (rnd() - .5) * .05, (cy - y) * k + (rnd() - .5) * .05, (rnd() - .5) * .35],
        tipo: q < .55 ? 'oro' : q < .85 ? 'champan' : 'blanco', k: q < .3 ? 2 : 0, s: .45 + rnd() * .4, d: (x - x0) / (x1 - x0) * .7 + rnd() * .15 });
    });
    const n = ptsA.length;
    const pos2 = new Float32Array(n * 3), ini2 = new Float32Array(n * 3), tam2 = new Float32Array(n), fas2 = new Float32Array(n), ret2 = new Float32Array(n), tip2 = new Float32Array(n);
    ptsA.forEach((o, i) => { pos2.set(o.p, i * 3); ini2.set(lejos(), i * 3); tam2[i] = o.s; fas2[i] = rnd() * TAU; ret2[i] = o.d; tip2[i] = o.k; });
    gAnio = new T.BufferGeometry();
    atributo(gAnio, 'position', pos2, 3);
    atributo(gAnio, 'aStart', ini2, 3);
    colA = atributo(gAnio, 'aColor', new Float32Array(n * 3), 3);
    tamA = atributo(gAnio, 'aSize', tam2, 1);
    atributo(gAnio, 'aPhase', fas2, 1);
    atributo(gAnio, 'aDelay', ret2, 1);
    tipA = atributo(gAnio, 'aTipo', tip2, 1);
    const pA = new T.Points(gAnio, matArbol);
    pA.frustumCulled = false;
    anio.add(pA);
    tineAnio(); encaja();
  };
  function tineAnio() {
    if (!colA || !tipA || !tamA) return;
    const P = oscuroAct ? PAL_A.oscuro : PAL_A.claro, cc = new T.Color();
    const c = colA.array as Float32Array, t = tipA.array as Float32Array, s = tamA.array as Float32Array;
    ptsA.forEach((o, i) => { cc.set(P[o.tipo]); c.set([cc.r, cc.g, cc.b], i * 3); t[i] = oscuroAct ? o.k : 0; s[i] = oscuroAct ? o.s : o.s * 1.15; });
    colA.needsUpdate = tipA.needsUpdate = tamA.needsUpdate = true;
  }

  // Fuegos: cada cohete sube con su estela y estalla en chispas con estela; posiciones en CPU.
  type TipoF = 'peonia' | 'sauce' | 'palmera' | 'crepita' | 'doble';
  const TIPOS: TipoF[] = ['peonia', 'sauce', 'palmera', 'crepita', 'doble'];
  const NF = 26, PF = 110, KE = 5, NR = 8, POR = NR + 1 + PF * KE, NFP = NF * POR;
  const fPos = new Float32Array(NFP * 3), fCol = new Float32Array(NFP * 3), fAlfa = new Float32Array(NFP), fTam = new Float32Array(NFP);
  const fDir = new Float32Array(NF * PF * 3), fVel = new Float32Array(NF * PF), fFase = new Float32Array(NF * PF);
  for (let i = 0; i < NF * PF; i++) {
    const u = rnd() * 2 - 1, a = rnd() * TAU, r = Math.sqrt(1 - u * u);
    fDir.set([r * Math.cos(a), u, r * Math.sin(a)], i * 3); fVel[i] = .9 + rnd() * .12; fFase[i] = rnd() * 100;
  }
  const gFuegos = new T.BufferGeometry();
  const atrFuegos = [atributo(gFuegos, 'position', fPos, 3), atributo(gFuegos, 'aColor', fCol, 3), atributo(gFuegos, 'aAlfa', fAlfa, 1), atributo(gFuegos, 'aSize', fTam, 1)];
  const atrAlfa = atrFuegos[2];
  const matFuegos = new T.ShaderMaterial({
    uniforms: { uPx: U.uPx, uTex: U.uTex },
    vertexShader: `
      attribute vec3 aColor; attribute float aAlfa; attribute float aSize; uniform float uPx;
      varying vec3 vColor; varying float vAlpha;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * uPx * (80.0 / -mv.z); gl_Position = projectionMatrix * mv; vColor = aColor; vAlpha = aAlfa; }`,
    fragmentShader: `
      uniform sampler2D uTex; varying vec3 vColor; varying float vAlpha;
      void main() { float a = texture2D(uTex, gl_PointCoord).a * vAlpha; if (a < 0.01) discard; gl_FragColor = vec4(vColor, a); }`,
    transparent: true, depthWrite: false, blending: T.AdditiveBlending,
  });
  const fuegos = new T.Points(gFuegos, matFuegos);
  fuegos.frustumCulled = false;
  scene.add(fuegos);
  let zonaF: Zona | null = null;
  const blanco = new T.Color('#ffffff');
  const cohetes = Array.from({ length: NF }, () => ({ x0: 0, y0: 0, c: [0, 0, 0], t0: -10, r: 1, tl: .75, tipo: 'peonia' as TipoF, col: new T.Color(), col2: new T.Color() }));
  let proximo = 0, turno = 0, salva = 5;
  const lanza = (t: number, z: Zona) => {
    const e = cohetes[turno]; turno = (turno + 1) % NF;
    const ancho = z.x1 - z.x0, alto = z.y1 - z.y0, x = z.x0 + ancho * rnd();
    e.c = [x, z.y0 + alto * rnd(), (rnd() - .5) * .8];
    e.x0 = x + (rnd() - .5) * Math.min(ancho, 3) * .15; e.y0 = z.piso; e.t0 = t;
    e.tipo = TIPOS[Math.floor(rnd() * TIPOS.length)];
    // La subida dura según lo que recorre: corta en el cielo, más larga desde abajo
    e.tl = Math.min(.85, .4 + (e.c[1] - e.y0) * .12);
    const lento = e.tipo === 'sauce' || e.tipo === 'palmera';
    e.r = Math.min(ancho * .42, alto * .32, z.maxR) * (lento ? .85 + rnd() * .2 : .75 + rnd() * .3);
    if (lento) { e.col.set(colFuegos[0]); e.col2.set(colFuegos[1]); }
    else { e.col.set(colFuegos[1 + Math.floor(rnd() * (colFuegos.length - 1))]); e.col2.set(colFuegos[Math.floor(rnd() * colFuegos.length)]); }
  };
  const mueveFuegos = (t: number) => {
    if (t > proximo && zonaF) {
      lanza(t, zonaF);
      proximo = t + .12 + rnd() * .2;
      // Cada tanto una ráfaga: cuatro cohetes casi juntos
      if (t > salva) { salva = t + 9 + rnd() * 3; for (let k = 0; k < 4; k++) lanza(t + k * .12, zonaF); proximo = t + .9; }
    }
    for (let b = 0; b < NF; b++) {
      const e = cohetes[b], base = b * POR, dt = t - e.t0, db = dt - e.tl, tipo = e.tipo;
      // Subida: cabeza y estela; al estallar, la cabeza deja un destello breve
      for (let j = 0; j < NR; j++) {
        const i = base + j, s = dt - j * .035;
        if (j === 0 && db >= 0 && db < .2) {
          fPos.set(e.c, i * 3); fAlfa[i] = (1 - db / .2) * .9 * kFuegos; fTam[i] = 5 * (1 - db / .2) + .5;
          fCol.set([e.col2.r, e.col2.g, e.col2.b], i * 3); continue;
        }
        if (s < 0 || s > e.tl || dt > e.tl) { fAlfa[i] = 0; continue; }
        const q = 1 - Math.pow(1 - s / e.tl, 2.2);
        fPos[i * 3] = e.x0 + (e.c[0] - e.x0) * q + Math.sin(s * 30) * .012 * e.r;
        fPos[i * 3 + 1] = e.y0 + (e.c[1] - e.y0) * q;
        fPos[i * 3 + 2] = e.c[2];
        fAlfa[i] = (j ? .55 * (1 - j / NR) : 1) * kFuegos;
        fTam[i] = j ? .3 + .9 * (1 - j / NR) : 1.3;
        fCol.set([e.col.r, e.col.g, e.col.b], i * 3);
      }
      // Resplandor del estallido: una luz grande y tenue que se apaga en 0,35 s (solo en oscuro)
      const ih = base + NR;
      if (oscuroAct && db >= 0 && db < .35) {
        fPos.set(e.c, ih * 3); fAlfa[ih] = .22 * (1 - db / .35); fTam[ih] = 26 * e.r * (.6 + .4 * db / .35);
        fCol.set([e.col.r, e.col.g, e.col.b], ih * 3);
      } else fAlfa[ih] = 0;
      // Estallido: chispas frenadas por el aire y con caída; al final chisporrotean
      const vida = tipo === 'sauce' ? 2.8 : tipo === 'palmera' ? 2.4 : tipo === 'crepita' ? 2.3 : 1.8;
      const enVida = db >= 0 && db < vida, f = 1 - db / vida;
      const freno = tipo === 'sauce' ? 2.4 : tipo === 'palmera' ? 2 : 3.4, caida = tipo === 'sauce' ? .3 : tipo === 'palmera' ? .45 : .2;
      const paso = tipo === 'sauce' ? .07 : tipo === 'palmera' ? .08 : .045;
      // La palmera son pocas ramas gruesas
      const usadas = tipo === 'palmera' ? 26 : PF;
      for (let k = 0; k < PF; k++) {
        const d = b * PF + k;
        let v2 = fVel[d] * e.r;
        if (tipo === 'palmera') v2 = e.r * 1.05;
        else if (tipo === 'doble' && k % 2) v2 *= .5;
        const cl = tipo === 'doble' ? (k % 2 ? e.col2 : e.col) : k % 3 ? e.col : e.col2;
        for (let j = 0; j < KE; j++) {
          const i = base + NR + 1 + k * KE + j, s = db - j * paso;
          if (!enVida || s < 0 || k >= usadas) { fAlfa[i] = 0; continue; }
          const ex = (1 - Math.exp(-s * freno)) * v2, g = caida * e.r * s * s;
          fPos[i * 3] = e.c[0] + fDir[d * 3] * ex;
          fPos[i * 3 + 1] = e.c[1] + fDir[d * 3 + 1] * ex - g;
          fPos[i * 3 + 2] = e.c[2] + fDir[d * 3 + 2] * ex;
          let al = Math.min(1, db / .08) * Math.pow(f, 1.3) * (1 - j / KE), c2 = cl;
          if (tipo === 'crepita' && db > vida * .4) {
            // Crepitante: al final cada chispa parpadea en blanco, como escarcha
            al = Math.min(1, f * 1.8) * (Math.sin(t * 55 + fFase[d]) > .2 ? 1 : .08) * (j ? .3 : 1); c2 = blanco;
          } else if (db > vida * .55) al *= .55 + .45 * Math.sin(t * 40 + k * 7.1);
          fAlfa[i] = Math.max(0, al) * kFuegos;
          fTam[i] = (j ? 1 - j * (.8 / KE) : 1.25) * (.75 + .5 * f) * (tipo === 'palmera' ? 1.4 : 1);
          fCol.set([c2.r, c2.g, c2.b], i * 3);
        }
      }
    }
    atrFuegos.forEach(a => { a.needsUpdate = true; });
  };
  const apagaFuegos = () => { fAlfa.fill(0); atrAlfa.needsUpdate = true; cohetes.forEach(e => { e.t0 = -10; }); proximo = 0; };

  // ---------- Todo el año: un campo de puntos que ondula, como una señal de voz ----------
  const CX = 96, CZ = 30, oPos = new Float32Array(CX * CZ * 3);
  for (let i = 0; i < CX; i++) for (let j = 0; j < CZ; j++) oPos.set([-22 + 44 * i / (CX - 1), -3.6, -24 + 28 * j / (CZ - 1)], (i * CZ + j) * 3);
  const gOnda = new T.BufferGeometry();
  atributo(gOnda, 'position', oPos, 3);
  const UO = { uTime: U.uTime, uPx: U.uPx, uColor: { value: new T.Color('#10b981') }, uOpac: { value: .5 } };
  const matOnda = new T.ShaderMaterial({
    uniforms: UO,
    vertexShader: `
      uniform float uTime; uniform float uPx; varying float vAlpha;
      void main() {
        vec3 p = position; float t = uTime;
        float h = 0.8 * sin(p.x * 0.28 + t * 0.9) + 0.45 * sin(p.z * 0.4 - t * 0.7) + 0.2 * sin((p.x + p.z) * 0.7 + t * 1.4);
        // Un pulso recorre el campo de izquierda a derecha cada 12 s, como una voz que pasa por la línea
        float pulso = exp(-pow((p.x - (mod(t * 5.0, 60.0) - 30.0)) / 2.6, 2.0));
        p.y += h + pulso * 0.55;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = max(1.4, uPx * 4.2 * (1.0 + pulso * 0.6) * (12.0 / -mv.z));
        gl_Position = projectionMatrix * mv;
        float lejos = clamp((-mv.z - 14.0) / 34.0, 0.0, 1.0);
        float borde = smoothstep(22.0, 12.0, abs(p.x));
        vAlpha = (1.0 - lejos) * borde * min(1.0, 0.45 + 0.55 * smoothstep(-1.0, 1.2, h) + pulso * 0.6);
      }`,
    fragmentShader: `
      uniform vec3 uColor; uniform float uOpac; varying float vAlpha;
      void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); if (r > 1.0) discard; float a = smoothstep(1.0, 0.35, r) * vAlpha * uOpac; if (a < 0.01) discard; gl_FragColor = vec4(uColor, a); }`,
    transparent: true, depthWrite: false, blending: T.AdditiveBlending,
  });
  const onda = new T.Points(gOnda, matOnda);
  onda.frustumCulled = false;
  scene.add(onda);

  const colorNieve = () => {
    const P = oscuroAct ? PAL.oscuro : PAL.claro;
    UN.uColor.value.set(P.nieve); UN.uOpac.value = oscuroAct ? .85 : .55;
  };

  // Colores según el tema
  const c = new T.Color();
  let kHalo = 1;
  const ponTema = (oscuro: boolean) => {
    const P = oscuro ? PAL.oscuro : PAL.claro;
    pts.forEach((o, i) => {
      c.set(o.tipo === 'verde' ? P.verde[i % 4] : P[o.tipo]);
      col.set([c.r, c.g, c.b], i * 3);
    });
    colArbol.needsUpdate = true;
    const mezcla = oscuro ? T.AdditiveBlending : T.NormalBlending;
    [matArbol, matCinta, matHalo].forEach(m => { m.blending = mezcla; m.needsUpdate = true; });
    U.uOpac.value = 1; U.uClaro.value = oscuro ? 0 : 1;
    kHalo = oscuro ? 1 : .45; brillo.visible = !oscuro;
    matCinta.color.set(P.cinta); matEstrella.color.set(P.oro); matHalo.color.set(P.oro);
    oscuroAct = oscuro; colorNieve(); tineAnio();
    [matFuegos, matOnda].forEach(m => { m.blending = mezcla; m.needsUpdate = true; });
    kFuegos = oscuro ? 1 : .9;
    colFuegos = oscuro ? ['#ffd46b', '#fff0c8', '#ff7a93', '#34d399', '#8fb4ff'] : ['#d99a14', '#c2410c', '#e11d48', '#059669', '#2563eb'];
    UO.uColor.value.set(oscuro ? '#10b981' : '#047857'); UO.uOpac.value = oscuro ? .9 : .95;
    dibuja();
  };

  // Encaje: el árbol y el año ocupan el hueco .nv-arbol, que el diseño pone a la derecha del ingreso.
  const encaja = () => {
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    const hh = Math.tan(camera.fov * Math.PI / 360) * camera.position.z, hw = hh * camera.aspect;
    const rc = cv.getBoundingClientRect(), rh = hueco.getBoundingClientRect();
    const aX = (x: number) => ((x - rc.left) / w * 2 - 1) * hw, aY = (y: number) => (1 - (y - rc.top) / h * 2) * hh;
    const ancho = aX(rh.right) - aX(rh.left), alto = aY(rh.top) - aY(rh.bottom);
    const s = Math.min(1.1, ancho / (2 * R * 1.3), alto / 9.3);
    arbol.visible = modo === 'navidad' && rh.width > 0 && s > .45;
    arbol.scale.setScalar(Math.max(s, .01));
    arbol.position.set((aX(rh.left) + aX(rh.right)) / 2, (aY(rh.top) + aY(rh.bottom)) / 2 - .1 * s, 0);
    // El año al centro del hueco derecho; los fuegos estallan arriba y abajo, dentro del mismo hueco
    const sa = Math.min(1.2, ancho / (ANCHO_A * 1.12), alto / (ALTO_A * 3.4), (aX(rc.left + 460) - aX(rc.left)) / ANCHO_A);
    anio.visible = modo === 'anio' && rh.width > 0 && sa > .1;
    anio.scale.setScalar(Math.max(sa, .01));
    const yAnio = aY(rh.top + rh.height * .5);
    anio.position.set((aX(rh.left) + aX(rh.right)) / 2, yAnio, 0);
    // Año Nuevo: los fuegos estallan al azar en toda la pantalla y suben desde el borde de abajo
    fuegos.visible = modo === 'anio';
    zonaF = modo === 'anio' ? { x0: aX(rc.left + 30), x1: aX(rc.right - 30), y0: aY(rc.top + h * .82), y1: aY(rc.top + h * .06), piso: aY(rc.bottom),
      maxR: aX(rc.left + Math.min(150, h * .2)) - aX(rc.left) } : null;
    nieve.visible = copos.visible = modo === 'navidad'; onda.visible = modo === 'normal';
    dibuja();
  };

  const quietoM = matchMedia('(prefers-reduced-motion: reduce)');
  let mx = 0, my = 0, ultimo = performance.now();
  const inicio = ultimo;
  let vivo = true;
  const alMover = (e: PointerEvent) => { mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5; };
  document.addEventListener('pointermove', alMover);
  const paso = (t: number) => {
    const dt = Math.min(.05, (t - ultimo) / 1000); ultimo = t;
    U.uTime.value += dt;
    const prog = Math.min(1.8, (t - inicio) / 1000 / 1.6);
    U.uProg.value = prog;
    const ap = Math.min(1, Math.max(0, (prog - 1) / .6));
    matCinta.opacity = .55 * ap; matEstrella.opacity = ap; matHalo.opacity = .65 * kHalo * ap * (.85 + .15 * Math.sin(U.uTime.value * 2)); matBrillo.opacity = .3 * ap;
    arbol.rotation.y += dt * .22;
    anio.rotation.y = Math.sin(U.uTime.value * .45) * .22;
    if (modo === 'anio' && prog > 1.1) mueveFuegos(U.uTime.value);
    estrella.rotation.y += dt * .9;
    camera.position.x += (mx * .8 - camera.position.x) * .04;
    camera.position.y += (.4 - my * .4 - camera.position.y) * .04;
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  };
  function dibuja() {
    if (!quietoM.matches) return;
    U.uProg.value = 1.8; matCinta.opacity = .55; matEstrella.opacity = 1; matHalo.opacity = .6 * kHalo; matBrillo.opacity = .3;
    apagaFuegos();
    renderer.render(scene, camera);
  }
  const arranca = () => renderer.setAnimationLoop(quietoM.matches || document.hidden ? null : paso);
  const alVisibilidad = () => { ultimo = performance.now(); arranca(); };
  const alQuieto = () => { arranca(); dibuja(); };
  document.addEventListener('visibilitychange', alVisibilidad);
  quietoM.addEventListener('change', alQuieto);
  const ro = new ResizeObserver(encaja);
  ro.observe(cv); ro.observe(hueco);
  const raiz = document.documentElement;
  let oscuroVisto = raiz.classList.contains('dark');
  const mo = new MutationObserver(() => {
    const o = raiz.classList.contains('dark');
    if (o !== oscuroVisto) { oscuroVisto = o; ponTema(o); }
  });
  mo.observe(raiz, { attributes: true, attributeFilter: ['class'] });

  colorNieve();
  ponTema(oscuroVisto);
  encaja();
  arranca();
  (document.fonts ? document.fonts.load('800 250px "Plus Jakarta Sans"') : Promise.resolve()).catch(() => undefined).then(armaAnio);

  return {
    destruye() {
      vivo = false;
      renderer.setAnimationLoop(null);
      ro.disconnect(); mo.disconnect();
      document.removeEventListener('pointermove', alMover);
      document.removeEventListener('visibilitychange', alVisibilidad);
      quietoM.removeEventListener('change', alQuieto);
      scene.traverse(o => {
        const m = o as T.Mesh;
        // La geometría de los Sprite es una sola, compartida por three: no se libera.
        if (!(o as T.Sprite).isSprite) m.geometry?.dispose();
        (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []).forEach(x => x.dispose());
      });
      desechables.forEach(d => d.dispose());
      renderer.dispose();
    },
  };
}
