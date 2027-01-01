// Capa de identidad propia sobre los VRM CC0 de Oficina Zeta.
//
// Sin infringir IP: ningún asset, modelo, logo ni símbolo de terceros.
// Todo lo que hay aquí es geometría procedural genérica (mechones de pelo,
// bandas, sombrero de paja, bufanda, capas, vainas, mochila...) con
// siluetas, peinados y colores que EVOCAN a los personajes del reparto
// sin copiar diseños protegidos. Las piezas se fusionan por color y por
// hueso con colores por vértice: cada personaje suma solo ~3-4 mallas.
//
// Convención del modelo: frente = -Z, cabeza en el hueso C_Head con el
// centro de la cara a ~+0.10 en Y, pecho en C_Chest, cadera en C_Hips.
import * as THREE from './lib/three.module.min.js';
import { mergeGeometries } from './lib/BufferGeometryUtils.js';
import { materialToon } from './toon.js';

// Un solo material con colores por vértice (y otro metálico para placas y
// hojas): cada personaje suma solo ~3-4 mallas aunque lleve 10 colores.
// Mismo lenguaje toon cel + rim que el cuerpo VRM (antes Standard
// contra cuerpo unlit: dos iluminaciones distintas en un personaje).
const MATERIALES = [
  materialToon({ vertexColors: true, side: THREE.DoubleSide,
    transparent: false, opacity: 1, depthWrite: true, depthTest: true,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }, 0.16),
  materialToon({ vertexColors: true, side: THREE.DoubleSide,
    transparent: false, opacity: 1, depthWrite: true, depthTest: true,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }, 0.24),
];
function pintar(geom, colorHex) {
  const c = new THREE.Color(colorHex);
  const n = geom.attributes.position.count;
  const colores = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { colores[i * 3] = c.r; colores[i * 3 + 1] = c.g; colores[i * 3 + 2] = c.b; }
  geom.setAttribute('color', new THREE.BufferAttribute(colores, 3));
  return geom;
}

// Acumulador de geometrías por (hueso, color, brillo) para fusionar.
class Taller {
  constructor() { this.cubos = new Map(); this.geometrias = []; }
  poner(hueso, color, geom, pos = [0, 0, 0], rot = [0, 0, 0], esc = [1, 1, 1], brillo = 0) {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...pos),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
      new THREE.Vector3(...esc));
    geom.applyMatrix4(m);
    pintar(geom, color);
    const clave = hueso + '|' + brillo;
    if (!this.cubos.has(clave)) this.cubos.set(clave, []);
    this.cubos.get(clave).push(geom);
    return this;
  }
  caja(h, c, w, alto, d, pos, rot, brillo) {
    return this.poner(h, c, new THREE.BoxGeometry(w, alto, d), pos, rot, [1, 1, 1], brillo);
  }
  esfera(h, c, r, pos, esc = [1, 1, 1], rot = [0, 0, 0]) {
    return this.poner(h, c, new THREE.SphereGeometry(r, 20, 14), pos, rot, esc);
  }
  cilindro(h, c, rSup, rInf, alto, pos, rot = [0, 0, 0], esc = [1, 1, 1], brillo = 0, seg = 20) {
    return this.poner(h, c, new THREE.CylinderGeometry(rSup, rInf, alto, seg), pos, rot, esc, brillo);
  }
  toro(h, c, r, tubo, pos, rot = [0, 0, 0], esc = [1, 1, 1], brillo = 0) {
    return this.poner(h, c, new THREE.TorusGeometry(r, tubo, 10, 28), pos, rot, esc, brillo);
  }
  // Mechón: cono aplastado que nace en `base` y apunta en `dir` (se normaliza).
  mechon(h, c, base, dir, largo, grosor) {
    const d = new THREE.Vector3(...dir).normalize();
    const centro = new THREE.Vector3(...base).addScaledVector(d, largo * 0.42);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    const geom = new THREE.ConeGeometry(grosor, largo, 12);
    geom.applyMatrix4(new THREE.Matrix4().compose(centro, q, new THREE.Vector3(1, 1, 0.82)));
    pintar(geom, c);
    const clave = h + '|0';
    if (!this.cubos.has(clave)) this.cubos.set(clave, []);
    this.cubos.get(clave).push(geom);
    return this;
  }
  // Mechones en abanico sobre la coronilla: [ánguloZ, inclinaciónFrente, largo]
  abanico(h, c, lista, baseY = 0.17, grosor = 0.052) {
    for (const [ang, frente, largo, dx = 0] of lista) {
      const dir = [Math.sin(ang), Math.cos(ang), -frente];
      this.mechon(h, c, [dx + Math.sin(ang) * 0.045, baseY - Math.abs(Math.sin(ang)) * 0.03, frente * 0.03], dir, largo * 1.18, grosor * 1.28);
    }
    return this;
  }
  // Mechón con volumen (solo Goku/Vegeta, verificacion/diseno-goku-vegeta.md
  // §2): cono deformado de 3 filas con perfil [1,.94,.66,.22], aplanado
  // orientado con base ortonormal (eje Z local = atrás, +Z), curvatura
  // hacia atrás y degradado por vértice sombra→base→banda de brillo frontal
  // →punta oscurecida. Sin assets ni símbolos: geometría genérica propia.
  mechon2(h, base, dir, largo, grosor, { color, brillo, sombra,
      plano = 0.72, curva = 0, giro = 0, seg = 9 } = {}) {
    const geom = new THREE.ConeGeometry(grosor, largo, seg, 3);
    const pos = geom.attributes.position, nor = geom.attributes.normal;
    const cBase = new THREE.Color(color), cBrillo = new THREE.Color(brillo || color);
    const cSombra = new THREE.Color(sombra || color), c = new THREE.Color();
    const colores = new Float32Array(pos.count * 3);
    const perfil = [1, 0.94, 0.66, 0.22];
    for (let i = 0; i < pos.count; i++) {
      const t = Math.max(0, Math.min(1, pos.getY(i) / largo + 0.5)); // 0 base → 1 punta
      const fila = Math.min(2, Math.floor(t * 3)), ft = t * 3 - fila;
      const radio = perfil[fila] + (perfil[fila + 1] - perfil[fila]) * ft;
      // El cono ya estrecha como (1-t): reescalar al perfil deseado.
      const f = t >= 0.999 ? 0 : radio / Math.max(0.08, 1 - t);
      pos.setX(i, pos.getX(i) * f * 1.15);
      pos.setZ(i, pos.getZ(i) * f * plano + curva * t * t * largo);
      c.copy(cBase);
      if (t < 0.2) c.lerp(cSombra, (0.2 - t) / 0.2);
      const banda = Math.exp(-(((t - 0.52) / 0.16) ** 2)) *
        Math.max(0, Math.min(1, -nor.getZ(i))); // solo cara frontal (-Z)
      c.lerp(cBrillo, banda * 0.85);
      if (t > 0.88) c.multiplyScalar(0.88);
      colores[i * 3] = c.r; colores[i * 3 + 1] = c.g; colores[i * 3 + 2] = c.b;
    }
    geom.setAttribute('color', new THREE.BufferAttribute(colores, 3));
    geom.computeVertexNormals();
    const y = new THREE.Vector3(...dir).normalize();
    let z = new THREE.Vector3(0, 0, 1).addScaledVector(y, -y.z);
    if (z.lengthSq() < 1e-4) z.set(0, 1, 0).addScaledVector(y, -y.y);
    z.normalize();
    const x = new THREE.Vector3().crossVectors(y, z).normalize();
    z.crossVectors(x, y).normalize();
    if (giro) { // roll del aplanado alrededor del eje del mechón
      const cg = Math.cos(giro), sg = Math.sin(giro);
      const x2 = x.clone().multiplyScalar(cg).addScaledVector(z, sg);
      z.multiplyScalar(cg).addScaledVector(x, -sg); x.copy(x2);
    }
    const m = new THREE.Matrix4().makeBasis(x, y, z);
    m.setPosition(new THREE.Vector3(...base).addScaledVector(y, largo * 0.5 - 0.03));
    geom.applyMatrix4(m);
    const clave = h + '|0';
    if (!this.cubos.has(clave)) this.cubos.set(clave, []);
    this.cubos.get(clave).push(geom);
    return this;
  }
  construir(huesos, sombras) {
    const mallas = [];
    for (const [clave, geoms] of this.cubos) {
      const [hueso, brillo] = clave.split('|');
      if (!huesos[hueso]) continue;
      const fusion = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms, false);
      if (!fusion) continue;
      this.geometrias.push(fusion);
      const malla = new THREE.Mesh(fusion, MATERIALES[+brillo]);
      malla.castShadow = sombras;
      malla.frustumCulled = false;
      huesos[hueso].add(malla);
      mallas.push(malla);
    }
    return mallas;
  }
}

const PIEL = '#eda06f';
const OSCURO = '#17171d';
const BLANCO = '#f8fafc';
const DORADO = '#d9a441';
const PLATA = '#c7d0da';

