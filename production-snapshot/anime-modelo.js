// Modelo 3D anime procedural de Oficina Zeta (sin assets externos).
// Sustituye a las funciones internas caraAnime/peloAnime/cabezaAnime/
// torsoAnime/brazoAnime/piernaAnime que vivían en oficina.js, con la
// MISMA firma y los MISMOS pivotes, para que la integración sea mínima:
//
//   // oficina.js, junto al import de anime.js:
//   import { cabezaAnime, torsoAnime, brazoAnime, piernaAnime, materialAnime }
//     from './anime-modelo.js';
//   // y borrar el bloque interno «personajes anime procedurales»
//   // (caraAnime…piernaAnime, justo antes de «// ---------- planta»).
//   // Opcional pero recomendado (sombreado toon de verdad):
//   //   const matVC = materialAnime();      // agentes
//   //   const matPersona = materialAnime(); // personas + avatar propio
//   // Sin ese cambio también funciona: el sombreado cel va horneado en
//   // el color por vértice y se lee bien con MeshStandardMaterial.
//   // Añadir 'anime-modelo.js' a sw.js (ARCHIVOS) y a
//   // cloudflare/preparar-estaticos.js para que entre en precache/dist.
//
// Pivotes (idénticos a los de antes, frente = -Z):
//   cabezaAnime(def)          origen en el centro de la cabeza (y=1.46)
//   torsoAnime(def)           coordenadas absolutas, cintura ~0.72, cuello ~1.3
//   brazoAnime(def, lado)     origen en el hombro, mano hacia -Y (~-0.62)
//   piernaAnime(def, lado, largo) origen en la cadera, pie en y=-largo
// Cada parte se fusiona en UNA malla: 6 draw calls por personaje
// (cabeza, torso, 2 brazos, 2 piernas), como antes.
import * as THREE from './lib/three.module.min.js';

export const ANIME_MODELO_VERSION = 2;

// ---------- colores ----------
const C = hex => new THREE.Color(hex);
const mezcla = (a, b, t) => C(a).lerp(C(b), t);
const oscurece = (hex, t) => mezcla(hex, '#000000', t);
const aclara = (hex, t) => mezcla(hex, '#ffffff', t);
const pielSombra = def => mezcla(def.piel, '#c97b4a', 0.35);
const peloSombra = def => oscurece(def.pelo, 0.38);
const peloBrillo = def => C(def.peloBrillo || aclara(def.pelo, 0.45).getStyle());

// Luz de referencia para el cel horneado: arriba, a la izquierda y de frente,
// para que la cara se lea aunque la luz real de la sala venga de otro lado.
const LUZ_CEL = new THREE.Vector3(-0.42, 0.72, -0.55).normalize();
function factorCel(nx, ny, nz) {
  const d = nx * LUZ_CEL.x + ny * LUZ_CEL.y + nz * LUZ_CEL.z;
  return d > 0.62 ? 1.06 : d > 0.22 ? 1.0 : d > -0.18 ? 0.92 : d > -0.58 ? 0.85 : 0.79;
}

// ---------- fusionador de piezas (1 malla por parte) ----------
// Acumula geometrías con color por vértice y las funde en una sola malla.
// Opciones por pieza: color, rx/ry/rz o quat, sx/sy/sz,
//   sombra: 0..1 contraste del cel horneado (0 = plano, ojos/brillos),
//   pinta(lx,ly,lz,nx,ny,nz): color local (degradados, brillo del pelo…)
//     puede devolver un THREE.Color (sustituye) o un número (multiplica).
export class PiezasAnime {
  constructor() { this.partes = []; }
  add(geom, x, y, z, o = {}) {
    const pos = geom.attributes.position, nor = geom.attributes.normal;
    const local = pos.array.slice(), localNor = nor ? nor.array.slice() : null;
    const quat = o.quat || new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx || 0, o.ry || 0, o.rz || 0));
    geom.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z), quat,
      new THREE.Vector3(o.sx || 1, o.sy || 1, o.sz || 1)));
    const base = C(o.color || '#ffffff');
    const sombra = o.sombra === undefined ? 0.85 : o.sombra;
    const n = pos.count, arr = new Float32Array(n * 3), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      let col = base;
      if (o.pinta) {
        const r = o.pinta(local[i * 3], local[i * 3 + 1], local[i * 3 + 2],
          localNor ? localNor[i * 3] : 0, localNor ? localNor[i * 3 + 1] : 1, localNor ? localNor[i * 3 + 2] : 0);
        if (r !== null && r !== undefined) col = typeof r === 'number' ? base.clone().multiplyScalar(r) : r;
      }
      if (sombra > 0 && nor) {
        v.set(nor.getX(i), nor.getY(i), nor.getZ(i)).normalize();
        const f = 1 + (factorCel(v.x, v.y, v.z) - 1) * sombra;
        if (f !== 1) col = col.clone().multiplyScalar(f);
      }
      arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b;
    }
    geom.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    this.partes.push(geom); return this;
  }
  caja(w, h, d, x, y, z, o) { return this.add(new THREE.BoxGeometry(w, h, d), x, y, z, o); }
  cil(r1, r2, h, x, y, z, o = {}) { return this.add(new THREE.CylinderGeometry(r1, r2, h, o.seg || 12, 1, !!o.abierto), x, y, z, o); }
  esf(r, x, y, z, o = {}) { return this.add(new THREE.SphereGeometry(r, o.seg || 11, o.segY || 8), x, y, z, o); }
  cono(r, h, x, y, z, o = {}) { return this.add(new THREE.ConeGeometry(r, h, o.seg || 12, 1, !!o.abierto), x, y, z, o); }
  capsula(r, largo, x, y, z, o = {}) { return this.add(new THREE.CapsuleGeometry(r, largo, 3, o.seg || 9), x, y, z, o); }
  aro(r, tubo, x, y, z, o = {}) { return this.add(new THREE.TorusGeometry(r, tubo, 6, o.seg || 18, o.arco || Math.PI * 2), x, y, z, o); }
  // Perfil de revolución [[radio, y], …] de abajo arriba: cabeza, torso, limbs.
  torno(perfil, x, y, z, o = {}) {
    const pts = perfil.map(([r, py]) => new THREE.Vector2(Math.max(r, 0.001), py));
    return this.add(new THREE.LatheGeometry(pts, o.seg || 16), x, y, z, o);
  }
  // Superficie por rejilla de filas de puntos [x,y,z] (capas, paneles de
  // chaqueta, colas, cuadros del haori). Doble cara, color por celda
  // opcional con o.colorCelda(i, j) para patrones sin interpolación.
  superficie(filas, o = {}) {
    const pos = [], nor = [], col = [], idx = [];
    const base = C(o.color || '#ffffff'), sombra = o.sombra === undefined ? 0.85 : o.sombra;
    let vi = 0;
    for (let j = 0; j < filas.length - 1; j++) {
      for (let i = 0; i < filas[j].length - 1; i++) {
        const a = filas[j][i], b = filas[j][i + 1], c2 = filas[j + 1][i], d = filas[j + 1][i + 1];
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        const vx = c2[0] - a[0], vy = c2[1] - a[1], vz = c2[2] - a[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        let cc = o.colorCelda ? C(o.colorCelda(i, j)) : base;
        if (sombra > 0) cc = cc.clone().multiplyScalar(1 + (factorCel(nx, ny, nz) - 1) * sombra);
        for (const [p, s] of [[a, 1], [b, 1], [c2, 1], [d, 1], [a, -1], [b, -1], [c2, -1], [d, -1]]) {
          pos.push(p[0], p[1], p[2]); nor.push(nx * s, ny * s, nz * s);
          const cfin = s < 0 ? cc.clone().multiplyScalar(0.88) : cc;
          col.push(cfin.r, cfin.g, cfin.b);
        }
        idx.push(vi, vi + 2, vi + 1, vi + 1, vi + 2, vi + 3,
                 vi + 4, vi + 5, vi + 6, vi + 5, vi + 7, vi + 6);
        vi += 8;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
    g.setIndex(idx);
    // ya trae color por vértice: entra directo en la lista de partes
    this.partes.push(g); return this;
  }
  construir(material, sombras) {
    let vTotal = 0, iTotal = 0;
    for (const g of this.partes) { vTotal += g.attributes.position.count; iTotal += g.index ? g.index.count : g.attributes.position.count; }
    const pos = new Float32Array(vTotal * 3), nor = new Float32Array(vTotal * 3),
      col = new Float32Array(vTotal * 3), uv = new Float32Array(vTotal * 2);
    const idx = new Uint32Array(iTotal); let vo = 0, io = 0;
    for (const g of this.partes) {
      const n = g.attributes.position.count;
      pos.set(g.attributes.position.array, vo * 3);
      nor.set(g.attributes.normal.array, vo * 3);
      col.set(g.attributes.color.array, vo * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, vo * 2);
      if (g.index) { for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.array[i] + vo; }
      else for (let i = 0; i < n; i++) idx[io++] = i + vo;
      vo += n; g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const mesh = new THREE.Mesh(geo, material || materialAnime());
    if (sombras) { mesh.castShadow = true; mesh.receiveShadow = true; }
    return mesh;
  }
}

// Material toon compartido (gradiente de 4 bandas). Una sola instancia:
// no hay que disponerla al quitar personas (solo su geometría).
let _materialAnime = null;
export function materialAnime() {
  if (_materialAnime) return _materialAnime;
  const grad = new THREE.DataTexture(new Uint8Array([110, 165, 215, 255]), 4, 1, THREE.RedFormat);
  grad.minFilter = grad.magFilter = THREE.NearestFilter;
  grad.needsUpdate = true;
  _materialAnime = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: grad });
  return _materialAnime;
}

// ---------- primitivas con volumen ----------
// Mechón: cono curvo y aplanado con banda de brillo anime (base oscura,
// brillo a media altura por la cara frontal, punta oscura o de otro color).
// origen = base del mechón, dir = hacia dónde apunta la punta.
function mechon(c, origen, dir, largo, ancho, o = {}) {
  const geom = new THREE.ConeGeometry(ancho, largo, 5, 2);
  const p = geom.attributes.position, curva = o.curva || 0, plano = o.plano === undefined ? 0.74 : o.plano;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / largo + 0.5;
    p.setZ(i, p.getZ(i) * plano + curva * t * t * largo);
    p.setX(i, p.getX(i) * 1.18);
  }
  geom.computeVertexNormals();
  const yAxis = new THREE.Vector3(...dir).normalize();
  let zAxis = new THREE.Vector3(0, 0, 1).addScaledVector(yAxis, -yAxis.z);
  if (zAxis.lengthSq() < 0.01) zAxis = new THREE.Vector3(0, 1, 0).addScaledVector(yAxis, -yAxis.y);
  zAxis.normalize();
  const xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis);
  const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));
  const centro = new THREE.Vector3(...origen).addScaledVector(yAxis, largo * 0.5 - (o.hundir === undefined ? 0.035 : o.hundir));
  const base = C(o.color), brillo = o.brillo ? C(o.brillo) : aclara(o.color, 0.5);
  const punta = o.punta ? C(o.punta) : null;
  c.add(geom, centro.x, centro.y, centro.z, {
    quat, color: o.color, sombra: o.sombra === undefined ? 0.7 : o.sombra,
    pinta: (lx, ly, lz, nx, ny, nz) => {
      const t = ly / largo + 0.5;
      let col = base.clone();
      if (t < 0.18) col.lerp(oscurece(o.color, 0.35), (0.18 - t) / 0.18 * 0.7);
      const banda = Math.exp(-Math.pow((t - 0.5) / 0.26, 2)) * Math.max(0, -nz);
      if (banda > 0.03) col.lerp(brillo, Math.min(0.85, banda * (o.brilloFuerza || 0.8)));
      if (punta && t > 0.5) col.lerp(punta, Math.min(1, (t - 0.5) / 0.45));
      else if (t > 0.88) col.multiplyScalar(0.9);
      return col;
    },
  });
}

// Falda / hakama plisado: anillos con radio ondulado y sombra alterna.
function plisado(c, cx, yArriba, yAbajo, rArriba, rAbajo, o = {}) {
  const seg = o.seg || 28, pliegues = o.pliegues || 12, filas = [];
  const anillos = [[yArriba, rArriba, 0.25], [(yArriba + yAbajo) / 2, (rArriba + rAbajo) / 2, 0.7], [yAbajo, rAbajo, 1]];
  if (o.dobladillo) anillos.push([yAbajo - 0.035, rAbajo * 1.01, 1]);
  for (let f = 0; f < anillos.length; f++) {
    const [y, r, amp] = anillos[f], fila = [];
    for (let i = 0; i <= seg; i++) {
      const th = i / seg * Math.PI * 2;
      const rr = r * (1 + 0.045 * amp * Math.cos(th * pliegues));
      fila.push([cx + Math.sin(th) * rr * (o.sx || 1), y, (o.cz || 0) + Math.cos(th) * rr * (o.sz || 0.88)]);
    }
    filas.push(fila);
  }
  c.superficie(filas, {
    color: o.color,
    colorCelda: (i, j) => {
      if (o.dobladillo && j === filas.length - 2) return o.dobladillo;
      return Math.cos(i / seg * Math.PI * 2 * pliegues) > 0 ? o.color : oscurece(o.color, 0.16).getStyle();
    },
  });
}

// Lazo (Sailor Moon, Nezuko en la espalda del obi, cuerda de Sasuke).
function lazo(c, x, y, z, escala, color, o = {}) {
  for (const lado of [-1, 1]) {
    c.esf(0.062 * escala, x + lado * 0.085 * escala, y + 0.018 * escala, z, {
      color, seg: 12, sx: 1.45, sy: 0.78, sz: 0.5, rz: lado * 0.38, ry: lado * (o.atras ? -0.3 : 0.3) });
    if (o.colas) c.caja(0.055 * escala, 0.17 * escala, 0.018, x + lado * 0.055 * escala, y - 0.11 * escala, z + (o.atras ? 0.02 : -0.01),
      { color: oscurece(color, 0.12).getStyle(), rz: lado * 0.28 });
  }
  c.esf(0.042 * escala, x, y, z + (o.atras ? 0.015 : -0.015), { color: aclara(color, 0.12).getStyle(), seg: 10, sz: 0.75 });
}

