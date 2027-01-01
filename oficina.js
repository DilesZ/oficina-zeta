// Oficina Zeta — oficina 3D caminable (Three.js, todo procedural, sin assets externos).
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
import { modeloAgente } from './agent-models.js';
import { cuentaAtras } from './cuenta-atras.js';
import { normalizarTokens, fmtMillones, fmtFechaTokens } from './tokens.js';

const PALETA = ['#e11d48', '#7c3aed', '#0891b2', '#059669', '#d97706', '#2563eb', '#db2777', '#65a30d',
  '#0d9488', '#9333ea', '#ea580c', '#0284c7', '#dc2626', '#16a34a', '#ca8a04', '#4f46e5'];
const COLOR_ESTADO = { trabajando: '#22c55e', reunion: '#f59e0b', descanso: '#38bdf8' };
const PIELES = ['#f2c79b', '#e0ac7e', '#c68642', '#8d5524', '#ffdbac', '#e8b88a', '#a0663a', '#f0c8a0',
  '#eab892', '#b97a4e', '#6f4423', '#f5d3ae', '#d99e6a', '#96613a', '#ffcf9e', '#7c4f2a'];
const PELOS = ['#2b2118', '#4a2f1d', '#111111', '#7a4a21', '#b8b0a4', '#3a3a3a', '#8a3324', '#20242e',
  '#5c3a21', '#191410', '#a67c52', '#33302c', '#6e2b1e', '#241a12', '#8c8578', '#402e1f'];
const FRASES = ['Compilando…', 'Revisando QA ✓', '¡Casi listo!', 'Un café y sigo ☕', 'En bucle de mejora…', 'Verificando en vivo…'];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const suave = t => t * t * (3 - 2 * t);
function anguloCorto(a, b) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }
function semilla(txt) { let h = 2166136261; for (let i = 0; i < String(txt).length; i++) { h ^= String(txt).charCodeAt(i); h = Math.imul(h, 16777619); } return () => { h = Math.imul(h ^ (h >>> 15), 2246822519); h ^= h >>> 13; return ((h >>> 0) % 10000) / 10000; }; }