// ---------- pelo por personaje (silueta genérica evocadora) ----------
function pelo(t, def, movil) {
  // Naruto (N1): rubio más saturado y brillo propio, sin tocar su ficha.
  // Sasuke azul noche y Trunks lila luminoso (diseno-l-sasuke-levi-trunks
  // P0.1), también sin tocar sus fichas; L y Levi conservan su tono mate.
  const c = def.nombre === 'Naruto' ? '#ffd23f'
    : def.nombre === 'Sasuke' ? '#182238'
    : def.nombre === 'Trunks' ? '#a5b4f0' : def.pelo;
  const brillo = def.nombre === 'Naruto' ? '#fff3b0'
    : def.nombre === 'Sasuke' ? '#54688f'
    : def.nombre === 'Trunks' ? '#e3e9ff' : (def.peloBrillo || c);
  const n = def.nombre;
  const paso = movil ? 2 : 1; // en móvil, mitad de mechones secundarios
  // resto-r2: mechones con volumen/degradado (mechon2, como Goku/Vegeta)
  // para el resto del reparto; sombra propia para que el pelo claro
  // (Gojo/Sailor) no se lea plano blanco sobre blanco.
  const SOMBRA_PELO = { Gojo: '#9fb2cc', Sakura: '#c44f80', 'Sailor Moon': '#cf9a10',
    Nezuko: '#120a0e', Sasuke: '#0a0f1e', Levi: '#0c0c10', Zoro: '#175c34',
    Tanjiro: '#4d1420', Vegeta: '#08080c', Naruto: '#d99a16', Kenshin: '#7e2f14' };
  const m2 = (base, dir, largo, grosor, opts = {}) => t.mechon2('head', base, dir,
    largo, grosor, { color: opts.color || c, brillo: opts.brillo || brillo,
      sombra: opts.sombra || SOMBRA_PELO[n] || c, plano: opts.plano ?? 0.68,
      curva: opts.curva || 0, giro: opts.giro || 0, seg: movil ? 7 : 9 });
  // Casquete propio con volumen: el pelo base del VRM se oculta en
  // vrm-modelo.js, así que la silueta la manda esta capa, no la base.
  if (n === 'Goku' || n === 'Vegeta') {
    // Casquete diferenciado (diseno-goku-vegeta.md §2): media esfera con
    // recorte que despeja la frente; sin elipsoide de brillo (lo ponen las
    // bandas de mechon2). Goku ancho/bajo, Vegeta estrecho/alto con entradas.
    const g = n === 'Goku';
    const casq = new THREE.SphereGeometry(g ? 0.126 : 0.120, 18, 12, 0,
      Math.PI * 2, 0, (g ? 0.50 : 0.44) * Math.PI);
    t.poner('head', c, casq, g ? [0, 0.158, 0.030] : [0, 0.168, 0.038],
      [g ? 0.10 : -0.06, 0, 0], g ? [1.04, 0.92, 1.0] : [0.94, 1.02, 1.0]);
    t.esfera('head', c, g ? 0.112 : 0.106, g ? [0, 0.095, 0.058] : [0, 0.10, 0.062],
      g ? [1.0, 0.95, 0.9] : [0.92, 1.0, 0.9]); // cogote
    for (const sd of [-1, 1])
      t.esfera('head', c, g ? 0.066 : 0.060,
        [sd * (g ? 0.100 : 0.092), g ? 0.110 : 0.115, g ? 0.018 : 0.022],
        g ? [0.5, 1.0, 0.92] : [0.48, 1.05, 0.9]); // laterales
  } else if (n === 'Yusuke') {
    // Solo cogote bajo: el casquete genérico bajaría hasta las cejas y
    // taparía la frente despejada del engominado (casquete propio abajo).
    t.esfera('head', c, 0.115, [0, 0.10, 0.06], [1.02, 0.95, 0.92]); // cogote
  } else if (n === 'Vash') {
    t.esfera('head', c, 0.124, [0, 0.165, 0.042], [1.0, 0.86, 1.0]);
    t.esfera('head', c, 0.115, [0, 0.10, 0.055], [1.02, 0.95, 0.92]); // cogote
    for (const sd of [-1, 1]) // laterales rapados, tono raíz más oscuro
      t.esfera('head', '#d9a83a', 0.06, [sd * 0.105, 0.13, 0.01], [0.45, 0.8, 0.9]);
    // banda de brillo anime sobre la coronilla
    t.esfera('head', brillo, 0.105, [-0.03, 0.218, -0.01], [0.55, 0.2, 0.65]);
  } else if (n === 'L') {
    // P0.1: coronilla aplastada y mate, sin banda de brillo: maraña caída,
    // no puntas altas. Laterales con volumen hasta la mandíbula.
    t.esfera('head', c, 0.124, [0, 0.155, 0.042], [1.04, 0.78, 1.04]);
    t.esfera('head', c, 0.115, [0, 0.095, 0.055], [1.05, 0.95, 0.92]); // cogote
    for (const sd of [-1, 1])
      t.esfera('head', c, 0.075, [sd * 0.10, 0.10, 0.02], [0.55, 1.15, 0.95]); // laterales
  } else if (n === 'Levi') {
    // P0.1 undercut: laterales y cogote rapados en tono más claro pegados
    // al cráneo, solo la parte superior con volumen. Sin banda de brillo.
    t.esfera('head', '#3a3a42', 0.105, [0, 0.105, 0.045], [0.92, 0.8, 0.95]); // rapado
    for (const sd of [-1, 1])
      t.esfera('head', '#3a3a42', 0.07, [sd * 0.095, 0.11, 0.02], [0.45, 0.85, 0.9]);
    t.esfera('head', c, 0.118, [0, 0.185, 0.02], [0.95, 0.62, 1.0]); // parte superior
  } else if (n === 'Sasuke') {
    // Casquete azul noche sin banda: el brillo frío va solo en el cogote.
    t.esfera('head', c, 0.124, [0, 0.165, 0.042], [1.0, 0.86, 1.0]);
    t.esfera('head', c, 0.115, [0, 0.10, 0.055], [1.02, 0.95, 0.92]); // cogote
    for (const sd of [-1, 1])
      t.esfera('head', c, 0.07, [sd * 0.098, 0.115, 0.02], [0.55, 1.05, 0.95]); // laterales
  } else if (n !== 'Luffy') {
    // Kenshin: casquete rebajado (frente despejada en V, sin banda de
    // brillo central); Ichigo/Zoro: sin banda (brillo en un mechón).
    // Zoro: laterales cortos y el de los pendientes recortado (P0).
    if (n === 'Kenshin') t.esfera('head', c, 0.124, [0, 0.15, 0.05], [1.0, 0.78, 1.0]);
    else t.esfera('head', c, 0.124, [0, 0.165, 0.042], [1.0, 0.86, 1.0]);
    t.esfera('head', c, 0.115, [0, 0.10, 0.055], [1.02, 0.95, 0.92]); // cogote
    for (const sd of [-1, 1]) {
      if (n === 'Zoro') t.esfera('head', c, 0.06, [sd * 0.098, sd < 0 ? 0.13 : 0.12, 0.02],
        [0.5, sd < 0 ? 0.9 : 1.0, 0.9]); // laterales cortos (cepillo)
      else t.esfera('head', c, 0.07, [sd * 0.098, 0.115, 0.02], [0.55, 1.05, 0.95]); // laterales
    }
    // r3: el resto lleva el brillo en la banda de mechon2, no en una
    // esfera sobre la coronilla (se leia casco/capacete en Sakura/Gojo).
    if (!['Kenshin', 'Ichigo', 'Zoro', 'Naruto', 'Sakura', 'Sailor Moon',
      'Nezuko', 'Tanjiro', 'Gojo'].includes(n)) // banda de brillo anime
      t.esfera('head', brillo, 0.105, [-0.03, 0.218, -0.01], [0.55, 0.2, 0.65]);
  }
  if (n === 'Goku' || n === 'Vegeta') {
    // Tablas §3/§4: [base, dir, largo, grosor, plano, curva, giro, 2ª?, soloBrillo?, pareja?]
    // En móvil se omiten las 2ª y seg=5 (§2/§7.3); la silueta no cambia.
    const seg = movil ? 7 : 9;
    const sombra = n === 'Goku' ? '#0c0c10' : '#08080c';
    const tabla = n === 'Goku' ? [
      // Abanico ancho asimétrico en 3 capas, frente despejada en M, sin flequillo.
      [[-0.018, 0.205, -0.020], [-0.28, 1, -0.10], 0.34, 0.066, 0.78, -0.05, 0],
      [[0.052, 0.195, -0.012], [0.58, 0.92, -0.08], 0.29, 0.060, 0.78, -0.04, 0.2],
      [[-0.082, 0.180, -0.008], [-0.88, 0.70, -0.05], 0.27, 0.058, 0.74, -0.03, -0.3],
      [[0.096, 0.165, 0.000], [1.08, 0.52, 0.00], 0.24, 0.054, 0.72, -0.02, 0.45],
      [[-0.112, 0.140, 0.012], [-1.28, 0.30, 0.06], 0.22, 0.050, 0.70, 0, -0.55],
      [[0.112, 0.132, 0.018], [1.22, 0.24, 0.10], 0.20, 0.048, 0.70, 0, 0.55],
      [[-0.045, 0.195, 0.058], [-0.45, 0.92, 0.40], 0.28, 0.058, 0.76, 0.06, -0.2],
      [[0.040, 0.188, 0.062], [0.36, 0.88, 0.48], 0.26, 0.056, 0.76, 0.06, 0.2],
      [[0.000, 0.165, 0.095], [-0.10, 0.72, 0.78], 0.24, 0.054, 0.74, 0.10, 0, 1],
      [[0.066, 0.168, -0.088], [0.34, 0.78, -0.34], 0.13, 0.036, 0.62, -0.04, 0.3, 0, 0, 1],
      [[0.004, 0.182, -0.092], [0.10, 0.62, -0.55], 0.10, 0.032, 0.60, -0.05, 0],
      [[0.118, 0.085, -0.030], [0.16, -1, -0.06], 0.11, 0.030, 0.66, 0.08, 0.4, 0, 0, 1],
      [[-0.030, 0.215, -0.030], [-0.35, 1, -0.12], 0.30, 0.020, 0.55, -0.05, 0, 1, 1],
    ] : [
      // Llama estrecha alta barrida atrás, pico de viuda y entradas (hueco V7-V8).
      [[0, 0.212, 0.020], [0, 1, 0.46], 0.40, 0.060, 0.66, 0.16, 0],
      [[0.054, 0.200, 0.020], [0.34, 1, 0.44], 0.36, 0.056, 0.66, 0.16, 0.15, 0, 0, 1],
      [[0.096, 0.175, 0.026], [0.70, 0.88, 0.42], 0.30, 0.052, 0.64, 0.14, 0.35, 0, 0, 1],
      [[0.118, 0.140, 0.034], [0.98, 0.60, 0.40], 0.23, 0.046, 0.62, 0.12, 0.5, 0, 0, 1],
      [[0, 0.190, 0.082], [0, 0.82, 0.88], 0.30, 0.054, 0.68, 0.18, 0, 1],
      [[0.042, 0.195, 0.066], [0.30, 0.85, 0.70], 0.27, 0.050, 0.66, 0.16, 0.2, 0, 0, 1],
      [[0, 0.205, -0.082], [0, -0.88, -0.38], 0.13, 0.030, 0.55, 0.04, 0],
      [[0.084, 0.178, -0.072], [0.48, 0.82, -0.22], 0.14, 0.034, 0.60, 0.02, 0.3, 0, 0, 1],
      [[0.104, 0.095, -0.018], [0.12, -1, 0.02], 0.09, 0.027, 0.64, 0.06, 0.4, 0, 0, 1],
      [[0.016, 0.220, 0.010], [0.18, 1, 0.42], 0.34, 0.018, 0.52, 0.16, 0, 1, 1],
    ];
    for (const [base, dir, largo, grosor, plano, curva, giro, segunda, soloBrillo, pareja] of tabla) {
      if (movil && segunda) continue;
      for (const sd of pareja ? [-1, 1] : [1]) {
        if (movil && n === 'Vegeta' && pareja && base[1] === 0.195 && sd < 0) continue; // V6 izq. 2ª
        t.mechon2('head', [sd * base[0], base[1], base[2]],
          [sd * dir[0], dir[1], dir[2]], largo, grosor,
          { color: soloBrillo ? brillo : c, brillo, sombra: soloBrillo ? c : sombra,
            plano, curva, giro: sd * giro, seg });
      }
    }
  } else if (n === 'Gojo') {
    // resto-r2: puntas altas con volumen y sombra azulada (antes conos
    // blancos planos que se perdían contra el fondo claro de la oficina).
    const blanco = '#e8eef7';
    m2([0, 0.20, 0.01], [-0.12, 1, 0.18], 0.30, 0.056, { color: blanco });
    for (const sd of [-1, 1]) {
      m2([sd * 0.055, 0.195, 0.01], [sd * 0.42, 1, 0.16], 0.28, 0.052, { color: blanco, giro: sd * 0.2 });
      m2([sd * 0.095, 0.175, 0.02], [sd * 0.82, 0.78, 0.14], 0.23, 0.048, { color: blanco, giro: sd * 0.4 });
      m2([sd * 0.115, 0.14, 0.03], [sd * 0.95, 0.5, 0.12], 0.19, 0.046, { color: blanco, giro: sd * 0.55 });
      m2([sd * 0.05, 0.19, 0.07], [sd * 0.35, 0.85, 0.55], 0.27, 0.052, { color: blanco });
      m2([sd * 0.07, 0.205, -0.06], [sd * 0.3, -0.45, -0.7], 0.15, 0.04, { color: blanco }); // flequillo sobre la venda
    }
    m2([0.01, 0.205, -0.065], [0.08, -0.5, -0.75], 0.16, 0.042, { color: blanco });
    m2([0, 0.18, 0.09], [0, 0.7, 0.8], 0.25, 0.052, { color: blanco }); // cogote
    // r3: segunda capa azulada mas corta entre puntas (profundidad, no
    // corona blanca plana) y flequillo en 3 puntas sobre la venda.
    for (const sd of [-1, 1]) {
      m2([sd * 0.035, 0.20, 0.045], [sd * 0.25, 1, 0.35], 0.26, 0.046,
        { color: '#c9d6ea', brillo: '#ffffff', sombra: '#8fa5c4' });
      m2([sd * 0.10, 0.16, 0.045], [sd * 0.85, 0.62, 0.3], 0.20, 0.042,
        { color: '#c9d6ea', brillo: '#ffffff', sombra: '#8fa5c4' });
      m2([sd * 0.045, 0.20, -0.075], [sd * 0.30, -0.62, -0.72], 0.13, 0.036, { color: blanco });
    }
  } else if (n === 'Naruto') {
    // r3: mechones mechon2 con UN solo tono base (#ffd23f de la ficha);
    // antes los extremos iban en #eab308 y un mechon en brillo puro, y
    // se leian mechones de dos rubios. El degradado sombra->brillo de
    // mechon2 da el volumen sin cambiar de tono. 9 puntas radiales,
    // flequillo lateral que deja libre la placa y cogote.
    for (let i = -4; i <= 4; i++) {
      const ang = i * 0.30;
      m2([Math.sin(ang) * 0.055, 0.19 - Math.abs(Math.sin(ang)) * 0.035, 0.01],
        [Math.sin(ang), Math.cos(ang), 0.10 - Math.abs(i) * 0.055],
        (0.23 - Math.abs(i) * 0.016) * 1.18, 0.066, { plano: 0.72, curva: 0.05 });
    }
    for (const s of [-1, 1]) // solo flequillo lateral: ventana para la placa
      m2([s * 0.062, 0.205, -0.075], [s * 0.35, -0.7, -0.55], 0.10, 0.034);
    m2([0, 0.205, -0.06], [0.1, 0.9, -0.35], 0.09, 0.032);
    for (let i = -1; i <= 1; i++) // cogote: silueta de perfil/espalda
      m2([i * 0.04, 0.17, 0.09], [i * 0.4, 0.35, 0.9], 0.15, 0.042);
  } else if (n === 'Ichigo') {
    // P0: puntas anchas barridas hacia atrás en abanico asimétrico,
    // flequillo de 3 puntas largas y patillas largas; la diferencia con
    // Naruto es de forma, no solo de color. Brillo en un mechón barrido.
    t.abanico('head', c, [
      [-1.15, -0.15, 0.24], [-0.7, -0.10, 0.23], [-0.32, -0.02, 0.21], [0.05, 0.05, 0.20],
      [0.45, 0.0, 0.18], [0.9, -0.10, 0.17], [1.3, -0.15, 0.16],
    ], 0.185, 0.054);
    t.mechon('head', c, [0.018, 0.21, -0.07], [0.10, -1, -0.45], 0.17, 0.036); // central entre ojos
    for (const sd of [-1, 1]) {
      t.mechon('head', c, [sd * 0.065, 0.205, -0.07], [sd * 0.35, -1, -0.4], 0.14, 0.034);
      t.mechon('head', c, [sd * 0.105, 0.15, -0.03], [sd * 0.2, -1, -0.1], 0.19, 0.036); // patilla larga
    }
    t.mechon('head', brillo, [-0.02, 0.23, 0.0], [0.25, 0.85, 0.45], 0.18, 0.024);
  } else if (n === 'Killua' || n === 'Yuji') {
    // Puntas cortas en todas direcciones, flequillo puntiagudo.
    const lista = [];
    for (let i = -3; i <= 3; i++) lista.push([i * 0.34, 0.28 - Math.abs(i) * 0.05, 0.21 - Math.abs(i) * 0.014]);
    t.abanico('head', c, lista, 0.185, 0.05);
    for (let i = -2; i <= 2; i += paso)
      t.mechon('head', c, [i * 0.038, 0.205, -0.075], [i * 0.22, -0.75, -0.62], 0.11, 0.032);
    t.mechon('head', brillo, [0.02, 0.21, -0.02], [0.3, 1, 0.1], 0.17, 0.024);
  } else if (n === 'Luffy') {
    // L2: casquete bajo (antes calva de perfil entre ala y oreja), pelo
    // corto despeinado que asoma bajo el ala, patillas y cogote.
    t.esfera('head', c, 0.118, [0, 0.145, 0.030], [1.02, 0.92, 0.98]);
    t.abanico('head', c, [[-0.7, 0.2, 0.13], [-0.3, 0.35, 0.14], [0.15, 0.4, 0.14], [0.6, 0.25, 0.12]], 0.175, 0.045);
    const flequillo = [0.13, 0.10, 0.14, 0.09, 0.12]; // largos desiguales
    for (let i = -2; i <= 2; i++)
      t.mechon('head', c, [i * 0.04, 0.185, -0.085], [i * 0.20, -0.85, -0.50], flequillo[i + 2], 0.03);
    for (const s of [-1, 1]) // patillas hasta la mandíbula
      t.mechon('head', c, [s * 0.105, 0.15, -0.02], [s * 0.3, -1, -0.15], 0.16, 0.038);
    for (let i = -1; i <= 1; i++) // cogote
      t.mechon('head', c, [i * 0.04, 0.16, 0.10], [i * 0.35, -0.6, 0.75], 0.14, 0.036);
    t.mechon('head', brillo, [-0.04, 0.20, -0.05], [-0.4, 0.6, -0.4], 0.10, 0.024);
  } else if (n === 'Kenshin') {
    // P0: cortina partida que enmarca la cara (frente despejada en V),
    // brillo solo en mechones laterales y coleta baja segmentada con
    // curva y punta partida. Arquetipo genérico, sin símbolos.
    for (const sd of [-1, 1]) {
      m2([sd * 0.04, 0.225, -0.055], [sd * 0.62, -0.72, -0.35], 0.26, 0.046); // cortina
      m2([sd * 0.085, 0.20, -0.05], [sd * 0.42, -0.9, -0.28], 0.22, 0.038); // capa media
      if (!movil) m2([sd * 0.10, 0.17, -0.04], [sd * 0.28, -1, -0.22], 0.24, 0.040); // mejilla
    }
    m2([0, 0.24, 0.04], [0, 0.35, 0.9], 0.14, 0.052); // hacia la coleta
    t.toro('head', '#7c2d12', 0.034, 0.010, [0, 0.10, 0.125], [Math.PI / 2 - 0.15, 0, 0]); // goma
    t.cilindro('head', c, 0.042, 0.036, 0.20, [0.01, -0.02, 0.155], [0.18, 0, 0], [1, 1, 0.75], 0, 12);
    t.cilindro('head', c, 0.036, 0.028, 0.20, [0.02, -0.20, 0.185], [0.10, 0, 0], [1, 1, 0.75], 0, 12);
    t.cilindro('head', c, 0.028, 0.020, 0.18, [0.015, -0.36, 0.20], [0.04, 0, 0], [1, 1, 0.75], 0, 12);
    for (const [y, z, r] of [[-0.11, 0.172, 0.038], [-0.29, 0.196, 0.031]]) // anillos de la coleta
      t.toro('head', '#8a3a1c', r, 0.007, [0.015, y, z], [Math.PI / 2 - 0.12, 0, 0], [1, 0.78, 1]);
    for (const sd of [-1, 1]) // punta partida
      m2([sd * 0.01, -0.44, 0.205], [sd * 0.25, -1, 0.2], 0.13, 0.030);
  } else if (n === 'Trunks') {
    // P0.1 melena lila hasta los hombros, raya en medio y caída lisa sin
    // puntas hacia arriba: es la señal número uno de espaldas y a 10 m.
    for (const s of [-1, 1]) {
      t.mechon('head', c, [s * 0.045, 0.22, -0.06], [s * 0.5, -0.75, -0.45], 0.24, 0.042); // cortina
      t.mechon('head', c, [s * 0.10, 0.18, -0.03], [s * 0.28, -1, -0.18], 0.32, 0.05);
      t.mechon('head', c, [s * 0.11, 0.15, 0.04], [s * 0.22, -1, 0.12], 0.34, 0.055);
    }
    t.cilindro('head', c, 0.085, 0.075, 0.34, [0, -0.02, 0.105], [0, 0, 0], [1, 1, 0.55], 0, 14); // caída nuca
    for (let i = -1; i <= 1; i++)
      t.mechon('head', c, [i * 0.05, 0.16, 0.09], [i * 0.3, -1, 0.25], 0.30, 0.045);
  } else if (n === 'Sanji') {
    // Raya en medio y mechones frontales largos.
    for (const s of [-1, 1]) {
      t.mechon('head', c, [s * 0.045, 0.22, -0.06], [s * 0.55, -0.5, -0.55], 0.17, 0.042);
      t.mechon('head', c, [s * 0.095, 0.17, -0.045], [s * 0.35, -1, -0.3], 0.20, 0.04);
      t.mechon('head', c, [s * 0.06, 0.24, 0.02], [s * 0.8, 0.25, 0.2], 0.15, 0.045);
    }
    t.mechon('head', c, [0, 0.25, 0.03], [0, 0.7, 0.7], 0.14, 0.05);
  } else if (n === 'L') {
    // P0.1 maraña baja y caída: flequillo desigual que tapa media ceja,
    // laterales hasta la mandíbula con un lado ~20 % más largo, nada
    // hacia arriba. Silueta redonda y pesada frente a las puntas altas.
    const largos = [0.17, 0.14, 0.16, 0.13, 0.15, 0.13];
    largos.forEach((largo, i) => {
      const x = -0.075 + i * 0.03;
      t.mechon('head', c, [x, 0.205, -0.07], [x * 2.2, -0.85, -0.45], largo, 0.04);
    });
    for (const s of [-1, 1]) {
      t.mechon('head', c, [s * 0.10, 0.16, -0.02], [s * 0.05, -1, -0.05], s < 0 ? 0.23 : 0.19, 0.055);
      t.mechon('head', c, [s * 0.10, 0.15, 0.06], [s * 0.25, -0.8, 0.5], 0.22, 0.048);
      t.mechon('head', c, [s * 0.05, 0.19, 0.08], [s * 0.15, -0.6, 0.8], 0.20, 0.048);
    }
  } else if (n === 'Sasuke') {
    // P0.1 cogote en punta hacia atrás y arriba (silueta de perfil y de
    // espaldas) + flequillo en dos cortinas que enmarcan la cara hasta la
    // mandíbula, centro despejado. Brillo frío solo en el cogote.
    for (let i = -2; i <= 2; i++)
      m2([i * 0.03, 0.17, 0.08], [i * 0.22, 0.45, 0.8], 0.28 - Math.abs(i) * 0.03, 0.054,
        i === 0 ? { color: brillo, brillo: '#8fa5cc' } : {});
    for (const s of [-1, 1]) {
      m2([s * 0.05, 0.22, -0.06], [s * 0.35, -1, -0.35], 0.24, 0.042);
      m2([s * 0.095, 0.18, -0.04], [s * 0.3, -1, -0.2], 0.26, 0.044);
      m2([s * 0.11, 0.15, 0.03], [s * 0.2, -1, 0.15], 0.24, 0.046);
      // r3: capa corta sobre el cogote y patilla fina hasta la mandibula
      m2([s * 0.06, 0.20, 0.055], [s * 0.45, 0.15, 0.85], 0.20, 0.044);
      m2([s * 0.105, 0.12, -0.045], [s * 0.12, -1, -0.18], 0.16, 0.028);
    }
    m2([0, 0.235, -0.055], [0.06, -0.55, -0.8], 0.11, 0.034); // punta central
  } else if (n === 'Deku') {
    // Desordenado con volumen trasero.
    t.abanico('head', c, [
      [-1.15, -0.25, 0.20], [-0.7, -0.1, 0.22], [-0.3, 0.05, 0.21], [0.15, 0.1, 0.22],
      [0.6, -0.05, 0.21], [1.05, -0.25, 0.19],
    ], 0.19, 0.052);
    for (const s of [-1, 1]) {
      t.mechon('head', c, [s * 0.055, 0.21, -0.07], [s * 0.3, -0.9, -0.4], 0.13, 0.04);
      t.mechon('head', c, [s * 0.10, 0.15, 0.06], [s * 0.5, -0.35, 0.8], 0.17, 0.045); // cogote
    }
  } else if (n === 'Sakura') {
    // P0: bob hasta la mandíbula con puntas hacia dentro y raya lateral;
    // se distingue de Mikasa/Nezuko por la longitud, no solo por el color.
    t.esfera('head', c, 0.104, [0, 0.03, 0.075], [0.96, 1.08, 0.56]); // masa trasera corta
    for (const s of [-1, 1]) {
      m2([s * 0.082, 0.20, -0.05], [s * 0.22, -1, -0.32], 0.24, 0.046);
      m2([s * 0.105, 0.16, 0.03], [s * 0.15, -1, -0.10], 0.24, 0.050);
      m2([s * 0.055, 0.17, 0.085], [s * 0.28, -1, 0.3], 0.22, 0.046); // capa trasera
      // flequillo en puntas, más bajo en el lado contrario a la raya
      m2([s * 0.052 + 0.024, 0.225, -0.06], [s * 0.48, s < 0 ? -0.60 : -0.36, -0.58], 0.12, 0.036);
    }
    for (const s of [-1, 1]) // puntas del bob giradas hacia la mandíbula
      m2([s * 0.108, 0.02, -0.02], [s * -0.26, -1, -0.22], 0.12, 0.036);
    m2([0.028, 0.235, -0.05], [0.14, -0.32, -0.85], 0.11, 0.040); // raya lateral
    m2([-0.04, 0.235, -0.02], [-0.45, 0.25, -0.5], 0.12, 0.026,
      { color: brillo, brillo: '#ffffff' }); // brillo en un mechón, no banda
  } else if (n === 'Nezuko') {
    // P0: masa trasera larga (silueta de espaldas), flequillo recto hime
    // y puntas naranjas integradas en el tercio inferior, no mechones sueltos.
    t.cilindro('head', c, 0.118, 0.082, 0.55, [0, -0.12, 0.112], [0, 0, 0], [1.08, 1, 0.52], 0, 16);
    t.cilindro('head', '#b85c2e', 0.096, 0.088, 0.09, [0, -0.26, 0.112], [0, 0, 0], [1.09, 1, 0.53], 0, 16);
    t.cilindro('head', '#e8833a', 0.088, 0.081, 0.09, [0, -0.35, 0.112], [0, 0, 0], [1.09, 1, 0.53], 0, 16);
    for (const s of [-1, 1]) {
      m2([s * 0.082, 0.20, -0.05], [s * 0.26, -1, -0.18], 0.38, 0.042);
      m2([s * 0.105, 0.16, 0.03], [s * 0.15, -1, 0.10], 0.50, 0.046);
      t.mechon('head', '#e8833a', [s * 0.185, -0.25, 0.085], [s * 0.12, -1, 0.08], 0.17, 0.042);
      t.caja('head', c, 0.028, 0.16, 0.022, [s * 0.10, 0.05, -0.052], [0, s * -0.15, s * 0.06]); // mechón hime romo
    }
    for (const dx of [-0.05, 0, 0.05]) // flequillo recto en 3 cajas con leve curva
      t.caja('head', c, 0.05, 0.06, 0.026, [dx, dx ? 0.182 : 0.188, -0.082], [0, dx * -7, 0]);
    // resto-r2: hebras largas con degradado sobre la masa trasera y
    // puntas naranjas onduladas (antes cilindro liso tipo tabla).
    for (const s of [-1, 1]) {
      m2([s * 0.07, 0.16, 0.10], [s * 0.18, -1, 0.22], 0.52, 0.05);
      m2([s * 0.12, 0.10, 0.08], [s * 0.22, -1, 0.18], 0.48, 0.046);
      m2([s * 0.10, -0.28, 0.10], [s * 0.15, -1, 0.15], 0.20, 0.04,
        { color: '#e8833a', brillo: '#ffb066', sombra: '#8a3d16' });
    }
    m2([0, 0.17, 0.11], [0, -1, 0.25], 0.54, 0.052);
    for (const s of [-1, 1]) {
      // r3: hebra frontal sobre el hombro con la punta ya naranja y
      // bajo ondulado en puntas, no borde recto de tabla.
      m2([s * 0.118, 0.02, -0.055], [s * 0.14, -1, -0.16], 0.30, 0.036);
      m2([s * 0.14, -0.24, -0.075], [s * 0.08, -1, -0.10], 0.15, 0.028,
        { color: '#e8833a', brillo: '#ffb066', sombra: '#8a3d16' });
      m2([s * 0.055, -0.34, 0.10], [s * 0.28, -1, 0.18], 0.17, 0.040,
        { color: '#d96f30', brillo: '#ffb066', sombra: '#8a3d16' });
    }
  } else if (n === 'Mikasa' || n === 'Hinata' || n === 'Nami') {
    // Melena: mechones laterales que enmarcan la cara + flequillo.
    const largo = (n === 'Hinata' || n === 'Nami') ? 0.52 : 0.30;
    for (const s of [-1, 1]) {
      t.mechon('head', c, [s * 0.085, 0.20, -0.05], [s * 0.45, -1, -0.25], largo * 0.72, 0.05);
      t.mechon('head', c, [s * 0.11, 0.16, 0.03], [s * 0.3, -1, 0.15], largo, 0.055);
      t.mechon('head', c, [s * 0.05, 0.23, -0.06], [s * 0.5, -0.45, -0.6], 0.13, 0.038);
    }
    t.mechon('head', c, [0, 0.24, -0.05], [0, -0.35, -0.9], 0.12, 0.045);
  } else if (n === 'Sailor Moon') {
    // P0: odango con volumen y coletas en 3 tramos con curva hasta la
    // rodilla (el rasgo que se lee sentado); flequillo ondulado, sin puntas.
    for (const s of [-1, 1]) {
      t.esfera('head', c, 0.056, [s * 0.104, 0.252, 0.01], [1, 0.9, 1]);
      t.toro('head', c, 0.045, 0.016, [s * 0.108, 0.235, 0.01], [0.4, 0, s * 0.3]);
      t.cilindro('head', '#eec02e', 0.031, 0.026, 0.34, [s * 0.155, 0.08, 0.04], [0, 0, s * 0.16], [1, 1, 0.78], 0, 12);
      t.cilindro('head', '#eec02e', 0.026, 0.019, 0.32, [s * 0.182, -0.22, 0.05], [0, 0, s * 0.05], [1, 1, 0.78], 0, 12);
      t.cilindro('head', '#eec02e', 0.019, 0.012, 0.26, [s * 0.174, -0.45, 0.05], [0, 0, s * -0.08], [1, 1, 0.78], 0, 12);
      t.cilindro('head', brillo, 0.008, 0.007, 0.30, [s * 0.17, 0.08, 0.012], [0, 0, s * 0.18], [1, 1, 1], 0, 8);
      t.mechon('head', c, [s * 0.175, -0.55, 0.05], [s * -0.1, -1, 0.05], 0.12, 0.018);
    }
    for (const s of [-1, 1]) { // resto-r2: hebras con brillo sobre cada coleta
      m2([s * 0.145, 0.16, 0.015], [s * 0.22, -1, -0.1], 0.42, 0.034);
      m2([s * 0.185, -0.18, 0.02], [s * 0.05, -1, -0.08], 0.40, 0.028);
      m2([s * 0.06, 0.225, -0.055], [s * 0.55, -0.55, -0.6], 0.13, 0.04); // flequillo lateral
    }
    for (const s of [-1, 1]) { // r3: onda de la coleta (sale y vuelve)
      m2([s * 0.20, -0.30, 0.02], [s * -0.14, -1, -0.06], 0.34, 0.026);
      t.toro('head', '#e8b81e', 0.040, 0.009, [s * 0.108, 0.262, 0.01], [0.9, 0, s * 0.4]); // espiral odango
    }
    for (const dx of [-0.055, 0, 0.055]) // flequillo ondulado en arco
      t.esfera('head', c, 0.045, [dx, dx ? 0.205 : 0.22, -0.075], [1, 0.7, 0.6]);
    m2([0, 0.225, -0.08], [0, -0.62, -0.75], 0.10, 0.036); // pico central del flequillo
  } else if (n === 'Levi') {
    // P0.1 flequillo corto en cortina partida asimétrica (raya lateral
    // suave), centro despejado para que se lea la mirada dura.
    const largos = [0.13, 0.11, 0.08, 0.12, 0.10];
    largos.forEach((largo, i) => {
      m2([-0.07 + i * 0.035, 0.205, -0.065],
        [(i - 2) * 0.14 + 0.12, -0.85, -0.5], largo, 0.038);
    });
    for (const s of [-1, 1]) // barrido superior hacia atrás
      m2([s * 0.05, 0.235, -0.01], [s * 0.35, 0.3, 0.85], 0.16, 0.044);
    // r3: raya lateral visible y dos hebras de coronilla barridas
    t.caja('head', '#3a3a42', 0.008, 0.006, 0.11, [-0.045, 0.252, 0.0], [0.12, 0, 0.1]);
    m2([0.02, 0.245, -0.03], [0.30, 0.22, 0.9], 0.17, 0.040);
    m2([-0.015, 0.25, -0.01], [-0.05, 0.28, 0.92], 0.16, 0.038);
  } else if (n === 'Zoro' || n === 'Tanjiro' || n === 'Todoroki') {
    // Corto con flequillo: Zoro hacia arriba, Tanjiro revuelto.
    if (n === 'Zoro') {
      // P0: cepillo corto y vertical (no melena corta), brillo solo en
      // la punta central.
      for (const [x, dir, largo] of [[-0.085, [-0.62, 0.85, 0.05], 0.13], [-0.045, [-0.32, 1, 0.08], 0.15],
          [0, [0.05, 1, 0.12], 0.155], [0.045, [0.32, 1, 0.08], 0.15], [0.085, [0.62, 0.85, 0.05], 0.13],
          [-0.05, [-0.35, 0.85, 0.55], 0.13], [0.05, [0.35, 0.85, 0.55], 0.13],
          [-0.095, [-0.85, 0.45, -0.1], 0.10], [0.095, [0.85, 0.45, -0.1], 0.10]])
        m2([x, 0.20, dir[2] > 0.3 ? 0.05 : -0.01], dir, largo, 0.044);
      m2([0.01, 0.23, -0.01], [0.1, 1, 0.15], 0.13, 0.024, { color: brillo, brillo: '#c9f2d4' });
    } else if (n === 'Tanjiro') {
      // P0: barrido hacia atrás; frente libre en el lado de la marca (x<0).
      for (const [x, dir, largo] of [[-0.09, [-0.78, 0.72, 0.18], 0.155], [-0.045, [-0.40, 0.92, 0.30], 0.17],
          [0.005, [0.05, 1, 0.38], 0.165], [0.05, [0.45, 0.92, 0.30], 0.17], [0.095, [0.82, 0.68, 0.18], 0.15],
          [-0.05, [-0.38, 0.72, 0.75], 0.16], [0.05, [0.38, 0.72, 0.75], 0.16],
          [0, [0, 0.62, 0.95], 0.15]])
        m2([x, 0.198, dir[2] > 0.5 ? 0.05 : 0.0], [dir[0] * 0.85, dir[1], dir[2] + 0.30], largo * 1.05, 0.035);
      for (let i = -2; i <= 2; i++) {
        if (i === -1) continue; // hueco sobre la marca
        m2([i * 0.04, 0.215, -0.08], [i * 0.2, -0.35, -0.6], i < 0 ? 0.08 : 0.11, 0.036);
      }
    } else {
      // Levi/Todoroki: casquete con raya; Todoroki mitad y mitad.
      const c2 = n === 'Todoroki' ? '#c22f2f' : c;
      t.esfera('head', c, 0.118, [-0.018, 0.145, 0.012], [0.98, 0.82, 1.02]);
      if (n === 'Todoroki') t.esfera('head', c2, 0.118, [0.055, 0.145, 0.012], [0.62, 0.82, 1.02]);
      for (let i = 0; i < 4; i++)
        t.mechon('head', i < 2 ? c : c2, [-0.06 + i * 0.04, 0.21, -0.07], [(i - 1.5) * 0.16, -0.85, -0.5], 0.11, 0.034);
    }
  } else if (n === 'Yusuke') {
    // Engominado hacia atrás: casquete alto y achatado con la línea del
    // pelo sobre las cejas, cresta barrida al cogote que asoma de frente,
    // patilla larga y una sola banda diagonal de brillo de gomina.
    t.esfera('head', c, 0.118, [0, 0.205, 0.055], [0.96, 0.62, 1.15]);
    for (let i = -3; i <= 3; i++)
      t.mechon('head', c, [i * 0.03, 0.26 - Math.abs(i) * 0.01, -0.03],
        [i * 0.16, 0.28, 1], 0.20 - Math.abs(i) * 0.012, 0.046);
    for (const sd of [-1, 1]) {
      t.mechon('head', c, [sd * 0.105, 0.14, -0.03], [sd * 0.25, -0.25, 0.95], 0.16, 0.04);
      t.caja('head', c, 0.018, 0.075, 0.03, [sd * 0.108, 0.075, -0.045]); // patilla
    }
    t.esfera('head', brillo, 0.09, [-0.04, 0.262, 0.0], [0.55, 0.16, 0.9]); // brillo gomina
  } else if (n === 'Vash') {
    // Rubio en puntas asimétricas barridas arriba-atrás (sin punta central
    // ni corona simétrica), laterales rapados y mechón frontal ladeado.
    t.abanico('head', c, [
      [-0.15, -0.30, 0.38], [0.28, -0.28, 0.34], [-0.58, -0.20, 0.30],
      [0.68, -0.18, 0.26], [-1.0, -0.08, 0.20], [1.05, -0.05, 0.17],
    ], 0.20, 0.056);
    t.mechon('head', c, [0.03, 0.21, -0.075], [0.35, 0.35, -0.85], 0.15, 0.036); // mechón frontal
    t.mechon('head', brillo, [-0.035, 0.23, -0.02], [-0.3, 1, -0.25], 0.30, 0.026);
  } else {
    t.abanico('head', c, [[-0.6, 0.1, 0.16], [-0.2, 0.2, 0.18], [0.25, 0.2, 0.18], [0.65, 0.1, 0.15]], 0.19, 0.05);
  }
}