// Katana envainada: vaina, guarda y mango con rombos. dir = hacia el mango.
function katana(c, pos, dir, o = {}) {
  const d = new THREE.Vector3(...dir).normalize();
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
  const en = t => [pos[0] + d.x * t, pos[1] + d.y * t, pos[2] + d.z * t];
  const largo = o.largo || 0.62;
  let p = en(-largo / 2);
  c.cil(0.021, 0.016, largo, p[0], p[1], p[2], { color: o.vaina || '#1f2937', seg: 9, quat });
  p = en(-largo - 0.012);
  c.esf(0.02, p[0], p[1], p[2], { color: o.metal || '#c8a24a', seg: 8 });
  p = en(0.012);
  c.cil(0.045, 0.045, 0.014, p[0], p[1], p[2], { color: o.metal || '#c8a24a', seg: 12, quat });
  p = en(0.1);
  c.cil(0.019, 0.019, 0.17, p[0], p[1], p[2], { color: o.mango || '#26221f', seg: 9, quat });
  for (const t of [0.045, 0.1, 0.155]) {
    p = en(t);
    c.aro(0.02, 0.006, p[0], p[1], p[2], { color: o.cordon || '#7c2d12', seg: 10, quat: quat.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0))) });
  }
  p = en(0.19);
  c.cil(0.021, 0.021, 0.02, p[0], p[1], p[2], { color: o.metal || '#c8a24a', seg: 9, quat });
}

// Emblema circular plano (parche del gi, logo de chaqueta, broche…).
function emblema(c, x, y, z, r, colorFondo, colorSimbolo, atras) {
  const s = atras ? 1 : -1;
  c.cil(r, r, 0.016, x, y, z, { color: colorFondo, seg: 18, rx: Math.PI / 2, sombra: 0.35 });
  c.aro(r * 0.62, r * 0.13, x, y, z + s * 0.011, { color: colorSimbolo, seg: 18, sombra: 0.2 });
  c.esf(r * 0.3, x, y, z + s * 0.012, { color: colorSimbolo, seg: 10, sz: 0.35, sombra: 0.2 });
}

// ---------- cara anime ----------
// Ojos grandes con blanco almendrado, iris con degradado, pupila, doble
// brillo, pestaña superior con rabillo, línea de párpado, cejas según
// expresión, nariz mínima con sombra, boca según expresión y mejillas.
function caraAnime(c, def) {
  const tam = def.ojosTam || 1;
  const caido = def.expresion === 'duro' || def.expresion === 'serio' ? 0.5
    : def.expresion === 'sereno' ? 0.22 : 0;
  const irisClaro = aclara(def.ojos, 0.32), irisOscuro = oscurece(def.ojos, 0.3);
  const pestana = def.nombre === 'Hinata' ? '#4a3a5e' : '#241a16';
  for (const lado of [-1, 1]) {
    const x = 0.076 * lado, y = -0.008, ry = lado * 0.22;
    const ojoCerrado = def.nombre === 'Zoro' && lado < 0; // cicatriz: no abre ese ojo
    if (ojoCerrado) { // párpado cerrado, línea recta bajo la cicatriz
      c.aro(0.036, 0.008, x, y + 0.012, -0.176, { color: pestana, seg: 14, arco: Math.PI * 0.82, rz: Math.PI * 1.09, sy: 0.62, ry, sombra: 0.15 });
      c.esf(0.038, x, y + 0.018, -0.162, { color: mezcla(def.piel, '#d98a6a', 0.28).getStyle(), seg: 11, sx: 0.85, sy: 0.72, sz: 0.3, ry, sombra: 0.2 });
    } else if (def.extra !== 'venda-ojos') {
      // blanco almendrado + iris degradado + pupila + brillos
      c.esf(0.05, x, y, -0.158, { color: '#ffffff', seg: 11, segY: 8, sx: 0.72, sy: 1.32 * tam, sz: 0.34, ry, sombra: 0.12 });
      c.esf(0.037, x, y - 0.002, -0.172, {
        color: def.ojos, seg: 11, segY: 8, sx: 0.82, sy: 1.38 * tam, sz: 0.3, ry, sombra: 0,
        pinta: (lx, ly) => irisOscuro.clone().lerp(irisClaro, Math.min(1, Math.max(0, 0.5 - ly / 0.075))),
      });
      const pupila = def.nombre === 'Hinata' ? '#8b7fc7' : '#120d0b';
      c.esf(0.0165, x, y - 0.002, -0.181, { color: pupila, seg: 10, sx: 0.8, sy: 1.3 * tam, sz: 0.3, ry, sombra: 0 });
      c.esf(0.0105, x - 0.011, y + 0.021 * tam, -0.188, { color: '#ffffff', seg: 8, sz: 0.4, sombra: 0 });
      c.esf(0.0055, x + 0.012, y - 0.02 * tam, -0.187, { color: '#ffffff', seg: 8, sz: 0.4, sombra: 0 });
      // pestaña superior gruesa con rabillo exterior + línea de párpado
      const yPest = y + 0.058 * tam - caido * 0.016;
      c.aro(0.037, 0.009, x, yPest - 0.034, -0.176, { color: pestana, seg: 14, arco: Math.PI * 0.78, rz: Math.PI * 0.11, sy: 1.02 * tam, ry, sombra: 0.15 });
      c.caja(0.038, 0.011, 0.012, x + lado * 0.038, yPest - 0.012, -0.168, { color: pestana, rz: lado * 0.6, ry, sombra: 0.15 });
      if (caido === 0) // línea de párpado solo en expresiones abiertas
        c.aro(0.042, 0.0035, x, y + 0.04 * tam, -0.168, { color: mezcla(def.piel, '#b06a4a', 0.45).getStyle(), seg: 12, arco: Math.PI * 0.62, rz: Math.PI * 0.19, sy: 1.0 * tam, ry, sombra: 0.2 });
    }
    // ceja en dos tramos, ángulo según expresión
    const cejaCol = def.pelo === '#f8fafc' || def.pelo === '#e5e7eb' ? '#8a94a6' : oscurece(def.pelo, 0.15).getStyle();
    const inclinacion = def.expresion === 'duro' ? -0.42 : def.expresion === 'serio' ? -0.22
      : def.expresion === 'timido' ? 0.3 : 0.12;
    const yCeja = 0.098 + (def.expresion === 'alegre' ? 0.012 : 0);
    const cejaGruesa = ['Vegeta', 'Ichigo', 'Zoro', 'Goku'].includes(def.nombre);
    mechon(c, [x - lado * 0.042, yCeja + inclinacion * -0.03, -0.172], [lado * 0.94, inclinacion * 0.55 + 0.18, -0.12],
      0.086, cejaGruesa ? 0.016 : 0.011, { color: cejaCol, plano: 0.5, hundir: 0.005, sombra: 0.3 });
    // mejilla sonrosada suave, pegada a la curvatura
    c.esf(0.03, lado * 0.105, -0.098, -0.158, {
      color: mezcla(def.piel, '#f28bb4', def.femenino ? 0.32 : 0.16).getStyle(),
      seg: 12, sx: 1.15, sy: 0.5, sz: 0.22, ry: lado * 0.5, sombra: 0.2,
    });
    if (def.bigotes) for (let i = 0; i < 3; i++)
      c.caja(0.062, 0.0075, 0.008, lado * 0.138, -0.032 - i * 0.027, -0.15,
        { color: '#8a6a4a', rz: lado * (0.14 - i * 0.13), ry: lado * 0.5, sombra: 0.3 });
    if (def.ojeras) {
      c.esf(0.04, x, y - 0.06, -0.164, { color: mezcla(def.piel, '#8a7a8e', 0.5).getStyle(), seg: 12, sx: 0.95, sy: 0.4, sz: 0.28, ry, sombra: 0.2 });
    }
    if (def.pecas) for (const [dx, dy] of [[-0.02, -0.055], [0.005, -0.065], [0.03, -0.052], [-0.04, -0.07]])
      c.esf(0.006, x + lado * dx - 0.01, dy, -0.176, { color: '#b06a4a', seg: 6, sz: 0.4, sombra: 0.2 });
  }
  // nariz: sombra pequeña + punta con luz
  c.esf(0.014, 0, -0.072, -0.182, { color: pielSombra(def).getStyle(), seg: 10, sx: 0.75, sy: 1.15, sz: 0.65, sombra: 0.3 });
  c.esf(0.007, -0.004, -0.062, -0.19, { color: aclara(def.piel, 0.25).getStyle(), seg: 8, sz: 0.5, sombra: 0 });
  // boca según expresión (Nezuko la lleva tapada por el bambú)
  if (!def.bambu) {
    const yB = -0.138, zB = -0.168;
    if (def.expresion === 'alegre') { // abierta: dientes + lengua (sonrisa ancha en los protagonistas)
      const anchoBoca = def.nombre === 'Luffy' ? 1.55 : def.nombre === 'Naruto' ? 1.3 : def.nombre === 'Goku' ? 1.18 : 1.05;
      c.esf(0.03, 0, yB, zB, { color: '#7c2d2d', seg: 12, sx: anchoBoca, sy: 0.82, sz: 0.4, sombra: 0.15 });
      c.caja(0.042 * anchoBoca, 0.015, 0.012, 0, yB + 0.014, zB - 0.008, { color: '#ffffff', sombra: 0.1 });
      c.esf(0.018, 0, yB - 0.013, zB - 0.007, { color: '#e56b8c', seg: 10, sx: 1.1 * anchoBoca, sy: 0.55, sz: 0.4, sombra: 0.15 });
    } else if (def.expresion === 'timido') {
      c.esf(0.013, 0, yB, zB - 0.004, { color: '#9d4a3a', seg: 10, sx: 0.9, sy: 1.05, sz: 0.4, sombra: 0.2 });
    } else if (def.nombre === 'Vegeta') { // mueca de superioridad, media sonrisa torcida
      c.aro(0.034, 0.0085, 0.014, yB + 0.016, zB - 0.008, { color: '#8a4438', seg: 14, arco: Math.PI * 0.66, rz: Math.PI * 1.16, sy: 0.66, sombra: 0.2 });
      c.esf(0.016, 0, yB - 0.012, zB + 0.002, { color: mezcla(def.piel, '#d98a6a', 0.4).getStyle(), seg: 10, sx: 1.3, sy: 0.45, sz: 0.35, sombra: 0.3 });
    } else if (def.expresion === 'duro' || def.expresion === 'serio') {
      c.caja(0.042, 0.009, 0.01, 0, yB + 0.004, zB - 0.006, { color: '#8a4438', rz: def.nombre === 'Zoro' ? 0.16 : 0, sombra: 0.25 });
      c.esf(0.016, 0, yB - 0.012, zB + 0.002, { color: mezcla(def.piel, '#d98a6a', 0.4).getStyle(), seg: 10, sx: 1.3, sy: 0.45, sz: 0.35, sombra: 0.3 });
    } else { // sonrisa serena
      c.aro(0.032, 0.0075, 0, yB + 0.016, zB - 0.004, { color: '#9d4a3a', seg: 14, arco: Math.PI * 0.85, rz: Math.PI * 1.07, sy: 0.72, sombra: 0.2 });
    }
  }
  if (def.cicatrizOjo) { // Luffy bajo el ojo / Zoro y Todoroki sobre el ojo
    const bajo = def.nombre === 'Luffy';
    c.caja(0.013, bajo ? 0.052 : 0.13, 0.01, -0.076, bajo ? -0.078 : 0.012, -0.188, { color: '#c98a68', sombra: 0.25 });
    if (bajo) c.caja(0.046, 0.013, 0.01, -0.076, -0.078, -0.188, { color: '#c98a68', sombra: 0.25 });
    if (def.nombre === 'Todoroki')
      c.esf(0.055, -0.082, 0.01, -0.158, { color: '#e8a58e', seg: 12, sx: 0.85, sy: 1.25, sz: 0.3, ry: -0.22, sombra: 0.3 });
  }
  if (def.cicatrizCruz) for (const rz of [0.55, -0.55]) // Kenshin: cruz en la mejilla izquierda
    c.caja(0.013, 0.11, 0.01, -0.128, -0.052, -0.162, { color: '#c98a68', rz, ry: -0.45, sombra: 0.25 });
  if (def.marcaFrente) { // marca de Tanjiro: llama sobre la frente
    for (const [dx, dy, r] of [[0, 0, 0.042], [-0.03, 0.025, 0.03], [0.028, 0.032, 0.026], [0.005, 0.055, 0.022]])
      c.esf(r, -0.088 + dx, 0.122 + dy, -0.166, { color: '#a63d2a', seg: 10, sz: 0.32, ry: -0.35, sombra: 0.3 });
  }
  // Firmas faciales del resto del reparto (reconocimiento de cerca).
  if (def.nombre === 'Sasuke') for (const lado of [-1, 1]) { // Sharingan / Rinnegan
    c.esf(0.034, lado * 0.076, -0.01, -0.184, { color: lado > 0 ? '#7c3aed' : '#dc2626', seg: 11, sx: 0.82, sy: 1.3, sz: 0.28, sombra: 0 });
    if (lado > 0) for (const r of [0.013, 0.023]) c.aro(r, 0.0035, lado * 0.076, -0.01, -0.195, { color: '#2e1065', seg: 14, sy: 1.3, sombra: 0 });
    else for (const [dx, dy] of [[0, 0.026], [-0.02, -0.014], [0.02, -0.014]])
      c.esf(0.007, lado * 0.076 + dx, -0.01 + dy, -0.196, { color: '#1a0505', seg: 7, sz: 0.4, sombra: 0 }); // tomoe
    c.esf(0.009, lado * 0.076, -0.01, -0.197, { color: '#120d0b', seg: 8, sz: 0.4, sombra: 0 });
  }
  if (def.nombre === 'Todoroki') for (const lado of [-1, 1]) // heterocromía: turquesa en la quemadura, gris al otro lado
    c.esf(0.03, lado * 0.076, -0.01, -0.185, { color: lado < 0 ? '#22d3ee' : '#6b7280', seg: 11, sx: 0.82, sy: 1.3, sz: 0.28, sombra: 0 });
  if (def.nombre === 'Killua') for (const lado of [-1, 1]) // pupila de gato
    c.esf(0.02, lado * 0.076, -0.01, -0.19, { color: '#0b1220', seg: 9, sx: 0.32, sy: 1.35, sz: 0.3, sombra: 0 });
  if (def.nombre === 'L') for (const lado of [-1, 1]) // ojeras marcadas + mirada muerta
    c.aro(0.04, 0.008, lado * 0.076, -0.052, -0.172, { color: '#6b5b73', seg: 14, arco: Math.PI * 0.8, rz: Math.PI * 1.1, sy: 0.75, sombra: 0.15 });
  if (def.nombre === 'Sakura') // rombo Byakugo en la frente
    c.caja(0.03, 0.03, 0.012, 0, 0.118, -0.188, { color: '#7c3aed', rz: Math.PI / 4, sombra: 0.15 });
  if (def.nombre === 'Sanji') // ceja en espiral del ojo visible
    c.aro(0.02, 0.006, 0.08, 0.108, -0.186, { color: '#a16207', seg: 16, arco: Math.PI * 1.7, rz: 0.8, sombra: 0.2 });
  if (def.nombre === 'Yuji') for (const lado of [-1, 1]) // marcas bajo los ojos
    c.caja(0.04, 0.008, 0.01, lado * 0.076, -0.078, -0.18, { color: '#7c4a3a', rz: lado * -0.35, sombra: 0.25 });
  if (def.nombre === 'Sailor Moon') for (const lado of [-1, 1]) // pendientes de luna creciente
    c.aro(0.026, 0.007, lado * 0.195, -0.1, -0.01, { color: '#facc15', seg: 14, arco: Math.PI * 1.25, rz: lado * 0.7, ry: Math.PI / 2, sombra: 0.2 });
  if (def.nombre === 'Sanji') // perilla
    mechon(c, [0, -0.185, -0.145], [0, -1, -0.25], 0.07, 0.026, { color: def.pelo, plano: 0.6, hundir: 0.01 });
}

