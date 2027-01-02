// Oficina Zeta — UI superpuesta sobre la oficina 3D.
// Sin dependencias. Requiere ui.css enlazado en la página.
//
// API:
//   import { montarUI } from './ui.js';
//   const ui = montarUI({ contenedor, estado, onTeletransporte, onPaseo });
//   ui.abrirFicha('agente' | 'proyecto', datos);
//   ui.cerrarFicha();
//
// - contenedor: elemento que envuelve el canvas 3D (debe ocupar la pantalla;
//   la UI se superpone en absoluto y no captura toques fuera de sus controles).
// - estado: { actualizado, nota, agentes: [...], proyectos: [...], salud? }
//   salud (opcional, de /api/estado): { agentesPorProyecto, trabajando,
//   sinLatido, descanso, vencidos, ultimaPieza, ultimasPiezas } y por agente
//   antiguedadSeg, salud ('ok'|'sin-latido'|'descanso'|'vencido'),
//   tareaAbierta, estadoDeclarado, revisionesEta. Sin esos campos (foto
//   estado.json) el panel de salud degrada a lo derivable de los agentes.
// - onTeletransporte(idSala): 'entrada' | 'open-space' | 'sala-proyectos'
//   | 'reuniones' | 'cafe' | 'disenadores' | 'musical' | 'terraza'.
// - onVista(id): vista guardada de Valencia ('arts' | 'turia' | 'centro').
// - onPaseo(activo: boolean): se llama al activar/desactivar el paseo
//   automático (también con false si el usuario se teletransporta a mano).
//
// HUD: panel izquierdo compacto plegado por defecto (resumen de salud,
// tokens y agentes siempre visible; detalle al desplegar), dock inferior
// de salas y lista de agentes buscable/filtrable. Atajos: 1-7 salas,
// P paseo, L agentes, I panel, H controles, / buscar agente, Esc cerrar.
// El refresco es en sitio: solo se repinta lo que cambió de verdad (la
// antigüedad del latido no cuenta) y la búsqueda/foco/scroll se conservan.

import { cuentaAtras } from './cuenta-atras.js';
import { normalizarTokens, fmtMillones, fmtFechaTokens } from './tokens.js';
import { animeDeAgente } from './anime.js';
import { CATALOGO_CONSTRUCCION } from './construccion-catalogo.js';