// ---------- cara anime (r4) ----------
// Anatomía medida de las tres bases CC0 (rel. hueso C_Head): centro de
// ojos (±0.044, 0.056), hueco ocular x 0.020..0.069 / y 0.041..0.069,
// cejas y≈0.09, punta de nariz y≈0.018, boca y≈0.0, mentón y≈-0.04.
// La cara anterior dibujaba todo ~0.04 más arriba (ojos en la frente,
// boca a media cara) y dejaba los huecos oculares al descubierto: se
// veía el interior del casquete como óvalos color pelo en las mejillas.
//
// Ahora cada rasgo es una calca curva pegada a la superficie medida
// zCara(x,y), opaca y con despegues escalonados (sin z-fighting, una
// sola cara): cuenca que tapa el hueco, blanco almendrado, iris con
// degradado y anillo, pupila, brillos, pestaña superior gruesa en
// cinta curva con ala, línea inferior fina, ceja en cinta de grosor
// variable, nariz de línea con sombra y boca en curva según expresión.
function zCara(x, y) {
  // Perfil central medido (frente -Z) + curvatura lateral.
  const perfil = [[0.17, -0.094], [0.14, -0.100], [0.11, -0.105],
    [0.09, -0.105], [0.07, -0.101], [0.055, -0.098], [0.04, -0.103],
    [0.025, -0.111], [0.01, -0.111], [-0.005, -0.105], [-0.02, -0.095],
    [-0.04, -0.086], [-0.055, -0.078]];
  let z0 = perfil[perfil.length - 1][1];
  for (let i = 0; i < perfil.length - 1; i++) {
    const [y1, z1] = perfil[i], [y2, z2] = perfil[i + 1];
    if (y <= y1 && y >= y2) { z0 = z1 + (z2 - z1) * (y1 - y) / (y1 - y2); break; }
  }
  if (y > perfil[0][0]) z0 = perfil[0][1];
  // Curvatura lateral: suave en frente/ojos, cerrada en mandíbula.
  const nudos = [[0.11, 0.07, 2.9], [0.055, 0.04, 4.8], [0.0, 0.28, 3.4], [-0.04, 0.34, 3.2]];
  let c1 = nudos[nudos.length - 1][1], c2 = nudos[nudos.length - 1][2];
  for (let i = 0; i < nudos.length - 1; i++) {
    const [y1, a1, b1] = nudos[i], [y2, a2, b2] = nudos[i + 1];
    if (y <= y1 && y >= y2) {
      const f = (y1 - y) / (y1 - y2);
      c1 = a1 + (a2 - a1) * f; c2 = b1 + (b2 - b1) * f; break;
    }
  }
  if (y > nudos[0][0]) { c1 = nudos[0][1]; c2 = nudos[0][2]; }
  return z0 + c1 * Math.abs(x) + c2 * x * x;
}
const mezclaC = (a, b, f) => new THREE.Color(a).lerp(new THREE.Color(b), f);
const oscureceC = (a, f) => new THREE.Color(a).multiplyScalar(f);