// ---------- pelo por mechones ----------
// Casquete con capa inferior oscura (contorno) + mechones con volumen:
// flequillo en puntas con huecos, laterales que enmarcan la cara y
// capas traseras. Cada estilo tiene su silueta reconocible.
function casquete(c, def, o = {}) {
  const col = o.color || def.pelo;
  const mitad = o.mitad; // Todoroki: mitad roja
  const geo = (r, phi0, phiL) => new THREE.SphereGeometry(r, 15, 10, phi0, phiL, 0, Math.PI * (o.cubre || 0.54));
  const base = { seg: 20, sx: 0.98, sy: 1.04, sz: 0.97, rx: o.rx === undefined ? 0.36 : o.rx };
  // capa de contorno, un poco mayor y desplazada atrás/abajo
  c.add(geo(0.24, 0, Math.PI * 2), 0, 0.022, 0.034, { ...base, color: peloSombra(def).getStyle() });
  if (mitad) {
    c.add(geo(0.235, Math.PI * 0.5, Math.PI), 0, 0.034, 0.024, { ...base, color: mitad });
    c.add(geo(0.235, Math.PI * 1.5, Math.PI), 0, 0.034, 0.024, { ...base, color: col });
  } else {
    c.add(geo(0.235, 0, Math.PI * 2), 0, 0.034, 0.024, {
      ...base, color: col,
      pinta: (lx, ly, lz, nx, ny, nz) => { // banda de brillo en la coronilla
        const banda = Math.exp(-Math.pow((ly - 0.1) / 0.09, 2)) * Math.max(0, ny);
        return banda > 0.04 ? C(col).lerp(peloBrillo(def), Math.min(0.55, banda * 0.6)) : null;
      },
    });
  }
}
// Flequillo en puntas sobre la frente, con huecos entre mechones.
function flequillo(c, def, o = {}) {
  const n = o.n || 5, largo = o.largo || 0.17, y = o.y || 0.2;
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : i / (n - 1) * 2 - 1;
    const x = t * (o.ancho || 0.145);
    const z = -0.138 - (1 - Math.abs(t)) * 0.032;
    const col = o.colorDe ? o.colorDe(t) : def.pelo;
    mechon(c, [x, y - Math.abs(t) * 0.02, z], [t * 0.38, -1, -0.28], largo * (1 - Math.abs(t) * 0.18),
      o.grosor || 0.052, { color: col, brillo: o.brilloDe ? o.brilloDe(t) : def.peloBrillo, curva: 0.1, plano: 0.62 });
  }
}
// Mechones laterales que enmarcan la cara (patillas / hime).
function laterales(c, def, largo, o = {}) {
  for (const lado of [-1, 1]) {
    const col = o.colorDe ? o.colorDe(lado) : def.pelo;
    mechon(c, [lado * 0.185, 0.1, -0.07], [lado * 0.16, -1, -0.1], largo, o.grosor || 0.055,
      { color: col, brillo: def.peloBrillo, curva: 0.16, punta: o.punta });
    mechon(c, [lado * 0.2, 0.06, 0.03], [lado * 0.22, -1, 0.08], largo * 0.88, (o.grosor || 0.055) * 0.9,
      { color: oscurece(col, 0.12).getStyle(), brillo: def.peloBrillo, curva: 0.18, punta: o.punta });
  }
}
// Melena trasera en capas de mechones (nada de bloque macizo).
function melena(c, def, largo, o = {}) {
  const capas = o.capas || 3;
  for (let capa = 0; capa < capas; capa++) {
    const n = 5 + capa, y0 = 0.14 - capa * 0.07, z0 = 0.1 + capa * 0.045;
    const col = capa === capas - 1 ? oscurece(def.pelo, 0.22).getStyle() : def.pelo;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1) * 2 - 1;
      mechon(c, [t * (0.13 + capa * 0.03), y0, z0 - Math.abs(t) * 0.05],
        [t * 0.3, -1, 0.34], largo * (1 - capa * 0.1) * (1 - Math.abs(t) * 0.12), 0.062,
        { color: col, brillo: def.peloBrillo, curva: 0.22, punta: o.punta });
    }
  }
}
// Pinchos radiales (Goku, Naruto, Ichigo, Killua, Gojo…).
function pinchos(c, def, alto, o = {}) {
  const lista = [
    [0, 0.2, -0.02, 0, 1, -0.18, 1.15], [-0.09, 0.18, -0.04, -0.55, 1, -0.2, 1.0], [0.09, 0.18, -0.04, 0.55, 1, -0.2, 1.0],
    [-0.16, 0.12, 0.0, -1.05, 0.72, -0.05, 0.88], [0.16, 0.12, 0.0, 1.05, 0.72, -0.05, 0.88],
    [-0.07, 0.19, 0.09, -0.4, 1, 0.42, 0.95], [0.07, 0.19, 0.09, 0.4, 1, 0.42, 0.95],
    [0, 0.17, 0.14, 0, 0.9, 0.75, 0.9], [-0.15, 0.1, 0.1, -0.9, 0.6, 0.5, 0.8], [0.15, 0.1, 0.1, 0.9, 0.6, 0.5, 0.8],
  ];
  for (const [x, y, z, dx, dy, dz, esc] of lista)
    mechon(c, [x, y, z], [dx, dy, dz], alto * esc, o.grosor || 0.09,
      { color: def.pelo, brillo: def.peloBrillo, curva: o.curva === undefined ? -0.06 : o.curva, plano: 0.82 });
}

