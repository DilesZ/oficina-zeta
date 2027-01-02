// Oficina Zeta — oficina 3D caminable (Three.js, escena propia y ciudad 3D de Valencia).
// API: iniciarOficina({canvas, estado, onSeleccion})
//   -> {teletransportar, setPaseoAuto, actualizarEstado, actualizarPersonas,
//       setNombrePropio, dispose, info}
// actualizarPersonas(personas, miId): presencia humana remota,
//   personas = [{id,nombre,x,z,yaw,sala,micro,hablando,rol}] (máx. ~24, sin miId).
// Tercera persona estilo MMO: avatar propio visible con nombre flotante
// (setNombrePropio, «Invitado» por defecto), cámara detrás con zoom
// (rueda/pellizco, distancia 0 = primera persona) y acortado ante paredes.
// estado: {agentes:[{id,nombre,rol,proyecto,estado,tarea,color,mesa}],
//          proyectos:[{id,nombre,color,diagrama:[{etiqueta,valor}]}]}
// onSeleccion(tipo, datos): tipo 'agente'|'proyecto', datos = objeto original de estado.
import * as THREE from './lib/three.module.min.js';
import { GLTFLoader } from './lib/three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from './lib/three/addons/loaders/DRACOLoader.js';
import { clone as clonarEsqueleto } from './lib/SkeletonUtils.js';
import { modeloAgente } from './agent-models.js';
import { cuentaAtras } from './cuenta-atras.js';
import { normalizarTokens, fmtMillones, fmtFechaTokens } from './tokens.js';
import { animeDeAgente, animeDePersona, ANIME_PROPIO } from './anime.js';
import { cabezaAnime, torsoAnime, brazoAnime, piernaAnime, materialAnime } from './anime-modelo.js';
import { crearVRM, estadoVRM } from './vrm-modelo.js';
import { crearPost, marcarBloom } from './post.js';
import { crearExteriorValencia } from './valencia-3d.js';
import { CATALOGO_CONSTRUCCION } from './construccion-catalogo.js';

const PALETA = ['#e11d48', '#7c3aed', '#0891b2', '#059669', '#d97706', '#2563eb', '#db2777', '#65a30d',
  '#0d9488', '#9333ea', '#ea580c', '#0284c7', '#dc2626', '#16a34a', '#ca8a04', '#4f46e5'];
const COLOR_ESTADO = { trabajando: '#22c55e', reunion: '#f59e0b', descanso: '#38bdf8' };
const PIELES = ['#f2c79b', '#e0ac7e', '#c68642', '#8d5524', '#ffdbac', '#e8b88a', '#a0663a', '#f0c8a0',
  '#eab892', '#b97a4e', '#6f4423', '#f5d3ae', '#d99e6a', '#96613a', '#ffcf9e', '#7c4f2a'];
const PELOS = ['#2b2118', '#4a2f1d', '#111111', '#7a4a21', '#b8b0a4', '#3a3a3a', '#8a3324', '#20242e',
  '#5c3a21', '#191410', '#a67c52', '#33302c', '#6e2b1e', '#241a12', '#8c8578', '#402e1f'];
const FRASES = ['¡Lo tenemos! ✦', 'Compilando…', 'Revisando QA ✓', '¡Casi listo!', 'Un café y sigo ☕', 'En bucle de mejora…', 'Verificando en vivo…', '¡A tope! ⚡'];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const suave = t => t * t * (3 - 2 * t);
function anguloCorto(a, b) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }
function semilla(txt) { let h = 2166136261; for (let i = 0; i < String(txt).length; i++) { h ^= String(txt).charCodeAt(i); h = Math.imul(h, 16777619); } return () => { h = Math.imul(h ^ (h >>> 15), 2246822519); h ^= h >>> 13; return ((h >>> 0) % 10000) / 10000; }; }