// Pincel de calcas faciales: cintas (cejas, pestañas, bocas), discos
// con anillos (iris, rubor, sombras) y almendras paramétricas (blanco
// del ojo, cuenca, boca abierta). Todo indexado y con color por
// vértice para fusionar con el resto de la identidad en una malla.
function pincelCara(t, def) {
  // La base chica está ~4 mm por detrás de chico; fumiriya ~2 mm.
  const dz = def.femenino ? 0.004
    : ['Sasuke', 'Levi', 'Gojo', 'Sanji'].includes(def.nombre) ? 0.002 : 0;
  const piel = def.piel || PIEL;
  const pielClara = new THREE.Color(piel); // = piel plana de vrm-modelo.js
  const pielSombra = mezclaC(piel, '#b57a5e', 0.35);
  const z = (x, y, desp) => zCara(x, y) + dz - desp;
  function poner(pos, col, idx) {
    const n = pos.length / 3;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) nor[i * 3 + 2] = -1;
    geom.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geom.setIndex(idx);
    const clave = 'head|0';
    if (!t.cubos.has(clave)) t.cubos.set(clave, []);
    t.cubos.get(clave).push(geom);
  }
  const empuja = (pos, col, x, y, desp, c) => {
    pos.push(x, y, z(x, y, desp)); col.push(c.r, c.g, c.b);
  };
  // Cinta a lo largo de una polilínea XY con ancho (y despegue) por punto.
  function cinta(puntos, anchos, color, desp = 0.0026) {
    const pos = [], col = [], idx = [];
    const colores = Array.isArray(color) ? color : puntos.map(() => color);
    const desps = Array.isArray(desp) ? desp : puntos.map(() => desp);
    for (let i = 0; i < puntos.length; i++) {
      const [x, y] = puntos[i];
      const [xa, ya] = puntos[Math.max(0, i - 1)];
      const [xb, yb] = puntos[Math.min(puntos.length - 1, i + 1)];
      let dx = xb - xa, dy = yb - ya;
      const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      const w = (Array.isArray(anchos) ? anchos[i] : anchos) / 2;
      const c = colores[i] instanceof THREE.Color ? colores[i] : new THREE.Color(colores[i]);
      empuja(pos, col, x - dy * w, y + dx * w, desps[i], c);
      empuja(pos, col, x + dy * w, y - dx * w, desps[i], c);
      if (i > 0) {
        const a = (i - 1) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    poner(pos, col, idx);
  }
  // Disco elíptico en anillos; colorFn(r 0..1, ang, x, y) -> Color.
  function disco(cx, cy, rx, ry, colorFn, desp = 0.002, rot = 0, seg = 18, anillos = 3) {
    const pos = [], col = [], idx = [];
    empuja(pos, col, cx, cy, desp, colorFn(0, 0, cx, cy));
    for (let a = 1; a <= anillos; a++) {
      const r = a / anillos;
      for (let s = 0; s < seg; s++) {
        const ang = s / seg * Math.PI * 2;
        const ex = Math.cos(ang) * rx * r, ey = Math.sin(ang) * ry * r;
        const x = cx + ex * Math.cos(rot) - ey * Math.sin(rot);
        const y = cy + ex * Math.sin(rot) + ey * Math.cos(rot);
        empuja(pos, col, x, y, desp, colorFn(r, ang, x, y));
      }
    }
    for (let s = 0; s < seg; s++) idx.push(0, 1 + (s + 1) % seg, 1 + s);
    for (let a = 0; a < anillos - 1; a++) {
      const b0 = 1 + a * seg, b1 = b0 + seg;
      for (let s = 0; s < seg; s++) {
        const s1 = (s + 1) % seg;
        idx.push(b0 + s, b1 + s1, b1 + s, b0 + s, b0 + s1, b1 + s1);
      }
    }
    poner(pos, col, idx);
  }
  // Almendra: u 0..1 de esquina interior a exterior (sd = lado),
  // v 0..1 de arco inferior a superior. incl sube la esquina exterior.
  function almendra(cx, cy, w, hSup, hInf, incl, sd, colorFn, desp) {
    const cols = 14, filas = 5, pos = [], col = [], idx = [];
    for (let i = 0; i <= cols; i++) {
      const u = i / cols, s = Math.sin(Math.PI * u);
      const x = cx + sd * (u - 0.5) * w;
      const yTop = cy + hSup * Math.pow(s, 0.72) + incl * (u - 0.5);
      const yBot = cy - hInf * Math.pow(s, 0.88) + incl * (u - 0.5) * 0.7;
      for (let j = 0; j <= filas; j++) {
        const v = j / filas;
        empuja(pos, col, x, yBot + (yTop - yBot) * v, desp, colorFn(u, v));
      }
    }
    for (let i = 0; i < cols; i++) for (let j = 0; j < filas; j++) {
      const a = i * (filas + 1) + j, b = a + filas + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    poner(pos, col, idx);
  }
  // Punto del arco superior/inferior de un ojo (para pestañas y pliegue).
  const arco = (cx, cy, w, h, incl, sd, u, signo) => [
    cx + sd * (u - 0.5) * w,
    cy + signo * h * Math.pow(Math.sin(Math.PI * u), signo > 0 ? 0.72 : 0.88)
      + incl * (u - 0.5) * (signo > 0 ? 1 : 0.7)];
  return { cinta, disco, almendra, arco, piel, pielClara, pielSombra };
}

// Un ojo anime completo. o: proporciones y colores del personaje.
function ojoAnime(p, sd, o) {
  const cx = sd * 0.044, cy = o.cy ?? 0.056;
  const { w, hS, hI, incl } = o;
  // Cuenca: tapa el hueco ocular de la base y sombrea el contorno;
  // el borde se funde con la piel para que no se lea como parche.
  p.almendra(cx, cy, w + 0.011, hS + 0.006, hI + 0.006, incl, sd, (u, v) => {
    const borde = Math.min(Math.sin(Math.PI * u) * 1.6, 1)
      * (1 - Math.abs(v - 0.5) * 1.1);
    return p.pielClara.clone().lerp(p.pielSombra, 0.12 + 0.38 * Math.max(0, borde));
  }, 0.0014);
  // Blanco almendrado con sombra bajo el párpado y esquinas rosadas.
  p.almendra(cx, cy, w, hS, hI, incl, sd, (u, v) => {
    let c = mezclaC('#fdfbf7', '#e8d8cc', Math.pow(v, 3) * 0.85);
    const esquina = Math.pow(Math.abs(u - 0.5) * 2, 3);
    return c.lerp(new THREE.Color('#f0cfc4'), esquina * 0.45);
  }, 0.0021);
  // Iris con degradado vertical, anillo oscuro y rayos sutiles.
  const irisRx = w * Math.min(0.31, Math.max(0.27, o.irisW ?? 0.29));
  const irisRy = Math.min((hS + hI) * 0.47, irisRx * 1.32);
  const irisCy = cy + (o.miradaY ?? 0.001);
  p.disco(cx, irisCy, irisRx, irisRy, (r, ang, x, y) => {
    const vert = Math.max(0, Math.min(1, (y - (irisCy - irisRy)) / (2 * irisRy)));
    let c = mezclaC(o.claro, o.iris, 0.25 + vert * 0.75);
    if (vert > 0.78) c.lerp(oscureceC(o.iris, 0.45), (vert - 0.78) / 0.22 * 0.8);
    const rayos = 0.92 + 0.08 * Math.sin(ang * 14);
    c.multiplyScalar(rayos);
    if (r > 0.8) c.lerp(oscureceC(o.iris, 0.4), (r - 0.8) / 0.2 * 0.85); // anillo
    return c;
  }, 0.0028, 0, 20, 4);
  // Pupila ovalada vertical.
  p.disco(cx, irisCy, irisRx * (o.pupila ?? 0.44), irisRy * 0.56,
    () => new THREE.Color('#171216'), 0.0035, 0, 14, 2);
  // Brillos: principal arriba-interior y secundario abajo-exterior.
  p.disco(cx - sd * irisRx * 0.34, irisCy + irisRy * 0.42, 0.0039, 0.0046,
    () => new THREE.Color('#ffffff'), 0.0043, 0, 12, 1);
  if (o.brillo2) p.disco(cx + sd * irisRx * 0.42, irisCy - irisRy * 0.5,
    0.0022, 0.0026, () => new THREE.Color('#ffffff'), 0.0043, 0, 10, 1);
  // Línea inferior fina, solo en el tramo exterior.
  if (o.inferior) {
    const pts = [], ans = [];
    for (let i = 0; i <= 8; i++) {
      const u = 0.12 + (i / 8) * 0.86;
      pts.push(p.arco(cx, cy, w, hI, incl, sd, u, -1));
      ans.push(0.0018 + Math.sin(Math.PI * (i / 8)) * 0.0016 * o.inferior);
    }
    p.cinta(pts, ans, o.linea || '#6b4038', 0.0030);
    if (o.infTicks) for (const u of [0.55, 0.75, 0.92]) { // pestañitas
      const [x, y] = p.arco(cx, cy, w, hI, incl, sd, u, -1);
      p.cinta([[x, y], [x + sd * 0.0022, y - 0.0042]], [0.0016, 0.0007],
        o.linea || '#6b4038', 0.0030);
    }
  }
  // Pliegue del párpado (doble párpado), sombra suave sobre el ojo.
  if (o.pliegue) {
    const pts = [], ans = [];
    for (let i = 0; i <= 8; i++) {
      const u = 0.08 + (i / 8) * 0.84;
      const [x, y] = p.arco(cx, cy, w * 0.96, hS, incl, sd, u, 1);
      pts.push([x, y + 0.0085]);
      ans.push((0.0009 + Math.sin(Math.PI * (i / 8)) * 0.0009) * o.pliegue);
    }
    p.cinta(pts, ans, mezclaC(p.pielClara, '#a9715a', 0.55), 0.0019);
  }
  // Pestaña superior: cinta gruesa sobre el arco, más gruesa fuera,
  // con ala que se afina al salir de la esquina exterior.
  const pts = [], ans = [];
  for (let i = 0; i <= 10; i++) {
    const u = i / 10;
    const [x, y] = p.arco(cx, cy, w, hS, incl, sd, u, 1);
    const g = o.pest * 1.35 * (0.45 + 0.75 * Math.pow(u, 1.4));
    pts.push([x, y + g * 0.18]);
    ans.push(g);
  }
  if (o.ala) {
    const [x, y] = pts[pts.length - 1];
    pts.push([x + sd * 0.0075 * o.ala, y + 0.0045 * o.ala]);
    ans.push(o.pest * 0.55);
    pts.push([x + sd * 0.013 * o.ala, y + 0.008 * o.ala]);
    ans.push(0.0008);
  }
  p.cinta(pts, ans, o.lineaFuerte || '#241a20', 0.0037);
}

// Ceja en cinta curva de grosor variable: gruesa dentro, cola fina.
function cejaAnime(p, sd, o) {
  const xIn = sd * 0.017, xOut = sd * (0.017 + (o.largo ?? 0.05));
  const yIn = o.y + (o.dyIn ?? 0), yOut = o.y + (o.dyOut ?? 0.001);
  const pts = [], ans = [];
  for (let i = 0; i <= 8; i++) {
    const f = i / 8;
    const x = xIn + (xOut - xIn) * f;
    const y = yIn + (yOut - yIn) * f + (o.arco ?? 0.003) * Math.sin(Math.PI * f);
    pts.push([x, y]);
    ans.push(o.grosor * 1.85 * (f < 0.55 ? 0.82 + f * 0.35 : 1.0 - (f - 0.55) * 1.9));
  }
  ans[ans.length - 1] = 0.0014;
  p.cinta(pts, ans, oscureceC(o.color, 0.7), 0.004);
}

// Nariz pequeña: línea de puente a punta con gancho y sombra bajo la
// punta (nada de caja). int = intensidad según dureza del personaje.
function narizAnime(p, int, puente = false) {
  const color = mezclaC(p.pielClara, '#8a4f3a', 0.5 + int * 0.42);
  p.disco(0, 0.0085, 0.0095, 0.0042, (r) =>
    p.pielClara.clone().lerp(p.pielSombra, (1 - r) * (0.35 + int * 0.4)),
    0.0016, 0, 14, 3);
  p.cinta([[0.0048, 0.041], [0.0052, 0.027], [0.0022, 0.0165], [-0.0038, 0.0135]],
    [0.0016, 0.0024, 0.0028, 0.0018].map(a => a * (0.8 + int * 0.8)),
    color, [0.005, 0.007, 0.009, 0.008]);
  if (puente) for (const sd of [-1, 1]) { // líneas de puente/glabella
    p.cinta([[sd * 0.0085, 0.082], [sd * 0.0075, 0.064], [sd * 0.007, 0.048]],
      [0.0022, 0.0026, 0.0016], mezclaC(p.pielClara, '#9a5f4a', 0.55), 0.0035);
    p.disco(sd * 0.0062, 0.0105, 0.0017, 0.0013,
      () => mezclaC(p.pielClara, '#7c4636', 0.8), 0.0085, 0, 8, 1); // fosa
  }
}

// Boca en curva según expresión (centro y≈-0.003, anatomía real).
function bocaAnime(p, tipo, labio = '#9a4a3a') {
  const y0 = -0.003;
  if (tipo === 'ninguna') return; // Nezuko: la tapa el bambú
  if (tipo === 'abierta' || tipo === 'abiertaGrande') {
    const w = tipo === 'abiertaGrande' ? 0.046 : 0.041;
    const hI = tipo === 'abiertaGrande' ? 0.021 : 0.018;
    p.almendra(0, y0 + 0.004, w, 0.0045, hI, 0, 1, (u, v) =>
      mezclaC('#5e1f24', '#8a3436', (1 - v) * 0.7), 0.0024);
    p.almendra(0, y0 + 0.0065, w * 0.84, 0.0035, 0.0045, 0, 1,
      () => new THREE.Color('#fdfbf7'), 0.0031); // dientes
    p.disco(0, y0 - hI + 0.006, w * 0.30, 0.0048,
      () => new THREE.Color('#e56b8c'), 0.0030, 0, 14, 2); // lengua
    const pts = [];
    for (let i = 0; i <= 8; i++) {
      const f = i / 8, x = (f - 0.5) * w;
      pts.push([x, y0 + 0.0085 - Math.sin(Math.PI * f) * 0.0015]);
    }
    p.cinta(pts, pts.map((_, i) => 0.0012 + Math.sin(Math.PI * i / 8) * 0.0018),
      labio, 0.0034); // labio superior
    return;
  }
  if (tipo === 'pequena') { // tímida: boquita pequeña entreabierta
    p.disco(0, y0, 0.0062, 0.0046, (r) =>
      mezclaC('#7c3038', labio, r * 0.6), 0.0026, 0, 14, 2);
    return;
  }
  const curva = {
    sonrisa: { w: 0.040, subida: 0.006, grosor: 0.0046 },
    sonrisaSuave: { w: 0.034, subida: 0.0046, grosor: 0.0042 },
    plana: { w: 0.033, subida: 0.0012, grosor: 0.0042 },
    planaCorta: { w: 0.027, subida: 0.0004, grosor: 0.0042 },
    firme: { w: 0.034, subida: 0.0018, grosor: 0.0044 },
  }[tipo];
  if (curva) {
    const pts = [], ans = [];
    for (let i = 0; i <= 10; i++) {
      const f = i / 10, x = (f - 0.5) * curva.w;
      pts.push([x, y0 - 0.001 + curva.subida * Math.pow(Math.abs(f - 0.5) * 2, 1.7)]);
      ans.push(0.0011 + Math.sin(Math.PI * f) * (curva.grosor - 0.0011));
    }
    p.cinta(pts, ans, oscureceC(labio, 0.8), 0.0036);
    // Sombra suave bajo el labio inferior.
    p.disco(0, y0 - 0.006, curva.w * 0.32, 0.0032, (r) =>
      p.pielClara.clone().lerp(p.pielSombra, (1 - r) * 0.45), 0.0016, 0, 14, 2);
    return;
  }
  // Mueca ladeada con gancho en la comisura derecha.
  const pts = [[-0.015, y0 - 0.001], [-0.006, y0 - 0.0022], [0.004, y0 - 0.0012],
    [0.013, y0 + 0.0018], [0.018, y0 + 0.0055]];
  p.cinta(pts, [0.0018, 0.0044, 0.0046, 0.0038, 0.0016], oscureceC(labio, 0.8), 0.0036);
}

// Rubor/sombra suave: disco con borde fundido en la piel.
function ruborAnime(p, sd, fuerza, color = '#ee8a8a') {
  fuerza *= 0.65; // rubor suave y consistente, no mancha
  if (!fuerza) return;
  p.disco(sd * 0.059, 0.017, 0.020, 0.0095, (r) =>
    p.pielClara.clone().lerp(new THREE.Color(color), (1 - r * r) * fuerza),
    0.0015, sd * -0.18, 18, 4);
}

// Goku/Vegeta: misma base, dos miradas (Vegeta es el que se ve; Goku
// lleva modelo héroe propio y esto solo cubre un posible fallback).
function caraGV(t, def) {
  const g = def.nombre === 'Goku';
  const p = pincelCara(t, def);
  for (const sd of [-1, 1]) {
    ojoAnime(p, sd, g
      ? { w: 0.048, hS: 0.019, hI: 0.015, incl: 0.001, iris: '#2e2622',
          claro: '#6b5a52', pest: 0.0046, ala: 0.4, inferior: 0.6, pliegue: 0.7 }
      : { w: 0.047, hS: 0.0145, hI: 0.0115, incl: 0.004, iris: '#2e2622',
          claro: '#5c4a42', pest: 0.0052, ala: 0.3, inferior: 0.5, pliegue: 0,
          irisW: 0.25, pupila: 0.4 });
    cejaAnime(p, sd, g
      ? { y: 0.093, arco: 0.003, dyIn: -0.002, grosor: 0.0052, color: '#17171d' }
      : { y: 0.087, arco: -0.001, dyIn: -0.0075, dyOut: 0.002, grosor: 0.0064,
          color: '#121218' });
    ruborAnime(p, sd, g ? 0.28 : 0);
    if (!g) // masetero: sombra suave de mandíbula, no mancha
      p.disco(sd * 0.052, -0.014, 0.019, 0.013, (r) =>
        p.pielClara.clone().lerp(p.pielSombra, (1 - r * r) * 0.5),
        0.0014, sd * 0.3, 16, 3);
  }
  narizAnime(p, g ? 0.9 : 1.15, !g);
  bocaAnime(p, g ? 'abiertaGrande' : 'mueca', '#8a4034');
}

// Proporciones por personaje (resto del reparto + genéricos).
const CARA_R4 = {
  Sakura: { w: 0.047, hS: 0.019, hI: 0.014, incl: 0.004, iris: '#1d9e57',
    claro: '#7ee2a8', pest: 0.0048, ala: 1, inferior: 1, infTicks: 1, pliegue: 1,
    brillo2: 1, cejaY: 0.095, cejaArco: 0.006, cejaG: 0.0038, cejaC: '#9a3a5e',
    boca: 'sonrisa', labio: '#c25e6e', rubor: 0.45, nariz: 0.55 },
  'Sailor Moon': { w: 0.048, hS: 0.020, hI: 0.0145, incl: 0.003, iris: '#2563eb',
    claro: '#7cc4ff', pest: 0.0052, ala: 1, inferior: 1, infTicks: 1, pliegue: 1,
    brillo2: 1, cejaY: 0.097, cejaArco: 0.007, cejaG: 0.0034, cejaC: '#c9971c',
    boca: 'abierta', labio: '#c25e6e', rubor: 0.55, nariz: 0.55 },
  Nezuko: { w: 0.047, hS: 0.0195, hI: 0.0145, incl: -0.002, iris: '#db2777',
    claro: '#ff9ec4', pest: 0.005, ala: 0.8, inferior: 1, infTicks: 1, pliegue: 1,
    brillo2: 1, cejaY: 0.096, cejaArco: 0.006, cejaG: 0.0036, cejaC: '#5a3040',
    boca: 'ninguna', rubor: 0.5, nariz: 0.45 },
  Tanjiro: { w: 0.046, hS: 0.0175, hI: 0.013, incl: -0.002, iris: '#8a2f35',
    claro: '#d97a7a', pest: 0.0042, ala: 0.5, inferior: 0.7, pliegue: 1,
    brillo2: 1, cejaY: 0.094, cejaArco: 0.005, cejaG: 0.0042, cejaC: '#6e1f2c',
    boca: 'sonrisa', rubor: 0.25, nariz: 0.8 },
  Sasuke: { w: 0.046, hS: 0.015, hI: 0.0115, irisW: 0.25, incl: 0.003, iris: '#33272e',
    claro: '#6e5560', pest: 0.0044, ala: 0.4, inferior: 0.5, pliegue: 0,
    cejaY: 0.089, cejaArco: 0.001, cejaDyIn: -0.004, cejaG: 0.0046, cejaC: '#141a2e',
    boca: 'plana', rubor: 0, nariz: 1 },
  Levi: { w: 0.045, hS: 0.0135, hI: 0.011, pupila: 0.38, incl: 0.002, iris: '#5b6b7a',
    claro: '#9fb4c4', pest: 0.0048, ala: 0.3, inferior: 0.6, pliegue: 0,
    irisW: 0.25, cejaY: 0.085, cejaArco: 0, cejaDyIn: -0.003, cejaG: 0.0044,
    cejaC: '#1c1c22', boca: 'planaCorta', rubor: 0, nariz: 1, ojera: 0.65 },
  Zoro: { w: 0.045, hS: 0.0145, hI: 0.0115, irisW: 0.25, incl: 0.003, iris: '#4a3a30',
    claro: '#8a6a52', pest: 0.0046, ala: 0.3, inferior: 0.5, pliegue: 0,
    cejaY: 0.090, cejaArco: 0.001, cejaDyIn: -0.005, cejaG: 0.0048, cejaC: '#1e6b3e',
    boca: 'mueca', rubor: 0, nariz: 1.1 },
  Trunks: { w: 0.048, hS: 0.0165, hI: 0.013, incl: 0.001, iris: '#2563eb',
    claro: '#7cc4ff', pest: 0.0042, ala: 0.4, inferior: 0.6, pliegue: 0.7,
    cejaY: 0.091, cejaArco: 0.002, cejaDyIn: -0.002, cejaG: 0.0044, cejaC: '#6a74b8',
    boca: 'firme', rubor: 0, nariz: 0.9 },
  Hinata: { w: 0.051, hS: 0.021, hI: 0.0155, incl: -0.002, iris: '#cfc4f2',
    claro: '#f2edff', pest: 0.0046, ala: 0.7, inferior: 0.9, infTicks: 1,
    pliegue: 1, brillo2: 1, pupila: 0.3, cejaY: 0.096, cejaArco: 0.005,
    cejaDyIn: 0.003, cejaG: 0.0036, cejaC: '#2e2a5e', boca: 'pequena',
    labio: '#c25e6e', rubor: 0.75, nariz: 0.5 },
  Mikasa: { w: 0.047, hS: 0.017, hI: 0.013, incl: 0.001, iris: '#3f3a52',
    claro: '#7a7396', pest: 0.0046, ala: 0.5, inferior: 0.7, pliegue: 0.6,
    cejaY: 0.091, cejaArco: 0.002, cejaG: 0.0042, cejaC: '#23232b',
    boca: 'plana', labio: '#a85a5a', rubor: 0.18, nariz: 0.8 },
  Deku: { w: 0.051, hS: 0.020, hI: 0.015, incl: 0.001, iris: '#16a34a',
    claro: '#6ee7a0', pest: 0.0044, ala: 0.5, inferior: 0.8, pliegue: 1,
    brillo2: 1, cejaY: 0.095, cejaArco: 0.006, cejaG: 0.0044, cejaC: '#14532d',
    boca: 'abierta', rubor: 0.4, nariz: 0.7 },
  Killua: { w: 0.049, hS: 0.019, hI: 0.014, incl: 0.002, iris: '#2563eb',
    claro: '#7cc4ff', pest: 0.0042, ala: 0.4, inferior: 0.6, pliegue: 0.7,
    cejaY: 0.092, cejaArco: 0.003, cejaG: 0.004, cejaC: '#6a7488',
    boca: 'mueca', rubor: 0.15, nariz: 0.7 },
  Sanji: { w: 0.047, hS: 0.017, hI: 0.013, incl: 0.001, iris: '#2563eb',
    claro: '#7cc4ff', pest: 0.0042, ala: 0.4, inferior: 0.6, pliegue: 0.7,
    cejaY: 0.092, cejaArco: 0.004, cejaG: 0.0042, cejaC: '#c9971c',
    boca: 'sonrisaSuave', rubor: 0.12, nariz: 0.9 },
};

function cara(t, def) {
  const n = def.nombre;
  if (n === 'Goku' || n === 'Vegeta') return caraGV(t, def);
  const p = pincelCara(t, def);
  if (n === 'Gojo') { // venda sin ojos: ni ojos ni cejas debajo
    // Sombra suave que la venda proyecta sobre nariz y mejillas.
    p.disco(0, 0.020, 0.064, 0.011, (r) =>
      p.pielClara.clone().lerp(p.pielSombra, (1 - r * r) * 0.38),
      0.0015, 0, 20, 3);
    narizAnime(p, 0.9);
    bocaAnime(p, 'mueca', '#8a4034');
    return;
  }
  // Genéricos según expresión/femenino de la ficha; la tabla manda
  // en los personajes con proporciones propias.
  const tam = Math.min(1.14, Math.max(0.88, def.ojosTam || 1));
  const duro = def.expresion === 'duro', alegre = def.expresion === 'alegre';
  const timido = def.expresion === 'timido';
  const o = CARA_R4[n] || {
    w: 0.049 * tam, hS: def.femenino ? 0.020 : duro ? 0.016 : 0.018,
    hI: def.femenino ? 0.015 : duro ? 0.0125 : 0.014,
    incl: def.femenino ? 0.003 : duro ? 0.003 : 0.001,
    iris: def.ojos || '#26221f',
    claro: '#' + mezclaC(def.ojos || '#26221f', '#ffffff', 0.5).getHexString(),
    pest: def.femenino ? 0.005 : 0.0044, ala: def.femenino ? 0.9 : 0.4,
    inferior: def.femenino ? 1 : 0.6, infTicks: def.femenino ? 1 : 0,
    pliegue: def.femenino ? 1 : 0.6, brillo2: def.femenino ? 1 : 0,
    cejaY: alegre || timido ? 0.095 : 0.091,
    cejaArco: alegre ? 0.006 : timido ? 0.005 : 0.002,
    cejaDyIn: duro ? -0.005 : timido ? 0.003 : 0,
    cejaG: def.femenino ? 0.0036 : 0.0045,
    cejaC: (def.pelo === '#f8fafc' || def.pelo === '#eef2f7') ? '#94a3b8'
      : '#' + oscureceC(def.pelo, 0.8).getHexString(),
    boca: alegre ? 'abierta' : timido ? 'pequena' : duro ? 'plana' : 'sonrisaSuave',
    labio: def.femenino ? '#c25e6e' : '#9a4a3a',
    rubor: def.femenino ? 0.7 : timido ? 0.5 : alegre ? 0.3 : 0,
    nariz: def.femenino ? 0.55 : 0.9,
  };
  if (def.cicatrizOjo && n === 'Todoroki') // quemadura suave tras el ojo
    p.disco(-0.044, 0.056, 0.031, 0.027, (r) =>
      p.pielClara.clone().lerp(new THREE.Color('#d99a86'), (1 - r * r) * 0.85),
      0.0012, 0, 18, 3);
  for (const sd of [-1, 1]) {
    if (n === 'Zoro' && sd < 0) {
      // Ojo cerrado con cicatriz: cuenca, línea curva de pestañas y
      // corte vertical que la atraviesa.
      p.almendra(sd * 0.044, 0.056, o.w + 0.013, o.hS + 0.0075, o.hI + 0.0075,
        o.incl, sd, (u, v) => p.pielClara.clone().lerp(p.pielSombra,
          0.2 + 0.4 * Math.min(Math.sin(Math.PI * u) * 1.6, 1)
            * (1 - Math.abs(v - 0.5) * 1.1)), 0.0014);
      const pts = [], ans = [];
      for (let i = 0; i <= 8; i++) {
        const u = i / 8;
        pts.push([sd * 0.044 + sd * (u - 0.5) * o.w,
          0.054 - Math.sin(Math.PI * u) * 0.004 + o.incl * (u - 0.5)]);
        ans.push(0.0022 + Math.sin(Math.PI * u) * 0.0044);
      }
      p.cinta(pts, ans, '#241a20', 0.0032);
      p.cinta([[-0.045, 0.104], [-0.044, 0.070], [-0.0435, 0.038], [-0.044, 0.014]],
        [0.0022, 0.0042, 0.0042, 0.0022], '#a85f4c', 0.0045);
    } else {
      ojoAnime(p, sd, o);
    }
    cejaAnime(p, sd, { y: o.cejaY, arco: o.cejaArco, dyIn: o.cejaDyIn || 0,
      grosor: o.cejaG, color: o.cejaC });
    ruborAnime(p, sd, o.rubor);
    if (o.ojera) { // Levi: bolsa bajo el ojo, línea y sombra suaves
      const pts = [], ans = [];
      for (let i = 0; i <= 6; i++) {
        const u = 0.15 + (i / 6) * 0.7;
        pts.push(p.arco(sd * 0.044, 0.056, o.w, o.hI + 0.009, o.incl, sd, u, -1));
        ans.push(0.0012 + Math.sin(Math.PI * i / 6) * 0.0012);
      }
      p.cinta(pts, ans, mezclaC(p.pielClara, '#8a6a5e', 0.7), 0.0018);
      p.disco(sd * 0.044, 0.031, 0.021, 0.007, (r) =>
        p.pielClara.clone().lerp(p.pielSombra, (1 - r * r) * 0.4 * o.ojera),
        0.0014, 0, 16, 3);
    }
  }
  narizAnime(p, o.nariz, duro && n !== 'Zoro');
  bocaAnime(p, o.boca, o.labio);
  // Marcas propias, recolocadas sobre la anatomía real.
  if (def.bigotes) for (const sd of [-1, 1]) for (let i = 0; i < 3; i++)
    p.cinta([[sd * 0.027, 0.017 - i * 0.010], [sd * 0.048, 0.019 - i * 0.011],
      [sd * 0.068, 0.022 - i * 0.012]], [0.0022, 0.0024, 0.0014], '#7c4a2d', 0.0022);
  if (def.ojeras) for (const sd of [-1, 1])
    p.disco(sd * 0.044, 0.030, 0.023, 0.009, (r) =>
      p.pielClara.clone().lerp(new THREE.Color('#857b96'), (1 - r * r) * 0.75),
      0.0014, 0, 16, 3);
  if (def.cicatrizCruz) { // Kenshin: cruz en la mejilla
    p.cinta([[-0.063, 0.052], [-0.060, 0.028], [-0.058, 0.006]],
      [0.0022, 0.0030, 0.0022], '#b96a5a', 0.0024);
    p.cinta([[-0.074, 0.030], [-0.060, 0.028], [-0.047, 0.027]],
      [0.0022, 0.0030, 0.0022], '#b96a5a', 0.0024);
  }
  if (def.cicatrizOjo && n === 'Luffy') { // marca pequeña bajo el ojo
    p.cinta([[-0.052, 0.036], [-0.043, 0.024]], [0.0024, 0.0024], '#b96a52', 0.0024);
    p.cinta([[-0.043, 0.036], [-0.052, 0.024]], [0.0024, 0.0024], '#b96a52', 0.0024);
  }
  if (def.marcaFrente) { // Tanjiro: marca irregular con halo en la frente
    p.disco(-0.043, 0.117, 0.021, 0.015, (r) =>
      p.pielClara.clone().lerp(new THREE.Color('#7a2e35'), (1 - r * r) * 0.9),
      0.0032, -0.3, 16, 3);
    p.disco(-0.028, 0.128, 0.012, 0.009, (r) =>
      p.pielClara.clone().lerp(new THREE.Color('#8a3a40'), (1 - r * r) * 0.85),
      0.0033, 0.2, 14, 3);
  }
  if (n === 'Sakura') // rombo en la frente, entre las cejas y la diadema
    p.disco(0, 0.113, 0.0085, 0.0105, () => new THREE.Color('#7c5cbf'),
      0.005, 0, 4, 1);
  if (def.pecas) for (const sd of [-1, 1]) for (let i = 0; i < 3; i++)
    p.disco(sd * (0.020 + i * 0.011), 0.026 - (i % 2) * 0.007, 0.0019, 0.0016,
      () => new THREE.Color('#b57a52'), 0.0022, 0, 8, 1);
}

// ---------- accesorios de cabeza ----------
function cabeza(t, def) {
  const n = def.nombre;
  if (n === 'Naruto' || n === 'Hinata' || n === 'Sakura') {
    // Banda de tela con placa metálica lisa (sin símbolo alguno).
    // N2 solo en Naruto: tela azul marino más ancha, placa mayor con
    // remaches genéricos y cintas traseras largas asimétricas.
    const tela = n === 'Naruto' ? '#1e293b' : n === 'Sakura' ? '#dc2626' : OSCURO;
    if (n === 'Naruto') {
      t.cilindro('head', tela, 0.124, 0.126, 0.060, [0, 0.180, 0.005], [0.10, 0, 0], [1, 1, 0.94], 0, 20);
      t.caja('head', PLATA, 0.100, 0.044, 0.010, [0, 0.180, -0.117], [0.10, 0, 0], 1);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) // remaches, sin grabado
        t.esfera('head', '#8b98a8', 0.005, [sx * 0.042, 0.180 + sy * 0.014, -0.123]);
      for (const s of [-1, 1]) // cintas colgando detrás, viento desigual
        t.caja('head', tela, 0.034, 0.27, 0.006, [s * 0.052, -0.005, 0.132],
          s < 0 ? [0.28, 0, 0.20] : [0.16, 0, -0.08]);
    } else if (n === 'Sakura') {
      // P0: diadema roja alta sin placa (más limpia y lejos de IP);
      // así el rombo de la frente queda visible.
      t.cilindro('head', tela, 0.126, 0.128, 0.030, [0, 0.218, 0.008], [0.22, 0, 0], [1, 1, 0.94], 0, 20);
    } else {
      t.cilindro('head', tela, 0.122, 0.124, 0.052, [0, 0.175, 0.005], [0.06, 0, 0], [1, 1, 0.94], 0, 20);
      t.caja('head', PLATA, 0.085, 0.038, 0.008, [0, 0.172, -0.112], [0.06, 0, 0], 1);
    }
  }
  if (n === 'Luffy') {
    // L1: sombrero de paja genérico con volumen: ala cónica inclinada con
    // borde y anillos de tejido, copa alta, banda del rojo del chaleco y
    // cordones laterales con cuenta de madera. Sin emblema alguno.
    t.cilindro('head', '#e3c078', 0.195, 0.252, 0.034, [0, 0.212, 0], [0.10, 0, -0.06], [1, 1, 1], 0, 26);
    t.toro('head', '#c9a45c', 0.248, 0.009, [0, 0.198, 0], [Math.PI / 2 + 0.10, 0, -0.06]);
    for (const [r, y] of [[0.165, 0.222], [0.200, 0.216], [0.232, 0.209]])
      t.toro('head', '#c9a45c', r, 0.0035, [0, y, 0], [Math.PI / 2 + 0.10, 0, -0.06]);
    t.esfera('head', '#e9cc85', 0.120, [0, 0.232, 0], [1, 0.80, 1]);
    t.cilindro('head', '#d92323', 0.123, 0.126, 0.044, [0, 0.220, 0], [0.10, 0, -0.06], [1, 1, 1], 0, 22);
    for (const s of [-1, 1]) {
      t.cilindro('head', '#8a6a3a', 0.005, 0.005, 0.14, [s * 0.095, 0.13, -0.045], [0, 0, s * 0.15]);
      t.esfera('head', '#b08954', 0.011, [s * 0.106, 0.061, -0.045]); // cuenta
    }
  }
  if (n === 'Sailor Moon') {
    // P0: tiara frontal en V (sin creciente ni anillo completo), gema
    // central, gemas al frente del odango y pendientes de gota dorados.
    for (const s of [-1, 1]) {
      t.caja('head', DORADO, 0.075, 0.02, 0.008, [s * 0.038, 0.148, -0.102], [0, s * -0.25, s * 0.35], 1);
      t.esfera('head', DORADO, 0.009, [s * 0.104, 0.252, -0.042], [1, 1, 0.6], [0,0,0]); // cuenta del moño
      t.esfera('head', DORADO, 0.011, [s * 0.112, 0.045, -0.01], [0.8, 1.3, 0.8]); // pendiente de gota
    }
    t.esfera('head', '#dc2626', 0.016, [0, 0.136, -0.108], [1, 1.15, 0.6]); // gema oval central
  }
  if (n === 'Nezuko') {
    // P0: lazo grande de toros aplastados con cintas, y caña de bambú
    // genérica corta con nudos verdes y cordones rojos colgando.
    for (const s of [-1, 1]) {
      t.toro('head', '#f472b6', 0.034, 0.015, [0.088 + s * 0.04, 0.24, -0.02], [0, s * 0.35, s * 0.5], [1.2, 0.8, 0.5]);
      t.caja('head', '#f472b6', 0.028, 0.09, 0.008, [0.09 + s * 0.025, 0.175, -0.025], [0, 0, s * 0.25]);
      t.toro('head', '#4d7c3a', 0.016, 0.004, [s * 0.022, -0.002, -0.104], [0, Math.PI / 2, 0]); // nudo del bambú
      t.caja('head', '#c22f2f', 0.007, 0.055, 0.005, [s * 0.05, -0.03, -0.102], [0, 0, s * 0.1]); // cordón
    }
    t.esfera('head', '#ec4899', 0.02, [0.09, 0.235, -0.02]); // nudo del lazo
    t.cilindro('head', '#7fae5a', 0.0155, 0.0155, 0.105, [0, -0.002, -0.106], [0, 0, Math.PI / 2], [1, 1, 1], 0, 10);
    for (const dx of [-0.045, 0.045]) // r3: extremos claros de la cana
      t.esfera('head', '#cfe3a8', 0.011, [dx * 1.12, -0.002, -0.106], [0.5, 1, 1]);
  }
  if (n === 'Vash') {
    // Gafas redondas naranjas genéricas grandes: aros que sobresalen del
    // contorno de la cara (rasgo principal), puente y patillas.
    for (const sd of [-1, 1]) {
      t.toro('head', '#f97316', 0.048, 0.009, [sd * 0.05, 0.10, -0.128], [0, 0, 0], [1, 1.08, 1], 1);
      t.caja('head', '#f97316', 0.006, 0.006, 0.11, [sd * 0.098, 0.115, -0.068], [0, sd * 0.12, 0], 1);
    }
    t.caja('head', '#f97316', 0.028, 0.006, 0.006, [0, 0.112, -0.126], [0, 0, 0], 1);
  }
  if (n === 'Gojo') { // venda sobre los ojos (y=0.056), pliegues y nudo trasero
    t.cilindro('head', '#14161f', 0.118, 0.120, 0.072, [0, 0.070, 0.002], [0, 0, 0], [1, 1, 0.95], 0, 20);
    for (const dy of [-0.024, 0.024]) // bordes cosidos de la venda
      t.toro('head', '#2a2f42', 0.117, 0.005, [0, 0.070 + dy, 0.002], [Math.PI / 2, 0, 0], [1, 0.95, 1]);
    for (const [x, rz] of [[-0.055, 0.5], [0.01, -0.4], [0.065, 0.45]]) // r3: pliegues diagonales
      t.caja('head', '#2a2f42', 0.04, 0.007, 0.006, [x, 0.070, -0.113], [0, x * -2.2, rz]);
    for (const s of [-1, 1]) // colas del nudo cayendo por detrás
      t.caja('head', '#14161f', 0.032, 0.20, 0.008, [s * 0.045, -0.045, 0.125], [0.22, 0, s * 0.16]);
    t.esfera('head', '#1c1f2c', 0.026, [0, 0.062, 0.118], [1.2, 0.8, 0.7]); // nudo
  }
  if (n === 'Sakura') for (const s of [-1, 1]) // colas de la diadema
    t.caja('head', '#dc2626', 0.03, 0.17, 0.007, [s * 0.05, 0.045, 0.12], [0.2, 0, s * 0.14]);
  if (def.pendientes) {
    if (n === 'Tanjiro') for (const s of [-1, 1]) { // tag abstracto: círculo en la mitad inferior, sin motivo hanafuda
      t.caja('head', '#8a5a33', 0.006, 0.03, 0.004, [s * 0.11, 0.055, -0.01]); // cordón corto
      t.caja('head', BLANCO, 0.021, 0.045, 0.005, [s * 0.108, 0.018, -0.01], [0, s * 0.25, 0]);
      t.esfera('head', '#c22f2f', 0.0075, [s * 0.111, 0.006, -0.014], [1, 1, 0.4]);
    } else if (n === 'Zoro') for (let i = 0; i < 3; i++) // tres aros dorados fuera del pelo
      t.toro('head', DORADO, 0.016, 0.0045, [-0.118, 0.05 - i * 0.027, -0.005], [0, Math.PI / 2.4, 0], [1, 1, 1], 1);
  }
}

// ---------- torso, espalda y cadera ----------
function cuerpo(t, def, movil) {
  const n = def.nombre;
  const frente = -0.148, espalda = 0.148;
  const panel = (c, w, alto, x, y, z, rz = 0) => {
    // Segmento de cilindro abrazando el torso (frente -Z o espalda +Z).
    const radio = 0.16 + (z < 0 ? -(z + 0.148) : (z - 0.148)), arco = Math.min(2.6, w / radio);
    const centro = z < 0 ? Math.PI : 0;
    const geom = new THREE.CylinderGeometry(radio, radio * 0.94, alto, 12, 1, true,
      centro - arco / 2 + x / radio, arco);
    t.poner('chest', c, geom, [0, y, 0], [0, 0, rz * 0.35]);
  };
  const arco = (c, rSup, rInf, alto, y, arcoLen = 3.8) => {
    // Cilindro parcial abierto por delante (-Z), centrado en la espalda:
    // cuello alto de Sasuke/Trunks y esclavina de Levi.
    const geom = new THREE.CylinderGeometry(rSup, rInf, alto, 18, 1, true, -arcoLen / 2, arcoLen);
    t.poner('chest', c, geom, [0, y, 0], [0, 0, 0], [1, 1, 0.85]);
  };
  const cinturon = (c, tubo = 0.024, y = 0.06, r = 0.166) =>
    t.toro('hips', c, r, tubo, [0, y, 0], [Math.PI / 2, 0, 0], [1, 0.78, 1]);
  const falda = (c, largo = 0.30, rInf = 0.26, rSup = 0.164) =>
    t.cilindro('hips', c, rSup, rInf, largo, [0, 0.02 - largo / 2, 0], [0, 0, 0], [1, 1, 0.82], 0, 18);
  const katanaCadera = (x, y, ang, vaina, mango,
    { guarda = DORADO, guardaBrillo = 1, largo = 0.52, z = 0.02 } = {}) => {
    // Mango, guarda y vaina sobre el mismo eje (antes el mango caía
    // desplazado en Y): e = dirección del eje hacia la empuñadura.
    const e = [Math.sin(ang), -Math.cos(0.25) * Math.cos(ang), -Math.sin(0.25) * Math.cos(ang)];
    const enEje = (d) => [x + e[0] * d, y + e[1] * d, z + e[2] * d];
    t.cilindro('hips', vaina, 0.016, 0.021, largo, [x, y, z], [0.25, 0, ang], [1, 1, 1], 0, 10);
    t.cilindro('hips', guarda, 0.034, 0.034, 0.012, enEje(largo / 2 + 0.008), [0.25, 0, ang], [1, 1, 1], guardaBrillo, 12);
    t.cilindro('hips', mango, 0.018, 0.018, 0.20, enEje(largo / 2 + 0.12), [0.25, 0, ang], [1, 1, 1], 0, 10);
    for (const d of [-0.06, 0, 0.06]) // anillos: se lee empuñadura, no palo
      t.cilindro('hips', OSCURO, 0.0205, 0.0205, 0.014, enEje(largo / 2 + 0.12 + d), [0.25, 0, ang], [1, 1, 1], 0, 10);
  };
  const espadaEspalda = (largo, ancho, hoja, mango) => {
    t.caja('chest', hoja, ancho, largo, 0.016, [0.05, 0.16, espalda + 0.045], [0, 0, 0.62], 1);
    t.mechon('chest', hoja, [0.05 + Math.sin(0.62) * largo / 2, 0.16 + Math.cos(0.62) * largo / 2, espalda + 0.045],
      [Math.sin(0.62), Math.cos(0.62), 0], 0.16, ancho * 0.48);
    t.cilindro('chest', mango, 0.02, 0.02, 0.26, [-0.16, -0.13, espalda + 0.045], [0, 0, 0.62], [1, 1, 1], 0, 10);
  };
  // --- piezas P1 compartidas solo por Kenshin/Ichigo ---
  const plieguesHakama = (c) => { // pliegues sobre el cono de falda()
    const xs = movil ? [-0.07, 0, 0.07] : [-0.14, -0.07, 0, 0.07, 0.14];
    for (const x of xs) {
      const zz = 0.82 * Math.sqrt(Math.max(0.001, 0.237 ** 2 - x * x)) + 0.004;
      t.caja('hips', c, 0.012, 0.40, 0.008, [x, -0.19, -zz], [0.16, -x * 1.6, 0]);
    }
    if (!movil) for (const x of [-0.09, 0, 0.09]) {
      const zz = 0.82 * Math.sqrt(0.237 ** 2 - x * x) + 0.004;
      t.caja('hips', c, 0.012, 0.40, 0.008, [x, -0.19, zz], [-0.16, x * 1.6, 0]);
    }
  };
  const nudoObi = (x, largoCola, anchoCola = 0.035) => {
    t.caja('hips', BLANCO, 0.07, 0.05, 0.025, [x, 0.06, -0.185], [0, x * -1.5, 0]);
    for (const sd of [-1, 1])
      t.caja('hips', BLANCO, anchoCola, largoCola, 0.015,
        [x + sd * 0.026, 0.035 - largoCola / 2, -0.182], [0.06, 0, sd * 0.18]);
  };
  const mangasAnchas = (gi, puno, r = 0.088) => { // caída ancha en el antebrazo
    if (movil) return;
    for (const sd of [-1, 1]) {
      const h = sd < 0 ? 'anteL' : 'anteR';
      t.cilindro(h, gi, r, r * 0.9, 0.15, [sd * 0.15, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], 0, 14);
      t.toro(h, puno, r * 0.92, 0.012, [sd * 0.222, 0, 0], [0, Math.PI / 2, 0]);
    }
  };

  // --- carcasa de torso con volumen (la ropa base se oculta) ---
  const carcasa = (c, rSup = 0.192, rInf = 0.168, alto = 0.54, y = -0.01, opts = {}) => {
    t.cilindro('chest', c, rSup, rInf, alto, [0, y, 0], [0, 0, 0], [1, 1, 0.74], 0, 20);
    for (const sd of [-1, 1]) // hombros (L: caídos, ropa que le queda grande)
      t.esfera('chest', c, 0.064, [sd * 0.168, opts.hombroY ?? 0.20, 0], [1.0, 0.66, 0.9]);
    if (opts.trapecio !== false)
      t.esfera('chest', c, 0.13, [0, 0.235, 0], [1.25, 0.55, 0.85]); // trapecio
  };
  // resto-r2: torso con perfil (cintura/pecho/hombro) por torno, como
  // torsoGV pero para el resto del reparto: adiós cilindro barril.
  const carcasa2 = (c, tipo = 'media', alto = 0.54, y = -0.01, opts = {}) => {
    // Perfil con cintura de verdad y pecho contenido: el torno anterior
    // (r≈0,19-0,20 con hombros y trapecio encima) se leía barril en el
    // resto VRM. Hombro y trapecio quedan como transición, no como bola.
    const perfiles = {
      femenina: [[0.136, -0.30], [0.122, -0.14], [0.154, 0.04], [0.164, 0.15], [0.098, 0.27]],
      esbelta: [[0.144, -0.30], [0.132, -0.14], [0.166, 0.04], [0.176, 0.16], [0.106, 0.27]],
      media: [[0.152, -0.30], [0.140, -0.14], [0.176, 0.04], [0.186, 0.16], [0.112, 0.27]],
      fuerte: [[0.164, -0.30], [0.152, -0.14], [0.196, 0.05], [0.206, 0.17], [0.120, 0.27]],
    };
    const escY = alto / 0.54;
    const torno = new THREE.LatheGeometry(
      perfiles[tipo].map(([r, yy]) => new THREE.Vector2(r, yy * escY)), 28);
    t.poner('chest', c, torno, [0, y, 0], [0, 0, 0], [1, 1, 0.74]);
    if (opts.hombros !== false) for (const sd of [-1, 1])
      t.esfera('chest', c, 0.054, [sd * 0.152, y + 0.20 * escY, 0], [1.05, 0.60, 0.9], [0, 0, -sd * 0.38]);
    if (opts.trapecio !== false)
      t.esfera('chest', c, 0.112, [0, y + 0.232 * escY, 0], [1.12, 0.46, 0.80]); // trapecio
  };
  // Pliegues de tela: hebras sombra cortas pegadas a la elipse del torso
  // (antes a z fijo ±0,128: flotaban fuera de la cintura y se leían
  // púas negras sobre la ropa, sobre todo en Gojo).
  const pliegues = (cSombra, xs = [-0.11, -0.05, 0.05, 0.11], cLuz = null, largo = 0.24) => {
    if (movil) xs = xs.filter((_, i) => i % 2 === 0);
    for (const x of xs) for (const sd of [-1, 1]) {
      const z = sd * (0.74 * Math.sqrt(Math.max(0.004, 0.17 ** 2 - x * x)) - 0.004);
      t.mechon2('chest', [x, 0.08, z], [x * 0.35, -1, sd * 0.05], largo, 0.013,
        { color: cSombra, plano: 0.5, seg: 7 });
    }
  };
  // Calzado con volumen sobre el hueso del pie (puntera + suela).
  const zapatos = (c, suela = '#2b2118') => {
    for (const sd of [-1, 1]) {
      const pie = sd < 0 ? 'pieL' : 'pieR';
      t.esfera(pie, c, 0.058, [0, -0.048, -0.052], [0.88, 0.62, 1.4]);
      t.caja(pie, suela, 0.10, 0.026, 0.23, [0, -0.088, -0.045]);
    }
  };
  // --- mangas que siguen los huesos del brazo ---
  const manga = (sd, cSup, cAnt, rSup = 0.064, rAnt = 0.054, largoAnt = 0.23) => {
    const huesoSup = sd < 0 ? 'brazoL' : 'brazoR';
    const huesoAnt = sd < 0 ? 'anteL' : 'anteR';
    if (cSup) t.cilindro(huesoSup, cSup, rSup, rSup * 0.92, 0.25, [sd * 0.115, 0, 0],
      [0, 0, Math.PI / 2], [1, 1, 1], 0, 14);
    if (cAnt && (!movil || n === 'Vash' || n === 'L' || n === 'Sasuke' || n === 'Trunks')) t.cilindro(huesoAnt, cAnt, rAnt, rAnt * 0.9, largoAnt, [sd * (largoAnt / 2), 0, 0],
      [0, 0, Math.PI / 2], [1, 1, 1], 0, 14);
  };
  const mangas = (cSup, cAnt, rSup, rAnt) => { manga(-1, cSup, cAnt, rSup, rAnt); manga(1, cSup, cAnt, rSup, rAnt); };
  // --- perneras/botas que siguen los huesos de la pierna ---
  const pierna = (sd, cMuslo, cEspinilla, rMuslo = 0.088, rEsp = 0.062) => {
    const hM = sd < 0 ? 'piernaL' : 'piernaR';
    const hE = sd < 0 ? 'espinillaL' : 'espinillaR';
    if (cMuslo) {
      t.cilindro(hM, cMuslo, rMuslo * 1.13, rMuslo * 0.97, 0.47, [0, -0.215, 0], [0, 0, 0], [1, 1, 0.92], 0, 14);
      if (!movil && cMuslo !== PIELC && cMuslo !== def.piel) // sombra de rodilla
        t.toro(hM, '#' + oscureceC(cMuslo, 0.78).getHexString(), rMuslo * 0.99, 0.007,
          [0, -0.435, 0], [Math.PI / 2, 0, 0], [1, 0.92, 1]);
    }
    if (cEspinilla && !movil) t.cilindro(hE, cEspinilla, rEsp * 1.13, rEsp, 0.49, [0, -0.225, 0], [0, 0, 0], [1, 1, 0.92], 0, 14);
  };
  const piernas = (cM, cE, rM, rE) => { pierna(-1, cM, cE, rM, rE); pierna(1, cM, cE, rM, rE); };

  // --- Goku/Vegeta (diseno-goku-vegeta.md §7/§8): torno con perfil
  // pecho/cintura, paneles ≥0,006 por delante de la superficie real
  // (antes a ras: z-fighting) y antebrazo/espinilla también en móvil.
  const panelGV = (c, w, alto, x, y, superficie, rz = 0) => {
    const radio = Math.abs(superficie), arco = Math.min(2.6, w / radio);
    const geom = new THREE.CylinderGeometry(radio, radio * 0.97, alto, 12, 1, true,
      (superficie < 0 ? Math.PI : 0) - arco / 2 + x / radio, arco);
    t.poner('chest', c, geom, [0, y, 0], [0, 0, rz * 0.35]);
  };
  const torsoGV = (g) => {
    const perfil = g
      ? [[0.205, -0.30], [0.188, -0.12], [0.225, 0.06], [0.218, 0.16], [0.120, 0.27]]
      : [[0.172, -0.28], [0.162, -0.12], [0.202, 0.08], [0.196, 0.18], [0.118, 0.27]];
    const torno = new THREE.LatheGeometry(
      perfil.map(([r, y]) => new THREE.Vector2(r, y)), 20);
    t.poner('chest', g ? '#f46a1b' : '#1e40af', torno, [0, 0, 0], [0, 0, 0],
      g ? [1.0, 1, 0.76] : [1.0, 1, 0.76]);
    for (const sd of [-1, 1]) // hombros
      t.esfera('chest', g ? '#f46a1b' : '#1e40af', g ? 0.064 : 0.056,
        [sd * (g ? 0.168 : 0.158), 0.20, 0], [1.0, 0.66, 0.9]);
    // trapecio: transición al cuello, no collar-barril azul
    t.esfera('chest', g ? '#f46a1b' : '#1e40af', g ? 0.13 : 0.115, [0, g ? 0.232 : 0.238, 0],
      g ? [1.22, 0.5, 0.85] : [1.18, 0.5, 0.85]);
    if (!movil) for (const sd of [-1, 1]) for (const z of [-0.125, 0.125]) // pliegues sombra
      t.mechon2('chest', [sd * 0.135, 0.02, z], [sd * 0.25, -1, z < 0 ? -0.15 : 0.15],
        0.20, 0.016, { color: g ? '#c24e12' : '#162f7a', plano: 0.4, seg: 5 });
  };
  const brazosGV = (g) => {
    const piel = def.piel || PIEL;
    for (const sd of [-1, 1]) {
      const brazo = sd < 0 ? 'brazoL' : 'brazoR', ante = sd < 0 ? 'anteL' : 'anteR';
      const mano = sd < 0 ? 'manoL' : 'manoR', rot = [0, 0, -sd * Math.PI / 2];
      if (g) { // manga corta holgada + antebrazo piel (def.piel, §5) + muñequera
        t.cilindro(brazo, '#f46a1b', 0.074, 0.082, 0.25, [sd * 0.115, 0, 0], rot, [1, 1, 1], 0, 14);
        if (!movil) t.toro(brazo, '#c24e12', 0.076, 0.012, [sd * 0.235, 0, 0], [0, Math.PI / 2, 0]);
        t.cilindro(ante, piel, 0.052, 0.056, 0.23, [sd * 0.115, 0, 0], rot, [1, 1, 1], 0, 12);
        t.cilindro(ante, '#1d4ed8', 0.058, 0.062, 0.10, [sd * 0.19, 0, 0], rot, [1, 1, 1], 0, 12);
        if (!movil) for (const dx of [0.14, 0.24])
          t.toro(ante, '#173a8a', 0.060, 0.010, [sd * dx, 0, 0], [0, Math.PI / 2, 0]);
      } else { // manga del mono + guante blanco con mano cubierta
        t.cilindro(brazo, '#1e40af', 0.058, 0.065, 0.25, [sd * 0.115, 0, 0], rot, [1, 1, 1], 0, 14);
        t.cilindro(ante, '#eef2f7', 0.050, 0.056, 0.24, [sd * 0.12, 0, 0], rot, [1, 1, 1], 0, 12);
        if (!movil) t.toro(ante, '#c3cede', 0.064, 0.014, [sd * 0.02, 0, 0], [0, Math.PI / 2, 0]);
        t.esfera(mano, '#eef2f7', 0.048, [sd * 0.055, 0, 0], [0.85, 1.15, 0.95]);
      }
    }
  };
  const piernasGV = (g) => {
    for (const sd of [-1, 1]) {
      const muslo = sd < 0 ? 'piernaL' : 'piernaR', esp = sd < 0 ? 'espinillaL' : 'espinillaR';
      const pie = sd < 0 ? 'pieL' : 'pieR'; // hoy vrm-modelo.js no lo pasa: se omite solo
      if (g) { // pantalón holgado; espinilla naranja y solo el tramo bajo azul
        t.cilindro(muslo, '#f46a1b', 0.108, 0.096, 0.47, [0, -0.215, 0], [0, 0, 0], [1, 1, 0.92], 0, 14);
        if (!movil) t.toro(muslo, '#c24e12', 0.088, 0.020, [0, -0.40, 0], [Math.PI / 2, 0, 0], [1, 0.92, 1]);
        t.cilindro(esp, '#f46a1b', 0.082, 0.070, 0.26, [0, -0.13, 0], [0, 0, 0], [1, 1, 0.92], 0, 12);
        t.cilindro(esp, '#1d4ed8', 0.072, 0.078, 0.20, [0, -0.36, 0], [0, 0, 0], [1, 1, 0.92], 0, 12);
        t.caja(esp, '#c22f2f', 0.045, 0.07, 0.016, [0, -0.34, -0.072]); // franja lisa, sin símbolo
        t.esfera(pie, '#2f63e8', 0.062, [0, -0.045, -0.055], [0.85, 0.6, 1.35]); // puntera
      } else { // mono ceñido + bota blanca de puntera dorada
        t.cilindro(muslo, '#1e40af', 0.090, 0.078, 0.47, [0, -0.215, 0], [0, 0, 0], [1, 1, 0.92], 0, 14);
        t.cilindro(esp, '#1e40af', 0.060, 0.052, 0.28, [0, -0.14, 0], [0, 0, 0], [1, 1, 0.92], 0, 12);
        t.cilindro(esp, '#eef2f7', 0.062, 0.068, 0.22, [0, -0.37, 0], [0, 0, 0], [1, 1, 0.92], 0, 12);
        t.esfera(pie, '#e0aa3e', 0.060, [0, -0.045, -0.055], [0.85, 0.6, 1.35]); // puntera
        t.caja(pie, '#8b98a8', 0.105, 0.028, 0.24, [0, -0.088, -0.045]); // suela
      }
    }
  };

  // Carcasa, mangas y piernas por personaje (volumen, no paneles).
  const PIELC = def.piel || '#f0bd8f'; // misma piel que la cara, sin salto de tono
  if (n === 'Goku' || n === 'Vegeta') {
    torsoGV(n === 'Goku'); brazosGV(n === 'Goku'); piernasGV(n === 'Goku');
  } else if (n === 'Naruto') { // N4: naranja saturado, mangas bicolor y puño
    carcasa2('#ff7a1a', 'media'); pliegues('#c24e12', [-0.11, -0.05, 0.05, 0.11], '#ffa04d');
    mangas('#23272f', '#ff7a1a', 0.070, 0.056);
    for (const sd of [-1, 1])
      t.cilindro(sd < 0 ? 'anteL' : 'anteR', '#23272f', 0.058, 0.058, 0.05, [sd * 0.20, 0, 0], [0, 0, Math.PI / 2]);
    piernas('#f97316', '#f97316', 0.078, 0.056); // r3ap: naranja entero + hueco entre piernas (antes abrigo+ pilar negro)
  } else if (n === 'Luffy') { // L4: sin mangas, brazo de su piel (def.piel)
    carcasa('#d92323', 0.20, 0.175); mangas(def.piel, def.piel, 0.058, 0.050);
    piernas('#2f5fb3', def.piel, 0.092, 0.056);
  } else if (n === 'Kenshin') { carcasa2('#a63a50', 'esbelta'); // r3 pulido: perfil + pliegues
    pliegues('#7f2d3f', [-0.10, -0.045, 0.045, 0.10], '#c65a72');
    mangas('#a63a50', '#a63a50', 0.082, 0.088);
    piernas('#e8e4da', '#e8e4da', 0.082, 0.058); // r3ap: hueco entre perneras del hakama
  } else if (n === 'Ichigo') { carcasa('#14161c', 0.215, 0.185); mangas('#14161c', '#14161c', 0.085, 0.09);
    piernas('#14161c', '#14161c', 0.102, 0.072);
  } else if (n === 'Zoro') { carcasa2('#e8ede4', 'media', 0.54, -0.01, { trapecio: false });
    pliegues('#b9c4b2', [-0.11, 0.11], '#ffffff');
    mangas(null, PIELC, 0, 0.042);
    piernas('#1f3d2b', '#17181c', 0.084, 0.060); zapatos('#17181c');
  } else if (n === 'Sakura') {
    // P0/P1: top #c81e3a con cintura (0.185→0.15) y hombros descubiertos
    // de verdad: sin esferas de hombro de carcasa, solo tirante y guante corto.
    carcasa2('#c81e3a', 'femenina', 0.54, -0.01, { hombros: false, trapecio: false });
    pliegues('#8f1229', [-0.09, 0.09], '#e84a68', 0.20);
    for (const sd of [-1, 1]) {
      t.esfera('chest', '#a4133c', 0.034, [sd * 0.132, 0.208, 0], [1.0, 0.40, 0.85]); // tirante
      if (!movil) t.cilindro(sd < 0 ? 'anteL' : 'anteR', '#111827', 0.050, 0.046, 0.09,
        [sd * 0.19, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], 0, 14); // guante distal (r3ap: no codera)
    }
    mangas(PIELC, PIELC, 0.052, 0.048); // r3ap: brazo entero de piel, hombro descubierto
    piernas('#334155', '#111827', 0.062, 0.047); zapatos('#111827', '#3a2a20');
  } else if (n === 'Sailor Moon') {
    // P1: manga abullonada + antebrazo piel + guante blanco distal con borde rojo.
    carcasa2('#f4f6fb', 'femenina', 0.54, -0.01, { hombros: false, trapecio: false });
    pliegues('#c3cede', [-0.09, 0.09], '#ffffff', 0.18);
    mangas(null, PIELC, 0, 0.046);
    for (const sd of [-1, 1]) {
      t.esfera(sd < 0 ? 'brazoL' : 'brazoR', BLANCO, 0.052, [sd * 0.032, 0, 0], [1.05, 0.88, 0.95]); // manga abullonada
      if (!movil) {
        t.cilindro(sd < 0 ? 'anteL' : 'anteR', BLANCO, 0.052, 0.047, 0.13,
          [sd * 0.165, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], 0, 14);
        t.cilindro(sd < 0 ? 'anteL' : 'anteR', '#dc2626', 0.054, 0.054, 0.025,
          [sd * 0.105, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], 0, 14); // borde del guante
      }
    }
    piernas(PIELC, '#dc2626', 0.058, 0.044); zapatos('#b91c1c', '#7f1d1d');
    for (const sd of [-1, 1]) // borde blanco de la bota
      t.toro(sd < 0 ? 'espinillaL' : 'espinillaR', BLANCO, 0.054, 0.011, [0, -0.10, 0], [Math.PI / 2, 0, 0], [1, 0.92, 1]);
  } else if (n === 'Tanjiro') { carcasa2('#14532d', 'media');
    mangas('#166534', '#166534', 0.064, 0.060);
    piernas('#111827', '#e8e4da', 0.070, 0.050); zapatos('#5f3421', '#3a2a20');
  } else if (n === 'Nezuko') { carcasa2('#f7b1c8', 'femenina');
    mangas('#f7b1c8', '#f7b1c8', 0.072, 0.076);
    piernas(PIELC, '#f8fafc', 0.056, 0.042); zapatos('#7c2d12', '#4a2a18');
  } else if (n === 'Gojo') { // resto-r2: rama propia (antes caía en el genérico)
    carcasa2('#273146', 'esbelta', 0.52, -0.01, { trapecio: false });
    pliegues('#1a2233', [-0.10, 0.10], '#3a4767', 0.22);
    mangas('#273146', '#212b40', 0.064, 0.053);
    piernas('#212b40', '#1a2233', 0.082, 0.060); zapatos('#111827', '#0c0f16');
  } else if (n === 'Sasuke') { carcasa2('#dbe2ee', 'esbelta', 0.54, -0.01, { trapecio: false });
    pliegues('#aeb9cc', [-0.11, 0.11], '#ffffff', 0.20);
    manga(-1, '#dbe2ee', '#cfd6e4', 0.066, 0.058);   // antebrazo vendado claro
    manga(1, '#dbe2ee', '#2b3350', 0.066, 0.058);    // calentador oscuro
    for (const dx of [-0.06, -0.13])                 // vueltas de la venda
      t.toro('anteL', '#aeb9cc', 0.056, 0.008, [dx, 0, 0], [0, Math.PI / 2, 0]);
    piernas('#1f2937', '#1f2937', 0.078, 0.056); zapatos('#111827', '#2b2118');
  } else if (n === 'Levi') { carcasa2('#6b4a2f', 'esbelta', 0.46, 0.03, { trapecio: false }); // chaqueta corta
    mangas('#6b4a2f', '#5d3f27', 0.060, 0.050);
    piernas('#e8e4da', '#5f3421', 0.074, 0.058); zapatos('#4a2e1c', '#2b1c10');
  } else if (n === 'Mikasa') { carcasa('#7c4a21', 0.19, 0.17); mangas('#7c4a21', '#7c4a21', 0.066, 0.054);
    piernas(BLANCO, '#5f3421', 0.084, 0.064);
  } else if (n === 'Killua') { carcasa('#1d4ed8', 0.19, 0.17); mangas('#1d4ed8', BLANCO, 0.066, 0.052);
    piernas('#475569', PIELC, 0.086, 0.056);
  } else if (n === 'L') { carcasa('#f4f1ea', 0.205, 0.19, 0.56, -0.02, { hombroY: 0.18, trapecio: false });
    mangas('#f4f1ea', '#f4f1ea', 0.072, 0.062);      // jersey holgado, mangas anchas
    for (const sd of [-1, 1])                        // puño caído sobre media mano
      t.cilindro(sd < 0 ? 'anteL' : 'anteR', '#e9e4d8', 0.066, 0.07, 0.08,
        [sd * 0.21, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], 0, 14);
    piernas('#2f4fb8', '#2f4fb8', 0.088, 0.062);
  } else if (n === 'Trunks') { carcasa('#2c3a7d', 0.195, 0.175, 0.46, 0.03); // chaqueta corta azul
    mangas('#2c3a7d', '#2c3a7d', 0.068, 0.06);
    for (const sd of [-1, 1]) {                      // puño oscuro + franja de acento
      t.cilindro(sd < 0 ? 'anteL' : 'anteR', '#1c2130', 0.062, 0.062, 0.07,
        [sd * 0.195, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], 0, 14);
      t.cilindro(sd < 0 ? 'anteL' : 'anteR', '#facc15', 0.063, 0.063, 0.025,
        [sd * 0.225, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], 0, 14);
    }
    piernas('#374151', '#eab308', 0.09, 0.066);
  } else if (n === 'Yusuke') {
    // Uniforme escolar verde oscuro genérico (sin escudo ni símbolos):
    // chaqueta desabrochada arriba con camisa blanca en V, botones en
    // columna central, bolsillos de pecho y pantalón más oscuro/azulado.
    carcasa('#14532d', 0.205, 0.18);
    mangas('#14532d', '#14532d', 0.068, 0.056);
    if (!movil) for (const sd of [-1, 1]) // puño oscuro: rompe el verde
      // continuo (en móvil el antebrazo se omite: no sumar mallas)
      t.cilindro(sd < 0 ? 'anteL' : 'anteR', '#0d3b20', 0.06, 0.06, 0.07, [sd * 0.20, 0, 0], [0, 0, Math.PI / 2]);
    piernas('#1a3d2a', '#1a3d2a', 0.09, 0.064);
    panel(BLANCO, 0.07, 0.16, 0, 0.17, frente - 0.006);             // camisa en V
    for (const sd of [-1, 1]) // solapas del cuello abierto (z ajustada a
      // la carcasa real: a -0.09 quedarían dentro del trapecio)
      t.caja('chest', '#0d3b20', 0.07, 0.09, 0.018, [sd * 0.055, 0.25, -0.118], [0, sd * -0.35, sd * -0.5]);
    panel('#0d3b20', 0.028, 0.46, 0, -0.02, frente - 0.01);        // tapeta
    for (let i = 0; i < 4; i++)                                    // botones en columna
      t.esfera('chest', DORADO, 0.013, [0, 0.12 - i * 0.12, frente - 0.014], [1, 1, 0.5]);
    for (const sd of [-1, 1]) {                                    // bolsillos de pecho
      t.caja('chest', '#0d3b20', 0.07, 0.05, 0.012, [sd * 0.09, 0.10, -0.145], [0, sd * -0.3, 0]);
      t.esfera('chest', DORADO, 0.008, [sd * 0.09, 0.10, -0.155], [1, 1, 0.5]);
    }
    cinturon('#17181c', 0.038);
    t.caja('hips', DORADO, 0.055, 0.04, 0.015, [0, 0.06, -0.20]);  // hebilla
  } else if (n === 'Vash') {
    // Abrigo rojo largo con cuello alto, pecho negro, correas y faldones;
    // brazo izquierdo mecánico plateado segmentado.
    carcasa('#b91c1c', 0.20, 0.185, 0.58, -0.03);
    manga(1, '#b91c1c', '#b91c1c', 0.068, 0.056);                  // derecho: manga roja
    // izquierdo: manga corta (0.16) y brazo mecánico plateado desde ahí,
    // con anillo de hombro; antebrazo y mano segmentados con dedos rígidos
    t.cilindro('brazoL', '#b91c1c', 0.068, 0.063, 0.16, [-0.08, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], 0, 14);
    // brillo 0 aquí y en la correa de bota: se fusionan con la manga/
    // espinilla existentes y no suman mallas (presupuesto del diseño)
    t.cilindro('brazoL', PLATA, 0.058, 0.054, 0.12, [-0.20, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], 0, 14);
    t.toro('brazoL', '#8b98a8', 0.07, 0.012, [-0.16, 0, 0], [0, Math.PI / 2, 0], [1, 1, 1], 0);
    t.cilindro('anteL', PLATA, 0.056, 0.05, 0.24, [-0.12, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], 1, 14);
    for (let i = 0; i < 3; i++)                                    // anillos del brazo mecánico
      t.toro('anteL', '#8b98a8', 0.056, 0.009, [-0.05 - i * 0.07, 0, 0], [0, Math.PI / 2, 0], [1, 1, 1], 1);
    t.cilindro('manoL', PLATA, 0.045, 0.04, 0.09, [-0.045, 0, 0], [0, 0, Math.PI / 2], [1, 1, 1], 1, 12);
    for (const dy of [-0.02, 0, 0.02])                             // dedos rígidos
      t.caja('manoL', PLATA, 0.05, 0.012, 0.012, [-0.115, dy, dy === 0 ? 0.005 : -0.01], [0, 0, dy * 2], 1);
    piernas('#1f2937', '#5f3421', 0.088, 0.072);                   // pantalón y botas altas
    if (!movil) for (const sd of [-1, 1])                          // correa de bota
      t.toro(sd < 0 ? 'espinillaL' : 'espinillaR', PLATA, 0.076, 0.01, [0, -0.32, 0],
        [Math.PI / 2, 0, 0], [1, 0.92, 1], 0);
    t.cilindro('chest', '#8f1414', 0.125, 0.145, 0.13, [0, 0.26, 0.01], [0, 0, 0], [1, 1, 0.85], 0, 16); // cuello alto visible
    for (const sd of [-1, 1]) // solapas que abren el cuello por delante
      t.mechon('chest', '#8f1414', [sd * 0.07, 0.27, -0.08], [sd * 0.4, -0.8, -0.3], 0.14, 0.045);
    panel('#17181c', 0.11, 0.34, 0, 0.02, frente - 0.008);         // pecho negro estrecho
    panel('#5f3421', 0.045, 0.44, 0, -0.04, frente - 0.016, 0.5);  // correas de cuero
    panel('#5f3421', 0.045, 0.44, 0, -0.04, frente - 0.016, -0.5);
    for (const sd of [-1, 1]) {                                    // hebillas y botones
      t.caja('chest', PLATA, 0.05, 0.04, 0.012, [sd * 0.07, 0.10, frente - 0.02], [0, 0, sd * 0.5], 1);
      t.esfera('chest', DORADO, 0.014, [sd * 0.085, 0.16, frente - 0.012], [1, 1, 0.5]);
    }
    cinturon('#17181c', 0.045);
    // faldones largos con abertura en V: cono trasero + bajo cosido oscuro
    // + dos piezas frontales por lado que se abren hacia abajo (rz sd*0.10
    // aleja el bajo del centro) dejando ver la pierna entre ambos
    const faldon = new THREE.CylinderGeometry(0.20, 0.37, 0.72, 20, 1, true, -2.05, 4.1);
    t.poner('hips', '#a31616', faldon, [0, -0.30, 0.01], [0, 0, 0], [1, 1, 0.84]);
    const bajo = new THREE.CylinderGeometry(0.36, 0.38, 0.06, 20, 1, true, -2.05, 4.1);
    t.poner('hips', '#7f1d1d', bajo, [0, -0.63, 0.01], [0, 0, 0], [1, 1, 0.84]);
    for (const sd of [-1, 1]) {
      t.caja('hips', '#b91c1c', 0.11, 0.30, 0.025, [sd * 0.13, -0.14, -0.155], [0.12, sd * -0.1, sd * 0.10]);
      t.caja('hips', '#b91c1c', 0.14, 0.34, 0.025, [sd * 0.15, -0.44, -0.165], [0.12, sd * -0.1, sd * 0.10]);
    }
  } else if (def.torso) {
    carcasa(def.torso, 0.20, 0.175);
    mangas(def.manga === 'piel' ? null : (def.manga || def.torso),
      def.manga === 'piel' ? PIELC : (def.manga || def.torso), 0.066, 0.054);
    piernas(def.piernas || def.torso, def.calzado || def.piernas || def.torso, 0.088, 0.062);
  }

  if (n === 'Goku') {
    // Gi naranja sobre camiseta azul (§7.1), paneles con offset del torno
    // (frente real z≈-0,171); espalda lisa, sin emblema ni símbolo (§0).
    panelGV('#1d4ed8', 0.11, 0.30, 0, 0.08, -0.176);                 // camiseta, V abierta
    t.toro('chest', '#173a8a', 0.085, 0.018, [0, 0.245, -0.02], [Math.PI / 2.15, 0, 0], [1, 0.85, 1]);
    for (const sd of [-1, 1]) {
      t.esfera('chest', '#ff8a3d', 0.085, [sd * 0.095, 0.10, -0.115], [1.05, 0.8, 0.55]); // pectoral
      panelGV('#f46a1b', 0.16, 0.44, sd * 0.118, 0.0, -0.180, -sd * 0.14);  // solapa
      panelGV('#c24e12', 0.035, 0.44, sd * 0.052, 0.02, -0.184, -sd * 0.14); // borde interior
    }
    panelGV('#f46a1b', 0.34, 0.40, 0, 0.02, 0.176);                  // espalda lisa
    t.toro('hips', '#1d4ed8', 0.192, 0.042, [0, 0.055, 0], [Math.PI / 2, 0, 0], [1, 0.8, 1]);
    t.esfera('hips', '#1d4ed8', 0.038, [0, 0.055, -0.185], [1.15, 0.8, 0.6]); // nudo
    for (const sd of [-1, 1])                                        // dos colas
      t.caja('hips', '#173a8a', 0.038, 0.15, 0.018, [sd * 0.042, -0.05, -0.180], [0, 0, sd * 0.20]);
  } else if (n === 'Vegeta') {
    // Mono azul + coraza blanca/dorada genérica con volumen (§7.2), sin símbolos.
    // Placa ahusada pecho→cintura (torno elíptico), sin pectorales-esfera.
    const coraza = new THREE.LatheGeometry([[0.162, -0.25], [0.176, -0.10],
      [0.202, 0.06], [0.196, 0.17], [0.126, 0.25]].map(([r, y]) =>
      new THREE.Vector2(r, y)), 24);
    t.poner('chest', '#eef2f7', coraza, [0, 0.01, -0.006], [0, 0, 0], [1, 1, 0.78]);
    for (const sd of [-1, 1]) {
      t.caja('chest', '#a97824', 0.085, 0.012, 0.014, [sd * 0.088, 0.035, -0.158], [0, sd * -0.25, -sd * 0.12]);
      t.caja('chest', '#c3cede', 0.010, 0.09, 0.012, [sd * 0.168, 0.09, -0.082], [0, sd * -0.55, sd * 0.2]); // costura lateral
      // hombrera contenida en dos capas, pegada al hombro y en pendiente
      t.esfera('chest', '#eef2f7', 0.070, [sd * 0.192, 0.20, 0], [1.12, 0.58, 0.95], [0, 0, -sd * 0.30]);
      t.esfera('chest', '#ffffff', 0.054, [sd * 0.20, 0.228, 0], [1.14, 0.48, 0.88], [0, 0, -sd * 0.30]);
      t.mechon2('chest', [sd * 0.242, 0.202, 0], [sd * 1, 0.02, 0], 0.06, 0.030,
        { color: '#eef2f7', brillo: '#ffffff', sombra: '#c3cede', plano: 0.7, seg: movil ? 5 : 7 });
      if (!movil) t.toro('chest', '#d9a441', 0.064, 0.010, [sd * 0.192, 0.168, 0], [Math.PI / 2, 0, 0]);
    }
    t.caja('chest', '#9fb0c4', 0.012, 0.14, 0.016, [0, 0.09, -0.160]); // surco central
    for (const sd of [-1, 1]) // sombra lateral y costura pectoral: volumen, no barril blanco
      panelGV('#c3cede', 0.075, 0.34, sd * 0.148, 0.0, -0.150, sd * 0.10);
    // abdomen dorado segmentado (3 paneles alternos)
    panelGV('#e0aa3e', 0.26, 0.04, 0, -0.055, -0.158);
    panelGV('#c9932f', 0.24, 0.04, 0, -0.102, -0.152);
    panelGV('#e0aa3e', 0.22, 0.04, 0, -0.149, -0.146);
    t.toro('chest', '#d9a441', 0.108, 0.015, [0, 0.262, -0.01],
      [Math.PI / 2 - 0.15, 0, 0], [1.05, 0.85, 1]);                   // cuello de coraza
    t.toro('hips', '#d9a441', 0.168, 0.026, [0, 0.05, 0], [Math.PI / 2, 0, 0], [1, 0.8, 1]);
    for (const sd of [-1, 1]) { // resto-r2: faldones laterales de la coraza
      t.caja('hips', '#eef2f7', 0.085, 0.17, 0.022, [sd * 0.168, -0.07, 0.01], [0, sd * 0.25, sd * 0.12]);
      t.caja('hips', '#d9a441', 0.085, 0.020, 0.025, [sd * 0.182, -0.152, 0.01], [0, sd * 0.25, sd * 0.12]);
    }
    t.caja('hips', '#eef2f7', 0.20, 0.16, 0.025, [0, -0.06, 0.155], [-0.1, 0, 0]); // faldón trasero
  } else if (n === 'Naruto') {
    // N4: canesú de hombros oscuros (adiós «babero negro»), cremallera
    // visible con tirador, cuello de chaqueta abierto y cinturón con
    // hebilla. Espalda sin espiral: dos franjas reflectantes genéricas
    // inventadas (ropa de trabajo, cero símbolo).
    for (const sd of [-1, 1])
      t.esfera('chest', '#23272f', 0.075, [sd * 0.155, 0.205, 0], [1.15, 0.7, 0.95]);
    panel('#23272f', 0.24, 0.09, 0, 0.205, frente);
    panel(OSCURO, 0.36, 0.17, 0, 0.16, espalda);
    panel('#facc15', 0.30, 0.022, 0, 0.10, espalda + 0.006);        // reflectantes
    panel('#facc15', 0.30, 0.022, 0, 0.045, espalda + 0.006);
    panel('#23272f', 0.024, 0.44, 0, -0.03, frente - 0.012);        // cremallera
    t.caja('chest', PLATA, 0.016, 0.028, 0.008, [0, 0.13, frente - 0.02], [0, 0, 0], 1);
    t.cilindro('chest', '#23272f', 0.105, 0.122, 0.055, [0, 0.242, 0], [0, 0, 0], [1, 1, 0.85], 0, 16); // r3ap: cuello sin bloque a la barbilla
    t.toro('chest', '#ff7a1a', 0.122, 0.020, [0, 0.218, 0], [Math.PI / 2, 0, 0], [1, 0.82, 1]); // r3ap
    cinturon('#23272f', 0.028); // r3ap: sin donut que sobresale a los lados
    t.caja('hips', PLATA, 0.05, 0.036, 0.014, [0, 0.06, -0.198], [0, 0, 0], 1); // hebilla
  } else if (n === 'Luffy') {
    // L4: chaleco abierto de verdad (pecho de su piel, no rendija),
    // solapas en V con botones dorados inventados, hombreras sin manga
    // y faja cilíndrica con nudo lateral y dos cabos. Sin cicatriz en X.
    panel(def.piel, 0.17, 0.40, 0, 0.0, frente - 0.008);           // pecho al aire
    panel('#d92323', 0.115, 0.44, -0.148, 0.0, frente, 0.12);       // solapas en V
    panel('#d92323', 0.115, 0.44, 0.148, 0.0, frente, -0.12);
    for (const sd of [-1, 1]) {
      for (const y of [0.14, 0.02, -0.10])                          // botones inventados
        t.esfera('chest', DORADO, 0.011, [sd * 0.105, y, frente - 0.016], [1, 1, 0.5]);
      t.esfera('chest', '#d92323', 0.072, [sd * 0.175, 0.215, 0], [1.05, 0.62, 0.95]); // hombrera
    }
    panel('#d92323', 0.36, 0.42, 0, 0.0, espalda);
    t.cilindro('hips', '#f7c948', 0.192, 0.202, 0.115, [0, 0.045, 0], [0, 0, 0], [1, 1, 0.80], 0, 18); // faja
    t.caja('hips', '#f7c948', 0.07, 0.06, 0.035, [-0.11, 0.03, -0.155], [0, 0.3, 0.25]); // nudo
    t.caja('hips', '#eab308', 0.045, 0.17, 0.018, [-0.13, -0.09, -0.15], [0.1, 0, 0.18]); // cabos
    t.caja('hips', '#eab308', 0.045, 0.17, 0.018, [-0.07, -0.10, -0.165], [0.1, 0, -0.10]);
  } else if (n === 'Kenshin') {
    // P0/P1: gi rosa con cruce en sombra, V blanca ancha, obi con nudo
    // lateral, hakama claro plisado y katana de guarda oscura mate.
    for (const s of [-1, 1]) // r3ap: V en dos paneles (antes franja central = corbata)
      panel(BLANCO, 0.09, 0.22, s * 0.052, 0.11, frente + 0.005, s * -0.55);
    panel('#a63a50', 0.17, 0.44, -0.105, -0.02, frente, 0.16);
    panel('#a63a50', 0.17, 0.44, 0.105, -0.02, frente, -0.16);
    panel('#7f2d3f', 0.045, 0.42, -0.055, 0.0, frente - 0.004, 0.5); // cruce del gi
    panel('#7f2d3f', 0.045, 0.42, 0.055, 0.0, frente - 0.004, -0.5);
    panel('#a63a50', 0.38, 0.46, 0, -0.02, espalda);
    t.toro('chest', '#8f3049', 0.108, 0.018, [0, 0.25, -0.01], [Math.PI / 2.2, 0, 0], [1, 0.82, 1]); // cuello gi
    cinturon(BLANCO, 0.030); // r3ap
    nudoObi(-0.06, 0.13);
    falda('#e8e4da', 0.42, 0.30, 0.175);                                  // hakama
    plieguesHakama('#cfc8b8');
    t.toro('hips', '#d8d2c2', 0.295, 0.016, [0, -0.395, 0], [Math.PI / 2, 0, 0], [1, 0.82, 1]); // bajo
    mangasAnchas('#a63a50', '#8f3049');
    katanaCadera(-0.19, 0.0, 1.38, '#3a2a20', '#5b3a24', { guarda: '#2b2118', guardaBrillo: 0 });
    for (const [x, y] of [[-0.02, -0.09], [0.03, -0.10]])         // cordón genérico
      t.toro('hips', '#7c2d12', 0.028, 0.007, [x, y, -0.03], [0.2, 0.3, 0]);
  } else if (n === 'Ichigo') {
    // P0/P1: negro integral con V profunda, correa cruzada con hebilla,
    // obi con nudo frontal, hakama plisado de bajo irregular y hoja
    // ancha oscura de filo claro, empuñadura sobre el hombro derecho.
    panel(BLANCO, 0.09, 0.34, 0, 0.02, frente + 0.005);            // V profunda
    panel('#14161c', 0.17, 0.44, -0.105, -0.02, frente, 0.16);
    panel('#14161c', 0.17, 0.44, 0.105, -0.02, frente, -0.16);
    panel('#2a2e38', 0.04, 0.42, -0.055, 0.0, frente - 0.004, 0.5); // borde de solapa
    panel('#2a2e38', 0.04, 0.42, 0.055, 0.0, frente - 0.004, -0.5);
    panel('#14161c', 0.38, 0.46, 0, -0.02, espalda);
    panel('#5b2a1a', 0.055, 0.52, 0, 0.0, frente - 0.01, 0.55);    // correa cruzada
    panel('#5b2a1a', 0.055, 0.52, 0, 0.0, espalda + 0.01, -0.55);
    t.caja('chest', PLATA, 0.045, 0.035, 0.012, [0, 0.08, frente - 0.022], [0, 0, 0.19], 1); // hebilla
    cinturon(BLANCO, 0.04);
    nudoObi(0, 0.17, 0.04);
    falda('#14161c', 0.42, 0.30, 0.175);                                  // hakama
    plieguesHakama('#262a33');
    if (!movil) for (const [x, largo] of [[-0.15, 0.05], [-0.05, 0.09], [0.05, 0.05], [0.15, 0.09]])
      t.caja('hips', '#14161c', 0.07, largo, 0.012,
        [x, -0.38 - largo / 2, -0.82 * Math.sqrt(0.30 ** 2 - x * x) - 0.002], [0.16, -x * 1.2, 0]); // bajo irregular
    mangasAnchas('#14161c', '#23262e');
    // Hoja ancha genérica sin guarda (~0.92 con la punta): cuerpo
    // oscuro, filo claro en el borde inferior y punta roma asimétrica
    // desplazada hacia el filo; el extremo inferior queda sobre la
    // cadera y la hoja va a espalda+0.06 (respaldo de la silla).
    const rz = -0.58, d = [Math.sin(-rz), Math.cos(rz)]; // eje hacia la empuñadura
    const centroHoja = [-0.05, 0.06, espalda + 0.06];
    t.caja('chest', '#23262e', 0.15, 0.82, 0.016, centroHoja, [0, 0, rz], 1);
    t.caja('chest', '#d7dde6', 0.03, 0.78, 0.018,
      [centroHoja[0] + 0.050, centroHoja[1] - 0.033, centroHoja[2] + 0.002], [0, 0, rz], 1); // filo
    t.mechon('chest', '#23262e',
      [centroHoja[0] - d[0] * 0.38 + 0.025, centroHoja[1] - d[1] * 0.38 - 0.016, centroHoja[2]],
      [-d[0], -d[1], 0], 0.14, 0.055);                            // punta roma
    const mangoC = [centroHoja[0] + d[0] * 0.53, centroHoja[1] + d[1] * 0.53, centroHoja[2]];
    t.cilindro('chest', '#3a2a20', 0.021, 0.021, 0.24, mangoC, [0, 0, rz], [1, 1, 1], 0, 10);
    for (const dd of [-0.07, 0, 0.07])                             // anillos de la empuñadura
      t.cilindro('chest', '#8a2f2f', 0.024, 0.024, 0.016,
        [mangoC[0] + d[0] * dd, mangoC[1] + d[1] * dd, mangoC[2]], [0, 0, rz], [1, 1, 1], 0, 10);
    t.esfera('chest', '#8a2f2f', 0.026,
      [mangoC[0] + d[0] * 0.13, mangoC[1] + d[1] * 0.13, mangoC[2]]); // pomo
  } else if (n === 'Zoro') {
    // P0/P1: torso claro abierto con piel en V, haramaki oscuro con
    // bandas, tres vainas en abanico y bandana en el brazo izquierdo.
    for (const sd of [-1, 1]) { // V de piel solo en el pecho, tono de la ficha
      panel(PIELC, 0.052, 0.16, sd * 0.036, 0.15, frente + 0.006, sd * -1.0);
      panel('#1f5138', 0.13, 0.40, sd * 0.118, 0.0, frente, sd * -0.10); // laterales abiertos
    }
    panel('#1f5138', 0.34, 0.42, 0, 0.0, espalda);
    t.caja('chest', '#c98a7a', 0.010, 0.22, 0.006, [0.01, 0.10, -0.138], [0, 0, 0.7]); // cicatriz genérica
    t.cilindro('chest', '#14532d', 0.162, 0.172, 0.14, [0, -0.17, 0], [0, 0, 0], [1, 1, 0.76], 0, 16); // haramaki
    for (const [y, r] of [[-0.12, 0.165], [-0.17, 0.168], [-0.22, 0.171]])
      t.toro('chest', '#0d3b20', r, 0.010, [0, y, 0], [Math.PI / 2, 0, 0], [1, 0.78, 1]);
    katanaCadera(0.19, 0.02, 1.5, '#e8e4da', '#2e7d4f', { largo: 0.42, z: 0.0 });
    katanaCadera(0.20, -0.045, 1.28, '#7a1f2b', '#3a2a20', { guarda: '#2b2118', guardaBrillo: 0, largo: 0.42, z: 0.035 });
    katanaCadera(0.18, -0.11, 1.06, '#1c1c22', '#5b3a24', { guarda: '#2b2118', guardaBrillo: 0, largo: 0.42, z: 0.07 });
    t.toro('brazoL', '#166534', 0.062, 0.018, [-0.10, 0, 0], [0, Math.PI / 2, 0]); // bandana del brazo
    t.caja('brazoL', '#166534', 0.035, 0.13, 0.012, [-0.10, -0.09, 0.03], [0.15, 0, 0.12]);
    t.caja('brazoL', '#14532d', 0.035, 0.13, 0.012, [-0.13, -0.085, -0.02], [-0.1, 0, -0.15]);
    for (const sd of [-1, 1]) {
      t.toro(sd < 0 ? 'piernaL' : 'piernaR', '#2a5a3e', 0.082, 0.012, [0, -0.42, 0], [Math.PI / 2, 0, 0]); // bajo del pantalón
      if (!movil) t.toro(sd < 0 ? 'espinillaL' : 'espinillaR', '#3a2a20', 0.064, 0.011, [0, -0.12, 0], [Math.PI / 2, 0, 0]); // correa de bota
      // faldones del abrigo abierto: estrechos, en pendiente y sin llegar a la rodilla
      t.caja('hips', '#1f5138', 0.09, 0.30, 0.022, [sd * 0.178, -0.17, 0.055], [0.06, sd * 0.3, sd * 0.09]);
      t.caja('hips', '#173d2a', 0.09, 0.038, 0.025, [sd * 0.192, -0.315, 0.068], [0.06, sd * 0.3, sd * 0.09]);
    }
    t.caja('hips', '#1f5138', 0.29, 0.32, 0.022, [0, -0.18, 0.148], [0.08, 0, 0]); // trasero
    t.esfera('hips', '#14532d', 0.034, [-0.13, -0.13, -0.14], [1.15, 0.8, 0.7]); // nudo de la faja
  } else if (n === 'Sakura') {
    // P1: escote en V blanco (no franja-cremallera), cinturón alto con
    // hebilla y falda-pantalón: faldones rosas abiertos sobre el pantalón.
    for (const sd of [-1, 1]) // escote en V diagonal, tono de la ficha
      panel(PIELC, 0.04, 0.105, sd * 0.030, 0.19, frente + 0.008, sd * 1.15);
    panel('#8f1229', 0.012, 0.24, 0, -0.02, frente + 0.002); // cremallera sobre el torno
    t.esfera('chest', PLATA, 0.008, [0, 0.085, -0.128], [1, 1.3, 0.5]);
    for (const s of [-1, 1])
      t.caja('hips', '#f9a8c9', 0.11, 0.30, 0.02, [s * 0.085, -0.12, -0.145], [0.05, s * -0.12, s * 0.08]);
    t.caja('hips', '#f9a8c9', 0.24, 0.30, 0.02, [0, -0.12, 0.145], [-0.05, 0, 0]); // faldón trasero
    cinturon(OSCURO, 0.020, 0.09, 0.148);
    t.caja('hips', PLATA, 0.036, 0.028, 0.012, [0, 0.09, -0.165], [0, 0, 0], 1); // hebilla
    const cunasS = movil ? 10 : 16; // r3: cunas finas solapadas con bajo
    for (let i = 0; i < cunasS; i++) {
      const a = (i / cunasS) * Math.PI * 2;
      t.caja('hips', i % 2 ? '#e87fa8' : '#f9a8c9', 0.068, 0.27, 0.018,
        [Math.sin(a) * 0.180, -0.135, -Math.cos(a) * 0.154], // falda recogida
        [0.16 * Math.cos(a), Math.PI - a, 0.16 * Math.sin(a)]);
      if (!movil) t.caja('hips', '#d96b93', 0.068, 0.022, 0.020,
        [Math.sin(a) * 0.200, -0.262, -Math.cos(a) * 0.172],
        [0.16 * Math.cos(a), Math.PI - a, 0.16 * Math.sin(a)]); // bajo de la falda
    }
  } else if (n === 'Sailor Moon') {
    // P1: cuello marinero completo (panel trasero con franjas + V frontal),
    // lazo con caída y broche genérico, falda plisada de cuñas.
    t.caja('chest', '#1d4ed8', 0.27, 0.18, 0.018, [0, 0.16, espalda - 0.005], [0.15, 0, 0]);
    for (const dy of [-0.045, -0.085])
      t.caja('chest', BLANCO, 0.30, 0.022, 0.022, [0, 0.16 + dy, espalda + 0.018 - dy * 0.15], [0.15, 0, 0]);
    panel('#1d4ed8', 0.23, 0.05, 0, 0.232, frente + 0.004);
    for (const s of [-1, 1])
      panel('#1d4ed8', 0.055, 0.20, s * 0.045, 0.16, frente + 0.002, s * -0.65); // V frontal
    for (const s of [-1, 1]) {
      t.esfera('chest', '#dc2626', 0.042, [s * 0.052, 0.152, -0.142], [1.35, 0.62, 0.42], [0, 0, s * 0.38]); // ala del lazo
      t.caja('chest', '#dc2626', 0.024, 0.065, 0.014, [s * 0.025, 0.062, -0.144], [0, 0, s * 0.2]); // cinta
      t.mechon('hips', '#dc2626', [0, 0.08, 0.17], [s * 0.95, 0.3, 0.2], 0.10, 0.042); // lazo trasero
    }
    t.esfera('chest', DORADO, 0.023, [0, 0.14, -0.148], [1, 1, 0.6]); // broche redondo genérico
    t.esfera('chest', '#dc2626', 0.013, [0, 0.14, -0.158], [1, 1, 0.6]);
    t.esfera('hips', '#dc2626', 0.026, [0, 0.08, 0.18]);
    const cunas = movil ? 10 : 16; // r3: cunas solapadas, sin huecos entre pliegues
    for (let i = 0; i < cunas; i++) {
      const a = (i / cunas) * Math.PI * 2;
      t.caja('hips', i % 2 ? '#1e40af' : '#2456d6', 0.072, 0.27, 0.018,
        [Math.sin(a) * 0.186, -0.12, -Math.cos(a) * 0.160], // falda recogida
        [0.17 * Math.cos(a), Math.PI - a, 0.17 * Math.sin(a)]);
      if (!movil) t.caja('hips', BLANCO, 0.072, 0.020, 0.020, // franja del bajo
        [Math.sin(a) * 0.208, -0.242, -Math.cos(a) * 0.180],
        [0.17 * Math.cos(a), Math.PI - a, 0.17 * Math.sin(a)]);
    }
    panel(BLANCO, 0.36, 0.018, 0, 0.212, frente - 0.004); // raya del cuello marinero
    t.cilindro('hips', BLANCO, 0.172, 0.18, 0.042, [0, 0.03, 0], [0, 0, 0], [1, 1, 0.82], 0, 18); // cinturilla
    t.toro('chest', '#dc2626', 0.085, 0.018, [0, 0.25, -0.045], [Math.PI / 2.3, 0, 0], [1, 0.8, 1]); // gargantilla
  } else if (n === 'Tanjiro') {
    // P0/P1: damero tradicional envolvente (también costados), abertura
    // frontal legible, katana al cinto y caja de madera con correas.
    const paso = movil ? 0.09 : 0.06;
    const cols = Math.round(1.02 / paso), filas = Math.round(0.42 / paso);
    for (let ix = 0; ix < cols; ix++) {
      const a = (ix / cols) * Math.PI * 2; // 0 = frente (-Z)
      for (let iy = 0; iy < filas; iy++) {
        const y = 0.20 - iy * paso;
        // radio del perfil media a esa altura + 4 mm: sigue la cintura
        const r = y > 0.04 ? 0.186 - (0.16 - y) * 0.08 : 0.176 - (0.04 - y) * 0.20;
        const x = Math.sin(a) * (r + 0.004), z = -Math.cos(a) * (r * 0.74 + 0.004);
        if (Math.abs(x) < 0.045 && z < 0) continue; // hueco de la abertura
        t.caja('chest', (ix + iy) % 2 ? '#166534' : '#101418', paso, paso, 0.014,
          [x, y, z], [0, a, 0]);
      }
    }
    panel('#14161c', 0.08, 0.42, 0, 0.0, frente + 0.004); // uniforme bajo la abertura
    for (const s of [-1, 1]) {
      panel('#14532d', 0.026, 0.42, s * 0.055, 0.0, frente + 0.002); // solapa
      panel('#6d4423', 0.038, 0.38, s * 0.095, 0.02, frente); // correa de la caja
      for (let k = 0; k < 4; k++) { // banda damero en el puño
        const a = k * Math.PI / 2 + 0.4;
        t.caja(s < 0 ? 'anteL' : 'anteR', k % 2 ? '#166534' : '#101418', 0.05, 0.05, 0.02,
          [s * 0.20, Math.cos(a) * 0.072, Math.sin(a) * 0.072], [a, 0, 0]);
      }
    }
    t.caja('chest', '#8a5a33', 0.28, 0.40, 0.14, [0, 0.02, espalda + 0.075]); // caja de madera
    t.caja('chest', '#6d4423', 0.29, 0.04, 0.15, [0, 0.235, espalda + 0.075]); // tapa
    for (const y of [-0.08, 0.02, 0.12]) // listones horizontales traseros
      t.caja('chest', '#6d4423', 0.28, 0.032, 0.014, [0, y, espalda + 0.15]);
    katanaCadera(-0.20, -0.02, 1.15, '#1c1c22', '#26306b');
    mangasAnchas('#166534', '#0d3b20', 0.072); // manga ancha de haori contenida
    for (const sd of [-1, 1]) for (const y of [-0.14, -0.24, -0.34]) // vendas de espinilla
      t.toro(sd < 0 ? 'espinillaL' : 'espinillaR', '#d8d2c2', 0.060, 0.010, [0, y, 0], [Math.PI / 2, 0, 0], [1, 0.92, 1]);
    cinturon(BLANCO, 0.020, 0.06, 0.152);
    t.caja('hips', BLANCO, 0.05, 0.09, 0.018, [0.04, -0.02, -0.155], [0, 0, 0.15]); // nudo frontal
    // r3: faldon del haori en cunas damero y cuello de la chaqueta
    const cunasT = movil ? 8 : 12;
    for (let i = 0; i < cunasT; i++) {
      const a = (i / cunasT) * Math.PI * 2;
      if (Math.abs(Math.sin(a)) < 0.22 && Math.cos(a) > 0) continue; // abertura frontal
      t.caja('hips', i % 2 ? '#166534' : '#101418', 0.098, 0.24, 0.016,
        [Math.sin(a) * 0.190, -0.16, -Math.cos(a) * 0.156],
        [0.14 * Math.cos(a), Math.PI - a, 0.14 * Math.sin(a)]);
    }
    t.toro('chest', '#101418', 0.098, 0.014, [0, 0.245, -0.01], [Math.PI / 2.2, 0, 0], [1, 0.82, 1]);
    for (const sd of [-1, 1]) // venda diagonal sobre la espinilla
      t.caja(sd < 0 ? 'espinillaL' : 'espinillaR', '#cfc8b8', 0.014, 0.28, 0.010,
        [0, -0.24, -0.062], [0, 0, sd * 0.5]);
  } else if (n === 'Nezuko') {
    // P1: cuello de kimono en capas, rombos tradicionales simplificados
    // (motivo folklórico genérico), mangas anchas colgantes y obi a cuadros.
    const paso = movil ? 0.08 : 0.055;
    for (let x = -0.11; x <= 0.111; x += paso) for (let y = -0.18; y <= 0.101; y += paso) {
      if (Math.abs(x) < 0.05 && y > -0.02) continue; // zona del cruce
      const r = y > 0.04 ? 0.164 : 0.154 - (0.04 - y) * 0.18; // perfil femenina
      t.caja('chest', '#d96b93', 0.016, 0.016, 0.007,
        [x, y, -(0.74 * Math.sqrt(Math.max(0.004, r * r - x * x)) + 0.004)],
        [0, -x * 3, Math.PI / 4]);
    }
    for (const s of [-1, 1]) {
      panel('#fff7ed', 0.04, 0.28, s * 0.032, 0.03, frente + 0.006, s * -0.22); // capa crema
      panel(BLANCO, 0.04, 0.28, s * 0.046, 0.03, frente + 0.003, s * -0.22);     // capa blanca
      panel('#a4133c', 0.052, 0.30, s * 0.054, 0.03, frente, s * -0.38); // cruce exterior
      const ante = s < 0 ? 'anteL' : 'anteR'; // manga ancha colgante con forro
      t.caja(ante, '#f7b1c8', 0.10, movil ? 0.24 : 0.30, 0.026,
        [s * 0.14, movil ? -0.09 : -0.12, 0.01], [0, 0, s * 0.10]); // manga colgante al costado
      t.caja(ante, '#a4133c', 0.10, 0.036, 0.028,
        [s * 0.155, movil ? -0.19 : -0.255, 0.01], [0, 0, s * 0.10]); // forro
      t.caja(ante, '#d96b93', 0.02, 0.20, 0.012, [s * 0.10, -0.16, -0.018]); // pliegue de manga
    }
    falda('#f9a8c9', 0.42, 0.235); // cono recogido con cintura
    t.cilindro('hips', '#7c2d4e', 0.168, 0.176, 0.12, [0, 0.08, 0], [0, 0, 0], [1, 1, 0.8], 0, 16); // obi
    for (let ix = -4; ix <= 4; ix++) for (let iy = 0; iy < 2; iy++) { // damero frontal del obi
      const x = ix * 0.035;
      t.caja('hips', (ix + iy) % 2 ? '#be185d' : '#7c2d4e', 0.033, 0.033, 0.01,
        [x, 0.045 + iy * 0.065, -(0.140 - 0.9 * x * x)], [0, -x * 2.5, 0]);
    }
    t.cilindro('hips', DORADO, 0.172, 0.176, 0.011, [0, 0.08, 0], [0, 0, 0], [1, 1, 0.8], 0, 18); // cordón
    for (const s of [-1, 1]) // lazo trasero del obi, mayor
      t.caja('hips', '#be185d', 0.16, 0.10, 0.03, [s * 0.09, 0.13, espalda + 0.03], [0, s * 0.3, s * 0.45]);
    if (!movil) for (let ix = -3; ix <= 3; ix++) for (const y of [-0.16, -0.28]) // rombos en la falda
      t.caja('hips', '#d96b93', 0.02, 0.02, 0.01,
        [ix * 0.055, y, -(0.205 - 0.55 * (ix * 0.055) ** 2) + (y + 0.16) * 0.12],
        [0.14, ix * -0.18, Math.PI / 4]);
    t.esfera('hips', '#be185d', 0.03, [0, 0.11, espalda + 0.035]);
    const plieguesN = movil ? 6 : 10; // resto-r2: pliegues sobre el cono
    for (let i = 0; i < plieguesN; i++) {
      const a = (i / plieguesN) * Math.PI * 2;
      t.caja('hips', '#e87fa8', 0.018, 0.38, 0.011,
        [Math.sin(a) * 0.215, -0.20, -Math.cos(a) * 0.180],
        [0.14 * Math.cos(a), Math.PI - a, 0.14 * Math.sin(a)]);
    }
    for (const sd of [-1, 1]) for (const y of [-0.16, -0.28]) // vendas rosas
      t.toro(sd < 0 ? 'espinillaL' : 'espinillaR', '#e87fa8', 0.058, 0.010, [0, y, 0], [Math.PI / 2, 0, 0], [1, 0.92, 1]);
  } else if (n === 'Sasuke') {
    // P0.3 túnica clara abierta en V sobre piel y cuello alto abierto por
    // delante; sin panel vertical que se lea corbata ni emblema alguno.
    panel('#dbe2ee', 0.10, 0.26, 0, -0.10, frente + 0.004); // túnica bajo la V
    for (const sd of [-1, 1]) { // V de piel solo en el pecho, tono de la ficha
      panel(PIELC, 0.055, 0.24, sd * 0.036, 0.11, frente + 0.006, sd * -1.05);
      panel('#dbe2ee', 0.12, 0.42, sd * 0.115, 0.0, frente, sd * -0.14); // túnica cruzada
      panel('#b9c6dc', 0.016, 0.38, sd * 0.058, 0.0, frente - 0.002, sd * -0.16); // borde
      t.caja('hips', '#cfd6e4', 0.095, 0.18, 0.018, [sd * 0.12, -0.15, -0.095],
        [0.10, sd * -0.35, sd * 0.10]);                              // faldón de la túnica
    }
    arco('#e2e8f0', 0.122, 0.136, 0.09, 0.228, 3.6);                 // cuello alto abierto
    arco('#93a5c2', 0.110, 0.124, 0.076, 0.225, 3.6);                // forro del cuello
    // Cuerda morada a la cadera baja, nudo y cabos delante (sin donut).
    t.toro('hips', '#6d28d9', 0.162, 0.030, [0, 0.0, 0], [Math.PI / 2, 0, 0], [1, 0.78, 1]);
    for (let i = 0; i < (movil ? 8 : 14); i++) { // trenzado de la cuerda
      const a = (i / (movil ? 8 : 14)) * Math.PI * 2;
      t.esfera('hips', i % 2 ? '#7c3aed' : '#5b21b6', 0.026,
        [Math.sin(a) * 0.168, (i % 2 ? 0.014 : -0.014), -Math.cos(a) * 0.132], [1, 0.75, 1]);
    }
    t.esfera('hips', '#6d28d9', 0.040, [0.095, 0.0, -0.15], [1.2, 0.8, 0.7]); // nudo
    t.caja('hips', '#6d28d9', 0.04, 0.21, 0.018, [0.12, -0.12, -0.148], [0.1, 0, 0.18]);
    t.caja('hips', '#6d28d9', 0.04, 0.21, 0.018, [0.055, -0.13, -0.152], [0.1, 0, -0.12]);
    // P1 vaina lisa genérica horizontal a la espalda baja, mango a la derecha.
    t.cilindro('chest', '#23232b', 0.026, 0.022, 0.62, [-0.04, -0.16, espalda + 0.045],
      [0, 0, Math.PI / 2 - 0.12], [1, 1, 1], 0, 10);
    t.cilindro('chest', '#3a2f4a', 0.02, 0.02, 0.20, [0.35, -0.115, espalda + 0.045],
      [0, 0, Math.PI / 2 - 0.12], [1, 1, 1], 0, 10);                 // mango
  } else if (n === 'Gojo') {
    // resto-r2: chaqueta oscura de cuello alto genérica, cremallera y
    // bolsillos; sin símbolo alguno. Antes: panel genérico con franja azul.
    // Cuello alto BAJO: el anterior (y 0,255 + garganta) tapaba nariz,
    // boca y mentón y Gojo se leía de espaldas. Ahora queda bajo la barbilla.
    t.cilindro('chest', '#161c2a', 0.098, 0.122, 0.085, [0, 0.222, 0.008], [0, 0, 0], [1, 1, 0.85], 0, 18);
    t.toro('chest', '#2a3350', 0.097, 0.010, [0, 0.263, 0.008], [Math.PI / 2, 0, 0], [1, 0.85, 1]); // borde
    t.cilindro('chest', '#10141f', 0.150, 0.156, 0.05, [0, -0.265, 0], [0, 0, 0], [1, 1, 0.76], 0, 18); // bajo de chaqueta
    panel('#10141f', 0.022, 0.46, 0, -0.04, frente + 0.004); // cremallera sobre el perfil
    for (let i = 0; i < 5; i++) // dientes/tirador genéricos
      t.caja('chest', '#2c3752', 0.016, 0.009, 0.008, [0, 0.12 - i * 0.105, -0.136], [0, 0, 0], 1);
    for (const sd of [-1, 1]) { // bolsillos inclinados + puño
      t.caja('chest', '#161c2a', 0.08, 0.026, 0.016, [sd * 0.10, -0.16, -0.122], [0, sd * -0.35, sd * 0.5]);
      t.toro(sd < 0 ? 'anteL' : 'anteR', '#10141f', 0.052, 0.012, [sd * 0.20, 0, 0], [0, Math.PI / 2, 0]);
      t.toro(sd < 0 ? 'piernaL' : 'piernaR', '#10141f', 0.078, 0.012, [0, -0.42, 0], [Math.PI / 2, 0, 0]); // bajo pantalón
    }
    t.cilindro('hips', '#212b40', 0.156, 0.162, 0.25, [0, 0.01, 0], [0, 0, 0], [1, 1, 0.78], 0, 16); // cadera del pantalón
    cinturon('#10141f', 0.022, 0.02, 0.150);
  } else if (n === 'Killua') {
    panel(BLANCO, 0.26, 0.18, 0, 0.13, frente);
    panel('#1d4ed8', 0.30, 0.22, 0, -0.08, frente);
    t.caja('chest', '#334155', 0.24, 0.62, 0.025, [0.06, 0.02, espalda + 0.05], [0, 0, 0.35]); // monopatín a la espalda
    for (const dy of [-0.2, 0.2]) t.cilindro('chest', BLANCO, 0.035, 0.035, 0.03,
      [0.06 - Math.sin(0.35) * dy, 0.02 + Math.cos(0.35) * dy, espalda + 0.085], [Math.PI / 2, 0, 0]);
  } else if (n === 'Mikasa' || n === 'Levi') {
    // Bufanda/capa y correas cruzadas genéricas.
    if (n === 'Mikasa') {
      t.toro('chest', '#b91c1c', 0.115, 0.045, [0, 0.27, -0.01], [Math.PI / 2.15, 0, 0], [1, 0.85, 1]);
      t.caja('chest', '#b91c1c', 0.09, 0.30, 0.025, [0.09, 0.08, frente - 0.01], [0, 0, 0.1]);
      panel('#7c4a21', 0.36, 0.36, 0, 0.02, frente);
      panel(BLANCO, 0.16, 0.30, 0, 0.04, frente - 0.006);
    } else {
      // Levi P0.3/P1: chaqueta corta marrón abierta sobre camisa blanca
      // en V, pañuelo corto al cuello, esclavina verde visible de frente
      // y capa verde lisa larga detrás (sin alas ni bordado alguno).
      for (const sd of [-1, 1]) { // camisa en V corta + chaqueta abierta pegada
        panel('#f2efe8', 0.05, 0.22, sd * 0.032, 0.08, frente + 0.006, sd * -0.95);
        panel('#6b4a2f', 0.115, 0.40, sd * 0.112, 0.02, frente, sd * -0.14);
      }
      arco('#54381f', 0.118, 0.132, 0.065, 0.238, 3.8);              // cuello de chaqueta
      t.esfera('chest', BLANCO, 0.024, [0, 0.228, -0.138], [1.2, 0.7, 0.6]); // nudo pañuelo
      t.mechon('chest', BLANCO, [0, 0.232, -0.132], [0, -1, -0.12], 0.11, 0.038); // pañuelo
      arco('#2f5d3a', 0.165, 0.205, 0.14, 0.185, 4.6);               // esclavina verde
      for (const sd of [-1, 1]) { // puntas de la esclavina sobre el pecho
        t.caja('chest', '#2f5d3a', 0.065, 0.16, 0.016, [sd * 0.124, 0.10, -0.108],
          [0.08, sd * -0.42, sd * 0.16]);
        t.esfera('chest', DORADO, 0.010, [sd * 0.08, 0.02, -0.136], [1, 1, 0.5]); // botón
        t.caja(sd < 0 ? 'piernaL' : 'piernaR', '#5b4632', 0.024, 0.32, 0.012,
          [0, -0.22, -0.072]);                                        // arnés vertical del muslo
        t.toro(sd < 0 ? 'espinillaL' : 'espinillaR', '#3a2a20', 0.062, 0.011,
          [0, -0.06, 0], [Math.PI / 2, 0, 0], [1, 0.92, 1]);          // borde de bota
      }
      // capa en cuñas estrechas con pliegues
      for (let i = -2; i <= 2; i++)
        t.caja('chest', i % 2 ? '#2a5434' : '#2f5d3a', 0.092, 0.60, 0.02,
          [i * 0.084, -0.23, espalda + 0.045 - Math.abs(i) * 0.012], [0.12, i * -0.22, i * 0.03]);
      t.mechon('chest', '#2f5d3a', [0, -0.50, espalda + 0.07], [0, -1, 0.2], 0.08, 0.08); // pico corto
      for (const sd of [-1, 1]) { // arnés genérico de muslo y espinilla
        t.toro(sd < 0 ? 'piernaL' : 'piernaR', '#5b4632', 0.082, 0.012, [0, -0.20, 0], [Math.PI / 2, 0, 0], [1, 0.92, 1]);
        t.toro(sd < 0 ? 'espinillaL' : 'espinillaR', '#5b4632', 0.064, 0.011, [0, -0.16, 0], [Math.PI / 2, 0, 0], [1, 0.92, 1]);
      }
      t.caja('chest', PLATA, 0.04, 0.032, 0.012, [0, 0.02, -0.142], [0, 0, 0], 1); // hebilla
      for (const sd of [-1, 1])                                      // equipo genérico caderas
        t.caja('hips', '#4a3a28', 0.08, 0.14, 0.12, [sd * 0.182, -0.02, 0.02]);
      for (const sd of [-1, 1])                                      // guantes de limpieza
        t.caja('hips', '#dfe8dd', 0.045, 0.11, 0.02, [-0.12 + sd * 0.03, -0.13, -0.16], [0.1, 0, sd * 0.15]);
    }
    const anchoCorrea = n === 'Levi' ? 0.032 : 0.045; // en Levi no debe leerse una A
    panel('#5b4632', anchoCorrea, 0.40, 0, 0.02, frente - 0.004, 0.55);  // correas
    panel('#5b4632', anchoCorrea, 0.40, 0, 0.02, frente - 0.004, -0.55);
    if (n === 'Levi') {
      t.cilindro('hips', '#e8e4da', 0.150, 0.156, 0.20, [0, -0.01, 0], [0, 0, 0], [1, 1, 0.78], 0, 16);
      cinturon('#5b4632', 0.026, 0.04, 0.148);
    } else cinturon('#5b4632', 0.032);
  } else if (n === 'L') {
    // P0.3 jersey blanco roto holgado: la carcasa ancha tapa la camisa y
    // la corbata de la base (ocultar Tops en vrm-modelo.js queda fuera de
    // este archivo); cuello redondo ancho descentrado, sin franja central.
    t.toro('chest', '#ddd6c8', 0.09, 0.022, [0.012, 0.245, -0.03],
      [Math.PI / 2.1, 0, 0.06], [1, 0.85, 1]);                       // cuello redondo
    t.cilindro('hips', '#e9e4d8', 0.195, 0.20, 0.10, [0, 0.02, 0],
      [0, 0, 0.045], [1, 1, 0.78], 0, 18);                           // dobladillo irregular
  } else if (n === 'Trunks') {
    // P0.3 chaqueta corta azul abierta sobre camiseta oscura en V, cuello
    // subido y botones metálicos genéricos. Sin logo ni parche con letra.
    panel('#1c2130', 0.17, 0.34, 0, 0.05, frente - 0.004);           // camiseta en V
    for (const sd of [-1, 1])
      t.caja('chest', '#2c3a7d', 0.16, 0.42, 0.02, [sd * 0.12, 0.02, frente - 0.012],
        [0, sd * -0.3, sd * 0.20]);                                  // chaqueta abierta
    arco('#243268', 0.135, 0.15, 0.10, 0.26, 3.8);                   // cuello subido
    for (const sd of [-1, 1]) for (let i = 0; i < 3; i++)            // botones
      t.caja('chest', PLATA, 0.014, 0.014, 0.008,
        [sd * 0.07, 0.14 - i * 0.09, frente - 0.022], [0, 0, 0], 1);
    // P1 correa diagonal al pecho + vaina (no hoja desnuda) de hombro
    // derecho a cadera izquierda, ángulo vertical para no chocar la silla.
    t.caja('chest', '#4a3a28', 0.055, 0.52, 0.018, [0, 0.02, frente - 0.02], [0, 0, -0.45]);
    t.caja('chest', PLATA, 0.04, 0.03, 0.012, [0, 0.02, frente - 0.032], [0, 0, -0.45], 1);
    cinturon('#374151', 0.04);
    t.caja('chest', '#3b2f2f', 0.085, 0.68, 0.035, [0, 0.0, espalda + 0.055], [0, 0, -0.45]); // vaina
    t.caja('chest', PLATA, 0.09, 0.05, 0.04, [-0.155, -0.325, espalda + 0.055], [0, 0, -0.45], 1); // contera
    t.cilindro('chest', '#1c1c22', 0.02, 0.02, 0.16, [0.19, 0.38, espalda + 0.055],
      [0, 0, -0.45], [1, 1, 1], 0, 10);                              // mango sobre el hombro
    t.esfera('chest', DORADO, 0.028, [0.225, 0.45, espalda + 0.055]); // pomo genérico
  } else {
    // Personas extra: paneles con sus colores y su accesorio genérico.
    panel(def.torso, 0.35, 0.38, 0, 0.0, frente);
    panel(def.acento, 0.35, 0.09, 0, 0.17, frente - 0.005);
    if (def.falda || def.femenino) falda(def.falda || def.torso, 0.30, 0.30);
    if (def.extra === 'capucha' || def.extra === 'capucha-roja')
      t.toro('chest', def.acento, 0.13, 0.05, [0, 0.25, 0.03], [Math.PI / 2.4, 0, 0], [1, 0.85, 1]);
    if (def.extra === 'traje') { panel(BLANCO, 0.14, 0.32, 0, 0.05, frente - 0.006); panel(OSCURO, 0.045, 0.30, 0, 0.03, frente - 0.012); }
  }
}

// Vestir un personaje: huesos = {head, chest, hips} del VRM ya clonado.
export function vestirIdentidad(def, huesos, { sombras = false, movil = false } = {}) {
  const t = new Taller();
  pelo(t, def, movil);
  cara(t, def);
  cabeza(t, def);
  cuerpo(t, def, movil);
  const mallas = t.construir(huesos, sombras);
  const extras = [];
  // Yusuke: esfera de luz genérica pegada a la mano derecha, con halo
  // translúcido (sin nombre ni gesto de ninguna obra).
  if (def.nombre === 'Yusuke' && huesos.manoR) {
    const orbe = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 12),
      new THREE.MeshStandardMaterial({ color: '#a5f3fc', emissive: '#22d3ee',
        emissiveIntensity: 2.2, roughness: 0.2, toneMapped: false }));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(0.065, 16, 12),
      new THREE.MeshStandardMaterial({ color: '#a5f3fc', emissive: '#22d3ee',
        emissiveIntensity: 1.4, roughness: 0.2, toneMapped: false,
        transparent: true, opacity: 0.25, depthWrite: false }));
    for (const m of [orbe, halo]) {
      m.position.set(0.13, 0.02, -0.05);
      m.frustumCulled = false;
      huesos.manoR.add(m);
      mallas.push(m);
      extras.push(m);
    }
  }
  return {
    mallas: mallas.length,
    dispose() {
      for (const m of mallas) m.removeFromParent();
      for (const g of t.geometrias) g.dispose();
      for (const m of extras) { m.geometry.dispose(); m.material.dispose(); }
    },
  };
}