function peloAnime(c, def) {
  const e = def.estilo, col = def.pelo;
  if (e === 'puntas-altas') { // Goku / Gojo
    casquete(c, def, { cubre: def.nombre === 'Goku' ? 0.47 : 0.54, rx: def.nombre === 'Goku' ? -0.02 : undefined });
    if (def.nombre === 'Goku') {
      // mechones grandes asimétricos: uno central inclinado, laterales casi
      // horizontales y frente despejada con entradas en M (sin flequillo)
      const goku = [
        [-0.03, 0.2, -0.03, -0.28, 1, -0.12, 0.52, 0.105], [0.08, 0.19, -0.02, 0.55, 0.95, -0.1, 0.42, 0.095],
        [-0.13, 0.17, -0.02, -0.85, 0.72, -0.08, 0.4, 0.09], [0.15, 0.15, 0.0, 1.05, 0.55, -0.02, 0.36, 0.085],
        [-0.18, 0.1, 0.02, -1.25, 0.28, 0.05, 0.32, 0.08], [0.18, 0.09, 0.03, 1.2, 0.22, 0.1, 0.3, 0.078],
        [-0.07, 0.19, 0.09, -0.45, 0.95, 0.42, 0.42, 0.09], [0.06, 0.18, 0.1, 0.35, 0.9, 0.5, 0.4, 0.088],
        [0, 0.15, 0.15, -0.1, 0.75, 0.8, 0.36, 0.085],
      ];
      for (const [x, y, z, dx, dy, dz, l, g] of goku)
        mechon(c, [x, y, z], [dx, dy, dz], l, g, { color: col, brillo: def.peloBrillo, curva: -0.04, plano: 0.8 });
      for (const lado of [-1, 1]) { // puntas de la línea del pelo + patilla corta
        mechon(c, [lado * 0.105, 0.165, -0.15], [lado * 0.32, 0.8, -0.32], 0.19, 0.058, { color: col, brillo: def.peloBrillo });
        mechon(c, [lado * 0.185, 0.05, -0.06], [lado * 0.18, -1, -0.08], 0.15, 0.045, { color: col, brillo: def.peloBrillo });
      }
    } else {
      pinchos(c, def, 0.4, { grosor: 0.095 });
      flequillo(c, def, { n: 4, largo: 0.13, y: 0.2 });
    }
  } else if (e === 'llama') { // Vegeta: llama estrecha hacia arriba y atrás, frente alta
    casquete(c, def, { cubre: 0.43, rx: -0.1 });
    const llama = [[0, 0.21, 0.03, 0, 1, 0.48, 0.56], [-0.085, 0.19, 0.03, -0.34, 1, 0.46, 0.5], [0.085, 0.19, 0.03, 0.34, 1, 0.46, 0.5],
      [-0.15, 0.14, 0.04, -0.72, 0.88, 0.42, 0.42], [0.15, 0.14, 0.04, 0.72, 0.88, 0.42, 0.42],
      [-0.185, 0.08, 0.05, -1.0, 0.62, 0.4, 0.34], [0.185, 0.08, 0.05, 1.0, 0.62, 0.4, 0.34],
      [0, 0.17, 0.13, 0, 0.85, 0.9, 0.44]];
    for (const [x, y, z, dx, dy, dz, l] of llama)
      mechon(c, [x, y, z], [dx, dy, dz], l, 0.088, { color: col, brillo: def.peloBrillo, curva: 0.16, plano: 0.66 });
    mechon(c, [0, 0.215, -0.145], [0, -0.85, -0.4], 0.13, 0.046, { color: col, brillo: def.peloBrillo, plano: 0.58 }); // pico de viuda
    for (const lado of [-1, 1]) // entradas profundas a los lados del pico
      mechon(c, [lado * 0.13, 0.17, -0.13], [lado * 0.45, 0.85, -0.2], 0.2, 0.055, { color: col, brillo: def.peloBrillo });
    laterales(c, def, 0.13, { grosor: 0.042 });
  } else if (e === 'puntas') { // Naruto / Ichigo / Killua
    casquete(c, def, { cubre: 0.54 });
    if (def.nombre === 'Naruto') { // rubio revuelto hacia arriba, placa de la banda despejada
      pinchos(c, def, 0.37, { grosor: 0.074 });
      flequillo(c, def, { n: 5, largo: 0.11, y: 0.23, grosor: 0.046 });
      laterales(c, def, 0.14, { grosor: 0.044 });
    } else if (def.nombre === 'Ichigo') { // naranja barrido, mechón central largo entre los ojos
      pinchos(c, def, 0.34, { grosor: 0.08, curva: 0.05 });
      flequillo(c, def, { n: 5, largo: 0.18 });
      mechon(c, [0, 0.21, -0.155], [0.08, -1, -0.3], 0.24, 0.05, { color: col, brillo: def.peloBrillo, curva: 0.12, plano: 0.58 });
      laterales(c, def, 0.27, { grosor: 0.05 });
    } else {
      pinchos(c, def, 0.36, { grosor: 0.086 });
      flequillo(c, def, { n: 7, largo: 0.2 });
      laterales(c, def, 0.27, { grosor: 0.048 });
    }
  } else if (e === 'pato') { // Sasuke: puntas atrás + flequillo largo que enmarca
    casquete(c, def, { cubre: 0.54 });
    for (const [x, y, dx, dy] of [[-0.11, 0.17, -0.65, 0.75], [0, 0.2, 0, 0.95], [0.11, 0.17, 0.65, 0.75],
      [-0.17, 0.1, -1.1, 0.45], [0.17, 0.1, 1.1, 0.45], [0, 0.14, 0, 0.7]])
      mechon(c, [x, y, 0.12], [dx, dy, 0.95], 0.36, 0.082, { color: col, brillo: def.peloBrillo, curva: 0.2, plano: 0.66 });
    flequillo(c, def, { n: 3, largo: 0.28, ancho: 0.07, grosor: 0.05 });
    laterales(c, def, 0.48, { grosor: 0.064 });
  } else if (e === 'desordenado') { // L / Deku: mechones caídos y revueltos
    casquete(c, def, { cubre: 0.56, rx: 0.26 });
    const revuelto = [[-0.13, 0.18, -0.08, -0.7, 0.55, -0.4], [0.1, 0.2, -0.06, 0.5, 0.8, -0.35], [0, 0.21, 0.06, 0.15, 1, 0.3],
      [-0.19, 0.1, 0.02, -1.15, 0.3, 0.1], [0.19, 0.12, 0.02, 1.1, 0.4, 0.1], [-0.06, 0.19, -0.13, -0.35, 0.6, -0.75],
      [0.14, 0.16, 0.1, 0.7, 0.7, 0.5], [-0.15, 0.15, 0.1, -0.75, 0.65, 0.45]];
    for (const [x, y, z, dx, dy, dz] of revuelto)
      mechon(c, [x, y, z], [dx, dy, dz], 0.27, 0.08, { color: col, brillo: def.peloBrillo, curva: 0.18, plano: 0.7 });
    flequillo(c, def, { n: 6, largo: def.nombre === 'L' ? 0.21 : 0.18, y: 0.19, grosor: 0.048 });
    laterales(c, def, def.nombre === 'L' ? 0.37 : 0.3, { grosor: 0.052 });
    melena(c, def, def.nombre === 'L' ? 0.44 : 0.34, { capas: 2 });
  } else if (e === 'melena-larga') { // Nezuko / Hinata / Nami
    casquete(c, def, { cubre: 0.54 });
    const punta = def.nombre === 'Nezuko' ? '#fb923c' : undefined;
    melena(c, def, def.nombre === 'Nezuko' ? 1.02 : 0.88, { punta });
    laterales(c, def, 0.72, { grosor: 0.058, punta });
    if (def.nombre === 'Hinata') flequillo(c, def, { n: 5, largo: 0.16, grosor: 0.058 }); // hime recto
    else if (def.nombre === 'Nami') { // raya al lado, mechón sobre la frente
      mechon(c, [-0.12, 0.2, -0.13], [0.55, -0.85, -0.3], 0.3, 0.06, { color: col, brillo: def.peloBrillo, curva: 0.2 });
      mechon(c, [0.13, 0.19, -0.13], [0.25, -1, -0.25], 0.24, 0.055, { color: col, brillo: def.peloBrillo, curva: 0.18 });
    } else flequillo(c, def, { n: 5, largo: 0.15 });
    if (def.lazo) lazo(c, 0.17, 0.22, -0.09, 1.2, def.lazo);
  } else if (e === 'melena-corta') { // Sakura / Trunks: raya en medio
    casquete(c, def, { cubre: 0.54 });
    melena(c, def, def.nombre === 'Trunks' ? 0.58 : 0.46, { capas: 2 });
    laterales(c, def, def.nombre === 'Trunks' ? 0.52 : 0.4, { grosor: 0.058 });
    for (const lado of [-1, 1]) { // cortina partida en medio
      mechon(c, [lado * 0.035, 0.21, -0.145], [lado * 0.62, -0.9, -0.28], def.nombre === 'Trunks' ? 0.37 : 0.27, 0.062,
        { color: col, brillo: def.peloBrillo, curva: 0.22, plano: 0.52 });
      mechon(c, [lado * 0.12, 0.19, -0.14], [lado * 0.4, -1, -0.22], def.nombre === 'Trunks' ? 0.31 : 0.23, 0.055,
        { color: col, brillo: def.peloBrillo, curva: 0.18, plano: 0.52 });
    }
  } else if (e === 'bob') { // Mikasa: bob recto hasta la mandíbula
    casquete(c, def, { cubre: 0.56 });
    melena(c, def, 0.45, { capas: 2 });
    laterales(c, def, 0.45, { grosor: 0.064 });
    for (const lado of [-1, 1])
      mechon(c, [lado * 0.04, 0.215, -0.14], [lado * 0.55, -0.92, -0.28], 0.23, 0.058,
        { color: col, brillo: def.peloBrillo, curva: 0.2, plano: 0.52 });
  } else if (e === 'coleta') { // Kenshin: raya en medio y coleta baja larga
    casquete(c, def, { cubre: 0.52, rx: 0.3 });
    laterales(c, def, 0.44, { grosor: 0.05 });
    for (const lado of [-1, 1]) { // cortina partida: frente despejada, mechones que enmarcan
      mechon(c, [lado * 0.03, 0.215, -0.145], [lado * 0.66, -0.86, -0.3], 0.32, 0.056,
        { color: col, brillo: def.peloBrillo, curva: 0.22, plano: 0.5 });
      mechon(c, [lado * 0.13, 0.19, -0.135], [lado * 0.42, -1, -0.22], 0.3, 0.05,
        { color: col, brillo: def.peloBrillo, curva: 0.18, plano: 0.5 });
    }
    c.esf(0.08, 0, 0.13, 0.2, { color: col, seg: 12, sy: 0.9 }); // nudo de la coleta baja
    c.aro(0.052, 0.017, 0, 0.11, 0.22, { color: '#1f2937', seg: 12, rx: 0.5 }); // cordón oscuro
    for (const [dx, dz, l] of [[0, 0.3, 0.92], [-0.05, 0.26, 0.84], [0.05, 0.26, 0.84], [-0.028, 0.35, 0.78], [0.028, 0.35, 0.78]])
      mechon(c, [dx, 0.1, 0.21], [dx * 2.0, -1, dz], l, 0.06, { color: col, brillo: def.peloBrillo, curva: 0.26 });
  } else if (e === 'odango') { // Sailor Moon: moños con joya + coletas larguísimas
    casquete(c, def, { cubre: 0.54 });
    flequillo(c, def, { n: 5, largo: 0.15, grosor: 0.05 });
    laterales(c, def, 0.3, { grosor: 0.045 });
    for (const lado of [-1, 1]) {
      c.esf(0.107, lado * 0.18, 0.25, 0.01, { color: col, seg: 14, sy: 0.92 });
      c.aro(0.082, 0.018, lado * 0.175, 0.245, 0.01, { color: oscurece(col, 0.18).getStyle(), seg: 16, rx: 0.9, ry: lado * 0.5 });
      c.esf(0.04, lado * 0.175, 0.245, -0.082, { color: '#dc2626', seg: 10, sz: 0.55, sombra: 0.2 }); // joya
      for (const [dx, dz, l] of [[0, 0.1, 1.32], [-0.045, 0.16, 1.18], [0.045, 0.05, 1.22]])
        mechon(c, [lado * 0.21 + dx, 0.17, 0.04 + dz * 0.3], [lado * 0.14, -1, 0.12 + dz], l, 0.052,
          { color: col, brillo: def.peloBrillo, curva: 0.3 });
    }
    // tiara dorada con gema
    c.aro(0.2, 0.016, 0, 0.13, 0.01, { color: '#facc15', seg: 22, rx: Math.PI / 2 - 0.32, sz: 0.95, sombra: 0.3 });
    c.esf(0.032, 0, 0.165, -0.185, { color: '#dc2626', seg: 10, sz: 0.45, sombra: 0.15 });
  } else if (e === 'undercut') { // Levi: rapado lateral + flequillo partido
    casquete(c, def, { cubre: 0.52, rx: 0.2 });
    for (const lado of [-1, 1]) {
      c.esf(0.19, lado * 0.055, 0.02, 0.03, { color: '#3a3f4a', seg: 14, sx: 0.82, sy: 0.95, sz: 0.92 }); // rapado
      mechon(c, [lado * 0.045, 0.215, -0.135], [lado * 0.5, -0.95, -0.3], 0.25, 0.062,
        { color: col, brillo: def.peloBrillo, curva: 0.16, plano: 0.55 });
      mechon(c, [lado * 0.13, 0.18, -0.12], [lado * 0.35, -1, -0.2], 0.23, 0.055,
        { color: col, brillo: def.peloBrillo, curva: 0.14, plano: 0.55 });
    }
    melena(c, def, 0.26, { capas: 1 });
  } else if (e === 'flequillo') { // Sanji: flequillo que tapa un ojo
    casquete(c, def, { cubre: 0.54 });
    melena(c, def, 0.3, { capas: 1 });
    for (let i = 0; i < 4; i++)
      mechon(c, [0.1 - i * 0.07, 0.2 - i * 0.012, -0.15], [-0.42, -1, -0.26], 0.35 - i * 0.02, 0.064,
        { color: col, brillo: def.peloBrillo, curva: 0.14, plano: 0.5 });
    laterales(c, def, 0.24, { grosor: 0.05 });
  } else if (e === 'mitad-mitad') { // Todoroki: blanco / rojo
    casquete(c, def, { cubre: 0.54, mitad: '#dc2626' });
    flequillo(c, def, { n: 5, largo: 0.17, colorDe: t => t < 0 ? '#dc2626' : def.pelo, brilloDe: t => t < 0 ? '#f87171' : '#ffffff' });
    laterales(c, def, 0.3, { grosor: 0.052, colorDe: lado => lado < 0 ? '#dc2626' : def.pelo });
    melena(c, def, 0.34, { capas: 1 });
  } else { // corto: Luffy (bajo el sombrero) / Tanjiro / Zoro / Yuji
    casquete(c, def, { cubre: def.nombre === 'Yuji' ? 0.48 : 0.52 });
    if (def.nombre === 'Tanjiro') { // peinado hacia atrás: frente y marca visibles
      for (const lado of [-1, 1]) {
        mechon(c, [lado * 0.06, 0.21, -0.13], [lado * 0.45, 0.55, -0.1], 0.22, 0.06, { color: col, brillo: def.peloBrillo, curva: 0.3, plano: 0.55 });
        mechon(c, [lado * 0.15, 0.17, -0.1], [lado * 0.7, 0.3, 0.35], 0.24, 0.058, { color: col, brillo: def.peloBrillo, curva: 0.3, plano: 0.55 });
      }
      mechon(c, [0, 0.16, 0.17], [0, -0.55, 0.85], 0.3, 0.055, { color: col, brillo: def.peloBrillo, curva: 0.35 }); // coleta
    } else if (def.nombre === 'Zoro') { // verde muy corto, puntas hacia arriba, sin melena
      flequillo(c, def, { n: 5, largo: 0.09, y: 0.21, grosor: 0.042 });
      for (const [x, z, dx, dz] of [[0, -0.05, 0, -0.25], [-0.09, -0.03, -0.5, -0.2], [0.09, -0.03, 0.5, -0.2],
        [-0.15, 0.04, -0.85, 0.15], [0.15, 0.04, 0.85, 0.15], [0, 0.08, 0, 0.45], [-0.08, 0.1, -0.45, 0.4], [0.08, 0.1, 0.45, 0.4]])
        mechon(c, [x, 0.2, z], [dx, 1, dz], 0.17, 0.062, { color: col, brillo: def.peloBrillo, plano: 0.78 });
      laterales(c, def, 0.12, { grosor: 0.04 });
    } else if (def.nombre === 'Luffy') { // negro revuelto que asoma bajo el ala
      flequillo(c, def, { n: 6, largo: 0.17, grosor: 0.045 });
      laterales(c, def, 0.22, { grosor: 0.046 });
      melena(c, def, 0.3, { capas: 1 });
    } else {
      flequillo(c, def, { n: 5, largo: 0.16 });
      laterales(c, def, 0.18, { grosor: 0.046 });
      melena(c, def, 0.26, { capas: 1 });
    }
    if (def.nombre === 'Tanjiro') { laterales(c, def, 0.18, { grosor: 0.046 }); melena(c, def, 0.26, { capas: 1 }); }
    if (def.nombre === 'Yuji') for (const lado of [-1, 1]) // rapado inferior rosa oscuro
      c.esf(0.19, lado * 0.055, 0.0, 0.03, { color: '#be5a7d', seg: 14, sx: 0.82, sy: 0.9, sz: 0.92 });
  }
}