// ---------- texturas procedurales (canvas) ----------
function lienzo(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function textura(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
function redondeado(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function recorta(txt, n) { txt = String(txt || ''); return txt.length > n ? txt.slice(0, n - 1) + '…' : txt; }


// Texturas PBR procedurales: el mapa multiplica el color por vértice, así que
// se pintan casi en blanco (luminancia 0.55–1) y el tinte lo pone cada pieza.
// El mismo lienzo sirve de bumpMap: veta, tejido y grano se notan con la luz.
function texturaRepetida(c, rx = 1, ry = 1) {
  const t = textura(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); return t;
}
// Normal + roughness derivados del lienzo de color (Sobel sobre luminancia):
// PBR de verdad sin assets externos. Se calculan a media resolución.
function mapasPBR(tex, fuerza = 2.2, rugMin = 0.25, rugMax = 0.95) {
  const img = tex.image, w = Math.min(256, img.width), h = Math.min(256, img.height);
  const [c, x] = lienzo(w, h); x.drawImage(img, 0, 0, w, h);
  const datos = x.getImageData(0, 0, w, h).data;
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) lum[i] = (0.299 * datos[i * 4] + 0.587 * datos[i * 4 + 1] + 0.114 * datos[i * 4 + 2]) / 255;
  const [cn, xn] = lienzo(w, h); const [cr, xr] = lienzo(w, h);
  const dn = xn.createImageData(w, h), dr = xr.createImageData(w, h);
  const en = (px, py) => lum[((py + h) % h) * w + ((px + w) % w)];
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const dx = (en(px + 1, py) - en(px - 1, py)) * fuerza;
    const dy = (en(px, py + 1) - en(px, py - 1)) * fuerza;
    const inv = 1 / Math.hypot(dx, dy, 1), i = (py * w + px) * 4;
    dn.data[i] = (-dx * inv * 0.5 + 0.5) * 255;
    dn.data[i + 1] = (dy * inv * 0.5 + 0.5) * 255;
    dn.data[i + 2] = inv * 255; dn.data[i + 3] = 255;
    const rug = rugMin + (1 - lum[py * w + px]) * (rugMax - rugMin);
    dr.data[i] = dr.data[i + 1] = dr.data[i + 2] = rug * 255; dr.data[i + 3] = 255;
  }
  xn.putImageData(dn, 0, 0); xr.putImageData(dr, 0, 0);
  const hacer = c2 => { const t = new THREE.CanvasTexture(c2);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.copy(tex.repeat); t.anisotropy = 8; return t; };
  return { normal: hacer(cn), rugosidad: hacer(cr) };
}
function texturaMadera() {
  const [c, x] = lienzo(512, 512); const rnd = semilla('madera');
  x.fillStyle = '#e9dcc8'; x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 90; i++) { // vetas largas onduladas
    const y = rnd() * 512, tono = 150 + Math.floor(rnd() * 80);
    x.strokeStyle = `rgba(${tono},${Math.floor(tono * 0.82)},${Math.floor(tono * 0.62)},${0.25 + rnd() * 0.45})`;
    x.lineWidth = 0.8 + rnd() * 2.6; x.beginPath(); x.moveTo(-10, y);
    x.bezierCurveTo(140, y + rnd() * 14 - 7, 360, y + rnd() * 14 - 7, 522, y + rnd() * 10 - 5); x.stroke();
  }
  for (let i = 0; i < 7; i++) { // nudos
    const kx = rnd() * 512, ky = rnd() * 512;
    for (let r = 13; r > 2; r -= 3) { x.strokeStyle = `rgba(120,88,55,${0.16 + (13 - r) * 0.05})`; x.lineWidth = 2;
      x.beginPath(); x.ellipse(kx, ky, r * 1.7, r, 0.2, 0, 7); x.stroke(); }
    x.fillStyle = 'rgba(95,66,38,.75)'; x.beginPath(); x.ellipse(kx, ky, 4, 2.6, 0.2, 0, 7); x.fill();
  }
  for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(120,90,60,${rnd() * 0.12})`; x.fillRect(rnd() * 512, rnd() * 512, 2, 1); }
  return texturaRepetida(c);
}
function texturaTela() {
  const [c, x] = lienzo(256, 256); const rnd = semilla('tela');
  x.fillStyle = '#e6e2da'; x.fillRect(0, 0, 256, 256);
  for (let j = 0; j < 256; j += 4) for (let i = 0; i < 256; i += 4) {
    const v = 205 + Math.floor(rnd() * 50) - ((i / 4 + j / 4) % 2) * 34; // tejido cruzado
    x.fillStyle = `rgb(${v},${v - 4},${v - 12})`; x.fillRect(i, j, 4, 4);
  }
  x.strokeStyle = 'rgba(90,80,70,.20)'; x.lineWidth = 1;
  for (let i = 0; i <= 256; i += 16) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 256); x.stroke(); }
  return texturaRepetida(c);
}
function texturaYeso() {
  const [c, x] = lienzo(256, 256); const rnd = semilla('yeso');
  x.fillStyle = '#f2ede4'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 240; i++) { // manchas suaves de enlucido
    const g = x.createRadialGradient(rnd() * 256, rnd() * 256, 2, rnd() * 256, rnd() * 256, 18 + rnd() * 46);
    const tono = rnd() > 0.5 ? '255,250,240' : '205,195,178';
    g.addColorStop(0, `rgba(${tono},.20)`); g.addColorStop(1, `rgba(${tono},0)`);
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  }
  for (let i = 0; i < 5200; i++) { const v = 205 + Math.floor(rnd() * 50); x.fillStyle = `rgba(${v},${v - 6},${v - 16},.5)`; x.fillRect(rnd() * 256, rnd() * 256, 1.6, 1.6); }
  return texturaRepetida(c);
}
function texturaMetalCepillado() {
  const [c, x] = lienzo(256, 256); const rnd = semilla('metal');
  x.fillStyle = '#d9dde2'; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) { const v = 150 + Math.floor(rnd() * 105);
    x.strokeStyle = `rgba(${v},${v + 3},${v + 8},${0.25 + rnd() * 0.5})`; x.lineWidth = 1;
    const y = rnd() * 256; x.beginPath(); x.moveTo(0, y); x.lineTo(256, y + rnd() * 2 - 1); x.stroke(); }
  return texturaRepetida(c);
}
function texturaMarmol() {
  const [c, x] = lienzo(512, 256); const rnd = semilla('marmol');
  x.fillStyle = '#f4f1ea'; x.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 26; i++) { // vetas grises y doradas
    x.strokeStyle = i % 5 ? `rgba(140,145,155,${0.18 + rnd() * 0.4})` : `rgba(190,150,90,${0.25 + rnd() * 0.3})`;
    x.lineWidth = 0.7 + rnd() * 2.2; let px = rnd() * 512, py = -10; x.beginPath(); x.moveTo(px, py);
    while (py < 266) { px += rnd() * 46 - 23; py += 22 + rnd() * 30; x.lineTo(px, py); } x.stroke();
  }
  for (let i = 0; i < 1400; i++) { x.fillStyle = `rgba(160,158,150,${rnd() * 0.16})`; x.fillRect(rnd() * 512, rnd() * 256, 2, 2); }
  return texturaRepetida(c);
}
function texturaAzulejo() { // salpicadero de cocina: metro verde azulado
  const [c, x] = lienzo(512, 256); const rnd = semilla('azulejo');
  x.fillStyle = '#e8e2d4'; x.fillRect(0, 0, 512, 256);
  const tonos = ['#2e6f6a', '#35807a', '#27625e', '#3d8a80'];
  for (let f = 0; f < 6; f++) for (let col = -1; col < 7; col++) {
    const px = col * 86 + (f % 2) * 43, py = f * 43;
    x.fillStyle = tonos[Math.floor(rnd() * tonos.length)];
    redondeado(x, px + 3, py + 3, 80, 37, 5); x.fill();
    const g = x.createLinearGradient(px, py, px, py + 43); // brillo esmaltado
    g.addColorStop(0, 'rgba(255,255,255,.34)'); g.addColorStop(0.45, 'rgba(255,255,255,0)');
    x.fillStyle = g; redondeado(x, px + 3, py + 3, 80, 37, 5); x.fill();
  }
  return texturaRepetida(c, 2, 1);
}
// Entorno equirectangular para PMREM: ventana cálida a un lado, techo claro y
// suelo oscuro -> reflejos PBR creíbles en metal, cristal y pantallas.
function texturaEntorno() {
  const [c, x] = lienzo(512, 256);
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#f7f7f5'); g.addColorStop(0.42, '#e3e3e0'); g.addColorStop(0.58, '#9a9a96'); g.addColorStop(1, '#5a5a58');
  x.fillStyle = g; x.fillRect(0, 0, 512, 256);
  const ventana = x.createRadialGradient(110, 108, 6, 110, 108, 130);
  ventana.addColorStop(0, 'rgba(255,255,255,1)'); ventana.addColorStop(0.4, 'rgba(240,240,238,.85)'); ventana.addColorStop(1, 'rgba(240,240,238,0)');
  x.fillStyle = ventana; x.fillRect(0, 0, 512, 256);
  x.fillStyle = 'rgba(255,255,255,.9)'; x.fillRect(56, 62, 108, 96); // ventanal
  x.fillStyle = 'rgba(232,235,238,.55)'; x.fillRect(372, 70, 76, 80); // relleno neutro
  for (let i = 0; i < 5; i++) { x.fillStyle = 'rgba(255,255,255,.95)'; x.beginPath(); x.arc(60 + i * 100, 34, 9, 0, 7); x.fill(); }
  const t = textura(c); t.mapping = THREE.EquirectangularReflectionMapping; return t;
}

function texturaSuelo() {
  const [c, x] = lienzo(1024, 1024); const rnd = semilla('suelo');
  x.fillStyle = '#d9d9d6'; x.fillRect(0, 0, 1024, 1024);
  const alto = 128; // lamas anchas de roble
  for (let f = 0; f < 8; f++) {
    let px = -Math.floor(rnd() * 240);
    while (px < 1024) {
      const w = 300 + rnd() * 340, tono = 0.82 + rnd() * 0.36;
      const g = x.createLinearGradient(px, f * alto, px, (f + 1) * alto);
      g.addColorStop(0, `rgb(${Math.floor(238 * tono)},${Math.floor(238 * tono)},${Math.floor(235 * tono)})`);
      g.addColorStop(0.5, `rgb(${Math.floor(228 * tono)},${Math.floor(228 * tono)},${Math.floor(225 * tono)})`);
      g.addColorStop(1, `rgb(${Math.floor(216 * tono)},${Math.floor(216 * tono)},${Math.floor(213 * tono)})`);
      x.fillStyle = g; x.fillRect(px + 2, f * alto + 2, w - 4, alto - 4);
      for (let v = 0; v < 16; v++) { // veta fina
        const vy = f * alto + 6 + rnd() * (alto - 12);
        x.strokeStyle = `rgba(90,90,90,${0.05 + rnd() * 0.12})`; x.lineWidth = 0.8 + rnd() * 1.8;
        x.beginPath(); x.moveTo(px + 4, vy);
        x.bezierCurveTo(px + w * .3, vy + rnd() * 7 - 3.5, px + w * .7, vy + rnd() * 7 - 3.5, px + w - 4, vy); x.stroke();
      }
      if (rnd() > 0.55) { const kx = px + 40 + rnd() * (w - 80), ky = f * alto + alto / 2 + rnd() * 30 - 15;
        for (let r = 11; r > 2; r -= 3) { x.strokeStyle = 'rgba(90,90,90,.18)'; x.lineWidth = 2;
          x.beginPath(); x.ellipse(kx, ky, r * 1.8, r, 0, 0, 7); x.stroke(); } }
      x.fillStyle = 'rgba(255,230,190,.16)'; x.fillRect(px + 2, f * alto + 2, w - 4, 3); // canto iluminado
      px += w;
    }
  }
  return texturaRepetida(c, 9.5, 6.8); // lamas a escala real (~18 cm), no tablones gigantes
}

function texturaCielo() {
  // Atardecer sobre la ciudad: capas de edificios con ventanas encendidas.
  const [c, x] = lienzo(2048, 512); const rnd = semilla('cielo');
  const g = x.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#5b7fc4'); g.addColorStop(0.34, '#a8b8dd'); g.addColorStop(0.58, '#f2b98a');
  g.addColorStop(0.8, '#f79d65'); g.addColorStop(1, '#e87a4e');
  x.fillStyle = g; x.fillRect(0, 0, 2048, 512);
  const solX = 1420, solY = 330;
  const halo = x.createRadialGradient(solX, solY, 10, solX, solY, 420);
  halo.addColorStop(0, 'rgba(255,244,200,.98)'); halo.addColorStop(0.22, 'rgba(255,205,130,.62)'); halo.addColorStop(1, 'rgba(255,180,110,0)');
  x.fillStyle = halo; x.fillRect(0, 0, 2048, 512);
  x.fillStyle = '#fff3cf'; x.beginPath(); x.arc(solX, solY, 52, 0, 7); x.fill();
  for (let i = 0; i < 16; i++) { // nubes rosadas alargadas
    const cx = rnd() * 2048, cy = 36 + rnd() * 210, esc = 0.7 + rnd() * 1.5;
    x.fillStyle = `rgba(${248 - Math.floor(cy * 0.1)},${205 - Math.floor(cy * 0.25)},${215 - Math.floor(cy * 0.2)},.55)`;
    for (let j = 0; j < 5; j++) { x.beginPath(); x.ellipse(cx + (j - 2) * 52 * esc, cy + rnd() * 12, 62 * esc, 15 * esc, 0, 0, 7); x.fill(); }
    x.fillStyle = 'rgba(255,190,140,.35)';
    x.beginPath(); x.ellipse(cx, cy + 13 * esc, 105 * esc, 8 * esc, 0, 0, 7); x.fill();
  }
  x.fillStyle = 'rgba(255,255,255,.85)'; // pájaros lejanos
  x.strokeStyle = 'rgba(70,60,90,.7)'; x.lineWidth = 3;
  for (let i = 0; i < 9; i++) { const bx = 240 + rnd() * 1500, by = 70 + rnd() * 150, s = 7 + rnd() * 7;
    x.beginPath(); x.moveTo(bx - s, by); x.quadraticCurveTo(bx - s / 2, by - s * 0.7, bx, by);
    x.quadraticCurveTo(bx + s / 2, by - s * 0.7, bx + s, by); x.stroke(); }
  // tres capas de ciudad: lejos (velada), media y cerca (silueta con luces)
  const capa = (base, hMin, hMax, color, ventanaAlfa, densidad) => {
    let px = -20;
    while (px < 2048) {
      const w = 70 + rnd() * 150, h = hMin + rnd() * (hMax - hMin);
      x.fillStyle = color; x.fillRect(px, base - h, w, h + 4);
      if (rnd() > 0.6) x.fillRect(px + w * 0.3, base - h - 14 - rnd() * 26, w * 0.34, 30); // casetón/antena
      if (rnd() > 0.75) { x.strokeStyle = color; x.lineWidth = 4; x.beginPath();
        x.moveTo(px + w / 2, base - h); x.lineTo(px + w / 2, base - h - 44 - rnd() * 40); x.stroke(); }
      const cols = Math.max(2, Math.floor(w / 26)), filas = Math.max(3, Math.floor(h / 30));
      for (let vx = 0; vx < cols; vx++) for (let vy = 0; vy < filas; vy++) {
        if (rnd() > densidad) continue;
        x.fillStyle = rnd() > 0.24 ? `rgba(255,214,140,${ventanaAlfa})` : `rgba(190,225,255,${ventanaAlfa * 0.8})`;
        x.fillRect(px + 9 + vx * (w - 16) / cols, base - h + 12 + vy * (h - 20) / filas, 9, 12);
      }
      px += w + 6 + rnd() * 26;
    }
  };
  capa(452, 120, 300, 'rgba(122,128,168,.55)', 0.35, 0.3);
  capa(482, 90, 240, 'rgba(84,82,122,.78)', 0.65, 0.42);
  capa(512, 60, 190, 'rgba(46,42,74,.96)', 0.95, 0.5);
  x.fillStyle = 'rgba(38,58,44,.95)'; // arbolado en primer plano
  for (let i = 0; i < 90; i++) { x.beginPath(); x.arc(rnd() * 2048, 492 + rnd() * 26, 16 + rnd() * 30, 0, 7); x.fill(); }
  return textura(c);
}

function dibujarPantalla(p) {
  const { ctx: x, agente, proyecto, rnd, lineas } = p;
  x.fillStyle = '#141824'; x.fillRect(0, 0, 320, 200);
  x.fillStyle = '#1f2739'; x.fillRect(0, 0, 320, 26);
  ['#f87171', '#fbbf24', '#34d399'].forEach((col, i) => { x.fillStyle = col; x.beginPath(); x.arc(14 + i * 18, 13, 5, 0, 7); x.fill(); });
  x.fillStyle = '#cbd5e1'; x.font = '600 12px ui-monospace,monospace';
  x.fillText(recorta((proyecto ? proyecto.nombre : 'oficina') + ' — ' + (agente.rol || ''), 34), 66, 17);
  x.fillStyle = '#0d1119'; x.fillRect(0, 26, 44, 174);
  for (let i = 0; i < 7; i++) { x.fillStyle = i === 1 ? (agente.color || '#7c3aed') : '#2b3550'; redondeado(x, 10, 40 + i * 22, 24, 13, 4); x.fill(); }
  // pestañas de archivos + fila activa resaltada + minimapa: IDE creíble de cerca
  ['main.js', 'qa.js', 'arte.css'].forEach((tab, i) => {
    x.fillStyle = i === 0 ? '#232c42' : '#171e2e'; redondeado(x, 48 + i * 64, 29, 60, 15, 4); x.fill();
    x.fillStyle = i === 0 ? '#e2e8f0' : '#7c8aa5'; x.font = '600 9px ui-monospace,monospace'; x.fillText(tab, 56 + i * 64, 40);
    if (i === 0) { x.fillStyle = agente.color || '#7c3aed'; x.fillRect(48, 42, 60, 2); }
  });
  x.fillStyle = 'rgba(148,197,255,.13)'; x.fillRect(44, 44 + (p.desfase % 5) * 14 - 6, 268, 13);
  x.fillStyle = 'rgba(148,163,184,.35)'; redondeado(x, 313, 48 + (p.desfase % 4) * 22, 4, 42, 2); x.fill();
  for (let i = 0; i < 16; i++) { x.fillStyle = `rgba(148,197,255,${0.14 + (i % 3) * 0.1})`; x.fillRect(303, 104 + i * 4, 5 + (i * 7) % 8, 2); }
  const colores = ['#93c5fd', '#c4b5fd', '#6ee7b7', '#fcd34d', '#f9a8d4', '#e2e8f0'];
  for (let i = 0; i < 11; i++) {
    const y = 44 + i * 14, indent = lineas[(i + p.desfase) % lineas.length];
    x.fillStyle = '#475069'; x.font = '10px ui-monospace,monospace'; x.fillText(String(i + 1 + p.desfase), 50, y + 3);
    let px = 72 + indent * 16;
    const trozos = 2 + Math.floor(rnd() * 3);
    for (let j = 0; j < trozos && px < 300; j++) { const w = 22 + rnd() * 58; x.fillStyle = colores[Math.floor(rnd() * colores.length)]; redondeado(x, px, y - 4, Math.min(w, 308 - px), 7, 3); x.fill(); px += w + 10; }
  }
  if (p.cursor) { x.fillStyle = '#f8fafc'; x.fillRect(72 + lineas[p.desfase % lineas.length] * 16, 44 + 10 * 14 - 5, 7, 11); }
  // panel derecho: curva de rendimiento + donut de avance (pantalla «viva»)
  x.fillStyle = 'rgba(31,39,57,.92)'; redondeado(x, 238, 36, 72, 62, 8); x.fill();
  x.strokeStyle = agente.color || '#7c3aed'; x.lineWidth = 2.5; x.beginPath();
  for (let i = 0; i <= 8; i++) { const px2 = 246 + i * 7.5, py2 = 84 - (Math.sin(i * 1.3 + p.desfase) * 0.5 + 0.5) * 34 - i * 1.6; i ? x.lineTo(px2, py2) : x.moveTo(px2, py2); }
  x.stroke();
  x.fillStyle = '#94a3b8'; x.font = '700 9px ui-monospace,monospace'; x.fillText('RENDIMIENTO', 246, 48);
  x.strokeStyle = '#2b3550'; x.lineWidth = 7; x.beginPath(); x.arc(274, 132, 21, 0, 7); x.stroke();
  x.strokeStyle = '#34d399'; x.beginPath(); x.arc(274, 132, 21, -Math.PI / 2, -Math.PI / 2 + (0.35 + (p.desfase % 4) * 0.16) * Math.PI * 2); x.stroke();
  x.fillStyle = '#e2e8f0'; x.font = '800 12px ui-monospace,monospace'; x.textAlign = 'center';
  x.fillText(Math.round((0.35 + (p.desfase % 4) * 0.16) * 100) + '%', 274, 137); x.textAlign = 'left';
  const brillo = x.createLinearGradient(0, 0, 320, 200); // cristal de la pantalla
  brillo.addColorStop(0, 'rgba(255,255,255,.14)'); brillo.addColorStop(0.4, 'rgba(255,255,255,0)');
  x.fillStyle = brillo; x.fillRect(0, 0, 320, 200);
  x.fillStyle = agente.color || '#7c3aed'; x.fillRect(0, 178, 320, 22);
  const cuenta = cuentaAtras(agente);
  x.fillStyle = '#fff'; x.font = '700 13px ui-monospace,monospace'; x.textAlign = 'center';
  x.fillText(cuenta ? cuenta.texto + ' para terminar la tarea' : recorta(agente.tarea || '', 42), 160, 193);
  x.textAlign = 'left';
  p.tex.needsUpdate = true;
}
function crearPantalla(agente, proyecto) {
  const [c, ctx] = lienzo(320, 200);
  const rnd = semilla('pc-' + agente.id);
  const p = { c, ctx, agente, proyecto, rnd: semilla('pc2-' + agente.id), lineas: Array.from({ length: 14 }, () => Math.floor(rnd() * 3)), desfase: 0, cursor: true, tex: textura(c) };
  dibujarPantalla(p); return p;
}

function texturaPizarra(proyecto, tituloExtra) {
  const [c, x] = lienzo(768, 480); const rnd = semilla('piz-' + proyecto.id);
  x.fillStyle = '#fdfcf7'; x.fillRect(0, 0, 768, 480);
  x.strokeStyle = 'rgba(100,116,139,.13)'; x.lineWidth = 1;
  for (let gx = 0; gx <= 768; gx += 32) { x.beginPath(); x.moveTo(gx, 0); x.lineTo(gx, 480); x.stroke(); }
  for (let gy = 0; gy <= 480; gy += 32) { x.beginPath(); x.moveTo(0, gy); x.lineTo(768, gy); x.stroke(); }
  const color = proyecto.color || '#7c3aed';
  const cab = x.createLinearGradient(0, 0, 768, 0);
  cab.addColorStop(0, color); cab.addColorStop(1, '#262038');
  x.fillStyle = cab; x.fillRect(0, 0, 768, 76);
  x.fillStyle = 'rgba(255,255,255,.16)'; x.beginPath(); x.arc(712, 38, 52, 0, 7); x.fill();
  x.beginPath(); x.arc(660, 70, 30, 0, 7); x.fill();
  x.fillStyle = '#fff'; x.font = '800 36px system-ui,sans-serif';
  x.fillText(recorta(proyecto.nombre, 30), 30, 50);
  if (tituloExtra) { x.font = '600 19px system-ui,sans-serif'; x.globalAlpha = .92; x.fillText(tituloExtra, 30, 70); x.globalAlpha = 1; }
  const datos = (proyecto.diagrama && proyecto.diagrama.length ? proyecto.diagrama : [{ etiqueta: 'Avance', valor: 50 }]).slice(0, 5);
  // izquierda: barras de avance con degradado y porcentaje
  x.fillStyle = '#64748b'; x.font = '800 16px system-ui,sans-serif'; x.fillText('AVANCE POR ÁREA', 30, 112);
  const y0 = 146, paso = Math.min(58, 262 / datos.length);
  datos.forEach((d, i) => {
    const y = y0 + i * paso, valor = clamp(Number(d.valor) || 0, 0, 100);
    x.fillStyle = '#334155'; x.font = '600 20px system-ui,sans-serif';
    x.fillText(recorta(d.etiqueta, 16), 30, y + 7);
    x.fillStyle = '#e7e5da'; redondeado(x, 216, y - 14, 238, 26, 13); x.fill();
    if (valor > 0) { const bg = x.createLinearGradient(216, 0, 454, 0); bg.addColorStop(0, color); bg.addColorStop(1, '#f59e0b');
      x.fillStyle = bg; redondeado(x, 216, y - 14, Math.max(26, 238 * valor / 100), 26, 13); x.fill();
      x.fillStyle = 'rgba(255,255,255,.35)'; redondeado(x, 220, y - 11, Math.max(18, 238 * valor / 100 - 8), 8, 4); x.fill(); }
    x.fillStyle = '#1e293b'; x.font = '800 21px system-ui,sans-serif'; x.fillText(valor + '%', 464, y + 8);
  });
  // derecha arriba: donut de avance medio
  const media = Math.round(datos.reduce((a, d) => a + clamp(Number(d.valor) || 0, 0, 100), 0) / datos.length);
  x.strokeStyle = '#e7e5da'; x.lineWidth = 20; x.beginPath(); x.arc(648, 186, 62, 0, 7); x.stroke();
  x.strokeStyle = color; x.lineCap = 'round';
  x.beginPath(); x.arc(648, 186, 62, -Math.PI / 2, -Math.PI / 2 + media / 100 * Math.PI * 2); x.stroke(); x.lineCap = 'butt';
  x.fillStyle = '#1e293b'; x.font = '900 38px system-ui,sans-serif'; x.textAlign = 'center';
  x.fillText(media + '%', 648, 196);
  x.fillStyle = '#64748b'; x.font = '700 15px system-ui,sans-serif'; x.fillText('global', 648, 220); x.textAlign = 'left';
  // derecha abajo: flujo Idea -> Diseño -> Código -> QA con flechas
  const flujo = ['Idea', 'Diseño', 'Código', 'QA'];
  x.fillStyle = '#64748b'; x.font = '800 16px system-ui,sans-serif'; x.fillText('FLUJO', 548, 296);
  flujo.forEach((etapa, i) => {
    const fx = 548 + (i % 2) * 104, fy = 310 + Math.floor(i / 2) * 58, hecho = media >= (i + 1) * 22;
    x.fillStyle = hecho ? color : '#e7e5da'; redondeado(x, fx, fy, 92, 40, 12); x.fill();
    x.fillStyle = hecho ? '#fff' : '#64748b'; x.font = '800 18px system-ui,sans-serif'; x.textAlign = 'center';
    x.fillText((hecho ? '✓ ' : '') + etapa, fx + 46, fy + 27); x.textAlign = 'left';
    x.strokeStyle = '#94a3b8'; x.lineWidth = 3.5; x.beginPath();
    if (i === 0 || i === 2) { x.moveTo(fx + 94, fy + 20); x.lineTo(fx + 102, fy + 20); }
    else if (i === 1) { x.moveTo(fx + 46, fy + 42); x.lineTo(fx + 46, fy + 56); }
    x.stroke();
  });
  // notas adhesivas + flecha de tendencia + pie
  const notas = ['#fde68a', '#fbcfe8', '#bbf7d0', '#bfdbfe'];
  notas.forEach((col, i) => { x.save(); x.translate(62 + i * 92, 426); x.rotate((rnd() - .5) * .15);
    x.fillStyle = 'rgba(51,65,85,.18)'; x.fillRect(-35, -19, 76, 54);
    x.fillStyle = col; x.fillRect(-38, -24, 76, 54);
    x.fillStyle = 'rgba(255,255,255,.5)'; x.fillRect(-38, -24, 76, 10);
    x.strokeStyle = 'rgba(51,65,85,.55)'; x.lineWidth = 2;
    for (let l = 0; l < 3; l++) { x.beginPath(); x.moveTo(-28, -4 + l * 12); x.lineTo(12 + rnd() * 14, -4 + l * 12); x.stroke(); } x.restore(); });
  x.strokeStyle = color; x.lineWidth = 5; x.beginPath(); x.moveTo(448, 444); x.bezierCurveTo(520, 404, 560, 446, 636, 408); x.stroke();
  x.fillStyle = color; x.beginPath(); x.moveTo(642, 406); x.lineTo(616, 402); x.lineTo(628, 424); x.closePath(); x.fill();
  x.fillStyle = '#64748b'; x.font = '600 17px system-ui,sans-serif'; x.fillText('toca la pizarra para ver la ficha', 448, 468);
  // cinta adhesiva en las esquinas + círculo a rotulador sobre el donut
  x.fillStyle = 'rgba(242,221,186,.75)';
  for (const [tx, ty, giro] of [[26, 88, -0.6], [742, 88, 0.6], [26, 452, 0.5], [742, 452, -0.5]]) {
    x.save(); x.translate(tx, ty); x.rotate(giro); x.fillRect(-34, -9, 68, 18); x.restore();
  }
  x.strokeStyle = '#dc2626'; x.lineWidth = 4; x.beginPath();
  x.ellipse(648, 186, 86, 84, -0.12, 0.4, Math.PI * 2.15); x.stroke();
  x.fillStyle = '#dc2626'; x.font = '800 19px system-ui,sans-serif'; x.fillText('¡a por el 100%!', 566, 92);
  const brillo = x.createLinearGradient(0, 0, 768, 480);
  brillo.addColorStop(0, 'rgba(255,255,255,.20)'); brillo.addColorStop(0.35, 'rgba(255,255,255,0)');
  x.fillStyle = brillo; x.fillRect(0, 0, 768, 480);
  return textura(c);
}

function texturaLetrero(texto, color) {
  const [c, x] = lienzo(512, 96);
  x.fillStyle = '#262038'; redondeado(x, 2, 2, 508, 92, 20); x.fill();
  x.fillStyle = color; x.beginPath(); x.arc(48, 48, 15, 0, 7); x.fill();
  x.fillStyle = '#f7f0dd'; x.font = '800 40px system-ui,sans-serif'; x.textAlign = 'center';
  x.fillText(texto, 278, 63); x.textAlign = 'left';
  return textura(c);
}
function texturaPoster(i) {
  const [c, x] = lienzo(320, 424); const rnd = semilla('poster' + i);
  const temas = [
    { cielo: ['#312e5f', '#7c3aed', '#f59e0b'], sol: '#ffd166', texto: 'ZETA', sub: 'oficina de agentes' },
    { cielo: ['#0f3d3e', '#2e6f6a', '#5eead4'], sol: '#fef3c7', texto: 'CREA', sub: 'cada día una pieza' },
    { cielo: ['#4a1d3f', '#be185d', '#f9a8d4'], sol: '#fff1f2', texto: 'JUEGA', sub: 'aprender jugando' },
  ][i % 3];
  const g = x.createLinearGradient(0, 0, 0, 424);
  g.addColorStop(0, temas.cielo[0]); g.addColorStop(0.62, temas.cielo[1]); g.addColorStop(1, temas.cielo[2]);
  x.fillStyle = g; x.fillRect(0, 0, 320, 424);
  for (let j = 0; j < 70; j++) { x.fillStyle = `rgba(255,255,255,${0.25 + rnd() * 0.7})`;
    x.beginPath(); x.arc(rnd() * 320, rnd() * 230, 0.8 + rnd() * 2.2, 0, 7); x.fill(); }
  const halo = x.createRadialGradient(160, 168, 8, 160, 168, 150);
  halo.addColorStop(0, 'rgba(255,240,200,.95)'); halo.addColorStop(1, 'rgba(255,240,200,0)');
  x.fillStyle = halo; x.fillRect(0, 0, 320, 424);
  x.fillStyle = temas.sol; x.beginPath(); x.arc(160, 168, 58, 0, 7); x.fill();
  x.strokeStyle = 'rgba(255,255,255,.75)'; x.lineWidth = 3;
  x.beginPath(); x.arc(160, 168, 76, 0, 7); x.stroke();
  x.beginPath(); x.ellipse(160, 168, 104, 30, -0.32, 0, 7); x.stroke(); // anillo orbital
  x.fillStyle = '#fff'; x.beginPath(); x.arc(248, 128, 9, 0, 7); x.fill();
  // montañas en capas
  const montana = (base, alto, color) => { x.fillStyle = color; x.beginPath(); x.moveTo(0, base);
    let px = 0; while (px < 320) { px += 34 + rnd() * 46; x.lineTo(px, base - alto * (0.35 + rnd() * 0.65)); px += 30 + rnd() * 40; x.lineTo(px, base); }
    x.lineTo(320, 424); x.lineTo(0, 424); x.closePath(); x.fill(); };
  montana(318, 92, 'rgba(20,16,40,.55)'); montana(352, 70, 'rgba(14,11,30,.85)');
  x.fillStyle = '#fff'; x.font = '900 56px system-ui,sans-serif'; x.textAlign = 'center';
  x.fillText(temas.texto, 160, 384);
  x.font = '600 19px system-ui,sans-serif'; x.globalAlpha = .9; x.fillText(temas.sub, 160, 410); x.globalAlpha = 1;
  x.strokeStyle = 'rgba(255,255,255,.5)'; x.lineWidth = 4; x.strokeRect(10, 10, 300, 404);
  x.textAlign = 'left';
  return textura(c);
}

// Pantalla luminosa de tokens de Muse en la pared del open space.
function dibujarTokens(p, tokens) {
  const t = normalizarTokens(tokens), x = p.ctx;
  const resta = Math.max(0, 100 - t.semanalUsadoPct);
  x.fillStyle = '#0b1026'; x.fillRect(0, 0, 1024, 480);
  const g = x.createRadialGradient(512, 200, 60, 512, 240, 620);
  g.addColorStop(0, 'rgba(124,58,237,.5)'); g.addColorStop(1, 'rgba(124,58,237,0)');
  x.fillStyle = g; x.fillRect(0, 0, 1024, 480);
  x.strokeStyle = 'rgba(167,139,250,.8)'; x.lineWidth = 5;
  redondeado(x, 14, 14, 996, 452, 30); x.stroke();
  x.textAlign = 'center';
  x.shadowColor = 'rgba(167,139,250,.95)'; x.shadowBlur = 24;
  x.fillStyle = '#c4b5fd'; x.font = '800 44px system-ui,sans-serif';
  x.fillText('✦ TOKENS DE MUSE ✦', 512, 78);
  x.shadowBlur = 0;
  x.fillStyle = '#e2e8f0'; x.font = '700 34px system-ui,sans-serif';
  x.fillText('Semanal gratuito', 512, 142);
  x.shadowColor = resta === 0 ? 'rgba(248,113,113,.95)' : 'rgba(45,212,191,.95)';
  x.shadowBlur = 34;
  x.fillStyle = resta === 0 ? '#f87171' : '#5eead4';
  x.font = '900 96px ui-monospace,monospace';
  x.fillText(resta + ' % libre', 512, 238);
  x.shadowBlur = 0;
  x.fillStyle = '#a5b4fc'; x.font = '600 30px system-ui,sans-serif';
  x.fillText(t.semanalUsadoPct + ' % usado · reinicia ' + fmtFechaTokens(t.semanalReinicia), 512, 286);
  x.fillStyle = 'rgba(148,163,184,.3)'; redondeado(x, 162, 306, 700, 20, 10); x.fill();
  if (resta > 0) { x.fillStyle = '#2dd4bf'; redondeado(x, 162, 306, Math.max(20, 700 * resta / 100), 20, 10); x.fill(); }
  x.fillStyle = '#e2e8f0'; x.font = '700 34px system-ui,sans-serif';
  x.fillText('Promocionales · no caducan', 512, 386);
  x.shadowColor = 'rgba(251,191,36,.95)'; x.shadowBlur = 34;
  x.fillStyle = '#fbbf24'; x.font = '900 74px ui-monospace,monospace';
  x.fillText(fmtMillones(t.promoRestantesMillones) + ' M restantes', 512, 458 - 24);
  x.shadowBlur = 0; x.textAlign = 'left';
  p.tex.needsUpdate = true;
}
function crearPantallaTokens(tokens) {
  const [c, ctx] = lienzo(1024, 480);
  const p = { c, ctx, tex: textura(c), firma: JSON.stringify(normalizarTokens(tokens)) };
  dibujarTokens(p, tokens);
  return p;
}

// Panel mural de proyectos en curso: agente, proyecto, tarea y progreso.
function progresoAgente(a) {
  if (Number.isFinite(a.progreso)) return clamp(Math.round(a.progreso), 0, 100);
  const ini = Date.parse(a.tareaDesde || ''), fin = Date.parse(a.terminaEn || '');
  if (a.estado === 'trabajando' && ini && fin && fin > ini)
    return clamp(Math.round((Date.now() - ini) / (fin - ini) * 100), 0, 99);
  return null;
}
function dibujarPanelProyectos(p, agentes, proyectos) {
  const x = p.ctx, W = 1920, H = 810;
  const nombreProy = id => (proyectos.find(pr => pr.id === id) || {}).nombre || id || 'Sin proyecto';
  const colorProy = id => (proyectos.find(pr => pr.id === id) || {}).color || '#a78bfa';
  const orden = [...agentes].sort((a, b) =>
    (b.estado === 'trabajando') - (a.estado === 'trabajando') || (a.mesa ?? 99) - (b.mesa ?? 99));
  const trabajando = orden.filter(a => a.estado === 'trabajando').length;
  x.fillStyle = '#0a0f24'; x.fillRect(0, 0, W, H);
  const g = x.createRadialGradient(960, 120, 80, 960, 300, 1150);
  g.addColorStop(0, 'rgba(45,212,191,.34)'); g.addColorStop(1, 'rgba(45,212,191,0)');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(94,234,212,.85)'; x.lineWidth = 5;
  redondeado(x, 14, 14, W - 28, H - 28, 30); x.stroke();
  x.textAlign = 'left'; x.shadowColor = 'rgba(94,234,212,.9)'; x.shadowBlur = 20;
  x.fillStyle = '#99f6e4'; x.font = '900 54px system-ui,sans-serif';
  x.fillText('▦ PROYECTOS EN CURSO', 48, 76);
  x.shadowBlur = 0; x.textAlign = 'right';
  x.fillStyle = trabajando ? '#4ade80' : '#94a3b8'; x.font = '800 42px system-ui,sans-serif';
  x.fillText(trabajando + ' trabajando · ' + orden.length + ' agentes', W - 48, 74);
  x.textAlign = 'left';
  const cols = 2, filas = Math.ceil(Math.max(1, orden.length) / cols);
  const cw = (W - 96 - 24) / cols, ch = Math.min(96, (H - 118 - 28) / filas);
  orden.forEach((a, i) => {
    const cx = 48 + (i % cols) * (cw + 24), cy = 104 + Math.floor(i / cols) * ch;
    const activo = a.estado === 'trabajando';
    x.globalAlpha = activo ? 1 : .55;
    x.fillStyle = 'rgba(30,27,58,.82)'; redondeado(x, cx, cy, cw, ch - 10, 16); x.fill();
    x.fillStyle = colorProy(a.proyecto); x.fillRect(cx, cy + 8, 8, ch - 26);
    x.fillStyle = COLOR_ESTADO[a.estado] || '#94a3b8';
    x.beginPath(); x.arc(cx + 34, cy + ch * 0.38, 10, 0, 7); x.fill();
    x.fillStyle = '#fff'; x.font = '800 ' + Math.min(35, ch * 0.42) + 'px system-ui,sans-serif';
    x.fillText(recorta(animeDeAgente(a).nombre + ' · ' + (a.nombre || a.id), 30), cx + 56, cy + ch * 0.48);
    x.textAlign = 'right'; x.fillStyle = colorProy(a.proyecto); x.font = '800 29px system-ui,sans-serif';
    x.fillText(recorta(nombreProy(a.proyecto), 24), cx + cw - 18, cy + ch * 0.48); x.textAlign = 'left';
    x.fillStyle = '#cbd5e1'; x.font = '600 ' + Math.min(29, ch * 0.36) + 'px system-ui,sans-serif';
    x.fillText(recorta(a.tarea || 'Sin tarea declarada', 42), cx + 56, cy + ch * 0.86);
    const pct = progresoAgente(a), bx = cx + cw - 318, bw = 300;
    x.fillStyle = 'rgba(148,163,184,.3)'; redondeado(x, bx, cy + ch - 26, bw, 12, 6); x.fill();
    if (pct != null && pct > 0) {
      x.fillStyle = pct >= 100 ? '#4ade80' : '#2dd4bf';
      redondeado(x, bx, cy + ch - 26, Math.max(12, bw * pct / 100), 12, 6); x.fill();
    }
    x.fillStyle = '#e2e8f0'; x.font = '800 27px ui-monospace,monospace'; x.textAlign = 'right';
    x.fillText(pct == null ? (activo ? 'en curso' : '—') : pct + ' %', bx - 14, cy + ch - 14);
    x.textAlign = 'left'; x.globalAlpha = 1;
  });
  p.tex.needsUpdate = true;
}
function crearPanelProyectos(agentes, proyectos) {
  const [c, ctx] = lienzo(1920, 810);
  const p = { c, ctx, tex: textura(c), firma: '' };
  dibujarPanelProyectos(p, agentes, proyectos);
  return p;
}
const COLOR_CUENTA = { normal: '#34d399', urgente: '#fbbf24', vencido: '#f87171' };
function dibujarNombre(info, agente) {
  // Pastilla anime: nombre del personaje + rol del agente + cuenta atrás.
  const x = info.ctx; x.clearRect(0, 0, 320, 160);
  const colEstado = COLOR_ESTADO[agente.estado] || agente.color || '#22c55e';
  const anime = animeDeAgente(agente);
  x.fillStyle = 'rgba(22,18,36,.88)'; redondeado(x, 14, 4, 292, 74, 30); x.fill();
  x.strokeStyle = colEstado; x.lineWidth = 3; redondeado(x, 14, 4, 292, 74, 30); x.stroke();
  x.fillStyle = colEstado;
  x.beginPath(); x.arc(48, 41, 11, 0, 7); x.fill();
  x.strokeStyle = 'rgba(255,255,255,.9)'; x.lineWidth = 2.5;
  x.beginPath(); x.arc(48, 41, 11, 0, 7); x.stroke();
  x.textAlign = 'center';
  x.fillStyle = '#fff'; x.font = '800 32px system-ui,sans-serif';
  x.fillText(recorta(anime.nombre, 15), 182, 42);
  x.fillStyle = '#c4b5fd'; x.font = '600 20px system-ui,sans-serif';
  x.fillText(recorta(agente.rol || agente.nombre || '', 24), 182, 68);
  const cuenta = cuentaAtras(agente);
  if (cuenta) {
    x.fillStyle = 'rgba(22,18,36,.92)'; redondeado(x, 50, 84, 220, 40, 20); x.fill();
    x.strokeStyle = COLOR_CUENTA[cuenta.clase]; x.lineWidth = 3;
    redondeado(x, 50, 84, 220, 40, 20); x.stroke();
    x.fillStyle = COLOR_CUENTA[cuenta.clase]; x.font = '800 25px ui-monospace,monospace';
    x.fillText(cuenta.texto, 160, 112);
  }
  x.fillStyle = 'rgba(22,18,36,.88)'; x.beginPath();
  x.moveTo(148, cuenta ? 124 : 76); x.lineTo(172, cuenta ? 124 : 76); x.lineTo(160, cuenta ? 146 : 98);
  x.closePath(); x.fill();
  x.textAlign = 'left'; info.tex.needsUpdate = true;
  return cuenta ? cuenta.texto : '';
}
function crearNombre(agente) {
  const [c, ctx] = lienzo(320, 160);
  const info = { c, ctx, tex: textura(c) };
  info.cuentaTexto = dibujarNombre(info, agente);
  return info;
}
// Nombre flotante de persona humana: misma pastilla que los agentes, con
// punto de color propio, icono de micro (activo o silenciado) y rol opcional.
// Todo va en el sprite: cero draw calls extra por los indicadores.
function dibujarNombrePersona(info, persona, color) {
  const x = info.ctx; x.clearRect(0, 0, 320, 128);
  const hablando = !!persona.hablando;
  x.fillStyle = 'rgba(24,20,38,.85)'; redondeado(x, 30, 4, 260, 54, 27); x.fill();
  if (hablando) { x.strokeStyle = '#22c55e'; x.lineWidth = 3.5; redondeado(x, 30, 4, 260, 54, 27); x.stroke(); }
  x.fillStyle = color; x.beginPath(); x.arc(60, 31, 11, 0, 7); x.fill();
  x.strokeStyle = 'rgba(255,255,255,.85)'; x.lineWidth = 2.5; x.beginPath(); x.arc(60, 31, 11, 0, 7); x.stroke();
  const conMicro = persona.micro !== undefined && persona.micro !== null;
  x.fillStyle = '#fff'; x.font = '700 28px system-ui,sans-serif'; x.textAlign = 'center';
  x.fillText(recorta(persona.nombre || 'Invitado', conMicro ? 12 : 14), conMicro ? 166 : 178, 41);
  if (conMicro) {
    // micrófono vectorial a la derecha de la pastilla
    const mx = 262, my = 31, activo = !!persona.micro;
    x.strokeStyle = x.fillStyle = hablando ? '#4ade80' : activo ? '#f8fafc' : '#94a3b8';
    x.lineWidth = 3; x.lineCap = 'round';
    redondeado(x, mx - 5, my - 13, 10, 18, 5); x.fill();
    x.beginPath(); x.arc(mx, my - 1, 10, 0.15 * Math.PI, 0.85 * Math.PI); x.stroke();
    x.beginPath(); x.moveTo(mx, my + 9); x.lineTo(mx, my + 15); x.stroke();
    x.beginPath(); x.moveTo(mx - 6, my + 15); x.lineTo(mx + 6, my + 15); x.stroke();
    if (!activo) { x.strokeStyle = '#f87171'; x.lineWidth = 3.5; x.beginPath(); x.moveTo(mx - 11, my + 13); x.lineTo(mx + 11, my - 15); x.stroke(); }
  }
  let base = 58;
  if (persona.rol) {
    x.fillStyle = 'rgba(24,20,38,.72)'; redondeado(x, 86, 64, 148, 32, 16); x.fill();
    x.fillStyle = '#e2e8f0'; x.font = '600 19px system-ui,sans-serif';
    x.fillText(recorta(persona.rol, 16), 160, 86);
    base = 96;
  }
  x.fillStyle = 'rgba(24,20,38,.85)'; x.beginPath();
  x.moveTo(148, base); x.lineTo(172, base); x.lineTo(160, base + 18);
  x.closePath(); x.fill();
  x.textAlign = 'left'; info.tex.needsUpdate = true;
}
function dibujarBurbuja(b, texto) {
  const x = b.ctx; x.clearRect(0, 0, 384, 128);
  x.fillStyle = 'rgba(255,252,244,.96)'; redondeado(x, 8, 6, 368, 92, 24); x.fill();
  x.strokeStyle = 'rgba(120,90,40,.35)'; x.lineWidth = 3; redondeado(x, 8, 6, 368, 92, 24); x.stroke();
  x.fillStyle = 'rgba(255,252,244,.96)'; x.beginPath(); x.moveTo(172, 96); x.lineTo(204, 96); x.lineTo(188, 122); x.closePath(); x.fill();
  x.fillStyle = '#33302a'; x.font = '600 27px system-ui,sans-serif'; x.textAlign = 'center';
  const palabras = String(texto).split(' '); const lineas = [''];
  for (const p of palabras) { if ((lineas[lineas.length - 1] + ' ' + p).trim().length > 24 && lineas.length < 2) lineas.push(p); else lineas[lineas.length - 1] = (lineas[lineas.length - 1] + ' ' + p).trim(); }
  lineas.slice(0, 2).forEach((l, i) => x.fillText(recorta(l, 26), 192, lineas.length > 1 ? 44 + i * 34 : 60));
  x.textAlign = 'left'; b.tex.needsUpdate = true;
}

// ---------- geometría fusionada (pocos draw calls) ----------
// Acumula piezas con color por vértice y las funde en UNA malla por material.
class Cubo {
  constructor() { this.partes = []; }
  add(geom, x, y, z, o = {}) {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx || 0, o.ry || 0, o.rz || 0)),
      new THREE.Vector3(o.sx || 1, o.sy || 1, o.sz || 1));
    geom.applyMatrix4(m);
    if (o.uv && geom.attributes.uv) { // escala UV: la textura no se estira en piezas largas
      const uvA = geom.attributes.uv;
      for (let i = 0; i < uvA.count; i++) uvA.setXY(i, uvA.getX(i) * o.uv[0], uvA.getY(i) * o.uv[1]);
    }
    const col = new THREE.Color(o.color || '#ffffff');
    const n = geom.attributes.position.count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
    geom.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    this.partes.push(geom); return this;
  }
  caja(w, h, d, x, y, z, o) { return this.add(new THREE.BoxGeometry(w, h, d), x, y, z, o); }
  cil(r1, r2, h, x, y, z, o = {}) { return this.add(new THREE.CylinderGeometry(r1, r2, h, o.seg || 14), x, y, z, o); }
  esf(r, x, y, z, o = {}) { return this.add(new THREE.SphereGeometry(r, o.seg || 12, o.segY || 8), x, y, z, o); }
  ico(r, x, y, z, o = {}) { return this.add(new THREE.IcosahedronGeometry(r, 1), x, y, z, o); }
  cono(r, h, x, y, z, o = {}) { return this.add(new THREE.ConeGeometry(r, h, o.seg || 16, 1, true), x, y, z, o); }
  circulo(r, x, y, z, o = {}) { return this.add(new THREE.CircleGeometry(r, o.seg || 24), x, y, z, { rx: -Math.PI / 2, ...o }); }
  // hoja puntiaguda curvada (forma 2D doblada): plantas con hojas de verdad
  hoja(largo, ancho, x, y, z, o = {}) {
    const forma = new THREE.Shape();
    forma.moveTo(0, 0);
    forma.bezierCurveTo(ancho, largo * 0.3, ancho * 0.72, largo * 0.78, 0, largo);
    forma.bezierCurveTo(-ancho * 0.72, largo * 0.78, -ancho, largo * 0.3, 0, 0);
    const g = new THREE.ShapeGeometry(forma, 6);
    const pos = g.attributes.position; // curvatura a lo largo + pliegue central
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i), py = pos.getY(i), t = py / largo;
      pos.setZ(i, Math.sin(t * Math.PI) * largo * 0.16 - Math.abs(px) * 0.35);
    }
    g.computeVertexNormals();
    return this.add(g, x, y, z, o);
  }
  construir(material, sombras) {
    let vTotal = 0, iTotal = 0;
    for (const g of this.partes) { vTotal += g.attributes.position.count; iTotal += g.index ? g.index.count : g.attributes.position.count; }
    const pos = new Float32Array(vTotal * 3), nor = new Float32Array(vTotal * 3), col = new Float32Array(vTotal * 3), uv = new Float32Array(vTotal * 2);
    const idx = new Uint32Array(iTotal); let vo = 0, io = 0;
    for (const g of this.partes) {
      const n = g.attributes.position.count;
      pos.set(g.attributes.position.array, vo * 3); nor.set(g.attributes.normal.array, vo * 3); col.set(g.attributes.color.array, vo * 3);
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
    const mesh = new THREE.Mesh(geo, material);
    if (sombras) { mesh.castShadow = true; mesh.receiveShadow = true; }
    return mesh;
  }
}

// Personajes anime detallados: constructores en anime-modelo.js (pelo por
// mechones, cara, ropa con volumen, manos; 6 draw calls/personaje).
// ---------- planta nueva de cero (2027-01-01) ----------
// Pasillo central z -1.7..1.7; norte: open space | proyectos | diseñadores;
// sur: entrada | café | reuniones | musical. Cada sala, puerta al pasillo.
// 17 mesas en el open space (x -19..-1, z -12.5..-1.7): 5x3 + 2 junto a la puerta.
const MESAS = [];
for (const z of [-10, -7.7, -5.4]) for (const x of [-16.8, -13.6, -10.4, -7.2, -4]) MESAS.push({ x, z });
MESAS.push({ x: -13.6, z: -3.1 }, { x: -7.2, z: -3.1 }); // mesa 16: el Orquestador, junto a la puerta
// pizarras en la sala de proyectos (x -1..8): 2 norte, 2 oeste, 2 este, 1 sur
const PIZARRAS = [
  { x: 1.2, z: -15.84, ry: 0, frente: [1.2, -14] },
  { x: 5.8, z: -15.84, ry: 0, frente: [5.8, -14] },
  { x: -0.84, z: -9.5, ry: Math.PI / 2, frente: [1.0, -9.5] },
  { x: -0.84, z: -5.5, ry: Math.PI / 2, frente: [1.0, -5.5] },
  { x: 7.84, z: -9.5, ry: -Math.PI / 2, frente: [6.0, -9.5] },
  { x: 7.84, z: -5.5, ry: -Math.PI / 2, frente: [6.0, -5.5] },
  { x: 4.8, z: -1.86, ry: Math.PI, frente: [4.8, -3.7] },
];
const SALAS = {
  'entrada': { pos: [-15.5, 10.5], yaw: 0, pitch: -0.04 },
  'open-space': { pos: [-10.4, -2.7], yaw: 0, pitch: -0.06 },
  'proyectos': { pos: [0.8, -3.1], yaw: 0, pitch: -0.04 },
  'reuniones': { pos: [0.5, 3.3], yaw: Math.PI, pitch: -0.06 },
  'cafe': { pos: [-8.5, 3.3], yaw: Math.PI, pitch: -0.05 },
  'disenadores': { pos: [13.5, -3.1], yaw: 0, pitch: -0.05 },
  'musical': { pos: [12.5, 3.3], yaw: Math.PI, pitch: -0.05 },
  'terraza': { pos: [-18.1, -22.1], yaw: 0, pitch: -0.12 },
};

export function iniciarOficina({ canvas, estado, onSeleccion, onConstruccionCambio, avatarSeleccionado = null } = {}) {
  estado = estado || {};
  const ROSTER = new Set(['zeta','graficos-3d','curriculo','qa','musica','datos','interfaz','publicacion','zona-medio','zona-ingles','personajes','dominio','rendimiento','accesibilidad','game-feel','eso','orquestador']);
  const soloRoster = lista => (lista || []).filter(a => ROSTER.has(a.id)).sort((a, b) => (a.mesa ?? 99) - (b.mesa ?? 99));
  let agentesDatos = (estado.agentes && estado.agentes.length ? soloRoster(estado.agentes) : [
    { id: 'zeta', nombre: 'Zeta', rol: 'Coordinador', proyecto: 'demo', estado: 'trabajando', tarea: 'Coordinando el enjambre', color: PALETA[0], mesa: 0 },
  ]).slice(0, 17);
  let proyectosDatos = (estado.proyectos && estado.proyectos.length ? estado.proyectos : [
    { id: 'demo', nombre: 'Proyecto demo', color: '#7c3aed', diagrama: [{ etiqueta: 'Avance', valor: 60 }] },
  ]);
  const proyectoPorId = id => proyectosDatos.find(p => p.id === id) || proyectosDatos[0];
  const avisar = (tipo, datos) => { try { if (onSeleccion) onSeleccion(tipo, datos); } catch (e) { /* la UI no debe romper la escena */ } };

  const esTactil = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const memoriaGB = Number(navigator.deviceMemory) || 0;
  const nucleosCPU = Number(navigator.hardwareConcurrency) || 0;
  const guardarDatos = navigator.connection?.saveData === true;
  // El perfil se elige antes del primer fotograma; la telemetría de FPS tarda
  // 2,5 s y llegaba demasiado tarde en móviles y portátiles modestos.
  const modoLigero = esTactil || guardarDatos
    || (memoriaGB > 0 && memoriaGB <= 4)
    || (nucleosCPU > 0 && nucleosCPU <= 4);
  const ratioMax = Math.min(window.devicePixelRatio || 1, modoLigero ? 1 : 1.5);
  const ratioMin = Math.min(ratioMax, modoLigero ? 0.75 : 1);
  let ratioActual = ratioMax, fpsAprox = 60, nivelLOD = 0;
  const webgpuDisponible = typeof navigator !== 'undefined' && !!navigator.gpu; // sonda: WebGPURenderer exige build TSL; fallback WebGL actual
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  const sombras = !modoLigero; // sin sombras en móvil ni en equipos modestos
  renderer.shadowMap.enabled = sombras;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false; // se pide en fotograma() cada 6 frames
  renderer.shadowMap.needsUpdate = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#e8e8e6');
  scene.fog = new THREE.Fog('#c5d6e5', 2400, 5200);
  const camera = new THREE.PerspectiveCamera(68, 1, 0.08, 5200);
  camera.rotation.order = 'YXZ';
  const post = crearPost({ renderer, scene, camera, esTactil, calidad: modoLigero ? 'baja' : 'alta' });
  // Entorno PBR procedural (PMREM): reflejos cálidos de ventanal en metal,
  // cristal y barnices sin ningún asset externo. En móvil, intensidad menor.
  let texEntorno = null;
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    texEntorno = pmrem.fromEquirectangular(texturaEntorno()).texture;
    pmrem.dispose();
  } catch (e) { /* sin entorno: la escena sigue con las luces */ }
  // HDRI procedural como IBL global suave (intensidad baja: el sol manda)
  // más envMap fuerte solo en metal/cristal/suelo/mármol.
  if (texEntorno) { scene.environment = texEntorno; scene.environmentIntensity = esTactil ? 0.12 : 0.15; }

  // Luz neutra y suave: hemisferio blanco que manda, sol blanco sin
  // tinte cálido y relleno gris neutro (antes atardecer cálido + relleno
  // azul: cada personaje salía con dos temperaturas y parches de color).
  scene.add(new THREE.HemisphereLight('#ffffff', '#e8e8e6', 1.0));
  const sol = new THREE.DirectionalLight('#ffffff', 2.2);
  sol.position.set(-10, 9, -18); sol.target.position.set(2, 0, 2);
  if (sombras) {
    sol.castShadow = true; sol.shadow.mapSize.set(2048, 2048);
    Object.assign(sol.shadow.camera, { left: -27, right: 27, top: 20, bottom: -20, near: 0.5, far: 60 });
    sol.shadow.bias = -0.0004; sol.shadow.normalBias = 0.025; sol.shadow.radius = 6;
    sol.shadow.camera.updateProjectionMatrix();
  }
  scene.add(sol, sol.target);
  const relleno = new THREE.DirectionalLight('#eef1f4', 0.3); relleno.position.set(11, 4, 9); scene.add(relleno); // relleno neutro suave
  for (const [x, y, z, i, colLuz] of [[-10, 2.9, -7.1, 5, '#ffffff'], [3.5, 2.9, -7.1, 4, '#ffffff'], [13.5, 2.9, -7.1, 4.5, '#ffffff'], [0, 2.9, 0, 3.5, '#ffffff'], [0.5, 2.9, 7.1, 4, '#ffffff'], [12.5, 2.9, 7.1, 4.5, '#ffffff']]) {
    const p = new THREE.PointLight(colLuz, i, 12, 1.8); p.position.set(x, y, z); scene.add(p);
  }

  // Materiales PBR compartidos: mapa + bump procedurales que multiplican el
  // color por vértice. Cada cubo fusionado = 1 draw call por material.
  const texMadera = texturaMadera(), texTela = texturaTela(), texYeso = texturaYeso(), texMetal = texturaMetalCepillado();
  const pbrMadera = mapasPBR(texMadera, 2.6, 0.3, 0.62);
  const pbrTela = mapasPBR(texTela, 3.2, 0.85, 1);
  const pbrYeso = mapasPBR(texYeso, 1.4, 0.75, 0.95);
  const pbrMetal = mapasPBR(texMetal, 1.8, 0.18, 0.45);
  const matMate = new THREE.MeshStandardMaterial({ vertexColors: true, map: texYeso, normalMap: pbrYeso.normal, normalScale: new THREE.Vector2(0.35, 0.35), roughnessMap: pbrYeso.rugosidad, roughness: 1 });
  const matMadera = new THREE.MeshStandardMaterial({ vertexColors: true, map: texMadera, normalMap: pbrMadera.normal, normalScale: new THREE.Vector2(0.7, 0.7), roughnessMap: pbrMadera.rugosidad, roughness: 1, envMap: texEntorno, envMapIntensity: 0.42 }); // barniz satinado
  const matTela = new THREE.MeshStandardMaterial({ vertexColors: true, map: texTela, normalMap: pbrTela.normal, normalScale: new THREE.Vector2(0.8, 0.8), roughnessMap: pbrTela.rugosidad, roughness: 1 });
  const matPlano = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true });
  const matHoja = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, side: THREE.DoubleSide });
  const matMetal = new THREE.MeshStandardMaterial({ vertexColors: true, map: texMetal, normalMap: pbrMetal.normal, normalScale: new THREE.Vector2(0.45, 0.45), roughnessMap: pbrMetal.rugosidad, roughness: 1, metalness: 0.82, envMap: texEntorno, envMapIntensity: 1.15 });
  const matCristal = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.16,
    roughness: 0.06, metalness: 0.1, envMap: texEntorno, envMapIntensity: 1.5, side: THREE.DoubleSide, depthWrite: false });
  const matLuz = marcarBloom(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), 1.7);
  // Haces de ventana, conos de lámpara y charcos de luz: aditivo translúcido
  // fusionado en UNA malla (el color por vértice regula la intensidad).
  const matHaz = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.13,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  // Sombra de contacto falsa: asienta los muebles (clave en móvil, sin sombras).
  const matContacto = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.34, depthWrite: false });
  const mate = new Cubo(), plano = new Cubo(), metal = new Cubo(), luz = new Cubo(), haz = new Cubo();
  const madera = new Cubo(), tela = new Cubo(), cristal = new Cubo(), hojas = new Cubo(), contacto = new Cubo();
  const sombraContacto = (x, z, rx, rz) => contacto.circulo(1, x, 0.016, z, { color: '#2a1a10', sx: rx, sz: rz, seg: 20 });
  const colisiones = []; // AABB {x0,x1,z0,z1,altura} (altura: para la cámara 3ª persona)
  const col = (x, z, hw, hd, altura = 1.0) => colisiones.push({ x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd, altura });
  const clicables = [];
  const pantallas = [];
  const pizarrasVivas = []; // {mesh, proyecto, frente:Vector3, normal:Vector3, ultimoAviso}

  // =====================================================================
  // PLANTA NUEVA DE CERO (2027-01-01, petición de David: sin parches,
  // sin muebles decorativos, sin pasar por una habitación para ir a otra)
  //
  //   x -19..19, z -12.5..12.5. Pasillo central este-oeste z -1.7..1.7.
  //   Norte (z<-1.7): Open space | Proyectos | Diseñadores
  //   Sur   (z> 1.7): Entrada | Café | Reuniones | Musical
  //   Cada sala tiene UNA puerta de 1.8 m al pasillo. Ninguna sala es
  //   paso a otra. Solo mobiliario funcional, blanco y negro.
  // =====================================================================
  const BLANCO = '#f7f7f5', NEGRO = '#1c1c1e', GRIS = '#8a8a88', GRISCLARO = '#e8e8e6';
  const PARED = BLANCO;
  const pared = (w, h, d, x, y, z, color = PARED) =>
    mate.caja(w, h, d, x, y, z, { color, uv: [Math.max(w, d) / 2.4, h / 2.4] });

  // ----- suelo y techo únicos, sin alfombras -----
  const texSuelo = texturaSuelo();
  const pbrSuelo = mapasPBR(texSuelo, 2.4, 0.22, 0.55);
  const suelo = new THREE.Mesh(new THREE.PlaneGeometry(48.4, 32.4),
    new THREE.MeshStandardMaterial({ map: texSuelo, normalMap: pbrSuelo.normal, normalScale: new THREE.Vector2(0.55, 0.55), roughnessMap: pbrSuelo.rugosidad, roughness: 1, envMap: texEntorno, envMapIntensity: 0.55 }));
  suelo.rotation.x = -Math.PI / 2; suelo.receiveShadow = sombras; scene.add(suelo);
  mate.caja(48.4, 0.18, 32.4, 0, 3.56, 0, { color: BLANCO, uv: [20, 14] }); // techo liso
  // líneas LED de techo: pasillo continuo + una por sala (funcional, no decoración)
  luz.caja(47.6, 0.025, 0.09, 0, 3.46, 0, { color: '#ffffff' });
  for (const [x, z, w] of [[-12, -8.5, 20], [3.5, -8.5, 7.5], [16, -8.5, 14],
                           [-18, 8.5, 10], [-8.5, 8.5, 5.5], [0.5, 8.5, 9.5], [15, 8.5, 16]])
    luz.caja(w, 0.025, 0.09, x, 3.46, z, { color: '#ffffff' });
  // guías de suelo del pasillo: dos líneas negras continuas y dashes a cada puerta
  mate.caja(47.8, 0.012, 0.07, 0, 0.012, -1.45, { color: NEGRO });
  mate.caja(47.8, 0.012, 0.07, 0, 0.012, 1.45, { color: NEGRO });

  // ----- muros con puertas -----
  // pared horizontal en z, de x0 a x1, con huecos de puerta (centros en `puertas`)
  const muroH = (x0, x1, z, puertas = []) => {
    const cortes = [...puertas].sort((a, b) => a - b);
    let desde = x0;
    for (const p of cortes) {
      if (p - 0.9 > desde) { const w = p - 0.9 - desde; pared(w, 3.45, 0.18, desde + w / 2, 1.72, z); col(desde + w / 2, z, w / 2, 0.16, 3.45); }
      pared(1.8, 0.83, 0.18, p, 3.03, z); // dintel
      desde = p + 0.9;
    }
    if (x1 > desde) { const w = x1 - desde; pared(w, 3.45, 0.18, desde + w / 2, 1.72, z); col(desde + w / 2, z, w / 2, 0.16, 3.45); }
    // zócalo negro por tramos, sin cruzar puertas
    let d2 = x0;
    for (const p of cortes) { if (p - 0.9 > d2) mate.caja(p - 0.9 - d2, 0.14, 0.2, (d2 + p - 0.9) / 2, 0.07, z, { color: NEGRO }); d2 = p + 0.9; }
    if (x1 > d2) mate.caja(x1 - d2, 0.14, 0.2, (d2 + x1) / 2, 0.07, z, { color: NEGRO });
  };
  const muroV = (z0, z1, x, puertas = []) => {
    const cortes = [...puertas].sort((a, b) => a - b);
    let desde = z0;
    for (const p of cortes) {
      if (p - 0.9 > desde) { const d = p - 0.9 - desde; pared(0.18, 3.45, d, x, 1.72, desde + d / 2); col(x, desde + d / 2, 0.16, d / 2, 3.45); }
      pared(0.18, 0.83, 1.8, x, 3.03, p);
      desde = p + 0.9;
    }
    if (z1 > desde) { const d = z1 - desde; pared(0.18, 3.45, d, x, 1.72, desde + d / 2); col(x, desde + d / 2, 0.16, d / 2, 3.45); }
    let d2 = z0;
    for (const p of cortes) { if (p - 0.9 > d2) mate.caja(0.2, 0.14, p - 0.9 - d2, x, 0.07, (d2 + p - 0.9) / 2, { color: NEGRO }); d2 = p + 0.9; }
    if (z1 > d2) mate.caja(0.2, 0.14, z1 - d2, x, 0.07, (d2 + z1) / 2, { color: NEGRO });
  };
  // exteriores con banda de ventana (norte y sur), macizos este/oeste
  const exteriorH = (z, puertaX = null) => {
    const xMin = -24.2, xMax = 24.2, puertaMitad = 1.48;
    if (puertaX == null) pared(48.4, 0.85, 0.24, 0, 0.42, z);
    else {
      const izq = puertaX - puertaMitad - xMin, der = xMax - puertaX - puertaMitad;
      pared(izq, 0.85, 0.24, xMin + izq / 2, 0.42, z);
      pared(der, 0.85, 0.24, puertaX + puertaMitad + der / 2, 0.42, z);
    }
    pared(48.4, 0.55, 0.24, 0, 3.17, z);
    for (let i = 0; i <= 12; i++) pared(0.24, 2.05, 0.24, -24.1 + i * 4.02, 1.87, z, GRISCLARO);
    if (puertaX == null) {
      cristal.caja(48.2, 2.02, 0.02, 0, 1.87, z, { color: '#dbe9f2' });
      mate.caja(48.4, 0.1, 0.3, 0, 0.88, z, { color: NEGRO });
      col(0, z, 24.2, 0.16, 3.45);
    } else {
      const puertaMin = puertaX - puertaMitad, puertaMax = puertaX + puertaMitad;
      const panelIzq = puertaMin - xMin, panelDer = xMax - puertaMax;
      cristal.caja(panelIzq, 2.02, 0.02, xMin + panelIzq / 2, 1.87, z, { color: '#dbe9f2' });
      cristal.caja(panelDer, 2.02, 0.02, puertaMax + panelDer / 2, 1.87, z, { color: '#dbe9f2' });
      // Dos hojas de vidrio abiertas dejan un paso ancho al balcón.
      cristal.caja(0.55, 2.02, 0.025, puertaMin + 0.28, 1.87, z, { color: '#dbe9f2' });
      cristal.caja(0.55, 2.02, 0.025, puertaMax - 0.28, 1.87, z, { color: '#dbe9f2' });
      metal.caja(0.1, 2.1, 0.14, puertaMin, 1.88, z, { color: NEGRO });
      metal.caja(0.1, 2.1, 0.14, puertaMax, 1.88, z, { color: NEGRO });
      metal.caja(2.96, 0.08, 0.14, puertaX, 2.92, z, { color: NEGRO });
      metal.caja(2.96, 0.07, 0.14, puertaX, 0.05, z, { color: GRIS });
      mate.caja(panelIzq, 0.1, 0.3, xMin + panelIzq / 2, 0.88, z, { color: NEGRO });
      mate.caja(panelDer, 0.1, 0.3, puertaMax + panelDer / 2, 0.88, z, { color: NEGRO });
      col(xMin + (puertaMin - xMin) / 2, z, (puertaMin - xMin) / 2, 0.16, 3.45);
      col(puertaMax + (xMax - puertaMax) / 2, z, (xMax - puertaMax) / 2, 0.16, 3.45);
    }
    mate.caja(48.4, 0.1, 0.3, 0, 2.86, z, { color: NEGRO });
  };
  const PUERTA_TERRAZA_X = -18.07;
  exteriorH(-16.12, PUERTA_TERRAZA_X); exteriorH(16.12);
  muroV(-16, 16, -24.12); muroV(-16, 16, 24.12);
  // Terraza abierta al norte: tarima, barandilla de cristal y asientos bajos.
  // El paso de 2,96 m se alinea con la puerta que cruza el muro norte.
  madera.caja(12.1, 0.16, 12.35, -18.05, -0.08, -22.15,
    { color: '#a77c52', uv: [8, 8] });
  const terrazaLuz = new THREE.PointLight('#ffd7a1', 1.7, 11, 1.8);
  terrazaLuz.position.set(-18.05, 3.2, -21.2); scene.add(terrazaLuz);
  // Barandillas de vidrio y postes de acero oscuro.
  cristal.caja(11.9, 1.06, 0.045, -18.05, 0.98, -28.18, { color: '#d5e7ee' });
  cristal.caja(0.045, 1.06, 11.95, -24.02, 0.98, -22.18, { color: '#d5e7ee' });
  cristal.caja(0.045, 1.06, 11.95, -12.08, 0.98, -22.18, { color: '#d5e7ee' });
  for (const x of [-24.02, -21.04, -18.05, -15.06, -12.08]) {
    metal.caja(0.07, 1.12, 0.07, x, 1.0, -28.18, { color: NEGRO });
    metal.caja(0.08, 0.09, 0.08, x, 1.58, -28.18, { color: '#aeb8bf' });
  }
  for (const x of [-24.02, -12.08]) for (const z of [-25.2, -22.2, -19.2, -16.22])
    metal.caja(0.07, 1.12, 0.07, x, 1.0, z, { color: NEGRO });
  metal.caja(11.9, 0.09, 0.1, -18.05, 1.56, -28.18, { color: '#aeb8bf' });
  metal.caja(0.1, 0.09, 11.95, -24.02, 1.56, -22.18, { color: '#aeb8bf' });
  metal.caja(0.1, 0.09, 11.95, -12.08, 1.56, -22.18, { color: '#aeb8bf' });

  // Banco de madera, mesa redonda y maceteros con vegetación mediterránea.
  const bancoTerraza = (x, z) => {
    madera.caja(1.45, 0.12, 0.72, x, 0.48, z, { color: '#a77c52', uv: [3, 2] });
    madera.caja(1.45, 0.58, 0.12, x, 0.78, z + 0.3, { color: '#a77c52', rz: -0.08, uv: [3, 2] });
    for (const dx of [-0.58, 0.58]) metal.caja(0.055, 0.46, 0.62, x + dx, 0.23, z, { color: NEGRO });
    col(x, z, 0.82, 0.48, 1.2);
  };
  bancoTerraza(-21.75, -22.0); bancoTerraza(-20.0, -22.0);
  madera.cil(0.47, 0.47, 0.075, -14.15, 0.68, -23.45, { color: '#a77c52', uv: [3, 3], seg: 28 });
  metal.cil(0.04, 0.04, 0.65, -14.15, 0.34, -23.45, { color: NEGRO, seg: 12 });
  metal.cil(0.32, 0.32, 0.045, -14.15, 0.06, -23.45, { color: NEGRO, seg: 20 });
  col(-14.15, -23.45, 0.5, 0.5, 0.78);
  for (const [px, pz] of [[-23.05, -17.25], [-13.05, -17.25], [-23.05, -27.1], [-13.05, -27.1]]) {
    madera.caja(1.0, 0.44, 0.78, px, 0.22, pz, { color: '#6e5138', uv: [2, 2] });
    mate.caja(0.9, 0.12, 0.68, px, 0.5, pz, { color: '#493b2c' });
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 2, dx = Math.cos(a) * (0.12 + (i % 3) * 0.12), dz = Math.sin(a) * (0.12 + (i % 2) * 0.12);
      hojas.hoja(0.52 + (i % 3) * 0.1, 0.15, px + dx, 0.52, pz + dz,
        { color: i % 2 ? '#4e795b' : '#68895a', rz: a, rx: -0.12 });
    }
  }
  // muros del pasillo: la única entrada a cada sala
  muroH(-24, 24, -1.7, [-10.4, 0.8, 13.5]);   // open space · proyectos · diseñadores
  muroH(-24, 24, 1.7, [-15.5, -8.5, 0.5, 12.5]); // entrada · café · reuniones · musical
  // tabiques entre salas del mismo lado (sin puertas: no se pasa de una a otra)
  muroV(-16, -1.7, -1); muroV(-16, -1.7, 8);
  muroV(1.7, 16, -12); muroV(1.7, 16, -5); muroV(1.7, 16, 6);

  // ----- letreros y marcos de puerta -----
  const letrero = (txt, color, x, y, z, ry) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.4), new THREE.MeshBasicMaterial({ map: texturaLetrero(txt, color), transparent: true, toneMapped: false }));
    m.position.set(x, y, z); m.rotation.y = ry; scene.add(m);
    const nx = Math.sin(ry), nz = Math.cos(ry);
    mate.caja(2.26, 0.56, 0.05, x - nx * 0.04, y, z - nz * 0.04, { color: NEGRO, ry });
    for (const dy of [-0.28, 0.28]) luz.caja(2.26, 0.045, 0.03, x + nx * 0.015, y + dy, z + nz * 0.015, { color, ry });
  };
  const puerta = (x, z, nombre, color, lado) => { // lado: -1 sala al norte, +1 sala al sur
    for (const dx of [-0.92, 0.92]) mate.caja(0.14, 2.62, 0.3, x + dx, 1.31, z, { color: NEGRO });
    mate.caja(1.98, 0.16, 0.3, x, 2.68, z, { color: NEGRO });
    luz.caja(1.7, 0.05, 0.06, x, 2.56, z, { color });
    // letrero visible desde el pasillo y desde dentro de la sala
    letrero(nombre, color, x, 2.98, z - lado * 0.14, lado < 0 ? 0 : Math.PI);
    letrero(nombre, color, x, 2.98, z + lado * 0.14, lado < 0 ? Math.PI : 0);
    // dash de guía en el pasillo frente a la puerta
    luz.caja(0.5, 0.014, 0.09, x, 0.02, z - lado * 0.85, { color });
  };
  puerta(-10.4, -1.7, 'OPEN SPACE', '#a78bfa', -1);
  puerta(0.8, -1.7, 'PROYECTOS', '#2dd4bf', -1);
  puerta(13.5, -1.7, 'DISEÑADORES', '#f472b6', -1);
  puerta(-15.5, 1.7, 'ENTRADA', '#e8e8e6', 1);
  puerta(-8.5, 1.7, 'CAFÉ', '#fbbf24', 1);
  puerta(0.5, 1.7, 'REUNIONES', '#f9a8d4', 1);
  puerta(12.5, 1.7, 'SALA MUSICAL', '#c084fc', 1);
  letrero('OFICINA ZETA', '#a78bfa', -15.5, 2.7, 15.92, Math.PI);
  letrero('TERRAZA · VALENCIA', '#fbbf24', PUERTA_TERRAZA_X, 2.98, -15.87, 0);
  // directorio de departamentos en la entrada (pared oeste): quién manda dónde
  const DEPARTAMENTOS = [['DIRECCIÓN', '#a78bfa'], ['PROGRAMACIÓN', '#7dd3fc'], ['DISEÑO', '#f472b6'],
    ['MÚSICA', '#c084fc'], ['DATOS / IA', '#5eead4'], ['CALIDAD / QA', '#fbbf24'],
    ['PUBLICACIÓN', '#34d399'], ['PRODUCTO', '#f9a8d4']];
  DEPARTAMENTOS.forEach(([nombre, color], i) => {
    letrero(nombre, color, -23.94, i < 4 ? 2.55 : 1.85, 3.6 + (i % 4) * 2.35, Math.PI / 2);
  });

  let exteriorValencia = null;
  let cargaExteriorValencia = null;

  // ----- paneles funcionales en el open space: tokens y proyectos en curso -----
  const pantallaTokens = crearPantallaTokens(estado.tokens);
  const marcoTokens = new THREE.Mesh(new THREE.BoxGeometry(3.9, 1.95, 0.08),
    new THREE.MeshStandardMaterial({ color: NEGRO, roughness: 0.4 }));
  marcoTokens.position.set(-15.6, 1.95, -1.82); scene.add(marcoTokens);
  const panelTokens = new THREE.Mesh(new THREE.PlaneGeometry(3.72, 1.74),
    new THREE.MeshBasicMaterial({ map: pantallaTokens.tex, toneMapped: false }));
  panelTokens.position.set(-15.6, 1.95, -1.87); panelTokens.rotation.y = Math.PI; scene.add(panelTokens);
  const pantallaProyectos = crearPanelProyectos(agentesDatos, proyectosDatos);
  const marcoProyectos = new THREE.Mesh(new THREE.BoxGeometry(6.1, 2.62, 0.08),
    new THREE.MeshStandardMaterial({ color: NEGRO, roughness: 0.4 }));
  marcoProyectos.position.set(-1.14, 1.95, -7.1); marcoProyectos.rotation.y = -Math.PI / 2; scene.add(marcoProyectos);
  const panelProyectos = new THREE.Mesh(new THREE.PlaneGeometry(5.9, 2.49),
    new THREE.MeshBasicMaterial({ map: pantallaProyectos.tex, toneMapped: false }));
  panelProyectos.position.set(-1.2, 1.95, -7.1); panelProyectos.rotation.y = -Math.PI / 2; scene.add(panelProyectos);
  const proyectoPrincipal = () => {
    const cuenta = {};
    for (const a of agentesDatos) if (a.proyecto) cuenta[a.proyecto] = (cuenta[a.proyecto] || 0) + 1;
    const id = Object.entries(cuenta).sort((a, b) => b[1] - a[1])[0]?.[0];
    return proyectosDatos.find(pr => pr.id === id) || proyectosDatos[0];
  };
  panelProyectos.userData.seleccion = { tipo: 'proyecto', datos: proyectoPrincipal() };
  marcoProyectos.userData.seleccion = panelProyectos.userData.seleccion;
  clicables.push(panelProyectos, marcoProyectos);


  // ----- proyectores retráctiles: bajan del techo, pantalla con la web
  // del proyecto principal; clic en la pantalla abre la web en un visor -----
  const proyectores = [];
  const dibujarProyector = (pr) => {
    const x = pr.ctx, p = proyectoPrincipal() || {};
    x.fillStyle = '#101018'; x.fillRect(0, 0, 1024, 576);
    x.fillStyle = p.color || '#7c3aed'; x.fillRect(0, 0, 1024, 14);
    x.fillStyle = '#f5f2ff'; x.font = '900 64px system-ui,sans-serif'; x.textAlign = 'left';
    x.fillText(pr.nombre, 48, 110);
    x.font = '800 54px system-ui,sans-serif'; x.fillText(p.nombre || 'Proyecto', 48, 210);
    x.fillStyle = '#a79fd0'; x.font = '400 34px system-ui,sans-serif';
    x.fillText(p.url || 'Sin web pública todavía', 48, 280);
    x.fillText('Clic en la pantalla para abrir la web', 48, 360);
    x.fillText('Botón 📽 o tecla R: subir / bajar el proyector', 48, 420);
    pr.tex.needsUpdate = true;
  };
  const abrirWebProyecto = () => {
    const conWeb = proyectosDatos.filter(p => p.url);
    const p = (proyectoPrincipal() && proyectoPrincipal().url) ? proyectoPrincipal() : conWeb[0];
    if (!p) return;
    let visor = document.getElementById('oz-visor-proyecto');
    if (!visor) {
      visor = document.createElement('div'); visor.id = 'oz-visor-proyecto';
      visor.style.cssText = 'position:fixed;inset:4vh 4vw;z-index:60;background:#101018;border:2px solid #7c3aed;border-radius:16px;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 24px 80px rgba(0,0,0,.6)';
      visor.innerHTML = '<div style="display:flex;gap:.6rem;align-items:center;padding:.55rem .8rem;color:#f5f2ff;font:700 .95rem system-ui">' +
        '<span id="oz-visor-titulo" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></span>' +
        '<select id="oz-visor-select" aria-label="Proyecto" style="max-width:42vw"></select>' +
        '<a id="oz-visor-externo" target="_blank" rel="noopener" style="color:#a78bfa">Abrir ↗</a>' +
        '<button id="oz-visor-cerrar" type="button" aria-label="Cerrar" style="font-size:1.1rem;background:none;border:0;color:#f5f2ff;cursor:pointer">✕</button></div>' +
        '<iframe id="oz-visor-iframe" title="Web del proyecto" style="flex:1;border:0;background:#fff" sandbox="allow-scripts allow-same-origin allow-forms allow-popups"></iframe>';
      document.body.appendChild(visor);
      visor.querySelector('#oz-visor-cerrar').addEventListener('click', () => { visor.style.display = 'none'; });
      visor.querySelector('#oz-visor-select').addEventListener('change', e => {
        const sel = proyectosDatos.find(q => q.id === e.target.value);
        if (sel) cargarEnVisor(sel);
      });
    }
    const cargarEnVisor = (sel) => {
      visor.querySelector('#oz-visor-titulo').textContent = sel.nombre + ' · ' + sel.url;
      visor.querySelector('#oz-visor-iframe').src = sel.url;
      visor.querySelector('#oz-visor-externo').href = sel.url;
      const select = visor.querySelector('#oz-visor-select');
      select.innerHTML = '';
      for (const q of proyectosDatos.filter(q => q.url)) {
        const o = document.createElement('option'); o.value = q.id; o.textContent = q.nombre;
        o.selected = q.id === sel.id; select.appendChild(o);
      }
    };
    visor.style.display = 'flex';
    cargarEnVisor(p);
  };
  const SALAS_PROYECTOR = [
    ['open-space', 'PROGRAMACIÓN', -10, -8.5, 0], ['proyectos', 'PROYECTOS', 3.5, -8.5, 0],
    ['disenadores', 'DISEÑO', 16, -8.5, 0], ['reuniones', 'REUNIONES', 0.5, 8.5, Math.PI],
    ['musical', 'MÚSICA', 15, 8.5, Math.PI], ['cafe', 'CAFÉ', -8.5, 8.5, Math.PI],
  ];
  for (const [id, nombre, x, z, ry] of SALAS_PROYECTOR) {
    const grupo = new THREE.Group(); grupo.position.set(x, 0, z); grupo.rotation.y = ry; scene.add(grupo);
    const carcasa = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.22, 0.34),
      new THREE.MeshStandardMaterial({ color: NEGRO, roughness: 0.4 }));
    carcasa.position.y = 3.36; grupo.add(carcasa);
    const proy = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.5),
      new THREE.MeshStandardMaterial({ color: '#26262a', roughness: 0.35 }));
    proy.position.set(0, 3.28, 3.4); grupo.add(proy);
    const lente = new THREE.Mesh(new THREE.CircleGeometry(0.07, 20),
      new THREE.MeshBasicMaterial({ color: '#bfe3ff', toneMapped: false }));
    lente.position.set(0, 3.28, 3.14); lente.rotation.y = Math.PI; grupo.add(lente);
    const [pc, pctx] = lienzo(1024, 576);
    const pr = { id, nombre, grupo, ctx: pctx, tex: textura(pc), apertura: 0, objetivo: 0 };
    const pantalla = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 2.08),
      new THREE.MeshBasicMaterial({ map: pr.tex, toneMapped: false, side: THREE.DoubleSide }));
    pantalla.position.y = 3.3; pantalla.scale.y = 0.01; pantalla.visible = false;
    pantalla.userData.proyector = pr; grupo.add(pantalla); pr.pantalla = pantalla;
    const barra = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.07, 0.07),
      new THREE.MeshStandardMaterial({ color: NEGRO, roughness: 0.4 }));
    barra.position.y = 3.3; barra.visible = false; grupo.add(barra); pr.barra = barra;
    const hazProy = new THREE.Mesh(new THREE.ConeGeometry(1.7, 3.4, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: '#bfe3ff', transparent: true, opacity: 0.07,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    hazProy.rotation.x = -Math.PI / 2 + 0.12; hazProy.position.set(0, 2.9, 1.7);
    hazProy.visible = false; grupo.add(hazProy); pr.haz = hazProy;
    dibujarProyector(pr);
    proyectores.push(pr);
  }
  const alternarProyector = (salaId) => {
    const pr = proyectores.find(q => q.id === salaId) ||
      proyectores.reduce((a, b) => {
        const da = (a.grupo.position.x - jugador.pos.x) ** 2 + (a.grupo.position.z - jugador.pos.z) ** 2;
        const db = (b.grupo.position.x - jugador.pos.x) ** 2 + (b.grupo.position.z - jugador.pos.z) ** 2;
        return db < da ? b : a;
      });
    if (pr) { pr.objetivo = pr.objetivo ? 0 : 1; dibujarProyector(pr); }
    return pr;
  };

  // ----- silla funcional blanco/negro (asiento, respaldo, brazos, base) -----
  const silla = (x, z, ry) => {
    const c = Math.cos(ry), sn = Math.sin(ry), rot = (dx, dz) => [x + dx * c + dz * sn, z - dx * sn + dz * c];
    tela.caja(0.56, 0.08, 0.54, x, 0.48, z, { color: NEGRO, ry, uv: [3, 2] });
    let [px, pz] = rot(0, 0.3);
    tela.caja(0.54, 0.72, 0.07, px, 0.98, pz, { color: NEGRO, ry, uv: [3, 3] }); // respaldo
    [px, pz] = rot(0, 0.25);
    tela.caja(0.4, 0.14, 0.05, px, 0.8, pz, { color: BLANCO, ry }); // lumbar
    for (const dx of [-0.33, 0.33]) {
      [px, pz] = rot(dx, 0.05); metal.caja(0.04, 0.22, 0.04, px, 0.62, pz, { color: GRIS, ry });
      [px, pz] = rot(dx, 0); tela.caja(0.07, 0.035, 0.34, px, 0.74, pz, { color: NEGRO, ry });
    }
    metal.cil(0.035, 0.045, 0.42, x, 0.24, z, { color: GRIS });
    for (let r = 0; r < 5; r++) {
      const a = r / 5 * Math.PI * 2 + ry;
      metal.caja(0.36, 0.03, 0.05, x + Math.cos(a) * 0.18, 0.055, z + Math.sin(a) * 0.18, { color: NEGRO, ry: -a });
      mate.esf(0.042, x + Math.cos(a) * 0.36, 0.042, z + Math.sin(a) * 0.36, { color: NEGRO, seg: 8, segY: 6 });
    }
    sombraContacto(x, z, 0.44, 0.44);
  };

  // ----- 17 mesas del open space: tablero, cajonera, monitor, teclado, torre, silla -----
  const agenteEnMesa = i => agentesDatos.find(a => (a.mesa ?? -1) === i) || agentesDatos[i] || null;
  MESAS.forEach((mesa, i) => {
    const ag = agenteEnMesa(i);
    const acento = ag ? (ag.color || PALETA[i % PALETA.length]) : GRIS;
    mate.caja(2.05, 0.06, 0.98, mesa.x, 0.76, mesa.z, { color: BLANCO, uv: [2.2, 1] });
    mate.caja(2.05, 0.035, 0.98, mesa.x, 0.715, mesa.z, { color: NEGRO, uv: [2.2, 1] });
    for (const dx of [-0.94, 0.94]) {
      metal.caja(0.06, 0.7, 0.06, mesa.x + dx, 0.35, mesa.z - 0.4, { color: NEGRO });
      metal.caja(0.06, 0.7, 0.06, mesa.x + dx, 0.35, mesa.z + 0.4, { color: NEGRO });
    }
    const ladoCajon = i % 2 ? 0.68 : -0.68;
    mate.caja(0.52, 0.62, 0.8, mesa.x + ladoCajon, 0.36, mesa.z, { color: BLANCO, uv: [1, 1.4] });
    for (let caj = 0; caj < 3; caj++) {
      mate.caja(0.46, 0.16, 0.03, mesa.x + ladoCajon, 0.18 + caj * 0.2, mesa.z + 0.41, { color: GRISCLARO });
      metal.caja(0.2, 0.025, 0.03, mesa.x + ladoCajon, 0.18 + caj * 0.2, mesa.z + 0.44, { color: NEGRO });
    }
    tela.caja(1.34, 0.018, 0.6, mesa.x, 0.8, mesa.z + 0.1, { color: NEGRO, uv: [5, 2] }); // alfombrilla
    metal.caja(0.36, 0.025, 0.25, mesa.x, 0.805, mesa.z - 0.3, { color: NEGRO });
    metal.caja(0.06, 0.4, 0.045, mesa.x, 1.0, mesa.z - 0.33, { color: NEGRO });
    mate.caja(1.06, 0.64, 0.04, mesa.x, 1.22, mesa.z - 0.31, { color: NEGRO });
    luz.caja(1.06, 0.03, 0.045, mesa.x, 0.915, mesa.z - 0.31, { color: acento });
    if (ag) {
      const p = crearPantalla(ag, proyectoPorId(ag.proyecto)); pantallas.push(p);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 0.56),
        new THREE.MeshBasicMaterial({ map: p.tex, toneMapped: false }));
      scr.position.set(mesa.x, 1.22, mesa.z - 0.288); scene.add(scr);
      scr.userData.seleccion = { tipo: 'agente', datos: ag }; clicables.push(scr);
    }
    mate.caja(0.8, 0.03, 0.29, mesa.x, 0.822, mesa.z + 0.18, { color: NEGRO });
    for (let f = 0; f < 3; f++) for (let tcl = 0; tcl < 10; tcl++)
      mate.caja(0.06, 0.02, 0.055, mesa.x - 0.34 + tcl * 0.075, 0.845, mesa.z + 0.1 + f * 0.078,
        { color: (f === 1 && tcl === 4) ? acento : GRISCLARO });
    mate.esf(0.055, mesa.x + 0.56, 0.838, mesa.z + 0.18, { color: NEGRO, seg: 12, sx: 0.85, sy: 0.62, sz: 1.35 });
    const torreX = mesa.x - ladoCajon * 1.18;
    mate.caja(0.25, 0.54, 0.54, torreX, 0.29, mesa.z - 0.08, { color: NEGRO });
    cristal.caja(0.21, 0.46, 0.015, torreX, 0.3, mesa.z + 0.195, { color: '#dbe9f2' });
    luz.caja(0.16, 0.02, 0.02, torreX, 0.545, mesa.z + 0.12, { color: acento });
    silla(mesa.x, mesa.z + 0.98, 0);
    sombraContacto(mesa.x, mesa.z, 1.15, 0.62);
    col(mesa.x, mesa.z, 1.05, 0.55, 1.55); col(mesa.x, mesa.z + 0.98, 0.36, 0.42, 1.5);
  });

  // ----- pizarras de proyecto (sala de proyectos + 1 en reuniones) -----
  const ponerPizarra = (hueco, proyecto, extra) => {
    const grupo = new THREE.Group(); grupo.position.set(hueco.x, 0, hueco.z); grupo.rotation.y = hueco.ry;
    const marco = new THREE.Mesh(new THREE.BoxGeometry(3.06, 1.96, 0.07),
      new THREE.MeshStandardMaterial({ color: NEGRO, roughness: 0.45 }));
    marco.position.y = 1.78; grupo.add(marco);
    const tablero = new THREE.Mesh(new THREE.PlaneGeometry(2.92, 1.82),
      new THREE.MeshBasicMaterial({ map: texturaPizarra(proyecto, extra), toneMapped: false }));
    tablero.position.set(0, 1.78, 0.045); grupo.add(tablero);
    scene.add(grupo);
    tablero.userData.seleccion = { tipo: 'proyecto', datos: proyecto };
    marco.userData.seleccion = { tipo: 'proyecto', datos: proyecto };
    clicables.push(tablero, marco);
    const normal = new THREE.Vector3(Math.sin(hueco.ry), 0, Math.cos(hueco.ry));
    pizarrasVivas.push({ proyecto, tablero, marco, extra, frente: new THREE.Vector3(hueco.frente[0], 1.6, hueco.frente[1]), normal, ultimoAviso: -99 });
    return grupo;
  };
  PIZARRAS.forEach((hueco, i) => ponerPizarra(hueco, proyectosDatos[i % proyectosDatos.length]));
  ponerPizarra({ x: 3.8, z: 1.86, ry: 0, frente: [3.8, 3.7] }, proyectosDatos[0], 'en reunión hoy · toca para la ficha');

  // ----- sala de reuniones: mesa y 8 sillas, nada más -----
  mate.cil(1, 1, 0.07, 0.5, 0.77, 7.1, { color: BLANCO, sx: 2.3, sz: 1.15, seg: 32, uv: [3, 2] });
  mate.cil(1, 1, 0.045, 0.5, 0.72, 7.1, { color: NEGRO, sx: 2.34, sz: 1.19, seg: 32, uv: [3, 2] });
  for (const dx of [-1.5, 1.5]) mate.caja(0.18, 0.7, 1.3, 0.5 + dx, 0.35, 7.1, { color: NEGRO });
  mate.cil(0.3, 0.34, 0.05, 0.5, 0.85, 7.1, { color: NEGRO, seg: 24 }); // altavoz de conferencia
  luz.add(new THREE.TorusGeometry(0.24, 0.016, 6, 20), 0.5, 0.88, 7.1, { color: '#5eead4', rx: Math.PI / 2 });
  sombraContacto(0.5, 7.1, 2.5, 1.35);
  col(0.5, 7.1, 2.35, 1.2);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2 + 0.39;
    const x = 0.5 + Math.cos(a) * 2.9, z = 7.1 + Math.sin(a) * 1.8;
    silla(x, z, Math.atan2(-(0.5 - x), -(7.1 - z)));
    col(x, z, 0.36, 0.36, 1.5);
  }

  // ----- café: encimera con cafetera y nevera + 2 mesas con sillas -----
  mate.caja(6.4, 0.88, 0.72, -8.5, 0.46, 15.5, { color: NEGRO, uv: [6, 1] });
  mate.caja(6.56, 0.06, 0.84, -8.5, 0.93, 15.5, { color: BLANCO, uv: [6, 1] });
  for (let p = 0; p < 6; p++) {
    mate.caja(0.92, 0.72, 0.03, -11.2 + p * 1.08, 0.46, 15.12, { color: GRISCLARO });
    metal.caja(0.3, 0.03, 0.03, -11.2 + p * 1.08, 0.76, 15.09, { color: NEGRO });
  }
  metal.caja(0.66, 0.52, 0.54, -10.6, 1.24, 15.52, { color: '#c7ccd4' }); // cafetera
  metal.caja(0.4, 0.16, 0.3, -10.6, 1.16, 15.28, { color: NEGRO });
  luz.caja(0.2, 0.07, 0.03, -10.6, 1.42, 15.24, { color: '#7dd3fc' });
  mate.cil(0.05, 0.042, 0.09, -10.6, 1.01, 15.28, { color: BLANCO, seg: 12 });
  metal.caja(0.78, 1.86, 0.62, -5.75, 0.95, 15.55, { color: '#c7ccd4', uv: [1, 3] }); // nevera
  metal.caja(0.03, 1.7, 0.03, -5.75, 0.98, 15.22, { color: GRIS });
  sombraContacto(-8.5, 15.5, 3.4, 0.55);
  col(-8.5, 15.5, 3.3, 0.45, 1.1); col(-5.75, 15.55, 0.45, 0.4, 1.9);
  for (const [x, z] of [[-10, 7.2], [-7, 7.2]]) {
    mate.cil(0.55, 0.55, 0.05, x, 0.74, z, { color: BLANCO, seg: 24 });
    metal.cil(0.04, 0.04, 0.72, x, 0.37, z, { color: NEGRO });
    metal.cil(0.3, 0.34, 0.04, x, 0.03, z, { color: NEGRO, seg: 20 });
    silla(x, z - 1.05, Math.PI); silla(x, z + 1.05, 0);
    col(x, z, 0.58, 0.58); col(x, z - 1.05, 0.36, 0.36, 1.5); col(x, z + 1.05, 0.36, 0.36, 1.5);
  }

  // ----- sala de diseñadores: 6 mesas de dibujo y pizarras de diseño -----
  {
    const tableroDiseno = (titulo, modo, pelo, ropa) => {
      const [c, x] = lienzo(768, 512);
      x.fillStyle = '#fffdf4'; x.fillRect(0, 0, 768, 512);
      x.fillStyle = '#1c1c1e'; x.fillRect(0, 0, 768, 64);
      x.fillStyle = '#fbcfe8'; x.font = '800 34px system-ui,sans-serif'; x.fillText(titulo, 28, 44);
      if (modo === 'retratos') {
        for (let i = 0; i < 4; i++) {
          const cx = 112 + i * 182, colPelo = pelo[i % pelo.length], colRopa = ropa[i % ropa.length];
          x.fillStyle = '#f2c79b'; x.beginPath(); x.ellipse(cx, 218, 52, 64, 0, 0, 7); x.fill();
          x.fillStyle = colPelo;
          for (let p = 0; p < 7; p++) { const a = Math.PI + p * Math.PI / 6;
            x.beginPath(); x.moveTo(cx + Math.cos(a) * 48, 196 + Math.sin(a) * 34);
            x.lineTo(cx + Math.cos(a) * 82, 196 + Math.sin(a) * 92 - 26);
            x.lineTo(cx + Math.cos(a + .42) * 48, 196 + Math.sin(a + .42) * 34); x.closePath(); x.fill(); }
          x.fillStyle = '#262038';
          for (const dx of [-22, 22]) { x.beginPath(); x.ellipse(cx + dx, 224, 8, 15, 0, 0, 7); x.fill(); }
          x.fillStyle = '#fff'; for (const dx of [-19, 25]) { x.beginPath(); x.arc(cx + dx, 218, 3.4, 0, 7); x.fill(); }
          x.strokeStyle = '#9a3412'; x.lineWidth = 4; x.beginPath(); x.arc(cx, 254, 15, .25, Math.PI - .25); x.stroke();
          x.fillStyle = colRopa; redondeado(x, cx - 58, 292, 116, 118, 26); x.fill();
          x.fillStyle = '#475569'; x.font = '700 19px system-ui,sans-serif'; x.textAlign = 'center';
          x.fillText(['silueta', 'pelo', 'cara', 'ropa'][i], cx, 452); x.textAlign = 'left';
        }
      } else if (modo === 'paletas') {
        const grupos = [['#f97316', '#1d4ed8', '#facc15', '#111827'], ['#f472b6', '#7c3aed', '#22d3ee', '#fef3c7'],
          ['#16a34a', '#78350f', '#f8fafc', '#dc2626'], ['#0f766e', '#f59e0b', '#312e5f', '#fbcfe8']];
        grupos.forEach((g, f) => g.forEach((col, i) => {
          x.fillStyle = col; redondeado(x, 52 + i * 174, 104 + f * 96, 142, 66, 14); x.fill();
          x.fillStyle = 'rgba(255,255,255,.9)'; x.font = '700 19px ui-monospace,monospace';
          x.fillText(col.toUpperCase(), 66 + i * 174, 144 + f * 96);
        }));
      } else {
        for (let i = 0; i < 6; i++) {
          const cx = 86 + (i % 3) * 248, cy = 150 + Math.floor(i / 3) * 196;
          x.strokeStyle = '#94a3b8'; x.lineWidth = 3; redondeado(x, cx - 62, cy - 66, 124, 150, 14); x.stroke();
          x.fillStyle = pelo[i % pelo.length]; x.beginPath(); x.arc(cx, cy - 28, 30, Math.PI, 0); x.fill();
          x.fillStyle = '#f2c79b'; x.beginPath(); x.ellipse(cx, cy - 18, 27, 33, 0, 0, 7); x.fill();
          x.fillStyle = ropa[i % ropa.length]; redondeado(x, cx - 34, cy + 18, 68, 58, 16); x.fill();
        }
        x.fillStyle = '#be185d'; x.font = '800 25px system-ui,sans-serif';
        x.fillText('pose · expresión · accesorio · antes/después', 118, 486);
      }
      return textura(c);
    };
    const pizarraD = (tex, x, z, ry, w = 3.1) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 2 / 3),
        new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
      m.position.set(x, 1.82, z); m.rotation.y = ry; scene.add(m);
      const nx = Math.sin(ry), nz = Math.cos(ry);
      mate.caja(w + 0.16, w * 2 / 3 + 0.16, 0.06, x - nx * 0.045, 1.82, z - nz * 0.045, { color: NEGRO, ry });
      luz.caja(w + 0.1, 0.035, 0.03, x + nx * 0.02, 1.82 + w / 3 + 0.1, z + nz * 0.02, { color: '#f472b6', ry });
    };
    pizarraD(tableroDiseno('RETRATOS · PERSONAJES', 'retratos',
      ['#111827', '#facc15', '#7c2d12', '#f97316'], ['#f97316', '#111827', '#dc2626', '#f8fafc']), 23.84, -7.1, -Math.PI / 2, 3.6);
    pizarraD(tableroDiseno('PALETAS', 'paletas', [], []), 10.8, -15.84, 0, 3.2);
    pizarraD(tableroDiseno('REFERENCIAS', 'refs',
      ['#111827', '#facc15', '#ec4899', '#16a34a', '#f97316', '#e5e7eb'],
      ['#f97316', '#111827', '#7c3aed', '#f8fafc', '#dc2626', '#312e5f']), 16.2, -15.84, 0, 3.2);
    pizarraD(tableroDiseno('ANTES / DESPUÉS', 'retratos',
      ['#e5e7eb', '#16a34a', '#111827', '#7c3aed'], ['#312e5f', '#f8fafc', '#7c2d5e', '#0f766e']), 16.2, -1.86, Math.PI, 3.4);
    const puestos = [];
    for (const z of [-9.9, -6.8, -3.7]) for (const x of [11, 16]) puestos.push([x, z]);
    puestos.forEach(([x, z], i) => {
      const acento = PALETA[(i * 3 + 1) % PALETA.length];
      mate.caja(2.15, 0.07, 1.02, x, 0.77, z, { color: BLANCO, uv: [2.2, 1] });
      mate.caja(2.15, 0.035, 1.02, x, 0.715, z, { color: NEGRO });
      for (const dx of [-0.98, 0.98]) metal.caja(0.07, 0.74, 0.9, x + dx, 0.37, z, { color: NEGRO });
      mate.caja(1.05, 0.035, 0.72, x - 0.32, 0.86, z + 0.08, { color: BLANCO, rx: -0.22 }); // hoja inclinada
      mate.caja(0.62, 0.025, 0.44, x + 0.58, 0.83, z + 0.16, { color: NEGRO, rx: -0.16 }); // tableta
      luz.caja(0.54, 0.012, 0.36, x + 0.58, 0.85, z + 0.16, { color: acento, rx: -0.16 });
      metal.cil(0.014, 0.014, 0.34, x + 0.86, 0.86, z + 0.02, { color: BLANCO, rz: 1.25, rx: 0.4, seg: 8 }); // lápiz
      mate.caja(0.92, 0.56, 0.045, x + 0.42, 1.24, z - 0.38, { color: NEGRO }); // monitor
      luz.caja(0.82, 0.46, 0.015, x + 0.42, 1.24, z - 0.35, { color: acento });
      metal.caja(0.07, 0.42, 0.07, x + 0.42, 0.98, z - 0.42, { color: GRIS });
      for (let s = 0; s < 6; s++) mate.cil(0.055, 0.055, 0.025, x - 0.82 + s * 0.14, 0.825, z - 0.34,
        { color: PALETA[(i + s * 2) % PALETA.length], seg: 12 }); // muestras de color
      silla(x, z + 0.98, 0);
      sombraContacto(x, z, 1.2, 0.65); col(x, z, 1.1, 0.55); col(x, z + 0.98, 0.36, 0.36, 1.5);
    });
  }

  // ----- sala musical: solo instrumentos y mesa de mezcla -----
  {
    const ACENTO = '#c084fc';
    // piano vertical contra la pared norte + banqueta
    mate.caja(1.58, 1.3, 0.62, 8.6, 0.72, 2.3, { color: NEGRO, uv: [2, 2] });
    mate.caja(1.66, 0.06, 0.7, 8.6, 1.4, 2.3, { color: BLANCO, uv: [2, 1] });
    mate.caja(1.34, 0.52, 0.04, 8.6, 1.08, 2.63, { color: BLANCO, uv: [2, 1] });
    mate.caja(1.46, 0.1, 0.36, 8.6, 0.74, 2.72, { color: NEGRO });
    mate.caja(1.32, 0.035, 0.24, 8.6, 0.8, 2.74, { color: BLANCO });
    for (let i = 0; i < 22; i++) if (i % 7 !== 2 && i % 7 !== 6)
      mate.caja(0.032, 0.045, 0.14, 8.02 + i * 0.055, 0.83, 2.68, { color: NEGRO });
    mate.caja(0.62, 0.44, 0.02, 8.6, 1.16, 2.67, { color: BLANCO, rx: -0.16 }); // partitura
    for (const dx of [-0.14, 0, 0.14]) metal.caja(0.07, 0.03, 0.16, 8.6 + dx, 0.09, 2.66, { color: GRIS });
    tela.caja(0.95, 0.1, 0.34, 8.6, 0.5, 3.26, { color: NEGRO, uv: [3, 1] });
    for (const dx of [-0.4, 0.4]) for (const dz of [-0.11, 0.11])
      metal.cil(0.025, 0.025, 0.46, 8.6 + dx, 0.23, 3.26 + dz, { color: GRIS, seg: 8 });
    sombraContacto(8.6, 2.55, 0.95, 0.62);
    col(8.6, 2.45, 0.86, 0.52, 1.45); col(8.6, 3.26, 0.52, 0.22);
    // batería en la esquina noreste
    const tambor = (x, y, z, r, h, cuerpo) => {
      mate.cil(r, r, h, x, y, z, { color: cuerpo, seg: 24, uv: [4, 1] });
      mate.cil(r * 0.96, r * 0.96, 0.025, x, y + h / 2, z, { color: BLANCO, seg: 24 });
      metal.add(new THREE.TorusGeometry(r, 0.018, 6, 24), x, y + h / 2, z, { color: GRIS, rx: Math.PI / 2 });
    };
    const pie = (x, z, alto) => {
      metal.cil(0.02, 0.02, alto, x, alto / 2, z, { color: GRIS, seg: 8 });
      for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2 + 0.5;
        metal.caja(0.34, 0.025, 0.025, x + Math.cos(a) * 0.14, 0.05, z + Math.sin(a) * 0.14, { color: NEGRO, ry: -a }); }
    };
    mate.cil(0.43, 0.43, 0.46, 17.72, 0.45, 3.6, { color: NEGRO, rz: Math.PI / 2, seg: 28, uv: [5, 2] }); // bombo
    mate.cil(0.39, 0.39, 0.03, 17.48, 0.45, 3.6, { color: BLANCO, rz: Math.PI / 2, seg: 28 });
    luz.add(new THREE.TorusGeometry(0.3, 0.02, 6, 28), 17.46, 0.45, 3.6, { color: ACENTO, ry: Math.PI / 2 });
    tambor(17.55, 0.92, 3.22, 0.19, 0.3, BLANCO);
    tambor(17.55, 0.92, 3.98, 0.21, 0.32, NEGRO);
    tambor(17.95, 0.56, 4.48, 0.27, 0.52, BLANCO);
    pie(17.12, 2.88, 0.58); tambor(17.12, 0.66, 2.88, 0.24, 0.16, NEGRO); // caja
    pie(17.02, 4.38, 0.92);
    metal.cil(0.2, 0.21, 0.02, 17.02, 0.94, 4.38, { color: GRIS, seg: 24 }); // charles
    metal.cil(0.21, 0.2, 0.02, 17.02, 0.98, 4.38, { color: GRISCLARO, seg: 24 });
    const platillo = (x, y, z, r, rx, rz) => {
      pie(x, z, y - 0.04);
      metal.cil(r * 0.55, r, 0.035, x, y, z, { color: GRISCLARO, rx, rz, seg: 28 });
      metal.esf(r * 0.3, x, y + 0.03, z, { color: GRIS, seg: 14, sy: 0.45 });
    };
    platillo(17.95, 1.5, 2.72, 0.36, 0.16, 0.1);
    platillo(18.15, 1.28, 4.65, 0.4, -0.12, 0.14);
    tela.cil(0.21, 0.21, 0.09, 18.42, 0.62, 3.6, { color: NEGRO, seg: 20, uv: [3, 1] }); // taburete
    pie(18.42, 3.6, 0.58);
    sombraContacto(17.6, 3.65, 1.05, 1.15);
    col(17.6, 3.65, 0.98, 1.1, 1.55);
    // guitarras en la pared este
    const guitarra = (z, cuerpo, detalle) => {
      mate.esf(0.3, 23.87, 1.02, z, { color: cuerpo, seg: 18, segY: 14, sx: 0.24, sy: 1.12, sz: 0.98 });
      mate.esf(0.23, 23.87, 1.4, z, { color: cuerpo, seg: 16, segY: 12, sx: 0.24, sy: 1.05, sz: 0.92 });
      mate.cil(0.085, 0.085, 0.03, 23.79, 1.3, z, { color: NEGRO, rz: Math.PI / 2, seg: 18 });
      mate.caja(0.05, 0.82, 0.085, 23.87, 1.95, z, { color: detalle });
      mate.caja(0.055, 0.2, 0.11, 23.87, 2.44, z, { color: NEGRO });
      mate.caja(0.03, 0.05, 0.2, 23.78, 0.98, z, { color: NEGRO });
      luz.caja(0.012, 1.28, 0.012, 23.77, 1.68, z, { color: BLANCO });
    };
    guitarra(6.2, BLANCO, NEGRO); guitarra(7.5, NEGRO, BLANCO); guitarra(8.8, GRIS, NEGRO);
    col(23.82, 7.5, 0.2, 1.7, 2.55);
    // mesa de mezcla al sur con monitores y pantalla
    mate.caja(2.7, 0.08, 0.88, 15.8, 0.78, 15.4, { color: BLANCO, uv: [3, 1] });
    for (const dx of [-1.24, 1.24]) mate.caja(0.08, 0.74, 0.78, 15.8 + dx, 0.37, 15.4, { color: NEGRO });
    mate.caja(2.34, 0.07, 0.58, 15.8, 0.87, 15.38, { color: NEGRO, rx: -0.14 });
    for (let canal = 0; canal < 12; canal++) {
      const fx = 14.82 + canal * 0.178;
      luz.caja(0.016, 0.012, 0.3, fx, 0.915, 15.34, { color: GRIS, rx: -0.14 });
      mate.caja(0.07, 0.035, 0.045, fx, 0.93, 15.28 + (canal % 4) * 0.045, { color: BLANCO, rx: -0.14 });
      for (let k = 0; k < 3; k++) mate.cil(0.026, 0.026, 0.03, fx, 0.925 + k * 0.012, 15.54,
        { color: k === 1 ? ACENTO : BLANCO, seg: 10 });
      luz.caja(0.05, 0.012, 0.03, fx, 0.905, 15.15, { color: canal % 3 ? '#34d399' : ACENTO, rx: -0.14 });
    }
    mate.caja(0.98, 0.6, 0.045, 15.8, 1.34, 15.64, { color: NEGRO });
    luz.caja(0.88, 0.5, 0.015, 15.8, 1.34, 15.61, { color: '#171321' });
    for (let i = 0; i < 16; i++) { const alto = 0.08 + Math.abs(Math.sin(i * 1.7)) * 0.3;
      luz.caja(0.032, alto, 0.012, 15.45 + i * 0.047, 1.34, 15.595, { color: i % 4 ? ACENTO : BLANCO }); }
    metal.caja(0.07, 0.34, 0.07, 15.8, 0.97, 15.66, { color: GRIS });
    const monitor = (x) => {
      mate.caja(0.36, 0.54, 0.36, x, 1.1, 15.56, { color: NEGRO, uv: [1, 2] });
      mate.cil(0.115, 0.115, 0.03, x, 1.0, 15.37, { color: BLANCO, rx: Math.PI / 2, seg: 20 });
      mate.cil(0.05, 0.05, 0.035, x, 1.0, 15.36, { color: NEGRO, rx: Math.PI / 2, seg: 14 });
      mate.cil(0.04, 0.04, 0.03, x, 1.28, 15.37, { color: GRIS, rx: Math.PI / 2, seg: 14 });
      luz.esf(0.018, x + 0.12, 0.88, 15.37, { color: ACENTO, seg: 8 });
    };
    monitor(14.62); monitor(16.98);
    silla(16.65, 14.45, Math.PI);
    sombraContacto(15.8, 15.4, 1.5, 0.6);
    col(15.8, 15.4, 1.4, 0.5, 1.65); col(16.65, 14.45, 0.36, 0.36, 1.5);
    // micrófono con antipop en el centro de la sala
    metal.cil(0.24, 0.27, 0.04, 10.2, 0.03, 7.4, { color: NEGRO, seg: 20 });
    metal.cil(0.022, 0.022, 1.5, 10.2, 0.78, 7.4, { color: GRIS, seg: 10 });
    metal.cil(0.018, 0.018, 0.78, 10.52, 1.62, 7.4, { color: GRIS, rz: 1.25, seg: 8 });
    mate.cil(0.055, 0.065, 0.24, 10.85, 1.52, 7.4, { color: NEGRO, rz: 0.5, seg: 16 });
    mate.esf(0.07, 10.92, 1.62, 7.4, { color: GRIS, seg: 14, sy: 1.15 });
    metal.add(new THREE.TorusGeometry(0.17, 0.016, 6, 24), 11.18, 1.56, 7.4, { color: NEGRO, ry: Math.PI / 2 });
    tela.cil(0.165, 0.165, 0.012, 11.18, 1.56, 7.4, { color: '#2a2a2c', rz: Math.PI / 2, seg: 24, uv: [3, 3] });
    sombraContacto(10.2, 7.4, 0.38, 0.38);
    col(10.2, 7.4, 0.3, 0.3, 1.65);
    // teclado en atril (oeste) + amplificadores (suroeste)
    mate.caja(0.44, 0.09, 1.38, 6.82, 0.94, 5.5, { color: NEGRO });
    mate.caja(0.22, 0.03, 1.22, 6.94, 0.995, 5.5, { color: BLANCO });
    for (let i = 0; i < 18; i++) if (i % 7 !== 2 && i % 7 !== 6)
      mate.caja(0.12, 0.04, 0.034, 6.9, 1.02, 4.96 + i * 0.062, { color: NEGRO });
    for (const dz of [-0.48, 0.48]) for (const giro of [-0.5, 0.5])
      metal.caja(0.05, 1.05, 0.05, 6.82, 0.46, 5.5 + dz, { color: GRIS, rx: giro });
    sombraContacto(6.82, 5.5, 0.42, 0.82);
    col(6.82, 5.5, 0.34, 0.76, 1.05);
    const ampli = (y) => {
      mate.caja(0.52, 0.58, 0.78, 6.92, y, 11.6, { color: NEGRO, uv: [2, 2] });
      mate.caja(0.04, 0.46, 0.66, 7.19, y, 11.6, { color: GRIS, uv: [2, 2] });
      mate.cil(0.17, 0.17, 0.03, 7.2, y - 0.02, 11.6, { color: NEGRO, rz: Math.PI / 2, seg: 22 });
      mate.cil(0.07, 0.07, 0.035, 7.2, y - 0.02, 11.6, { color: BLANCO, rz: Math.PI / 2, seg: 16 });
      luz.esf(0.02, 7.2, y + 0.22, 11.34, { color: ACENTO, seg: 8 });
    };
    ampli(0.32); ampli(0.93);
    sombraContacto(6.92, 11.6, 0.45, 0.55);
    col(6.92, 11.6, 0.36, 0.46, 1.25);
  }


  scene.add(mate.construir(matMate, sombras));
  scene.add(madera.construir(matMadera, sombras));
  scene.add(tela.construir(matTela, sombras));
  scene.add(plano.construir(matPlano, sombras));
  const mallaHojas = hojas.construir(matHoja, sombras); scene.add(mallaHojas);
  scene.add(metal.construir(matMetal, sombras));
  scene.add(luz.construir(matLuz, false));
  const mallaCristal = cristal.construir(matCristal, false); mallaCristal.renderOrder = 2; scene.add(mallaCristal);
  const mallaContacto = contacto.construir(matContacto, false); mallaContacto.renderOrder = 1; scene.add(mallaContacto);
  const mallaHaz = haz.construir(matHaz, false); mallaHaz.renderOrder = 3; scene.add(mallaHaz);
  // Grado, viñeta, bloom y SMAA: pase final en post.js.

  // El procedural solo se muestra si falla el modelo real. Así no se ve un
  // personaje de una forma mientras carga y luego otro al sustituirlo.
  let destruido = false;
  // Los GLB son los modelos normales. Construir además 17 cuerpos
  // procedurales ocultos bloqueaba el hilo principal durante el arranque;
  // crea ese respaldo solo si fallan tanto GLB como VRM.
  function asegurarProcedural(obj) {
    if (!obj.esAgente || obj.proceduralConstruido) return;
    obj.proceduralConstruido = true;
    const matVC = materialAnime();
    obj.cuerpo.add(torsoAnime(obj.def).construir(matVC, sombras));
    obj.cabeza.add(cabezaAnime(obj.def).construir(matVC, sombras));
    obj.brazoL.add(brazoAnime(obj.def, -1).construir(matVC, sombras));
    obj.brazoR.add(brazoAnime(obj.def, 1).construir(matVC, sombras));
    obj.piernaL.add(piernaAnime(obj.def, -1, 0.6).construir(matVC, false));
    obj.piernaR.add(piernaAnime(obj.def, 1, 0.6).construir(matVC, false));
  }
  function instalarVRM(obj, def, ocultarMientrasCarga = false, modeloAvatar = null) {
    if (ocultarMientrasCarga) {
      obj.proc.visible = false;
      if (obj.insignia) obj.insignia.visible = false;
    }
    crearVRM(def, { sombras, movil: esTactil, modeloAvatar }).then(vrm => {
      if (obj.cancelado || destruido) { vrm.dispose(); return; }
      obj.vrm = vrm;
      obj.grupo.add(vrm.grupo);
      if (obj.accionPendiente && vrm.atacar) {
        obj.accionPendiente = false;
        if (vrm.atacar()) obj.atacandoHasta = performance.now() + 2200;
      }
      obj.proc.visible = false;
      if (obj.insignia) obj.insignia.visible = false;
    }).catch(() => {
      if (ocultarMientrasCarga && !obj.cancelado && !destruido) {
        asegurarProcedural(obj);
        obj.proc.visible = true;
        if (obj.insignia) obj.insignia.visible = true;
      }
    });
  }
  const draco = new DRACOLoader(); draco.setDecoderPath('./lib/three/draco/');
  const gltfAgentes = new GLTFLoader(); gltfAgentes.setDRACOLoader(draco);
  const gltfAgentesCache = new Map();
  function cargarGltfAgente(ruta) {
    let solicitud = gltfAgentesCache.get(ruta);
    if (!solicitud) {
      solicitud = new Promise((resolve, reject) => gltfAgentes.load(ruta, resolve, undefined, reject));
      gltfAgentesCache.set(ruta, solicitud);
      solicitud.catch(() => {
        if (gltfAgentesCache.get(ruta) === solicitud) gltfAgentesCache.delete(ruta);
      });
    }
    return solicitud;
  }

  // ----- modo construcción: catálogo 3D, movimiento directo y guardado local -----
  const OBJETOS_GUARDADOS = 'oficina-zeta-construccion-v1';
  const catalogoConstruccion = new Map(CATALOGO_CONSTRUCCION.map(item => [item.id, item]));
  const objetosConstruidos = [];
  let modoConstruccion = false, tipoConstruccion = null, objetoConstruccion = null;
  let previsualizacionConstruccion = null, generacionPreview = 0, mueblePulsado = null;
  let desplazandoMueble = false, offsetMueble = { x: 0, z: 0 }, cajaSeleccion = null;
  let secuenciaObjeto = 0;
  const estadoConstruccion = () => ({
    activo: modoConstruccion, itemId: tipoConstruccion?.id || null,
    objetoId: objetoConstruccion?.id || null, cantidad: objetosConstruidos.length,
  });
  const avisarConstruccion = () => { try { onConstruccionCambio?.(estadoConstruccion()); } catch {} };
  function guardarConstruccion() {
    try {
      localStorage.setItem(OBJETOS_GUARDADOS, JSON.stringify(objetosConstruidos.map(obj => ({
        id: obj.id, itemId: obj.itemId, x: obj.x, z: obj.z, yaw: obj.yaw,
      }))));
    } catch { /* el modo sigue funcionando aunque el navegador no permita guardar */ }
  }
  function liberarVisual(root) {
    if (!root) return;
    const geometries = new Set(), materials = new Set();
    root.traverse(obj => {
      if (obj.geometry) geometries.add(obj.geometry);
      for (const mat of Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []) materials.add(mat);
    });
    geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose());
  }
  function cajaObjeto(parent, w, h, d, x, y, z, color, fantasma, roughness = 0.74) {
    const material = new THREE.MeshStandardMaterial({ color, roughness, transparent: fantasma, opacity: fantasma ? 0.52 : 1, depthWrite: !fantasma });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z); mesh.castShadow = sombras && !fantasma; mesh.receiveShadow = sombras;
    parent.add(mesh); return mesh;
  }
  function cilindroObjeto(parent, r1, r2, h, x, y, z, color, fantasma) {
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.48, metalness: color === '#292a31' ? 0.55 : 0, transparent: fantasma, opacity: fantasma ? 0.52 : 1, depthWrite: !fantasma });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, 14), material);
    mesh.position.set(x, y, z); mesh.castShadow = sombras && !fantasma; mesh.receiveShadow = sombras;
    parent.add(mesh); return mesh;
  }
  function fabricarMueble(id, fantasma = false) {
    const root = new THREE.Group();
    const tela = fantasma ? '#90a5ef' : '#596bb4';
    const telaClara = fantasma ? '#b7c8ff' : '#7888ce';
    const maderaMueble = fantasma ? '#c4b5fd' : '#8b6348';
    if (id === 'sofa' || id === 'butaca') {
      const escala = id === 'butaca' ? 0.58 : 1;
      const ancho = 2.0 * escala, fondo = 0.86 * escala;
      for (const dx of [-ancho * 0.42, ancho * 0.42]) for (const dz of [-fondo * 0.36, fondo * 0.36])
        cilindroObjeto(root, 0.045 * escala, 0.055 * escala, 0.28 * escala, dx, 0.14 * escala, dz, maderaMueble, fantasma);
      cajaObjeto(root, ancho, 0.34 * escala, fondo, 0, 0.42 * escala, 0, tela, fantasma);
      cajaObjeto(root, ancho * 0.9, 0.18 * escala, fondo * 0.7, 0, 0.66 * escala, 0.04 * escala, telaClara, fantasma);
      cajaObjeto(root, ancho, 0.72 * escala, 0.2 * escala, 0, 0.83 * escala, -fondo * 0.39, tela, fantasma);
      for (const dx of [-1, 1]) {
        cajaObjeto(root, 0.22 * escala, 0.62 * escala, fondo, dx * ancho * 0.52, 0.63 * escala, 0, tela, fantasma);
        cajaObjeto(root, 0.035 * escala, 0.38 * escala, 0.025 * escala, dx * ancho * 0.52, 0.8 * escala, 0, telaClara, fantasma);
      }
      if (id === 'sofa') for (const dx of [-0.48, 0.48])
        cajaObjeto(root, 0.75, 0.13, 0.56, dx, 0.78, 0.02, telaClara, fantasma);
    } else if (id === 'mesa-centro') {
      cajaObjeto(root, 1.15, 0.12, 0.68, 0, 0.48, 0, fantasma ? '#d3c4ff' : '#b88759', fantasma, 0.42);
      for (const x of [-0.45, 0.45]) for (const z of [-0.24, 0.24])
        cajaObjeto(root, 0.07, 0.43, 0.07, x, 0.23, z, maderaMueble, fantasma);
    } else if (id === 'lampara') {
      cilindroObjeto(root, 0.2, 0.24, 0.08, 0, 0.04, 0, fantasma ? '#fbbf24' : '#292a31', fantasma);
      cilindroObjeto(root, 0.025, 0.025, 1.42, 0, 0.78, 0, fantasma ? '#fde68a' : '#41434c', fantasma);
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.34, 24, 1, true),
        new THREE.MeshStandardMaterial({ color: fantasma ? '#fef3c7' : '#f6d794', side: THREE.DoubleSide, roughness: 0.48, transparent: fantasma, opacity: fantasma ? 0.52 : 1, depthWrite: !fantasma }));
      shade.position.y = 1.58; root.add(shade);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), new THREE.MeshBasicMaterial({ color: '#ffe9a8', transparent: fantasma, opacity: fantasma ? 0.52 : 1 }));
      bulb.position.y = 1.42; root.add(bulb);
    } else if (id === 'maceta') {
      cilindroObjeto(root, 0.26, 0.2, 0.42, 0, 0.21, 0, fantasma ? '#d9b8a2' : '#986e53', fantasma);
      cilindroObjeto(root, 0.22, 0.22, 0.05, 0, 0.44, 0, fantasma ? '#806c5d' : '#594537', fantasma);
      const verde1 = fantasma ? '#6ee7b7' : '#3f8968', verde2 = fantasma ? '#a7f3d0' : '#6da479';
      for (let i = 0; i < 7; i++) {
        const a = i / 7 * Math.PI * 2, largo = 0.42 + (i % 3) * 0.1;
        const hoja = new THREE.Mesh(new THREE.ConeGeometry(0.1 + (i % 2) * 0.035, largo, 8),
          new THREE.MeshStandardMaterial({ color: i % 2 ? verde1 : verde2, roughness: 0.84, transparent: fantasma, opacity: fantasma ? 0.52 : 1, depthWrite: !fantasma }));
        hoja.position.set(Math.cos(a) * 0.16, 0.56 + largo * 0.36, Math.sin(a) * 0.16);
        hoja.rotation.z = Math.cos(a) * 0.45; hoja.rotation.x = Math.sin(a) * 0.45; root.add(hoja);
      }
      cilindroObjeto(root, 0.075, 0.1, 0.64, 0, 0.76, 0, verde2, fantasma);
    } else if (id === 'banco') {
      cajaObjeto(root, 1.45, 0.12, 0.62, 0, 0.49, 0, fantasma ? '#c4b5fd' : '#a77c52', fantasma);
      cajaObjeto(root, 1.45, 0.54, 0.12, 0, 0.78, -0.25, fantasma ? '#c4b5fd' : '#a77c52', fantasma);
      for (const x of [-0.58, 0.58]) cajaObjeto(root, 0.06, 0.46, 0.52, x, 0.23, 0, fantasma ? '#9ca3af' : '#292a31', fantasma);
    }
    return root;
  }
  async function fabricarObjetoVisual(def, fantasma = false) {
    if (!def.modelo) return fabricarMueble(def.id, fantasma);
    const gltf = await cargarGltfAgente(def.modelo);
    const root = new THREE.Group();
    const modelo = clonarEsqueleto(gltf.scene);
    const bounds = new THREE.Box3().setFromObject(modelo);
    const altoOriginal = Math.max(0.001, bounds.max.y - bounds.min.y);
    const escala = (def.alto || 1.72) / altoOriginal;
    modelo.scale.setScalar(escala);
    modelo.position.y = -bounds.min.y * escala;
    if (!def.modelo.includes('/models/agents/pbr/')) modelo.rotation.y = Math.PI;
    modelo.traverse(obj => {
      if (!obj.isMesh) return;
      obj.castShadow = sombras && !fantasma; obj.receiveShadow = sombras;
      obj.material = (Array.isArray(obj.material) ? obj.material : [obj.material]).map(original => {
        const material = original.clone();
        if (fantasma) { material.transparent = true; material.opacity = 0.5; material.depthWrite = false; material.needsUpdate = true; }
        return material;
      });
      if (obj.material.length === 1) obj.material = obj.material[0];
    });
    root.add(modelo);
    return root;
  }
  function actualizarColisionObjeto(obj) {
    const ancho = obj.def.ancho || 0.62, fondo = obj.def.fondo || 0.62;
    const cuarto = Math.round(obj.yaw / (Math.PI / 2));
    const cambiaEjes = Math.abs(cuarto % 2) === 1;
    const hw = (cambiaEjes ? fondo : ancho) / 2, hd = (cambiaEjes ? ancho : fondo) / 2;
    if (!obj.colision) { obj.colision = { x0: 0, x1: 0, z0: 0, z1: 0, altura: obj.def.alto || 1.8, objetoId: obj.id }; colisiones.push(obj.colision); }
    Object.assign(obj.colision, { x0: obj.x - hw, x1: obj.x + hw, z0: obj.z - hd, z1: obj.z + hd, altura: obj.def.alto || 1.8 });
  }
  function moverObjeto(obj, x, z, guardar = false) {
    obj.x = x; obj.z = z; obj.root.position.set(x, 0, z);
    actualizarColisionObjeto(obj); cajaSeleccion?.update();
    if (guardar) guardarConstruccion();
  }
  function dibujarSeleccion(obj) {
    objetoConstruccion = obj || null;
    if (cajaSeleccion) { scene.remove(cajaSeleccion); cajaSeleccion.geometry.dispose(); cajaSeleccion.material.dispose(); cajaSeleccion = null; }
    if (obj) { cajaSeleccion = new THREE.BoxHelper(obj.root, '#22d3ee'); scene.add(cajaSeleccion); }
    avisarConstruccion();
  }
  function quitarPreview() {
    generacionPreview++;
    if (!previsualizacionConstruccion) return;
    scene.remove(previsualizacionConstruccion); liberarVisual(previsualizacionConstruccion); previsualizacionConstruccion = null;
  }
  function prepararPreview(def) {
    quitarPreview();
    if (!def) return;
    const generacion = generacionPreview;
    fabricarObjetoVisual(def, true).then(root => {
      if (destruido || generacion !== generacionPreview || !modoConstruccion || tipoConstruccion?.id !== def.id) { liberarVisual(root); return; }
      previsualizacionConstruccion = root; root.visible = false; scene.add(root);
    }).catch(error => console.warn('[construcción] modelo no disponible:', def.nombre, error));
  }
  function validarPosicionConstruccion(x, z) {
    const sx = Math.round(x * 4) / 4, sz = Math.round(z * 4) / 4;
    const oficina = sx >= -23.4 && sx <= 23.4 && sz >= -15.25 && sz <= 15.25;
    const terraza = sx >= -23.45 && sx <= -12.55 && sz >= -27.65 && sz <= -16.35;
    return { x: sx, z: sz, valida: oficina || terraza };
  }
  function colocarObjeto(def, x, z, yaw = 0, id = null, guardar = true) {
    const registro = { id: id || `mueble-${Date.now().toString(36)}-${(++secuenciaObjeto).toString(36)}`, itemId: def.id, def, x, z, yaw, root: null, colision: null };
    return fabricarObjetoVisual(def, false).then(root => {
      if (destruido) { liberarVisual(root); return null; }
      registro.root = root; root.position.set(x, 0, z); root.rotation.y = yaw;
      root.userData.construccion = registro;
      scene.add(root); objetosConstruidos.push(registro); actualizarColisionObjeto(registro);
      if (guardar) guardarConstruccion();
      avisarConstruccion(); return registro;
    }).catch(error => { console.warn('[construcción] no se pudo colocar:', def.nombre, error); return null; });
  }
  function seleccionarTipoConstruccion(id) {
    tipoConstruccion = catalogoConstruccion.get(id) || null;
    dibujarSeleccion(null); quitarPreview(); prepararPreview(tipoConstruccion); avisarConstruccion();
  }
  function fijarModoConstruccion(activo) {
    modoConstruccion = !!activo; transicion = null; paseoAuto = false; teclas.clear();
    if (!modoConstruccion) { tipoConstruccion = null; dibujarSeleccion(null); quitarPreview(); }
    else prepararPreview(tipoConstruccion);
    avisarConstruccion(); return estadoConstruccion();
  }
  function ejecutarConstruccion(accion = {}) {
    if (accion.tipo === 'modo') return fijarModoConstruccion(accion.activo);
    if (accion.tipo === 'objeto') { if (!modoConstruccion) fijarModoConstruccion(true); seleccionarTipoConstruccion(accion.id); }
    else if (accion.tipo === 'editar') seleccionarTipoConstruccion(null);
    else if (accion.tipo === 'girar') {
      const destino = objetoConstruccion?.root || previsualizacionConstruccion;
      if (destino) {
        destino.rotation.y += Math.PI / 4 * (accion.sentido < 0 ? -1 : 1);
        if (objetoConstruccion) { objetoConstruccion.yaw = destino.rotation.y; actualizarColisionObjeto(objetoConstruccion); guardarConstruccion(); cajaSeleccion?.update(); }
      }
    } else if (accion.tipo === 'duplicar' && objetoConstruccion) {
      const punto = validarPosicionConstruccion(objetoConstruccion.x + 0.75, objetoConstruccion.z + 0.5);
      if (punto.valida) colocarObjeto(objetoConstruccion.def, punto.x, punto.z, objetoConstruccion.yaw);
    } else if (accion.tipo === 'eliminar' && objetoConstruccion) eliminarObjetoConstruccion(objetoConstruccion);
    avisarConstruccion(); return estadoConstruccion();
  }
  function eliminarObjetoConstruccion(obj) {
    if (!obj) return;
    const indice = objetosConstruidos.indexOf(obj); if (indice < 0) return;
    objetosConstruidos.splice(indice, 1); scene.remove(obj.root);
    const ci = colisiones.indexOf(obj.colision); if (ci >= 0) colisiones.splice(ci, 1);
    liberarVisual(obj.root); if (objetoConstruccion === obj) dibujarSeleccion(null);
    guardarConstruccion(); avisarConstruccion();
  }
  async function cargarConstruccionGuardada() {
    let guardados = [];
    try { guardados = JSON.parse(localStorage.getItem(OBJETOS_GUARDADOS) || '[]'); } catch { return; }
    if (!Array.isArray(guardados)) return;
    for (const item of guardados.slice(0, 100)) {
      const def = catalogoConstruccion.get(item?.itemId), pos = validarPosicionConstruccion(Number(item?.x), Number(item?.z));
      if (!def || !pos.valida) continue;
      await colocarObjeto(def, pos.x, pos.z, Number(item.yaw) || 0, String(item.id || ''), false);
      if (destruido) return;
    }
    avisarConstruccion();
  }
  cargarConstruccionGuardada();

  const colaModelosAgentes = [];
  let cargasModelosAgentes = 0;
  const maxCargasModelosAgentes = modoLigero ? 2 : 4;
  function instalarModeloAgente(obj, def) {
    const ruta = modeloAgente(obj.datos.id);
    if (!ruta) { instalarVRM(obj, def, true); return; }
    colaModelosAgentes.push({ obj, def, ruta });
  }
  function procesarColaModelosAgentes() {
    while (cargasModelosAgentes < maxCargasModelosAgentes && colaModelosAgentes.length) {
      const { obj, def, ruta } = colaModelosAgentes.shift();
      if (obj.cancelado || destruido) continue;
      cargasModelosAgentes++;
      const completar = () => {
        cargasModelosAgentes--;
        procesarColaModelosAgentes();
      };
      cargarGltfAgente(ruta).then(gltf => {
        try {
          if (obj.cancelado || destruido) return;
          const modelo = clonarEsqueleto(gltf.scene);
          const caja = new THREE.Box3().setFromObject(modelo);
          const alto = Math.max(.001, caja.max.y - caja.min.y);
          const altura = 1.68 + semilla('altura-agente-' + obj.datos.id)() * 0.18;
          const escala = altura / alto;
          const anchura = 0.97 + semilla('anchura-agente-' + obj.datos.id)() * 0.06;
          modelo.scale.set(escala * anchura, escala, escala * anchura);
          // Los GLB PBR siguen el frente estándar -Z de glTF. Los modelos
          // b-MAG anteriores apuntaban a +Z y conservan el giro de compatibilidad.
          modelo.rotation.y = ruta.includes('/pbr/') ? 0 : Math.PI;
          const baseY = -caja.min.y * escala;
          modelo.position.y = baseY;
          obj.rig = new Map();
          obj.rigEuler = new THREE.Euler();
          obj.gazeDelta = new THREE.Quaternion();
          const registrarHueso = hueso => {
            if (!hueso?.isBone || obj.rig.has(hueso.name)) return;
            obj.rig.set(hueso.name, {
              bone: hueso, base: hueso.quaternion.clone(), delta: new THREE.Quaternion(), objetivo: new THREE.Quaternion(),
            });
          };
          modelo.traverse(m => {
            if (m.isMesh) { m.castShadow = sombras; m.receiveShadow = sombras; }
            registrarHueso(m);
            if (m.isSkinnedMesh) for (const hueso of m.skeleton?.bones || []) registrarHueso(hueso);
          });
          obj.modelo = modelo;
          obj.modeloBaseY = baseY;
          if (gltf.animations?.length) {
            obj.modeloMixer = new THREE.AnimationMixer(modelo);
            obj.modeloAcciones = new Map();
            for (const clip of gltf.animations) {
              const accion = obj.modeloMixer.clipAction(clip);
              accion.stop();
              obj.modeloAcciones.set(clip.name.toLowerCase(), accion);
            }
            const inicial = obj.modeloAcciones.get('work') || obj.modeloAcciones.get('idle');
            if (inicial) {
              inicial.reset(); inicial.setLoop(THREE.LoopRepeat, Infinity); inicial.fadeIn(0.35); inicial.play();
              obj.modeloClipActual = inicial;
            }
          }
          obj.grupo.add(modelo);
          obj.proc.visible = false;
          if (obj.vrm) { obj.vrm.dispose(); obj.vrm = null; }
          if (obj.insignia) obj.insignia.visible = false;
        } catch (error) {
          console.warn('No se pudo instalar el personaje ' + obj.datos.id, error);
          if (!obj.cancelado && !destruido) instalarVRM(obj, def, true);
        } finally {
          completar();
        }
      }, () => {
        instalarVRM(obj, def, true);
        completar();
      });
    }
  }
  function seleccionarClipModelo(obj, nombre, dt) {
    const siguiente = obj.modeloAcciones?.get(nombre);
    if (!siguiente || siguiente === obj.modeloClipActual) return;
    const anterior = obj.modeloClipActual;
    siguiente.reset();
    siguiente.setLoop(THREE.LoopRepeat, Infinity);
    siguiente.clampWhenFinished = false;
    siguiente.fadeIn(Math.max(0.14, Math.min(0.28, dt * 12)));
    siguiente.play();
    if (anterior) {
      anterior.timeScale = 1;
      anterior.crossFadeTo(siguiente, Math.max(0.14, Math.min(0.28, dt * 12)), true);
    }
    obj.modeloClipActual = siguiente;
  }
  const geoProxy = new THREE.BoxGeometry(0.66, 2.08, 0.66);
  const matProxy = new THREE.MeshBasicMaterial({ visible: false });

  // ----- agentes -----
  const geoAnilloAgente = new THREE.RingGeometry(0.39, 0.48, 36);
  const agentes = agentesDatos.map((datos, i) => {
    const mesa = MESAS[clamp(datos.mesa ?? i, 0, MESAS.length - 1)];
    const color = datos.color || PALETA[i % PALETA.length];
    const grupo = new THREE.Group();
    grupo.position.set(mesa.x, 0, mesa.z + 0.95);
    const proc = new THREE.Group(); grupo.add(proc); // fallback procedural
    const cuerpo = new THREE.Group(); proc.add(cuerpo);
    const def = animeDeAgente(datos, i); // personaje anime fijo por agente
    const cabeza = new THREE.Group(); cabeza.position.y = 1.46; cuerpo.add(cabeza);
    // insignia de estado en el pecho
    const insignia = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10),
      new THREE.MeshBasicMaterial({ color: COLOR_ESTADO[datos.estado] || color, toneMapped: false }));
    insignia.position.set(0.11, 1.08, -0.19); cuerpo.add(insignia);
    // anillo de estado a los pies: se lee de lejos y al caminar sigue al agente
    const anilloEstado = new THREE.Mesh(geoAnilloAgente, new THREE.MeshBasicMaterial({
      color: COLOR_ESTADO[datos.estado] || color, transparent: true, opacity: 0.75,
      depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }));
    anilloEstado.rotation.x = -Math.PI / 2; anilloEstado.position.y = 0.028; grupo.add(anilloEstado);
    // brazos con pivote en el hombro (manga + mano en una malla)
    const hacerBrazo = lado => {
      const pivote = new THREE.Group(); pivote.position.set(0.27 * lado, 1.14, 0);
      pivote.rotation.z = lado * 0.16; cuerpo.add(pivote); return pivote;
    };
    const brazoL = hacerBrazo(-1), brazoR = hacerBrazo(1);
    // piernas con pivote en la cadera (pantalón + zapato en una malla)
    const hacerPierna = lado => {
      const pivote = new THREE.Group(); pivote.position.set(0.11 * lado, 0.6, 0);
      proc.add(pivote); return pivote;
    };
    const piernaL = hacerPierna(-1), piernaR = hacerPierna(1);
    // nombre flotante + burbuja
    const nombreInfo = crearNombre(datos);
    const nombre = new THREE.Sprite(new THREE.SpriteMaterial({ map: nombreInfo.tex, transparent: true, depthWrite: false }));
    nombre.scale.set(1.24, 0.62, 1); nombre.position.y = 2.14; grupo.add(nombre);
    const [bc, bctx] = lienzo(384, 128);
    const burbujaInfo = { ctx: bctx, tex: textura(bc) };
    const burbuja = new THREE.Sprite(new THREE.SpriteMaterial({ map: burbujaInfo.tex, transparent: true, depthWrite: false, opacity: 0 }));
    burbuja.scale.set(1.55, 0.52, 1); burbuja.position.y = 2.62; burbuja.visible = false; grupo.add(burbuja);
    // caja proxy para clics: barata y estable sea procedural o VRM
    const proxy = new THREE.Mesh(geoProxy, matProxy);
    proxy.position.y = 0.92;
    proxy.userData.seleccion = { tipo: 'agente', datos };
    grupo.add(proxy); clicables.push(proxy);
    scene.add(grupo);
    const agente = {
      esAgente: true, proceduralConstruido: false,
      datos, def, mesa, grupo, cuerpo, cabeza, brazoL, brazoR, piernaL, piernaR, nombre, nombreInfo, burbuja, burbujaInfo, insignia, anilloEstado,
      fase: i * 1.7, pose: 0, // 0 sentado, 1 de pie
      estadoAnim: 'sentado', ruta: [], indiceRuta: 0, espera: 0, destinoYaw: 0,
      burbujaHasta: 0, proximaBurbuja: 3 + i * 2.3,
      velocidad: 1.42 + ((i * 37) % 25) / 100,
      celebraHasta: 0, celebracionPendiente: false,
      proc, vrm: null, cancelado: false,
    };
    return agente;
  });
  // Prioriza los puestos que quedan más cerca de la cámara inicial. Limitar
  // las decodificaciones evita que 17 GLB compitan por red, memoria y CPU.
  const [vistaX, vistaZ] = SALAS.entrada.pos;
  const ordenCargaAgentes = agentes.slice().sort((a, b) => {
    const da = (a.grupo.position.x - vistaX) ** 2 + (a.grupo.position.z - vistaZ) ** 2;
    const db = (b.grupo.position.x - vistaX) ** 2 + (b.grupo.position.z - vistaZ) ** 2;
    return da - db;
  });
  for (const agente of ordenCargaAgentes) instalarModeloAgente(agente, agente.def);
  procesarColaModelosAgentes();

  // ----- personas humanas (presencia remota) -----
  // Avatar simple y bonito en 2 draw calls (cuerpo fusionado con color por
  // vértice + sprite de nombre); el anillo de «hablando» es el tercero y solo
  // se dibuja mientras habla. Material y geometría del anillo compartidos.
  const MAX_PERSONAS = 24;
  const personasVivas = new Map(); // id -> avatar
  const matPersona = materialAnime();
  const geoAnillo = new THREE.RingGeometry(0.34, 0.44, 36);
  // Sombra de contacto radial bajo cada persona (también en móvil sin sombras).
  const geoBlob = new THREE.CircleGeometry(0.42, 24);
  const matBlob = (() => { const [c, x] = lienzo(128, 128);
    const g = x.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(26,16,10,.55)'); g.addColorStop(0.65, 'rgba(26,16,10,.28)'); g.addColorStop(1, 'rgba(26,16,10,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    return new THREE.MeshBasicMaterial({ map: textura(c), transparent: true, depthWrite: false }); })();
  const sombraBlob = () => { const b = new THREE.Mesh(geoBlob, matBlob);
    b.rotation.x = -Math.PI / 2; b.position.y = 0.02; b.renderOrder = 1; return b; };

  function crearPersona(datos) {
    const rnd = semilla('persona-' + datos.id);
    const def = animeDePersona(datos.id); // personaje anime por hash del id
    const color = def.torso;
    const grupo = new THREE.Group();
    const proc = new THREE.Group(); grupo.add(proc);
    const cuerpo = new THREE.Group(); proc.add(cuerpo);
    cuerpo.add(torsoAnime(def).construir(matPersona, sombras));
    const cabeza = new THREE.Group(); cabeza.position.y = 1.46; cuerpo.add(cabeza);
    cabeza.add(cabezaAnime(def).construir(matPersona, sombras));
    const hacerBrazo = lado => {
      const pivote = new THREE.Group(); pivote.position.set(0.27 * lado, 1.14, 0);
      pivote.add(brazoAnime(def, lado).construir(matPersona, sombras));
      pivote.rotation.z = lado * 0.14; cuerpo.add(pivote); return pivote;
    };
    const hacerPierna = lado => {
      const pivote = new THREE.Group(); pivote.position.set(0.11 * lado, 0.8, 0);
      pivote.add(piernaAnime(def, lado, 0.8).construir(matPersona, false));
      proc.add(pivote); return pivote;
    };
    const brazoL = hacerBrazo(-1), brazoR = hacerBrazo(1);
    const piernaL = hacerPierna(-1), piernaR = hacerPierna(1);
    // anillo de «hablando» a los pies (oculto si no habla)
    const anillo = new THREE.Mesh(geoAnillo, new THREE.MeshBasicMaterial({
      color: '#22c55e', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }));
    anillo.rotation.x = -Math.PI / 2; anillo.position.y = 0.03; anillo.visible = false;
    grupo.add(anillo); grupo.add(sombraBlob());
    // nombre flotante: usuario + personaje anime
    const [nc, nctx] = lienzo(320, 128);
    const nombreInfo = { c: nc, ctx: nctx, tex: textura(nc) };
    dibujarNombrePersona(nombreInfo, { ...datos, rol: def.nombre }, color);
    const nombre = new THREE.Sprite(new THREE.SpriteMaterial({ map: nombreInfo.tex, transparent: true, depthWrite: false }));
    nombre.scale.set(1.05, 0.42, 1); nombre.position.y = 2.08; grupo.add(nombre);
    grupo.position.set(datos.x, 0, datos.z);
    grupo.rotation.y = datos.yaw;
    scene.add(grupo);
    const avatar = {
      id: datos.id, def, grupo, cuerpo, cabeza, brazoL, brazoR, piernaL, piernaR, anillo, nombre, nombreInfo, color,
      destino: { x: datos.x, z: datos.z, yaw: datos.yaw },
      firma: '', hablando: false, fase: rnd() * Math.PI * 2,
      proc, vrm: null, cancelado: false,
    };
    instalarVRM(avatar, def);
    return avatar;
  }

  function quitarPersona(av) {
    av.cancelado = true; // si el VRM aún cargaba, no se instala
    if (av.vrm) av.vrm.dispose(); // solo materiales clonados; geo/texturas compartidas
    scene.remove(av.grupo);
    av.proc.traverse(o => { if (o.geometry) o.geometry.dispose(); }); // procedural propio; material compartido
    av.anillo.material.dispose(); // geometría del anillo compartida
    av.nombre.material.map.dispose();
    av.nombre.material.dispose();
  }

  // Crea/actualiza/quita avatares según la lista recibida. No se renderiza a
  // miId (eres tú) y se aceptan como máximo MAX_PERSONAS.
  function actualizarPersonas(personas, miId) {
    if (destruido) return;
    const lista = Array.isArray(personas) ? personas : [];
    const vistos = new Set();
    for (const p of lista) {
      if (!p || p.id === undefined || p.id === null || p.id === miId) continue;
      const id = String(p.id);
      if (vistos.has(id)) continue;
      if (vistos.size >= MAX_PERSONAS) break;
      vistos.add(id);
      const previo = personasVivas.get(id);
      const datos = {
        id,
        nombre: p.nombre, rol: p.rol, micro: p.micro, hablando: !!p.hablando,
        x: clamp(Number.isFinite(+p.x) ? +p.x : (previo ? previo.destino.x : 0), -23.8, 23.8),
        z: clamp(Number.isFinite(+p.z) ? +p.z : (previo ? previo.destino.z : 0), -15.8, 15.8),
        yaw: Number.isFinite(+p.yaw) ? +p.yaw : (previo ? previo.destino.yaw : 0),
      };
      const av = previo || crearPersona(datos);
      if (!previo) personasVivas.set(id, av);
      av.destino.x = datos.x; av.destino.z = datos.z; av.destino.yaw = datos.yaw;
      av.hablando = datos.hablando;
      av.anillo.visible = datos.hablando;
      const firma = [datos.nombre || '', datos.rol || '', datos.micro, datos.hablando].join('|');
      if (firma !== av.firma) { av.firma = firma; dibujarNombrePersona(av.nombreInfo, { ...datos, rol: av.def.nombre }, av.color); }
    }
    for (const [id, av] of personasVivas) {
      if (!vistos.has(id)) { quitarPersona(av); personasVivas.delete(id); }
    }
  }

  // Interpolación suave hacia el destino en cada fotograma (sin saltos):
  // factor exponencial independiente de los FPS.
  function animarPersonas(dt, t) {
    if (!personasVivas.size) return;
    const kPos = 1 - Math.exp(-dt * 7);
    const kYaw = 1 - Math.exp(-dt * 9);
    for (const av of personasVivas.values()) {
      const g = av.grupo;
      const dx = av.destino.x - g.position.x, dz = av.destino.z - g.position.z;
      g.position.x += dx * kPos;
      g.position.z += dz * kPos;
      g.rotation.y += anguloCorto(g.rotation.y, av.destino.yaw) * kYaw;
      const distancia = Math.hypot(dx, dz);
      // balanceo al caminar + respiración suave en reposo
      const caminando = clamp(distancia * 2.2, 0, 1);
      av.cuerpo.position.y = Math.abs(Math.sin(t * 8.5 + av.fase)) * 0.045 * caminando
        + Math.sin(t * 1.8 + av.fase) * 0.008;
      av.cuerpo.rotation.z = Math.sin(t * 8.5 + av.fase) * 0.035 * caminando;
      const balanceo = Math.sin(t * 8.5 + av.fase) * 0.40 * caminando;
      const celebra = av.hablando && caminando < 0.2 ? Math.sin(t * 7 + av.fase) * 0.35 : 0;
      av.brazoL.rotation.x = -balanceo - celebra * 2.2; // contralateral
      av.brazoR.rotation.x = balanceo - celebra * 2.2;
      av.piernaL.rotation.x = balanceo;
      av.piernaR.rotation.x = -balanceo;
      av.cabeza.rotation.z = celebra * 0.25;
      if (av.vrm) av.vrm.animar({
        dePie: 1, caminando, hablando: av.hablando,
        paso: Math.sin(t * 8.5 + av.fase), pasoAngulo: t * 8.5 + av.fase,
        cabezaZ: av.cabeza.rotation.z,
        t, fase: av.fase,
      }, dt);
      if (av.hablando) {
        const pulso = 1 + Math.sin(t * 6 + av.fase) * 0.13;
        av.anillo.scale.set(pulso, pulso, 1);
        av.anillo.material.opacity = 0.65 + Math.sin(t * 6 + av.fase) * 0.25;
      }
    }
  }

  // ----- jugador / cámara -----
  const jugador = { pos: new THREE.Vector3(-15.5, 1.6, 10.5), yaw: 0, pitch: -0.04, vel: new THREE.Vector3(), bob: 0, altura: 0, velY: 0, enSuelo: true };
  const saltar = () => { if (jugador.enSuelo && !transicion && !paseoAuto) { jugador.velY = 7.4; jugador.enSuelo = false; } };
  let paseoAuto = false, indicePaseo = 0, esperaPaseo = 0;
  let transicion = null; // {t, dur, dePos, aPos, deYaw, aYaw, dePitch, aPitch}
  const cercaVistaExterior = () =>
    Math.min(24.2 - Math.abs(jugador.pos.x), 16.12 - Math.abs(jugador.pos.z)) <= 5;
  const cargarVistaExterior = () => {
    if (cargaExteriorValencia || exteriorValencia || destruido) return;
    cargaExteriorValencia = crearExteriorValencia(scene, {
      renderer, isDestroyed: () => destruido, modoLigero,
    }).then(exterior => {
      if (destruido) exterior?.dispose(); else exteriorValencia = exterior;
    }).catch(error => console.warn('[ciudad 3D] no se pudo cargar Valencia:', error));
  };
  const teclas = new Set();
  const joystickVec = { x: 0, y: 0, activo: false };

  // ----- avatar propio (tercera persona, estilo MMO) -----
  // Brazos y piernas con pivote para balancearlos al andar; torso+cabeza
  // fusionados. El clic sobre su cuerpo dispara el corte de espada.
  const COLOR_PROPIO = '#e11d48';
  let nombrePropio = 'Invitado';
  const defAvatarPropio = avatarSeleccionado?.genero === 'femenino'
    ? {
        ...ANIME_PROPIO,
        nombre: 'Nova', femenino: true, altura: 1.84,
        pelo: '#9b5368', peloBrillo: '#f080a4', ojos: '#27a98a',
        torso: '#2563eb', acento: '#22d3ee', piernas: '#343846',
        calzado: '#e84f78', manga: '#2563eb', extra: 'chaqueta',
      }
    : ANIME_PROPIO;
  const avatarPropio = (() => {
    const grupo = new THREE.Group();
    const proc = new THREE.Group(); grupo.add(proc);
    const cuerpo = new THREE.Group(); proc.add(cuerpo);
    const def = defAvatarPropio;
    cuerpo.add(torsoAnime(def).construir(matPersona, sombras));
    const cabeza = new THREE.Group(); cabeza.position.y = 1.46; cuerpo.add(cabeza);
    cabeza.add(cabezaAnime(def).construir(matPersona, sombras));
    const hacerBrazo = lado => {
      const pivote = new THREE.Group(); pivote.position.set(0.27 * lado, 1.14, 0);
      pivote.add(brazoAnime(def, lado).construir(matPersona, sombras));
      pivote.rotation.z = lado * 0.14; cuerpo.add(pivote); return pivote;
    };
    const hacerPierna = lado => {
      const pivote = new THREE.Group(); pivote.position.set(0.11 * lado, 0.8, 0);
      pivote.add(piernaAnime(def, lado, 0.8).construir(matPersona, false));
      proc.add(pivote); return pivote;
    };
    const brazoL = hacerBrazo(-1), brazoR = hacerBrazo(1);
    const piernaL = hacerPierna(-1), piernaR = hacerPierna(1);
    // anillo dorado a los pies: te identifica entre los amigos
    const anillo = new THREE.Mesh(geoAnillo, new THREE.MeshBasicMaterial({
      color: '#f59e0b', transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }));
    anillo.rotation.x = -Math.PI / 2; anillo.position.y = 0.03; grupo.add(anillo); grupo.add(sombraBlob());
    // nombre de usuario flotante sobre la cabeza
    const [nc, nctx] = lienzo(320, 128);
    const nombreInfo = { c: nc, ctx: nctx, tex: textura(nc) };
    dibujarNombrePersona(nombreInfo, { nombre: nombrePropio, rol: defAvatarPropio.nombre }, COLOR_PROPIO);
    const nombre = new THREE.Sprite(new THREE.SpriteMaterial({ map: nombreInfo.tex, transparent: true, depthWrite: false }));
    nombre.scale.set(1.05, 0.42, 1); nombre.position.y = 2.30; grupo.add(nombre);
    const proxy = new THREE.Mesh(geoProxy, matProxy);
    proxy.position.y = 1.04;
    proxy.userData.accion = 'espada';
    grupo.add(proxy); clicables.push(proxy);
    grupo.position.set(jugador.pos.x, 0, jugador.pos.z);
    grupo.rotation.y = jugador.yaw;
    scene.add(grupo);
    return { grupo, cuerpo, cabeza, brazoL, brazoR, piernaL, piernaR, anillo, nombre, nombreInfo, proxy, yaw: jugador.yaw, fase: 0, amplitud: 0, proc, vrm: null, cancelado: false, sentado: false, saludandoHasta: 0, atacandoHasta: 0, accionPendiente: false };
  })();
  instalarVRM(avatarPropio, defAvatarPropio, true, avatarSeleccionado?.modelo || null);

  function setNombrePropio(nombre, estado) {
    const limpio = String(nombre || '').trim();
    nombrePropio = limpio || 'Invitado';
    const e = estado || {};
    dibujarNombrePersona(avatarPropio.nombreInfo, {
      nombre: nombrePropio, rol: defAvatarPropio.nombre,
      micro: e.micro, hablando: !!e.hablando,
    }, COLOR_PROPIO);
  }

  // ----- cámara en tercera persona -----
  const CAM_DIST_MIN = 0, CAM_DIST_MAX = 6.5;
  let camDistObjetivo = 3.4; // zoom pedido (rueda/pellizco)
  let camDistSuave = 3.4; // distancia efectiva, suavizada y acortada por paredes
  const camObjetivo = new THREE.Vector3(jugador.pos.x, 1.42, jugador.pos.z); // punto seguido, suavizado

  // Distancia máxima sin atravesar paredes/muebles altos: rayo 2D contra las
  // AABB de colisión (solo bloquean si la cámara pasaría por debajo de su
  // altura, para que mesas y sofás no la empujen) y contra los límites de la planta.
  function distanciaCamaraPermitida(objetivo, dir, distMax) {
    let permitida = distMax;
    for (const c of colisiones) {
      const x0 = c.x0 - 0.12, x1 = c.x1 + 0.12, z0 = c.z0 - 0.12, z1 = c.z1 + 0.12;
      let t0 = 0, t1 = permitida;
      for (const [o, d, lo, hi] of [[objetivo.x, dir.x, x0, x1], [objetivo.z, dir.z, z0, z1]]) {
        if (Math.abs(d) < 1e-6) { if (o < lo || o > hi) { t0 = 1; t1 = 0; break; } }
        else {
          let ta = (lo - o) / d, tb = (hi - o) / d;
          if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; }
          t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
          if (t0 > t1) break;
        }
      }
      if (t0 <= t1 && t0 > 0.05 && objetivo.y + dir.y * t0 < (c.altura || 1.0)) permitida = Math.min(permitida, t0 - 0.15);
    }
    // La terraza tiene su propio perímetro y no tiene techo.
    const enTerraza = objetivo.z < -15.55;
    const limites = enTerraza
      ? [[objetivo.x, dir.x, -23.8, -12.2], [objetivo.z, dir.z, -27.8, -15.8]]
      : [[objetivo.x, dir.x, -23.8, 23.8], [objetivo.z, dir.z, -15.8, 15.8]];
    for (const [o, d, min, max] of limites) {
      if (Math.abs(d) > 1e-6) {
        const t = ((d > 0 ? max : min) - o) / d;
        if (t > 0) permitida = Math.min(permitida, t - 0.15);
      }
    }
    // ni bajo el suelo ni sobre el techo
    if (dir.y > 0.01) permitida = Math.min(permitida, ((enTerraza ? 12 : 3.15) - objetivo.y) / dir.y);
    if (dir.y < -0.01) permitida = Math.min(permitida, (0.3 - objetivo.y) / dir.y);
    return clamp(permitida, Math.min(0.3, distMax), distMax);
  }

  const PASEO = [
    { pos: [-15.5, 10.5], mira: [-15.5, 1.2, 0], espera: 1.2 },
    { pos: [-15.5, 0], mira: [10, 1.2, 0], espera: 1.0 },
    { pos: [-10.4, 0], mira: [-10.4, 1.1, -7], espera: 0.6 },
    { pos: [-10.4, -4.4], mira: [-13.6, 1.1, -7.7], espera: 2.4 },
    { pos: [-10.4, 0], mira: [4, 1.2, 0], espera: 0.5 },
    { pos: [0.8, 0], mira: [3.5, 1.6, -12], espera: 0.6 },
    { pos: [3.5, -6.5], mira: [3.5, 1.7, -12.3], espera: 2.6 },
    { pos: [0.8, 0], mira: [14, 1.2, 0], espera: 0.5 },
    { pos: [13.5, 0], mira: [16, 1.2, -7], espera: 0.6 },
    { pos: [13.5, -6.8], mira: [18.8, 1.8, -7.1], espera: 2.6 },
    { pos: [13.5, 0], mira: [12.5, 1.2, 7], espera: 0.5 },
    { pos: [12.5, 6.2], mira: [15.8, 1.1, 11.9], espera: 2.6 },
    { pos: [12.5, 0], mira: [0.5, 1.2, 7], espera: 0.5 },
    { pos: [0.5, 3.6], mira: [0.5, 1.1, 7.1], espera: 2.6 },
    { pos: [0.5, 0], mira: [-8.5, 1.2, 7], espera: 0.5 },
    { pos: [-8.5, 6.4], mira: [-8.5, 1.0, 12], espera: 2.2 },
    { pos: [-8.5, 0], mira: [-15.5, 1.2, 6], espera: 0.5 },
  ];

  function cancelarPaseo() { paseoAuto = false; }
  function teletransportar(salaId) {
    const sala = SALAS[salaId === 'sala-proyectos' ? 'proyectos' : salaId]; if (!sala || destruido) return;
    if (salaId === 'terraza') camDistObjetivo = 0.18;
    else if (jugador.pos.z < -15.55) camDistObjetivo = 3.4;
    cancelarPaseo();
    transicion = {
      t: 0, dur: 0.9,
      dePos: jugador.pos.clone(), aPos: new THREE.Vector3(sala.pos[0], 1.6, sala.pos[1]),
      deYaw: jugador.yaw, aYaw: jugador.yaw + anguloCorto(jugador.yaw, sala.yaw),
      dePitch: jugador.pitch, aPitch: sala.pitch,
    };
  }
  function mirarVista(id) {
    if (destruido) return;
    const destino = jugador.pos.z < -15.55 ? jugador.pos.clone()
      : transicion?.aPos?.z < -15.55 ? transicion.aPos.clone()
      : new THREE.Vector3(SALAS.terraza.pos[0], 1.6, SALAS.terraza.pos[1]);
    const lat0 = 39.4465, lon0 = -0.3500;
    const latLon = {
      arts: [39.45515, -0.3522],
      // Punto panorámico sobre el corredor del antiguo cauce, alineado con
      // el rótulo 3D del Jardín del Turia en la ciudad exterior.
      turia: [39.46126, -0.34710],
      centro: [39.47842, -0.37644],
    }[id];
    if (!latLon) return;
    const escalaLon = 111320 * Math.cos(lat0 * Math.PI / 180);
    const x = -18.05 + (latLon[1] - lon0) * escalaLon;
    const z = -22.15 + (lat0 - latLon[0]) * 111132;
    const dx = x - destino.x, dz = z - destino.z;
    const yaw = Math.atan2(-dx, -dz);
    cancelarPaseo();
    camDistObjetivo = 0.18;
    transicion = {
      t: 0, dur: 0.85,
      dePos: jugador.pos.clone(), aPos: destino,
      deYaw: jugador.yaw, aYaw: jugador.yaw + anguloCorto(jugador.yaw, yaw),
      dePitch: jugador.pitch, aPitch: id === 'centro' ? 0.025 : 0.045,
    };
  }
  function setPaseoAuto(activo) {
    if (destruido) return;
    paseoAuto = !!activo; transicion = null; esperaPaseo = 0;
    if (paseoAuto) { // arranca por el punto del recorrido más cercano
      let mejor = 1e9;
      PASEO.forEach((p, i) => { const d = (p.pos[0] - jugador.pos.x) ** 2 + (p.pos[1] - jugador.pos.z) ** 2; if (d < mejor) { mejor = d; indicePaseo = i; } });
    }
  }

  function resolverColisiones(p, anterior = null) {
    // anexos al este en ambas mitades (diseñadores z<0, musical z>0): solo
    // se entra por sus puertas, el resto lo cierran las colisiones de pared
    p.x = clamp(p.x, -23.55, 23.55);
    const enTerraza = p.z < -15.55;
    const puertaMin = PUERTA_TERRAZA_X - 1.65, puertaMax = PUERTA_TERRAZA_X + 1.65;
    if (enTerraza) {
      const cruzaDesdeOficina = anterior && anterior.z >= -15.55;
      if (cruzaDesdeOficina && (p.x < puertaMin || p.x > puertaMax)) p.z = -15.55;
      else { p.x = clamp(p.x, -23.55, -12.45); p.z = clamp(p.z, -27.72, -15.55); }
    } else {
      p.z = clamp(p.z, -15.55, 15.55);
      const vuelveDeTerraza = anterior && anterior.z < -15.55;
      if (vuelveDeTerraza && (p.x < puertaMin || p.x > puertaMax)) p.z = -15.55;
    }
    const r = 0.34;
    for (const c of colisiones) {
      const cx = clamp(p.x, c.x0, c.x1), cz = clamp(p.z, c.z0, c.z1);
      const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        if (d2 > 1e-6) { const d = Math.sqrt(d2); p.x = cx + dx / d * r; p.z = cz + dz / d * r; }
        else { // dentro de la caja: salir por el lado más cercano
          const salidas = [[p.x - c.x0, -1, 0], [c.x1 - p.x, 1, 0], [p.z - c.z0, 0, -1], [c.z1 - p.z, 0, 1]].sort((a, b) => a[0] - b[0])[0];
          if (salidas[1]) p.x = salidas[1] < 0 ? c.x0 - r : c.x1 + r; else p.z = salidas[2] < 0 ? c.z0 - r : c.z1 + r;
        }
      }
    }
  }

  // ----- entrada: teclado, arrastrar para mirar, clic para seleccionar -----
  const raycaster = new THREE.Raycaster();
  const planoSueloConstruccion = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let arrastre = null;
  function rayDesdeEvento(e) {
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
  }
  function puntoSueloConstruccion(e) {
    rayDesdeEvento(e);
    const punto = raycaster.ray.intersectPlane(planoSueloConstruccion, new THREE.Vector3());
    if (!punto) return null;
    return validarPosicionConstruccion(punto.x, punto.z);
  }
  function objetoConstruccionBajoPuntero(e) {
    rayDesdeEvento(e);
    const golpes = raycaster.intersectObjects(objetosConstruidos.map(obj => obj.root), true);
    for (const golpe of golpes) {
      let nodo = golpe.object;
      while (nodo && !nodo.userData?.construccion) nodo = nodo.parent;
      if (nodo?.userData?.construccion) return nodo.userData.construccion;
    }
    return null;
  }
  function moverPreviewConstruccion(e) {
    if (!previsualizacionConstruccion) return;
    const punto = puntoSueloConstruccion(e);
    previsualizacionConstruccion.visible = !!punto?.valida;
    if (punto?.valida) previsualizacionConstruccion.position.set(punto.x, 0.015, punto.z);
  }
  const alPulsarTecla = e => {
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName || '')) return;
    if (e.code.startsWith('Arrow')) e.preventDefault();
    if (modoConstruccion) {
      if (e.code === 'KeyQ' && !e.repeat) { e.preventDefault(); ejecutarConstruccion({ tipo: 'girar', sentido: -1 }); return; }
      if (e.code === 'KeyE' && !e.repeat) { e.preventDefault(); ejecutarConstruccion({ tipo: 'girar', sentido: 1 }); return; }
      if ((e.code === 'Delete' || e.code === 'Backspace') && !e.repeat) { e.preventDefault(); ejecutarConstruccion({ tipo: 'eliminar' }); return; }
      if (e.code === 'Escape' && !e.repeat) {
        e.preventDefault();
        if (tipoConstruccion) seleccionarTipoConstruccion(null); else fijarModoConstruccion(false);
        return;
      }
    }
    if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) { avatarPropio.sentado = false; saltar(); } }
    if (e.code === 'KeyE' && !e.repeat) { avatarPropio.sentado = false; avatarPropio.saludandoHasta = performance.now() + 2200; }
    if (e.code === 'KeyC' && !e.repeat) avatarPropio.sentado = !avatarPropio.sentado;
    if (e.code === 'KeyR' && !e.repeat) alternarProyector(salaActual());
    teclas.add(e.code);
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) { cancelarPaseo(); transicion = null; }
  };
  const alSoltarTecla = e => teclas.delete(e.code);
  const alPerderFoco = () => teclas.clear();
  window.addEventListener('keydown', alPulsarTecla);
  window.addEventListener('keyup', alSoltarTecla);
  window.addEventListener('blur', alPerderFoco);
  canvas.style.touchAction = 'none';
  const punteros = new Map(); // pointerId -> {x,y} sobre el lienzo (pellizco)
  let pellizco = null; // {dist0, cam0}
  const distanciaPunteros = () => {
    const [a, b] = [...punteros.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const alBajar = e => {
    punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* sin captura */ }
    if (e.pointerType === 'touch') mostrarJoystick();
    if (punteros.size === 2) { // segundo dedo: empieza el pellizco, no gira ni hace clic
      pellizco = { dist0: Math.max(1, distanciaPunteros()), cam0: camDistObjetivo };
      arrastre = null;
      return;
    }
    if (punteros.size > 2) return;
    arrastre = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), movido: 0 };
    mueblePulsado = null; desplazandoMueble = false;
    if (modoConstruccion && tipoConstruccion) moverPreviewConstruccion(e);
    else if (modoConstruccion) {
      const mueble = objetoConstruccionBajoPuntero(e);
      if (mueble) {
        mueblePulsado = mueble; dibujarSeleccion(mueble);
        const punto = puntoSueloConstruccion(e);
        if (punto) offsetMueble = { x: mueble.x - punto.x, z: mueble.z - punto.z };
      }
    }
  };
  const alMover = e => {
    if (punteros.has(e.pointerId)) punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pellizco && punteros.size >= 2) {
      const ratio = pellizco.dist0 / Math.max(1, distanciaPunteros());
      // desde primera persona (0) el zoom multiplicativo no despegaría
      const base = ratio > 1 ? Math.max(pellizco.cam0, 0.45) : pellizco.cam0;
      camDistObjetivo = clamp(base * ratio, CAM_DIST_MIN, CAM_DIST_MAX);
      return;
    }
    if (!arrastre || e.pointerId !== arrastre.id) return;
    const dx = e.clientX - arrastre.x, dy = e.clientY - arrastre.y;
    arrastre.x = e.clientX; arrastre.y = e.clientY;
    arrastre.movido += Math.abs(dx) + Math.abs(dy);
    if (arrastre.movido > 6) { cancelarPaseo(); transicion = null; }
    if (modoConstruccion && tipoConstruccion) { moverPreviewConstruccion(e); return; }
    if (modoConstruccion && mueblePulsado) {
      if (arrastre.movido > 6) {
        desplazandoMueble = true;
        const punto = puntoSueloConstruccion(e);
        if (punto?.valida) moverObjeto(mueblePulsado, punto.x + offsetMueble.x, punto.z + offsetMueble.z);
      }
      return;
    }
    jugador.yaw -= dx * 0.0034;
    jugador.pitch = clamp(jugador.pitch - dy * 0.0034, -0.85, 0.6);
  };
  const alSubir = e => {
    punteros.delete(e.pointerId);
    if (punteros.size < 2) pellizco = null;
    if (!arrastre || e.pointerId !== arrastre.id) return;
    const gesto = arrastre;
    const fueClic = gesto.movido < 7 && performance.now() - gesto.t < 500;
    arrastre = null;
    if (modoConstruccion) {
      if (tipoConstruccion && fueClic) {
        const punto = puntoSueloConstruccion(e);
        if (punto?.valida) colocarObjeto(tipoConstruccion, punto.x, punto.z, previsualizacionConstruccion?.rotation.y || 0);
      } else if (mueblePulsado) {
        if (desplazandoMueble) { guardarConstruccion(); avisarConstruccion(); }
        else dibujarSeleccion(mueblePulsado);
      } else if (fueClic && !tipoConstruccion) dibujarSeleccion(null);
      mueblePulsado = null; desplazandoMueble = false;
      if (tipoConstruccion) moverPreviewConstruccion(e);
      return;
    }
    if (!fueClic) return;
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const golpesProy = raycaster.intersectObjects(proyectores.filter(q => q.apertura > 0.6).map(q => q.pantalla), false);
    if (golpesProy.length && golpesProy[0].distance < 30) { abrirWebProyecto(); return; }
    const golpes = raycaster.intersectObjects(clicables, false);
    if (golpes.length && golpes[0].distance < 30) {
      const objeto = golpes[0].object;
      if (objeto.userData.accion === 'espada') {
        avatarPropio.sentado = false;
        avatarPropio.saludandoHasta = 0;
        cancelarPaseo(); transicion = null;
        teclas.clear(); joystickVec.x = 0; joystickVec.y = 0; joystickVec.activo = false;
        if (avatarPropio.vrm?.atacar) {
          if (avatarPropio.vrm.atacar()) avatarPropio.atacandoHasta = performance.now() + 2200;
        } else avatarPropio.accionPendiente = true;
        return;
      }
      const sel = objeto.userData.seleccion;
      if (sel) avisar(sel.tipo, sel.datos);
    }
  };
  const alCancelar = e => {
    if (e) punteros.delete(e.pointerId);
    if (punteros.size < 2) pellizco = null;
    arrastre = null;
    mueblePulsado = null; desplazandoMueble = false;
  };
  const sinMenu = e => e.preventDefault();
  const alRueda = e => { // zoom de la cámara en tercera persona
    e.preventDefault();
    const paso = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
    // desde primera persona (0) el zoom multiplicativo no despegaría
    const base = paso > 0 ? Math.max(camDistObjetivo, 0.45) : camDistObjetivo;
    camDistObjetivo = clamp(base * Math.exp(paso * 0.0012), CAM_DIST_MIN, CAM_DIST_MAX);
    if (camDistObjetivo < 0.05) camDistObjetivo = 0;
  };
  canvas.addEventListener('pointerdown', alBajar);
  canvas.addEventListener('pointermove', alMover);
  canvas.addEventListener('pointerup', alSubir);
  canvas.addEventListener('pointercancel', alCancelar);
  canvas.addEventListener('contextmenu', sinMenu);
  canvas.addEventListener('wheel', alRueda, { passive: false });

  // ----- joystick virtual (solo táctil) -----
  const joyBase = document.createElement('div');
  joyBase.setAttribute('aria-label', 'Joystick para caminar');
  joyBase.style.cssText = 'position:fixed;left:calc(18px + env(safe-area-inset-left,0px));bottom:calc(158px + env(safe-area-inset-bottom,0px));' +
    'width:104px;height:104px;border-radius:50%;background:rgba(28,24,44,.38);border:2px solid rgba(247,240,221,.55);' +
    'z-index:5;display:none;touch-action:none;backdrop-filter:blur(3px)';
  const joyBola = document.createElement('div');
  joyBola.style.cssText = 'position:absolute;left:50%;top:50%;width:54px;height:54px;border-radius:50%;' +
    'background:rgba(247,240,221,.88);box-shadow:0 4px 14px rgba(0,0,0,.35);transform:translate(-50%,-50%);pointer-events:none';
  joyBase.appendChild(joyBola);
  (canvas.parentElement || document.body).appendChild(joyBase);
  function mostrarJoystick() { joyBase.style.display = 'block'; }
  if (esTactil) mostrarJoystick();
  let joyId = null;
  const joyMover = e => {
    const r = joyBase.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy), max = 42;
    if (d > max) { dx *= max / d; dy *= max / d; }
    joyBola.style.transform = `translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px))`;
    joystickVec.x = Math.abs(dx / max) < 0.14 ? 0 : dx / max;
    joystickVec.y = Math.abs(dy / max) < 0.14 ? 0 : dy / max;
    joystickVec.activo = true;
    if (Math.hypot(joystickVec.x, joystickVec.y) > 0.2) { cancelarPaseo(); transicion = null; }
  };
  const joyBajar = e => { joyId = e.pointerId; try { joyBase.setPointerCapture(e.pointerId); } catch (err) { /* ok */ } joyMover(e); e.preventDefault(); };
  const joySubir = e => {
    if (e.pointerId !== joyId) return; joyId = null;
    joystickVec.x = 0; joystickVec.y = 0; joystickVec.activo = false;
    joyBola.style.transform = 'translate(-50%,-50%)';
  };
  joyBase.addEventListener('pointerdown', joyBajar);
  joyBase.addEventListener('pointermove', e => { if (e.pointerId === joyId) joyMover(e); });
  joyBase.addEventListener('pointerup', joySubir);
  joyBase.addEventListener('pointercancel', joySubir);
  const botonOficina = (texto, etiqueta, bottom, alPulsar) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = texto; b.setAttribute('aria-label', etiqueta);
    b.style.cssText = 'position:fixed;right:calc(18px + env(safe-area-inset-right,0px));bottom:calc(' + bottom + 'px + env(safe-area-inset-bottom,0px));' +
      'width:64px;height:64px;border-radius:50%;background:rgba(28,24,44,.5);border:2px solid rgba(247,240,221,.55);' +
      'color:#f7f0dd;font-size:1.5rem;z-index:5;touch-action:none;backdrop-filter:blur(3px);cursor:pointer';
    b.addEventListener('pointerdown', e => { e.preventDefault(); alPulsar(); });
    (canvas.parentElement || document.body).appendChild(b);
    return b;
  };
  const btnSaltar = botonOficina('⬆', 'Saltar (espacio)', 158, saltar);
  const btnProyector = botonOficina('📽', 'Proyector de la sala (tecla R)', 238, () => alternarProyector(salaActual()));

  // ----- comportamiento de agentes: teclear, pasear a la pizarra/café/reunión -----
  let proximoPaseoAgente = 2;
  function rutaAgente(ag, destino) {
    const { mesa } = ag;
    const PUERTAS = { cafe: -8.5, disenadores: 13.5, musical: 12.5, reuniones: 0.5, proyectos: 0.8 };
    let puertaX, destinoPunto;
    if (destino.tipo === 'cafe') { puertaX = PUERTAS.cafe; destinoPunto = [-8.5, 10.5]; ag.destinoYaw = Math.PI; }
    else if (destino.tipo === 'disenadores') { puertaX = PUERTAS.disenadores; destinoPunto = [16.6, -7.1]; ag.destinoYaw = -Math.PI / 2; }
    else if (destino.tipo === 'musical') { puertaX = PUERTAS.musical; destinoPunto = [15.8, 10.6]; ag.destinoYaw = Math.PI; }
    else if (destino.tipo === 'reuniones') { puertaX = PUERTAS.reuniones; destinoPunto = [-1.9, 7.1]; ag.destinoYaw = -Math.PI / 2; }
    else { puertaX = PUERTAS.proyectos; destinoPunto = destino.frente;
      ag.destinoYaw = Math.atan2(destino.normal.x, destino.normal.z); }
    const dentroZ = destinoPunto[1] < 0 ? -2.7 : 2.7;
    const salida = [
      [mesa.x + 1.45, mesa.z + 0.95], [mesa.x + 1.45, -2.4], [-10.4, -2.4],
      [-10.4, 0], [puertaX, 0], [puertaX, dentroZ], destinoPunto,
    ];
    ag.rutaIda = salida;
    ag.rutaVuelta = [...salida].reverse().slice(1)
      .concat([[mesa.x + 1.45, mesa.z + 0.95], [mesa.x, mesa.z + 0.95]]);
  }
  function lanzarPaseoAgente(t) {
    const paseando = agentes.filter(a => a.estadoAnim !== 'sentado').length;
    if (paseando >= 5) { proximoPaseoAgente = t + 1.5; return; }
    const libres = agentes.filter(a => a.estadoAnim === 'sentado');
    if (!libres.length) { proximoPaseoAgente = t + 1.5; return; }
    const ag = libres[Math.floor(Math.random() * libres.length)];
    const esDisenador = ['graficos-3d', 'personajes', 'interfaz', 'game-feel'].includes(ag.datos.id) ||
      /diseñ|personaje|gráfic|retrato|paleta|visual|interfaz/i.test((ag.datos.rol || '') + ' ' + (ag.datos.tarea || ''));
    if (ag.datos.estado === 'trabajando' && ag.datos.id === 'musica') rutaAgente(ag, { tipo: 'musical' });
    else if (ag.datos.estado === 'trabajando' && esDisenador) rutaAgente(ag, { tipo: 'disenadores' });
    else if (ag.datos.estado === 'descanso') rutaAgente(ag, { tipo: 'cafe' });
    else if (ag.datos.estado === 'reunion') rutaAgente(ag, { tipo: 'reuniones' });
    else {
      const suya = pizarrasVivas.find(p => p.proyecto.id === ag.datos.proyecto);
      const piz = suya || pizarrasVivas[Math.floor(Math.random() * pizarrasVivas.length)];
      rutaAgente(ag, { tipo: 'pizarra', frente: [piz.frente.x, piz.frente.z], normal: piz.normal });
    }
    ag.estadoAnim = 'levantarse'; ag.espera = 0;
    proximoPaseoAgente = t + 2.5 + Math.random() * 1.5;
  }
  function caminarHacia(ag, dt) {
    const meta = ag.ruta[ag.indiceRuta];
    if (!meta) return true;
    const dx = meta[0] - ag.grupo.position.x, dz = meta[1] - ag.grupo.position.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.09) { ag.indiceRuta++; return ag.indiceRuta >= ag.ruta.length; }
    const paso = Math.min(d, ag.velocidad * dt);
    ag.grupo.position.x += dx / d * paso; ag.grupo.position.z += dz / d * paso;
    const yawMeta = Math.atan2(-dx, -dz);
    ag.grupo.rotation.y += anguloCorto(ag.grupo.rotation.y, yawMeta) * Math.min(1, dt * 7);
    return false;
  }
  function mostrarBurbuja(ag, texto, t, dur = 3.2) {
    dibujarBurbuja(ag.burbujaInfo, texto);
    ag.burbujaHasta = t + dur;
  }

  function actualizarAgente(ag, dt, t) {
    const tecleando = ag.estadoAnim === 'sentado';
    const caminando = ag.estadoAnim === 'ida' || ag.estadoAnim === 'vuelta';
    // máquina de estados del paseo
    if (ag.estadoAnim === 'levantarse') {
      ag.pose = Math.min(1, ag.pose + dt / 0.55);
      if (ag.pose >= 1) { ag.estadoAnim = 'ida'; ag.ruta = ag.rutaIda; ag.indiceRuta = 0; }
    } else if (ag.estadoAnim === 'ida') {
      if (caminarHacia(ag, dt)) { ag.estadoAnim = 'mirar'; ag.espera = 2.6 + Math.random() * 1.6; }
    } else if (ag.estadoAnim === 'mirar') {
      ag.grupo.rotation.y += anguloCorto(ag.grupo.rotation.y, ag.destinoYaw) * Math.min(1, dt * 5);
      ag.espera -= dt;
      if (ag.espera <= 0) { ag.estadoAnim = 'vuelta'; ag.ruta = ag.rutaVuelta; ag.indiceRuta = 0; }
    } else if (ag.estadoAnim === 'vuelta') {
      if (caminarHacia(ag, dt)) { ag.estadoAnim = 'sentarse'; }
    } else if (ag.estadoAnim === 'sentarse') {
      ag.grupo.rotation.y += anguloCorto(ag.grupo.rotation.y, 0) * Math.min(1, dt * 6);
      ag.pose = Math.max(0, ag.pose - dt / 0.55);
      if (ag.pose <= 0) { ag.estadoAnim = 'sentado'; ag.grupo.rotation.y = 0; }
    }
    // Celebra un cierre real de tarea cuando vuelve a su puesto; las tareas
    // bloqueadas o reasignadas por Gojo no cuentan como trabajo terminado.
    if (tecleando && ag.celebracionPendiente) {
      ag.celebracionPendiente = false;
      ag.celebraHasta = t + 1.8;
      mostrarBurbuja(ag, '¡Tarea terminada! ✦', t, 2.4);
    }
    const celebrando = tecleando && t < ag.celebraHasta;
    const p = suave(ag.pose);
    const ritmo = ag.datos.estado === 'descanso' ? 0.45 : 1;
    const tecleo = tecleando ? Math.sin(t * 9 * ritmo + ag.fase) : 0;
    const cadencia = 8.5 * (ag.velocidad / 1.55);
    const paso = caminando ? Math.sin(t * cadencia + ag.fase) : 0;
    ag.cuerpo.position.y = p * 0.4 + (celebrando ? Math.abs(Math.sin(t * 9 + ag.fase)) * 0.09
      : caminando ? Math.abs(Math.cos(t * cadencia + ag.fase)) * (ag.vrm ? 0.018 : 0.045) : tecleando ? Math.sin(t * 9 * ritmo + ag.fase) * 0.008 : 0);
    ag.cuerpo.rotation.x = lerp(ag.datos.estado === 'descanso' && tecleando ? 0.09 : -0.05, caminando ? -0.07 : 0, p);
    ag.cabeza.rotation.x = lerp(tecleando ? -0.16 + Math.sin(t * 1.7 + ag.fase) * 0.05 : -0.05, ag.estadoAnim === 'mirar' ? 0.06 : 0, p);
    ag.cabeza.rotation.y = tecleando ? Math.sin(t * 0.6 + ag.fase) * 0.14 : 0;
    if (celebrando) {
      const ola = Math.sin(t * 10 + ag.fase) * 0.35;
      ag.brazoL.rotation.x = 2.75 + ola;
      ag.brazoR.rotation.x = 2.75 - ola;
      ag.cabeza.rotation.z = Math.sin(t * 5 + ag.fase) * 0.14;
    } else if (tecleando) {
      ag.brazoL.rotation.x = 0.95 + tecleo * 0.11;
      ag.brazoR.rotation.x = 0.95 - tecleo * 0.11;
      ag.cabeza.rotation.z = 0;
    } else if (ag.estadoAnim === 'mirar') {
      ag.brazoR.rotation.x = lerp(ag.brazoR.rotation.x, 1.35 + Math.sin(t * 2.2 + ag.fase) * 0.12, Math.min(1, dt * 5)); // señala la pizarra
      ag.brazoL.rotation.x = lerp(ag.brazoL.rotation.x, 0.12, Math.min(1, dt * 5));
    } else {
      ag.brazoL.rotation.x = lerp(0.95, -paso * 0.34, p); // contralateral
      ag.brazoR.rotation.x = lerp(0.95, paso * 0.34, p);
    }
    ag.piernaL.rotation.x = lerp(1.32, paso * 0.40, p);
    ag.piernaR.rotation.x = lerp(1.32, -paso * 0.40, p);
    for (const pierna of [ag.piernaL, ag.piernaR]) pierna.position.y = lerp(0.6, 0.98, p);
    ag.nombre.position.y = ag.vrm ? lerp(1.80, 2.10, p) : lerp(2.14, 2.56, p);
    const pulsoAnillo = 1 + Math.sin(t * 2.6 + ag.fase) * 0.05;
    ag.anilloEstado.scale.set(pulsoAnillo, pulsoAnillo, 1);
    ag.anilloEstado.material.opacity = 0.62 + Math.sin(t * 2.6 + ag.fase) * 0.16;
    ag.burbuja.position.y = ag.vrm ? lerp(2.26, 2.56, p) : lerp(2.62, 3.04, p);
    if (ag.vrm) ag.vrm.animar({
      dePie: p, tecleando, caminando: caminando ? 1 : 0, paso,
      pasoAngulo: t * cadencia + ag.fase, velocidad: caminando ? ag.velocidad : 0, celebrando,
      senalando: ag.estadoAnim === 'mirar',
      cabezaX: ag.cabeza.rotation.x, cabezaY: ag.cabeza.rotation.y, cabezaZ: ag.cabeza.rotation.z,
      t, fase: ag.fase,
      salto: celebrando ? Math.abs(Math.sin(t * 9 + ag.fase)) * 0.09 : 0,
    }, dt);
    // Los GLB de agentes pueden venir sin clips. Mantén vida en reposo y
    // acompaña el paseo con respiración, balanceo y pequeños saltos.
    if (ag.modelo) {
      const respiracion = Math.sin(t * 2.1 + ag.fase);
      const cicloPaso = t * cadencia + ag.fase;
      const asiento = 1 - p;
      ag.modelo.position.y = ag.modeloBaseY - asiento * 0.34 + (caminando
        ? Math.sin(cicloPaso) * 0.006
        : celebrando ? 0
        : tecleando ? respiracion * 0.009 : respiracion * 0.014);
      ag.modelo.rotation.x = caminando ? -0.012 : tecleando ? 0.006 : 0;
      ag.modelo.rotation.z = caminando
        ? Math.sin(cicloPaso) * 0.012
        : Math.sin(t * 1.35 + ag.fase) * (tecleando ? 0.006 : 0.01);
      if (ag.modeloAcciones?.size) {
        // El clip Work contiene la postura sentada con flexión de cadera y
        // rodilla. Mantén ese clip también durante la transición de sentarse
        // y levantarse para no hundir un cuerpo en Idle, que es de pie.
        const sentadoOTransicion = tecleando || ag.estadoAnim === 'levantarse' || ag.estadoAnim === 'sentarse';
        const nombreClip = celebrando ? 'celebrate' : caminando ? 'walk' : sentadoOTransicion ? 'work' : 'idle';
        seleccionarClipModelo(ag, nombreClip, dt);
        if (ag.modeloClipActual) {
          ag.modeloClipActual.timeScale = caminando ? ag.velocidad / 1.55
            : tecleando && ag.datos.estado === 'descanso' ? 0.48 : 1;
        }
        ag.modeloMixer.update(dt);
      } else {

      const girar = (nombre, x = 0, y = 0, z = 0) => {
        const dato = ag.rig?.get(nombre);
        if (!dato) return;
        dato.delta.setFromEuler(ag.rigEuler.set(x, y, z));
        dato.objetivo.copy(dato.base).multiply(dato.delta);
        dato.bone.quaternion.slerp(dato.objetivo, Math.min(1, dt * 9));
      };
      const pasoPierna = caminando ? Math.sin(cicloPaso) : 0;
      const pasoBrazo = caminando ? Math.sin(cicloPaso + Math.PI) : 0;
      const golpecito = tecleando ? Math.sin(t * 13 + ag.fase) : 0;
      const pulso = Math.sin(t * 1.8 + ag.fase);
      const brazoL = celebrando ? 0.95 : tecleando ? -0.62 + golpecito * 0.18 : caminando ? pasoBrazo * 1.15 : pulso * 0.065;
      const brazoR = celebrando ? 0.95 : tecleando ? -0.62 - golpecito * 0.18 : caminando ? pasoBrazo * 1.15 : -pulso * 0.065;
      const elevarCelebracion = celebrando ? 1.28 + Math.sin(t * 10 + ag.fase) * 0.2 : 0;
      const flexionSentada = tecleando ? 1 : asiento;
      girar('spine.001', caminando ? -0.035 : tecleando ? 0.025 : pulso * 0.012, 0, 0);
      girar('spine.002', respiracion * 0.012, ag.estadoAnim === 'mirar' ? 0.12 : 0, 0);
      girar('spine.004', caminando ? -0.035 : tecleando ? -0.08 : 0, 0, 0);
      girar('spine.005', ag.estadoAnim === 'mirar' ? 0.07 : -pulso * 0.025,
        ag.estadoAnim === 'mirar' ? 0.2 : Math.sin(t * 0.7 + ag.fase) * 0.045,
        celebrando ? Math.sin(t * 5 + ag.fase) * 0.1 : 0);
      for (const lado of ['L', 'R']) {
        const signo = lado === 'L' ? 1 : -1;
        const brazo = lado === 'L' ? brazoL : brazoR;
        const pierna = caminando ? (lado === 'L' ? pasoPierna : -pasoPierna) : 0;
        girar(`shoulder.${lado}`, brazo * 0.2, 0, elevarCelebracion * signo * 0.34);
        girar(`upper_arm.${lado}`, brazo, brazo * 0.65, elevarCelebracion * signo + brazo * 0.52);
        girar(`forearm.${lado}`, celebrando ? -1.08 : tecleando ? -1.25 + golpecito * 0.24 : caminando ? -0.32 + Math.abs(pasoBrazo) * 0.2 : -0.24,
          caminando ? pasoBrazo * 0.28 : 0, tecleando ? signo * 0.18 : 0);
        girar(`hand.${lado}`, tecleando ? golpecito * 0.2 : celebrando ? Math.sin(t * 12 + ag.fase) * 0.38 : caminando ? pasoBrazo * 0.14 : pulso * 0.025, 0, 0);
        girar(`thigh.${lado}`, pierna * 0.9 + flexionSentada * 0.88, 0, 0);
        girar(`shin.${lado}`, caminando ? Math.max(0, -pierna) * 1.25 : flexionSentada * -1.22, 0, 0);
        girar(`foot.${lado}`, caminando ? -Math.max(0, pierna) * 0.5 : flexionSentada * 0.2, 0, 0);
        for (const dedo of ['index', 'middle', 'ring', 'pinky']) {
          for (let falange = 1; falange <= 3; falange++) {
            const tecleoDedo = tecleando ? 0.12 + Math.max(0, Math.sin(t * 15 + ag.fase + falange * 0.8 + signo)) * 0.42 : 0;
            girar(`f_${dedo}.0${falange}.${lado}`, tecleoDedo, 0, 0);
          }
        }
        for (let falange = 1; falange <= 3; falange++) girar(`thumb.0${falange}.${lado}`, tecleando ? 0.12 + golpecito * 0.08 : 0, 0, 0);
      }
      }
      if (ag.modeloAcciones?.size) {
        const cuello = ag.rig?.get('mixamorig:Head') || ag.rig?.get('spine.005');
        if (cuello?.bone && ag.gazeDelta) {
          const dx = jugador.pos.x - ag.grupo.position.x;
          const dz = jugador.pos.z - ag.grupo.position.z;
          const distancia = Math.hypot(dx, dz);
          const cerca = clamp((5.5 - distancia) / 4.5, 0, 1);
          const atencion = cerca * cerca * (3 - 2 * cerca);
          const yawJugador = Math.atan2(-dx, -dz);
          const giroJugador = clamp(anguloCorto(ag.grupo.rotation.y, yawJugador), -0.34, 0.34) * atencion;
          const inclinacionJugador = Math.atan2(1.55 - (1.42 + jugador.altura), Math.max(0.35, distancia)) * atencion;
          const gesto = ag.estadoAnim === 'mirar' ? 0.3 : 1;
          const mirarLado = giroJugador + Math.sin(t * 0.63 + ag.fase) * 0.034 * gesto;
          const mirarAbajo = inclinacionJugador + Math.sin(t * 0.47 + ag.fase * 1.3) * 0.016 * gesto;
          ag.gazeDelta.setFromEuler(ag.rigEuler.set(mirarAbajo, mirarLado, Math.sin(t * 0.55 + ag.fase) * 0.009));
          cuello.bone.quaternion.multiply(ag.gazeDelta);
        }
      }
    }
    // burbujas ocasionales
    if (t > ag.proximaBurbuja && tecleando) {
      const cuentaB = cuentaAtras(ag.datos);
      const texto = Math.random() < 0.55
        ? recorta(ag.datos.tarea, cuentaB ? 30 : 46) + (cuentaB ? ' · ' + cuentaB.texto : '')
        : FRASES[Math.floor(Math.random() * FRASES.length)];
      mostrarBurbuja(ag, texto, t);
      ag.proximaBurbuja = t + 11 + Math.random() * 16;
    }
    // cuenta atrás: se redibuja la pastilla solo si cambió el texto
    const cuenta = cuentaAtras(ag.datos);
    const cuentaTexto = cuenta ? cuenta.texto : '';
    if (cuentaTexto !== ag.nombreInfo.cuentaTexto) {
      ag.nombreInfo.cuentaTexto = dibujarNombre(ag.nombreInfo, ag.datos);
    }
    const objetivoOpacidad = t < ag.burbujaHasta ? 1 : 0;
    const mat = ag.burbuja.material;
    mat.opacity += (objetivoOpacidad - mat.opacity) * Math.min(1, dt * 6);
    ag.burbuja.visible = mat.opacity > 0.02;
  }

  // ----- redimensionado -----
  function redimensionar() {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
    renderer.setPixelRatio(ratioActual);
    renderer.setSize(w, h, false); post.redimensionar(w, h, ratioActual);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  redimensionar();
  window.addEventListener('resize', redimensionar);
  let observador = null;
  if (typeof ResizeObserver !== 'undefined' && canvas.parentElement) {
    observador = new ResizeObserver(redimensionar); observador.observe(canvas.parentElement);
  }

  // proximidad suave a pizarras: aviso con enfriamiento largo por pizarra
  let ultimoChequeoProximidad = 0;
  function chequeoProximidad(t) {
    if (t - ultimoChequeoProximidad < 0.45 || paseoAuto || transicion) return;
    ultimoChequeoProximidad = t;
    const mirada = new THREE.Vector3(-Math.sin(jugador.yaw), 0, -Math.cos(jugador.yaw));
    for (const piz of pizarrasVivas) {
      const dx = jugador.pos.x - piz.frente.x, dz = jugador.pos.z - piz.frente.z;
      if (dx * dx + dz * dz < 1.35 * 1.35 && t - piz.ultimoAviso > 18) {
        const hacia = new THREE.Vector3(-piz.normal.x, 0, -piz.normal.z);
        if (mirada.dot(hacia) > 0.55) { piz.ultimoAviso = t; avisar('proyecto', piz.proyecto); return; }
      }
    }
  }

  // Avatar propio + cámara detrás: orientación según el movimiento (en reposo
  // conserva la última, para poder orbitar y verte la cara; en paseo/teletransporte
  // sigue a la mirada), balanceo de brazos/piernas y seguimiento suavizado.
  function actualizarAvatarYCamara(dt, t, desplazamiento) {
    const av = avatarPropio;
    const velocidad = dt > 0 ? Math.hypot(desplazamiento.x, desplazamiento.z) / dt : 0;
    if (velocidad > 0.18) av.sentado = false;
    let yawMeta = av.yaw;
    if (velocidad > 0.35) yawMeta = Math.atan2(-desplazamiento.x, -desplazamiento.z);
    else if (transicion || paseoAuto) yawMeta = jugador.yaw;
    av.yaw += anguloCorto(av.yaw, yawMeta) * Math.min(1, dt * (velocidad > 0.35 ? 11 : 5));
    av.grupo.position.set(jugador.pos.x, jugador.altura, jugador.pos.z);
    av.anillo.position.y = 0.03 - jugador.altura;
    av.grupo.rotation.y = av.yaw;
    const amplitudMeta = clamp(velocidad / 2.8, 0, 1);
    av.amplitud += (amplitudMeta - av.amplitud) * Math.min(1, dt * 8);
    // velocidad acotada: en un teletransporte lejano no debe patinar
    if (av.amplitud > 0.02) av.fase += dt * (4 + Math.min(velocidad, 5.5) * 2.2) * clamp(av.amplitud * 3, 0, 1);
    const ampPierna = clamp(0.22 + Math.min(velocidad, 5.5) * 0.11, 0.3, 0.62) * av.amplitud;
    const balanceo = Math.sin(av.fase) * ampPierna;
    const reposo = Math.sin(t * 1.8) * 0.04 * (1 - av.amplitud);
    av.brazoL.rotation.x = -balanceo * 0.85 + reposo; // contralateral
    av.brazoR.rotation.x = balanceo * 0.85 - reposo;
    av.piernaL.rotation.x = jugador.enSuelo ? balanceo : 0.55;
    av.piernaR.rotation.x = jugador.enSuelo ? -balanceo : -0.35;
    av.cuerpo.position.y = Math.abs(Math.cos(av.fase)) * 0.05 * av.amplitud
      + Math.sin(t * 1.8) * 0.008 * (1 - av.amplitud);
    av.cuerpo.rotation.x = -0.07 * av.amplitud;
    av.cabeza.rotation.x = jugador.pitch * 0.3 + 0.05 * av.amplitud;
    if (av.vrm) av.vrm.animar({
      dePie: 1, caminando: av.amplitud, paso: Math.sin(av.fase),
      pasoAngulo: av.fase, velocidad,
      saltando: !jugador.enSuelo, sentado: av.sentado,
      saludando: performance.now() < av.saludandoHasta && velocidad < 0.35,
      cabezaX: av.cabeza.rotation.x, t, fase: 0,
    }, dt);
    const pulso = 1 + Math.sin(t * 2.4) * 0.04;
    av.anillo.scale.set(pulso, pulso, 1);
    av.anillo.material.opacity = 0.62 + Math.sin(t * 2.4) * 0.14;

    // cámara: sigue un objetivo suavizado, se acorta ante paredes (rápido al
    // acortar para no atravesarlas, suave al alejarse de nuevo)
    camObjetivo.lerp(new THREE.Vector3(jugador.pos.x, 1.42 + jugador.altura, jugador.pos.z), 1 - Math.exp(-dt * 14));
    const elevacion = clamp(-jugador.pitch + 0.30, -0.12, 1.02);
    const dir = new THREE.Vector3(
      Math.sin(jugador.yaw) * Math.cos(elevacion),
      Math.sin(elevacion),
      Math.cos(jugador.yaw) * Math.cos(elevacion));
    const permitida = camDistObjetivo <= 0.01 ? 0 : distanciaCamaraPermitida(camObjetivo, dir, camDistObjetivo);
    const kDist = 1 - Math.exp(-dt * (permitida < camDistSuave ? 25 : 7));
    camDistSuave += (permitida - camDistSuave) * kDist;
    if (Math.abs(camDistSuave - permitida) < 0.005) camDistSuave = permitida;
    camera.position.copy(camObjetivo).addScaledVector(dir, camDistSuave);
    const frente = new THREE.Vector3(
      -Math.sin(jugador.yaw) * Math.cos(jugador.pitch),
      Math.sin(jugador.pitch),
      -Math.cos(jugador.yaw) * Math.cos(jugador.pitch));
    camera.lookAt(camObjetivo.clone().addScaledVector(frente, clamp(camDistSuave * 0.38, 0, 1.6)));
    // con zoom a primera persona el avatar se oculta para no tapar la vista;
    // el nombre se encoge con la cámara cerca para que no se salga de pantalla
    av.grupo.visible = camDistSuave > 0.55;
    const escalaNombre = clamp(camDistSuave / 2.6, 0.4, 1);
    av.nombre.scale.set(1.05 * escalaNombre, 0.42 * escalaNombre, 1);
  }

  // ----- bucle principal -----
  const reloj = new THREE.Clock();
  let raf = 0, tiempoPantalla = 0, indicePantalla = 0, contadorFotograma = 0;
  let ultimoMs = performance.now(), acumMs = 0, acumFrames = 0, ventanasBuenas = 0;
  function fotograma() {
    if (destruido) return;
    raf = requestAnimationFrame(fotograma);
    const dt = Math.min(reloj.getDelta(), 0.05);
    const t = reloj.elapsedTime;
    const vistaExteriorActiva = cercaVistaExterior();
    if (vistaExteriorActiva && !exteriorValencia) cargarVistaExterior();
    if (vistaExteriorActiva) exteriorValencia?.update(t);

    if (t > proximoPaseoAgente) lanzarPaseoAgente(t);
    for (const ag of agentes) actualizarAgente(ag, dt, t);
    animarPersonas(dt, t);
    const posAnterior = jugador.pos.clone();
    // pantallas vivas: se redibuja una cada 0,45 s (cursor + scroll de código)
    tiempoPantalla += dt;
    if (tiempoPantalla > 0.45 && pantallas.length) {
      tiempoPantalla = 0;
      const p = pantallas[indicePantalla++ % pantallas.length];
      p.cursor = !p.cursor; if (Math.random() < 0.5) p.desfase = (p.desfase + 1) % 4;
      dibujarPantalla(p);
    }

    if (transicion) {
      transicion.t += dt / transicion.dur;
      const k = suave(clamp(transicion.t, 0, 1));
      jugador.pos.lerpVectors(transicion.dePos, transicion.aPos, k);
      jugador.yaw = lerp(transicion.deYaw, transicion.aYaw, k);
      jugador.pitch = lerp(transicion.dePitch, transicion.aPitch, k);
      if (transicion.t >= 1) transicion = null;
    } else if (paseoAuto) {
      const meta = PASEO[indicePaseo];
      const dx = meta.pos[0] - jugador.pos.x, dz = meta.pos[1] - jugador.pos.z;
      const d = Math.hypot(dx, dz);
      const mira = new THREE.Vector3(meta.mira[0] - jugador.pos.x, meta.mira[1] - 1.6, meta.mira[2] - jugador.pos.z);
      const yawMeta = Math.atan2(-mira.x, -mira.z);
      const pitchMeta = clamp(Math.atan2(mira.y, Math.hypot(mira.x, mira.z)), -0.6, 0.6);
      jugador.yaw += anguloCorto(jugador.yaw, yawMeta) * Math.min(1, dt * 1.8);
      jugador.pitch += (pitchMeta - jugador.pitch) * Math.min(1, dt * 1.8);
      if (d > 0.12) {
        const paso = Math.min(d, 1.65 * dt);
        jugador.pos.x += dx / d * paso; jugador.pos.z += dz / d * paso;
        jugador.bob += dt * 7;
      } else {
        esperaPaseo += dt;
        if (esperaPaseo >= meta.espera) { esperaPaseo = 0; indicePaseo = (indicePaseo + 1) % PASEO.length; }
      }
    } else {
      let ix = 0, iz = 0;
      if (teclas.has('KeyW') || teclas.has('ArrowUp')) iz -= 1;
      if (teclas.has('KeyS') || teclas.has('ArrowDown')) iz += 1;
      if (teclas.has('KeyA') || teclas.has('ArrowLeft')) ix -= 1;
      if (teclas.has('KeyD') || teclas.has('ArrowRight')) ix += 1;
      ix += joystickVec.x; iz += joystickVec.y;
      if (performance.now() < avatarPropio.atacandoHasta) ix = iz = 0;
      const magnitud = Math.hypot(ix, iz);
      const corriendo = teclas.has('ShiftLeft') || teclas.has('ShiftRight');
      const velocidad = corriendo ? 5.2 : 3.1;
      const deseada = new THREE.Vector3();
      if (magnitud > 0.05) {
        const nx = ix / Math.max(1, magnitud), nz = iz / Math.max(1, magnitud);
        const s = Math.sin(jugador.yaw), c = Math.cos(jugador.yaw);
        deseada.set((nx * c + nz * s) * velocidad, 0, (-nx * s + nz * c) * velocidad);
        jugador.bob += dt * (corriendo ? 11 : 8);
      }
      jugador.vel.lerp(deseada, Math.min(1, dt * 9));
      jugador.pos.addScaledVector(jugador.vel, dt);
      resolverColisiones(jugador.pos, posAnterior);
    }

    for (const pr of proyectores) {
      if (pr.apertura !== pr.objetivo) {
        pr.apertura = clamp(pr.apertura + Math.sign(pr.objetivo - pr.apertura) * dt / 1.1, 0, 1);
        const k = suave(pr.apertura);
        pr.pantalla.visible = pr.barra.visible = pr.haz.visible = pr.apertura > 0.02;
        pr.pantalla.scale.y = Math.max(0.01, k);
        pr.pantalla.position.y = 3.3 - 1.04 * k;
        pr.barra.position.y = 3.3 - 2.08 * k;
        pr.haz.material.opacity = 0.07 * k;
      }
    }
    if (!jugador.enSuelo) {
      jugador.velY -= 22 * dt; // gravedad
      jugador.altura += jugador.velY * dt;
      if (jugador.altura <= 0) { jugador.altura = 0; jugador.velY = 0; jugador.enSuelo = true; }
    }
    actualizarAvatarYCamara(dt, t, jugador.pos.clone().sub(posAnterior));
    chequeoProximidad(t);
    if (sombras && (contadorFotograma++ % 6 === 0)) renderer.shadowMap.needsUpdate = true;
    post.render();
    // ventana de 1,2 s para la resolución adaptativa (sin coste por frame)
    const ahoraMs = performance.now();
    acumMs += ahoraMs - ultimoMs; ultimoMs = ahoraMs; acumFrames++;
    if (acumMs >= 1200 && acumFrames > 4) {
      const mediaMs = acumMs / acumFrames;
      fpsAprox = Math.max(1, Math.round(1000 / mediaMs));
      if (mediaMs > 22 && ratioActual > ratioMin) {
        ratioActual = Math.max(ratioMin, ratioActual - 0.25); ventanasBuenas = 0; redimensionar();
      } else if (mediaMs < 11 && ratioActual < ratioMax) {
        if (++ventanasBuenas >= 2) { ratioActual = Math.min(ratioMax, ratioActual + 0.25); ventanasBuenas = 0; redimensionar(); }
      } else ventanasBuenas = 0;
      const lodObjetivo = mediaMs > 30 ? 2 : mediaMs > 22 ? 1 : 0;
      if (lodObjetivo !== nivelLOD) { nivelLOD = lodObjetivo;
        mallaContacto.visible = nivelLOD < 2; post.setNivel(nivelLOD); }
      acumMs = 0; acumFrames = 0;
    }
  }
  fotograma();

  // Refresco en sitio: aplica solo lo que cambió, sin reconstruir la escena.
  function actualizarEstado(nuevo) {
    if (!nuevo || destruido) return;
    if (nuevo.tokens) {
      const firma = JSON.stringify(normalizarTokens(nuevo.tokens));
      if (firma !== pantallaTokens.firma) {
        pantallaTokens.firma = firma;
        dibujarTokens(pantallaTokens, nuevo.tokens);
      }
    }
    if (Array.isArray(nuevo.proyectos) && nuevo.proyectos.length) {
      proyectosDatos = nuevo.proyectos;
      for (const piz of pizarrasVivas) {
        const proyecto = proyectosDatos.find(pr => pr.id === piz.proyecto.id) || piz.proyecto;
        if (JSON.stringify(proyecto) === JSON.stringify(piz.proyecto)) continue;
        piz.proyecto = proyecto;
        const vieja = piz.tablero.material.map;
        piz.tablero.material.map = texturaPizarra(proyecto, piz.extra);
        piz.tablero.material.needsUpdate = true;
        if (vieja) vieja.dispose();
        piz.marco.material.color.set(proyecto.color || '#7c3aed');
        piz.tablero.userData.seleccion = { tipo: 'proyecto', datos: proyecto };
        piz.marco.userData.seleccion = { tipo: 'proyecto', datos: proyecto };
      }
    }
    if (Array.isArray(nuevo.agentes)) {
      agentesDatos = soloRoster(nuevo.agentes).slice(0, 17);
      agentes.forEach((ag, i) => {
        const datos = agentesDatos.find(a => a.id === ag.datos.id) || agentesDatos[i];
        if (!datos || JSON.stringify(datos) === JSON.stringify(ag.datos)) return;
        const tareaCambio = datos.tarea && datos.tarea !== ag.datos.tarea;
        const tareaSistema = /^(?:Bloqueada por Gojo;|Reasignada por Gojo a )/i.test(String(datos.tarea || ''));
        if (ag.datos.tareaAbierta === true && datos.tareaAbierta === false &&
            datos.ultimoTipo === 'fin' && !tareaSistema) {
          ag.celebracionPendiente = true;
        }
        const nombreCambio = datos.nombre !== ag.datos.nombre || datos.estado !== ag.datos.estado || datos.color !== ag.datos.color;
        Object.assign(ag.datos, datos);
        ag.insignia.material.color.set(COLOR_ESTADO[datos.estado] || datos.color || '#22c55e');
        ag.anilloEstado.material.color.set(COLOR_ESTADO[datos.estado] || datos.color || '#22c55e');
        if (nombreCambio || datos.terminaEn !== undefined) {
          ag.nombreInfo.cuentaTexto = dibujarNombre(ag.nombreInfo, ag.datos);
        }
        const pantalla = pantallas[i];
        if (pantalla) { pantalla.agente = ag.datos; pantalla.proyecto = proyectoPorId(datos.proyecto); dibujarPantalla(pantalla); }
        if (tareaCambio) mostrarBurbuja(ag, datos.tarea, reloj.elapsedTime, 4);
      });
    }

    { // panel mural: refresco en sitio si agentes/proyectos cambiaron
      const firma = JSON.stringify([agentesDatos.map(a => [a.id, a.proyecto, a.estado, a.tarea, a.progreso, a.terminaEn]),
        proyectosDatos.map(pr => [pr.id, pr.nombre, pr.color])]);
      if (firma !== pantallaProyectos.firma) {
        pantallaProyectos.firma = firma;
        dibujarPanelProyectos(pantallaProyectos, agentesDatos, proyectosDatos);
        panelProyectos.userData.seleccion = { tipo: 'proyecto', datos: proyectoPrincipal() };
        marcoProyectos.userData.seleccion = panelProyectos.userData.seleccion;
      }
    }
  }

  function dispose() {
    if (destruido) return;
    destruido = true;
    exteriorValencia?.dispose(); exteriorValencia = null;
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', alPulsarTecla);
    window.removeEventListener('keyup', alSoltarTecla);
    window.removeEventListener('blur', alPerderFoco);
    window.removeEventListener('resize', redimensionar); post.dispose();
    if (observador) observador.disconnect();
    canvas.removeEventListener('pointerdown', alBajar);
    canvas.removeEventListener('pointermove', alMover);
    canvas.removeEventListener('pointerup', alSubir);
    canvas.removeEventListener('pointercancel', alCancelar);
    canvas.removeEventListener('contextmenu', sinMenu);
    canvas.removeEventListener('wheel', alRueda);
    punteros.clear(); pellizco = null;
    joyBase.remove(); btnSaltar.remove(); btnProyector.remove();
    for (const av of personasVivas.values()) quitarPersona(av);
    personasVivas.clear();
    geoAnillo.dispose();
    // matPersona es el material toon compartido: no disponer.
    scene.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (m.map) m.map.dispose();
          m.dispose();
        }
      }
    });
    renderer.dispose();
  }

  const salaActual = () => {
    const { x, z } = jugador.pos;
    if (z < -15.55 && x < -12.2) return 'terraza';
    if (z < -1.7) return x < -1 ? 'open-space' : x < 8 ? 'proyectos' : 'disenadores';
    if (z > 1.7) return x < -12 ? 'entrada' : x < -5 ? 'cafe' : x < 6 ? 'reuniones' : 'musical';
    return 'pasillo';
  };
  const info = () => ({
    agentes: agentes.length, mesas: MESAS.length,
    drawCalls: renderer.info.render.calls, triangulos: renderer.info.render.triangles,
    sombras, esTactil, calidad: esTactil ? 'movil-sin-sombras' : 'pc-sombra-2048',
    pos: [jugador.pos.x, jugador.pos.z], yaw: jugador.yaw,
    sala: salaActual(), personas: personasVivas.size, altura: jugador.altura, enSuelo: jugador.enSuelo,
    proyectores: proyectores.map(q => [q.id, q.apertura]), planta: [48, 32], terraza: [12, 12],
    objetosConstruidos: objetosConstruidos.length,
    camaraDistancia: camDistSuave, camaraDistanciaObjetivo: camDistObjetivo,
    pixelRatio: ratioActual, fpsAprox, nivelLOD, webgpuDisponible, renderer: 'webgl-aces-srgb',
    avatarPropio: avatarPropio.grupo.visible, nombrePropio, vrm: estadoVRM(),
  });
  return { teletransportar, mirarVista, setPaseoAuto, actualizarEstado, actualizarPersonas, setNombrePropio, ejecutarConstruccion, dispose, info, saltar, alternarProyector };
}