// ---------- texturas procedurales (canvas) ----------
function lienzo(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function textura(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
function redondeado(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function recorta(txt, n) { txt = String(txt || ''); return txt.length > n ? txt.slice(0, n - 1) + '…' : txt; }

function texturaSuelo() {
  const [c, x] = lienzo(512, 512); const rnd = semilla('suelo');
  x.fillStyle = '#9a6b42'; x.fillRect(0, 0, 512, 512);
  const alto = 64;
  for (let f = 0; f < 8; f++) {
    let px = -Math.floor(rnd() * 120);
    while (px < 512) {
      const w = 150 + rnd() * 170, tono = 0.88 + rnd() * 0.28;
      x.fillStyle = `rgb(${Math.floor(168 * tono)},${Math.floor(116 * tono)},${Math.floor(72 * tono)})`;
      x.fillRect(px + 1, f * alto + 1, w - 2, alto - 2);
      x.strokeStyle = 'rgba(90,55,25,.35)'; x.lineWidth = 1;
      for (let v = 0; v < 4; v++) { const vy = f * alto + 8 + rnd() * (alto - 16); x.beginPath(); x.moveTo(px + 4, vy); x.bezierCurveTo(px + w * .3, vy + rnd() * 4 - 2, px + w * .7, vy + rnd() * 4 - 2, px + w - 4, vy); x.stroke(); }
      px += w;
    }
  }
  const t = textura(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(7, 5); return t;
}

function texturaCielo() {
  const [c, x] = lienzo(1024, 384); const rnd = semilla('cielo');
  const g = x.createLinearGradient(0, 0, 0, 384);
  g.addColorStop(0, '#7ec8e3'); g.addColorStop(.55, '#cfe9ef'); g.addColorStop(.82, '#f7ddae'); g.addColorStop(1, '#f2c48d');
  x.fillStyle = g; x.fillRect(0, 0, 1024, 384);
  const sol = x.createRadialGradient(790, 88, 8, 790, 88, 150);
  sol.addColorStop(0, 'rgba(255,248,210,.95)'); sol.addColorStop(.25, 'rgba(255,226,150,.55)'); sol.addColorStop(1, 'rgba(255,226,150,0)');
  x.fillStyle = sol; x.fillRect(0, 0, 1024, 384);
  x.fillStyle = '#fff6d8'; x.beginPath(); x.arc(790, 88, 34, 0, 7); x.fill();
  x.fillStyle = 'rgba(255,255,255,.75)';
  for (let i = 0; i < 9; i++) { const cx = rnd() * 1024, cy = 30 + rnd() * 110; for (let j = 0; j < 4; j++) { x.beginPath(); x.ellipse(cx + j * 34 - 50, cy + rnd() * 10, 42, 14, 0, 0, 7); x.fill(); } }
  // silueta de ciudad + arbolado
  let px = 0;
  while (px < 1024) { const w = 46 + rnd() * 80, h = 60 + rnd() * 130; x.fillStyle = `rgba(92,110,140,${.45 + rnd() * .3})`; x.fillRect(px, 384 - h, w, h);
    x.fillStyle = 'rgba(255,240,190,.8)'; for (let v = 0; v < 14; v++) if (rnd() > .45) x.fillRect(px + 6 + rnd() * (w - 14), 384 - h + 8 + rnd() * (h - 18), 5, 7);
    px += w + 4; }
  x.fillStyle = 'rgba(74,120,72,.85)';
  for (let i = 0; i < 46; i++) { x.beginPath(); x.arc(rnd() * 1024, 356 + rnd() * 26, 15 + rnd() * 22, 0, 7); x.fill(); }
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
  const colores = ['#93c5fd', '#c4b5fd', '#6ee7b7', '#fcd34d', '#f9a8d4', '#e2e8f0'];
  for (let i = 0; i < 11; i++) {
    const y = 44 + i * 14, indent = lineas[(i + p.desfase) % lineas.length];
    x.fillStyle = '#475069'; x.font = '10px ui-monospace,monospace'; x.fillText(String(i + 1 + p.desfase), 50, y + 3);
    let px = 72 + indent * 16;
    const trozos = 2 + Math.floor(rnd() * 3);
    for (let j = 0; j < trozos && px < 300; j++) { const w = 22 + rnd() * 58; x.fillStyle = colores[Math.floor(rnd() * colores.length)]; redondeado(x, px, y - 4, Math.min(w, 308 - px), 7, 3); x.fill(); px += w + 10; }
  }
  if (p.cursor) { x.fillStyle = '#f8fafc'; x.fillRect(72 + lineas[p.desfase % lineas.length] * 16, 44 + 10 * 14 - 5, 7, 11); }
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
  const [c, x] = lienzo(640, 400); const rnd = semilla('piz-' + proyecto.id);
  x.fillStyle = '#fdfcf7'; x.fillRect(0, 0, 640, 400);
  x.strokeStyle = 'rgba(100,116,139,.14)'; x.lineWidth = 1;
  for (let gx = 0; gx <= 640; gx += 32) { x.beginPath(); x.moveTo(gx, 0); x.lineTo(gx, 400); x.stroke(); }
  for (let gy = 0; gy <= 400; gy += 32) { x.beginPath(); x.moveTo(0, gy); x.lineTo(640, gy); x.stroke(); }
  const color = proyecto.color || '#7c3aed';
  x.fillStyle = color; x.fillRect(0, 0, 640, 64);
  x.fillStyle = '#fff'; x.font = '800 30px system-ui,sans-serif';
  x.fillText(recorta(proyecto.nombre, 30), 26, 42);
  if (tituloExtra) { x.font = '600 17px system-ui,sans-serif'; x.globalAlpha = .9; x.fillText(tituloExtra, 26, 60); x.globalAlpha = 1; }
  const datos = (proyecto.diagrama && proyecto.diagrama.length ? proyecto.diagrama : [{ etiqueta: 'Avance', valor: 50 }]).slice(0, 5);
  const y0 = 104, paso = Math.min(56, 250 / datos.length);
  datos.forEach((d, i) => {
    const y = y0 + i * paso, valor = clamp(Number(d.valor) || 0, 0, 100);
    x.fillStyle = '#334155'; x.font = '600 19px system-ui,sans-serif';
    x.fillText(recorta(d.etiqueta, 18), 26, y + 6);
    x.fillStyle = '#e7e5da'; redondeado(x, 210, y - 13, 330, 24, 12); x.fill();
    if (valor > 0) { x.fillStyle = color; redondeado(x, 210, y - 13, Math.max(24, 330 * valor / 100), 24, 12); x.fill(); }
    x.fillStyle = '#1e293b'; x.font = '800 20px system-ui,sans-serif'; x.fillText(valor + '%', 554, y + 7);
  });
  // notas adhesivas + garabato de flecha
  const notas = ['#fde68a', '#fbcfe8', '#bbf7d0'];
  notas.forEach((col, i) => { x.save(); x.translate(52 + i * 78, 348); x.rotate((rnd() - .5) * .16); x.fillStyle = col; x.fillRect(-32, -22, 64, 46);
    x.strokeStyle = 'rgba(51,65,85,.55)'; for (let l = 0; l < 3; l++) { x.beginPath(); x.moveTo(-24, -10 + l * 11); x.lineTo(14 + rnd() * 10, -10 + l * 11); x.stroke(); } x.restore(); });
  x.strokeStyle = color; x.lineWidth = 4; x.beginPath(); x.moveTo(330, 366); x.bezierCurveTo(420, 330, 480, 372, 560, 338); x.stroke();
  x.fillStyle = color; x.beginPath(); x.moveTo(560, 338); x.lineTo(540, 334); x.lineTo(550, 352); x.closePath(); x.fill();
  x.fillStyle = '#64748b'; x.font = '600 15px system-ui,sans-serif'; x.fillText('toca la pizarra para ver la ficha', 386, 388);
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
  const [c, x] = lienzo(256, 340); const rnd = semilla('poster' + i);
  const fondos = [['#312e5f', '#f59e0b', 'ZETA'], ['#0f3d3e', '#5eead4', 'CREA'], ['#4a1d3f', '#f9a8d4', 'JUEGA']][i % 3];
  x.fillStyle = fondos[0]; x.fillRect(0, 0, 256, 340);
  for (let j = 0; j < 26; j++) { x.fillStyle = `hsla(${rnd() * 360},80%,72%,.8)`; x.beginPath(); x.arc(rnd() * 256, rnd() * 240, 2 + rnd() * 5, 0, 7); x.fill(); }
  x.fillStyle = fondos[1]; x.beginPath(); x.arc(128, 128, 62, 0, 7); x.fill();
  x.fillStyle = fondos[0]; x.beginPath(); x.arc(152, 108, 54, 0, 7); x.fill();
  x.fillStyle = '#fff'; x.font = '900 44px system-ui,sans-serif'; x.textAlign = 'center'; x.fillText(fondos[2], 128, 292); x.textAlign = 'left';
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
const COLOR_CUENTA = { normal: '#34d399', urgente: '#fbbf24', vencido: '#f87171' };
function dibujarNombre(info, agente) {
  const x = info.ctx; x.clearRect(0, 0, 320, 128);
  x.fillStyle = 'rgba(24,20,38,.82)'; redondeado(x, 34, 6, 252, 52, 26); x.fill();
  x.fillStyle = COLOR_ESTADO[agente.estado] || agente.color || '#22c55e';
  x.beginPath(); x.arc(66, 32, 10, 0, 7); x.fill();
  x.fillStyle = '#fff'; x.font = '700 29px system-ui,sans-serif'; x.textAlign = 'center';
  x.fillText(recorta(agente.nombre, 14), 178, 42);
  const cuenta = cuentaAtras(agente);
  if (cuenta) {
    x.fillStyle = 'rgba(24,20,38,.88)'; redondeado(x, 62, 64, 196, 38, 19); x.fill();
    x.strokeStyle = COLOR_CUENTA[cuenta.clase]; x.lineWidth = 2.5;
    redondeado(x, 62, 64, 196, 38, 19); x.stroke();
    x.fillStyle = COLOR_CUENTA[cuenta.clase]; x.font = '800 23px ui-monospace,monospace';
    x.fillText(cuenta.texto, 160, 90);
  }
  x.fillStyle = 'rgba(24,20,38,.82)'; x.beginPath();
  x.moveTo(148, cuenta ? 102 : 56); x.lineTo(172, cuenta ? 102 : 56); x.lineTo(160, cuenta ? 122 : 76);
  x.closePath(); x.fill();
  x.textAlign = 'left'; info.tex.needsUpdate = true;
  return cuenta ? cuenta.texto : '';
}
function crearNombre(agente) {
  const [c, ctx] = lienzo(320, 128);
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
    const col = new THREE.Color(o.color || '#ffffff');
    const n = geom.attributes.position.count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
    geom.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    this.partes.push(geom); return this;
  }
  caja(w, h, d, x, y, z, o) { return this.add(new THREE.BoxGeometry(w, h, d), x, y, z, o); }
  cil(r1, r2, h, x, y, z, o = {}) { return this.add(new THREE.CylinderGeometry(r1, r2, h, o.seg || 14), x, y, z, o); }
  esf(r, x, y, z, o = {}) { return this.add(new THREE.SphereGeometry(r, o.seg || 14, 10), x, y, z, o); }
  ico(r, x, y, z, o = {}) { return this.add(new THREE.IcosahedronGeometry(r, 1), x, y, z, o); }
  cono(r, h, x, y, z, o = {}) { return this.add(new THREE.ConeGeometry(r, h, o.seg || 16, 1, true), x, y, z, o); }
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

// ---------- planta ----------
  // 16 mesas: 4 filas de 4 en el open space. Pasillos entre filas a
// z = mesa.z + 1.62 (detrás de la silla), columna oeste x=-12.25 y este x=0.9.
const MESAS = [];
for (const z of [-5.4, -2.8, -0.2, 2.4]) for (const x of [-10.5, -7.5, -4.5, -1.5]) MESAS.push({ x, z });
// Dieciséis puestos individuales y seis sillas libres en la mesa de reunión.
const PUESTOS = [
  ...MESAS.map(mesa => ({ mesa, x: mesa.x, z: mesa.z + 0.95, yaw: 0, reunion: false })),
  ...Array.from({ length: 6 }, (_, i) => {
    const a = i / 8 * Math.PI * 2 + 0.39;
    const x = 8 + Math.cos(a) * 2.85, z = 5 + Math.sin(a) * 1.75;
    return { mesa: { x, z: z - 0.95 }, x, z, yaw: Math.atan2(x - 8, z - 5), reunion: true };
  }),
];
// huecos de pizarra en la sala de proyectos (7) + 1 en reuniones
const PIZARRAS = [
  { x: 4.6, z: -9.94, ry: 0, frente: [4.6, -8.1] },
  { x: 8.0, z: -9.94, ry: 0, frente: [8.0, -8.1] },
  { x: 11.4, z: -9.94, ry: 0, frente: [11.4, -8.1] },
  { x: 13.94, z: -7.2, ry: -Math.PI / 2, frente: [12.1, -7.2] },
  { x: 13.94, z: -3.6, ry: -Math.PI / 2, frente: [12.1, -3.6] },
  { x: 2.2, z: -7.6, ry: Math.PI / 2, frente: [3.9, -7.6] },
  { x: 2.2, z: -4.6, ry: Math.PI / 2, frente: [3.9, -4.6] },
];
const SALAS = {
  'entrada': { pos: [-4.2, 8.4], yaw: 0, pitch: -0.04 }, // hueco para la cámara 3ª persona, sin sofá delante
  'open-space': { pos: [-6, 5.2], yaw: 0.1, pitch: -0.08 },
  'proyectos': { pos: [8, -1.7], yaw: 0, pitch: -0.03 },
  'reuniones': { pos: [4.6, 5], yaw: -Math.PI / 2, pitch: -0.08 }, // lejos del tabique: cámara detrás sin acortar tanto
  'cafe': { pos: [-7.4, -6.35], yaw: 0.55, pitch: -0.05 },
};

export function iniciarOficina({ canvas, estado, onSeleccion } = {}) {
  estado = estado || {};
  let agentesDatos = (estado.agentes && estado.agentes.length ? estado.agentes : [
    { id: 'zeta', nombre: 'Zeta', rol: 'Coordinador', proyecto: 'demo', estado: 'trabajando', tarea: 'Coordinando el enjambre', color: PALETA[0], mesa: 0 },
  ]).slice(0, PUESTOS.length);
  let proyectosDatos = (estado.proyectos && estado.proyectos.length ? estado.proyectos : [
    { id: 'demo', nombre: 'Proyecto demo', color: '#7c3aed', diagrama: [{ etiqueta: 'Avance', valor: 60 }] },
  ]);
  const proyectoPorId = id => proyectosDatos.find(p => p.id === id) || proyectosDatos[0];
  const avisar = (tipo, datos) => { try { if (onSeleccion) onSeleccion(tipo, datos); } catch (e) { /* la UI no debe romper la escena */ } };

  const esTactil = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  const sombras = !esTactil; // tier alto: una luz con sombra 1024; móvil sin sombras
  renderer.shadowMap.enabled = sombras;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#f2ddba');
  scene.fog = new THREE.Fog('#f2ddba', 26, 60);
  const camera = new THREE.PerspectiveCamera(68, 1, 0.08, 80);
  camera.rotation.order = 'YXZ';

  // luz cálida
  scene.add(new THREE.HemisphereLight('#fff3e0', '#8a6a4f', 1.05));
  const sol = new THREE.DirectionalLight('#ffd9a0', 2.0);
  sol.position.set(-11, 3.1, -7); sol.target.position.set(4, 0, 3);
  if (sombras) {
    sol.castShadow = true; sol.shadow.mapSize.set(1024, 1024);
    Object.assign(sol.shadow.camera, { left: -16, right: 16, top: 13, bottom: -13, near: 0.5, far: 40 });
    sol.shadow.bias = -0.0006; sol.shadow.normalBias = 0.03; sol.shadow.camera.updateProjectionMatrix();
  }
  scene.add(sol, sol.target);
  const relleno = new THREE.DirectionalLight('#ffe8c8', 0.45); relleno.position.set(10, 3, 8); scene.add(relleno);
  for (const [x, y, z, i] of [[8, 2.85, -5, 11], [8, 2.85, 5, 9], [-10.6, 2.7, -7.6, 7], [-6, 2.9, 0.4, 9]]) {
    const p = new THREE.PointLight('#ffca7a', i, 13, 1.7); p.position.set(x, y, z); scene.add(p);
  }

  const matMate = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.0 });
  const matPlano = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
  const matMetal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.55 });
  const matLuz = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const mate = new Cubo(), plano = new Cubo(), metal = new Cubo(), luz = new Cubo();
  const colisiones = []; // AABB {x0,x1,z0,z1,altura} (altura: para la cámara 3ª persona)
  const col = (x, z, hw, hd, altura = 1.0) => colisiones.push({ x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd, altura });
  const clicables = [];
  const pantallas = [];
  const pizarrasVivas = []; // {mesh, proyecto, frente:Vector3, normal:Vector3, ultimoAviso}

  // ----- suelo, alfombras, techo -----
  const suelo = new THREE.Mesh(new THREE.PlaneGeometry(28.4, 20.4),
    new THREE.MeshStandardMaterial({ map: texturaSuelo(), roughness: 0.75 }));
  suelo.rotation.x = -Math.PI / 2; suelo.receiveShadow = sombras; scene.add(suelo);
  const alfombra = (w, d, x, z, color, borde) => {
    const [c, ctx] = lienzo(256, 256);
    ctx.fillStyle = color; ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = borde; ctx.lineWidth = 14; ctx.strokeRect(14, 14, 228, 228);
    ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 3; ctx.strokeRect(38, 38, 180, 180);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: textura(c), roughness: 1 }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.012, z); m.receiveShadow = sombras; scene.add(m);
  };
  alfombra(13.5, 10.6, -6, -1.35, '#5b4a8a', '#e8b04b');     // open space (16 mesas)
  alfombra(8.6, 6.4, 8, -5.2, '#2e6f6a', '#f2ddba');          // proyectos
  alfombra(7.6, 5.6, 8, 5, '#8a4a5b', '#f2ddba');             // reuniones
  alfombra(5.2, 3.1, -10.9, -8.25, '#b06a35', '#f7e3c2');     // café
  mate.caja(28.4, 0.18, 20.4, 0, 3.52, 0, { color: '#f3e9d7' }); // techo
  for (const bx of [-11, -6, -1, 4, 9]) mate.caja(0.28, 0.24, 20.2, bx, 3.32, 0, { color: '#8a5a34' }); // vigas

  // ----- paredes (con huecos de ventana al oeste y norte) -----
  const PARED = '#f0e2cb', PARED2 = '#e6d3b3', ZOCALO = '#7a4a2c';
  const pared = (w, h, d, x, y, z, color = PARED) => { mate.caja(w, h, d, x, y, z, { color }); };
  // sur (z=10) y este (x=14): macizas, con franja de color
  pared(28.4, 3.45, 0.24, 0, 1.72, 10.12); pared(0.24, 3.45, 20.4, 14.12, 1.72, 0);
  mate.caja(28.4, 0.5, 0.26, 0, 3.18, 10.12, { color: '#5b4a8a' });
  mate.caja(0.26, 0.5, 20.4, 14.12, 3.18, 0, { color: '#2e6f6a' });
  // norte (z=-10): ventanas en la mitad oeste (café/open), maciza en proyectos
  pared(14.2, 3.45, 0.24, 7.1, 1.72, -10.12);
  pared(14.2, 0.85, 0.24, -7.1, 0.42, -10.12); pared(14.2, 0.55, 0.24, -7.1, 3.17, -10.12);
  for (let i = 0; i <= 4; i++) pared(0.24, 2.05, 0.24, -14.1 + i * 3.55, 1.87, -10.12, PARED2);
  // oeste (x=-14): ventanal
  pared(0.24, 0.85, 20.4, -14.12, 0.42, 0); pared(0.24, 0.55, 20.4, -14.12, 3.17, 0);
  for (let i = 0; i <= 5; i++) pared(0.24, 2.05, 0.24, -14.12, 1.87, -10.1 + i * 4.04, PARED2);
  // cielo tras los ventanales
  const cieloTex = texturaCielo();
  const cieloN = new THREE.Mesh(new THREE.PlaneGeometry(15, 2.6), new THREE.MeshBasicMaterial({ map: cieloTex, toneMapped: false }));
  cieloN.position.set(-7.1, 1.9, -10.75); scene.add(cieloN);
  const cieloO = new THREE.Mesh(new THREE.PlaneGeometry(21, 2.6), new THREE.MeshBasicMaterial({ map: cieloTex, toneMapped: false }));
  cieloO.rotation.y = Math.PI / 2; cieloO.position.set(-14.75, 1.9, 0); scene.add(cieloO);
  // marcos de ventana
  for (let i = 0; i < 4; i++) { const x = -12.3 + i * 3.55; metal.caja(3.3, 0.07, 0.1, x, 2.88, -10.1, { color: '#4a3b2c' }); metal.caja(3.3, 0.07, 0.14, x, 0.88, -10.05, { color: '#4a3b2c' }); }
  for (let i = 0; i < 5; i++) { const z = -8.1 + i * 4.04; metal.caja(0.1, 0.07, 3.8, -14.1, 2.88, z, { color: '#4a3b2c' }); metal.caja(0.14, 0.07, 3.8, -14.05, 0.88, z, { color: '#4a3b2c' }); }
  // zócalos
  mate.caja(28, 0.16, 0.06, 0, 0.08, 9.97, { color: ZOCALO }); mate.caja(0.06, 0.16, 20, 13.97, 0.08, 0, { color: ZOCALO });

  // tabiques: vertical x=2 (puertas a proyectos z≈-1.5 y reuniones z≈3.7), horizontal z=0 este (puerta x≈9.7)
  const tabiqueV = (z0, z1) => { const d = z1 - z0; pared(0.18, 3.45, d, 2, 1.72, (z0 + z1) / 2, '#ead9bd'); col(2, (z0 + z1) / 2, 0.16, d / 2, 3.45); };
  const tabiqueH = (x0, x1) => { const w = x1 - x0; pared(w, 3.45, 0.18, (x0 + x1) / 2, 1.72, 0, '#ead9bd'); col((x0 + x1) / 2, 0, w / 2, 0.16, 3.45); };
  tabiqueV(-10, -2.3); tabiqueV(-0.7, 2.9); tabiqueV(4.5, 10);
  tabiqueH(2, 8.9); tabiqueH(10.5, 14);
  for (const [x, z, ry] of [[2, -1.5, Math.PI / 2], [2, 3.7, Math.PI / 2], [9.7, 0, 0]]) { // marcos de puerta
    mate.caja(1.75, 0.16, 0.26, x, 2.62, z, { color: '#8a5a34', ry });
    luz.caja(1.6, 0.05, 0.05, x, 2.5, z, { color: '#ffd9a0', ry });
  }
  // letreros de sala
  const letrero = (txt, color, x, y, z, ry) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.4), new THREE.MeshBasicMaterial({ map: texturaLetrero(txt, color), transparent: true, toneMapped: false }));
    m.position.set(x, y, z); m.rotation.y = ry; scene.add(m);
  };
  letrero('PROYECTOS', '#2dd4bf', 1.88, 2.95, -1.5, -Math.PI / 2);
  letrero('REUNIONES', '#f9a8d4', 1.88, 2.95, 3.7, -Math.PI / 2);
  letrero('CAFÉ', '#fbbf24', -10.9, 2.95, -9.85, 0);
  letrero('OFICINA ZETA', '#a78bfa', -5, 2.7, 9.86, Math.PI);
  // pantalla luminosa de tokens en el tabique este del open space
  const pantallaTokens = crearPantallaTokens(estado.tokens);
  const marcoTokens = new THREE.Mesh(new THREE.BoxGeometry(3.9, 1.95, 0.08),
    new THREE.MeshStandardMaterial({ color: '#1e1b3a', roughness: 0.4 }));
  marcoTokens.position.set(1.86, 1.95, 7.1); marcoTokens.rotation.y = -Math.PI / 2; scene.add(marcoTokens);
  const panelTokens = new THREE.Mesh(new THREE.PlaneGeometry(3.72, 1.74),
    new THREE.MeshBasicMaterial({ map: pantallaTokens.tex, toneMapped: false }));
  panelTokens.position.set(1.8, 1.95, 7.1); panelTokens.rotation.y = -Math.PI / 2; scene.add(panelTokens);

  // ----- lámparas colgantes -----
  const lampara = (x, z) => {
    metal.cil(0.015, 0.015, 0.55, x, 3.16, z, { color: '#3a3230' });
    mate.cono(0.34, 0.3, x, 2.78, z, { color: '#2f2a3d' });
    luz.esf(0.11, x, 2.66, z, { color: '#ffe2ae' });
  };
  for (const [x, z] of [[-9, -5.2], [-3, -5.2], [-9, -0.4], [-3, -0.4], [-9, 2.6], [-3, 2.6], [5, -5], [11, -5], [8, 5], [-10.9, -7.6], [-5, 7.6]]) lampara(x, z);
  // lámparas de pie
  const lamparaPie = (x, z) => {
    metal.cil(0.16, 0.2, 0.04, x, 0.02, z, { color: '#3a3230' }); metal.cil(0.025, 0.025, 1.5, x, 0.78, z, { color: '#3a3230' });
    mate.cil(0.2, 0.26, 0.34, x, 1.62, z, { color: '#f2c48d' }); luz.esf(0.09, x, 1.56, z, { color: '#ffe9bd' });
    col(x, z, 0.22, 0.22);
  };
  lamparaPie(-12.9, 4.6); lamparaPie(13.1, 8.9); lamparaPie(0.9, 8.9);

  // ----- plantas -----
  const planta = (x, z, s = 1) => {
    mate.cil(0.24 * s, 0.18 * s, 0.42 * s, x, 0.21 * s, z, { color: '#b85c38' });
    mate.cil(0.035 * s, 0.05 * s, 0.7 * s, x, 0.7 * s, z, { color: '#6b4a2c' });
    const verdes = ['#3f7d3a', '#4c9141', '#356b31', '#5aa64b'];
    const rnd = semilla('planta' + x + ',' + z);
    for (let i = 0; i < 6; i++) plano.ico((0.3 + rnd() * 0.22) * s, x + (rnd() - .5) * 0.55 * s, (1.05 + rnd() * 0.55) * s, z + (rnd() - .5) * 0.55 * s, { color: verdes[i % 4], ry: rnd() * 3 });
    col(x, z, 0.3 * s, 0.3 * s);
  };
  planta(-13.2, -9.2, 1.25); planta(1.1, -9.2, 1.1); planta(13.2, -9.2, 1.2); planta(13.2, -1.1, 1.0);
  planta(-13.2, 9.1, 1.2); planta(1.1, 9.2, 1.0); planta(13.2, 1.1, 0.95); planta(-13.3, -4.9, 0.9);
  planta(-8.6, -9.25, 0.85); planta(3.1, 9.2, 0.9);

  // ----- mesas del open space (16) con PC, silla, teclado -----
  const agenteEnMesa = i => agentesDatos[i] || null;
  MESAS.forEach((mesa, i) => {
    const ag = agenteEnMesa(i);
    const acento = ag ? (ag.color || PALETA[i % PALETA.length]) : '#94a3b8';
    mate.caja(2.0, 0.07, 0.95, mesa.x, 0.74, mesa.z, { color: '#c98d54' });                    // tablero
    mate.caja(2.0, 0.05, 0.95, mesa.x, 0.7, mesa.z, { color: '#a96f3d' });
    for (const dx of [-0.9, 0.9]) metal.caja(0.07, 0.7, 0.8, mesa.x + dx, 0.35, mesa.z, { color: '#45404e' });
    mate.caja(0.5, 0.03, 0.34, mesa.x - 0.68, 0.79, mesa.z + 0.12, { color: '#f5efe2' });     // papeles
    mate.cil(0.045, 0.04, 0.11, mesa.x + 0.78, 0.83, mesa.z + 0.22, { color: acento });       // taza
    plano.ico(0.09, mesa.x + 0.82, 0.95, mesa.z - 0.3, { color: '#4c9141' });                  // plantita
    mate.cil(0.06, 0.05, 0.1, mesa.x + 0.82, 0.83, mesa.z - 0.3, { color: '#b85c38' });
    // monitor + pantalla emisiva
    metal.caja(0.34, 0.03, 0.24, mesa.x, 0.79, mesa.z - 0.28, { color: '#2b2833' });
    metal.caja(0.07, 0.34, 0.05, mesa.x, 0.97, mesa.z - 0.3, { color: '#2b2833' });
    mate.caja(1.02, 0.62, 0.05, mesa.x, 1.18, mesa.z - 0.3, { color: '#23202c' });
    luz.caja(1.02, 0.035, 0.055, mesa.x, 0.885, mesa.z - 0.3, { color: acento });
    if (ag) {
      const p = crearPantalla(ag, proyectoPorId(ag.proyecto)); pantallas.push(p);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.54),
        new THREE.MeshBasicMaterial({ map: p.tex, toneMapped: false }));
      scr.position.set(mesa.x, 1.18, mesa.z - 0.27); scene.add(scr);
      scr.userData.seleccion = { tipo: 'agente', datos: ag }; clicables.push(scr);
    }
    mate.caja(0.78, 0.035, 0.28, mesa.x, 0.795, mesa.z + 0.18, { color: '#ece5d8' });         // teclado
    for (let f = 0; f < 3; f++) for (let tcl = 0; tcl < 9; tcl++)
      mate.caja(0.062, 0.018, 0.055, mesa.x - 0.32 + tcl * 0.08, 0.82, mesa.z + 0.1 + f * 0.08, { color: f === 1 && tcl === 4 ? acento : '#cfc6b4' });
    mate.esf(0.05, mesa.x + 0.55, 0.81, mesa.z + 0.18, { color: '#3a3644', sy: 0.55 });       // ratón
    // silla
    const sz = mesa.z + 0.95;
    mate.caja(0.56, 0.09, 0.54, mesa.x, 0.47, sz, { color: acento });
    mate.caja(0.54, 0.68, 0.09, mesa.x, 0.92, sz + 0.27, { color: acento, rx: 0.1 });
    metal.cil(0.035, 0.035, 0.42, mesa.x, 0.24, sz, { color: '#45404e' });
    for (let r = 0; r < 5; r++) { const a = r / 5 * Math.PI * 2; metal.caja(0.34, 0.04, 0.06, mesa.x + Math.cos(a) * 0.17, 0.05, sz + Math.sin(a) * 0.17, { color: '#45404e', ry: -a }); }
    col(mesa.x, mesa.z, 1.05, 0.55, 1.5); col(mesa.x, sz, 0.34, 0.4, 1.26);
  });

  // ----- pizarras de proyecto -----
  const ponerPizarra = (hueco, proyecto, extra) => {
    const grupo = new THREE.Group(); grupo.position.set(hueco.x, 0, hueco.z); grupo.rotation.y = hueco.ry;
    const marco = new THREE.Mesh(new THREE.BoxGeometry(3.06, 1.96, 0.07),
      new THREE.MeshStandardMaterial({ color: proyecto.color || '#7c3aed', roughness: 0.6 }));
    marco.position.y = 1.78; grupo.add(marco);
    const tablero = new THREE.Mesh(new THREE.PlaneGeometry(2.92, 1.82),
      new THREE.MeshBasicMaterial({ map: texturaPizarra(proyecto, extra), toneMapped: false }));
    tablero.position.set(0, 1.78, 0.045); grupo.add(tablero);
    const repisa = new THREE.Mesh(new THREE.BoxGeometry(3.06, 0.05, 0.14),
      new THREE.MeshStandardMaterial({ color: '#8a5a34', roughness: 0.8 }));
    repisa.position.set(0, 0.78, 0.08); grupo.add(repisa);
    scene.add(grupo);
    tablero.userData.seleccion = { tipo: 'proyecto', datos: proyecto };
    marco.userData.seleccion = { tipo: 'proyecto', datos: proyecto };
    clicables.push(tablero, marco);
    const normal = new THREE.Vector3(Math.sin(hueco.ry), 0, Math.cos(hueco.ry));
    pizarrasVivas.push({ proyecto, tablero, marco, extra, frente: new THREE.Vector3(hueco.frente[0], 1.6, hueco.frente[1]), normal, ultimoAviso: -99 });
    return grupo;
  };
  PIZARRAS.forEach((hueco, i) => ponerPizarra(hueco, proyectosDatos[i % proyectosDatos.length]));
  // pizarra de reuniones: proyecto destacado (el primero)
  ponerPizarra({ x: 8, z: 0.16, ry: 0, frente: [8, 2.1] }, proyectosDatos[0], 'en reunión hoy · toca para la ficha');

  // ----- sala de reuniones: mesa ovalada + sillas + credenza -----
  mate.cil(1, 1, 0.08, 8, 0.76, 5, { color: '#b57e46', sx: 2.3, sz: 1.15, seg: 28 });
  mate.cil(1, 1, 0.05, 8, 0.71, 5, { color: '#8a5a34', sx: 2.34, sz: 1.19, seg: 28 });
  for (const dx of [-1.5, 1.5]) mate.caja(0.16, 0.7, 1.3, 8 + dx, 0.35, 5, { color: '#6e4525' });
  mate.cil(0.34, 0.34, 0.03, 8, 0.82, 5, { color: '#5b4a8a', seg: 20 }); // centro de mesa
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; mate.cil(0.05, 0.045, 0.09, 8 + Math.cos(a) * 1.55, 0.85, 5 + Math.sin(a) * 0.72, { color: PALETA[i % PALETA.length] }); }
  mate.caja(0.42, 0.03, 0.3, 7.1, 0.82, 4.55, { color: '#f5efe2', ry: 0.4 });
  mate.caja(0.42, 0.03, 0.3, 8.9, 0.82, 5.5, { color: '#f5efe2', ry: -0.3 });
  col(8, 5, 2.35, 1.2);
  const sillaReunion = (x, z, ry, color) => {
    const c = Math.cos(ry), s = Math.sin(ry), rot = (dx, dz) => [x + dx * c + dz * s, z - dx * s + dz * c];
    let [px, pz] = rot(0, 0); mate.caja(0.54, 0.09, 0.52, px, 0.47, pz, { color, ry });
    [px, pz] = rot(0, 0.27); mate.caja(0.52, 0.66, 0.09, px, 0.9, pz, { color, ry });
    metal.cil(0.035, 0.035, 0.42, x, 0.24, z, { color: '#45404e' });
    metal.cil(0.3, 0.34, 0.04, x, 0.03, z, { color: '#45404e' });
    col(x, z, 0.34, 0.34);
  };
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2 + 0.39;
    const x = 8 + Math.cos(a) * 2.85, z = 5 + Math.sin(a) * 1.75;
    sillaReunion(x, z, Math.atan2(-(8 - x), -(5 - z)), PALETA[i % PALETA.length]);
  }
  mate.caja(3.4, 0.72, 0.5, 8, 0.36, 9.62, { color: '#7a4a2c' }); // credenza sur
  mate.caja(3.5, 0.06, 0.56, 8, 0.75, 9.62, { color: '#c98d54' });
  for (let i = 0; i < 7; i++) mate.caja(0.09, 0.42 + (i % 3) * 0.06, 0.3, 6.9 + i * 0.14, 0.99, 9.62, { color: PALETA[i % PALETA.length], rz: i === 6 ? -0.18 : 0 });
  plano.ico(0.22, 9.3, 1.05, 9.62, { color: '#4c9141' }); mate.cil(0.11, 0.09, 0.18, 9.3, 0.87, 9.62, { color: '#b85c38' });
  col(8, 9.62, 1.75, 0.32);

  // ----- rincón de café: sofá, máquina, mesitas -----
  const sofa = (x, z, ry, color) => {
    const c = Math.cos(ry), s = Math.sin(ry), rot = (dx, dz) => [x + dx * c + dz * s, z - dx * s + dz * c];
    let [px, pz] = rot(0, 0); mate.caja(2.5, 0.42, 1.0, px, 0.34, pz, { color, ry });
    [px, pz] = rot(0, 0.42); mate.caja(2.5, 0.85, 0.24, px, 0.72, pz, { color, ry });
    for (const dx of [-1.18, 1.18]) { [px, pz] = rot(dx, 0); mate.caja(0.26, 0.62, 1.0, px, 0.52, pz, { color, ry }); }
    for (const dx of [-0.58, 0.58]) { [px, pz] = rot(dx, -0.08); mate.caja(1.05, 0.16, 0.78, px, 0.6, pz, { color: '#f2ddba', ry }); }
    for (const [dx, col2] of [[-0.85, '#e11d48'], [0.85, '#0891b2']]) { [px, pz] = rot(dx, 0.24); mate.caja(0.42, 0.42, 0.14, px, 0.78, pz, { color: col2, ry, rz: 0.12 }); }
    col(x, z, Math.abs(c) > 0.5 ? 1.35 : 0.6, Math.abs(c) > 0.5 ? 0.6 : 1.35, 1.15);
  };
  sofa(-10.9, -8.55, Math.PI, '#2e6f6a');        // respaldo al norte, mira al sur
  sofa(-6.2, 7.9, 0, '#5b4a8a');                 // lounge de entrada, respaldo al sur, mira al norte
  // mesita de café + tazas + revista
  mate.cil(0.55, 0.55, 0.05, -10.9, 0.44, -7.35, { color: '#c98d54', seg: 22 });
  metal.cil(0.04, 0.04, 0.42, -10.9, 0.21, -7.35, { color: '#45404e' });
  mate.cil(0.05, 0.045, 0.1, -11.15, 0.52, -7.25, { color: '#e11d48' });
  mate.cil(0.05, 0.045, 0.1, -10.65, 0.52, -7.5, { color: '#0891b2' });
  mate.caja(0.34, 0.025, 0.26, -10.9, 0.48, -7.35, { color: '#f59e0b', ry: 0.5 });
  col(-10.9, -7.35, 0.58, 0.58);
  // encimera con máquina de café (pared oeste del rincón)
  mate.caja(0.7, 0.92, 3.2, -13.55, 0.46, -7.6, { color: '#7a4a2c' });
  mate.caja(0.8, 0.06, 3.3, -13.55, 0.95, -7.6, { color: '#e8dcc4' });
  metal.caja(0.52, 0.62, 0.62, -13.55, 1.3, -8.5, { color: '#3a3644' });          // máquina
  metal.caja(0.4, 0.2, 0.44, -13.5, 1.05, -8.5, { color: '#23202c' });
  luz.caja(0.06, 0.06, 0.06, -13.26, 1.48, -8.68, { color: '#34d399' });
  luz.caja(0.06, 0.06, 0.06, -13.26, 1.48, -8.5, { color: '#f87171' });
  mate.cil(0.05, 0.045, 0.1, -13.42, 1.03, -8.5, { color: '#fff7e6' });
  mate.caja(0.44, 0.34, 0.3, -13.55, 1.16, -7.5, { color: '#b85c38' });           // microondas-ish / caja de cápsulas
  luz.caja(0.3, 0.18, 0.02, -13.32, 1.18, -7.5, { color: '#1c2436' });
  for (let i = 0; i < 5; i++) mate.cil(0.045, 0.04, 0.1, -13.5, 1.03, -6.85 + i * 0.16, { color: PALETA[i % PALETA.length] });
  mate.caja(0.55, 1.5, 0.6, -13.6, 0.75, -5.55, { color: '#d8dee6' });            // neverita
  metal.caja(0.04, 0.5, 0.05, -13.3, 1.05, -5.35, { color: '#8a93a3' });
  col(-13.55, -7.6, 0.45, 1.7, 1.65); col(-13.6, -5.55, 0.35, 0.35, 1.5);
  // taburetes altos junto a la ventana norte
  for (const x of [-9.3, -8.4]) {
    mate.cil(0.24, 0.24, 0.07, x, 0.78, -9.35, { color: '#d97706', seg: 18 });
    metal.cil(0.035, 0.035, 0.74, x, 0.38, -9.35, { color: '#45404e' });
    col(x, -9.35, 0.26, 0.26);
  }
  mate.caja(2.2, 0.06, 0.5, -8.85, 1.02, -9.7, { color: '#c98d54' });             // barra ventana
  col(-8.85, -9.7, 1.15, 0.3);

  // ----- entrada / lounge sur: estantería, pósters, banco -----
  const estanteria = (x, z, ry) => {
    const c = Math.cos(ry), s = Math.sin(ry), rot = (dx, dz) => [x + dx * c + dz * s, z - dx * s + dz * c];
    for (let nivel = 0; nivel < 4; nivel++) { const [px, pz] = rot(0, 0); mate.caja(2.6, 0.06, 0.36, px, 0.35 + nivel * 0.55, pz, { color: '#8a5a34', ry }); }
    for (const dx of [-1.28, 1.28]) { const [px, pz] = rot(dx, 0); mate.caja(0.07, 2.1, 0.36, px, 1.05, pz, { color: '#7a4a2c', ry }); }
    const rnd = semilla('libros' + x);
    for (let nivel = 0; nivel < 4; nivel++) {
      let dx = -1.15;
      while (dx < 1.05) {
        if (rnd() > 0.82) { dx += 0.22; continue; }
        const w = 0.05 + rnd() * 0.05, h = 0.3 + rnd() * 0.16;
        const [px, pz] = rot(dx + w / 2, 0);
        mate.caja(w, h, 0.26, px, 0.38 + nivel * 0.55 + h / 2, pz, { color: PALETA[Math.floor(rnd() * PALETA.length)], ry });
        dx += w + 0.012;
      }
    }
    col(x, z, Math.abs(c) > 0.5 ? 1.35 : 0.25, Math.abs(c) > 0.5 ? 0.25 : 1.35, 2.1);
  };
  estanteria(-11.2, 9.72, 0); estanteria(0.2, 9.72, 0);
  for (let i = 0; i < 3; i++) {
    const poster = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.26),
      new THREE.MeshBasicMaterial({ map: texturaPoster(i), toneMapped: false }));
    poster.position.set(-9.4 + i * 1.35, 1.95, 9.94); poster.rotation.y = Math.PI; scene.add(poster);
    mate.caja(1.05, 1.36, 0.04, -9.4 + i * 1.35, 1.95, 9.99, { color: '#3a3230' });
  }
  mate.caja(2.4, 0.14, 0.6, -2.6, 0.46, 9.55, { color: '#c98d54' });              // banco entrada
  for (const dx of [-1, 1]) metal.caja(0.08, 0.42, 0.5, -2.6 + dx, 0.21, 9.55, { color: '#45404e' });
  mate.caja(2.6, 0.03, 1.1, -2.6, 0.02, 8.7, { color: '#8a4a5b' });               // felpudo
  col(-2.6, 9.55, 1.25, 0.35);
  // mesa auxiliar lounge + pufs
  mate.cil(0.5, 0.5, 0.05, -6.2, 0.44, 6.55, { color: '#8a5a34', seg: 22 });
  metal.cil(0.04, 0.04, 0.42, -6.2, 0.21, 6.55, { color: '#45404e' });
  col(-6.2, 6.55, 0.52, 0.52);
  for (const [x, z, colr] of [[-8.3, 6.6, '#d97706'], [-4.1, 6.6, '#0891b2']]) {
    mate.cil(0.42, 0.48, 0.42, x, 0.21, z, { color: colr, seg: 18 }); col(x, z, 0.48, 0.48);
  }
  // papelera + caja de mudanza simpática
  metal.cil(0.19, 0.15, 0.42, 1.2, 0.21, -3.4, { color: '#8a93a3' }); col(1.2, -3.4, 0.22, 0.22);
  mate.caja(0.62, 0.5, 0.62, 12.9, 0.25, 9.3, { color: '#c9a06a', ry: 0.3 }); col(12.9, 9.3, 0.4, 0.4);

  scene.add(mate.construir(matMate, sombras));
  scene.add(plano.construir(matPlano, sombras));
  scene.add(metal.construir(matMetal, sombras));
  scene.add(luz.construir(matLuz, false));

  // ----- agentes -----
  const agentes = agentesDatos.map((datos, i) => {
    const puesto = PUESTOS[Math.min(i, PUESTOS.length - 1)];
    const mesa = puesto.mesa;
    const color = datos.color || PALETA[i % PALETA.length];
    const grupo = new THREE.Group();
    grupo.position.set(puesto.x, 0, puesto.z);
    grupo.rotation.y = puesto.yaw;
    const cuerpo = new THREE.Group(); grupo.add(cuerpo);
    const respaldo = new THREE.Group(); cuerpo.add(respaldo);
    const pielHex = PIELES[i % PIELES.length], peloHex = PELOS[i % PELOS.length];
    const pantalonHex = ['#334155', '#3f3a52', '#5b4636', '#263238'][i % 4];
    const matVC = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
    // torso + cuello en una sola malla (color por vértice)
    const cuboTorso = new Cubo();
    cuboTorso.add(new THREE.CapsuleGeometry(0.215, 0.34, 6, 14), 0, 0.94, 0, { color });
    cuboTorso.cil(0.075, 0.09, 0.14, 0, 1.24, 0, { color: pielHex });
    const torso = cuboTorso.construir(matVC, sombras); respaldo.add(torso);
    const cabeza = new THREE.Group(); cabeza.position.y = 1.44; respaldo.add(cabeza);
    const craneo = new THREE.Mesh(new THREE.SphereGeometry(0.205, 20, 16),
      new THREE.MeshStandardMaterial({ color: pielHex, roughness: 0.65 }));
    craneo.castShadow = sombras; cabeza.add(craneo);
    const cuboPelo = new Cubo();
    cuboPelo.add(new THREE.SphereGeometry(0.215, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
      0, 0.025, 0.018, { color: peloHex, rx: -0.18 });
    if (i % 3 === 1) cuboPelo.esf(0.1, 0, 0.2, 0.13, { color: peloHex }); // moño
    // cara (ojos, mejillas, boca) fusionada con el pelo: un draw call menos
    for (const dx of [-0.075, 0.075]) {
      cuboPelo.esf(0.026, dx, 0.015, -0.188, { color: '#26221f', seg: 10 });
      cuboPelo.esf(0.038, dx * 1.75, -0.055, -0.165, { color: '#f2a08c', seg: 10, sz: 0.4 });
    }
    cuboPelo.add(new THREE.TorusGeometry(0.045, 0.011, 8, 14, Math.PI), 0, -0.055, -0.19, { color: '#26221f', rz: Math.PI });
    cabeza.add(cuboPelo.construir(matVC, false));
    // insignia de estado en el pecho
    const insignia = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10),
      new THREE.MeshBasicMaterial({ color: COLOR_ESTADO[datos.estado] || color, toneMapped: false }));
      insignia.position.set(0.11, 1.08, -0.19); respaldo.add(insignia);
    // brazos con pivote en el hombro (manga + mano en una malla)
    const hacerBrazo = lado => {
      const pivote = new THREE.Group(); pivote.position.set(0.27 * lado, 1.14, 0);
      const cubo = new Cubo();
      cubo.add(new THREE.CapsuleGeometry(0.07, 0.34, 5, 10), 0, -0.24, 0, { color });
      cubo.esf(0.065, 0, -0.5, 0, { color: pielHex, seg: 12 });
      pivote.add(cubo.construir(matVC, sombras));
      pivote.rotation.z = lado * 0.16; respaldo.add(pivote); return pivote;
    };
    const brazoL = hacerBrazo(-1), brazoR = hacerBrazo(1);
    // piernas con pivote en la cadera (pantalón + zapato en una malla)
    const hacerPierna = lado => {
      const pivote = new THREE.Group(); pivote.position.set(0.11 * lado, 0.6, 0);
      const cubo = new Cubo();
      cubo.add(new THREE.CapsuleGeometry(0.085, 0.4, 5, 10), 0, -0.27, 0, { color: pantalonHex });
      cubo.caja(0.13, 0.08, 0.26, 0, -0.55, -0.05, { color: '#f5efe2' });
      pivote.add(cubo.construir(matVC, false));
      respaldo.add(pivote); return pivote;
    };
    const piernaL = hacerPierna(-1), piernaR = hacerPierna(1);
    // nombre flotante + burbuja
    const nombreInfo = crearNombre(datos);
    const nombre = new THREE.Sprite(new THREE.SpriteMaterial({ map: nombreInfo.tex, transparent: true, depthWrite: false }));
    nombre.scale.set(1.05, 0.42, 1); nombre.position.y = 2.0; grupo.add(nombre);
    const [bc, bctx] = lienzo(384, 128);
    const burbujaInfo = { ctx: bctx, tex: textura(bc) };
    const burbuja = new THREE.Sprite(new THREE.SpriteMaterial({ map: burbujaInfo.tex, transparent: true, depthWrite: false, opacity: 0 }));
    burbuja.scale.set(1.55, 0.52, 1); burbuja.position.y = 2.32; grupo.add(burbuja);
    grupo.traverse(o => { if (o.isMesh) { o.userData.seleccion = { tipo: 'agente', datos }; clicables.push(o); } });
    scene.add(grupo);
    return {
      datos, mesa, puesto, grupo, cuerpo, respaldo, cabeza, brazoL, brazoR, piernaL, piernaR, nombre, nombreInfo, burbuja, burbujaInfo, insignia,
      modelRoot: null, mixer: null, acciones: new Map(), clipActual: '', huesos: null,
      fase: i * 1.7, pose: 0, // 0 sentado, 1 de pie
      estadoAnim: 'sentado', ruta: [], indiceRuta: 0, espera: 0, destinoYaw: puesto.yaw,
      burbujaHasta: 0, proximaBurbuja: 3 + i * 2.3, velocidad: 1.55,
    };
  });

  // Los GLB llegan en segundo plano; el avatar ligero queda visible hasta que
  // termina cada carga. Draco reduce el peso de descarga de los 22 personajes.
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('./lib/three/draco/');
  dracoLoader.setDecoderConfig({ type: 'wasm' });
  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);
  function clipAgente(ag) {
    const estadoAgente = String(ag.datos.estado || '').toLowerCase();
    if (ag.estadoAnim === 'ida' || ag.estadoAnim === 'vuelta') return 'Walk';
    if (ag.datos.salud === 'vencido' || ag.datos.salud === 'sin-latido' || estadoAgente === 'error') return 'Error';
    if (ag.estadoAnim === 'mirar') return estadoAgente === 'reunion' ? 'Greeting' : 'Thinking';
    if (estadoAgente === 'descanso') return 'Waiting';
    if (estadoAgente === 'fin' || ag.datos.ultimoTipo === 'fin') return 'Success';
    if (estadoAgente === 'reunion') return 'Thinking';
    return ag.estadoAnim === 'sentado' ? 'Working' : 'Idle';
  }
  const HUESOS_MODELO = [
    'spine', 'spine.001', 'spine.005', 'upper_arm.L', 'upper_arm.R', 'forearm.L', 'forearm.R',
    'hand.L', 'hand.R', 'thigh.L', 'thigh.R', 'shin.L', 'shin.R', 'foot.L', 'foot.R',
  ];
  function capturarHuesosModelo(modelo) {
    const huesos = new Map();
    modelo.traverse(obj => {
      if (!obj.isSkinnedMesh || !obj.skeleton) return;
      for (const hueso of obj.skeleton.bones) {
        const nombre = hueso.name.replace(/^metarig[._ ]?/, '');
        if (HUESOS_MODELO.includes(nombre) && !huesos.has(nombre)) {
          huesos.set(nombre, { bone: hueso, position: hueso.position.clone(), quaternion: hueso.quaternion.clone() });
        }
      }
    });
    return huesos;
  }
  function cambiarClipAgente(ag) {
    const nombreClip = clipAgente(ag);
    if (nombreClip !== ag.clipActual) ag.clipActual = nombreClip;
  }
  function aplicarPoseModelo(ag, t) {
    if (!ag.huesos || !ag.huesos.size) return;
    const pose = new Map();
    const poner = (nombre, rot = [0, 0, 0], pos = [0, 0, 0]) => pose.set(nombre, { rot, pos });
    const fase = t * (ag.datos.estado === 'descanso' ? .9 : 1.8) + ag.fase;
    const respiracion = Math.sin(fase);
    const clip = ag.clipActual;
    const sentado = clip === 'Working' || clip === 'Waiting' ||
      (clip === 'Thinking' && ag.estadoAnim === 'sentado') || clip === 'Error' || clip === 'Success';
    if (sentado) {
      poner('spine', [0, 0, 0], [0, 0, -.34]);
      poner('spine.001', [clip === 'Working' ? .055 : .035 + respiracion * .012, 0, respiracion * .012], [0, 0, .008 * respiracion]);
      poner('thigh.L', [-1.15, 0, 0]); poner('thigh.R', [-1.15, 0, 0]);
      poner('shin.L', [1.38, 0, 0]); poner('shin.R', [1.38, 0, 0]);
      poner('upper_arm.L', [-1.0, 0, -.12]); poner('upper_arm.R', [-1.0, 0, .12]);
      poner('forearm.L', [-.55, 0, .12]); poner('forearm.R', [-.55, 0, -.12]);
      if (clip === 'Working') {
        const tecleo = Math.sin(t * 9 + ag.fase) * .06;
        poner('forearm.L', [-.62 + tecleo, 0, .12]); poner('forearm.R', [-.62 - tecleo, 0, -.12]);
        poner('hand.L', [tecleo * .5, 0, 0]); poner('hand.R', [-tecleo * .5, 0, 0]);
      } else if (clip === 'Thinking') {
        poner('upper_arm.R', [-.62, 0, .18]); poner('forearm.R', [-1.2, 0, -.35]);
        poner('spine.005', [.10, 0, -.12]);
      } else if (clip === 'Error') {
        poner('upper_arm.R', [-.72, 0, .12]); poner('forearm.R', [-1.45, 0, -.24]);
        poner('spine.005', [.14, 0, .08]);
      } else if (clip === 'Success') {
        poner('upper_arm.L', [-2.0, 0, -.3]); poner('upper_arm.R', [-2.0, 0, .3]);
        poner('forearm.L', [-.55, 0, .08]); poner('forearm.R', [-.55, 0, -.08]);
      }
    } else if (clip === 'Walk') {
      const paso = Math.sin(t * 8.5 + ag.fase);
      poner('thigh.L', [.48 * paso, 0, 0]); poner('thigh.R', [-.48 * paso, 0, 0]);
      poner('shin.L', [.18 * Math.max(0, -paso), 0, 0]); poner('shin.R', [.18 * Math.max(0, paso), 0, 0]);
      poner('upper_arm.L', [-.32 * paso, 0, -.08]); poner('upper_arm.R', [.32 * paso, 0, .08]);
      poner('spine.001', [.035, 0, 0], [0, 0, .015 * Math.abs(paso)]);
    } else if (clip === 'Greeting') {
      poner('upper_arm.R', [-2.2, 0, .15]);
      poner('forearm.R', [.10 + Math.sin(t * 5 + ag.fase) * .24, 0, 0]);
      poner('spine.005', [-.02, 0, .05]);
    } else if (clip === 'Thinking') {
      poner('upper_arm.R', [-.62, 0, .18]); poner('forearm.R', [-1.2, 0, -.35]);
      poner('spine.005', [.10, 0, -.12]);
    } else {
      poner('spine.001', [.015 * respiracion, 0, .015 * respiracion], [0, 0, .012 * respiracion]);
      poner('spine.005', [.018 * respiracion, 0, .02 * respiracion]);
    }
    const delta = new THREE.Quaternion();
    const euler = new THREE.Euler(0, 0, 0, 'XYZ');
    const pos = new THREE.Vector3();
    for (const [nombre, base] of ag.huesos) {
      const actual = pose.get(nombre);
      base.bone.position.copy(base.position);
      base.bone.quaternion.copy(base.quaternion);
      if (!actual) continue;
      euler.set(actual.rot[0], actual.rot[1], actual.rot[2], 'XYZ');
      delta.setFromEuler(euler);
      base.bone.quaternion.multiply(delta);
      pos.set(actual.pos[0], actual.pos[1], actual.pos[2]);
      base.bone.position.add(pos);
    }
  }
  const colaModelos = [...agentes];
  let cargasModelos = 0;
  const limiteModelos = esTactil ? 2 : 4;
  function procesarColaModelos() {
    while (cargasModelos < limiteModelos && colaModelos.length) {
      const ag = colaModelos.shift();
      const ruta = modeloAgente(ag.datos.id);
      if (!ruta) continue;
      cargasModelos++;
      const completar = () => { cargasModelos--; procesarColaModelos(); };
      const contenedorModelo = new THREE.Group();
      contenedorModelo.visible = false;
      ag.modelRoot = contenedorModelo;
      ag.cuerpo.add(contenedorModelo);
      gltfLoader.load(ruta, gltf => {
        if (destruido) { completar(); return; }
        const modelo = gltf.scene;
        const caja = new THREE.Box3().setFromObject(modelo);
        const alto = Math.max(.001, caja.max.y - caja.min.y);
        const escala = 1.78 / alto;
        modelo.scale.setScalar(escala);
        modelo.position.y = -caja.min.y * escala;
        modelo.traverse(obj => {
          if (!obj.isMesh) return;
          obj.castShadow = sombras;
          obj.receiveShadow = sombras;
          obj.userData.seleccion = { tipo: 'agente', datos: ag.datos };
          clicables.push(obj);
        });
        ag.huesos = capturarHuesosModelo(modelo);
        contenedorModelo.add(modelo);
        ag.respaldo.visible = false;
        contenedorModelo.visible = true;
        cambiarClipAgente(ag);
        completar();
      }, undefined, error => {
        console.warn('No se pudo cargar el personaje ' + ag.datos.id, error);
        completar();
      });
    }
  }
  procesarColaModelos();

  // ----- personas humanas (presencia remota) -----
  // Avatar simple y bonito en 2 draw calls (cuerpo fusionado con color por
  // vértice + sprite de nombre); el anillo de «hablando» es el tercero y solo
  // se dibuja mientras habla. Material y geometría del anillo compartidos.
  const MAX_PERSONAS = 24;
  const personasVivas = new Map(); // id -> avatar
  const matPersona = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
  const geoAnillo = new THREE.RingGeometry(0.34, 0.44, 36);

  function crearPersona(datos) {
    const rnd = semilla('persona-' + datos.id);
    const color = PALETA[Math.floor(rnd() * PALETA.length)];
    const pielHex = PIELES[Math.floor(rnd() * PIELES.length)];
    const peloHex = PELOS[Math.floor(rnd() * PELOS.length)];
    const pantalonHex = ['#334155', '#3f3a52', '#5b4636', '#263238'][Math.floor(rnd() * 4)];
    const grupo = new THREE.Group();
    const cuerpo = new THREE.Group(); grupo.add(cuerpo);
    const cubo = new Cubo();
    // piernas + zapatos (de pie, mirando a -Z como los agentes)
    for (const lado of [-1, 1]) {
      cubo.add(new THREE.CapsuleGeometry(0.085, 0.42, 5, 10), 0.11 * lado, 0.42, 0, { color: pantalonHex });
      cubo.caja(0.13, 0.08, 0.26, 0.11 * lado, 0.04, -0.05, { color: '#f5efe2' });
      // brazos ligeramente separados, manga + mano
      cubo.add(new THREE.CapsuleGeometry(0.07, 0.34, 5, 10), 0.30 * lado, 0.92, 0, { color, rz: lado * 0.16 });
      cubo.esf(0.065, 0.345 * lado, 0.66, 0, { color: pielHex, seg: 12 });
    }
    // torso cápsula + cuello + cabeza con pelo y cara, todo en una malla
    cubo.add(new THREE.CapsuleGeometry(0.215, 0.34, 6, 14), 0, 0.94, 0, { color });
    cubo.cil(0.075, 0.09, 0.14, 0, 1.24, 0, { color: pielHex });
    cubo.esf(0.205, 0, 1.44, 0, { color: pielHex, seg: 18 });
    cubo.add(new THREE.SphereGeometry(0.215, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      0, 1.465, 0.018, { color: peloHex, rx: -0.18 });
    if (rnd() < 0.33) cubo.esf(0.1, 0, 1.64, 0.13, { color: peloHex }); // moño
    for (const dx of [-0.075, 0.075]) {
      cubo.esf(0.026, dx, 1.455, -0.188, { color: '#26221f', seg: 10 });
      cubo.esf(0.038, dx * 1.75, 1.385, -0.165, { color: '#f2a08c', seg: 10, sz: 0.4 });
    }
    cubo.add(new THREE.TorusGeometry(0.045, 0.011, 8, 14, Math.PI), 0, 1.385, -0.19, { color: '#26221f', rz: Math.PI });
    // insignia de color en el pecho, como los agentes
    cubo.esf(0.045, 0.11, 1.08, -0.19, { color: '#ffffff', seg: 10 });
    const malla = cubo.construir(matPersona, sombras); cuerpo.add(malla);
    // anillo de «hablando» a los pies (oculto si no habla)
    const anillo = new THREE.Mesh(geoAnillo, new THREE.MeshBasicMaterial({
      color: '#22c55e', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }));
    anillo.rotation.x = -Math.PI / 2; anillo.position.y = 0.03; anillo.visible = false;
    grupo.add(anillo);
    // nombre flotante
    const [nc, nctx] = lienzo(320, 128);
    const nombreInfo = { c: nc, ctx: nctx, tex: textura(nc) };
    dibujarNombrePersona(nombreInfo, datos, color);
    const nombre = new THREE.Sprite(new THREE.SpriteMaterial({ map: nombreInfo.tex, transparent: true, depthWrite: false }));
    nombre.scale.set(1.05, 0.42, 1); nombre.position.y = 1.95; grupo.add(nombre);
    grupo.position.set(datos.x, 0, datos.z);
    grupo.rotation.y = datos.yaw;
    scene.add(grupo);
    return {
      id: datos.id, grupo, cuerpo, malla, anillo, nombre, nombreInfo, color,
      destino: { x: datos.x, z: datos.z, yaw: datos.yaw },
      firma: '', hablando: false, fase: rnd() * Math.PI * 2,
    };
  }

  function quitarPersona(av) {
    scene.remove(av.grupo);
    av.malla.geometry.dispose(); // material compartido: se libera en dispose()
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
        x: clamp(Number.isFinite(+p.x) ? +p.x : (previo ? previo.destino.x : 0), -13.8, 13.8),
        z: clamp(Number.isFinite(+p.z) ? +p.z : (previo ? previo.destino.z : 0), -9.8, 9.8),
        yaw: Number.isFinite(+p.yaw) ? +p.yaw : (previo ? previo.destino.yaw : 0),
      };
      const av = previo || crearPersona(datos);
      if (!previo) personasVivas.set(id, av);
      av.destino.x = datos.x; av.destino.z = datos.z; av.destino.yaw = datos.yaw;
      av.hablando = datos.hablando;
      av.anillo.visible = datos.hablando;
      const firma = [datos.nombre || '', datos.rol || '', datos.micro, datos.hablando].join('|');
      if (firma !== av.firma) { av.firma = firma; dibujarNombrePersona(av.nombreInfo, datos, av.color); }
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
      if (av.hablando) {
        const pulso = 1 + Math.sin(t * 6 + av.fase) * 0.13;
        av.anillo.scale.set(pulso, pulso, 1);
        av.anillo.material.opacity = 0.65 + Math.sin(t * 6 + av.fase) * 0.25;
      }
    }
  }

  // ----- jugador / cámara -----
  const jugador = { pos: new THREE.Vector3(-4.2, 1.6, 8.4), yaw: 0, pitch: -0.04, vel: new THREE.Vector3(), bob: 0 };
  let paseoAuto = false, indicePaseo = 0, esperaPaseo = 0;
  let transicion = null; // {t, dur, dePos, aPos, deYaw, aYaw, dePitch, aPitch}
  const teclas = new Set();
  const joystickVec = { x: 0, y: 0, activo: false };
  let destruido = false;

  // ----- avatar propio (tercera persona, estilo MMO) -----
  // Brazos y piernas con pivote para balancearlos al andar; torso+cabeza
  // fusionados. No es clicable: los clics lo atraviesan y llegan a las fichas.
  const COLOR_PROPIO = '#e11d48';
  let nombrePropio = 'Invitado';
  const avatarPropio = (() => {
    const grupo = new THREE.Group();
    const cuerpo = new THREE.Group(); grupo.add(cuerpo);
    const pielHex = '#f2c79b', peloHex = '#2b2118';
    const cubo = new Cubo();
    cubo.add(new THREE.CapsuleGeometry(0.215, 0.34, 6, 14), 0, 0.94, 0, { color: COLOR_PROPIO });
    cubo.cil(0.075, 0.09, 0.14, 0, 1.24, 0, { color: pielHex });
    cubo.esf(0.045, 0.11, 1.08, -0.19, { color: '#fbbf24', seg: 10 }); // insignia dorada
    const torso = cubo.construir(matPersona, sombras); cuerpo.add(torso);
    const cabeza = new THREE.Group(); cabeza.position.y = 1.44; cuerpo.add(cabeza);
    const cuboCabeza = new Cubo();
    cuboCabeza.esf(0.205, 0, 0, 0, { color: pielHex, seg: 18 });
    cuboCabeza.add(new THREE.SphereGeometry(0.215, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      0, 0.025, 0.018, { color: peloHex, rx: -0.18 });
    for (const dx of [-0.075, 0.075]) {
      cuboCabeza.esf(0.026, dx, 0.015, -0.188, { color: '#26221f', seg: 10 });
      cuboCabeza.esf(0.038, dx * 1.75, -0.055, -0.165, { color: '#f2a08c', seg: 10, sz: 0.4 });
    }
    cuboCabeza.add(new THREE.TorusGeometry(0.045, 0.011, 8, 14, Math.PI), 0, -0.055, -0.19, { color: '#26221f', rz: Math.PI });
    cabeza.add(cuboCabeza.construir(matPersona, sombras));
    const hacerBrazo = lado => {
      const pivote = new THREE.Group(); pivote.position.set(0.27 * lado, 1.14, 0);
      const c = new Cubo();
      c.add(new THREE.CapsuleGeometry(0.07, 0.34, 5, 10), 0, -0.24, 0, { color: COLOR_PROPIO });
      c.esf(0.065, 0, -0.5, 0, { color: pielHex, seg: 12 });
      pivote.add(c.construir(matPersona, sombras));
      pivote.rotation.z = lado * 0.14; cuerpo.add(pivote); return pivote;
    };
    const hacerPierna = lado => {
      const pivote = new THREE.Group(); pivote.position.set(0.11 * lado, 0.8, 0);
      const c = new Cubo();
      c.add(new THREE.CapsuleGeometry(0.085, 0.5, 5, 10), 0, -0.38, 0, { color: '#334155' });
      c.caja(0.13, 0.08, 0.26, 0, -0.76, -0.05, { color: '#f5efe2' });
      pivote.add(c.construir(matPersona, false));
      grupo.add(pivote); return pivote;
    };
    const brazoL = hacerBrazo(-1), brazoR = hacerBrazo(1);
    const piernaL = hacerPierna(-1), piernaR = hacerPierna(1);
    // anillo dorado a los pies: te identifica entre los amigos
    const anillo = new THREE.Mesh(geoAnillo, new THREE.MeshBasicMaterial({
      color: '#f59e0b', transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }));
    anillo.rotation.x = -Math.PI / 2; anillo.position.y = 0.03; grupo.add(anillo);
    // nombre de usuario flotante sobre la cabeza
    const [nc, nctx] = lienzo(320, 128);
    const nombreInfo = { c: nc, ctx: nctx, tex: textura(nc) };
    dibujarNombrePersona(nombreInfo, { nombre: nombrePropio }, COLOR_PROPIO);
    const nombre = new THREE.Sprite(new THREE.SpriteMaterial({ map: nombreInfo.tex, transparent: true, depthWrite: false }));
    nombre.scale.set(1.05, 0.42, 1); nombre.position.y = 1.98; grupo.add(nombre);
    grupo.position.set(jugador.pos.x, 0, jugador.pos.z);
    grupo.rotation.y = jugador.yaw;
    scene.add(grupo);
    return { grupo, cuerpo, cabeza, brazoL, brazoR, piernaL, piernaR, anillo, nombre, nombreInfo, yaw: jugador.yaw, fase: 0, amplitud: 0 };
  })();

  function setNombrePropio(nombre) {
    const limpio = String(nombre || '').trim();
    nombrePropio = limpio || 'Invitado';
    dibujarNombrePersona(avatarPropio.nombreInfo, { nombre: nombrePropio }, COLOR_PROPIO);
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
    // límites de la planta (paredes exteriores)
    for (const [o, d, lim] of [[objetivo.x, dir.x, 13.8], [objetivo.z, dir.z, 9.8]]) {
      if (Math.abs(d) > 1e-6) {
        const t = ((d > 0 ? lim : -lim) - o) / d;
        if (t > 0) permitida = Math.min(permitida, t - 0.15);
      }
    }
    // ni bajo el suelo ni sobre el techo
    if (dir.y > 0.01) permitida = Math.min(permitida, (3.15 - objetivo.y) / dir.y);
    if (dir.y < -0.01) permitida = Math.min(permitida, (0.3 - objetivo.y) / dir.y);
    return clamp(permitida, Math.min(0.3, distMax), distMax);
  }

  const PASEO = [
    { pos: [-5, 8.6], mira: [-6, 1.2, 0], espera: 1.2 },
    { pos: [-6, 4.7], mira: [-7.5, 1.1, 2.4], espera: 2.2 },
    { pos: [-6, 1.54], mira: [-10.5, 1.1, -0.2], espera: 2.2 },
    { pos: [-12.25, 1.54], mira: [-10.9, 1.0, -8.2], espera: 0.8 },
    { pos: [-12.25, -3.64], mira: [-7.5, 1.1, -5.4], espera: 1.6 },
    { pos: [-12.25, -6.35], mira: [-11.2, 1.0, -8.2], espera: 0.6 },
    { pos: [-10.6, -6.35], mira: [-11.2, 0.9, -8.4], espera: 2.6 },
    { pos: [-12.25, -6.35], mira: [-6, 1.1, -2.8], espera: 0.4 },
    { pos: [-12.25, -1.06], mira: [-4.5, 1.1, -2.8], espera: 0.6 },
    { pos: [0.9, -1.06], mira: [-1.5, 1.1, -2.8], espera: 1.4 },
    { pos: [0.9, -1.5], mira: [4.6, 1.7, -9.8], espera: 0.6 },
    { pos: [4.6, -6.4], mira: [4.6, 1.7, -9.8], espera: 2.8 },
    { pos: [8, -6.2], mira: [8, 1.7, -9.8], espera: 2.8 },
    { pos: [10.6, -5.2], mira: [13.9, 1.7, -5.4], espera: 2.8 },
    { pos: [9.7, -1.6], mira: [8, 1.2, 5], espera: 0.8 },
    { pos: [11.6, 5], mira: [8, 1.5, 0.2], espera: 3.0 },
    { pos: [11.6, 2.7], mira: [8, 1.7, 0.2], espera: 1.0 },
    { pos: [3.8, 2.7], mira: [-6, 1.2, 2.4], espera: 0.8 },
    { pos: [-2.6, 7.4], mira: [-6.2, 0.9, 7.9], espera: 1.6 },
  ];

  function cancelarPaseo() { paseoAuto = false; }
  function teletransportar(salaId) {
    const sala = SALAS[salaId === 'sala-proyectos' ? 'proyectos' : salaId]; if (!sala || destruido) return;
    cancelarPaseo();
    transicion = {
      t: 0, dur: 0.9,
      dePos: jugador.pos.clone(), aPos: new THREE.Vector3(sala.pos[0], 1.6, sala.pos[1]),
      deYaw: jugador.yaw, aYaw: jugador.yaw + anguloCorto(jugador.yaw, sala.yaw),
      dePitch: jugador.pitch, aPitch: sala.pitch,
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

  function resolverColisiones(p) {
    p.x = clamp(p.x, -13.55, 13.55); p.z = clamp(p.z, -9.55, 9.55);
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
  let arrastre = null;
  const alPulsarTecla = e => {
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName || '')) return;
    if (e.code.startsWith('Arrow')) e.preventDefault();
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
    jugador.yaw -= dx * 0.0034;
    jugador.pitch = clamp(jugador.pitch - dy * 0.0034, -0.85, 0.6);
  };
  const alSubir = e => {
    punteros.delete(e.pointerId);
    if (punteros.size < 2) pellizco = null;
    if (!arrastre || e.pointerId !== arrastre.id) return;
    const fueClic = arrastre.movido < 7 && performance.now() - arrastre.t < 500;
    arrastre = null;
    if (!fueClic) return;
    const rect = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const golpes = raycaster.intersectObjects(clicables, false);
    if (golpes.length && golpes[0].distance < 30) {
      const sel = golpes[0].object.userData.seleccion;
      if (sel) avisar(sel.tipo, sel.datos);
    }
  };
  const alCancelar = e => {
    if (e) punteros.delete(e.pointerId);
    if (punteros.size < 2) pellizco = null;
    arrastre = null;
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

  // ----- comportamiento de agentes: teclear, pasear a la pizarra/café/reunión -----
  let proximoPaseoAgente = 6;
  function rutaAgente(ag, destino) {
    const { mesa } = ag;
    const atrasZ = mesa.z + 1.62;
    const salida = [[mesa.x + 1.45, mesa.z + 0.95], [mesa.x + 1.45, atrasZ]];
    let vuelta;
    if (destino.tipo === 'cafe') {
      salida.push([-12.25, atrasZ], [-12.25, -6.35], [-10.9, -6.2]);
      vuelta = [[-12.25, -6.35], [-12.25, atrasZ], [mesa.x + 1.45, atrasZ], [mesa.x + 1.45, mesa.z + 0.95], [mesa.x, mesa.z + 0.95]];
      ag.destinoYaw = 0; // mira al sofá (norte)
    } else if (destino.tipo === 'reuniones') {
      salida.push([0.9, atrasZ], [0.9, 3.7], [3.5, 3.7], [4.9, 5]);
      vuelta = [[3.5, 3.7], [0.9, 3.7], [0.9, atrasZ], [mesa.x + 1.45, atrasZ], [mesa.x + 1.45, mesa.z + 0.95], [mesa.x, mesa.z + 0.95]];
      ag.destinoYaw = -Math.PI / 2; // mira a la mesa (este)
    } else {
      const frente = destino.frente;
      salida.push([0.9, atrasZ], [0.9, -1.5], [3.5, -1.5]);
      if (frente[0] > 5) salida.push([8, -5.1]);
      salida.push(frente);
      vuelta = [];
      if (frente[0] > 5) vuelta.push([8, -5.1]);
      vuelta.push([3.5, -1.5], [0.9, -1.5], [0.9, atrasZ], [mesa.x + 1.45, atrasZ], [mesa.x + 1.45, mesa.z + 0.95], [mesa.x, mesa.z + 0.95]);
      ag.destinoYaw = Math.atan2(destino.normal.x, destino.normal.z); // de frente a la pizarra
    }
    ag.rutaIda = salida; ag.rutaVuelta = vuelta;
  }
  function lanzarPaseoAgente(t) {
    const libres = agentes.filter(a => a.estadoAnim === 'sentado' && !a.puesto.reunion);
    if (!libres.length) { proximoPaseoAgente = t + 8; return; }
    const ag = libres[Math.floor(Math.random() * libres.length)];
    if (ag.datos.estado === 'descanso') rutaAgente(ag, { tipo: 'cafe' });
    else if (ag.datos.estado === 'reunion') rutaAgente(ag, { tipo: 'reuniones' });
    else {
      const suya = pizarrasVivas.find(p => p.proyecto.id === ag.datos.proyecto);
      const piz = suya || pizarrasVivas[Math.floor(Math.random() * pizarrasVivas.length)];
      rutaAgente(ag, { tipo: 'pizarra', frente: [piz.frente.x, piz.frente.z], normal: piz.normal });
    }
    ag.estadoAnim = 'levantarse'; ag.espera = 0;
    proximoPaseoAgente = t + 16 + Math.random() * 14;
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
    const p = suave(ag.pose);
    const ritmo = ag.datos.estado === 'descanso' ? 0.45 : 1;
    const tecleo = tecleando ? Math.sin(t * 9 * ritmo + ag.fase) : 0;
    const paso = caminando ? Math.sin(t * 8.5 + ag.fase) : 0;
    ag.cuerpo.position.y = p * 0.4 + (caminando ? Math.abs(Math.cos(t * 8.5 + ag.fase)) * 0.045 : tecleando ? Math.sin(t * 9 * ritmo + ag.fase) * 0.008 : 0);
    ag.cuerpo.rotation.x = lerp(ag.datos.estado === 'descanso' && tecleando ? 0.09 : -0.05, caminando ? -0.07 : 0, p);
    ag.cabeza.rotation.x = lerp(tecleando ? -0.16 + Math.sin(t * 1.7 + ag.fase) * 0.05 : -0.05, ag.estadoAnim === 'mirar' ? 0.06 : 0, p);
    ag.cabeza.rotation.y = tecleando ? Math.sin(t * 0.6 + ag.fase) * 0.14 : 0;
    if (tecleando) {
      ag.brazoL.rotation.x = 0.95 + tecleo * 0.11;
      ag.brazoR.rotation.x = 0.95 - tecleo * 0.11;
    } else if (ag.estadoAnim === 'mirar') {
      ag.brazoR.rotation.x = lerp(ag.brazoR.rotation.x, 1.35 + Math.sin(t * 2.2 + ag.fase) * 0.12, Math.min(1, dt * 5)); // señala la pizarra
      ag.brazoL.rotation.x = lerp(ag.brazoL.rotation.x, 0.12, Math.min(1, dt * 5));
    } else {
      ag.brazoL.rotation.x = lerp(0.95, paso * 0.5, p);
      ag.brazoR.rotation.x = lerp(0.95, -paso * 0.5, p);
    }
    ag.piernaL.rotation.x = lerp(1.32, paso * 0.55, p);
    ag.piernaR.rotation.x = lerp(1.32, -paso * 0.55, p);
    for (const pierna of [ag.piernaL, ag.piernaR]) pierna.position.y = lerp(0.6, 0.98, p);
    cambiarClipAgente(ag);
    aplicarPoseModelo(ag, t);
    ag.nombre.position.y = lerp(2.0, 2.42, p);
    ag.burbuja.position.y = lerp(2.48, 2.9, p);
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
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, esTactil ? 1.5 : 2));
    renderer.setSize(w, h, false);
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
    let yawMeta = av.yaw;
    if (velocidad > 0.35) yawMeta = Math.atan2(-desplazamiento.x, -desplazamiento.z);
    else if (transicion || paseoAuto) yawMeta = jugador.yaw;
    av.yaw += anguloCorto(av.yaw, yawMeta) * Math.min(1, dt * (velocidad > 0.35 ? 11 : 5));
    av.grupo.position.set(jugador.pos.x, 0, jugador.pos.z);
    av.grupo.rotation.y = av.yaw;
    const amplitudMeta = clamp(velocidad / 2.8, 0, 1);
    av.amplitud += (amplitudMeta - av.amplitud) * Math.min(1, dt * 8);
    // velocidad acotada: en un teletransporte lejano no debe patinar
    if (av.amplitud > 0.02) av.fase += dt * (4 + Math.min(velocidad, 5.5) * 2.2) * clamp(av.amplitud * 3, 0, 1);
    const balanceo = Math.sin(av.fase) * 0.62 * av.amplitud;
    const reposo = Math.sin(t * 1.8) * 0.04 * (1 - av.amplitud);
    av.brazoL.rotation.x = balanceo + reposo;
    av.brazoR.rotation.x = -balanceo - reposo;
    av.piernaL.rotation.x = -balanceo * 1.05;
    av.piernaR.rotation.x = balanceo * 1.05;
    av.cuerpo.position.y = Math.abs(Math.cos(av.fase)) * 0.05 * av.amplitud
      + Math.sin(t * 1.8) * 0.008 * (1 - av.amplitud);
    av.cuerpo.rotation.x = -0.07 * av.amplitud;
    av.cabeza.rotation.x = jugador.pitch * 0.3 + 0.05 * av.amplitud;
    const pulso = 1 + Math.sin(t * 2.4) * 0.04;
    av.anillo.scale.set(pulso, pulso, 1);
    av.anillo.material.opacity = 0.62 + Math.sin(t * 2.4) * 0.14;

    // cámara: sigue un objetivo suavizado, se acorta ante paredes (rápido al
    // acortar para no atravesarlas, suave al alejarse de nuevo)
    camObjetivo.lerp(new THREE.Vector3(jugador.pos.x, 1.42, jugador.pos.z), 1 - Math.exp(-dt * 14));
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
  let raf = 0, tiempoPantalla = 0, indicePantalla = 0;
  function fotograma() {
    if (destruido) return;
    raf = requestAnimationFrame(fotograma);
    const dt = Math.min(reloj.getDelta(), 0.05);
    const t = reloj.elapsedTime;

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
      resolverColisiones(jugador.pos);
    }

    actualizarAvatarYCamara(dt, t, jugador.pos.clone().sub(posAnterior));
    chequeoProximidad(t);
    renderer.render(scene, camera);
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
      agentesDatos = nuevo.agentes.slice(0, PUESTOS.length);
      agentes.forEach((ag, i) => {
        const datos = agentesDatos.find(a => a.id === ag.datos.id) || agentesDatos[i];
        if (!datos || JSON.stringify(datos) === JSON.stringify(ag.datos)) return;
        const tareaCambio = datos.tarea && datos.tarea !== ag.datos.tarea;
        const nombreCambio = datos.nombre !== ag.datos.nombre || datos.estado !== ag.datos.estado || datos.color !== ag.datos.color;
        Object.assign(ag.datos, datos);
        ag.insignia.material.color.set(COLOR_ESTADO[datos.estado] || datos.color || '#22c55e');
        if (nombreCambio || datos.terminaEn !== undefined) {
          ag.nombreInfo.cuentaTexto = dibujarNombre(ag.nombreInfo, ag.datos);
        }
        const pantalla = pantallas[i];
        if (pantalla) { pantalla.agente = ag.datos; pantalla.proyecto = proyectoPorId(datos.proyecto); dibujarPantalla(pantalla); }
        if (tareaCambio) mostrarBurbuja(ag, datos.tarea, reloj.elapsedTime, 4);
      });
    }
  }

  function dispose() {
    if (destruido) return;
    destruido = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', alPulsarTecla);
    window.removeEventListener('keyup', alSoltarTecla);
    window.removeEventListener('blur', alPerderFoco);
    window.removeEventListener('resize', redimensionar);
    if (observador) observador.disconnect();
    canvas.removeEventListener('pointerdown', alBajar);
    canvas.removeEventListener('pointermove', alMover);
    canvas.removeEventListener('pointerup', alSubir);
    canvas.removeEventListener('pointercancel', alCancelar);
    canvas.removeEventListener('contextmenu', sinMenu);
    canvas.removeEventListener('wheel', alRueda);
    punteros.clear(); pellizco = null;
    joyBase.remove();
    for (const av of personasVivas.values()) quitarPersona(av);
    personasVivas.clear();
    for (const ag of agentes) if (ag.mixer) ag.mixer.stopAllAction();
    geoAnillo.dispose();
    matPersona.dispose();
    scene.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (m.map) m.map.dispose();
          m.dispose();
        }
      }
    });
    dracoLoader.dispose();
    renderer.dispose();
  }

  const salaActual = () => {
    const { x, z } = jugador.pos;
    if (x > 2 && z > 0) return 'reuniones';
    if (x > 2 && z <= 0) return 'proyectos';
    if (x <= -9 && z < -4) return 'cafe';
    return 'open-space';
  };
  const info = () => ({
    agentes: agentes.length, mesas: MESAS.length,
    drawCalls: renderer.info.render.calls, triangulos: renderer.info.render.triangles,
    sombras, esTactil,
    pos: [jugador.pos.x, jugador.pos.z], yaw: jugador.yaw,
    sala: salaActual(), personas: personasVivas.size,
    camaraDistancia: camDistSuave, camaraDistanciaObjetivo: camDistObjetivo,
    avatarPropio: avatarPropio.grupo.visible, nombrePropio,
  });
  return { teletransportar, setPaseoAuto, actualizarEstado, actualizarPersonas, setNombrePropio, dispose, info };
}