// ---------- cabeza ----------
// Cráneo + mandíbula afilada por perfil de revolución (nada de esfera),
// orejas con interior, cara detallada, pelo por mechones y accesorios.
export function cabezaAnime(def) {
  const c = new PiezasAnime();
  c.torno([[0.001, -0.245], [0.065, -0.235], [0.12, -0.2], [0.16, -0.135], [0.188, -0.05],
    [0.198, 0.04], [0.192, 0.12], [0.168, 0.19], [0.118, 0.238], [0.001, 0.258]],
    0, 0, 0, { color: def.piel, seg: 18, sx: 0.94, sz: 0.92 });
  for (const lado of [-1, 1]) { // orejas con interior
    c.esf(0.044, lado * 0.182, -0.025, 0.005, { color: def.piel, seg: 12, sx: 0.42, sy: 1.05, sz: 0.68 });
    c.esf(0.026, lado * 0.196, -0.025, 0.0, { color: mezcla(def.piel, '#d98a6a', 0.45).getStyle(), seg: 10, sx: 0.3, sy: 0.85, sz: 0.5 });
  }
  caraAnime(c, def);
  peloAnime(c, def);
  const ex = def.extra;
  if (ex === 'sombrero-paja') { // Luffy: ala ancha de paja, copa alta y banda roja
    c.torno([[0.405, 0.155], [0.4, 0.172], [0.21, 0.198], [0.195, 0.265], [0.155, 0.335], [0.001, 0.36]],
      0, 0, 0, { color: '#e9c876', seg: 26, sz: 0.96 });
    for (const [r, y] of [[0.375, 0.163], [0.325, 0.176], [0.275, 0.188]])
      c.aro(r, 0.0075, 0, y, 0, { color: '#c49a3f', seg: 30, rx: Math.PI / 2, sz: 0.96, sombra: 0.4 });
    c.cil(0.2, 0.206, 0.075, 0, 0.235, 0, { color: '#dc2626', seg: 22, sz: 0.96 }); // banda roja
    for (const lado of [-1, 1]) // cordón bajo la barbilla
      c.caja(0.016, 0.2, 0.012, lado * 0.17, 0.02, -0.06, { color: '#92400e', rz: lado * 0.28, sombra: 0.3 });
  }
  if (ex === 'banda-ninja' || ex === 'diadema-rosa') {
    const colBanda = ex === 'diadema-rosa' ? '#dc2626' : def.nombre === 'Naruto' ? '#1f2937' : '#1d4ed8';
    if (def.nombre === 'Hinata') { // banda al cuello
      c.aro(0.115, 0.032, 0, -0.27, 0.01, { color: colBanda, seg: 18, rx: Math.PI / 2 - 0.25, sz: 0.9 });
      c.caja(0.11, 0.055, 0.016, 0, -0.315, -0.105, { color: '#cbd5e1', rx: 0.25, sombra: 0.3 });
    } else {
      const yBanda = def.nombre === 'Sakura' ? 0.19 : 0.135; // Sakura: diadema alta
      c.cil(0.236, 0.242, 0.07, 0, yBanda, 0.008, { color: colBanda, seg: 22, sx: 0.97, sz: 0.95 });
      const anchoPlaca = def.nombre === 'Naruto' ? 0.155 : 0.13;
      c.caja(anchoPlaca, 0.062, 0.02, 0, yBanda, -0.22, { color: '#d7dee8', sombra: 0.25 }); // placa
      c.aro(0.024, 0.0065, 0, yBanda, -0.232, { color: '#64748b', seg: 14, arco: Math.PI * 1.6, rz: 0.6, sombra: 0.2 }); // espiral grabada
      if (def.nombre === 'Naruto') for (const lado of [-1, 1]) // remaches de la placa
        c.esf(0.008, lado * 0.066, yBanda, -0.232, { color: '#64748b', seg: 7, sz: 0.4, sombra: 0.2 });
      for (const lado of [-1, 1]) // cintas traseras ondeantes
        c.superficie([
          [[lado * 0.07, 0.1, 0.2], [lado * 0.13, 0.1, 0.19]],
          [[lado * 0.1, -0.08, 0.26], [lado * 0.17, -0.08, 0.24]],
          [[lado * 0.08, -0.26, 0.24], [lado * 0.15, -0.24, 0.22]],
        ], { color: colBanda });
    }
  }
  if (ex === 'venda-ojos') { // Gojo
    c.cil(0.208, 0.212, 0.115, 0, 0.005, 0.004, { color: '#151a26', seg: 22, sx: 0.96, sz: 0.94 });
    c.esf(0.045, 0.1, 0.03, 0.18, { color: '#151a26', seg: 10 }); // nudo
    for (const lado of [-1, 1])
      c.superficie([
        [[0.08, 0.0, 0.2], [0.14, 0.0, 0.18]],
        [[0.1 + lado * 0.03, -0.2, 0.25], [0.17 + lado * 0.03, -0.19, 0.22]],
      ], { color: '#151a26' });
  }
  if (def.bambu) { // Nezuko: bambú con nudos y cordón rojo
    c.cil(0.048, 0.048, 0.22, 0, -0.13, -0.178, { color: '#7fae3f', seg: 14, rz: Math.PI / 2 });
    for (const dx of [-0.07, 0, 0.07])
      c.aro(0.049, 0.008, dx, -0.13, -0.178, { color: '#5c8430', seg: 14, ry: Math.PI / 2 });
    for (const lado of [-1, 1]) {
      c.aro(0.05, 0.01, lado * 0.115, -0.13, -0.165, { color: '#dc2626', seg: 12, ry: Math.PI / 2, rz: lado * 0.4 });
      c.caja(0.1, 0.014, 0.012, lado * 0.15, -0.115, -0.1, { color: '#dc2626', ry: lado * 0.85, sombra: 0.3 }); // cordón a la oreja
    }
  }
  if (def.pendientes) {
    if (def.nombre === 'Tanjiro') for (const lado of [-1, 1]) { // hanafuda
      c.caja(0.046, 0.125, 0.012, lado * 0.2, -0.155, 0, { color: '#f8fafc', sombra: 0.3 });
      c.esf(0.022, lado * 0.2, -0.125, -0.009, { color: '#dc2626', seg: 10, sz: 0.4, sombra: 0.2 });
      c.caja(0.032, 0.008, 0.01, lado * 0.2, -0.165, -0.009, { color: '#334155', sombra: 0.3 });
    } else for (let i = 0; i < 3; i++) { // Zoro: tres pendientes dorados en la oreja izquierda
      c.aro(0.024, 0.007, -0.2, -0.085 - i * 0.042, 0.01, { color: '#f2c14e', seg: 12, ry: Math.PI / 2, sombra: 0.2 });
      c.esf(0.009, -0.2, -0.062 - i * 0.042, 0.01, { color: '#f2c14e', seg: 7, sombra: 0.2 });
    }
  }
  return c;
}