const SALAS = [
  { id: 'entrada', color: '#f59e0b', nombre: 'Entrada', corto: 'Entrada', tecla: '1', icono: '<path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16"/><path d="M2 21h20"/><path d="M12.5 12h.01"/>' },
  { id: 'open-space', color: '#38bdf8', nombre: 'Open space', corto: 'Open', tecla: '2', icono: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8"/><path d="M12 16v4"/>' },
  { id: 'sala-proyectos', color: '#a78bfa', nombre: 'Sala de proyectos', corto: 'Proyectos', tecla: '3', icono: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M7 13l3.5-4 3 3L17 8"/><path d="M12 17v3"/><path d="M8.5 21h7"/>' },
  { id: 'reuniones', color: '#34d399', nombre: 'Reuniones', corto: 'Reuniones', tecla: '4', icono: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 20c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 15.2c2.2.3 3.7 1.9 4.1 4.3"/>' },
  { id: 'cafe', color: '#fb7185', nombre: 'Café', corto: 'Café', tecla: '5', icono: '<path d="M4 9h13v6a5 5 0 0 1-5 5h-3a5 5 0 0 1-5-5z"/><path d="M17 10h1.5a2.8 2.8 0 0 1 0 5.6H17"/><path d="M8 3.5c0 1-1 1.4-1 2.4M12 3.5c0 1-1 1.4-1 2.4"/>' },
  { id: 'disenadores', color: '#f472b6', nombre: 'Sala de diseñadores', corto: 'Diseño', tecla: '6', icono: '<path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><path d="M2 2l7.586 7.586"/><circle cx="11" cy="11" r="2"/>' },
  { id: 'musical', color: '#c084fc', nombre: 'Sala musical', corto: 'Musical', tecla: '7', icono: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>' },
  { id: 'terraza', color: '#fbbf24', nombre: 'Terraza con vistas a Valencia', corto: 'Terraza', tecla: '8', icono: '<path d="M3 19h18M5 19v-5h14v5M7 14a5 5 0 0 1 10 0M12 4v2M5.7 6.7l1.4 1.4M18.3 6.7l-1.4 1.4"/>' },
];

const ICONO_PASEO = '<circle cx="6" cy="19" r="2.6"/><circle cx="18" cy="5" r="2.6"/><path d="M8.2 17.4C12 14 12 10 15.8 6.6" stroke-dasharray="3 3"/>';
const ICONO_CHEVRON = '<path d="m6 9 6 6 6-6"/>';
const AGENTES_GOJO = new Set([
  'zeta', 'graficos-3d', 'curriculo', 'qa', 'musica', 'datos', 'interfaz',
  'publicacion', 'zona-medio', 'zona-ingles', 'personajes', 'dominio',
  'rendimiento', 'accesibilidad', 'game-feel', 'eso', 'orquestador',
]);

function el(tag, clase, texto) {
  const nodo = document.createElement(tag);
  if (clase) nodo.className = clase;
  if (texto != null) nodo.textContent = texto;
  return nodo;
}

function iconoSVG(paths) {
  const span = el('span', 'oz-room-icon');
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
    'stroke-linecap="round" stroke-linejoin="round">' + paths + '</svg>';
  return span;
}

/* ----- Retrato anime procedural (SVG, sin assets) -----
   Cada agente se reconoce por su personaje: silueta de pelo, colores de
   anime.js y su extra (banda ninja, sombrero de paja, odango, bufanda…).
   Los colores del reparto son constantes; el color del agente se valida
   como hex antes de entrar en el SVG. */
let retratoSeq = 0;
const colorSeguro = (v, defecto) =>
  (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : defecto);

const PELO_TRASERO = {
  'melena-larga': 'M24 34 C18 58 20 82 26 96 L70 96 C76 82 78 58 72 34 C64 20 32 20 24 34 Z',
  odango: 'M22 40 C16 62 18 84 24 96 L34 96 C30 76 30 58 33 44 Z M74 40 C80 62 78 84 72 96 L62 96 C66 76 66 58 63 44 Z',
  coleta: 'M66 26 C80 34 84 58 78 84 L66 80 C70 60 68 42 62 32 Z',
  pato: 'M28 30 L14 44 L26 46 L16 60 L30 58 L28 40 Z M68 30 L82 44 L70 46 L80 60 L66 58 L68 40 Z',
};

const PELO_FRONTAL = {
  // Puntas con la punta dentro del lienzo: el zoom de primer plano no las corta.
  'puntas-altas': 'M25 48 L15 19 L29 30 L31 8 L42 24 L50 6 L57 23 L67 9 L66 29 L80 18 L71 48 C65 35 57 30 48 30 C39 30 31 35 25 48 Z',
  llama: 'M27 48 C23 29 32 21 37 9 L44 23 L50 6 L56 22 L63 9 C63 21 70 29 69 48 C63 35 56 30 48 30 C40 30 33 35 27 48 Z',
  puntas: 'M26 47 L21 23 L33 32 L37 14 L46 29 L54 13 L59 30 L71 20 L70 47 C64 35 56 30 48 30 C40 30 32 35 26 47 Z',
  desordenado: 'M27 52 L24 32 L33 38 L34 22 L43 33 L50 20 L55 33 L64 23 L64 38 L72 33 L69 52 C66 40 58 33 48 33 C38 33 30 40 27 52 Z',
  corto: 'M28 44 C28 28 37 21 48 21 C59 21 68 28 68 44 L62 36 L56 42 L50 35 L43 42 L37 35 L32 42 Z',
  'melena-corta': 'M26 62 C23 38 30 20 48 20 C66 20 73 38 70 62 L62 58 C64 44 62 36 57 33 L51 39 L45 32 L38 39 L33 33 C30 40 31 50 34 58 Z',
  bob: 'M25 66 C22 38 30 19 48 19 C66 19 74 38 71 66 L61 62 C63 46 61 36 48 34 C35 36 33 46 35 62 Z',
  'melena-larga': 'M26 70 C24 40 31 20 48 20 C65 20 72 40 70 70 L62 66 C64 48 62 37 55 33 L48 40 L41 33 C34 37 32 48 34 66 Z',
  odango: 'M28 46 C29 29 38 22 48 22 C58 22 67 29 68 46 L60 35 L48 41 L36 35 Z',
  coleta: 'M28 44 C29 27 38 20 48 20 C60 20 68 28 68 42 L60 34 L52 40 L44 33 L36 40 L31 34 Z',
  pato: 'M28 48 C28 30 37 22 48 22 C59 22 68 30 68 48 L61 37 L54 43 L47 36 L40 43 L34 37 Z',
  undercut: 'M29 42 C30 25 40 18 52 19 C63 20 68 27 67 38 L58 31 C48 27 38 30 31 38 Z',
  flequillo: 'M26 52 C25 29 36 19 48 19 C61 19 70 28 70 43 C60 33 43 35 34 54 C31 60 26 59 26 52 Z',
  'mitad-mitad': 'M28 46 C28 28 37 21 48 21 L48 34 L41 41 L35 34 L31 42 Z',
  // Yusuke: engominado hacia atrás, sin flequillo, frente despejada con
  // pico de viuda en el centro y patillas cortas pegadas.
  engominado: 'M28 55 C24.5 40 27 25 37 18.5 C43 14.8 53 14.8 59 18.5 C69 25 71.5 40 68 55 L62.5 51 C63.5 43 61.5 37.5 56.5 35 C53.5 36.8 50.8 39 48 42 C45.2 39 42.5 36.8 39.5 35 C34.5 37.5 32.5 43 33.5 51 Z',
  // Vash: puntas rubias muy altas y finas, casi verticales (distintas de
  // las de Goku/Naruto), patillas y dos mechones sobre la frente.
  'puntas-rubias': 'M29 52 L23 27 L31.5 35 L30.5 13 L39.5 27 L42.5 8 L49.5 24 L55.5 8.5 L57.5 25 L66.5 13 L64.5 31 L72.5 21 L67 52 L62.5 47 C62 40 58 35.5 53.5 34.5 L51.5 42 L46.5 35.5 L42.5 43 L40 35 C34.5 35.5 31 40 33.5 47 Z',
};

/* Rasgo que lo hace reconocible de un vistazo: para el title del retrato,
   el aria-label de la lista y el chip de la ficha. */
const RASGO_EXTRA = {
  gi: 'gi con cinturón', armadura: 'armadura blanca y dorada',
  'diadema-rosa': 'diadema rosa', 'banda-ninja': 'banda ninja',
  marinera: 'traje de marinera y odango', ojeras: 'ojeras y pelo revuelto',
  'sombrero-paja': 'sombrero de paja', 'haori-cuadros': 'haori a cuadros verdes',
  kimono: 'kimono rosa y bambú en la boca', shihakusho: 'shihakusho negro',
  'cuerda-morada': 'cuerda morada y pelo en pico de pato',
  monopatin: 'monopatín y pelo blanco', 'bufanda-roja': 'bufanda roja',
  'capa-verde': 'capa verde y pañuelo blanco', 'tres-katanas': 'tres katanas y pelo verde',
  chaqueta: 'chaqueta con parche y melena lila', 'venda-ojos': 'venda en los ojos',
  traje: 'traje negro y flequillo sobre un ojo', capucha: 'capucha con orejas y pecas',
  'capucha-roja': 'capucha roja', tatuaje: 'tatuaje en el hombro',
  'uniforme-verde': 'pelo engominado, uniforme verde y Rei Gun',
  'abrigo-rojo': 'puntas rubias, gafas naranjas y abrigo rojo',
};
function rasgoAnime(a) {
  if (a.nombre === 'Zoro') return 'ojo izquierdo cerrado, tres pendientes y tres katanas';
  if (a.nombre === 'Luffy') return 'sombrero de paja y cicatriz bajo el ojo';
  if (a.nombre === 'Naruto') return 'banda ninja y bigotes en las mejillas';
  if (a.nombre === 'Tanjiro') return 'haori a cuadros y pendientes hanafuda';
  if (RASGO_EXTRA[a.extra]) return RASGO_EXTRA[a.extra];
  return a.estilo === 'odango' ? 'odango con coletas'
    : a.estilo === 'coleta' ? 'coleta larga'
    : a.estilo === 'mitad-mitad' ? 'pelo mitad blanco, mitad rojo'
    : 'personaje anime';
}

/* Expresión por personaje (anime.js: expresion): cejas y boca cambian,
   no todos sonríen igual. lado: -1 izquierda del espectador, 1 derecha. */
function cejaAnime(a, cx, lado) {
  // Pelo blanco o rubio: ceja oscurecida para que se lea sobre la piel.
  const color = a.pelo === '#f8fafc' || a.pelo === '#e5e7eb' ? '#94a3b8'
    : ['#f2c94c', '#f7c948', '#facc15', '#fde047'].includes(a.pelo) ? '#a16207'
    : a.pelo;
  const d = a.expresion === 'duro'
    ? 'M' + (cx - lado * 6.5) + ' 47.5 L' + (cx + lado * 6) + ' 44'
    : a.expresion === 'serio'
      ? 'M' + (cx - 6) + ' 45.8 L' + (cx + 6) + ' 45.2'
      : a.expresion === 'timido'
        ? 'M' + (cx - lado * 6) + ' 43.6 Q' + cx + ' 42.4 ' + (cx + lado * 6) + ' 45.4'
        : 'M' + (cx - 6.2) + ' 45.6 Q' + cx + ' 43.2 ' + (cx + 6.2) + ' 45.6';
  return '<path d="' + d + '" fill="none" stroke="' + color +
    '" stroke-width="' + (a.nombre === 'Yusuke' ? '2.9' : '2') +
    '" stroke-linecap="round" opacity="0.92"/>';
}
function bocaAnime(a) {
  if (a.nombre === 'Yusuke') { // mueca chulesca asimétrica, dientes a la vista
    return '<path d="M41.5 71 Q49 75.2 55 68.2 Q48.5 72 41.5 71 Z" fill="#7f2d2d"/>' +
      '<path d="M43 71.4 Q48.5 73.4 53.6 69.6 L52.4 71.6 Q48 73.6 44 72.6 Z" fill="#fff"/>' +
      '<path d="M56.5 66.8 Q58 68.6 57.6 70.6" fill="none" stroke="#c47b5a" stroke-width="1.3" stroke-linecap="round"/>';
  }
  if (a.nombre === 'Vash') { // sonrisa ancha y bonachona
    return '<path d="M41 69 Q48 78.5 55 69 Q48 72.8 41 69 Z" fill="#7f2d2d"/>' +
      '<path d="M42.4 69.8 Q48 72.8 53.6 69.8 L52.6 71.8 Q48 74 43.4 71.8 Z" fill="#fff"/>';
  }
  switch (a.expresion) {
    case 'alegre': // sonrisa abierta con dientes
      return '<path d="M42.5 69.5 Q48 77 53.5 69.5 Q48 72.4 42.5 69.5 Z" fill="#7f2d2d"/>' +
        '<path d="M43.6 70.2 Q48 72.6 52.4 70.2 L51.6 72 Q48 73.6 44.4 72 Z" fill="#fff"/>';
    case 'duro':
      return '<path d="M44 71.6 Q48 70.4 52 71.6" fill="none" stroke="#8a4034" stroke-width="2" stroke-linecap="round"/>';
    case 'serio':
      return '<path d="M44.6 71.2 L51.4 71.2" stroke="#8a4034" stroke-width="1.9" stroke-linecap="round"/>';
    case 'timido':
      return '<ellipse cx="48" cy="71.4" rx="2.1" ry="1.7" fill="#9a4a3a"/>';
    default: // sereno
      return '<path d="M43.8 70.2 Q48 73.6 52.2 70.2" fill="none" stroke="#9a4a3a" stroke-width="1.9" stroke-linecap="round"/>';
  }
}

/* Extras en tres capas: detrás del torso (armas, capucha, monopatín),
   ropa (armadura, marinera, haori…) y cabeza/cuello (banda, sombrero,
   bambú, bufanda). Antes solo se dibujaban 7 y el bambú de Nezuko y las
   ojeras de L nunca salían porque son bandera/extra cruzados. */
function extraDetras(a) {
  let s = '';
  if (a.espadaEspalda) {
    s += '<path d="M70 78 L84 44" stroke="#334155" stroke-width="5" stroke-linecap="round"/>' +
      '<path d="M79 56 L88 48" stroke="#facc15" stroke-width="3.4" stroke-linecap="round"/>';
  }
  if (a.extra === 'tres-katanas') {
    s += '<path d="M68 82 L86 52 M73 84 L90 60 M63 84 L79 48" stroke="#1f2937" stroke-width="4.4" stroke-linecap="round"/>' +
      '<path d="M82 60 L89 55 M86 67 L93 63 M76 56 L83 51" stroke="#facc15" stroke-width="3" stroke-linecap="round"/>';
  }
  if (a.extra === 'monopatin') {
    s += '<path d="M2 82 Q14 69 29 76 L25 86 Q12 91 3 88 Z" fill="#0ea5e9"/>' +
      '<path d="M2 82 Q14 69 29 76 L28 79.5 Q14 73 4 85.5 Z" fill="#f43f5e"/>' +
      '<circle cx="11" cy="88" r="3" fill="#f8fafc"/><circle cx="23" cy="86" r="3" fill="#f8fafc"/>';
  }
  if (a.extra === 'capucha') { // orejas de la capucha de Deku
    s += '<path d="M33 34 L27 8 L42 24 Z M63 34 L69 8 L54 24 Z" fill="#14532d"/>' +
      '<path d="M27 66 C25 44 34 30 48 30 C62 30 71 44 69 66 L63 68 C64 50 58 40 48 40 C38 40 32 50 33 68 Z" fill="#166534"/>';
  }
  if (a.extra === 'capucha-roja') {
    s += '<path d="M24 88 C22 64 32 50 48 50 C64 50 74 64 72 88 L63 89 C63 70 58 60 48 60 C38 60 33 70 33 89 Z" fill="#b91c1c"/>';
  }
  return s;
}

function extraRopa(a, id) {
  switch (a.extra) {
    case 'gi':
      return '<path d="M38 76 L48 90 L58 76 L53 74 L48 82 L43 74 Z" fill="' + a.acento + '"/>' +
        '<path d="M21 87 L75 87 L76 92 L20 92 Z" fill="' + a.acento + '"/>' +
        '<path d="M44 87 L52 87 L50 92 L46 92 Z" fill="#0f172a" opacity="0.35"/>';
    case 'armadura':
      return '<path d="M27 96 C28 84 36 77 48 77 C60 77 68 84 69 96 Z" fill="#f8fafc"/>' +
        '<path d="M27 86 C36 80 60 80 69 86 L69 91 C60 85 36 85 27 91 Z" fill="#facc15"/>' +
        '<circle cx="48" cy="83" r="3.2" fill="#2563eb"/>';
    case 'marinera':
      return '<path d="M32 75 L48 87 L64 75 L67 83 L48 95 L29 83 Z" fill="#1d4ed8"/>' +
        '<path d="M48 87 L39 81 L41 93 Z M48 87 L57 81 L55 93 Z" fill="#dc2626"/>' +
        '<circle cx="48" cy="87" r="3.4" fill="#b91c1c"/>';
    case 'haori-cuadros':
      return '<path d="M16 96 C19 81 32 75 48 75 C64 75 77 81 80 96 Z" fill="url(#' + id + 'h)"/>' +
        '<path d="M39 75 L48 88 L57 75 L52 73.5 L48 80 L44 73.5 Z" fill="#f8fafc"/>';
    case 'kimono':
      return '<path d="M39 75 L48 87 L57 75 L52 73.5 L48 80 L44 73.5 Z" fill="#fff7ed"/>' +
        '<path d="M24 86 L72 86 L73 92 L23 92 Z" fill="#be185d"/>' +
        '<path d="M48 89 L40 84.5 L41 92.5 Z M48 89 L56 84.5 L55 92.5 Z" fill="#f472b6"/>';
    case 'shihakusho':
      return '<path d="M38 76 L48 90 L58 76 L53 74 L48 82 L43 74 Z" fill="#f8fafc"/>' +
        '<path d="M28 96 L66 78 L70 84 L36 96 Z" fill="#f8fafc" opacity="0.9"/>';
    case 'cuerda-morada':
      return '<path d="M25 84 C36 90 60 90 71 84 L72 90 C60 95 36 95 24 90 Z" fill="#7c3aed"/>' +
        '<path d="M48 88 L38 81 L40 93 Z M48 88 L58 81 L56 93 Z" fill="#6d28d9"/>' +
        '<circle cx="48" cy="88" r="3" fill="#4c1d95"/>';
    case 'chaqueta':
      return '<path d="M46.8 78 L49.2 78 L49.2 96 L46.8 96 Z" fill="#facc15"/>' +
        '<path d="M38 75 L48 83 L58 75 L58 71 L38 71 Z" fill="#facc15"/>' +
        '<circle cx="61" cy="87" r="5" fill="#f8fafc"/><circle cx="61" cy="87" r="2.6" fill="#dc2626"/>';
    case 'traje':
      return '<path d="M40 75 L48 89 L56 75 L52 73 L48 79 L44 73 Z" fill="#f8fafc"/>' +
        '<path d="M46.4 79 L49.6 79 L48.8 94 L47.2 94 Z" fill="#111827"/>';
    case 'capucha':
      return '<path d="M24 87 L72 87 L73 92 L23 92 Z" fill="#dc2626"/>' +
        '<path d="M40 76 L48 85 L56 76 L52 74 L48 79 L44 74 Z" fill="#14532d"/>';
    case 'tatuaje':
      return '<path d="M33 80 C38 76 43 79 42 84 C41 88 36 89 34 86" fill="none" stroke="#1d4ed8" stroke-width="2.2" stroke-linecap="round"/>' +
        '<circle cx="38" cy="83" r="1.8" fill="#f97316"/>';
    case 'monopatin':
      return '<path d="M38 75 Q48 81 58 75 L58 71 Q48 76 38 71 Z" fill="#1e293b"/>' +
        '<path d="M16 96 C17 86 22 80 30 77 L33 96 Z M80 96 C79 86 74 80 66 77 L63 96 Z" fill="#f8fafc"/>';
    case 'tres-katanas':
      return '<path d="M24 86 L72 86 L73 92 L23 92 Z" fill="#166534"/>';
    case 'capa-verde':
      return '<path d="M20 96 C22 82 32 75 48 75 C64 75 74 82 76 96 Z" fill="#166534"/>' +
        '<path d="M41 75 L48 86 L55 75 L51 73 L48 79 L45 73 Z" fill="#f8fafc"/>' +
        '<path d="M60 84 C64 80 68 80 70 83 C67 87 63 88 60 87 Z M60 84 C64 87 68 87 70 90 C66 92 62 91 60 89 Z" fill="#e2e8f0"/>';
    case 'uniforme-verde': // gakuran de Yusuke: tapa el pico dorado genérico
      return '<path d="M16 96 C19 81 32 75 48 75 C64 75 77 81 80 96 Z" fill="#14532d"/>' +
        '<path d="M16 96 C19 81 32 75 42 75 C30 79 24 86 23 96 Z" fill="#000" opacity="0.16"/>' +
        '<path d="M48 82 L48 96" stroke="#0a2e1a" stroke-width="2"/>' +
        '<path d="M27 85.5 L38 85.5 L38 88.5 L27 88.5 Z" fill="#0f4023"/>' +
        '<circle cx="48" cy="89.8" r="1.7" fill="#facc15" stroke="#a16207" stroke-width="0.7"/>';
    case 'abrigo-rojo': // abrigo de Vash: interior negro, correa y brazo mecánico
      return '<path d="M16 96 C19 81 32 75 48 75 C64 75 77 81 80 96 Z" fill="#b91c1c"/>' +
        '<path d="M16 96 C19 81 32 75 42 75 C30 79 24 86 23 96 Z" fill="#000" opacity="0.16"/>' +
        '<path d="M39 75 L48 89 L57 75 L52 73 L48 80 L44 73 Z" fill="#1f2937"/>' +
        '<path d="M39 75 L48 89 L57 75" fill="none" stroke="#7f1d1d" stroke-width="2"/>' +
        '<path d="M19 88.5 L77 88.5 L78 92.5 L18 92.5 Z" fill="#7f1d1d"/>' +
        '<rect x="43.5" y="87.6" width="9" height="4.6" rx="1" fill="none" stroke="#facc15" stroke-width="1.6"/>' +
        '<path d="M80 96 C79.5 86 76 80 70 77 L68 96 Z" fill="#9ca3af"/>' +
        '<path d="M69 84.5 L79 83 M68.5 89.5 L80 88" stroke="#6b7280" stroke-width="1.6"/>' +
        '<circle cx="73.5" cy="80.5" r="2.3" fill="#6b7280"/>';
    default:
      return '';
  }
}

function extraCabeza(a) {
  let s = '';
  if (a.extra === 'banda-ninja') {
    s += '<path d="M27 38 L69 38 L69 48 L27 48 Z" fill="#1d4ed8"/>' +
      '<path d="M66 48 L72 62 L65 64 L61 50 Z" fill="#1e40af"/>' +
      '<rect x="38" y="39.5" width="20" height="7.5" rx="2" fill="#cbd5e1"/>' +
      '<path d="M45 43.2 a3 3 0 1 1 3 3 a2 2 0 1 0 -2 -2" fill="none" stroke="#475569" stroke-width="1.2"/>';
  } else if (a.extra === 'diadema-rosa') {
    s += '<path d="M28 40 C34 28 62 28 68 40 L64.5 43.5 C58 33.5 38 33.5 31.5 43.5 Z" fill="#e11d48"/>' +
      '<path d="M63 31 L74 24 L73 37 Z M63 31 L54 23 L55 37 Z" fill="#f472b6"/>' +
      '<circle cx="63" cy="31" r="3" fill="#be185d"/>';
  } else if (a.extra === 'sombrero-paja') {
    s += '<ellipse cx="48" cy="33" rx="31" ry="7.5" fill="#eab308"/>' +
      '<ellipse cx="48" cy="32" rx="31" ry="7.5" fill="#f5d67b"/>' +
      '<path d="M33 32 C34 20 41 15 48 15 C55 15 62 20 63 32 Z" fill="#f9e29c"/>' +
      '<path d="M40 21 C44 18 52 18 56 21 M36 26 C42 23 54 23 60 26" fill="none" stroke="#d9a441" stroke-width="1.2" opacity="0.8"/>' +
      '<path d="M33.4 28.5 L62.6 28.5 L63 32.5 L33 32.5 Z" fill="#dc2626"/>';
  } else if (a.extra === 'venda-ojos') {
    s += '<path d="M25 49 L71 46 L71 59 L25 62 Z" fill="#111827"/>' +
      '<path d="M68 52 L78 62 L72 66 L65 57 Z" fill="#1f2937"/>';
  }
  if (a.bambu || a.extra === 'bambu') {
    s += '<path d="M27 58 L37 69 M69 58 L59 69" stroke="#f472b6" stroke-width="1.6"/>' +
      '<rect x="36" y="67" width="24" height="7" rx="3.5" fill="#65a30d"/>' +
      '<path d="M43 67 L43 74 M48 67 L48 74 M53 67 L53 74" stroke="#3f6212" stroke-width="1.6"/>' +
      '<rect x="36" y="67" width="24" height="2.6" rx="1.3" fill="#a3e635" opacity="0.75"/>';
  }
  if (a.extra === 'bufanda-roja') {
    s += '<path d="M28 73 C38 80 58 80 68 73 L70 84 C58 91 38 91 26 84 Z" fill="#b91c1c"/>' +
      '<path d="M58 82 L67 82 L65 94 L56 94 Z" fill="#991b1b"/>' +
      '<path d="M32 77.5 C42 82.5 54 82.5 64 77.5" fill="none" stroke="#7f1d1d" stroke-width="1.6"/>';
  }
  if (a.extra === 'uniforme-verde') { // cuello alzado del gakuran, botón dorado
    s += '<path d="M31 78 C38 85 58 85 65 78 L66.5 88 C57 93 39 93 29.5 88 Z" fill="#175c33"/>' +
      '<path d="M31 78 C38 85 58 85 65 78" fill="none" stroke="#2f7d4f" stroke-width="2"/>' +
      '<circle cx="48" cy="87.6" r="1.9" fill="#facc15" stroke="#a16207" stroke-width="0.7"/>';
  }
  if (a.extra === 'abrigo-rojo') { // cuello alto del abrigo, alas junto a la mandíbula
    s += '<path d="M29.5 89 C27 79 29 70 34 65.5 L38.5 72 C36.5 78 36.5 84 38.5 89 Z" fill="#991b1b"/>' +
      '<path d="M66.5 89 C69 79 67 70 62 65.5 L57.5 72 C59.5 78 59.5 84 57.5 89 Z" fill="#991b1b"/>' +
      '<path d="M34 65.5 L38.5 72 M62 65.5 L57.5 72" stroke="#dc2626" stroke-width="1.8" stroke-linecap="round"/>';
  }
  if (a.gafas) { // gafas redondas naranjas de Vash (solo él lleva gafas)
    s += '<path d="M28.5 52 L24.5 50.5 M67.5 52 L71.5 50.5" stroke="#7c2d12" stroke-width="2" stroke-linecap="round"/>' +
      '<circle cx="37" cy="55" r="9" fill="#f97316" opacity="0.32"/>' +
      '<circle cx="59" cy="55" r="9" fill="#f97316" opacity="0.32"/>' +
      '<circle cx="37" cy="55" r="9" fill="none" stroke="#7c2d12" stroke-width="2.1"/>' +
      '<circle cx="59" cy="55" r="9" fill="none" stroke="#7c2d12" stroke-width="2.1"/>' +
      '<path d="M46 52.5 Q48 50.4 50 52.5" fill="none" stroke="#7c2d12" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M33 50.5 L36.5 47 M55 50.5 L58.5 47" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity="0.55"/>';
  }
  return s;
}

/* Capa final sobre todo lo demás: gesto de Yusuke, la Rei Gun cargando
   en la punta del índice (mano derecha del espectador, junto a la cara). */
function extraFrente(a) {
  if (a.extra !== 'uniforme-verde') return '';
  return '<path d="M69.5 96 L71.5 80.5 L89 80.5 L90.5 96 Z" fill="#0f4023"/>' +
    '<path d="M71 84 L89.8 84" stroke="#2f7d4f" stroke-width="2.2"/>' +
    '<rect x="79.4" y="54" width="4.8" height="17" rx="2.4" fill="' + a.piel + '"/>' +
    '<ellipse cx="72" cy="74" rx="2.9" ry="5.4" fill="' + a.piel + '" transform="rotate(-52 72 74)"/>' +
    '<path d="M73.5 82 C71.5 73.5 75 67.5 80.5 67.5 C86 67.5 88.5 73.5 87.5 82 Z" fill="' + a.piel + '"/>' +
    '<path d="M76.5 72.5 Q80.5 74.5 84.5 72.5 M76 77 Q80.5 79 85 77" fill="none" stroke="#c47b5a" stroke-width="1.3" stroke-linecap="round"/>' +
    '<circle cx="81.8" cy="48.5" r="7" fill="#38bdf8" opacity="0.32"/>' +
    '<circle cx="81.8" cy="48.5" r="4" fill="#7dd3fc"/>' +
    '<circle cx="81.8" cy="48.5" r="1.8" fill="#fff"/>' +
    '<path d="M81.8 39.5 L81.8 42.5 M74 44 L76.2 46 M89.6 44 L87.4 46" stroke="#7dd3fc" stroke-width="1.8" stroke-linecap="round"/>';
}

/* Brillo/mechones del pelo: los dos arcos genéricos, salvo engominado
   (mechones peinados hacia atrás) y puntas rubias (líneas por punta). */
function peloDetalle(a) {
  if (a.estilo === 'engominado') {
    return '<path d="M34 26.5 C41 20.5 55 20.5 62 26.5" fill="none" stroke="' +
      (a.peloBrillo || '#fff') + '" stroke-width="2.4" stroke-linecap="round" opacity="0.45"/>' +
      '<path d="M36 37 C37 29.5 40 23.5 44.5 20.5 M48 39.5 C48 31.5 49.5 25 53 21 M60 37 C59 29.5 56 23.5 51.5 20.5" fill="none" stroke="' +
      (a.peloBrillo || '#fff') + '" stroke-width="1.3" stroke-linecap="round" opacity="0.5"/>';
  }
  if (a.estilo === 'puntas-rubias') {
    return '<path d="M36 34 L34 18 M46 32 L44.5 15 M56 32 L57 16 M63 36 L65 22" fill="none" stroke="#c98a1b" stroke-width="1.6" stroke-linecap="round" opacity="0.55"/>' +
      '<path d="M38 30 L37 20 M52 28 L53 18" fill="none" stroke="' +
      (a.peloBrillo || '#fff') + '" stroke-width="1.8" stroke-linecap="round" opacity="0.8"/>';
  }
  return '<path d="M34 31 C40 25.5 52 23.5 60 28.5" fill="none" stroke="' +
      (a.peloBrillo || '#ffffff') + '" stroke-width="2.6" stroke-linecap="round" opacity="0.55"/>' +
    '<path d="M37 36 C42 31.5 52 30.5 58 33.5" fill="none" stroke="' +
      (a.peloBrillo || '#ffffff') + '" stroke-width="1.5" stroke-linecap="round" opacity="0.35"/>';
}

function retratoAnime(agente, clase) {
  const a = animeDeAgente(agente || {});
  const fondo = colorSeguro(agente && agente.color, a.torso);
  const id = 'ozr' + (++retratoSeq);
  const tam = Number.isFinite(a.ojosTam) ? a.ojosTam : 1;
  const trasero = PELO_TRASERO[a.estilo]
    ? '<path d="' + PELO_TRASERO[a.estilo] + '" fill="' + a.pelo + '"/>' : '';
  const odango = a.estilo === 'odango'
    ? '<circle cx="27" cy="24" r="10" fill="' + a.pelo + '"/><circle cx="69" cy="24" r="10" fill="' + a.pelo + '"/>' +
      '<circle cx="27" cy="24" r="4.2" fill="#dc2626"/><circle cx="69" cy="24" r="4.2" fill="#dc2626"/>' +
      '<path d="M40 35 Q48 29 56 35 L54 40 Q48 36 42 40 Z" fill="#facc15"/>' +
      '<circle cx="48" cy="35.5" r="3" fill="#dc2626"/>' : '';
  const mitad = a.estilo === 'mitad-mitad'
    ? '<path d="M48 21 C59 21 68 28 68 46 L64 36 L57 42 L48 34 Z" fill="#dc2626"/>' : '';
  // Ojo grande de primer plano; Zoro lleva el izquierdo cerrado.
  const ojo = (cx, lado) => {
    if (a.nombre === 'Zoro' && lado < 0) {
      return '<path d="M' + (cx - 6.5) + ' 55.5 Q' + cx + ' 58 ' + (cx + 6.5) +
        ' 55.5" fill="none" stroke="#26221f" stroke-width="2.6" stroke-linecap="round"/>' +
        cejaAnime(a, cx, lado);
    }
    const rx = 4.3 * tam;
    const ry = 5.1 * tam;
    const pestana = a.femenino
      ? '<path d="M' + (cx + lado * 7.2) + ' 52.6 L' + (cx + lado * 9.6) + ' 50.4" stroke="#26221f" stroke-width="2.2" stroke-linecap="round"/>'
      : '';
    return '<path d="M' + (cx - 7.4) + ' 55 Q' + cx + ' 47.8 ' + (cx + 7.4) + ' 55 Q' + cx + ' 60.4 ' + (cx - 7.4) + ' 55 Z" fill="#fff"/>' +
      '<ellipse cx="' + cx + '" cy="54.8" rx="' + rx.toFixed(1) + '" ry="' + ry.toFixed(1) + '" fill="' + a.ojos + '"/>' +
      '<ellipse cx="' + cx + '" cy="55" rx="' + (rx * 0.45).toFixed(1) + '" ry="' + (ry * 0.58).toFixed(1) + '" fill="#17120e"/>' +
      '<circle cx="' + (cx - 1.5) + '" cy="52.2" r="1.5" fill="#fff"/>' +
      '<circle cx="' + (cx + 1.8) + '" cy="57.6" r="0.9" fill="#fff" opacity="0.9"/>' +
      '<path d="M' + (cx - 7.8) + ' 54.4 Q' + cx + ' 46.8 ' + (cx + 7.8) + ' 54.4" fill="none" stroke="#26221f" stroke-width="2.7" stroke-linecap="round"/>' +
      pestana + cejaAnime(a, cx, lado);
  };
  const ojeras = a.ojeras || a.extra === 'ojeras';
  const marcas =
    (a.bigotes ? '<path d="M28.5 61.5 L38.5 63.5 M29 66 L38.5 64.8 M67.5 61.5 L57.5 63.5 M67 66 L57.5 64.8" stroke="#9a6a44" stroke-width="1.3" stroke-linecap="round"/>' : '') +
    (ojeras ? '<path d="M30.5 61.5 Q37 64.5 43.5 61.5 M52.5 61.5 Q59 64.5 65.5 61.5" fill="none" stroke="#8b7d8f" stroke-width="2" opacity="0.75"/>' : '') +
    (a.cicatrizOjo && a.nombre === 'Todoroki'
      ? '<ellipse cx="59" cy="54" rx="7" ry="8" fill="#e8a58c" opacity="0.55"/>' : '') +
    (a.cicatrizOjo && a.nombre !== 'Zoro' && a.nombre !== 'Todoroki'
      ? '<path d="M33.5 59.5 L33.5 65 M31.5 62.2 L35.5 62.2" stroke="#c47b5a" stroke-width="1.5" stroke-linecap="round"/>' : '') +
    (a.nombre === 'Zoro' ? '<path d="M37 47 L37 64" stroke="#c47b5a" stroke-width="1.7" stroke-linecap="round"/>' : '') +
    (a.cicatrizCruz ? '<path d="M30 59 L37 67 M37 59 L30 67" stroke="#c47b5a" stroke-width="1.6" stroke-linecap="round"/>' : '') +
    (a.marcaFrente ? '<ellipse cx="39" cy="40" rx="5.5" ry="3.8" fill="#b45309" opacity="0.75" transform="rotate(-14 39 40)"/>' : '') +
    (a.pecas ? '<circle cx="34" cy="62" r="1" fill="#b45309"/><circle cx="38" cy="63.4" r="1" fill="#b45309"/><circle cx="58" cy="63.4" r="1" fill="#b45309"/><circle cx="62" cy="62" r="1" fill="#b45309"/>' : '') +
    (a.pendientes && a.nombre === 'Tanjiro'
      ? '<rect x="23.5" y="58" width="5.5" height="10" rx="2" fill="#fff7ed"/><circle cx="26.2" cy="62" r="1.9" fill="#dc2626"/>' +
        '<rect x="67" y="58" width="5.5" height="10" rx="2" fill="#fff7ed"/><circle cx="69.8" cy="62" r="1.9" fill="#dc2626"/>' : '') +
    (a.pendientes && a.nombre === 'Zoro'
      ? '<circle cx="26" cy="59" r="1.9" fill="#facc15"/><circle cx="26" cy="63.5" r="1.9" fill="#facc15"/><circle cx="26" cy="68" r="1.9" fill="#facc15"/>' : '') +
    (a.lazo ? '<path d="M64 28 L77 20 L76 35 Z M64 28 L53 21 L55 36 Z" fill="' + a.lazo + '"/><circle cx="64" cy="28" r="3.2" fill="' + a.lazo + '"/>' : '') +
    (a.nombre === 'Vash' ? '<circle cx="64.5" cy="66.5" r="1.15" fill="#7c4a2d"/>' +
      '<circle cx="70" cy="61.5" r="2.3" fill="none" stroke="#facc15" stroke-width="1.5"/>' : '');
  const rubor = a.femenino || a.expresion === 'timido' || a.expresion === 'alegre'
    ? '<ellipse cx="33" cy="65" rx="5" ry="2.8" fill="#fb7185" opacity="' +
      (a.femenino ? '0.38' : '0.2') + '"/>' +
      '<ellipse cx="63" cy="65" rx="5" ry="2.8" fill="#fb7185" opacity="' +
      (a.femenino ? '0.38' : '0.2') + '"/>'
    : '';
  const span = el('span', 'oz-avatar oz-retrato' + (clase ? ' ' + clase : ''));
  span.setAttribute('aria-hidden', 'true');
  span.title = a.nombre + ' · ' + rasgoAnime(a);
  span.innerHTML =
    '<svg viewBox="0 0 96 96" role="img" aria-hidden="true" focusable="false">' +
    '<defs><radialGradient id="' + id + '" cx="35%" cy="25%" r="95%">' +
    '<stop offset="0%" stop-color="' + fondo + '"/><stop offset="100%" stop-color="#141126"/></radialGradient>' +
    '<pattern id="' + id + 'h" width="12" height="12" patternUnits="userSpaceOnUse">' +
    '<rect width="12" height="12" fill="#166534"/><rect width="6" height="6" fill="#052e16"/>' +
    '<rect x="6" y="6" width="6" height="6" fill="#052e16"/></pattern></defs>' +
    '<rect width="96" height="96" fill="url(#' + id + ')"/>' +
    '<circle cx="80" cy="14" r="16" fill="#ffffff" opacity="0.13"/>' +
    '<circle cx="12" cy="84" r="11" fill="#ffffff" opacity="0.09"/>' +
    // Primer plano: zoom sobre la cara (la silueta y el extra siguen dentro).
    '<g transform="translate(48 51) scale(1.14) translate(-48 -51)">' +
    trasero + extraDetras(a) +
    '<path d="M16 96 C19 81 32 75 48 75 C64 75 77 81 80 96 Z" fill="' + a.torso + '"/>' +
    '<path d="M16 96 C19 81 32 75 48 75 L42 75 C30 79 24 86 23 96 Z" fill="#000" opacity="0.13"/>' +
    '<path d="M40 76 L48 88 L56 76 L52 74.5 L48 80.5 L44 74.5 Z" fill="' + a.acento + '"/>' +
    extraRopa(a, id) +
    '<rect x="42.5" y="68" width="11" height="11" rx="3.5" fill="' + a.piel + '"/>' +
    '<path d="M42.5 68 L53.5 68 L53.5 73.5 C50 75.5 46 75.5 42.5 73.5 Z" fill="#000" opacity="0.14"/>' +
    '<circle cx="26.8" cy="55" r="4.6" fill="' + a.piel + '"/><circle cx="69.2" cy="55" r="4.6" fill="' + a.piel + '"/>' +
    '<path d="M48 84 C34.5 78.5 26.5 66.5 26.5 49.5 C26.5 34.5 35.5 25 48 25 C60.5 25 69.5 34.5 69.5 49.5 C69.5 66.5 61.5 78.5 48 84 Z" fill="' + a.piel + '"/>' +
    rubor + ojo(37, -1) + ojo(59, 1) +
    '<path d="M48 60.5 L46.9 65.4 Q48 66.6 49.3 65.8" fill="none" stroke="#c47b5a" stroke-width="1.2" stroke-linecap="round"/>' +
    bocaAnime(a) + marcas +
    '<path d="' + (PELO_FRONTAL[a.estilo] || PELO_FRONTAL.corto) + '" fill="' + a.pelo + '"/>' +
    peloDetalle(a) +
    mitad + odango + extraCabeza(a) + extraFrente(a) +
    '</g></svg>';
  return span;
}
function normalizarTexto(valor) {
  return String(valor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function iniciales(nombre) {
  const partes = String(nombre || '?').trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '?';
  return (partes[0][0] + (partes.length > 1 ? partes[1][0] : '')).toUpperCase();
}

function formatearFecha(valor) {
  if (!valor) return null;
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return String(valor);
  return new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(fecha);
}

function urlSegura(valor) {
  try {
    const url = new URL(String(valor));
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/* ----- Salud de los agentes (latidos, alertas, última pieza) ----- */

const SALUD_ETIQUETA = {
  ok: 'Al día',
  'sin-latido': 'Sin latido',
  descanso: 'En descanso',
  vencido: 'ETA vencida',
};

// Fecha ISO o epoch (s o ms) -> ms, o null si no se entiende.
function fechaMs(valor) {
  if (valor == null || valor === '') return null;
  if (typeof valor === 'number' && Number.isFinite(valor)) {
    return valor < 1e12 ? valor * 1000 : valor;
  }
  const ms = new Date(valor).getTime();
  return Number.isFinite(ms) ? ms : null;
}

// Segundos -> «hace 12 s» / «hace 3 min» / «hace 2 h 5 min» / «hace 3 d».
function haceTexto(segundos) {
  const s = Math.max(0, Math.floor(segundos));
  if (s < 60) return 'hace ' + s + ' s';
  const min = Math.floor(s / 60);
  if (min < 60) return 'hace ' + min + ' min';
  const h = Math.floor(min / 60);
  if (h < 24) return 'hace ' + h + ' h' + (min % 60 ? ' ' + (min % 60) + ' min' : '');
  const d = Math.floor(h / 24);
  return 'hace ' + d + (d === 1 ? ' día' : ' días');
}

// Alertas de un agente: sin latido con tarea abierta, o ETA vencida.
// Sin campos de salud (foto) solo puede saltar la ETA vencida, vía cuenta atrás.
function alertaDe(agente) {
  const motivos = [];
  const tareaAbierta = typeof agente.tareaAbierta === 'boolean'
    ? agente.tareaAbierta
    : Boolean(agente.tarea) && agente.estado !== 'descanso' && agente.ultimoTipo !== 'fin';
  const sinLatido = agente.salud === 'sin-latido' && tareaAbierta;
  if (sinLatido) motivos.push('sin latido con tarea abierta');
  const cuenta = cuentaAtras(agente);
  const vencido = agente.salud === 'vencido' || (cuenta && cuenta.clase === 'vencido');
  if (vencido) motivos.push('ETA vencida');
  return { sinLatido, vencido, motivos };
}

// Firma para comparar estados ignorando la antigüedad, que cambia en cada
// refresco y no debe repintar lista ni ficha (parpadeo / pérdida de scroll).
function firmaSinVolatil(valor) {
  return JSON.stringify(valor == null ? null : valor, (clave, v) =>
    clave === 'antiguedadSeg' ? undefined : v);
}

export function montarUI({ contenedor, estado, onTeletransporte, onVista, onPaseo, onConstruccion } = {}) {
  if (!contenedor) throw new Error('montarUI: falta el contenedor');
  let datos = estado || {};
  let agentes = Array.isArray(datos.agentes) ? datos.agentes : [];

  // Instante del último latido por agente, deducido de antiguedadSeg y de la
  // fecha del estado: así la antigüedad avanza en cliente entre refrescos
  // sin repintar nada, solo cambiando textos.
  const latidoEn = new Map();
  function registrarLatidos() {
    const baseMs = fechaMs(datos.actualizado);
    const ahora = Date.now();
    agentes.forEach((agente) => {
      if (!Number.isFinite(agente.antiguedadSeg)) { latidoEn.delete(agente.id); return; }
      const referencia = baseMs != null && baseMs <= ahora ? baseMs : ahora;
      latidoEn.set(agente.id, referencia - agente.antiguedadSeg * 1000);
    });
  }
  registrarLatidos();
  function antiguedadActual(agente, ahoraMs = Date.now()) {
    const en = latidoEn.get(agente.id);
    if (en != null) return Math.max(0, (ahoraMs - en) / 1000);
    return Number.isFinite(agente.antiguedadSeg) ? agente.antiguedadSeg : null;
  }
  function nombreProyecto(idONombre) {
    if (!idONombre) return null;
    const proyectos = Array.isArray(datos.proyectos) ? datos.proyectos : [];
    const p = proyectos.find((x) => x.id === idONombre || x.nombre === idONombre);
    return p ? (p.nombre || idONombre) : String(idONombre);
  }

  if (getComputedStyle(contenedor).position === 'static') {
    contenedor.style.position = 'relative';
  }

  const raiz = el('div', 'oz-ui');

  /* ----- Barra superior ----- */
  const topbar = el('header', 'oz-panel oz-topbar');
  const brand = el('div', 'oz-brand');
  const logo = el('span', 'oz-logo', 'Z');
  logo.setAttribute('aria-hidden', 'true');
  const brandText = el('div', 'oz-brand-text');
  brandText.append(el('h1', 'oz-title', 'Oficina Zeta'));
  const fechaEl = el('p', 'oz-updated');
  const pintarFecha = () => {
    const fecha = formatearFecha(datos.actualizado);
    const texto = fecha ? 'Actualizado el ' + fecha : 'Sin fecha de actualización';
    if (fechaEl.textContent !== texto) fechaEl.textContent = texto;
    fechaEl.title = fecha ? 'Estado actualizado el ' + fecha : texto;
  };
  pintarFecha();
  brandText.append(fechaEl);
  brand.append(logo, brandText);
  topbar.append(brand);

  // Detalle del panel: plegado por defecto también en PC, para que la
  // oficina se vea; el resumen (salud · tokens · agentes) queda visible.
  const panelDetalle = el('div', 'oz-panel-detalle');
  panelDetalle.id = 'oz-panel-detalle';
  panelDetalle.hidden = true;

  const acciones = el('div', 'oz-topbar-actions');

  const btnAviso = el('button', 'oz-chip-btn');
  btnAviso.type = 'button';
  btnAviso.setAttribute('aria-expanded', 'false');
  const punto = el('span', 'oz-dot');
  punto.setAttribute('aria-hidden', 'true');
  btnAviso.append(punto, el('span', null, 'En vivo · se refresca solo'));
  acciones.append(btnAviso);

  const btnAyuda = el('button', 'oz-chip-btn');
  btnAyuda.type = 'button';
  btnAyuda.setAttribute('aria-expanded', 'false');
  btnAyuda.append(el('span', null, 'Controles'), el('kbd', 'oz-kbd', 'H'));
  acciones.append(btnAyuda);

  /* ----- Panel de salud (resumen visible + detalle desplegable) ----- */
  const btnSalud = el('button', 'oz-salud-resumen');
  btnSalud.type = 'button';
  btnSalud.setAttribute('aria-expanded', 'false');
  btnSalud.setAttribute('aria-controls', 'oz-panel-detalle');
  btnSalud.setAttribute('aria-label',
    'Resumen: salud, tokens y agentes. Desplegar el detalle (tecla I)');
  const saludPunto = el('span', 'oz-salud-punto');
  saludPunto.setAttribute('aria-hidden', 'true');
  const saludTexto = el('span', 'oz-salud-texto');
  const saludChevron = el('span', 'oz-chevron');
  saludChevron.setAttribute('aria-hidden', 'true');
  saludChevron.innerHTML =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICONO_CHEVRON + '</svg>';
  const resumenTokens = el('span', 'oz-resumen-chip oz-resumen-tokens', '✦ Tokens…');
  const resumenAgentes = el('span', 'oz-resumen-chip oz-resumen-agentes',
    agentes.length + (agentes.length === 1 ? ' agente' : ' agentes'));
  btnSalud.append(saludPunto, saludTexto, resumenTokens, resumenAgentes, saludChevron);
  const saludDetalle = el('div', 'oz-salud-detalle');

  /* ----- Contador luminoso de tokens de Muse ----- */
  const cajaTokens = el('div', 'oz-tokens');
  cajaTokens.setAttribute('aria-label', 'Tokens de Muse');
  const tokTitulo = el('div', 'oz-tokens-titulo', '✦ TOKENS DE MUSE');
  const tokCuerpo = el('div', 'oz-tokens-cuerpo');
  const tokAnillo = el('div', 'oz-tokens-anillo');
  tokAnillo.setAttribute('aria-hidden', 'true');
  const tokFilas = el('div', 'oz-tokens-filas');
  const tokSemanal = el('div', 'oz-tokens-fila');
  const tokPromo = el('div', 'oz-tokens-fila');
  const tokFecha = el('div', 'oz-tokens-fecha');
  tokFilas.append(tokSemanal, tokPromo);
  tokCuerpo.append(tokAnillo, tokFilas);
  cajaTokens.append(tokTitulo, tokCuerpo, tokFecha);
  let tokensFirma = '';
  function pintarTokens() {
    const t = normalizarTokens(datos.tokens);
    const firma = JSON.stringify(t);
    if (firma === tokensFirma) return; // sin parpadeo en refresco
    tokensFirma = firma;
    const resta = Math.max(0, 100 - t.semanalUsadoPct);
    const circ = 2 * Math.PI * 26;
    tokAnillo.innerHTML =
      '<svg viewBox="0 0 64 64"><defs><linearGradient id="oz-tok-grad" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="#2dd4bf"/><stop offset="100%" stop-color="#a78bfa"/></linearGradient></defs>' +
      '<circle cx="32" cy="32" r="26" class="oz-tokens-anillo-fondo"/>' +
      '<circle cx="32" cy="32" r="26" class="oz-tokens-anillo-valor' + (resta === 0 ? ' oz-tokens-anillo-cero' : '') +
      '" stroke-dasharray="' + circ.toFixed(1) + '" stroke-dashoffset="' +
      (circ * (1 - resta / 100)).toFixed(1) + '"/></svg>' +
      '<span class="oz-tokens-anillo-cifra">' + resta + '<small>% libre</small></span>';
    tokSemanal.replaceChildren(
      el('span', 'oz-tokens-etiqueta', 'Semanal'),
      el('span', 'oz-tokens-cifra' + (resta === 0 ? ' oz-tokens-agotado' : ''),
        resta + ' % libre'),
      el('span', 'oz-tokens-nota',
        t.semanalUsadoPct + ' % usado · reinicia ' + fmtFechaTokens(t.semanalReinicia)));
    const barra = el('span', 'oz-tokens-barra');
    const relleno = el('span', 'oz-tokens-relleno');
    relleno.style.width = resta + '%';
    barra.append(relleno);
    tokSemanal.append(barra);
    tokPromo.replaceChildren(
      el('span', 'oz-tokens-etiqueta', 'Promocionales'),
      el('span', 'oz-tokens-cifra oz-tokens-promo',
        fmtMillones(t.promoRestantesMillones) + ' M'),
      el('span', 'oz-tokens-nota',
        'restantes · ' + t.promoUsadoPct + ' % usado · no caducan'));
    const barraPromo = el('span', 'oz-tokens-barra oz-tokens-barra-promo');
    const rellenoPromo = el('span', 'oz-tokens-relleno oz-tokens-relleno-promo');
    rellenoPromo.style.width = Math.max(2, 100 - t.promoUsadoPct) + '%';
    barraPromo.append(rellenoPromo);
    tokPromo.append(barraPromo);
    tokFecha.textContent = 'Actualizado el ' + fmtFechaTokens(t.actualizado) +
      ' · automático cada 2 min · la fuente baja en saltos de 100 M';
    const resumenTok = '✦ ' + resta + ' % libre · ' +
      fmtMillones(t.promoRestantesMillones) + ' M promo';
    if (resumenTokens.textContent !== resumenTok) resumenTokens.textContent = resumenTok;
    resumenTokens.classList.toggle('oz-resumen-agotado', resta === 0);
    resumenTokens.title = 'Tokens de Muse: ' + resta + ' % semanal libre, ' +
      fmtMillones(t.promoRestantesMillones) + ' M promocionales restantes';
  }
  pintarTokens();

  // Foto de salud derivada: campos raíz si la API los da; si no, de agentes.
  function resumenSalud() {
    const raizSalud = datos.salud && typeof datos.salud === 'object' ? datos.salud : null;
    const conLatido = agentes.some((a) => Number.isFinite(a.antiguedadSeg) || a.salud);
    const alertas = agentes
      .map((agente) => ({ agente, alerta: alertaDe(agente) }))
      .filter((x) => x.alerta.motivos.length);
    const numero = (valor, derivado) => (Number.isFinite(valor) ? valor : derivado);
    const trabajando = numero(raizSalud && raizSalud.trabajando,
      agentes.filter((a) => (a.estadoDeclarado || a.estado) === 'trabajando' && a.salud !== 'descanso').length);
    const sinLatido = numero(raizSalud && raizSalud.sinLatido,
      agentes.filter((a) => a.salud === 'sin-latido').length);
    const descanso = numero(raizSalud && raizSalud.descanso,
      agentes.filter((a) => a.salud === 'descanso' || a.estado === 'descanso').length);
    const vencidos = numero(raizSalud && raizSalud.vencidos,
      alertas.filter((x) => x.alerta.vencido).length);
    let porProyecto = [];
    const crudo = raizSalud && raizSalud.agentesPorProyecto;
    if (Array.isArray(crudo)) {
      porProyecto = crudo.map((x) => ({
        nombre: nombreProyecto(x && (x.proyecto || x.nombre || x.id)),
        total: Number(x && (x.agentes ?? x.total ?? x.cantidad)),
      })).filter((x) => x.nombre && Number.isFinite(x.total));
    } else if (crudo && typeof crudo === 'object') {
      porProyecto = Object.entries(crudo)
        .map(([clave, total]) => ({ nombre: nombreProyecto(clave), total: Number(total) }))
        .filter((x) => x.nombre && Number.isFinite(x.total));
    }
    if (!porProyecto.length) {
      const conteo = new Map();
      agentes.forEach((a) => {
        const nombre = nombreProyecto(a.proyecto);
        if (nombre) conteo.set(nombre, (conteo.get(nombre) || 0) + 1);
      });
      porProyecto = [...conteo.entries()].map(([nombre, total]) => ({ nombre, total }));
    }
    porProyecto.sort((a, b) => b.total - a.total);
    const ultimasPiezas = raizSalud && Array.isArray(raizSalud.ultimasPiezas)
      ? raizSalud.ultimasPiezas.filter(Boolean) : [];
    const ultimaPieza = (raizSalud && raizSalud.ultimaPieza) || ultimasPiezas[0] || null;
    const antiguedades = agentes.map((a) => antiguedadActual(a)).filter((s) => s != null);
    const gojo = agentes.find((a) => a.id === 'orquestador') || null;
    const libres = agentes.filter((a) => AGENTES_GOJO.has(a.id) && a.id !== 'orquestador' &&
      a.estado === 'descanso' && !a.tareaAbierta &&
      !String(a.tarea || '').startsWith('Bloqueada por Gojo; pendiente de reasignación'));
    const tareasPendientes = agentes.filter((a) =>
      String(a.tarea || '').startsWith('Bloqueada por Gojo; pendiente de reasignación'));
    const rondaTexto = gojo ? String(gojo.tarea || '') : '';
    const ronda = rondaTexto.match(/^Ronda cada 5 min:\s*(\d+) bloqueadas,\s*(\d+) reasignadas,\s*(\d+) pendientes;\s*(\d+) agentes libres\./i);
    return {
      foto: !raizSalud && !conLatido,
      alertas, trabajando, sinLatido, descanso, vencidos,
      porProyecto, ultimaPieza, ultimasPiezas,
      latidoMasRecienteSeg: antiguedades.length ? Math.min(...antiguedades) : null,
      gojo: gojo ? { agente: gojo, ronda, libres, tareasPendientes, texto: rondaTexto } : null,
    };
  }

  let saludResumenTexto = '';
  function pintarResumenSalud() {
    const s = resumenSalud();
    const partes = [];
    if (s.alertas.length) {
      partes.push('⚠ ' + s.alertas.length + (s.alertas.length === 1 ? ' alerta' : ' alertas'));
    } else {
      partes.push('Salud');
    }
    if (s.foto) {
      partes.push(agentes.length + ' en la foto', 'sin latidos en vivo');
    } else {
      partes.push(s.trabajando + ' trabajando');
    }
    const texto = partes.join(' · ');
    if (texto !== saludResumenTexto) {
      saludResumenTexto = texto;
      saludTexto.textContent = texto;
    }
    const textoAgentes = agentes.length + (agentes.length === 1 ? ' agente' : ' agentes');
    if (resumenAgentes.textContent !== textoAgentes) resumenAgentes.textContent = textoAgentes;
    btnSalud.title = texto + ' · ' + resumenTokens.textContent +
      ' · ' + textoAgentes + ' — clic o tecla I para el detalle';
    const nivel = s.alertas.some((x) => x.alerta.vencido) ? 'peligro'
      : s.alertas.length ? 'alerta' : s.foto ? 'foto' : 'ok';
    const clasePunto = 'oz-salud-punto oz-salud-punto-' + nivel;
    if (saludPunto.className !== clasePunto) saludPunto.className = clasePunto;
    btnSalud.classList.toggle('oz-salud-con-alerta', s.alertas.length > 0);
    return s;
  }

  let saludDetalleFirma = null;
  function pintarDetalleSalud() {
    const s = resumenSalud();
    const firma = firmaSinVolatil({
      salud: datos.salud || null,
      agentes: agentes.map((a) => [a.id, a.nombre, a.salud, a.tareaAbierta, a.estado, a.proyecto, a.tarea]),
    });
    if (firma === saludDetalleFirma) return;
    saludDetalleFirma = firma;
    saludDetalle.replaceChildren();

    const filaSalud = (etiqueta, contenido) => {
      const div = el('div', 'oz-salud-fila');
      div.append(el('span', 'oz-salud-etiqueta', etiqueta));
      const valor = el('span', 'oz-salud-valor');
      if (typeof contenido === 'string') valor.textContent = contenido;
      else if (contenido) valor.append(contenido);
      div.append(valor);
      saludDetalle.append(div);
      return valor;
    };

    if (s.foto) {
      filaSalud('Latidos', 'Sin datos en vivo: esto es la foto de estado.json; ' +
        'los latidos llegan cuando los agentes emiten eventos.');
    } else {
      const latidoValor = filaSalud('Último latido', s.latidoMasRecienteSeg != null
        ? haceTexto(s.latidoMasRecienteSeg) : 'Sin latidos registrados');
      latidoValor.dataset.saludLatido = '1';
      filaSalud('Agentes', s.trabajando + ' trabajando · ' + s.sinLatido + ' sin latido · ' +
        s.descanso + ' en descanso · ' + s.vencidos + ' con ETA vencida');
    }

    if (s.gojo) {
      const rondaGojo = el('section', 'oz-gojo');
      rondaGojo.setAttribute('aria-label', 'Última revisión automática de Gojo');
      const titulo = el('div', 'oz-gojo-cabecera');
      titulo.append(el('strong', null, 'Gojo · revisión automática'));
      if (s.gojo.agente.ultimaActividad) {
        const edad = antiguedadActual(s.gojo.agente);
        if (edad != null) {
          const hace = el('span', 'oz-gojo-hace', 'hace ' + haceTexto(edad));
          hace.dataset.gojoEdad = s.gojo.agente.id;
          titulo.append(hace);
        }
      }
      rondaGojo.append(titulo);
      if (s.gojo.ronda) {
        const [bloqueadas, reasignadas, pendientes, libresReportados] = s.gojo.ronda.slice(1).map(Number);
        const cifras = el('div', 'oz-gojo-cifras');
        [
          [bloqueadas, 'bloqueadas'], [reasignadas, 'reasignadas'],
          [pendientes, 'pendientes'], [libresReportados, 'libres'],
        ].forEach(([n, etiqueta]) => {
          const chip = el('span', 'oz-gojo-chip');
          chip.append(el('b', null, String(n)), document.createTextNode(' ' + etiqueta));
          cifras.append(chip);
        });
        rondaGojo.append(cifras);
      } else {
        rondaGojo.append(el('p', 'oz-gojo-sin-ronda', s.gojo.texto ||
          'Aún no hay una revisión registrada. Gojo comprueba alertas y disponibilidad cada 5 minutos.'));
      }
      if (s.gojo.libres.length) {
        const listaLibres = el('div', 'oz-gojo-libres');
        listaLibres.append(el('span', 'oz-gojo-etiqueta', 'Disponibles para Gojo'));
        s.gojo.libres.slice(0, 6).forEach((agente) => {
          const btn = el('button', 'oz-gojo-agente', agente.nombre || agente.id);
          btn.type = 'button';
          btn.title = (agente.rol || agente.id) + ' · abrir ficha';
          btn.addEventListener('click', () => abrirFicha('agente', agente));
          listaLibres.append(btn);
        });
        if (s.gojo.libres.length > 6) {
          listaLibres.append(el('span', 'oz-gojo-mas', '+' + (s.gojo.libres.length - 6)));
        }
        rondaGojo.append(listaLibres);
      } else {
        const pendientes = s.gojo.ronda ? Number(s.gojo.ronda[3]) : 0;
        rondaGojo.append(el('p', 'oz-gojo-sin-ronda', pendientes
          ? 'No hay agentes libres; ' + pendientes + (pendientes === 1
            ? ' tarea sigue pendiente de reasignación.' : ' tareas siguen pendientes de reasignación.')
          : 'No hay agentes libres en este momento.'));
      }
      if (s.gojo.tareasPendientes.length) {
        const cola = el('div', 'oz-gojo-cola');
        const listaCola = el('div', 'oz-gojo-pendiente-lista');
        cola.append(el('div', 'oz-gojo-cola-titulo',
          'Tareas pendientes · ' + s.gojo.tareasPendientes.length));
        s.gojo.tareasPendientes.forEach((agente) => {
          const tarea = String(agente.tarea || '');
          const partes = tarea.match(/^Bloqueada por Gojo; pendiente de reasignación \(([^)]+)\):\s*(.*)$/i);
          const motivo = partes ? partes[1] : 'pendiente de reasignación';
          const original = partes ? partes[2] : tarea;
          const btn = el('button', 'oz-gojo-pendiente');
          btn.type = 'button';
          btn.title = original || motivo;
          const texto = el('span', 'oz-gojo-pendiente-texto');
          texto.append(
            el('strong', null, agente.nombre || agente.id),
            el('span', 'oz-gojo-pendiente-motivo', motivo),
            el('span', 'oz-gojo-pendiente-tarea', original || 'Sin descripción de tarea')
          );
          btn.append(retratoAnime(agente, 'oz-retrato-mini'), texto);
          btn.setAttribute('aria-label', (agente.nombre || agente.id) +
            ', tarea bloqueada por Gojo: ' + motivo + '. Abrir ficha del agente.');
          btn.addEventListener('click', () => abrirFicha('agente', agente));
          listaCola.append(btn);
        });
        cola.append(listaCola);
        rondaGojo.append(cola);
      }
      saludDetalle.append(rondaGojo);
    }

    const pieza = s.ultimaPieza;
    if (pieza) {
      const piezaMs = fechaMs(pieza.ts);
      const quien = pieza.agenteId
        ? (agentes.find((a) => a.id === pieza.agenteId) || {}).nombre || pieza.agenteId : null;
      const textoPieza = [pieza.tarea || 'Pieza publicada',
        nombreProyecto(pieza.proyecto), quien].filter(Boolean).join(' · ');
      const enlace = pieza.enlace ? urlSegura(pieza.enlace) : null;
      let nodoPieza;
      if (enlace) {
        nodoPieza = el('a', 'oz-salud-pieza', textoPieza + ' ↗');
        nodoPieza.href = enlace;
        nodoPieza.target = '_blank';
        nodoPieza.rel = 'noopener noreferrer';
      } else {
        nodoPieza = el('span', null, textoPieza);
      }
      const valorPieza = filaSalud('Última pieza', nodoPieza);
      if (piezaMs != null) {
        const cuando = el('span', 'oz-salud-cuando',
          ' ' + formatearFecha(new Date(piezaMs).toISOString()) +
          ' (' + haceTexto((Date.now() - piezaMs) / 1000) + ')');
        cuando.dataset.piezaTs = String(piezaMs);
        valorPieza.append(cuando);
      }
      const anteriores = s.ultimasPiezas
        .filter((p) => !(p.ts === pieza.ts && p.tarea === pieza.tarea))
        .slice(0, 2);
      if (anteriores.length) {
        const lista = el('ul', 'oz-salud-piezas');
        anteriores.forEach((p) => {
          const ms = fechaMs(p.ts);
          lista.append(el('li', null, [p.tarea || 'Pieza', nombreProyecto(p.proyecto),
            ms != null ? formatearFecha(new Date(ms).toISOString()) : null]
            .filter(Boolean).join(' · ')));
        });
        saludDetalle.append(lista);
      }
    } else if (!s.foto) {
      filaSalud('Última pieza', 'Aún ninguna registrada');
    }

    if (s.porProyecto.length) {
      const chips = el('span', 'oz-salud-proyectos');
      s.porProyecto.forEach((p) => chips.append(
        el('span', 'oz-salud-proyecto', p.nombre + ' · ' + p.total)));
      filaSalud('Por proyecto', chips);
    }

    if (s.alertas.length) {
      const lista = el('div', 'oz-salud-alertas oz-salud-alertas-primero');
      lista.append(el('p', 'oz-salud-alertas-titulo',
        '⚠ ' + (s.alertas.length === 1 ? '1 agente necesita atención' :
          s.alertas.length + ' agentes necesitan atención')));
      s.alertas.forEach(({ agente, alerta }) => {
        const btn = el('button', 'oz-salud-alerta');
        btn.type = 'button';
        const seg = antiguedadActual(agente);
        btn.append(
          retratoAnime(agente, 'oz-retrato-mini'),
          el('span', 'oz-salud-alerta-nombre', animeDeAgente(agente).nombre),
          el('span', 'oz-salud-alerta-motivo', alerta.motivos.join(' y ') +
            (alerta.sinLatido && seg != null ? ' · latido ' + haceTexto(seg) : ''))
        );
        btn.addEventListener('click', () =>
          abrirFicha('agente', agentes.find((a) => a.id === agente.id) || agente));
        lista.append(btn);
      });
      saludDetalle.prepend(lista);
    } else if (!s.foto) {
      filaSalud('Alertas', 'Ninguna: nadie sin latido con tarea abierta ni con ETA vencida');
    }
  }

  function pintarSalud() {
    pintarResumenSalud();
    pintarDetalleSalud();
  }
  pintarSalud();

  const detalleAviso = el('div', 'oz-notice-detail');
  detalleAviso.hidden = true;
  const notaEl = el('p', null, datos.nota || '');
  detalleAviso.append(
    el('p', null, 'Estado en vivo desde la base de datos: cada agente declara su tarea al trabajar.'),
    notaEl
  );

  const ayuda = el('div', 'oz-help');
  ayuda.hidden = true;
  const listaAyuda = el('ul');
  [
    ['W A S D', 'Moverse por la oficina (también flechas)'],
    ['Ratón', 'Arrastrar para mirar alrededor'],
    ['Clic', 'Tocar un agente, un PC o una pizarra para ver su ficha'],
    ['1 – 5', 'Ir a una sala (Entrada, Open, Proyectos, Reuniones, Café)'],
    ['P', 'Paseo automático on/off'],
    ['L', 'Mostrar u ocultar la lista de agentes'],
    ['/', 'Buscar un agente por nombre, rol, proyecto o tarea'],
    ['I', 'Desplegar o plegar este panel (salud y tokens)'],
    ['Terraza', 'Vistas guardadas: Ciutat de les Arts, Turia y centro histórico'],
    ['H', 'Estos controles'],
    ['Móvil', 'Joystick para moverse y arrastrar para mirar'],
    ['Esc', 'Cerrar la ficha o el panel abierto'],
  ].forEach(([tecla, texto]) => {
    const li = el('li');
    li.append(el('kbd', null, tecla), el('span', null, texto));
    listaAyuda.append(li);
  });
  ayuda.append(listaAyuda);

  // Orden del detalle desplegable: salud, tokens, acciones y sus desplegables.
  panelDetalle.append(saludDetalle, cajaTokens, acciones, detalleAviso, ayuda);
  topbar.append(btnSalud, panelDetalle);

  function alternar(boton, panel) {
    const abrir = panel.hidden;
    panel.hidden = !abrir;
    boton.setAttribute('aria-expanded', String(abrir));
    return abrir;
  }
  function cerrarOtrosPaneles(excepto) {
    [[btnAviso, detalleAviso], [btnAyuda, ayuda]].forEach(([btn, panel]) => {
      if (panel !== excepto) {
        panel.hidden = true;
        btn.setAttribute('aria-expanded', 'false');
      }
    });
  }
  function fijarPanel(abierto) {
    panelDetalle.hidden = !abierto;
    btnSalud.setAttribute('aria-expanded', String(abierto));
    topbar.classList.toggle('oz-topbar-abierta', abierto);
    if (!abierto) cerrarOtrosPaneles(null);
    return abierto;
  }
  btnAviso.addEventListener('click', () => {
    if (alternar(btnAviso, detalleAviso)) cerrarOtrosPaneles(detalleAviso);
  });
  btnAyuda.addEventListener('click', () => {
    if (alternar(btnAyuda, ayuda)) cerrarOtrosPaneles(ayuda);
  });
  btnSalud.addEventListener('click', () => fijarPanel(panelDetalle.hidden));

  raiz.append(topbar);

  /* ----- Dock inferior de salas + paseo automático ----- */
  const navSalas = el('nav', 'oz-panel oz-rooms oz-dock');
  navSalas.setAttribute('aria-label', 'Salas de la oficina (teclas 1 a 8) y paseo automático (tecla P)');
  navSalas.append(el('p', 'oz-rooms-title oz-sr-only', 'Salas'));

  let paseoActivo = false;
  const botonesSala = new Map();

  const btnPaseo = el('button', 'oz-paseo-btn');
  btnPaseo.type = 'button';
  btnPaseo.setAttribute('aria-pressed', 'false');
  btnPaseo.setAttribute('aria-label', 'Paseo automático (tecla P)');
  btnPaseo.title = 'Paseo automático (P)';
  const paseoEstado = el('span', 'oz-paseo-state', 'Off');
  btnPaseo.append(iconoSVG(ICONO_PASEO), el('span', 'oz-dock-label', 'Paseo'),
    paseoEstado, el('kbd', 'oz-kbd oz-dock-kbd', 'P'));

  function fijarPaseo(activo, avisar) {
    paseoActivo = activo;
    btnPaseo.setAttribute('aria-pressed', String(activo));
    paseoEstado.textContent = activo ? 'On' : 'Off';
    if (avisar && typeof onPaseo === 'function') onPaseo(activo);
  }

  function irASala(sala) {
    botonesSala.forEach((b, id) => {
      b.classList.toggle('is-active', id === sala.id);
      if (id === sala.id) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
    creditosVistas.hidden = sala.id !== 'terraza';
    vistasTerraza.hidden = sala.id !== 'terraza';
    if (paseoActivo) fijarPaseo(false, true);
    if (typeof onTeletransporte === 'function') onTeletransporte(sala.id);
  }
  SALAS.forEach((sala) => {
    const btn = el('button', 'oz-room-btn');
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Ir a ' + sala.nombre + ' (tecla ' + sala.tecla + ')');
    btn.title = sala.nombre + ' (' + sala.tecla + ')';
    btn.dataset.sala = sala.id;
    btn.style.setProperty('--oz-sala', sala.color);
    btn.append(iconoSVG(sala.icono), el('span', 'oz-dock-label', sala.corto),
      el('kbd', 'oz-kbd oz-dock-kbd', sala.tecla));
    btn.addEventListener('click', () => irASala(sala));
    botonesSala.set(sala.id, btn);
    navSalas.append(btn);
  });

  btnPaseo.addEventListener('click', () => fijarPaseo(!paseoActivo, true));
  navSalas.append(btnPaseo);

  /* ----- Modo construcción ----- */
  let categoriaConstruccion = 'muebles';
  let estadoConstruccion = { activo: false, itemId: null, objetoId: null, cantidad: 0 };
  const btnConstruir = el('button', 'oz-room-btn oz-build-toggle');
  btnConstruir.type = 'button';
  btnConstruir.setAttribute('aria-label', 'Abrir modo construcción (tecla B)');
  btnConstruir.setAttribute('aria-pressed', 'false');
  btnConstruir.title = 'Modo construcción (B)';
  btnConstruir.style.setProperty('--oz-sala', '#f59e0b');
  btnConstruir.append(iconoSVG('<path d="m14 7 3 3M5 19l4.5-1 9.8-9.8a2.1 2.1 0 0 0-3-3L6.5 15z"/><path d="M4 21h16"/>'),
    el('span', 'oz-dock-label', 'Construir'), el('kbd', 'oz-kbd oz-dock-kbd', 'B'));
  navSalas.append(btnConstruir);

  const panelConstruccion = el('section', 'oz-build-panel oz-panel');
  panelConstruccion.hidden = true;
  panelConstruccion.setAttribute('aria-label', 'Modo construcción de la oficina');
  const cabeceraBuild = el('header', 'oz-build-head');
  const tituloBuild = el('div', 'oz-build-title');
  tituloBuild.append(el('strong', null, 'Modo construcción'), el('span', null, 'Coloca y mueve objetos 3D'));
  const cerrarBuild = el('button', 'oz-build-close', '×');
  cerrarBuild.type = 'button'; cerrarBuild.setAttribute('aria-label', 'Cerrar modo construcción');
  cabeceraBuild.append(tituloBuild, cerrarBuild);
  const ayudaBuild = el('p', 'oz-build-help', 'Elige un objeto y haz clic en el suelo para colocarlo.');
  const tabsBuild = el('div', 'oz-build-tabs');
  const listaBuild = el('div', 'oz-build-list');
  const estadoBuild = el('p', 'oz-build-status', '0 objetos en esta oficina');
  const accionesBuild = el('div', 'oz-build-actions');
  const botonBuild = (texto, etiqueta, accion, clase = '') => {
    const b = el('button', `oz-build-action ${clase}`, texto);
    b.type = 'button'; b.setAttribute('aria-label', etiqueta);
    b.addEventListener('click', () => enviarConstruccion(accion));
    return b;
  };
  const editarBuild = botonBuild('Mover', 'Seleccionar y mover objetos', { tipo: 'editar' });
  const girarBuild = botonBuild('Girar ↻', 'Girar el objeto seleccionado', { tipo: 'girar' });
  const duplicarBuild = botonBuild('Duplicar', 'Duplicar el objeto seleccionado', { tipo: 'duplicar' });
  const eliminarBuild = botonBuild('Eliminar', 'Eliminar el objeto seleccionado', { tipo: 'eliminar' }, 'oz-build-delete');
  accionesBuild.append(editarBuild, girarBuild, duplicarBuild, eliminarBuild);
  panelConstruccion.append(cabeceraBuild, ayudaBuild, tabsBuild, listaBuild, estadoBuild, accionesBuild);

  function dibujarCatalogoConstruccion() {
    if (listaBuild.dataset.categoria === categoriaConstruccion) {
      tabsBuild.querySelectorAll('.oz-build-tab').forEach(tab => {
        const activa = tab.dataset.categoria === categoriaConstruccion;
        tab.classList.toggle('is-active', activa); tab.setAttribute('aria-pressed', String(activa));
      });
      listaBuild.querySelectorAll('.oz-build-item').forEach(item => item.classList.toggle('is-selected', item.dataset.objeto === estadoConstruccion.itemId));
      return;
    }
    tabsBuild.replaceChildren(); listaBuild.replaceChildren();
    listaBuild.dataset.categoria = categoriaConstruccion;
    for (const [id, nombre] of [['muebles', 'Muebles'], ['biblioteca', 'Biblioteca 3D']]) {
      const tab = el('button', 'oz-build-tab', nombre);
      tab.type = 'button'; tab.dataset.categoria = id;
      tab.setAttribute('aria-pressed', String(categoriaConstruccion === id));
      if (categoriaConstruccion === id) tab.classList.add('is-active');
      tab.addEventListener('click', () => { categoriaConstruccion = id; dibujarCatalogoConstruccion(); });
      tabsBuild.append(tab);
    }
    for (const objeto of CATALOGO_CONSTRUCCION.filter(x => x.categoria === categoriaConstruccion)) {
      const item = el('button', 'oz-build-item');
      item.type = 'button'; item.dataset.objeto = objeto.id;
      item.setAttribute('aria-label', `Colocar ${objeto.nombre}`);
      if (estadoConstruccion.itemId === objeto.id) item.classList.add('is-selected');
      item.append(el('span', 'oz-build-item-icon', objeto.icono), el('span', 'oz-build-item-name', objeto.nombre));
      item.addEventListener('click', () => enviarConstruccion({ tipo: 'objeto', id: objeto.id }));
      listaBuild.append(item);
    }
  }
  function reflejarConstruccion(estado) {
    if (estado && typeof estado === 'object') estadoConstruccion = { ...estadoConstruccion, ...estado };
    panelConstruccion.hidden = !estadoConstruccion.activo;
    btnConstruir.classList.toggle('is-active', estadoConstruccion.activo);
    btnConstruir.setAttribute('aria-pressed', String(estadoConstruccion.activo));
    btnConstruir.setAttribute('aria-label', estadoConstruccion.activo
      ? 'Cerrar modo construcción (tecla B)' : 'Abrir modo construcción (tecla B)');
    const item = CATALOGO_CONSTRUCCION.find(x => x.id === estadoConstruccion.itemId);
    ayudaBuild.textContent = item
      ? `Coloca: ${item.nombre}. Haz clic en el suelo; Q/E giran la pieza.`
      : estadoConstruccion.objetoId
        ? 'Arrastra el objeto para moverlo. Q/E giran; Supr lo elimina.'
        : 'Elige una pieza para colocarla o pulsa Mover y arrastra un objeto existente.';
    estadoBuild.textContent = `${estadoConstruccion.cantidad || 0} objetos · guardados en este navegador`;
    duplicarBuild.disabled = !estadoConstruccion.objetoId;
    eliminarBuild.disabled = !estadoConstruccion.objetoId;
    girarBuild.disabled = !estadoConstruccion.objetoId && !estadoConstruccion.itemId;
    dibujarCatalogoConstruccion();
  }
  function enviarConstruccion(accion) {
    const nuevo = typeof onConstruccion === 'function' ? onConstruccion(accion) : null;
    if (nuevo) reflejarConstruccion(nuevo);
  }
  const alternarConstruccion = () => {
    if (!estadoConstruccion.activo && paseoActivo) fijarPaseo(false, true);
    enviarConstruccion({ tipo: 'modo', activo: !estadoConstruccion.activo });
  };
  btnConstruir.addEventListener('click', alternarConstruccion);
  cerrarBuild.addEventListener('click', () => enviarConstruccion({ tipo: 'modo', activo: false }));
  dibujarCatalogoConstruccion();
  raiz.append(panelConstruccion);

  const creditosVistas = el('a', 'oz-view-credits', 'Ciudad 3D · © OSM / IGN-PNOA');
  creditosVistas.href = './valencia/creditos.html';
  creditosVistas.target = '_blank';
  creditosVistas.rel = 'noopener noreferrer';
  creditosVistas.hidden = true;
  creditosVistas.setAttribute('aria-label', 'Fuentes y licencias OpenStreetMap y PNOA-IGN de la ciudad 3D de Valencia');
  const vistasTerraza = el('nav', 'oz-terrace-views');
  vistasTerraza.setAttribute('aria-label', 'Vistas guardadas de Valencia');
  vistasTerraza.hidden = true;
  [
    ['arts', 'Ciutat de les Arts'],
    ['turia', 'Jardín del Turia'],
    ['centro', 'Centro histórico'],
  ].forEach(([id, nombre]) => {
    const btn = el('button', 'oz-terrace-view', nombre);
    btn.type = 'button';
    btn.dataset.vista = id;
    btn.setAttribute('aria-label', 'Mirar ' + nombre);
    btn.addEventListener('click', () => {
      vistasTerraza.querySelectorAll('.oz-terrace-view').forEach((x) => {
        x.classList.toggle('is-active', x === btn);
        x.setAttribute('aria-pressed', String(x === btn));
      });
      if (typeof onVista === 'function') onVista(id);
    });
    vistasTerraza.append(btn);
  });
  raiz.append(navSalas, vistasTerraza, creditosVistas);

  /* ----- Panel de agentes ----- */
  const panelAgentes = el('aside', 'oz-panel oz-agents');
  panelAgentes.setAttribute('aria-label', 'Agentes trabajando');
  const btnAgentes = el('button', 'oz-agents-toggle');
  btnAgentes.type = 'button';
  const liveDot = el('span', 'oz-live-dot');
  liveDot.setAttribute('aria-hidden', 'true');
  const chevron = el('span', 'oz-chevron');
  chevron.setAttribute('aria-hidden', 'true');
  chevron.innerHTML =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICONO_CHEVRON + '</svg>';
  const alertasAgentes = el('span', 'oz-agents-alertas');
  alertasAgentes.hidden = true;
  btnAgentes.setAttribute('aria-controls', 'oz-agentes-cuerpo');
  btnAgentes.title = 'Mostrar u ocultar la lista de agentes (L)';
  btnAgentes.append(
    liveDot,
    el('span', 'oz-agents-titulo', 'Agentes'),
    el('span', 'oz-agents-count', String(agentes.length)),
    alertasAgentes,
    el('kbd', 'oz-kbd oz-agents-kbd', 'L'),
    chevron
  );

  /* Buscador + filtros: viven fuera de la lista, así el refresco en sitio
     no pierde ni el texto, ni el foco, ni el scroll. */
  const cuerpoAgentes = el('div', 'oz-agents-body');
  cuerpoAgentes.id = 'oz-agentes-cuerpo';
  const buscadorFila = el('div', 'oz-buscador');
  const inputBuscar = el('input', 'oz-buscador-input tocable');
  inputBuscar.type = 'search';
  inputBuscar.placeholder = 'Buscar agente, rol, proyecto…';
  inputBuscar.setAttribute('aria-label',
    'Buscar agente por nombre, rol, proyecto o tarea (atajo: barra /)');
  inputBuscar.autocomplete = 'off';
  inputBuscar.setAttribute('enterkeyhint', 'search');
  const btnLimpiar = el('button', 'oz-buscador-limpiar', '✕');
  btnLimpiar.type = 'button';
  btnLimpiar.setAttribute('aria-label', 'Limpiar la búsqueda');
  btnLimpiar.hidden = true;
  buscadorFila.append(
    el('span', 'oz-buscador-icono', '⌕'), inputBuscar, btnLimpiar);

  const FILTROS = [
    { id: 'todos', nombre: 'Todos' },
    { id: 'trabajando', nombre: 'Trabajando' },
    { id: 'alertas', nombre: 'Alertas' },
    { id: 'descanso', nombre: 'Descanso' },
  ];
  let filtroActivo = 'todos';
  const filaFiltros = el('div', 'oz-filtros');
  filaFiltros.setAttribute('role', 'group');
  filaFiltros.setAttribute('aria-label', 'Filtrar agentes por estado');
  const botonesFiltro = new Map();
  FILTROS.forEach((filtro) => {
    const btn = el('button', 'oz-filtro-btn');
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(filtro.id === filtroActivo));
    btn.append(el('span', null, filtro.nombre),
      el('span', 'oz-filtro-cuenta', '0'));
    btn.addEventListener('click', () => {
      filtroActivo = filtro.id;
      botonesFiltro.forEach((b, id) =>
        b.setAttribute('aria-pressed', String(id === filtroActivo)));
      aplicarFiltro(true);
    });
    botonesFiltro.set(filtro.id, btn);
    filaFiltros.append(btn);
  });
  const resultadoFiltro = el('p', 'oz-filtro-resultado');
  const resultadoSr = el('span', 'oz-sr-only');
  resultadoSr.setAttribute('aria-live', 'polite');
  resultadoFiltro.append(el('span', 'oz-filtro-resultado-texto'), resultadoSr);

  const listaAgentes = el('ul', 'oz-agents-list');

  // Muestra/oculta filas ya pintadas: nunca reconstruye la lista.
  function aplicarFiltro(anunciar) {
    const terminos = normalizarTexto(inputBuscar.value).split(/\s+/).filter(Boolean);
    let visibles = 0;
    listaAgentes.querySelectorAll('li[data-busqueda]').forEach((li) => {
      const pasaFiltro = filtroActivo === 'todos' ||
        li.dataset[filtroActivo] === '1';
      const pasaBusqueda = terminos.every((t) => li.dataset.busqueda.includes(t));
      li.hidden = !(pasaFiltro && pasaBusqueda);
      if (!li.hidden) visibles += 1;
    });
    const sinResultados = listaAgentes.querySelector('.oz-sin-resultados');
    if (sinResultados) {
      sinResultados.hidden = visibles > 0 || !agentes.length;
      if (!sinResultados.hidden) {
        sinResultados.textContent = terminos.length
          ? 'Ningún agente coincide con «' + inputBuscar.value.trim() + '».'
          : 'Ningún agente en este filtro ahora mismo.';
      }
    }
    const texto = visibles === agentes.length
      ? agentes.length + (agentes.length === 1 ? ' agente' : ' agentes')
      : visibles + ' de ' + agentes.length + ' agentes';
    const textoEl = resultadoFiltro.querySelector('.oz-filtro-resultado-texto');
    if (textoEl.textContent !== texto) textoEl.textContent = texto;
    if (anunciar) resultadoSr.textContent = texto;
    btnLimpiar.hidden = !inputBuscar.value;
    return visibles;
  }
  inputBuscar.addEventListener('input', () => aplicarFiltro(true));
  inputBuscar.addEventListener('keydown', (evento) => {
    evento.stopPropagation(); // que WASD al escribir no mueva al personaje
    if (evento.key === 'Escape') {
      evento.preventDefault();
      inputBuscar.value = '';
      aplicarFiltro(true);
      inputBuscar.blur();
    } else if (evento.key === 'Enter') {
      evento.preventDefault();
      const primero = listaAgentes.querySelector('li[data-busqueda]:not([hidden]) .oz-agent-btn');
      if (primero) primero.click();
    }
  });
  btnLimpiar.addEventListener('click', () => {
    inputBuscar.value = '';
    aplicarFiltro(true);
    inputBuscar.focus();
  });
  const cuentaAgentes = btnAgentes.querySelector('.oz-agents-count');
  function elementoCuenta(agente, claseExtra) {
    const cuenta = cuentaAtras(agente);
    if (!cuenta) return null;
    const span = el('span', 'oz-cuenta oz-cuenta-' + cuenta.clase + (claseExtra ? ' ' + claseExtra : ''), cuenta.texto);
    span.dataset.cuentaId = agente.id;
    span.title = 'Estimación declarada por el agente de cuándo termina su tarea actual';
    return span;
  }
  function pintarAgentes() {
  const scrollPrevio = listaAgentes.scrollTop;
  listaAgentes.replaceChildren();
  if (cuentaAgentes) cuentaAgentes.textContent = String(agentes.length);
  const totalAlertas = agentes.filter((a) => alertaDe(a).motivos.length).length;
  alertasAgentes.hidden = totalAlertas === 0;
  if (totalAlertas) {
    alertasAgentes.textContent = '⚠ ' + totalAlertas;
    alertasAgentes.title = totalAlertas === 1
      ? '1 agente sin latido con tarea abierta o con ETA vencida'
      : totalAlertas + ' agentes sin latido con tarea abierta o con ETA vencida';
  }
  if (!agentes.length) {
    listaAgentes.append(el('li', 'oz-empty', 'Ahora mismo no hay agentes en la oficina.'));
  }
  const conteoFiltros = { todos: agentes.length, trabajando: 0, alertas: 0, descanso: 0 };
  agentes.forEach((agente, indice) => {
    const li = el('li');
    li.style.setProperty('--oz-i', String(Math.min(indice, 14)));
    const alertaFila = alertaDe(agente);
    const enDescanso = agente.salud === 'descanso' || agente.estado === 'descanso';
    const trabajando = !enDescanso &&
      (agente.estadoDeclarado || agente.estado) === 'trabajando';
    if (trabajando) conteoFiltros.trabajando += 1;
    if (alertaFila.motivos.length) conteoFiltros.alertas += 1;
    if (enDescanso) conteoFiltros.descanso += 1;
    li.dataset.busqueda = normalizarTexto([animeDeAgente(agente).nombre,
      rasgoAnime(animeDeAgente(agente)), agente.nombre, agente.rol,
      agente.proyecto, nombreProyecto(agente.proyecto), agente.tarea,
      agente.estado].filter(Boolean).join(' '));
    li.dataset.trabajando = trabajando ? '1' : '0';
    li.dataset.alertas = alertaFila.motivos.length ? '1' : '0';
    li.dataset.descanso = enDescanso ? '1' : '0';
    const btn = el('button', 'oz-agent-btn');
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Ver ficha de ' + animeDeAgente(agente).nombre +
      ' (' + rasgoAnime(animeDeAgente(agente)) + '), ' + (agente.rol || 'agente'));

    const alerta = alertaDe(agente);
    const avatar = retratoAnime(agente, agente.salud ? 'oz-avatar-' + agente.salud : '');
    btn.style.setProperty('--oz-agent-color', colorSeguro(agente.color, '#a78bfa'));

    const info = el('span', 'oz-agent-info');
    const nombreFila = el('span', 'oz-agent-name');
    nombreFila.append(el('span', null, animeDeAgente(agente).nombre));
    if (agente.estado) nombreFila.append(el('span', 'oz-agent-estado', agente.estado));
    info.append(nombreFila);
    const meta = [agente.rol, agente.nombre, nombreProyecto(agente.proyecto)].filter(Boolean).join(' · ');
    if (meta) info.append(el('span', 'oz-agent-meta', meta));
    info.append(el('span', 'oz-agent-rasgo', '✦ ' + rasgoAnime(animeDeAgente(agente))));
    if (agente.tarea) info.append(el('span', 'oz-agent-task', agente.tarea));

    const seg = antiguedadActual(agente);
    let filaSalud = null;
    if (seg != null || alerta.motivos.length) {
      filaSalud = el('span', 'oz-agent-salud');
      if (seg != null) {
        const latido = el('span', 'oz-latido' + (agente.salud ? ' oz-latido-' + agente.salud : ''),
          'latido ' + haceTexto(seg));
        latido.dataset.latidoId = agente.id;
        filaSalud.append(latido);
      }
      if (alerta.motivos.length) {
        filaSalud.append(el('span',
          'oz-alerta-badge' + (alerta.vencido ? ' oz-alerta-badge-peligro' : ''),
          '⚠ ' + alerta.motivos.join(' · ')));
      }
      info.append(filaSalud);
    }

    if (Number.isFinite(agente.progreso)) {
      const pct = Math.max(0, Math.min(100, Math.round(agente.progreso)));
      const filaProg = el('span', 'oz-progreso');
      const pistaProg = el('span', 'oz-progreso-pista');
      const rellenoProg = el('span', 'oz-progreso-relleno');
      rellenoProg.style.width = pct + '%';
      pistaProg.append(rellenoProg);
      filaProg.append(pistaProg, el('span', 'oz-progreso-valor', pct + ' %'));
      filaProg.title = 'Progreso declarado de la tarea actual';
      info.append(filaProg);
    }
    const cuentaEl = elementoCuenta(agente);
    if (cuentaEl && filaSalud) filaSalud.append(cuentaEl);
    else if (cuentaEl) info.append(cuentaEl);

    const ir = el('span', 'oz-agent-ir', '›');
    ir.setAttribute('aria-hidden', 'true');
    btn.append(avatar, info, ir);
    btn.addEventListener('click', () =>
      abrirFicha('agente', agentes.find((a) => a.id === agente.id) || agente));
    li.append(btn);
    listaAgentes.append(li);
  });
  if (agentes.length) {
    const sinResultados = el('li', 'oz-empty oz-sin-resultados');
    sinResultados.hidden = true;
    listaAgentes.append(sinResultados);
  }
  botonesFiltro.forEach((btn, id) => {
    const cuenta = btn.querySelector('.oz-filtro-cuenta');
    const texto = String(conteoFiltros[id] || 0);
    if (cuenta.textContent !== texto) cuenta.textContent = texto;
  });
  aplicarFiltro(false); // el refresco respeta búsqueda y filtro en curso
  listaAgentes.scrollTop = scrollPrevio;
  }
  pintarAgentes();

  // En móvil arranca plegado para no tapar la escena; en PC, abierto.
  const esMovil = window.matchMedia('(max-width: 760px)').matches;
  cuerpoAgentes.append(buscadorFila, filaFiltros, resultadoFiltro, listaAgentes);
  cuerpoAgentes.hidden = esMovil;
  btnAgentes.setAttribute('aria-expanded', String(!esMovil));
  function fijarAgentes(abierto) {
    cuerpoAgentes.hidden = !abierto;
    btnAgentes.setAttribute('aria-expanded', String(abierto));
    panelAgentes.classList.toggle('oz-agents-abierto', abierto);
    return abierto;
  }
  fijarAgentes(!esMovil);
  btnAgentes.addEventListener('click', () => fijarAgentes(cuerpoAgentes.hidden));

  panelAgentes.append(btnAgentes, cuerpoAgentes);
  raiz.append(panelAgentes);

  /* ----- Ficha ----- */
  const backdrop = el('div', 'oz-backdrop');
  backdrop.hidden = true;
  const ficha = el('section', 'oz-panel oz-ficha');
  ficha.setAttribute('role', 'dialog');
  ficha.setAttribute('aria-modal', 'true');
  ficha.setAttribute('aria-labelledby', 'oz-ficha-titulo');
  const btnCerrar = el('button', 'oz-ficha-close', '✕');
  btnCerrar.type = 'button';
  btnCerrar.setAttribute('aria-label', 'Cerrar ficha');
  const fichaContenido = el('div');
  ficha.append(btnCerrar, fichaContenido);
  backdrop.append(ficha);
  raiz.append(backdrop);

  let focoPrevio = null;
  let fichaActual = null; // {tipo, id}

  function fila(etiqueta, valor, clase) {
    if (valor == null || valor === '') return null;
    const div = el('div', 'oz-ficha-row' + (clase ? ' ' + clase : ''));
    div.append(el('dt', null, etiqueta), el('dd', null, String(valor)));
    return div;
  }

  function construirDiagrama(diagrama) {
    const items = (Array.isArray(diagrama) ? diagrama : []).filter(
      (d) => d && d.etiqueta != null && Number.isFinite(Number(d.valor))
    );
    if (!items.length) return null;
    const maximo = Math.max(...items.map((d) => Number(d.valor)), 0);
    // valor en 0–1 o 0–100 se lee como porcentaje; por encima, escala al mayor.
    const escala = maximo <= 1 ? 1 : maximo <= 100 ? 100 : maximo;
    const esPorcentaje = escala <= 100;

    const bloque = el('div', 'oz-diagrama');
    bloque.append(el('h3', 'oz-diagrama-title', 'Avance por frente'));
    items.forEach((d) => {
      const valor = Number(d.valor);
      const pct = Math.max(0, Math.min(100, (valor / escala) * 100));
      const textoValor = esPorcentaje
        ? Math.round(escala === 1 ? valor * 100 : valor) + ' %'
        : String(valor);
      const barra = el('div', 'oz-barra');
      const pista = el('span', 'oz-barra-pista');
      pista.setAttribute('role', 'img');
      pista.setAttribute('aria-label', d.etiqueta + ': ' + textoValor);
      const relleno = el('span', 'oz-barra-relleno');
      relleno.style.width = pct + '%';
      pista.append(relleno);
      barra.append(
        el('span', 'oz-barra-etiqueta', String(d.etiqueta)),
        pista,
        el('span', 'oz-barra-valor', textoValor)
      );
      bloque.append(barra);
    });
    return bloque;
  }

  function abrirFicha(tipo, datosFicha, opciones = {}) {
    const d = datosFicha || {};
    const scrollPrevio = ficha.scrollTop;
    fichaActual = { tipo, id: d.id };
    fichaContenido.replaceChildren();
    if (d.color) ficha.style.setProperty('--oz-ficha-color', colorSeguro(d.color, '#a78bfa'));
    else ficha.style.removeProperty('--oz-ficha-color');

    if (tipo === 'agente') {
      const cabecera = el('div', 'oz-ficha-head oz-ficha-hero');
      const avatar = retratoAnime(d,
        'oz-retrato-grande' + (d.salud ? ' oz-avatar-' + d.salud : ''));
      const textos = el('div');
      textos.append(el('p', 'oz-ficha-kicker',
        'Personaje anime' + (d.nombre ? ' · agente ' + d.nombre : '')));
      const titulo = el('h2', 'oz-ficha-title', animeDeAgente(d).nombre);
      titulo.id = 'oz-ficha-titulo';
      textos.append(titulo);
      const subtitulo = [d.rol, d.nombre].filter(Boolean).join(' · ');
      if (subtitulo) textos.append(el('p', 'oz-ficha-rol', subtitulo));
      cabecera.append(avatar, textos);
      fichaContenido.append(cabecera);
      const chips = el('div', 'oz-ficha-chips');
      if (d.estado) chips.append(el('span', 'oz-estado-chip', d.estado));
      if (SALUD_ETIQUETA[d.salud]) {
        chips.append(el('span',
          'oz-estado-chip oz-estado-chip-salud oz-estado-chip-' + d.salud,
          SALUD_ETIQUETA[d.salud]));
      }
      chips.append(el('span', 'oz-estado-chip oz-estado-chip-rasgo',
        '✦ ' + rasgoAnime(animeDeAgente(d))));
      fichaContenido.append(chips);
      const alerta = alertaDe(d);
      if (alerta.motivos.length) {
        fichaContenido.append(el('p',
          'oz-ficha-alerta' + (alerta.vencido ? ' oz-ficha-alerta-peligro' : ''),
          '⚠ ' + alerta.motivos.join(' y ') +
          (alerta.sinLatido ? ': puede estar colgado o haber terminado sin avisar' : '')));
      }
      const filas = el('dl', 'oz-ficha-rows');
      if (Number.isFinite(d.progreso)) {
        const pct = Math.max(0, Math.min(100, Math.round(d.progreso)));
        const div = el('div', 'oz-ficha-row oz-ficha-row-ancha oz-ficha-progreso');
        const dd = el('dd');
        const pista = el('span', 'oz-progreso-pista');
        const relleno = el('span', 'oz-progreso-relleno');
        relleno.style.width = pct + '%';
        pista.append(relleno);
        dd.append(pista, el('span', 'oz-progreso-valor', pct + ' %'));
        div.append(el('dt', null, 'Progreso declarado'), dd);
        filas.append(div);
      }
      [fila('Tarea actual', d.tarea, 'oz-ficha-row-ancha oz-ficha-tarea'),
       fila('Rol', d.rol), fila('Proyecto', nombreProyecto(d.proyecto) || d.proyecto),
       fila('En esta tarea desde', formatearFecha(d.tareaDesde))]
        .filter(Boolean)
        .forEach((f) => filas.append(f));
      const seg = antiguedadActual(d);
      if (seg != null) {
        const div = el('div', 'oz-ficha-row');
        const dd = el('dd');
        const latido = el('span', 'oz-latido' + (d.salud ? ' oz-latido-' + d.salud : ''),
          haceTexto(seg));
        latido.dataset.latidoId = d.id;
        dd.append(latido);
        const en = latidoEn.get(d.id);
        if (en != null) dd.append(el('span', 'oz-cuenta-nota',
          ' · ' + formatearFecha(new Date(en).toISOString())));
        div.append(el('dt', null, 'Último latido'), dd);
        filas.append(div);
      }
      [fila('Salud', SALUD_ETIQUETA[d.salud] || null),
       fila('Estado declarado', d.estadoDeclarado && d.estadoDeclarado !== d.estado
         ? d.estadoDeclarado : null),
       fila('Tarea abierta', typeof d.tareaAbierta === 'boolean'
         ? (d.tareaAbierta ? 'Sí' : 'No') : null),
       fila('Revisiones de ETA', Number.isFinite(d.revisionesEta) && d.revisionesEta > 0
         ? d.revisionesEta + (d.revisionesEta === 1 ? ' vez' : ' veces') : null)]
        .filter(Boolean)
        .forEach((f) => filas.append(f));
      const cuentaEl = elementoCuenta(d, 'oz-cuenta-ficha');
      if (cuentaEl) {
        const div = el('div', 'oz-ficha-row oz-ficha-row-ancha');
        const dd = el('dd');
        dd.append(cuentaEl, el('span', 'oz-cuenta-nota',
          ' estimación declarada por el agente, no una promesa'));
        div.append(el('dt', null, 'Tiempo estimado restante'), dd);
        filas.append(div);
      } else if (d.estado === 'trabajando') {
        const f = fila('Tiempo estimado restante', 'Sin estimación declarada');
        if (f) filas.append(f);
      }
      if (filas.children.length) fichaContenido.append(filas);
    } else {
      const hero = el('div', 'oz-proyecto-hero');
      const monograma = el('span', 'oz-proyecto-monograma', iniciales(d.nombre || 'P'));
      monograma.setAttribute('aria-hidden', 'true');
      const heroTextos = el('div', 'oz-proyecto-hero-textos');
      heroTextos.append(el('p', 'oz-ficha-kicker', 'Pizarra de proyecto'));
      const titulo = el('h2', 'oz-ficha-title', d.nombre || 'Proyecto');
      titulo.id = 'oz-ficha-titulo';
      heroTextos.append(titulo);
      hero.append(monograma, heroTextos);
      fichaContenido.append(hero);
      if (d.descripcion) fichaContenido.append(el('p', 'oz-ficha-subtitle', d.descripcion));
      const stats = el('div', 'oz-ficha-chips oz-proyecto-stats');
      const enProyectoStats = agentes.filter((a) =>
        a.proyecto === d.id || a.proyecto === d.nombre).length;
      stats.append(el('span', 'oz-estado-chip oz-estado-chip-salud',
        enProyectoStats + (enProyectoStats === 1 ? ' agente ahora' : ' agentes ahora')));
      const valores = (Array.isArray(d.diagrama) ? d.diagrama : [])
        .map((x) => Number(x && x.valor)).filter(Number.isFinite);
      if (valores.length) {
        const maximo = Math.max(...valores);
        const escala = maximo <= 1 ? 100 : 1;
        const media = Math.round(valores.reduce((t, v) => t + v * escala, 0) / valores.length);
        if (media <= 100) stats.append(el('span',
          'oz-estado-chip oz-estado-chip-salud', 'Avance medio ' + media + ' %'));
      }
      fichaContenido.append(stats);
      const enProyecto = agentes.filter((a) =>
        a.proyecto === d.id || a.proyecto === d.nombre).length;
      const filas = el('dl', 'oz-ficha-rows');
      [
        fila('Estado', d.estado, 'oz-ficha-row-ancha oz-ficha-estado'),
        fila('Agentes ahora', enProyecto
          ? enProyecto + (enProyecto === 1 ? ' agente en la oficina' : ' agentes en la oficina')
          : null),
        fila('Última actividad', formatearFecha(d.ultimaActividad) || d.ultimaActividad),
        fila('Siguiente paso', d.siguientePaso, 'oz-ficha-row-ancha'),
      ]
        .filter(Boolean)
        .forEach((f) => filas.append(f));
      if (filas.children.length) fichaContenido.append(filas);
      const diagrama = construirDiagrama(d.diagrama);
      if (diagrama) fichaContenido.append(diagrama);
      const url = d.url ? urlSegura(d.url) : null;
      if (url) {
        const enlace = el('a', 'oz-ficha-link', 'Abrir la web del proyecto ↗');
        enlace.href = url;
        enlace.target = '_blank';
        enlace.rel = 'noopener noreferrer';
        fichaContenido.append(enlace);
      }
    }

    if (backdrop.hidden) focoPrevio = document.activeElement;
    backdrop.hidden = false;
    // En refresco en sitio no se mueve el scroll ni se roba el foco.
    if (opciones.refresco) {
      ficha.scrollTop = scrollPrevio;
    } else {
      ficha.scrollTop = 0;
      btnCerrar.focus({ preventScroll: true });
    }
  }

  function cerrarFicha() {
    fichaActual = null;
    if (backdrop.hidden) return;
    backdrop.hidden = true;
    if (focoPrevio && document.contains(focoPrevio)) {
      focoPrevio.focus({ preventScroll: true });
    }
    focoPrevio = null;
  }

  btnCerrar.addEventListener('click', cerrarFicha);
  backdrop.addEventListener('pointerdown', (evento) => {
    if (evento.target === backdrop) cerrarFicha();
  });
  function alTeclar(evento) {
    if (!backdrop.hidden) {
      if (evento.key === 'Escape') cerrarFicha();
      else if (evento.key === 'Tab') {
        const enfocables = [...ficha.querySelectorAll(
          'button, a[href], input, [tabindex]:not([tabindex="-1"])')]
          .filter((n) => !n.hidden && n.offsetParent !== null);
        if (!enfocables.length) return;
        const primero = enfocables[0];
        const ultimo = enfocables[enfocables.length - 1];
        if (evento.shiftKey && document.activeElement === primero) {
          evento.preventDefault(); ultimo.focus();
        } else if (!evento.shiftKey && document.activeElement === ultimo) {
          evento.preventDefault(); primero.focus();
        }
      }
      return; // con la ficha abierta no saltan atajos del HUD
    }
    const destino = evento.target;
    if (destino && (/INPUT|TEXTAREA|SELECT/.test(destino.tagName || '') ||
        destino.isContentEditable)) return;
    if (evento.ctrlKey || evento.metaKey || evento.altKey) return;
    const tecla = evento.key.toLowerCase();
    const sala = SALAS.find((x) => x.tecla === evento.key);
    if (sala) { irASala(sala); return; }
    if (tecla === 'b') alternarConstruccion();
    else if (tecla === 'p') fijarPaseo(!paseoActivo, true);
    else if (tecla === 'l') fijarAgentes(cuerpoAgentes.hidden);
    else if (tecla === 'i') fijarPanel(panelDetalle.hidden);
    else if (tecla === 'h' || evento.key === '?') {
      evento.preventDefault();
      fijarPanel(true);
      if (ayuda.hidden) { alternar(btnAyuda, ayuda); cerrarOtrosPaneles(ayuda); }
    } else if (evento.key === '/') {
      evento.preventDefault();
      fijarAgentes(true);
      inputBuscar.focus();
      inputBuscar.select();
    } else if (evento.key === 'Escape') {
      if (!detalleAviso.hidden || !ayuda.hidden) cerrarOtrosPaneles(null);
      else if (!panelDetalle.hidden) fijarPanel(false);
      else if (!cuerpoAgentes.hidden && window.matchMedia('(max-width: 760px)').matches) {
        fijarAgentes(false);
      }
    }
  }
  document.addEventListener('keydown', alTeclar);

  contenedor.append(raiz);

  // Cuenta atrás y antigüedades en cliente: cada segundo se actualizan solo
  // los textos, sin repintar lista ni ficha y sin tocar la escena.
  const temporizadorCuenta = setInterval(() => {
    if (document.hidden) return;
    raiz.querySelectorAll('[data-cuenta-id]').forEach((nodo) => {
      const agente = agentes.find((a) => a.id === nodo.dataset.cuentaId);
      const cuenta = agente ? cuentaAtras(agente) : null;
      if (!cuenta) { nodo.remove(); return; }
      if (nodo.textContent !== cuenta.texto) nodo.textContent = cuenta.texto;
      const clase = 'oz-cuenta oz-cuenta-' + cuenta.clase +
        (nodo.classList.contains('oz-cuenta-ficha') ? ' oz-cuenta-ficha' : '');
      if (nodo.className !== clase) nodo.className = clase;
    });
    raiz.querySelectorAll('[data-latido-id]').forEach((nodo) => {
      const agente = agentes.find((a) => a.id === nodo.dataset.latidoId);
      const seg = agente ? antiguedadActual(agente) : null;
      if (seg == null) return;
      const texto = (nodo.closest('.oz-ficha') ? '' : 'latido ') + haceTexto(seg);
      if (nodo.textContent !== texto) nodo.textContent = texto;
    });
    pintarResumenSalud();
    const latidoSalud = saludDetalle.querySelector('[data-salud-latido]');
    if (latidoSalud && !saludDetalle.hidden) {
      const s = resumenSalud();
      const texto = s.latidoMasRecienteSeg != null
        ? haceTexto(s.latidoMasRecienteSeg) : 'Sin latidos registrados';
      if (latidoSalud.textContent !== texto) latidoSalud.textContent = texto;
    }
    saludDetalle.querySelectorAll('[data-pieza-ts]').forEach((nodo) => {
      const ms = Number(nodo.dataset.piezaTs);
      const texto = ' ' + formatearFecha(new Date(ms).toISOString()) +
        ' (' + haceTexto((Date.now() - ms) / 1000) + ')';
      if (nodo.textContent !== texto) nodo.textContent = texto;
    });
    saludDetalle.querySelectorAll('[data-gojo-edad]').forEach((nodo) => {
      const agente = agentes.find((a) => a.id === nodo.dataset.gojoEdad);
      const seg = agente ? antiguedadActual(agente) : null;
      const texto = seg == null ? '' : 'hace ' + haceTexto(seg);
      if (nodo.textContent !== texto) nodo.textContent = texto;
    });
  }, 1000);

  // Refresco en sitio: fecha, nota, salud y lista solo si cambiaron de verdad
  // (la antigüedad de latido cambia siempre y no cuenta como cambio);
  // ficha abierta al día sin mover scroll ni foco.
  function actualizarEstado(nuevo) {
    if (!nuevo) return;
    const agentesNuevos = Array.isArray(nuevo.agentes) ? nuevo.agentes : [];
    const agentesCambiaron = firmaSinVolatil(agentesNuevos) !== firmaSinVolatil(agentes);
    const fichaPrevia = fichaActual && !backdrop.hidden
      ? (fichaActual.tipo === 'agente' ? agentes : (datos.proyectos || []))
        .find((x) => x.id === fichaActual.id)
      : null;
    datos = nuevo;
    agentes = agentesNuevos;
    registrarLatidos();
    pintarFecha();
    if (nuevo.nota) notaEl.textContent = nuevo.nota;
    if (agentesCambiaron) pintarAgentes();
    pintarSalud();
    pintarTokens();
    if (fichaActual && !backdrop.hidden) {
      const lista = fichaActual.tipo === 'agente' ? agentesNuevos : (nuevo.proyectos || []);
      const fresco = lista.find((x) => x.id === fichaActual.id);
      if (fresco && firmaSinVolatil(fresco) !== firmaSinVolatil(fichaPrevia)) {
        abrirFicha(fichaActual.tipo, fresco, { refresco: true });
      }
    }
  }

  return {
    abrirFicha,
    cerrarFicha,
    actualizarEstado,
    actualizarConstruccion: reflejarConstruccion,
    // Extra opcional: retira la UI y sus escuchas si se remonta la escena.
    destruir() {
      clearInterval(temporizadorCuenta);
      document.removeEventListener('keydown', alTeclar);
      raiz.remove();
    },
  };
}