// ---------- torso ----------
// Perfil con cintura, pecho y hombros (nada de cápsula), capas de ropa:
// solapas, cuellos, cinturón con hebilla/nudo, falda plisada, capa,
// bufanda, armadura, haori a cuadros… y detalle en la espalda, que es
// lo que más se ve en tercera persona.
const ANCHO = { fuerte: 1.14, media: 1.0, esbelta: 0.9, pequena: 0.87 };
function cinturon(c, def, color, o = {}) {
  c.cil(0.185, 0.195, o.alto || 0.085, 0, 0.735, 0, { color, seg: 20, sx: (ANCHO[def.complexion] || 1) * 1.02, sz: 0.82 });
  if (o.hebilla) c.caja(0.085, 0.06, 0.025, 0, 0.735, -0.162, { color: o.hebilla, sombra: 0.3 });
  if (o.nudo) {
    c.esf(0.04, 0.13, 0.72, -0.125, { color: oscurece(color, 0.15).getStyle(), seg: 10, sz: 0.7 });
    for (const [dx, rz] of [[0.115, 0.3], [0.165, -0.1]])
      c.caja(0.038, 0.11, 0.016, dx, 0.635, -0.14, { color, rz });
  }
}
// Solapas cruzadas en V (gi, kimono, shihakusho) con grosor y sombra.
function solapas(c, def, colorSolapa, colorInterior) {
  c.esf(0.1, 0, 1.11, -0.122, { color: colorInterior, seg: 12, sx: 1.05, sy: 1.25, sz: 0.45 }); // pecho/camiseta interior
  for (const lado of [-1, 1]) {
    c.superficie([
      [[lado * 0.02, 1.26, -0.145], [lado * 0.17, 1.2, -0.115]],
      [[lado * 0.09, 0.98, -0.175], [lado * 0.21, 0.98, -0.1]],
      [[lado * 0.1, 0.76, -0.16], [lado * 0.2, 0.76, -0.095]],
    ], { color: colorSolapa });
  }
}
export function torsoAnime(def) {
  const c = new PiezasAnime();
  const ancho = ANCHO[def.complexion] || 1, ex = def.extra;
  const cintura = def.femenino ? 0.148 : 0.162;
  c.torno([[0.001, 0.52], [0.15, 0.55], [0.185, 0.64], [cintura, 0.78], [0.175, 0.94],
    [0.2, 1.06], [0.205, 1.15], [0.16, 1.24], [0.085, 1.29], [0.001, 1.31]],
    0, 0, 0, { color: def.torso, seg: 16, sx: ancho, sz: 0.79 });
  // cadera / pelvis con el color de la parte baja
  c.esf(0.185, 0, 0.62, 0, { color: def.falda || def.faldaLarga || def.piernas, seg: 16, sx: ancho * 0.98, sy: 0.72, sz: 0.8 });
  // hombros que enlazan con el pivote del brazo (x=±0.27)
  const colHombro = def.mangaTipo === 'sin' ? def.piel : def.mangaTipo === 'doble' ? def.torso : def.manga;
  for (const lado of [-1, 1])
    c.esf(0.098, lado * 0.225 * ancho, 1.16, 0, { color: colHombro, seg: 14, sx: 1.05, sy: 0.92, sz: 0.95 });
  // cuello con sombra bajo la mandíbula + trapecio
  c.cil(0.052, 0.062, 0.17, 0, 1.32, 0.005, { color: def.piel, seg: 12 });
  c.aro(0.058, 0.02, 0, 1.385, 0.005, { color: pielSombra(def).getStyle(), seg: 14, rx: Math.PI / 2 });
  if (def.femenino && ex !== 'kimono')
    for (const lado of [-1, 1])
      c.esf(0.046, lado * 0.068, 1.04, -0.108, { color: def.torso, seg: 12, sx: 1.0, sy: 0.85, sz: 0.5 });

  if (ex === 'gi') { // Goku / Kenshin
    solapas(c, def, def.torso, def.nombre === 'Goku' ? '#1d4ed8' : '#f4f1e8');
    if (def.nombre === 'Goku') {
      // camiseta azul visible en la V del gi naranja sin mangas
      c.superficie([
        [[-0.085, 1.27, -0.145], [0.085, 1.27, -0.145]],
        [[-0.045, 1.02, -0.175], [0.045, 1.02, -0.175]],
        [[0, 0.9, -0.17], [0.001, 0.9, -0.17]],
      ], { color: '#1d4ed8' });
      emblema(c, -0.13, 1.12, -0.148, 0.044, '#f8fafc', '#1f2937');
      emblema(c, 0, 1.05, 0.168, 0.088, '#f8fafc', '#1f2937', true); // símbolo en la espalda
      cinturon(c, def, '#1d4ed8', {});
      c.esf(0.042, 0, 0.725, -0.165, { color: '#1e40af', seg: 10, sx: 1.15, sy: 0.8, sz: 0.6 }); // nudo frontal
      for (const lado of [-1, 1]) c.caja(0.04, 0.13, 0.016, lado * 0.045, 0.63, -0.16, { color: '#1d4ed8', rz: lado * 0.22 });
    } else { // Kenshin: obi blanco y katana envainada en la cadera izquierda
      c.esf(0.1, 0, 1.0, -0.125, { color: def.torso, seg: 12, sx: 0.95, sy: 1.3, sz: 0.45 }); // gi cerrado bajo la V
      cinturon(c, def, '#f4f1e8', { nudo: true });
      katana(c, [-0.23, 0.8, -0.05], [-0.18, 0.3, -0.94],
        { vaina: '#2b2118', mango: '#1f2937', cordon: '#7c2d12', largo: 0.6 });
    }
  } else if (ex === 'armadura') { // Vegeta: coraza blanca y dorada sobre mono azul
    c.esf(0.225, 0, 1.05, -0.015, { color: '#f4f6fa', seg: 18, sx: ancho * 1.02, sy: 0.96, sz: 0.8 });
    c.aro(0.155, 0.02, 0, 1.21, 0, { color: '#f2c14e', seg: 20, rx: Math.PI / 2 - 0.18, sx: ancho, sz: 0.82 }); // cuello de la coraza
    c.esf(0.225, 0, 1.03, 0.03, { color: '#e2e8f0', seg: 18, sx: ancho * 1.02, sy: 1.02, sz: 0.78 });
    for (const lado of [-1, 1]) { // hombreras blancas en punta con ribete dorado
      c.esf(0.11, lado * 0.245, 1.21, 0, { color: '#f4f6fa', seg: 14, sx: 1.15, sy: 0.66, sz: 0.95, rz: lado * -0.22 });
      c.aro(0.1, 0.014, lado * 0.25, 1.175, 0, { color: '#f2c14e', seg: 16, rx: Math.PI / 2, sx: 1.15, sz: 0.95 });
      c.caja(0.12, 0.016, 0.02, lado * 0.1, 0.99, -0.17, { color: '#c8a24a', rz: lado * -0.15 }); // línea del pectoral
    }
    for (let i = 0; i < 3; i++) // abdomen dorado segmentado de la coraza
      c.caja(0.29 - i * 0.02, 0.042, 0.04, 0, 0.905 - i * 0.052, -0.152 + i * 0.006, { color: i % 2 ? '#e3ac3a' : '#f2c14e' });
    c.caja(0.016, 0.15, 0.02, 0, 0.97, -0.178, { color: '#b8c2d4' });
    cinturon(c, def, '#1e3a8a', { alto: 0.055 });
  } else if (ex === 'marinera') { // Sailor Moon
    c.superficie([ // cuello marinero sobre hombros y espalda
      [[-0.24, 1.18, -0.1], [-0.12, 1.24, -0.15], [0, 1.25, -0.16], [0.12, 1.24, -0.15], [0.24, 1.18, -0.1]],
      [[-0.27, 1.05, 0.05], [-0.16, 1.08, 0.14], [0, 1.02, 0.19], [0.16, 1.08, 0.14], [0.27, 1.05, 0.05]],
      [[-0.2, 0.92, 0.16], [-0.1, 0.9, 0.2], [0, 0.88, 0.21], [0.1, 0.9, 0.2], [0.2, 0.92, 0.16]],
    ], { color: def.acento });
    for (const dy of [0, 0.045]) // rayas blancas del cuello
      c.aro(0.19, 0.011, 0, 1.16 + dy, 0.03, { color: '#f8fafc', seg: 22, rx: Math.PI / 2 - 0.35, sx: 1.25, sz: 0.95, sombra: 0.3 });
    lazo(c, 0, 1.1, -0.19, 1.15, '#dc2626', { colas: true });
    emblema(c, 0, 1.1, -0.215, 0.04, '#facc15', '#dc2626'); // broche
    c.aro(0.085, 0.02, 0, 1.3, 0.005, { color: '#dc2626', seg: 16, rx: Math.PI / 2, sz: 0.9 }); // gargantilla
    c.aro(0.024, 0.008, 0, 1.285, -0.085, { color: '#facc15', seg: 14, arco: Math.PI * 1.25, rz: 2.2, sombra: 0.2 }); // luna
    lazo(c, 0, 0.82, 0.2, 1.7, '#dc2626', { atras: true, colas: true }); // lazo trasero
    plisado(c, 0, 0.8, 0.5, 0.185, 0.315, { color: def.falda, pliegues: 14, dobladillo: '#f8fafc', sx: 1.02 });
  } else if (ex === 'haori-cuadros') { // Tanjiro: uniforme + haori a cuadros
    c.caja(0.2, 0.42, 0.03, 0, 1.0, -0.15, { color: '#1f2937' }); // uniforme interior
    for (const dy of [1.14, 1.02, 0.9]) c.esf(0.02, 0, dy, -0.17, { color: '#e8e4da', seg: 8, sz: 0.5 });
    const cuadros = (i, j) => (i + j) % 2 ? '#166534' : '#0a2e1a';
    // panel a cuadros con rejilla fina (celdas pequeñas, no rectángulos)
    const panelCuadros = (x0, x1, z0, z1, yArriba, yAbajo, cols, filasN) => {
      const filas = [];
      for (let j = 0; j <= filasN; j++) {
        const t = j / filasN, fila = [];
        for (let i = 0; i <= cols; i++) {
          const u = i / cols;
          fila.push([x0 + (x1 - x0) * u, yArriba + (yAbajo - yArriba) * t,
            z0 + (z1 - z0) * u + Math.sin(u * Math.PI) * (z1 > 0 ? 0.035 : -0.02)]);
        }
        filas.push(fila);
      }
      c.superficie(filas, { colorCelda: cuadros });
    };
    for (const lado of [-1, 1]) // paneles delanteros abiertos
      panelCuadros(lado * 0.1, lado * 0.27, -0.155, -0.06, 1.22, 0.48, 3, 7);
    panelCuadros(-0.27, 0.27, 0.12, 0.12, 1.2, 0.46, 6, 7); // espalda a cuadros
    cinturon(c, def, '#f8fafc', { hebilla: '#94a3b8' });
    katana(c, [-0.2, 0.74, -0.06], [-0.55, 0.35, -0.25], { vaina: '#111827', mango: '#1f2937', cordon: '#dc2626', largo: 0.55 });
    c.caja(0.44, 0.58, 0.24, 0, 0.98, 0.32, { color: '#8a5a34' }); // caja de Nezuko
    c.caja(0.38, 0.5, 0.02, 0, 0.98, 0.45, { color: '#a06a3c' }); // puerta
    for (const dy of [0.82, 0.98, 1.14]) c.caja(0.4, 0.025, 0.015, 0, dy, 0.462, { color: '#6b4226' });
    c.caja(0.05, 0.09, 0.03, 0.14, 0.98, 0.465, { color: '#374151' }); // pestillo
    for (const lado of [-1, 1]) c.caja(0.055, 0.5, 0.02, lado * 0.13, 1.02, -0.165, { color: '#6b4226', rz: lado * 0.1 }); // correas
  } else if (ex === 'kimono') { // Nezuko: kimono rosa, obi a cuadros, haori oscuro
    solapas(c, def, '#f9a8c9', '#fbcfe8');
    for (const lado of [-1, 1]) // haori marrón abierto por encima
      c.superficie([
        [[lado * 0.13, 1.24, -0.13], [lado * 0.26, 1.14, -0.05], [lado * 0.28, 1.05, 0.08]],
        [[lado * 0.16, 0.9, -0.15], [lado * 0.29, 0.9, -0.04], [lado * 0.3, 0.9, 0.1]],
        [[lado * 0.18, 0.58, -0.13], [lado * 0.31, 0.58, -0.03], [lado * 0.32, 0.58, 0.11]],
      ], { color: '#4a2c35' });
    c.cil(0.19, 0.2, 0.17, 0, 0.82, 0, { color: '#be185d', seg: 20, sx: 0.92, sz: 0.82,
      pinta: (lx, ly, lz) => (Math.floor((Math.atan2(lz, lx) + Math.PI) / 0.52) + Math.floor((ly + 0.1) / 0.057)) % 2 ? C('#e11d48') : C('#f8fafc') }); // obi
    lazo(c, 0, 0.86, 0.19, 1.5, '#e11d48', { atras: true, colas: true }); // lazo del obi a la espalda
    plisado(c, 0, 0.74, 0.2, 0.19, 0.27, { color: def.faldaLarga, pliegues: 10, sx: 0.95 });
    for (let i = 0; i < 10; i++) { // asanoha: rombos blancos en la falda
      const th = i / 10 * Math.PI * 2;
      c.caja(0.045, 0.045, 0.012, Math.sin(th) * 0.225, 0.4 + (i % 2) * 0.16, Math.cos(th) * 0.2,
        { color: '#fff1f2', rz: Math.PI / 4, ry: th, sombra: 0.3 });
    }
  } else if (ex === 'shihakusho') { // Ichigo: shihakusho negro, faja blanca, hoja enorme a la espalda
    solapas(c, def, '#14161c', '#f8fafc');
    cinturon(c, def, '#f8fafc', { nudo: true });
    c.caja(0.055, 0.62, 0.022, 0.02, 1.02, -0.165, { color: '#5b2a1a', rz: 0.6 }); // correa de la espada
    // hoja ancha tipo cuchillo de carnicero, en diagonal y asomando sobre el hombro
    c.caja(0.17, 0.92, 0.03, 0.1, 0.98, 0.26, { color: '#1a1d24', rz: -0.5 });
    c.caja(0.035, 0.92, 0.034, 0.175, 0.98, 0.26, { color: '#cbd5e1', rz: -0.5 }); // filo claro
    c.cil(0.024, 0.024, 0.24, -0.2, 1.4, 0.25, { color: '#f4f1e8', seg: 10, rz: -0.55 }); // empuñadura envuelta en tela blanca
  } else if (ex === 'bufanda-roja') { // Mikasa: chaqueta corta, arnés, bufanda
    c.caja(0.24, 0.4, 0.03, 0, 1.0, -0.145, { color: '#e8e0d0' }); // camisa
    for (const lado of [-1, 1]) {
      c.superficie([
        [[lado * 0.1, 1.24, -0.13], [lado * 0.24, 1.16, -0.07]],
        [[lado * 0.12, 0.92, -0.155], [lado * 0.26, 0.92, -0.06]],
        [[lado * 0.13, 0.8, -0.145], [lado * 0.26, 0.8, -0.05]],
      ], { color: def.torso });
      emblema(c, lado * 0.2, 1.12, -0.13, 0.035, '#e8e0d0', '#92400e');
      c.caja(0.042, 0.44, 0.02, lado * 0.085, 0.95, -0.165, { color: '#5b3a24', rz: lado * 0.13 }); // arnés
      c.caja(0.085, 0.22, 0.13, lado * 0.265, 0.66, 0.03, { color: '#6b7280' }); // equipo 3D a la cadera
      c.caja(0.09, 0.05, 0.14, lado * 0.26, 0.8, 0.02, { color: '#374151' });
    }
    cinturon(c, def, '#5b3a24', { hebilla: '#c8a24a' });
    c.aro(0.135, 0.052, 0, 1.24, 0, { color: '#b91c1c', seg: 18, rx: Math.PI / 2 - 0.15, sz: 0.92 });
    c.aro(0.125, 0.046, 0, 1.3, 0.01, { color: '#991b1b', seg: 18, rx: Math.PI / 2 - 0.1, sz: 0.92 });
    c.superficie([ // cola de la bufanda con flecos
      [[0.05, 1.18, -0.16], [0.16, 1.18, -0.14]],
      [[0.07, 0.92, -0.185], [0.18, 0.92, -0.16]],
      [[0.06, 0.74, -0.17], [0.17, 0.74, -0.15]],
    ], { color: '#b91c1c' });
    for (let i = 0; i < 4; i++) c.caja(0.014, 0.07, 0.012, 0.075 + i * 0.03, 0.7, -0.16, { color: '#991b1b' });
    for (const lado of [-1, 1]) // alas de la libertad en la espalda
      mechon(c, [lado * 0.02, 1.02, 0.165], [lado * 0.9, 0.45, 0.25], 0.19, 0.055,
        { color: lado < 0 ? '#e8e4da' : '#3b5bdb', plano: 0.3, hundir: 0.01 });
    c.superficie([ // cola trasera de la bufanda
      [[-0.14, 1.2, 0.14], [-0.04, 1.2, 0.17]],
      [[-0.16, 0.94, 0.19], [-0.06, 0.94, 0.21]],
      [[-0.15, 0.76, 0.18], [-0.05, 0.76, 0.2]],
    ], { color: '#991b1b' });
  } else if (ex === 'capa-verde') { // Levi: capa con capucha y alas, pañuelo, arnés
    c.caja(0.22, 0.42, 0.03, 0, 1.0, -0.145, { color: '#f8fafc' });
    for (const lado of [-1, 1]) {
      c.caja(0.042, 0.46, 0.02, lado * 0.085, 0.95, -0.165, { color: '#5b3a24', rz: lado * 0.13 });
      c.caja(0.085, 0.22, 0.13, lado * 0.26, 0.66, 0.03, { color: '#6b7280' });
      c.caja(0.09, 0.05, 0.14, lado * 0.255, 0.8, 0.02, { color: '#374151' });
      mechon(c, [lado * 0.03, 0.92, 0.27], [lado * 0.9, 0.45, 0.3], 0.21, 0.06,
        { color: lado < 0 ? '#e8e4da' : '#3b5bdb', plano: 0.3, hundir: 0.01 }); // alas sobre la capa
    }
    c.superficie([ // capa
      [[-0.24, 1.22, 0.08], [-0.12, 1.26, 0.14], [0, 1.27, 0.16], [0.12, 1.26, 0.14], [0.24, 1.22, 0.08]],
      [[-0.28, 0.95, 0.16], [-0.14, 0.95, 0.21], [0, 0.95, 0.23], [0.14, 0.95, 0.21], [0.28, 0.95, 0.16]],
      [[-0.3, 0.66, 0.2], [-0.15, 0.64, 0.26], [0, 0.63, 0.28], [0.15, 0.64, 0.26], [0.3, 0.66, 0.2]],
      [[-0.31, 0.44, 0.24], [-0.15, 0.42, 0.3], [0, 0.41, 0.32], [0.15, 0.42, 0.3], [0.31, 0.44, 0.24]],
    ], { color: '#1d5c3a' });
    c.aro(0.15, 0.045, 0, 1.26, 0.04, { color: '#166534', seg: 18, rx: Math.PI / 2 - 0.3, sz: 0.95 }); // capucha caída
    c.cono(0.11, 0.22, 0, 1.12, -0.16, { color: '#f8fafc', seg: 14, rx: Math.PI, sz: 0.55 }); // pañuelo
    c.esf(0.035, 0, 1.2, -0.17, { color: '#e2e8f0', seg: 10, sz: 0.6 });
    emblema(c, 0, 1.24, -0.155, 0.032, '#c8a24a', '#166534'); // broche de la capa
    cinturon(c, def, '#5b3a24', { hebilla: '#c8a24a' });
  } else if (ex === 'cuerda-morada') { // Sasuke: cuello alto, cuerda con lazo trasero
    c.cil(0.13, 0.17, 0.2, 0, 1.24, 0, { color: '#cbd5e1', seg: 18, sz: 0.85 }); // cuello alto
    c.esf(0.085, 0, 1.12, -0.13, { color: def.piel, seg: 12, sx: 0.95, sy: 1.3, sz: 0.45 }); // pecho abierto
    c.caja(0.025, 0.22, 0.02, 0, 0.88, -0.165, { color: '#94a3b8' }); // cremallera baja
    c.esf(0.055, 0, 1.1, 0.165, { color: '#dc2626', seg: 12, sy: 0.75, sz: 0.3, sombra: 0.25 }); // abanico Uchiha
    c.esf(0.055, 0, 1.045, 0.165, { color: '#f8fafc', seg: 12, sy: 0.7, sz: 0.3, sombra: 0.25 });
    c.aro(0.185, 0.033, 0, 0.76, 0, { color: '#7c3aed', seg: 22, rx: Math.PI / 2, sx: 0.98, sz: 0.84 });
    c.aro(0.185, 0.029, 0, 0.705, 0, { color: '#6d28d9', seg: 22, rx: Math.PI / 2, sx: 0.98, sz: 0.84 });
    lazo(c, 0, 0.78, 0.19, 1.35, '#7c3aed', { atras: true, colas: true });
    katana(c, [0.14, 1.18, 0.22], [0.45, 0.8, 0.15], { vaina: '#1f2937', mango: '#312e81', cordon: '#7c3aed', largo: 0.6 });
  } else if (ex === 'tres-katanas') { // Zoro: camisa abierta, haramaki, 3 katanas
    c.esf(0.11, 0, 1.06, -0.11, { color: def.piel, seg: 12, sx: 1.15, sy: 1.25, sz: 0.42 });
    for (const lado of [-1, 1])
      c.superficie([
        [[lado * 0.08, 1.24, -0.13], [lado * 0.23, 1.16, -0.07]],
        [[lado * 0.12, 0.95, -0.155], [lado * 0.26, 0.95, -0.06]],
        [[lado * 0.13, 0.8, -0.145], [lado * 0.26, 0.8, -0.05]],
      ], { color: '#f4f1e8' });
    c.caja(0.013, 0.34, 0.012, -0.01, 1.04, -0.175, { color: '#c98a68', rz: 0.62, sombra: 0.3 }); // cicatriz larga del pecho
    c.cil(0.2, 0.21, 0.2, 0, 0.72, 0, { color: '#166534', seg: 20, sx: ancho * 1.0, sz: 0.83 }); // haramaki verde
    for (const dy of [0.66, 0.72, 0.78]) c.aro(0.205, 0.008, 0, dy, 0, { color: '#14532d', seg: 22, rx: Math.PI / 2, sx: ancho, sz: 0.83 });
    const vainas = ['#f4f1e8', '#111827', '#7c2d12']; // blanca, negra y roja
    for (let i = 0; i < 3; i++)
      katana(c, [0.26 + i * 0.035, 0.84 - i * 0.055, -0.12 + i * 0.06], [0.3, 0.52, -0.8],
        { vaina: vainas[i], mango: ['#7c2d12', '#26221f', '#991b1b'][i], cordon: '#c8a24a', largo: 0.64 });
  } else if (ex === 'sombrero-paja') { // Luffy: chaleco rojo abierto y faja amarilla
    c.esf(0.115, 0, 1.04, -0.11, { color: def.piel, seg: 12, sx: 1.2, sy: 1.35, sz: 0.42 }); // pecho al aire
    for (const rz of [0.7, -0.7]) // cicatriz en X del pecho
      c.caja(0.014, 0.17, 0.012, 0, 1.08, -0.172, { color: '#c98a68', rz, sombra: 0.3 });
    for (const lado of [-1, 1]) {
      c.superficie([
        [[lado * 0.11, 1.22, -0.13], [lado * 0.24, 1.14, -0.07]],
        [[lado * 0.15, 0.95, -0.155], [lado * 0.26, 0.95, -0.06]],
        [[lado * 0.16, 0.8, -0.145], [lado * 0.26, 0.8, -0.05]],
      ], { color: '#d92323' });
      for (const dy of [1.08, 0.95]) c.esf(0.019, lado * 0.17, dy, -0.16, { color: '#facc15', seg: 8, sz: 0.5 }); // botones dorados
    }
    c.cil(0.195, 0.205, 0.14, 0, 0.72, 0, { color: '#facc15', seg: 20, sx: 1.0, sz: 0.83 }); // faja
    c.caja(0.06, 0.18, 0.018, 0.14, 0.58, -0.14, { color: '#eab308', rz: -0.2 });
  } else if (ex === 'banda-ninja') { // Naruto / Hinata: chaqueta con cremallera y cuello
    const cuello = def.nombre === 'Naruto' ? '#1f2937' : '#c7d2fe';
    c.cil(0.125, 0.165, 0.18, 0, 1.23, 0, { color: cuello, seg: 18, sz: 0.85 });
    c.caja(0.028, 0.44, 0.02, 0, 0.99, -0.165, { color: cuello });
    c.caja(0.02, 0.05, 0.025, 0, 1.14, -0.17, { color: '#cbd5e1' }); // tirador
    if (def.nombre === 'Naruto') {
      for (const lado of [-1, 1]) c.esf(0.105, lado * 0.19, 1.15, 0, { color: '#1f2937', seg: 12, sy: 0.82 }); // hombros negros
      c.esf(0.19, 0, 1.14, -0.055, { color: '#1f2937', seg: 16, sx: 1.08, sy: 0.58, sz: 0.78 }); // pecho/hombros negros
      c.caja(0.028, 0.44, 0.02, 0, 0.99, -0.172, { color: '#111827' }); // cremallera sobre el negro
      emblema(c, 0, 1.0, 0.168, 0.08, '#dc2626', '#f8fafc', true); // espiral roja en la espalda
      cinturon(c, def, '#1f2937', { hebilla: '#cbd5e1' });
    } else { // Hinata: capucha caída y cremallera de la chaqueta lavanda
      c.aro(0.15, 0.05, 0, 1.2, 0.06, { color: '#c4b5fd', seg: 18, rx: Math.PI / 2.6, sz: 0.95 });
      cinturon(c, def, '#312e81', {});
    }
  } else if (ex === 'diadema-rosa') { // Sakura: top qipao con ribete blanco
    c.cil(0.11, 0.14, 0.13, 0, 1.25, 0, { color: '#dc2626', seg: 16, sz: 0.85 });
    c.aro(0.115, 0.012, 0, 1.31, 0, { color: '#f8fafc', seg: 18, rx: Math.PI / 2, sz: 0.85 });
    emblema(c, 0, 1.08, 0.165, 0.07, '#f8fafc', '#dc2626', true); // círculo en la espalda
    c.caja(0.022, 0.34, 0.018, 0, 0.95, -0.165, { color: '#f8fafc' });
    cinturon(c, def, '#7f1d1d', { hebilla: '#cbd5e1' });
    plisado(c, 0, 0.72, 0.5, 0.185, 0.27, { color: def.falda, pliegues: 12, sx: 0.98 }); // falda-delantal rosa
    c.caja(0.2, 0.3, 0.02, 0, 0.58, -0.21, { color: '#f472b6', rx: 0.18 }); // panel del delantal
    c.cil(0.19, 0.2, 0.1, 0, 0.5, 0, { color: '#1f2937', seg: 18, sx: 0.95, sz: 0.82 }); // shorts negros
  } else if (ex === 'monopatin') { // Killua: camiseta azul sobre manga larga blanca
    c.cil(0.105, 0.14, 0.2, 0, 1.27, 0, { color: '#1d4ed8', seg: 16, sz: 0.85 }); // cuello alto
    c.aro(0.11, 0.014, 0, 1.36, 0, { color: '#60a5fa', seg: 16, rx: Math.PI / 2, sz: 0.85 });
    c.cil(0.19, 0.2, 0.09, 0, 0.68, 0, { color: '#f8fafc', seg: 20, sx: 0.92, sz: 0.82 }); // bajo blanco
    c.caja(0.42, 0.74, 0.035, 0, 0.98, 0.24, { color: '#facc15', rz: 0.18 }); // monopatín a la espalda
    c.caja(0.36, 0.66, 0.012, 0, 0.98, 0.265, { color: '#eab308', rz: 0.18 });
    c.caja(0.09, 0.6, 0.014, 0, 0.98, 0.275, { color: '#dc2626', rz: 0.18 }); // franja del monopatín
    for (const dy of [0.72, 1.24]) for (const dx of [-0.14, 0.14])
      c.cil(0.045, 0.045, 0.04, dx + (dy - 0.98) * -0.18, dy, 0.28, { color: '#1f2937', seg: 12, rx: Math.PI / 2 });
  } else if (ex === 'traje') { // Sanji
    c.caja(0.17, 0.44, 0.03, 0, 1.01, -0.145, { color: '#f8fafc' });
    for (const lado of [-1, 1])
      c.superficie([
        [[lado * 0.05, 1.26, -0.14], [lado * 0.2, 1.18, -0.1]],
        [[lado * 0.1, 0.98, -0.165], [lado * 0.24, 0.98, -0.08]],
        [[lado * 0.11, 0.78, -0.155], [lado * 0.23, 0.78, -0.07]],
      ], { color: '#1c2130' });
    c.caja(0.05, 0.34, 0.022, 0, 1.02, -0.17, { color: '#111827' }); // corbata
    c.cono(0.045, 0.09, 0, 0.82, -0.17, { color: '#111827', seg: 10, rx: Math.PI, sz: 0.4 });
    c.caja(0.07, 0.045, 0.015, -0.14, 1.1, -0.15, { color: '#f8fafc', rz: 0.2 }); // pañuelo
    for (const dy of [0.98, 0.88]) for (const lado of [-1, 1])
      c.esf(0.014, lado * 0.075, dy, -0.168, { color: '#c8a24a', seg: 8, sz: 0.5 }); // botones
    cinturon(c, def, '#111827', { hebilla: '#c8a24a' });
  } else if (ex === 'chaqueta') { // Trunks / Todoroki
    c.cil(0.12, 0.155, 0.15, 0, 1.24, 0, { color: oscurece(def.torso, 0.18).getStyle(), seg: 16, sz: 0.85 });
    c.caja(0.02, 0.46, 0.02, 0, 0.99, -0.165, { color: def.nombre === 'Trunks' ? '#8a94c8' : def.acento });
    if (def.nombre === 'Trunks') {
      c.caja(0.19, 0.42, 0.03, 0, 1.0, -0.152, { color: '#111827' }); // camiseta negra
      c.cil(0.195, 0.2, 0.07, 0, 0.82, 0, { color: oscurece(def.torso, 0.2).getStyle(), seg: 18, sx: 0.98, sz: 0.82 }); // bajo corto de la chaqueta
      emblema(c, -0.12, 1.12, -0.15, 0.045, '#f8fafc', '#312e81');
      emblema(c, 0, 1.04, 0.168, 0.08, '#f8fafc', '#312e81', true); // logo en la espalda
      c.caja(0.07, 0.6, 0.025, 0.02, 1.02, -0.16, { color: '#7c2d12', rz: -0.55 }); // correa
      katana(c, [0.15, 1.3, 0.24], [0.5, 0.85, 0.1], { vaina: '#312e81', mango: '#1f2937', cordon: '#facc15', largo: 0.72 });
      cinturon(c, def, '#7c2d12', { hebilla: '#c8a24a' });
    } else {
      for (const lado of [-1, 1]) c.caja(0.065, 0.26, 0.025, lado * 0.115, 1.0, -0.152, { color: '#f8fafc' }); // arnés blanco
      cinturon(c, def, '#f8fafc', { hebilla: '#94a3b8' });
      for (const dx of [-0.12, -0.06, 0.06, 0.12]) c.cil(0.022, 0.022, 0.07, dx, 0.72, -0.165, { color: '#94a3b8', seg: 10 }); // cápsulas
    }
  } else if (ex === 'capucha' || ex === 'capucha-roja') { // Deku / Yuji
    const colCapucha = ex === 'capucha-roja' ? '#dc2626' : '#14532d';
    c.aro(0.145, 0.055, 0, 1.22, 0.05, { color: colCapucha, seg: 18, rx: Math.PI / 2.6, sz: 0.95 });
    c.superficie([
      [[-0.16, 1.24, 0.12], [0, 1.28, 0.16], [0.16, 1.24, 0.12]],
      [[-0.18, 1.02, 0.17], [0, 1.0, 0.21], [0.18, 1.02, 0.17]],
    ], { color: colCapucha });
    if (def.nombre === 'Deku') {
      for (const lado of [-1, 1]) { // orejas de la máscara caída
        mechon(c, [lado * 0.1, 1.24, 0.13], [lado * 0.35, 0.9, 0.35], 0.16, 0.04, { color: '#14532d', plano: 0.6 });
        c.caja(0.085, 0.12, 0.025, lado * 0.12, 0.92, -0.152, { color: '#14532d' }); // bolsillos
      }
      cinturon(c, def, '#dc2626', { hebilla: '#f8fafc', alto: 0.1 });
      c.caja(0.17, 0.09, 0.04, 0, 1.19, -0.145, { color: '#9ca3af' }); // respirador al cuello
      for (let i = 0; i < 4; i++) c.caja(0.012, 0.05, 0.012, -0.045 + i * 0.03, 1.19, -0.168, { color: '#374151' }); // rejilla
    } else {
      c.aro(0.165, 0.065, 0, 1.2, 0.07, { color: '#b91c1c', seg: 18, rx: Math.PI / 2.6, sz: 0.95 }); // capucha roja mayor
      c.caja(0.026, 0.42, 0.02, 0, 1.0, -0.165, { color: '#dc2626' });
      cinturon(c, def, '#111827', { hebilla: '#cbd5e1' });
    }
  } else if (ex === 'venda-ojos') { // Gojo: uniforme oscuro de cuello alto
    c.cil(0.12, 0.155, 0.26, 0, 1.28, 0, { color: '#151a26', seg: 18, sz: 0.85 });
    c.caja(0.026, 0.44, 0.02, 0, 1.0, -0.165, { color: '#0d1119' });
    for (const dy of [1.12, 0.98]) c.esf(0.02, 0.07, dy, -0.16, { color: '#c8a24a', seg: 8, sz: 0.5 });
    cinturon(c, def, '#111827', { hebilla: '#475569' });
  } else if (ex === 'tatuaje') { // Nami: top con ribete y cinturón
    c.aro(0.17, 0.02, 0, 1.18, 0, { color: '#f8fafc', seg: 20, rx: Math.PI / 2, sx: 0.95, sz: 0.8 });
    c.cil(0.185, 0.19, 0.07, 0, 0.8, 0, { color: '#f8fafc', seg: 20, sx: 0.92, sz: 0.82 });
    cinturon(c, def, '#92400e', { hebilla: '#c8a24a' });
    c.cil(0.02, 0.02, 0.92, 0.05, 1.0, 0.23, { color: '#2563eb', seg: 10, rz: 0.62 }); // Clima-Tact
    c.esf(0.045, -0.21, 1.37, 0.23, { color: '#38bdf8', seg: 10 });
    c.esf(0.045, 0.31, 0.63, 0.23, { color: '#f97316', seg: 10 });
  } else if (ex === 'ojeras') { // L: jersey blanco holgado
    c.torno([[0.001, 0.5], [0.165, 0.54], [0.19, 0.66], [0.175, 0.85], [0.19, 1.05], [0.185, 1.18], [0.1, 1.27], [0.001, 1.29]],
      0, 0, 0, { color: '#f4f6fa', seg: 20, sx: 0.98, sz: 0.84 });
    c.aro(0.11, 0.028, 0, 1.26, 0, { color: '#e2e8f0', seg: 16, rx: Math.PI / 2, sz: 0.85 });
    for (const dy of [0.62, 0.68]) c.aro(0.195, 0.009, 0, dy, 0, { color: '#dbe2ec', seg: 20, rx: Math.PI / 2, sx: 0.98, sz: 0.84 });
    c.esf(0.16, 0, 1.14, 0.1, { color: '#eef1f6', seg: 14, sx: 1.05, sy: 0.8, sz: 0.75 }); // espalda encogida
    for (const lado of [-1, 1]) c.caja(0.07, 0.09, 0.015, lado * 0.1, 0.56, -0.145, { color: '#2f4fb8', rz: lado * 0.15 }); // bolsillos
  } else {
    cinturon(c, def, def.acento, { hebilla: '#cbd5e1' });
  }
  return c;
}

// ---------- brazos y manos ----------
// Brazo superior + codo + antebrazo con manga según tipo (sin/corta/
// larga/doble/ancha) y mano con palma, cuatro dedos y pulgar.
function mano(c, def, color) {
  c.esf(0.056, 0, -0.525, 0, { color, seg: 10, sx: 0.88, sy: 1.12, sz: 0.48 }); // palma
  const dedos = [[-0.033, 0.05], [-0.011, 0.058], [0.011, 0.054], [0.033, 0.044]];
  for (const [dx, l] of dedos)
    c.capsula(0.0105, l, dx, -0.585 - l / 4, -0.004, { color, seg: 6, rz: dx * 2.4 });
  c.capsula(0.012, 0.04, -0.052, -0.53, -0.014, { color, seg: 6, rz: 0.75, rx: -0.3 }); // pulgar (se espeja con el lado al construir)
}
export function brazoAnime(def, lado) {
  const c = new PiezasAnime();
  const fuerte = def.complexion === 'fuerte' ? 1.16 : def.complexion === 'pequena' ? 0.9 : 1;
  const tipo = def.mangaTipo || 'larga';
  const colManga = tipo === 'sin' ? def.piel : tipo === 'doble' ? def.torso : def.manga;
  const colAnte = tipo === 'larga' ? def.manga : tipo === 'doble' ? def.manga : def.piel;
  const colPuno = tipo === 'larga'
    ? (def.acento === def.manga ? oscurece(def.manga, 0.2).getStyle() : def.acento)
    : colAnte;
  // Un solo torno hombro→muñeca (sin bolas segmentadas) con zonas de
  // color por altura: manga, antebrazo y puño.
  const fin = def.mangaAncha ? -0.3 : -0.5;
  c.torno([[0.001, fin - 0.02], [0.044, fin], [0.052, -0.42], [0.05, -0.34], [0.055, -0.285],
    [0.06, -0.26], [0.062, -0.245], [0.068, -0.15], [0.08, -0.045], [0.072, 0.02], [0.001, 0.05]],
    0, 0, 0, {
      color: colManga, seg: 14, sx: fuerte, sz: fuerte * 0.94,
      pinta: (lx, ly) => {
        if (def.mangaAncha) return ly < -0.245 ? C(colAnte) : null;
        if (ly < -0.455) return C(colPuno);
        if (ly < -0.252) return C(colAnte);
        return null;
      },
    });
  if (tipo === 'corta' || tipo === 'doble') // borde de la manga corta
    c.cil(0.066 * fuerte, 0.07 * fuerte, 0.045, 0, -0.25, 0, { color: oscurece(colManga, 0.16).getStyle(), seg: 14 });
  if (def.mangaAncha) { // manga ancha de gi/kimono/haori con interior oscuro
    c.cil(0.062, 0.115, 0.24, 0, -0.4, 0, { color: def.manga, seg: 16 });
    c.cil(0.098, 0.11, 0.03, 0, -0.505, 0, { color: oscurece(def.manga, 0.45).getStyle(), seg: 16 });
    if (def.extra === 'haori-cuadros') for (let i = 0; i < 4; i++) {
      const th = i / 4 * Math.PI * 2 + 0.4;
      c.caja(0.07, 0.09, 0.02, Math.sin(th) * 0.1, -0.42, Math.cos(th) * 0.1, { color: '#0a2e1a', ry: th });
    }
  }
  // detalles icónicos por personaje
  if (def.nombre === 'Goku') c.cil(0.06, 0.064, 0.13, 0, -0.44, 0, { color: '#1d4ed8', seg: 14 }); // muñequera azul
  if (def.nombre === 'Vegeta') { // guante blanco con vuelta
    c.cil(0.06, 0.068, 0.14, 0, -0.45, 0, { color: '#f8fafc', seg: 14 });
    c.aro(0.064, 0.013, 0, -0.39, 0, { color: '#e2e8f0', seg: 14, rx: Math.PI / 2 });
  }
  if (def.nombre === 'Naruto') c.cil(0.082, 0.072, 0.17, 0, -0.1, 0, { color: '#1f2937', seg: 14 }); // manga negra superior
  if (def.nombre === 'Zoro' && lado < 0) { // bandana verde en el brazo
    c.aro(0.072, 0.026, 0, -0.14, 0, { color: '#166534', seg: 14, rx: Math.PI / 2 });
    c.caja(0.04, 0.14, 0.015, -0.07, -0.24, 0, { color: '#14532d', rz: 0.3 });
  }
  if (def.nombre === 'Nami' && lado < 0) { // tatuaje azul en el hombro
    c.aro(0.04, 0.011, -0.06, -0.09, -0.03, { color: '#2563eb', seg: 12, ry: Math.PI / 2, rz: 0.4, sombra: 0.25 });
    c.esf(0.02, -0.066, -0.14, -0.02, { color: '#2563eb', seg: 8, sx: 0.4, sombra: 0.25 });
  }
  if (def.nombre === 'Sasuke' && lado < 0) c.cil(0.058, 0.062, 0.16, 0, -0.4, 0, { color: '#312e81', seg: 14 }); // calentador
  if (def.nombre === 'Deku') c.cil(0.064, 0.068, 0.1, 0, -0.45, 0, { color: '#d6c9a8', seg: 14 }); // protector
  if (def.nombre === 'Mikasa' || def.nombre === 'Levi') {
    c.aro(0.06, 0.014, 0, -0.2, 0, { color: '#5b3a24', seg: 14, rx: Math.PI / 2 }); // correa del arnés
    c.caja(0.035, 0.13, 0.045, 0, -0.56, 0.01, { color: '#374151', rx: 0.5 }); // empuñadura de la hoja
  }
  if (def.nombre === 'Sailor Moon') { // guante blanco hasta el codo con ribete rojo
    c.cil(0.058, 0.062, 0.24, 0, -0.4, 0, { color: '#f8fafc', seg: 14 });
    c.aro(0.062, 0.016, 0, -0.29, 0, { color: '#dc2626', seg: 14, rx: Math.PI / 2 });
  }
  if (def.nombre === 'Sakura') c.cil(0.056, 0.06, 0.2, 0, -0.42, 0, { color: '#111827', seg: 14 }); // guante negro
  if (def.nombre === 'Killua') for (const [dx, dy, rz] of [[0.07, -0.36, 0.7], [-0.07, -0.44, -0.6], [0.06, -0.52, 0.9]])
    c.caja(0.014, 0.11, 0.014, dx, dy, -0.03, { color: '#7dd3fc', rz, sombra: 0 }); // chispas eléctricas
  if (def.nombre === 'Nami' && lado > 0) { // Log Pose en la muñeca
    c.aro(0.055, 0.014, 0, -0.47, 0, { color: '#92400e', seg: 14, rx: Math.PI / 2 });
    c.esf(0.032, 0, -0.47, -0.055, { color: '#bae6fd', seg: 10, sz: 0.7, sombra: 0.15 });
  }
  if (def.nombre === 'Tanjiro' || def.nombre === 'Nezuko') // puño del haori/kimono con borde
    c.aro(0.105, 0.018, 0, -0.5, 0, { color: def.nombre === 'Tanjiro' ? '#0a2e1a' : '#4a2c35', seg: 16, rx: Math.PI / 2 });
  const colMano = def.guantes || def.piel;
  // la mano se construye espejada según el lado para el pulgar interior
  const m = new PiezasAnime(); mano(m, def, colMano);
  for (const g of m.partes) {
    if (lado > 0) { g.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1)); g.index.array.reverse(); }
    c.partes.push(g);
  }
  return c;
}

// ---------- piernas y calzado ----------
// Muslo + rodilla + gemelo con pantalón/shorts/falda/hakama y calzado
// por personaje: botas altas, sandalias con dedos, zapatillas con
// cordones, zapatos de traje o pies descalzos (L).
const BOTAS = ['Goku', 'Vegeta', 'Sailor Moon', 'Mikasa', 'Levi', 'Trunks', 'Sakura', 'Zoro'];
const SANDALIAS = ['Naruto', 'Tanjiro', 'Nezuko', 'Kenshin', 'Hinata', 'Luffy', 'Ichigo'];
function zapato(c, def, largo, tipo) {
  const y = -largo;
  if (tipo === 'descalzo') {
    c.esf(0.07, 0, y + 0.035, -0.045, { color: def.piel, seg: 12, sx: 0.78, sy: 0.5, sz: 1.6 });
    for (let i = 0; i < 4; i++)
      c.esf(0.016 - i * 0.002, -0.033 + i * 0.022, y + 0.02, -0.155, { color: def.piel, seg: 8, sy: 0.7 });
    return;
  }
  if (tipo === 'sandalia') {
    c.caja(0.115, 0.028, 0.27, 0, y + 0.014, -0.05, { color: '#8a5a34' }); // suela
    c.esf(0.065, 0, y + 0.04, -0.055, { color: def.piel, seg: 12, sx: 0.8, sy: 0.5, sz: 1.55 });
    for (let i = 0; i < 4; i++)
      c.esf(0.015 - i * 0.002, -0.03 + i * 0.02, y + 0.032, -0.165, { color: def.piel, seg: 8, sy: 0.7 });
    const colTira = def.nombre === 'Hinata' ? '#1d4ed8' : def.calzado; // Naruto: sandalias negras
    for (const lado of [-1, 1])
      c.caja(0.028, 0.02, 0.16, lado * 0.032, y + 0.075, -0.09, { color: colTira, ry: lado * 0.35, rx: -0.25 });
    c.cil(0.062, 0.066, 0.07, 0, y + 0.1, 0.01, { color: colTira, seg: 14 }); // tobillo
    return;
  }
  // zapato / zapatilla / bota: suela, empeine redondeado, puntera, talón
  c.caja(0.12, 0.035, 0.27, 0, y + 0.018, -0.05, { color: tipo === 'bota' ? oscurece(def.calzado, 0.25).getStyle() : '#f5efe2' });
  c.esf(0.078, 0, y + 0.062, -0.045, { color: def.calzado, seg: 14, sx: 0.8, sy: 0.62, sz: 1.62 });
  c.esf(0.06, 0, y + 0.05, -0.145, { color: def.nombre === 'Vegeta' || def.nombre === 'Trunks' ? '#f2c14e' : aclara(def.calzado, 0.18).getStyle(), seg: 12, sx: 0.85, sy: 0.6, sz: 0.9 });
  c.caja(0.1, 0.07, 0.06, 0, y + 0.045, 0.065, { color: oscurece(def.calzado, 0.15).getStyle() });
  if (tipo === 'zapatilla') for (let i = 0; i < 3; i++)
    c.caja(0.07, 0.012, 0.02, 0, y + 0.105 - i * 0.008, -0.075 - i * 0.035, { color: '#f8fafc', rx: -0.35, sombra: 0.3 });
  if (tipo === 'bota') {
        const alto = def.nombre === 'Sailor Moon' || def.nombre === 'Mikasa' || def.nombre === 'Levi' ? largo * 0.5 : def.nombre === 'Zoro' ? largo * 0.2 : largo * 0.32;
    c.cil(0.084, 0.09, alto, 0, y + 0.08 + alto / 2, 0.005, { color: def.calzado, seg: 16 });
    c.aro(0.087, 0.016, 0, y + 0.08 + alto, 0.005, { color: def.nombre === 'Sailor Moon' ? '#f8fafc' : aclara(def.calzado, 0.15).getStyle(), seg: 16, rx: Math.PI / 2 });
    if (def.nombre === 'Goku') c.caja(0.05, 0.09, 0.02, 0, y + 0.16, -0.075, { color: '#dc2626' }); // detalle rojo
  }
}
export function piernaAnime(def, lado, largo) {
  const c = new PiezasAnime();
  const fuerte = def.complexion === 'fuerte' ? 1.14 : def.complexion === 'pequena' ? 0.92 : 1;
  const tipoCalzado = def.nombre === 'L' ? 'descalzo'
    : BOTAS.includes(def.nombre) ? 'bota'
    : SANDALIAS.includes(def.nombre) ? 'sandalia' : 'zapatilla';
  if (def.hakama) { // Kenshin: hakama plisado por pierna
    plisado(c, 0, -0.02, -largo * 0.9, 0.1, 0.165, { color: def.piernas, pliegues: 8, seg: 28, sz: 0.92 });
    c.capsula(0.05, largo * 0.2, 0, -largo * 0.86, 0, { color: def.piel, seg: 10 });
    zapato(c, def, largo, tipoCalzado);
    return c;
  }
  const conFalda = def.falda || def.faldaLarga;
  const vendas = def.nombre === 'Tanjiro' || def.nombre === 'Nezuko';
  // Un solo torno cadera→tobillo con muslo, rodilla y gemelo en el
  // perfil y zonas de color: pantalón/short, piel, vendas, calcetín.
  const L = largo;
  c.torno([[0.001, -L * 0.94], [0.045, -L * 0.92], [0.052, -L * 0.82], [0.066, -L * 0.68],
    [0.06, -L * 0.58], [0.056, -L * 0.52], [0.07, -L * 0.44], [0.082, -L * 0.3],
    [0.088, -L * 0.14], [0.082, -0.01], [0.001, 0.035]],
    0, 0, 0, {
      color: conFalda ? def.piel : def.piernas, seg: 15, sx: fuerte, sz: fuerte * 0.94,
      pinta: (lx, ly) => {
        const t = -ly / L;
        if (vendas && t > 0.6) return C('#f1ead8');
        if (def.nombre === 'Sakura' && t > 0.68) return C('#334155');
        if (def.shorts && t > 0.45) return C(def.piel);
        if (!def.shorts && !conFalda && t > 0.87) return oscurece(def.piernas, 0.16);
        return null;
      },
    });
  if (def.shorts) // bajo del short: Luffy con ribete blanco peludo, resto enrollado
    c.cil(0.078 * fuerte, 0.084 * fuerte, def.nombre === 'Luffy' ? 0.07 : 0.055, 0, -L * 0.44, 0,
      { color: def.nombre === 'Luffy' ? '#f8fafc' : oscurece(def.piernas, 0.18).getStyle(), seg: 16 });
  if (def.nombre === 'Goku') // pantalón holgado metido en la bota azul
    c.cil(0.082, 0.09, L * 0.2, 0, -L * 0.64, 0, { color: def.piernas, seg: 15, sx: fuerte, sz: fuerte * 0.94 });
  if (def.nombre === 'Naruto' && lado > 0) { // bolsa de herramientas
    c.caja(0.085, 0.12, 0.05, 0.09, -L * 0.38, 0.03, { color: '#334155' });
    c.caja(0.085, 0.04, 0.052, 0.09, -L * 0.33, 0.03, { color: '#1f2937' });
    c.aro(0.084, 0.016, 0, -L * 0.38, 0, { color: '#f8fafc', seg: 16, rx: Math.PI / 2 });
  }
  if (vendas) for (const rz of [0.6, -0.6]) // cruces de las vendas
    c.caja(0.016, L * 0.3, 0.012, 0, -L * 0.78, -0.058, { color: '#c9b896', rz });
  if (def.nombre === 'Mikasa' || def.nombre === 'Levi') // correa del arnés en el muslo
    c.aro(0.086, 0.018, 0, -L * 0.32, 0, { color: '#5b3a24', seg: 16, rx: Math.PI / 2 });
  if (def.nombre === 'Deku') // rodillera
    c.esf(0.066, 0, -L * 0.52, -0.028, { color: '#1f2937', seg: 12, sx: 0.95, sy: 0.9, sz: 0.7 });
  if (def.nombre === 'L') c.aro(0.058, 0.018, 0, -L * 0.9, 0, { color: '#5b7fe0', seg: 14, rx: Math.PI / 2 }); // bajo del vaquero
  if (def.nombre === 'Killua') c.cil(0.085, 0.095, 0.16, 0, -L * 0.38, 0, { color: def.piernas, seg: 16 }); // short holgado
  if (def.nombre === 'Sasuke') c.aro(0.06, 0.016, 0, -L * 0.88, 0, { color: '#312e81', seg: 14, rx: Math.PI / 2 }); // calentador de tobillo
  zapato(c, def, largo, tipoCalzado);
  return c;
}
