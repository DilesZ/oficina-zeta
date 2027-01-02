// Oficina Zeta — cliente social: cuenta, presencia y voz en la sala de reuniones.
//
// Integración (la hace quien monte la página, enlazando también social.css):
//   <link rel="stylesheet" href="social.css">
//   import { montarSocial } from './social.js';
//   const social = montarSocial({ contenedor: document.getElementById('ui'), oficina });
//
// - contenedor: elemento a pantalla completa sobre el canvas (no captura
//   toques fuera de los controles sociales).
// - oficina.info() -> { pos: [x, z], yaw }
// - oficina.actualizarPersonas(personas, miId): avatares de las demás personas.
// - oficina.setNombrePropio(nombre, estado) (opcional): nombre LIMPIO sobre
//   mi avatar en tercera persona (sin emoji: la pastilla premium lo dibuja
//   oficina.js) y estado estructurado {nombre, anime, color, acento, voz,
//   clave, micro, hablando, silenciado, escuchando, estadoAnim, velocidad,
//   nivelVoz} para que dibuje el indicador de voz vectorial y anime el
//   gesto (reposo/caminando/corriendo/hablar) con easing. Se llama con el
//   nombre/usuario al saber la cuenta y con «Invitado» sin sesión o al salir.
//   A actualizarPersonas se le pasa micro=undefined fuera de reuniones
//   (sin icono, nombre más ancho), hablando reforzado con el nivel del
//   peer local, y además {anime, animeDef, color, estadoAnim, velocidad,
//   gesto, nivelVoz}: campos extra que la oficina actual ignora sin romper
//   y que una oficina nueva puede usar para el mismo lenguaje anime.
// - Movimiento MMO suave: la presencia llega cada 1 s, pero aquí se estima
//   la velocidad de cada amigo y se empuja su posición predicha con
//   amortiguación (dead reckoning) cada 120 ms, para que camine/corra de
//   forma continua en vez de avanzar a tirones entre sondeos.
// - anime.js se carga de forma diferida y defensiva (animeDePersona /
//   ANIME_PROPIO actuales; si cambia su API o falla, retratos procedurales
//   de reserva con la misma silueta). Sin assets con copyright: todo el
//   retrato 2D es SVG generado desde la definición del personaje.
//
// Contrato API usado:
//   GET  /api/cuentas            -> { usuario: {id, usuario, nombre, rol} | null }
//   POST /api/cuentas            { accion: 'registro'|'login'|'logout', usuario, contrasena, nombre }
//   POST /api/presencia          { x, z, yaw, sala, nombre, micro, hablando }
//   GET  /api/presencia          -> { personas: [...] }
//   POST /api/senales            { para, tipo, payload }   (oferta|respuesta|ice|salir)
//   GET  /api/senales?desde=N    -> { senales: [...], ultimo }
//
// Sin cuenta se puede ver la oficina; la presencia y la voz exigen sesión.
// La voz es WebRTC en malla solo entre personas en la sala de reuniones,
// con STUN público y señalización por sondeo. Nada se graba.

const SALA_REUNIONES = 'reuniones';
const NOMBRES_SALA = {
  'open-space': 'Open space',
  reuniones: 'Sala de reuniones',
  proyectos: 'Sala de proyectos',
  cafe: 'Café',
  disenadores: 'Sala de diseñadores',
  musical: 'Sala musical',
  pasillo: 'Pasillo',
  entrada: 'Entrada',
};
const COLORES = ['#ff9a2e', '#5ec8a5', '#7aa7ff', '#e58ac8', '#ffd166', '#9be15d', '#ff7a6b', '#6bd5e1'];
const STUN = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

function el(tag, clase, texto) {
  const nodo = document.createElement(tag);
  if (clase) nodo.className = clase;
  if (texto != null) nodo.textContent = texto;
  return nodo;
}

function boton(clase, texto) {
  const b = el('button', clase, texto);
  b.type = 'button';
  return b;
}

function iniciales(nombre) {
  const partes = String(nombre || '?').trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '?';
  return (partes[0][0] + (partes.length > 1 ? partes[1][0] : '')).toUpperCase();
}

function colorDe(id) {
  const s = String(id ?? '?');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return COLORES[h % COLORES.length];
}

/* ================= Retrato anime procedural (SVG) =================
   El mismo personaje que oficina.js construye en 3D (anime.js: pelo por
   mechones, cara, ropa con volumen), en miniatura para el botón de
   cuenta, la tarjeta «yo» y las listas de amigos/participantes. Así la
   identidad se reconoce igual en 2D y en el MMO. Solo entran colores
   validados en el SVG; el nombre nunca se interpola (va por textContent). */

function colorSeguro(valor, reserva) {
  return typeof valor === 'string' && /^#[0-9a-f]{3,8}$/i.test(valor.trim())
    ? valor.trim() : reserva;
}

function defReserva(id) {
  const color = colorDe(id);
  return {
    nombre: '', estilo: 'corto', pelo: '#2b2118', piel: '#f2c79b',
    ojos: '#26221f', torso: color, acento: '#f8fafc', manga: color,
  };
}

/* Rasgo reconocible de un vistazo, para el title del retrato y el
   detalle de la tarjeta «yo». */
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
};
function rasgoAnime(def) {
  if (!def) return '';
  if (def.nombre === 'Zoro') return 'ojo izquierdo cerrado, tres pendientes y tres katanas';
  if (def.nombre === 'Luffy') return 'sombrero de paja y cicatriz bajo el ojo';
  if (def.nombre === 'Naruto') return 'banda ninja y bigotes en las mejillas';
  if (def.nombre === 'Tanjiro') return 'haori a cuadros y pendientes hanafuda';
  if (RASGO_EXTRA[def.extra]) return RASGO_EXTRA[def.extra];
  return def.estilo === 'odango' ? 'odango con coletas'
    : def.estilo === 'coleta' ? 'coleta larga'
    : def.estilo === 'mitad-mitad' ? 'pelo mitad blanco, mitad rojo' : '';
}

let retratoUid = 0;
function retratoAnimeSVG(defCruda) {
  const def = defCruda && typeof defCruda === 'object' ? defCruda : defReserva('?');
  const pelo = colorSeguro(def.pelo, '#2b2118');
  const brillo = colorSeguro(def.peloBrillo, '#ffffff');
  const piel = colorSeguro(def.piel, '#f2c79b');
  const ojos = colorSeguro(def.ojos, '#26221f');
  const torso = colorSeguro(def.torso, '#7c3aed');
  const acento = colorSeguro(def.acento, '#f8fafc');
  const estilo = String(def.estilo || 'corto');
  const extra = String(def.extra || '');
  const tam = Number.isFinite(def.ojosTam) ? def.ojosTam : 1;
  const g = 'ozsg' + (++retratoUid);
  const p = [];
  p.push('<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">');
  p.push('<defs><radialGradient id="' + g + '" cx="50%" cy="34%" r="78%">'
    + '<stop offset="0%" stop-color="' + acento + '" stop-opacity=".55"/>'
    + '<stop offset="55%" stop-color="' + torso + '" stop-opacity=".38"/>'
    + '<stop offset="100%" stop-color="#171126" stop-opacity=".92"/>'
    + '</radialGradient>'
    + '<pattern id="' + g + 'h" width="12" height="12" patternUnits="userSpaceOnUse">'
    + '<rect width="12" height="12" fill="#166534"/><rect width="6" height="6" fill="#052e16"/>'
    + '<rect x="6" y="6" width="6" height="6" fill="#052e16"/></pattern></defs>');
  p.push('<rect width="100" height="100" fill="url(#' + g + ')"/>');
  p.push('<circle cx="16" cy="18" r="9" fill="#ffffff" opacity=".10"/>'
    + '<circle cx="86" cy="14" r="6" fill="#ffffff" opacity=".12"/>'
    + '<circle cx="90" cy="68" r="11" fill="' + acento + '" opacity=".14"/>');
  // Primer plano: zoom sobre la cara; en un círculo de 36 px la silueta,
  // el pelo y el extra se siguen reconociendo sin recortar las puntas.
  p.push('<g transform="translate(50 50) scale(1.13) translate(-50 -50)">');

  // Pelo trasero según estilo (melena, coletas, coleta, bob, pato).
  if (estilo === 'melena-larga' || estilo === 'melena-corta' || estilo === 'bob') {
    const suelo = estilo === 'melena-larga' ? 98 : estilo === 'bob' ? 76 : 84;
    p.push('<path d="M25 38 Q22 ' + suelo + ' 33 ' + suelo + ' L67 ' + suelo
      + ' Q78 ' + suelo + ' 75 38 Q74 15 50 14 Q26 15 25 38Z" fill="' + pelo + '"/>');
    if (def.nombre === 'Nezuko') {
      p.push('<path d="M28 84 Q50 94 72 84 L70 98 L30 98Z" fill="#f472b6" opacity=".85"/>');
    }
  } else if (estilo === 'odango') {
    for (const lado of [-1, 1]) {
      const x = 50 + lado * 27;
      p.push('<path d="M' + x + ' 30 Q' + (x + lado * 7) + ' 66 ' + (x + lado * 3)
        + ' 98 L' + (x - lado * 6) + ' 98 Q' + (x - lado * 4) + ' 60 ' + x + ' 30Z" fill="' + pelo + '"/>');
      p.push('<circle cx="' + x + '" cy="23" r="10" fill="' + pelo + '"/>'
        + '<circle cx="' + x + '" cy="23" r="4.2" fill="#dc2626"/>');
    }
  } else if (estilo === 'coleta') {
    p.push('<path d="M64 22 Q84 33 80 78 Q78 93 69 95 Q65 60 59 33Z" fill="' + pelo + '"/>');
  } else if (estilo === 'pato') {
    p.push('<path d="M27 33 L16 58 L33 50 L29 73 L44 54 L56 54 L71 73 L67 50 L84 58 L73 33 Q50 17 27 33Z" fill="' + pelo + '"/>');
  }

  // Detrás del torso: armas, monopatín y capuchas.
  if (def.espadaEspalda) {
    p.push('<path d="M72 80 L87 43" stroke="#334155" stroke-width="5" stroke-linecap="round"/>'
      + '<path d="M82 55 L91 47" stroke="#facc15" stroke-width="3.4" stroke-linecap="round"/>');
  }
  if (extra === 'tres-katanas') {
    p.push('<path d="M70 84 L89 52 M75 86 L93 60 M65 86 L82 47" stroke="#1f2937" stroke-width="4.4" stroke-linecap="round"/>'
      + '<path d="M85 60 L92 55 M89 67 L96 63 M79 55 L86 50" stroke="#facc15" stroke-width="3" stroke-linecap="round"/>');
  }
  if (extra === 'monopatin') {
    p.push('<path d="M1 84 Q14 70 30 78 L26 88 Q12 93 2 90Z" fill="#0ea5e9"/>'
      + '<path d="M1 84 Q14 70 30 78 L29 81.5 Q14 74.5 3 87.5Z" fill="#f43f5e"/>'
      + '<circle cx="11" cy="90" r="3" fill="#f8fafc"/><circle cx="23" cy="88" r="3" fill="#f8fafc"/>');
  }
  if (extra === 'capucha') {
    p.push('<path d="M34 32 L27 6 L43 22Z M66 32 L73 6 L57 22Z" fill="#14532d"/>'
      + '<path d="M26 66 C24 43 34 28 50 28 C66 28 76 43 74 66 L67 68 C68 49 61 38 50 38 C39 38 32 49 33 68Z" fill="#166534"/>');
  }
  if (extra === 'capucha-roja') {
    p.push('<path d="M23 90 C21 64 32 49 50 49 C68 49 79 64 77 90 L67 91 C67 70 61 59 50 59 C39 59 33 70 33 91Z" fill="#b91c1c"/>');
  }

  // Hombros y ropa con volumen, con el extra de cada personaje.
  p.push('<path d="M13 100 Q17 76 38 72 L62 72 Q83 76 87 100Z" fill="' + torso + '"/>');
  p.push('<path d="M13 100 Q17 76 38 72 L44 72 Q29 80 26 100Z" fill="#000000" opacity=".14"/>'
    + '<path d="M87 100 Q83 76 62 72 L56 72 Q71 80 74 100Z" fill="#ffffff" opacity=".10"/>');
  if (extra === 'traje') {
    p.push('<path d="M41 72 L50 87 L59 72 L55 100 L45 100Z" fill="#f8fafc"/>'
      + '<path d="M47.4 77 L52.6 77 L51.4 95 L48.6 95Z" fill="#111827"/>');
  } else if (extra === 'gi') {
    p.push('<path d="M39 73 L50 88 L61 73 L55 71 L50 80 L45 71Z" fill="' + acento + '"/>'
      + '<path d="M20 88 L80 88 L81 93 L19 93Z" fill="' + acento + '"/>');
  } else if (extra === 'kimono') {
    p.push('<path d="M40 72 L50 85 L60 72 L54 70.5 L50 78 L46 70.5Z" fill="#fff7ed"/>'
      + '<path d="M23 87 L77 87 L78 93 L22 93Z" fill="#be185d"/>'
      + '<path d="M50 90 L41 85.5 L42 93.5Z M50 90 L59 85.5 L58 93.5Z" fill="#f472b6"/>');
  } else if (extra === 'shihakusho') {
    p.push('<path d="M39 73 L50 88 L61 73 L55 71 L50 80 L45 71Z" fill="#f8fafc"/>'
      + '<path d="M27 100 L68 78 L72 84 L35 100Z" fill="#f8fafc" opacity=".9"/>');
  } else if (extra === 'haori-cuadros') {
    p.push('<path d="M13 100 Q17 76 38 72 L62 72 Q83 76 87 100Z" fill="url(#' + g + 'h)"/>'
      + '<path d="M40 72 L50 86 L60 72 L54 70.5 L50 78 L46 70.5Z" fill="#f8fafc"/>');
  } else if (extra === 'marinera') {
    p.push('<path d="M33 72 L50 85 L67 72 L70 81 L50 94 L30 81Z" fill="#1d4ed8"/>'
      + '<path d="M50 85 L40 78 L42 91Z M50 85 L60 78 L58 91Z" fill="#dc2626"/>'
      + '<circle cx="50" cy="85" r="3.6" fill="#b91c1c"/>');
  } else if (extra === 'armadura') {
    p.push('<path d="M28 100 C29 85 38 76 50 76 C62 76 71 85 72 100Z" fill="#f8fafc"/>'
      + '<path d="M28 87 C38 80 62 80 72 87 L72 93 C62 86 38 86 28 93Z" fill="#facc15"/>'
      + '<circle cx="50" cy="82" r="3.4" fill="#2563eb"/>');
  } else if (extra === 'cuerda-morada') {
    p.push('<path d="M24 85 C36 92 64 92 76 85 L77 92 C64 97 36 97 23 92Z" fill="#7c3aed"/>'
      + '<path d="M50 90 L39 82 L41 95Z M50 90 L61 82 L59 95Z" fill="#6d28d9"/>'
      + '<circle cx="50" cy="90" r="3.2" fill="#4c1d95"/>');
  } else if (extra === 'chaqueta') {
    p.push('<rect x="48.7" y="76" width="2.6" height="24" rx="1.3" fill="#facc15"/>'
      + '<path d="M39 72 L50 81 L61 72 L61 68 L39 68Z" fill="#facc15"/>'
      + '<circle cx="64" cy="88" r="5.2" fill="#f8fafc"/><circle cx="64" cy="88" r="2.7" fill="#dc2626"/>');
  } else if (extra === 'capucha') {
    p.push('<path d="M22 88 L78 88 L79 93 L21 93Z" fill="#dc2626"/>'
      + '<path d="M41 73 L50 83 L59 73 L54 71 L50 77 L46 71Z" fill="#14532d"/>');
  } else if (extra === 'tatuaje') {
    p.push('<path d="M33 81 C38 77 44 80 43 85 C42 90 36 91 34 88" fill="none" stroke="#1d4ed8" stroke-width="2.3" stroke-linecap="round"/>'
      + '<circle cx="38.5" cy="84.5" r="1.9" fill="#f97316"/>');
  } else if (extra === 'monopatin') {
    p.push('<path d="M39 72 Q50 78 61 72 L61 68 Q50 73 39 68Z" fill="#1e293b"/>'
      + '<path d="M13 100 C14 88 20 81 29 77 L32 100Z M87 100 C86 88 80 81 71 77 L68 100Z" fill="#f8fafc"/>');
  } else if (extra === 'tres-katanas') {
    p.push('<path d="M22 87 L78 87 L79 93 L21 93Z" fill="#166534"/>');
  } else if (extra === 'capa-verde') {
    p.push('<path d="M18 100 C20 83 32 74 50 74 C68 74 80 83 82 100Z" fill="#166534"/>'
      + '<path d="M42 72 L50 84 L58 72 L53 70 L50 76 L47 70Z" fill="#f8fafc"/>'
      + '<path d="M62 84 C66 80 70 80 72 83 C69 87 65 88 62 87Z M62 84 C66 87 70 87 72 90 C68 92 64 91 62 89Z" fill="#e2e8f0"/>');
  } else {
    p.push('<path d="M40 71 Q50 80 60 71 L57 68 Q50 74 43 68Z" fill="' + acento + '"/>');
  }
  if (extra === 'bufanda-roja') {
    p.push('<path d="M29 69 Q50 78 71 69 L71 80 Q50 89 29 80Z" fill="#b91c1c"/>'
      + '<path d="M58 78 L68 78 L66 96 L56 94Z" fill="#991b1b"/>'
      + '<path d="M34 74.5 Q50 81.5 66 74.5" fill="none" stroke="#7f1d1d" stroke-width="1.6"/>');
  }

  // Cuello, orejas y cara anime grande (mandíbula suave, mejillas).
  p.push('<rect x="44" y="60" width="12" height="15" rx="5" fill="' + piel + '"/>'
    + '<rect x="44" y="60" width="12" height="6" rx="3" fill="#000000" opacity=".10"/>');
  p.push('<ellipse cx="28.5" cy="47" rx="4.6" ry="6" fill="' + piel + '"/>'
    + '<ellipse cx="71.5" cy="47" rx="4.6" ry="6" fill="' + piel + '"/>');
  p.push('<path d="M50 73 C36 68 28.5 57 28.5 42 C28.5 28 37 19 50 19 C63 19 71.5 28 71.5 42 C71.5 57 64 68 50 73Z" fill="' + piel + '"/>');
  if (def.femenino || def.expresion === 'timido' || def.expresion === 'alegre') {
    const op = def.femenino ? '.42' : '.22';
    p.push('<ellipse cx="35" cy="56.5" rx="5.4" ry="3" fill="#f6a58e" opacity="' + op + '"/>'
      + '<ellipse cx="65" cy="56.5" rx="5.4" ry="3" fill="#f6a58e" opacity="' + op + '"/>');
  }
  if (def.marcaFrente) {
    p.push('<ellipse cx="41" cy="32" rx="5.6" ry="3.9" fill="#b45309" opacity=".75" transform="rotate(-14 41 32)"/>');
  }

  // Ojos grandes con iris, pupila, brillo y pestañas; cejas y boca según
  // la expresión del personaje. Zoro lleva el izquierdo cerrado.
  const colorCeja = pelo === '#f8fafc' || pelo === '#e5e7eb' ? '#94a3b8' : pelo;
  for (const lado of [-1, 1]) {
    const x = 50 + lado * 11;
    const ceja = def.expresion === 'duro'
      ? 'M' + (x - lado * 6.5) + ' 39.5 L' + (x + lado * 6) + ' 36'
      : def.expresion === 'serio'
        ? 'M' + (x - 6) + ' 37.8 L' + (x + 6) + ' 37.2'
        : def.expresion === 'timido'
          ? 'M' + (x - lado * 6) + ' 35.6 Q' + x + ' 34.4 ' + (x + lado * 6) + ' 37.4'
          : 'M' + (x - 6.2) + ' 37.6 Q' + x + ' 35.2 ' + (x + 6.2) + ' 37.6';
    if (def.nombre === 'Zoro' && lado < 0) {
      p.push('<path d="M' + (x - 6.5) + ' 47.5 Q' + x + ' 50 ' + (x + 6.5)
        + ' 47.5" fill="none" stroke="#26221f" stroke-width="2.6" stroke-linecap="round"/>');
    } else {
      const rx = (4.3 * tam).toFixed(1);
      const ry = (5.2 * tam).toFixed(1);
      p.push('<path d="M' + (x - 7.6) + ' 47 Q' + x + ' 39.6 ' + (x + 7.6) + ' 47 Q' + x
        + ' 52.6 ' + (x - 7.6) + ' 47Z" fill="#ffffff"/>'
        + '<ellipse cx="' + x + '" cy="46.8" rx="' + rx + '" ry="' + ry + '" fill="' + ojos + '"/>'
        + '<ellipse cx="' + x + '" cy="47" rx="' + (rx * 0.45).toFixed(1) + '" ry="'
        + (ry * 0.58).toFixed(1) + '" fill="#14100e"/>'
        + '<circle cx="' + (x - 1.5) + '" cy="44" r="1.5" fill="#ffffff"/>'
        + '<circle cx="' + (x + 1.8) + '" cy="49.6" r=".9" fill="#ffffff" opacity=".9"/>'
        + '<path d="M' + (x - 8) + ' 46.4 Q' + x + ' 38.6 ' + (x + 8)
        + ' 46.4" fill="none" stroke="#26221f" stroke-width="2.7" stroke-linecap="round"/>'
        + (def.femenino
          ? '<path d="M' + (x + lado * 7.4) + ' 44.4 L' + (x + lado * 9.8) + ' 42.2" stroke="#26221f" stroke-width="2.2" stroke-linecap="round"/>'
          : ''));
    }
    p.push('<path d="' + ceja + '" fill="none" stroke="' + colorCeja
      + '" stroke-width="2" stroke-linecap="round" opacity=".92"/>');
    if (def.ojeras || extra === 'ojeras') {
      p.push('<path d="M' + (x - 6.5) + ' 53.5 Q' + x + ' 56.5 ' + (x + 6.5)
        + ' 53.5" fill="none" stroke="#8b7d8f" stroke-width="2" opacity=".75"/>');
    }
    if (def.bigotes) {
      for (let i = 0; i < 3; i++) {
        p.push('<path d="M' + (50 + lado * 12) + ' ' + (53.5 + i * 3.4) + ' L' + (50 + lado * 20.5)
          + ' ' + (52 + i * 3.8) + '" stroke="#8a6a4a" stroke-width="1.3" stroke-linecap="round"/>');
      }
    }
  }
  if (def.nombre === 'Zoro') {
    p.push('<path d="M39 39 L39 56" stroke="#d99e7e" stroke-width="1.7" stroke-linecap="round"/>'
      + '<circle cx="28" cy="54" r="1.9" fill="#facc15"/><circle cx="28" cy="58.5" r="1.9" fill="#facc15"/>'
      + '<circle cx="28" cy="63" r="1.9" fill="#facc15"/>');
  } else if (def.cicatrizOjo && def.nombre === 'Todoroki') {
    p.push('<ellipse cx="61" cy="46" rx="7" ry="8" fill="#e8a58c" opacity=".55"/>');
  } else if (def.cicatrizOjo) {
    p.push('<path d="M35.5 51.5 L35.5 57 M33.5 54.2 L37.5 54.2" stroke="#d99e7e" stroke-width="1.5" stroke-linecap="round"/>');
  }
  if (def.cicatrizCruz) {
    p.push('<path d="M32 51 L39 59 M39 51 L32 59" stroke="#d99e7e" stroke-width="1.6" stroke-linecap="round"/>');
  }
  if (def.pecas) {
    p.push('<circle cx="36" cy="54" r="1" fill="#b45309"/><circle cx="40" cy="55.4" r="1" fill="#b45309"/>'
      + '<circle cx="60" cy="55.4" r="1" fill="#b45309"/><circle cx="64" cy="54" r="1" fill="#b45309"/>');
  }
  if (def.pendientes && def.nombre === 'Tanjiro') {
    p.push('<rect x="25" y="53" width="5.5" height="10" rx="2" fill="#fff7ed"/>'
      + '<circle cx="27.8" cy="57" r="1.9" fill="#dc2626"/>'
      + '<rect x="69.5" y="53" width="5.5" height="10" rx="2" fill="#fff7ed"/>'
      + '<circle cx="72.2" cy="57" r="1.9" fill="#dc2626"/>');
  }
  p.push('<path d="M50 52.5 Q51.3 55.6 49.5 57" fill="none" stroke="#d99e7e" stroke-width="1.3" stroke-linecap="round"/>');
  // Boca cerrada según expresión y abierta al hablar (CSS las alterna).
  const bocaCerrada = def.expresion === 'alegre'
    ? '<path class="ozs-boca-cerrada" d="M44.5 61.5 Q50 69 55.5 61.5 Q50 64.4 44.5 61.5Z" fill="#7f2d2d"/>'
    : def.expresion === 'duro'
      ? '<path class="ozs-boca-cerrada" d="M46 63.6 Q50 62.4 54 63.6" fill="none" stroke="#8a4034" stroke-width="2" stroke-linecap="round"/>'
      : def.expresion === 'serio'
        ? '<path class="ozs-boca-cerrada" d="M46.6 63.2 L53.4 63.2" stroke="#8a4034" stroke-width="1.9" stroke-linecap="round"/>'
        : def.expresion === 'timido'
          ? '<ellipse class="ozs-boca-cerrada" cx="50" cy="63.4" rx="2.1" ry="1.7" fill="#9a4a3a"/>'
          : '<path class="ozs-boca-cerrada" d="M45.8 62.2 Q50 65.6 54.2 62.2" fill="none" stroke="#9d4a3a" stroke-width="1.9" stroke-linecap="round"/>';
  p.push(bocaCerrada
    + '<ellipse class="ozs-boca-abierta" cx="50" cy="63" rx="4.4" ry="3.6" fill="#7f2d2d"/>'
    + '<ellipse class="ozs-boca-abierta" cx="50" cy="64.8" rx="2.7" ry="1.6" fill="#e58ac8"/>');
  if (def.bambu || extra === 'bambu') {
    p.push('<path d="M28.5 51 L38 60.5 M71.5 51 L62 60.5" stroke="#f472b6" stroke-width="1.6"/>'
      + '<rect x="37" y="58.5" width="26" height="7.5" rx="3.7" fill="#65a30d"/>'
      + '<path d="M44.5 58.5 L44.5 66 M50 58.5 L50 66 M55.5 58.5 L55.5 66" stroke="#3f6212" stroke-width="1.6"/>'
      + '<rect x="37" y="58.5" width="26" height="2.8" rx="1.4" fill="#a3e635" opacity=".75"/>');
  }

  // Pelo frontal por mechones según estilo, con brillo del personaje.
  const flequillo = (color) => '<path d="M28 40 Q26 17 50 16 Q74 17 72 40 L64 28 L59 41 L50 27 L41 41 L36 28Z" fill="' + color + '"/>';
  if (estilo === 'puntas' || estilo === 'puntas-altas' || estilo === 'desordenado') {
    const alto = estilo === 'puntas-altas' ? 0 : 7;
    p.push('<path d="M27 42 L20 ' + (20 + alto) + ' L34 28 L33 ' + (7 + alto) + ' L45 22 L50 '
      + (4 + alto) + ' L56 22 L67 ' + (7 + alto) + ' L66 28 L80 ' + (20 + alto)
      + ' L73 42 L63 30 L58 42 L50 29 L42 42 L37 30Z" fill="' + pelo + '"/>');
  } else if (estilo === 'llama') {
    p.push('<path d="M28 42 L26 15 L39 27 L44 5 L52 23 L60 7 L62 27 L73 17 L72 42 L62 30 L55 41 L47 28 L39 41Z" fill="' + pelo + '"/>');
  } else if (estilo === 'flequillo') {
    // Sanji: el flequillo tapa un ojo.
    p.push('<path d="M26 44 Q26 15 53 15 Q74 16 73 36 Q61 27 44 35 Q33 41 31.5 56 Q25 52 26 44Z" fill="' + pelo + '"/>');
  } else if (estilo === 'mitad-mitad') {
    p.push('<path d="M28 40 Q26 17 50 16 L50 27 L41 41 L36 28Z" fill="#dc2626"/>'
      + '<path d="M72 40 Q74 17 50 16 L50 27 L59 41 L64 28Z" fill="' + pelo + '"/>');
  } else if (estilo === 'undercut') {
    p.push('<path d="M29 36 Q32 16 50 16 Q68 16 71 36 L61 26 L50 36 L39 26Z" fill="' + pelo + '"/>'
      + '<rect x="26.5" y="34" width="5.5" height="15" rx="2.7" fill="#3a3a44"/>'
      + '<rect x="68" y="34" width="5.5" height="15" rx="2.7" fill="#3a3a44"/>');
  } else if (estilo === 'coleta') {
    p.push('<path d="M28 40 Q28 17 50 16 Q71 17 72 38 L63 28 L54 37 L45 27 L37 37 L32 29Z" fill="' + pelo + '"/>');
  } else {
    p.push(flequillo(pelo));
    if (estilo === 'melena-larga' || estilo === 'melena-corta' || estilo === 'bob' || estilo === 'pato') {
      p.push('<path d="M27 32 Q24 57 30 72 L37 70 Q33 51 34 36Z" fill="' + pelo + '"/>'
        + '<path d="M73 32 Q76 57 70 72 L63 70 Q67 51 66 36Z" fill="' + pelo + '"/>');
    }
  }
  p.push('<path d="M35 25 C42 19.5 55 18.5 63 23" fill="none" stroke="' + brillo
    + '" stroke-width="2.6" stroke-linecap="round" opacity=".5"/>'
    + '<path d="M38 30 C44 25.5 54 24.5 60 27.5" fill="none" stroke="' + brillo
    + '" stroke-width="1.5" stroke-linecap="round" opacity=".32"/>');
  if (def.lazo) {
    const lazo = colorSeguro(def.lazo, '#f472b6');
    p.push('<path d="M67 22 L81 14 L80 30Z M67 22 L55 13 L56 30Z" fill="' + lazo + '"/>'
      + '<circle cx="67" cy="22" r="4" fill="' + lazo + '"/>');
  }

  // Extras de cabeza reconocibles.
  if (extra === 'banda-ninja') {
    p.push('<path d="M27 31 L73 31 L73 41 L27 41Z" fill="#1d4ed8"/>'
      + '<path d="M69 41 L76 56 L68 58 L64 43Z" fill="#1e40af"/>'
      + '<rect x="40" y="32.5" width="20" height="7.5" rx="2" fill="#cbd5e1"/>'
      + '<path d="M47 36.2 a3 3 0 1 1 3 3 a2 2 0 1 0 -2 -2" fill="none" stroke="#475569" stroke-width="1.2"/>');
  } else if (extra === 'diadema-rosa') {
    // Sakura: diadema roja con lazo, sin placa ninja.
    p.push('<path d="M27 34 C33 21 67 21 73 34 L69.5 37.5 C62 26.5 38 26.5 30.5 37.5Z" fill="#e11d48"/>'
      + '<path d="M65 25 L77 17 L76 31Z M65 25 L55 16 L56 31Z" fill="#f472b6"/>'
      + '<circle cx="65" cy="25" r="3.2" fill="#be185d"/>');
  } else if (extra === 'sombrero-paja') {
    p.push('<ellipse cx="50" cy="27" rx="33" ry="8" fill="#eab308"/>'
      + '<ellipse cx="50" cy="26" rx="33" ry="8" fill="#f5d67b"/>'
      + '<path d="M34 26 Q37 11 50 11 Q63 11 66 26Z" fill="#f9e29c"/>'
      + '<path d="M41 17 C45 14.5 55 14.5 59 17 M37 21.5 C43 18.5 57 18.5 63 21.5" fill="none" stroke="#d9a441" stroke-width="1.2" opacity=".8"/>'
      + '<path d="M34.4 22.5 L65.6 22.5 L66 26.5 L34 26.5Z" fill="#dc2626"/>');
  } else if (extra === 'venda-ojos') {
    p.push('<path d="M25 42 L75 39 L75 52 L25 55Z" fill="#111827"/>'
      + '<path d="M72 45 L82 56 L75 60 L68 50Z" fill="#1f2937"/>');
  }
  if (estilo === 'odango') {
    p.push('<path d="M41 29 Q50 23 59 29 L57 34 Q50 30 43 34Z" fill="#facc15"/>'
      + '<circle cx="50" cy="29.5" r="3.2" fill="#dc2626"/>');
  }

  p.push('</g></svg>');
  return p.join('');
}
const anguloCorto = (a, b) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};
const limitar = (v, a, b) => Math.max(a, Math.min(b, v));

// Sala según la posición, tal como manda el contrato de presencia.
export function calcularSala(x, z) {
  if (z < -1.7) return x < -1 ? 'open-space' : x < 8 ? 'proyectos' : 'disenadores';
  if (z > 1.7) return x < -12 ? 'entrada' : x < -5 ? 'cafe' : x < 6 ? 'reuniones' : 'musical';
  return 'pasillo';
}

// El de id menor inicia la oferta (evita glare). Determinista en ambos lados
// tanto si los id son números como si son texto/UUID.
function esMenor(a, b) {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && String(a).trim() !== '' && String(b).trim() !== '') {
    return na < nb;
  }
  return String(a) < String(b);
}

function comoObjeto(payload) {
  if (!payload) return {};
  if (typeof payload === 'string') {
    try { return JSON.parse(payload); } catch { return {}; }
  }
  return typeof payload === 'object' ? payload : {};
}

function normalizarUsuario(u) {
  if (!u || typeof u !== 'object' || u.id == null) return null;
  return {
    id: u.id,
    usuario: u.usuario || '',
    nombre: u.nombre || u.usuario || 'Sin nombre',
    rol: u.rol || '',
  };
}

function normalizarPersona(p) {
  if (!p || typeof p !== 'object') return null;
  const id = p.id ?? p.usuario_id ?? p.usuarioId ?? p.cuenta_id;
  if (id == null) return null;
  const x = Number(p.x);
  const z = Number(p.z);
  return {
    ...p,
    id,
    usuario: p.usuario || '',
    nombre: p.nombre || p.usuario || 'Sin nombre',
    rol: p.rol || '',
    x: Number.isFinite(x) ? x : 0,
    z: Number.isFinite(z) ? z : 0,
    yaw: Number.isFinite(Number(p.yaw)) ? Number(p.yaw) : 0,
    sala: p.sala || calcularSala(Number.isFinite(x) ? x : 0, Number.isFinite(z) ? z : 0),
    micro: Boolean(p.micro),
    hablando: Boolean(p.hablando),
  };
}

async function api(ruta, { metodo = 'GET', cuerpo, timeoutMs = 8000, keepalive = false } = {}) {
  const control = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const temporizador = control ? setTimeout(() => control.abort(), timeoutMs) : null;
  try {
    const respuesta = await fetch(ruta, {
      method: metodo,
      credentials: 'same-origin',
      keepalive,
      signal: control ? control.signal : undefined,
      headers: cuerpo !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
    });
    let datos = null;
    try { datos = await respuesta.json(); } catch { /* respuesta sin JSON */ }
    if (!respuesta.ok) {
      const error = new Error(
        (datos && (datos.error || datos.mensaje)) || ('Error ' + respuesta.status)
      );
      error.estado = respuesta.status;
      throw error;
    }
    return datos || {};
  } finally {
    if (temporizador) clearTimeout(temporizador);
  }
}

const esperar = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

export function montarSocial({ contenedor, oficina } = {}) {
  if (!contenedor) throw new Error('montarSocial: falta el contenedor');
  if (!oficina || typeof oficina.info !== 'function') {
    throw new Error('montarSocial: falta oficina.info()');
  }
  if (getComputedStyle(contenedor).position === 'static') {
    contenedor.style.position = 'relative';
  }

  const S = {
    usuario: null,
    personas: [], // otras personas (sin mí), ya normalizadas
    pos: [0, 0],
    yaw: 0,
    sala: 'open-space',
    panelAbierto: false,
    modoCuenta: 'login', // 'login' | 'registro'
    comprobandoSesion: true,
    mensajeCuenta: '',
    errorConexion: '',
    // Voz: 'fuera' | 'uniendo' | 'dentro' | 'escuchando' | 'error-micro'
    voz: 'fuera',
    errorMicro: '',
    stream: null,
    silenciado: false,
    hablandoLocal: false,
    nivelLocal: 0,
    contextoAudio: null,
    analizadorLocal: null,
    fuenteLocal: null,
    peers: new Map(), // id -> { pc, audio, colaIce, ... }
    fallosPeer: new Map(), // id -> { n, ultimo, proximo } fallos ICE/NAT (sobrevive al peer)
    cursorSenales: 0,
    sonidoBloqueado: false,
    generacionSesion: 0, // invalida bucles al salir / caducar la sesión
    generacionVoz: 0, // invalida unirse/salir en curso
    ultimoEnvioPresencia: 0,
    envioPresenciaPendiente: null,
    destruido: false,
  };

  const enVoz = () => S.voz === 'dentro' || S.voz === 'escuchando';
  const microActivo = () => S.voz === 'dentro' && Boolean(S.stream) && !S.silenciado;
  const miNombre = () => (S.usuario ? (S.usuario.nombre || S.usuario.usuario) : 'Invitado');

  // Estado de voz local en una sola fuente: chip, barra de estado, pill
  // de «yo» y prefijo del nombre flotante dicen siempre lo mismo.
  function estadoVozLocal() {
    if (!S.usuario) return { clave: 'sin-cuenta', icono: '👤', etiqueta: 'Sin cuenta' };
    if (S.voz === 'uniendo') return { clave: 'uniendo', icono: '⏳', etiqueta: 'Uniéndome a la voz…' };
    if (S.voz === 'error-micro') return { clave: 'error-micro', icono: '⚠️', etiqueta: 'Sin micrófono' };
    if (S.voz === 'escuchando') return { clave: 'escuchando', icono: '👂', etiqueta: 'Escuchando · sin micro' };
    if (S.voz === 'dentro') {
      if (S.silenciado) return { clave: 'silenciado', icono: '🔇', etiqueta: 'Silenciado' };
      if (S.hablandoLocal) return { clave: 'hablando', icono: '🔊', etiqueta: 'Hablando' };
      return { clave: 'micro', icono: '🎙', etiqueta: 'Micro activo' };
    }
    return { clave: 'fuera', icono: '🎙', etiqueta: 'Fuera de la voz' };
  }

  /* ===== Personaje anime propio y de cada amigo (anime.js) =====
     Carga diferida y defensiva: API actual animeDePersona(id) /
     ANIME_PROPIO; si el módulo cambia o falla, reserva procedural y la
     oficina sigue funcionando igual. El id va como texto, igual que lo
     hashea oficina.js, para que el retrato 2D sea el avatar 3D. */
  let animeMod = null;
  let defPropia = null;
  const defsPersona = new Map(); // id texto -> def
  function defDePersona(id) {
    const clave = String(id);
    if (!defsPersona.has(clave)) {
      let def = null;
      const fn = animeMod && (animeMod.animeDePersona || animeMod.personaAnime
        || animeMod.animePersona);
      if (typeof fn === 'function') {
        try { def = fn(clave); } catch { def = null; }
      }
      defsPersona.set(clave, def && typeof def === 'object' ? def : defReserva(clave));
    }
    return defsPersona.get(clave);
  }
  function defPropio() {
    return defPropia || defReserva(S.usuario ? S.usuario.id : 'invitado');
  }
  import('./anime.js').then((mod) => {
    if (S.destruido) return;
    animeMod = mod || null;
    const propio = mod && (mod.ANIME_PROPIO || mod.animePropio
      || (Array.isArray(mod.ANIME_PERSONAS) ? mod.ANIME_PERSONAS[16] : null));
    defPropia = propio && typeof propio === 'object' ? propio : null;
    defsPersona.clear();
    ultimoNombreFlotante = null; // re-empuja nombre con el personaje real
    fijarNombrePropio();
    empujarPersonas3D();
    pintarTodo();
  }).catch(() => { /* sin anime.js: retratos de reserva */ });

  // Pinta el retrato anime en un círculo .ozs-avatar (o iniciales si no
  // hay personaje). Solo re-dibuja si cambió el personaje.
  const firmaRetrato = new WeakMap();
  function pintarRetrato(nodo, def, inicialesTexto) {
    if (!nodo) return;
    const firma = def
      ? [def.nombre, def.estilo, def.pelo, def.peloBrillo, def.piel, def.ojos,
        def.torso, def.acento, def.extra, def.expresion, def.ojosTam,
        def.femenino, def.bigotes, def.bambu, def.lazo, def.pecas].join('|')
      : 'iniciales:' + inicialesTexto;
    if (firmaRetrato.get(nodo) === firma) return;
    firmaRetrato.set(nodo, firma);
    if (def) {
      nodo.innerHTML = retratoAnimeSVG(def);
      nodo.classList.add('ozs-con-retrato');
      nodo.style.background = '';
      nodo.style.setProperty('--ozs-anime', colorSeguro(def.torso, '#7c3aed'));
      nodo.style.setProperty('--ozs-anime-acento', colorSeguro(def.acento, '#f8fafc'));
    } else {
      nodo.textContent = inicialesTexto;
      nodo.classList.remove('ozs-con-retrato');
    }
  }

  /* ===== Movimiento suave de amigos (dead reckoning) =====
     Cada muestra de presencia (1 s) actualiza velocidad estimada con
     suavizado exponencial; entre muestras se predice la posición con
     amortiguación (la predicción se frena sola: si el amigo se para o
     gira, el error máximo es pequeño y la siguiente muestra corrige). */
  const movimiento = new Map(); // id texto -> {x,z,yaw,t,vx,vz,vyaw,velocidad,estado}
  function estadoDeVelocidad(velocidad, anterior) {
    if (velocidad > 3.9 || (anterior === 'corriendo' && velocidad > 3.4)) return 'corriendo';
    if (velocidad > 0.42 || (anterior && anterior !== 'reposo' && velocidad > 0.26)) return 'caminando';
    return 'reposo';
  }
  function registrarMuestra(p, ahora) {
    const clave = String(p.id);
    const prev = movimiento.get(clave);
    if (!prev) {
      movimiento.set(clave, {
        x: p.x, z: p.z, yaw: p.yaw, t: ahora,
        vx: 0, vz: 0, vyaw: 0, velocidad: 0, estado: 'reposo',
      });
      return;
    }
    const dt = (ahora - prev.t) / 1000;
    const dx = p.x - prev.x;
    const dz = p.z - prev.z;
    const distancia = Math.hypot(dx, dz);
    if (dt >= 0.25 && dt <= 2.5 && distancia <= 7) {
      // Teletransporte de sala (distancia grande): sin velocidad fantasma.
      let vx = dx / dt;
      let vz = dz / dt;
      const rapidez = Math.hypot(vx, vz);
      if (rapidez > 6) { vx *= 6 / rapidez; vz *= 6 / rapidez; }
      const alfa = distancia < 0.04 ? 0.78 : 0.62; // parado: frena antes
      prev.vx += (vx - prev.vx) * alfa;
      prev.vz += (vz - prev.vz) * alfa;
      const vyaw = limitar(anguloCorto(prev.yaw, p.yaw) / dt, -3.2, 3.2);
      prev.vyaw += (vyaw - prev.vyaw) * 0.5;
    } else {
      prev.vx = 0; prev.vz = 0; prev.vyaw = 0;
    }
    prev.x = p.x; prev.z = p.z; prev.yaw = p.yaw; prev.t = ahora;
    prev.velocidad = Math.hypot(prev.vx, prev.vz);
    prev.estado = estadoDeVelocidad(prev.velocidad, prev.estado);
  }
  function posicionPredicha(p, ahora) {
    const m = movimiento.get(String(p.id));
    if (!m || m.velocidad <= 0.3) return { x: p.x, z: p.z, yaw: p.yaw, m };
    const edad = limitar((ahora - m.t) / 1000, 0, 1.5);
    const tau = 0.72; // horizonte efectivo: predice ~0,7 s y se amortigua
    let k = tau * (1 - Math.exp(-edad / tau));
    // Tope de avance predicho: si se para justo tras la muestra, el
    // avatar no se pasa más de 1,7 m antes de la siguiente corrección.
    const avance = m.velocidad * k;
    if (avance > 1.7) k *= 1.7 / avance;
    return {
      x: limitar(p.x + m.vx * k, -18.8, 18.8),
      z: limitar(p.z + m.vz * k, -12.3, 12.3),
      yaw: p.yaw + m.vyaw * Math.min(edad, 0.8) * 0.65,
      m,
    };
  }

  // Mi propio estado de movimiento (para el gesto del avatar propio y
  // para anunciar mi posición más a menudo mientras me muevo).
  const propioMov = { x: null, z: null, t: 0, velocidad: 0, estado: 'reposo' };

  let ultimoNombreFlotante = null;
  function fijarNombrePropio() {
    if (typeof oficina.setNombrePropio !== 'function') return;
    const est = estadoVozLocal();
    const def = defPropio();
    // Nombre limpio y legible en la pastilla; el indicador de voz viaja
    // estructurado para que oficina.js lo dibuje vectorial y elegante.
    const visible = miNombre().replace(/\s+/g, ' ').trim();
    const firma = [visible, est.clave, propioMov.estado, def.nombre || ''].join('|');
    if (firma === ultimoNombreFlotante) return;
    ultimoNombreFlotante = firma;
    try {
      oficina.setNombrePropio(visible, {
        nombre: visible,
        anime: def.nombre || '',
        animeDef: { ...def },
        color: colorSeguro(def.torso, '#e11d48'),
        acento: colorSeguro(def.acento, '#facc15'),
        voz: S.voz, clave: est.clave,
        micro: microActivo(), hablando: Boolean(S.hablandoLocal && microActivo()),
        silenciado: Boolean(S.voz === 'dentro' && S.silenciado),
        escuchando: S.voz === 'escuchando',
        estadoAnim: est.clave === 'hablando' && propioMov.estado === 'reposo'
          ? 'hablar' : propioMov.estado,
        velocidad: Math.round(propioMov.velocidad * 100) / 100,
        nivelVoz: Math.round(limitar(S.nivelLocal * 4.5, 0, 1) * 100) / 100,
      });
    } catch { /* otro frente */ }
  }

  // Lo que ve el 3D: posición predicha suave, nombre limpio, icono de
  // micro solo en reuniones (fuera, micro=undefined = sin icono y nombre
  // más legible), «hablando» reforzado con el analizador del peer
  // (150 ms) además de la presencia (1 s), y estado de animación/gesto
  // + nivel de voz + personaje anime para el lenguaje detallado.
  function empujarPersonas3D() {
    if (typeof oficina.actualizarPersonas !== 'function') return;
    const ahora = Date.now();
    const lista = S.personas.map((p) => {
      const peer = S.peers.get(String(p.id));
      const hablando = Boolean(p.hablando || (peer && peer.hablando));
      const pred = posicionPredicha(p, ahora);
      const m = pred.m;
      const estadoAnim = m ? m.estado : 'reposo';
      const def = defDePersona(p.id);
      return {
        ...p,
        x: pred.x, z: pred.z, yaw: pred.yaw,
        nombre: String(p.nombre || 'Sin nombre').replace(/\s+/g, ' ').trim(),
        hablando,
        micro: p.sala === SALA_REUNIONES ? Boolean(p.micro || hablando) : undefined,
        anime: def.nombre || '',
        animeDef: { ...def },
        color: colorSeguro(def.torso, colorDe(p.id)),
        estadoAnim,
        gesto: hablando && estadoAnim === 'reposo' ? 'hablar' : estadoAnim,
        velocidad: m ? Math.round(m.velocidad * 100) / 100 : 0,
        nivelVoz: peer && peer.nivel
          ? Math.round(limitar(peer.nivel * 4.5, 0, 1) * 100) / 100 : 0,
      };
    });
    try { oficina.actualizarPersonas(lista, S.usuario ? S.usuario.id : null); }
    catch { /* otro frente */ }
  }
  // Empuje de predicción entre sondeos: solo si hay amigos que animar.
  const temporizadorPrediccion = setInterval(() => {
    if (!S.destruido && S.usuario && S.personas.length) empujarPersonas3D();
  }, 120);

  /* ============================ DOM ============================ */

  const raiz = el('div', 'ozs-root');

  // Botón de cuenta (siempre visible, no bloquea la oficina).
  const btnCuenta = boton('ozs-btn-cuenta');
  btnCuenta.setAttribute('aria-haspopup', 'dialog');
  btnCuenta.setAttribute('aria-expanded', 'false');
  const avatarBtn = el('span', 'ozs-avatar ozs-avatar-btn', '?');
  avatarBtn.setAttribute('aria-hidden', 'true');
  const textoBtnCuenta = el('span', 'ozs-btn-cuenta-texto', 'Entrar');
  const insigniaBtn = el('span', 'ozs-insignia');
  insigniaBtn.hidden = true;
  insigniaBtn.setAttribute('aria-hidden', 'true');
  const puntoBtn = el('span', 'ozs-punto');
  puntoBtn.setAttribute('aria-hidden', 'true');
  btnCuenta.append(avatarBtn, textoBtnCuenta, insigniaBtn, puntoBtn);
  raiz.append(btnCuenta);

  // Panel de cuenta.
  const panel = el('section', 'ozs-panel ozs-cuenta');
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Tu cuenta y personas conectadas');
  const cabPanel = el('div', 'ozs-cab');
  cabPanel.append(el('h2', 'ozs-titulo', 'Cuenta'));
  const btnCerrarPanel = boton('ozs-cerrar', '✕');
  btnCerrarPanel.setAttribute('aria-label', 'Cerrar panel de cuenta');
  cabPanel.append(btnCerrarPanel);
  panel.append(cabPanel);

  // Vista sin sesión: invitación + formulario.
  const vistaSinSesion = el('div', 'ozs-vista');
  vistaSinSesion.append(el('p', 'ozs-texto',
    'Puedes pasear por la oficina sin cuenta. Entra para que las demás ' +
    'personas te vean, ver quién está y hablar por voz en la sala de reuniones.'));
  const pestanas = el('div', 'ozs-pestanas');
  pestanas.setAttribute('role', 'tablist');
  const tabEntrar = boton('ozs-pestana', 'Entrar');
  const tabRegistro = boton('ozs-pestana', 'Crear cuenta');
  tabEntrar.setAttribute('role', 'tab');
  tabRegistro.setAttribute('role', 'tab');
  pestanas.append(tabEntrar, tabRegistro);
  vistaSinSesion.append(pestanas);

  const form = el('form', 'ozs-form');
  form.noValidate = true;
  const campoUsuario = el('label', 'ozs-campo');
  campoUsuario.append(el('span', 'ozs-etiqueta', 'Usuario'));
  const inputUsuario = el('input', 'ozs-input');
  inputUsuario.type = 'text';
  inputUsuario.autocomplete = 'username';
  inputUsuario.autocapitalize = 'none';
  inputUsuario.spellcheck = false;
  inputUsuario.required = true;
  campoUsuario.append(inputUsuario);
  const campoNombre = el('label', 'ozs-campo');
  campoNombre.append(el('span', 'ozs-etiqueta', 'Nombre que verán (opcional)'));
  const inputNombre = el('input', 'ozs-input');
  inputNombre.type = 'text';
  inputNombre.autocomplete = 'name';
  inputNombre.maxLength = 60;
  campoNombre.append(inputNombre);
  const campoContrasena = el('label', 'ozs-campo');
  campoContrasena.append(el('span', 'ozs-etiqueta', 'Contraseña'));
  const inputContrasena = el('input', 'ozs-input');
  inputContrasena.type = 'password';
  inputContrasena.autocomplete = 'current-password';
  inputContrasena.required = true;
  campoContrasena.append(inputContrasena);
  const errorForm = el('p', 'ozs-error');
  errorForm.hidden = true;
  errorForm.setAttribute('role', 'alert');
  const btnEnviarCuenta = el('button', 'ozs-btn ozs-btn-principal', 'Entrar');
  btnEnviarCuenta.type = 'submit';
  form.append(campoUsuario, campoNombre, campoContrasena, errorForm, btnEnviarCuenta);
  vistaSinSesion.append(form);
  vistaSinSesion.append(el('p', 'ozs-nota',
    'Sin correos ni datos personales: solo un usuario y una contraseña para esta oficina.'));
  panel.append(vistaSinSesion);

  // Vista con sesión: quién soy + personas conectadas + salir.
  const vistaConSesion = el('div', 'ozs-vista');
  vistaConSesion.hidden = true;
  const tarjetaYo = el('div', 'ozs-yo');
  const avatarYo = el('span', 'ozs-avatar ozs-avatar-yo', '?');
  avatarYo.setAttribute('aria-hidden', 'true');
  const textosYo = el('div', 'ozs-yo-textos');
  const nombreYo = el('p', 'ozs-yo-nombre', '');
  const detalleYo = el('p', 'ozs-yo-detalle', '');
  textosYo.append(nombreYo, detalleYo);
  tarjetaYo.append(avatarYo, textosYo);
  vistaConSesion.append(tarjetaYo);

  const cabPersonas = el('div', 'ozs-cab-lista');
  cabPersonas.append(el('h3', 'ozs-subtitulo', 'Personas conectadas'));
  const cuentaPersonas = el('span', 'ozs-contador', '0');
  cabPersonas.append(cuentaPersonas);
  vistaConSesion.append(cabPersonas);
  const listaPersonas = el('ul', 'ozs-lista');
  vistaConSesion.append(listaPersonas);
  const vacioPersonas = el('p', 'ozs-vacio',
    'Nadie más por aquí ahora mismo. En cuanto alguien entre, aparecerá en la oficina y en esta lista.');
  vistaConSesion.append(vacioPersonas);
  const btnSalirCuenta = boton('ozs-btn ozs-btn-suave', 'Salir de mi cuenta');
  vistaConSesion.append(btnSalirCuenta);
  vistaConSesion.append(el('p', 'ozs-nota',
    'Tu avatar y tu sala se comparten con quien esté en la oficina mientras tengas la sesión abierta.'));
  panel.append(vistaConSesion);

  const estadoConexion = el('p', 'ozs-conexion');
  estadoConexion.hidden = true;
  panel.append(estadoConexion);
  raiz.append(panel);

  // Tarjeta de la sala de reuniones (voz).
  const tarjeta = el('section', 'ozs-panel ozs-reuniones');
  tarjeta.hidden = true;
  tarjeta.setAttribute('aria-label', 'Sala de reuniones, voz');
  const cabTarjeta = el('div', 'ozs-cab');
  const tituloTarjeta = el('h2', 'ozs-titulo', 'Sala de reuniones');
  const chipVoz = el('span', 'ozs-chip', '');
  cabTarjeta.append(tituloTarjeta, chipVoz);
  tarjeta.append(cabTarjeta);
  const textoTarjeta = el('p', 'ozs-texto', '');
  tarjeta.append(textoTarjeta);
  // Barra de estado de voz: icono + etiqueta + medidor de nivel del micro.
  const barraVoz = el('div', 'ozs-barra-voz');
  barraVoz.setAttribute('role', 'status');
  const iconoVoz = el('span', 'ozs-barra-voz-icono', '🎙');
  iconoVoz.setAttribute('aria-hidden', 'true');
  const etiquetaVoz = el('span', 'ozs-barra-voz-etiqueta', '');
  const medidor = el('span', 'ozs-medidor');
  medidor.setAttribute('aria-hidden', 'true');
  const medidorNivel = el('span', 'ozs-medidor-nivel');
  medidor.append(medidorNivel);
  barraVoz.append(iconoVoz, etiquetaVoz, medidor);
  tarjeta.append(barraVoz);
  const avisoNat = el('p', 'ozs-aviso-nat');
  avisoNat.hidden = true;
  avisoNat.setAttribute('role', 'alert');
  tarjeta.append(avisoNat);
  const listaParticipantes = el('ul', 'ozs-lista ozs-participantes');
  tarjeta.append(listaParticipantes);
  const errorMicroEl = el('p', 'ozs-error');
  errorMicroEl.hidden = true;
  errorMicroEl.setAttribute('role', 'alert');
  tarjeta.append(errorMicroEl);

  const acciones = el('div', 'ozs-acciones');
  const btnEntrarCuenta = boton('ozs-btn ozs-btn-principal', 'Entrar con mi cuenta');
  const btnUnirme = boton('ozs-btn ozs-btn-principal', '🎙 Unirme con voz');
  const btnReintentarMicro = boton('ozs-btn ozs-btn-principal', 'Reintentar micrófono');
  const btnEscuchar = boton('ozs-btn ozs-btn-suave ozs-btn-ancho', 'Escuchar sin micrófono');
  const btnSilenciar = boton('ozs-btn ozs-btn-suave', 'Silenciarme');
  btnSilenciar.setAttribute('aria-pressed', 'false');
  const btnActivarMicro = boton('ozs-btn ozs-btn-suave ozs-btn-ancho', '🎙 Activar mi micrófono');
  const btnSonido = boton('ozs-btn ozs-btn-suave ozs-btn-ancho', '🔊 Activar sonido');
  const btnSalirVoz = boton('ozs-btn ozs-btn-peligro-suave', 'Salir de la voz');
  const btnReintentarConexion = boton('ozs-btn ozs-btn-suave ozs-btn-ancho', '↻ Reintentar conexión');
  acciones.append(btnEntrarCuenta, btnUnirme, btnReintentarMicro, btnEscuchar,
    btnSilenciar, btnActivarMicro, btnSonido, btnReintentarConexion, btnSalirVoz);
  tarjeta.append(acciones);
  tarjeta.append(el('p', 'ozs-nota',
    'La voz va directa entre navegadores (WebRTC) y no se graba nada. ' +
    'Tu micrófono solo se activa si pulsas «Unirme con voz».'));
  raiz.append(tarjeta);

  const toast = el('div', 'ozs-toast');
  toast.hidden = true;
  toast.setAttribute('aria-live', 'polite');
  raiz.append(toast);

  const cajaAudios = el('div', 'ozs-audios');
  cajaAudios.setAttribute('aria-hidden', 'true');
  raiz.append(cajaAudios);

  contenedor.append(raiz);

  let toastTemporizador = null;
  function avisar(texto) {
    toast.textContent = texto;
    toast.hidden = false;
    if (toastTemporizador) clearTimeout(toastTemporizador);
    toastTemporizador = setTimeout(() => { toast.hidden = true; }, 4200);
  }

  /* ============================ Pintado ============================ */
  // Listas con filas reutilizadas por id: actualizar en sitio, sin
  // parpadeo ni perder el foco, aunque lleguen datos cada segundo.

  function pintarFilas(lista, filas, datos) {
    const vistos = new Set();
    datos.forEach((d, indice) => {
      vistos.add(d.clave);
      let fila = filas.get(d.clave);
      if (!fila) {
        const li = el('li', 'ozs-persona');
        const avatar = el('span', 'ozs-avatar', '');
        avatar.setAttribute('aria-hidden', 'true');
        const textos = el('span', 'ozs-persona-textos');
        const nombre = el('span', 'ozs-persona-nombre', '');
        const detalle = el('span', 'ozs-persona-detalle', '');
        textos.append(nombre, detalle);
        const estado = el('span', 'ozs-persona-estado', '');
        li.append(avatar, textos, estado);
        fila = { li, avatar, nombre, detalle, estado, firma: '' };
        filas.set(d.clave, fila);
      }
      const firma = [d.nombre, d.detalle, d.estado, d.estadoClase, d.hablando, d.micro, d.yo,
        d.anime || ''].join('|');
      if (fila.firma !== firma) {
        fila.firma = firma;
        // Retrato del mismo personaje anime que lleva en el 3D.
        const defFila = d.yo ? defPropio() : defDePersona(d.id);
        pintarRetrato(fila.avatar, defFila, iniciales(d.nombre));
        const rasgo = rasgoAnime(defFila);
        fila.avatar.title = d.anime
          ? d.nombre + ' · ' + d.anime + (rasgo ? ' — ' + rasgo : '') : d.nombre;
        fila.li.title = fila.avatar.title;
        fila.nombre.textContent = d.nombre + (d.yo ? ' (tú)' : '');
        fila.detalle.textContent = d.detalle;
        fila.estado.textContent = d.estado;
        fila.estado.hidden = !d.estado;
        fila.estado.className = 'ozs-persona-estado' + (d.estadoClase ? ' ozs-pill-' + d.estadoClase : '');
        fila.li.className = 'ozs-persona' + (d.yo ? ' ozs-yo-fila' : '')
          + (d.estadoClase ? ' ozs-estado-' + d.estadoClase : '');
        fila.li.classList.toggle('ozs-hablando', Boolean(d.hablando));
        fila.li.classList.toggle('ozs-micro', Boolean(d.micro));
      }
      const actual = lista.children[indice];
      if (actual !== fila.li) lista.insertBefore(fila.li, actual || null);
    });
    filas.forEach((fila, clave) => {
      if (!vistos.has(clave)) {
        fila.li.remove();
        filas.delete(clave);
      }
    });
  }

  const filasPersonas = new Map();
  const filasParticipantes = new Map();

  // Estado de voz de otra persona con lo que de verdad sabemos: la
  // presencia solo da micro/hablando, así que «silenciado» y «sin micro»
  // remotos se dicen como una sola cosa honesta, y el fallo NAT sale de
  // nuestro peer (falló ICE estando la otra parte en voz).
  function estadoRemoto(p) {
    const peer = S.peers.get(String(p.id));
    const hablando = Boolean(p.hablando || (peer && peer.hablando));
    if (hablando) return { clave: 'hablando', pill: '🔊 Hablando', detalle: 'hablando ahora' };
    if (p.sala !== SALA_REUNIONES) return { clave: '', pill: '', detalle: '' };
    const fallo = S.fallosPeer.get(String(p.id));
    if (enVoz() && fallo && fallo.n > 0 && !(peer && peer.conectado)) {
      return { clave: 'nat', pill: '⚠️ Sin conexión', detalle: 'fallo de conexión de voz (posible NAT)' };
    }
    if (p.micro) return { clave: 'micro', pill: '🎙 Micro', detalle: peer && peer.conectado ? 'en voz · micro activo' : 'en voz · micro activo' };
    if (peer && peer.conectado) {
      return { clave: 'sinmicro', pill: '🔇 Sin micro', detalle: 'en voz · silenciado o sin micro' };
    }
    if (enVoz() && peer) return { clave: 'conectando', pill: '⏳ Conectando', detalle: 'conectando voz…' };
    return { clave: 'sinvoz', pill: 'Sin voz', detalle: 'en la sala · aún sin unirse a la voz' };
  }

  // «Trunks · Open space · corriendo»: personaje, sala y movimiento,
  // para reconocer a cada amigo igual que en su avatar 3D.
  function detallePersona(anime, sala, movimientoEstado, extra) {
    const partes = [];
    if (anime) partes.push(anime);
    partes.push(NOMBRES_SALA[sala] || sala);
    if (movimientoEstado === 'caminando' || movimientoEstado === 'corriendo') {
      partes.push(movimientoEstado);
    }
    if (extra) partes.push(extra);
    return partes.join(' · ');
  }

  function pintarPersonas() {
    if (!S.usuario) return;
    const est = estadoVozLocal();
    const enSala = S.sala === SALA_REUNIONES;
    const datos = [{
      clave: 'yo', id: S.usuario.id, nombre: miNombre(), yo: true,
      anime: defPropio().nombre || '',
      detalle: detallePersona(defPropio().nombre, S.sala, propioMov.estado,
        enSala && est.clave !== 'fuera' ? est.etiqueta.toLowerCase() : ''),
      estado: enSala && est.clave !== 'fuera' ? est.icono + ' ' + est.etiqueta : '',
      estadoClase: enSala ? est.clave : '',
      hablando: S.hablandoLocal, micro: microActivo(),
    }];
    [...S.personas]
      .sort((a, b) => (a.sala === SALA_REUNIONES ? 0 : 1) - (b.sala === SALA_REUNIONES ? 0 : 1)
        || a.nombre.localeCompare(b.nombre, 'es'))
      .forEach((p) => {
        const r = estadoRemoto(p);
        const m = movimiento.get(String(p.id));
        datos.push({
          clave: String(p.id), id: p.id, nombre: p.nombre,
          anime: defDePersona(p.id).nombre || '',
          detalle: detallePersona(defDePersona(p.id).nombre, p.sala,
            m ? m.estado : 'reposo', r.detalle),
          estado: r.pill, estadoClase: r.clave,
          hablando: Boolean(p.hablando), micro: p.micro,
        });
      });
    pintarFilas(listaPersonas, filasPersonas, datos);
    cuentaPersonas.textContent = String(datos.length);
    vacioPersonas.hidden = S.personas.length > 0;
  }

  function pintarBotonCuenta() {
    const u = S.usuario;
    const est = estadoVozLocal();
    // Mi personaje anime (el mismo del avatar 3D), también de invitado.
    pintarRetrato(avatarBtn, defPropio(), iniciales(miNombre()));
    btnCuenta.style.setProperty('--ozs-anime', colorSeguro(defPropio().torso, '#e11d48'));
    textoBtnCuenta.textContent = u ? miNombre() : 'Entrar';
    btnCuenta.classList.toggle('ozs-con-sesion', Boolean(u));
    btnCuenta.classList.toggle('ozs-btn-hablando', est.clave === 'hablando');
    btnCuenta.classList.toggle('ozs-btn-silenciado', est.clave === 'silenciado' || est.clave === 'error-micro');
    // Insignia: cuántos somos (yo incluido) o, en voz, mi estado de micro.
    const enVozVisible = ['hablando', 'micro', 'silenciado', 'escuchando', 'uniendo'].includes(est.clave);
    insigniaBtn.hidden = !u;
    insigniaBtn.textContent = !u ? '' : enVozVisible
      ? est.icono : '👥 ' + (S.personas.length + 1);
    insigniaBtn.className = 'ozs-insignia' + (enVozVisible ? ' ozs-insignia-' + est.clave : '');
    btnCuenta.setAttribute('aria-label', u
      ? 'Tu cuenta: ' + miNombre() + ', ' + (S.personas.length + 1)
        + ' personas conectadas' + (enVozVisible ? ', ' + est.etiqueta.toLowerCase() : '')
        + '. Ver personas conectadas'
      : 'Entrar o crear una cuenta');
    btnCuenta.title = u
      ? miNombre() + (defPropio().nombre ? ' · ' + defPropio().nombre : '')
        + (rasgoAnime(defPropio()) ? ' — ' + rasgoAnime(defPropio()) : '')
        + ' · ' + (NOMBRES_SALA[S.sala] || S.sala)
      : 'Entrar';
  }

  function pintarCuenta() {
    const u = S.usuario;
    pintarBotonCuenta();
    vistaSinSesion.hidden = Boolean(u);
    vistaConSesion.hidden = !u;
    if (u) {
      pintarRetrato(avatarYo, defPropio(), iniciales(miNombre()));
      tarjetaYo.style.setProperty('--ozs-anime', colorSeguro(defPropio().torso, '#e11d48'));
      tarjetaYo.style.setProperty('--ozs-anime-acento', colorSeguro(defPropio().acento, '#facc15'));
      nombreYo.textContent = miNombre()
        + (defPropio().nombre ? ' · ' + defPropio().nombre : '');
      const partes = ['@' + u.usuario];
      if (u.rol) partes.push(u.rol);
      const rasgoPropio = rasgoAnime(defPropio());
      if (rasgoPropio) partes.push('✦ ' + rasgoPropio);
      partes.push('ahora en ' + (NOMBRES_SALA[S.sala] || S.sala));
      detalleYo.textContent = partes.join(' · ');
      pintarPersonas();
    }
    pintarConexion();
  }

  function pintarConexion() {
    const texto = S.errorConexion || '';
    estadoConexion.hidden = !texto;
    if (estadoConexion.textContent !== texto) estadoConexion.textContent = texto;
    puntoBtn.classList.toggle('ozs-punto-error', Boolean(texto));
  }

  function pintarModoCuenta() {
    const registro = S.modoCuenta === 'registro';
    tabEntrar.classList.toggle('ozs-pestana-activa', !registro);
    tabRegistro.classList.toggle('ozs-pestana-activa', registro);
    tabEntrar.setAttribute('aria-selected', String(!registro));
    tabRegistro.setAttribute('aria-selected', String(registro));
    campoNombre.hidden = !registro;
    btnEnviarCuenta.textContent = registro ? 'Crear cuenta y entrar' : 'Entrar';
    inputContrasena.autocomplete = registro ? 'new-password' : 'current-password';
    mostrarErrorForm(S.mensajeCuenta);
  }

  function mostrarErrorForm(texto) {
    errorForm.hidden = !texto;
    if (errorForm.textContent !== (texto || '')) errorForm.textContent = texto || '';
  }

  function abrirPanel(abrir) {
    S.panelAbierto = abrir;
    panel.hidden = !abrir;
    btnCuenta.setAttribute('aria-expanded', String(abrir));
    if (abrir) {
      pintarCuenta();
      if (!S.usuario) inputUsuario.focus({ preventScroll: true });
    }
  }

  function pintarReuniones() {
    const enSala = S.sala === SALA_REUNIONES;
    tarjeta.hidden = !enSala;
    pintarBotonCuenta();
    if (!enSala) return;

    const enReuniones = S.personas.filter((p) => p.sala === SALA_REUNIONES);
    const est = estadoVozLocal();
    const datos = [];
    if (S.usuario) {
      datos.push({
        clave: 'yo', id: S.usuario.id, nombre: miNombre(), yo: true,
        anime: defPropio().nombre || '',
        detalle: (defPropio().nombre ? defPropio().nombre + ' · ' : '')
          + (est.clave === 'fuera' ? 'en la sala · sin unirte a la voz' : 'en la sala de reuniones'),
        estado: est.clave === 'fuera' ? 'Sin voz' : est.icono + ' ' + est.etiqueta,
        estadoClase: est.clave,
        hablando: S.hablandoLocal, micro: microActivo(),
      });
    }
    let hayNat = false;
    enReuniones.forEach((p) => {
      const peer = S.peers.get(String(p.id));
      const r = estadoRemoto(p);
      if (r.clave === 'nat') hayNat = true;
      datos.push({
        clave: String(p.id), id: p.id, nombre: p.nombre,
        anime: defDePersona(p.id).nombre || '',
        detalle: (defDePersona(p.id).nombre ? defDePersona(p.id).nombre + ' · ' : '') + r.detalle,
        estado: r.pill, estadoClase: r.clave,
        hablando: p.hablando || Boolean(peer && peer.hablando), micro: p.micro,
      });
    });
    pintarFilas(listaParticipantes, filasParticipantes, datos);
    listaParticipantes.hidden = datos.length === 0;

    // El chip cuenta gente (la barra ya dice mi estado de voz).
    const chip = '👥 ' + (enReuniones.length + 1) + ' en la sala';
    if (chipVoz.textContent !== chip) chipVoz.textContent = chip;
    chipVoz.className = 'ozs-chip ozs-chip-' + est.clave;

    // Barra de estado + medidor (el nivel lo mueve vigilarNiveles).
    barraVoz.className = 'ozs-barra-voz ozs-barra-' + est.clave;
    if (iconoVoz.textContent !== est.icono) iconoVoz.textContent = est.icono;
    const etiqueta = est.clave === 'micro' ? 'Micro activo · te oyen si hablas'
      : est.clave === 'hablando' ? 'Hablando · te están oyendo'
      : est.clave === 'silenciado' ? 'Silenciado · no te oyen'
      : est.clave === 'escuchando' ? 'Escuchando · sin micrófono'
      : est.clave === 'error-micro' ? 'Sin micrófono disponible'
      : est.clave === 'uniendo' ? 'Uniéndome a la voz…'
      : est.etiqueta;
    if (etiquetaVoz.textContent !== etiqueta) etiquetaVoz.textContent = etiqueta;
    medidor.hidden = !(S.voz === 'dentro' && !S.silenciado);
    if (medidor.hidden) medidorNivel.style.transform = 'scaleX(0)';

    avisoNat.hidden = !hayNat;
    if (hayNat) {
      const textoNat = '⚠️ No se pudo conectar la voz con alguien de la sala '
        + '(suele ser la red/NAT o un cortafuegos: la voz va directa entre '
        + 'navegadores y no hay servidor que la relayee). Se reintenta solo; '
        + 'si sigue, prueba otra red o los datos móviles.';
      if (avisoNat.textContent !== textoNat) avisoNat.textContent = textoNat;
    }

    let texto;
    if (!S.usuario) {
      texto = 'Estás en la sala de reuniones. Para hablar con quien esté aquí, entra con tu cuenta.';
    } else if (S.voz === 'uniendo') texto = 'Pidiendo permiso del micrófono y conectando…';
    else if (S.voz === 'dentro') {
      texto = enReuniones.length
        ? 'Habla con normalidad: el anillo verde y la pill marcan quién habla, también sobre el avatar.'
        : 'Cuando alguien entre y se una, lo oirás aquí.';
    } else if (S.voz === 'escuchando') {
      texto = 'Estás escuchando la sala sin micrófono. Actívalo cuando quieras hablar.';
    } else if (S.voz === 'error-micro') {
      texto = 'No se pudo usar tu micrófono. Puedes reintentarlo o entrar solo a escuchar.';
    } else {
      texto = enReuniones.length
        ? 'Hay ' + enReuniones.length + (enReuniones.length === 1 ? ' persona' : ' personas') +
          ' en la sala. Únete para hablar por voz.'
        : 'No hay nadie más en la sala. Únete con voz y quien entre podrá hablar contigo.';
    }
    if (textoTarjeta.textContent !== texto) textoTarjeta.textContent = texto;

    errorMicroEl.hidden = S.voz !== 'error-micro' || !S.errorMicro;
    if (errorMicroEl.textContent !== S.errorMicro) errorMicroEl.textContent = S.errorMicro;

    btnEntrarCuenta.hidden = Boolean(S.usuario);
    btnUnirme.hidden = !S.usuario || S.voz !== 'fuera';
    btnUnirme.disabled = S.voz === 'uniendo';
    btnReintentarMicro.hidden = S.voz !== 'error-micro';
    btnEscuchar.hidden = S.voz !== 'error-micro';
    btnSilenciar.hidden = S.voz !== 'dentro';
    btnSilenciar.textContent = S.silenciado ? '🎙 Activar micrófono' : '🔇 Silenciarme';
    btnSilenciar.setAttribute('aria-pressed', String(S.silenciado));
    btnSilenciar.classList.toggle('ozs-btn-silenciado', S.silenciado);
    btnActivarMicro.hidden = S.voz !== 'escuchando';
    btnSonido.hidden = !enVoz() || !S.sonidoBloqueado;
    btnReintentarConexion.hidden = !hayNat;
    btnSalirVoz.hidden = !enVoz() && S.voz !== 'uniendo';
  }

  function pintarTodo() {
    pintarCuenta();
    pintarReuniones();
  }

  /* ============================ Posición y sala ============================ */

  function leerPosicion() {
    let info;
    try { info = oficina.info() || {}; } catch { return; }
    const pos = Array.isArray(info.pos) ? info.pos : [0, 0];
    const x = Number(pos[0]);
    const z = Number(pos[1]);
    if (Number.isFinite(x)) S.pos[0] = x;
    if (Number.isFinite(z)) S.pos[1] = z;
    if (Number.isFinite(Number(info.yaw))) S.yaw = Number(info.yaw);
    // Mi velocidad/estado para el gesto del avatar propio: suavizada
    // para que caminar/correr no parpadee entre lecturas.
    const ahoraMov = Date.now();
    if (propioMov.x != null && ahoraMov > propioMov.t) {
      const dtMov = (ahoraMov - propioMov.t) / 1000;
      if (dtMov >= 0.08 && dtMov <= 2) {
        const salto = Math.hypot(S.pos[0] - propioMov.x, S.pos[1] - propioMov.z);
        const rapidez = salto > 3 ? 0 : salto / dtMov; // teletransporte ≠ correr
        propioMov.velocidad += (Math.min(rapidez, 7) - propioMov.velocidad) * 0.45;
        const estadoNuevo = estadoDeVelocidad(propioMov.velocidad, propioMov.estado);
        if (estadoNuevo !== propioMov.estado) {
          propioMov.estado = estadoNuevo;
          fijarNombrePropio();
          if (S.panelAbierto) pintarPersonas();
        }
        // En las pantallas de mis amigos también quiero ir suave: si me
        // muevo, anuncio mi posición sin esperar al ciclo de 1 s (con el
        // freno de enviarPresenciaPronto, máx. ~2,5 envíos/s andando).
        if (S.usuario && propioMov.velocidad > 0.55) enviarPresenciaPronto();
      }
    }
    propioMov.x = S.pos[0]; propioMov.z = S.pos[1]; propioMov.t = ahoraMov;
    const sala = calcularSala(S.pos[0], S.pos[1]);
    if (sala !== S.sala) {
      const anterior = S.sala;
      S.sala = sala;
      if (anterior === SALA_REUNIONES && (enVoz() || S.voz === 'uniendo' || S.voz === 'error-micro')) {
        salirDeVoz('Has salido de la sala de reuniones: voz cerrada.');
      }
      if (S.usuario) {
        enviarPresenciaPronto();
        if (S.panelAbierto) pintarCuenta();
      }
      pintarReuniones();
    }
  }

  /* ============================ Presencia ============================ */

  async function enviarPresencia() {
    if (!S.usuario || S.destruido) return;
    S.ultimoEnvioPresencia = Date.now();
    await api('/api/presencia', {
      metodo: 'POST',
      timeoutMs: 5000,
      cuerpo: {
        x: S.pos[0],
        z: S.pos[1],
        yaw: S.yaw,
        sala: S.sala,
        nombre: miNombre(),
        micro: microActivo(),
        hablando: Boolean(S.hablandoLocal && microActivo()),
      },
    });
  }

  // Cambios de sala/micro/hablando se anuncian enseguida (con freno) para
  // que el indicador sobre el avatar no espere al ciclo de 1 s.
  function enviarPresenciaPronto() {
    if (!S.usuario || S.destruido) return;
    const desdeUltimo = Date.now() - S.ultimoEnvioPresencia;
    if (desdeUltimo >= 400) {
      enviarPresencia().catch(() => { /* el ciclo de 1 s reintenta */ });
    } else if (!S.envioPresenciaPendiente) {
      S.envioPresenciaPendiente = setTimeout(() => {
        S.envioPresenciaPendiente = null;
        enviarPresencia().catch(() => { /* el ciclo de 1 s reintenta */ });
      }, 400 - desdeUltimo);
    }
  }

  async function recogerPersonas() {
    const datos = await api('/api/presencia', { timeoutMs: 5000 });
    const lista = Array.isArray(datos.personas) ? datos.personas : [];
    const miId = S.usuario ? S.usuario.id : null;
    S.personas = lista
      .map(normalizarPersona)
      .filter((p) => p && String(p.id) !== String(miId));
    // Muestras para la predicción suave; quien ya no está, fuera.
    const ahoraMuestra = Date.now();
    const vistosMov = new Set();
    S.personas.forEach((p) => {
      vistosMov.add(String(p.id));
      registrarMuestra(p, ahoraMuestra);
    });
    movimiento.forEach((m, clave) => {
      if (!vistosMov.has(clave)) movimiento.delete(clave);
    });
    empujarPersonas3D();
    if (S.panelAbierto) pintarPersonas();
    pintarReuniones();
    if (enVoz()) sincronizarPeers();
  }

  function sesionCaducada() {
    if (!S.usuario) return;
    salirDeVoz('');
    S.generacionSesion++;
    S.usuario = null;
    notificarSesion();
    S.personas = [];
    movimiento.clear();
    S.errorConexion = '';
    S.mensajeCuenta = 'Tu sesión ha caducado. Vuelve a entrar para que te vean y usar la voz.';
    fijarNombrePropio();
    if (typeof oficina.actualizarPersonas === 'function') {
      try { oficina.actualizarPersonas([], null); } catch { /* otro frente */ }
    }
    pintarModoCuenta();
    pintarTodo();
    avisar('Tu sesión ha caducado. Puedes seguir viendo la oficina.');
  }

  async function buclePresencia(generacion) {
    while (!S.destruido && S.usuario && generacion === S.generacionSesion) {
      const inicio = Date.now();
      leerPosicion();
      const resultados = await Promise.allSettled([enviarPresencia(), recogerPersonas()]);
      if (generacion !== S.generacionSesion || !S.usuario) return;
      const fallo = resultados.find((r) => r.status === 'rejected');
      if (fallo && fallo.reason && fallo.reason.estado === 401) {
        sesionCaducada();
        return;
      }
      const error = fallo ? 'Sin conexión con la oficina social; reintentando…' : '';
      if (error !== S.errorConexion) {
        S.errorConexion = error;
        pintarConexion();
      }
      const resto = 1000 - (Date.now() - inicio);
      if (resto > 0) await esperar(resto);
    }
  }

  /* ============================ Cuenta ============================ */

  function fijarUsuario(usuario) {
    S.usuario = usuario;
    notificarSesion();
    S.errorConexion = '';
    fijarNombrePropio();
    pintarTodo();
    if (usuario) {
      const generacion = ++S.generacionSesion;
      buclePresencia(generacion);
    }
  }

  async function comprobarSesion() {
    S.comprobandoSesion = true;
    try {
      const datos = await api('/api/cuentas');
      const usuario = normalizarUsuario(datos.usuario);
      if (usuario) fijarUsuario(usuario);
      else {
        S.usuario = null;
        notificarSesion();
        fijarNombrePropio();
        pintarTodo();
      }
    } catch {
      notificarSesion('No se pudo comprobar la sesión. Comprueba la conexión e inténtalo de nuevo.');
      S.mensajeCuenta = 'No se pudo comprobar tu sesión. Puedes intentar entrar igualmente.';
      pintarModoCuenta();
      pintarTodo();
    } finally {
      S.comprobandoSesion = false;
    }
  }

  async function enviarCuenta(evento) {
    evento.preventDefault();
    const usuario = inputUsuario.value.trim();
    const contrasena = inputContrasena.value;
    const nombre = inputNombre.value.trim();
    if (!usuario) { mostrarErrorForm('Escribe un usuario.'); inputUsuario.focus(); return; }
    if (!contrasena) { mostrarErrorForm('Escribe tu contraseña.'); inputContrasena.focus(); return; }
    const registro = S.modoCuenta === 'registro';
    btnEnviarCuenta.disabled = true;
    btnEnviarCuenta.textContent = registro ? 'Creando tu cuenta…' : 'Entrando…';
    mostrarErrorForm('');
    try {
      const datos = await api('/api/cuentas', {
        metodo: 'POST',
        cuerpo: {
          accion: registro ? 'registro' : 'login',
          usuario,
          contrasena,
          nombre: registro ? nombre : undefined,
        },
      });
      let cuenta = normalizarUsuario(datos.usuario || datos);
      if (!cuenta) {
        const sesion = await api('/api/cuentas');
        cuenta = normalizarUsuario(sesion.usuario);
      }
      if (!cuenta) throw new Error('La cuenta se creó pero no se pudo iniciar la sesión. Prueba a entrar.');
      inputContrasena.value = '';
      S.mensajeCuenta = '';
      fijarUsuario(cuenta);
      abrirPanel(false);
      avisar('Hola, ' + miNombre() + '. Ya te ven en la oficina.');
      pintarReuniones();
    } catch (error) {
      mostrarErrorForm(error && error.message ? error.message : 'No se pudo entrar. Inténtalo otra vez.');
    } finally {
      btnEnviarCuenta.disabled = false;
      pintarModoCuenta();
    }
  }

  async function salirCuenta() {
    btnSalirCuenta.disabled = true;
    salirDeVoz('');
    S.generacionSesion++;
    try {
      await api('/api/cuentas', { metodo: 'POST', cuerpo: { accion: 'logout' } });
    } catch { /* salimos en local aunque la red falle */ }
    S.usuario = null;
    notificarSesion();
    S.personas = [];
    movimiento.clear();
    S.errorConexion = '';
    S.mensajeCuenta = '';
    fijarNombrePropio();
    if (typeof oficina.actualizarPersonas === 'function') {
      try { oficina.actualizarPersonas([], null); } catch { /* otro frente */ }
    }
    btnSalirCuenta.disabled = false;
    pintarModoCuenta();
    pintarTodo();
    avisar('Has salido. Puedes seguir viendo la oficina como invitado.');
  }

  function notificarSesion(error = '') {
    window.dispatchEvent(new CustomEvent('oficina:sesion-cambiada', {
      detail: { usuario: S.usuario, error },
    }));
  }

  /* ============================ Voz (WebRTC) ============================ */

  async function enviarSenal(para, tipo, payload, { keepalive = false } = {}) {
    if (!S.usuario) return;
    await api('/api/senales', {
      metodo: 'POST',
      timeoutMs: 5000,
      keepalive,
      cuerpo: { para, tipo, payload },
    });
  }

  function nivelDe(analizador, datos) {
    if (!analizador) return 0;
    analizador.getByteTimeDomainData(datos);
    let suma = 0;
    for (let i = 0; i < datos.length; i++) {
      const v = (datos[i] - 128) / 128;
      suma += v * v;
    }
    return Math.sqrt(suma / datos.length);
  }

  function prepararAnalizadorLocal() {
    if (!S.contextoAudio || !S.stream) return;
    try {
      S.fuenteLocal = S.contextoAudio.createMediaStreamSource(S.stream);
      S.analizadorLocal = S.contextoAudio.createAnalyser();
      S.analizadorLocal.fftSize = 512;
      S.fuenteLocal.connect(S.analizadorLocal);
    } catch { S.analizadorLocal = null; }
  }

  function prepararAnalizadorRemoto(peer, stream) {
    if (!S.contextoAudio || peer.analizador) return;
    try {
      peer.fuente = S.contextoAudio.createMediaStreamSource(stream);
      peer.analizador = S.contextoAudio.createAnalyser();
      peer.analizador.fftSize = 512;
      peer.fuente.connect(peer.analizador);
    } catch { peer.analizador = null; }
  }

  // Indicador de quién habla: nivel local (AnalyserNode) para mi presencia
  // y nivel remoto para el anillo en la lista de participantes.
  const datosNivel = new Uint8Array(512);
  let ultimoHablaLocal = 0;
  function vigilarNiveles() {
    if (!enVoz()) return;
    let hablando = false;
    if (microActivo() && S.analizadorLocal) {
      const nivelCrudo = nivelDe(S.analizadorLocal, datosNivel);
      S.nivelLocal += (nivelCrudo - S.nivelLocal) * 0.5; // medidor sin tembleque
      if (nivelCrudo > 0.045) ultimoHablaLocal = Date.now();
      hablando = Date.now() - ultimoHablaLocal < 350;
    }
    // Medidor en vivo: se ve que el micro capta aunque no llegues al
    // umbral de «hablando». Solo transform, sin repintar la tarjeta.
    if (!medidor.hidden) {
      const escala = Math.min(1, S.nivelLocal * 4.5);
      medidorNivel.style.transform = 'scaleX(' + escala.toFixed(3) + ')';
      medidor.classList.toggle('ozs-medidor-hablando', hablando);
    }
    if (hablando !== S.hablandoLocal) {
      S.hablandoLocal = hablando;
      enviarPresenciaPronto();
      fijarNombrePropio();
      pintarReuniones();
      if (S.panelAbierto) pintarPersonas();
    }
    let cambioRemoto = false;
    S.peers.forEach((peer) => {
      let habla = false;
      if (peer.analizador) {
        const nivel = nivelDe(peer.analizador, datosNivel);
        // Nivel suavizado continuo: el anillo/boca del avatar puede
        // pulsar con la voz real, no solo encenderse y apagarse.
        peer.nivel = (peer.nivel || 0) + (nivel - (peer.nivel || 0)) * 0.5;
        if (nivel > 0.045) peer.ultimoHabla = Date.now();
        habla = Date.now() - (peer.ultimoHabla || 0) < 350;
      } else {
        peer.nivel = 0;
      }
      if (habla !== peer.hablando) {
        peer.hablando = habla;
        cambioRemoto = true;
      }
    });
    if (cambioRemoto) { pintarReuniones(); empujarPersonas3D(); }
  }
  const temporizadorNiveles = setInterval(vigilarNiveles, 150);

  // Fallo ICE/conexión con la otra parte en voz: casi siempre NAT o
  // cortafuegos (solo hay STUN, sin TURN). Se cuenta, se muestra y se
  // reintenta con espera creciente en vez de martillar cada segundo.
  function registrarFalloPeer(id) {
    const clave = String(id);
    const previo = S.fallosPeer.get(clave) || { n: 0 };
    const n = previo.n + 1;
    const espera = Math.min(30000, 5000 * Math.pow(2, n - 1));
    S.fallosPeer.set(clave, { n, ultimo: Date.now(), proximo: Date.now() + espera });
  }

  function cerrarPeer(id) {
    const peer = S.peers.get(String(id));
    if (!peer) return;
    S.peers.delete(String(id));
    if (peer.temporizadorDesconexion) clearTimeout(peer.temporizadorDesconexion);
    try { peer.fuente && peer.fuente.disconnect(); } catch { /* ya cerrado */ }
    try { peer.pc.close(); } catch { /* ya cerrado */ }
    peer.audio.srcObject = null;
    peer.audio.remove();
  }

  async function hacerOferta(peer) {
    const pc = peer.pc;
    if (peer.haciendoOferta || pc.signalingState !== 'stable' || !enVoz()) return;
    peer.haciendoOferta = true;
    peer.ultimoIntento = Date.now();
    try {
      const oferta = await pc.createOffer();
      if (pc.signalingState !== 'stable' || !enVoz()) return;
      await pc.setLocalDescription(oferta);
      await enviarSenal(peer.id, 'oferta', { descripcion: pc.localDescription });
    } catch { /* el reintento de sincronizarPeers lo vuelve a intentar */ }
    finally { peer.haciendoOferta = false; }
  }

  function crearPeer(id) {
    const existente = S.peers.get(String(id));
    if (existente) return existente;
    const pc = new RTCPeerConnection(STUN);
    const audio = document.createElement('audio');
    audio.autoplay = true;
    audio.playsInline = true;
    cajaAudios.append(audio);
    const peer = {
      id, pc, audio,
      colaIce: [], tieneRemoto: false, haciendoOferta: false,
      conectado: false, hablando: false, ultimoHabla: 0,
      ultimoIntento: 0, creadoEn: Date.now(), recibioSenal: false,
      analizador: null, fuente: null,
      temporizadorDesconexion: null,
    };
    S.peers.set(String(id), peer);

    if (S.stream) {
      S.stream.getTracks().forEach((track) => pc.addTrack(track, S.stream));
    } else {
      // Solo escuchar: pedimos audio sin enviar el nuestro.
      try { pc.addTransceiver('audio', { direction: 'recvonly' }); } catch { /* navegador viejo */ }
    }

    pc.ontrack = (evento) => {
      const stream = evento.streams && evento.streams[0];
      if (!stream) return;
      if (audio.srcObject !== stream) audio.srcObject = stream;
      prepararAnalizadorRemoto(peer, stream);
      audio.play().then(() => {
        if (S.sonidoBloqueado) { S.sonidoBloqueado = false; pintarReuniones(); }
      }).catch(() => {
        S.sonidoBloqueado = true;
        pintarReuniones();
      });
    };
    pc.onicecandidate = (evento) => {
      if (!evento.candidate || !enVoz()) return;
      const candidato = typeof evento.candidate.toJSON === 'function'
        ? evento.candidate.toJSON() : evento.candidate;
      enviarSenal(id, 'ice', { candidato }).catch(() => { /* ICE puede perderse uno */ });
    };
    pc.onnegotiationneeded = () => {
      if (S.usuario && esMenor(S.usuario.id, id)) hacerOferta(peer);
    };
    pc.onconnectionstatechange = () => {
      const estado = pc.connectionState;
      peer.conectado = estado === 'connected';
      if (estado === 'connected') S.fallosPeer.delete(String(id));
      if (estado === 'failed') {
        registrarFalloPeer(id);
        cerrarPeer(id);
        pintarReuniones();
        if (enVoz()) sincronizarPeers(); // respeta la espera del fallo
        return;
      }
      if (estado === 'closed') {
        cerrarPeer(id);
        if (enVoz()) sincronizarPeers();
      } else if (estado === 'disconnected') {
        if (peer.temporizadorDesconexion) clearTimeout(peer.temporizadorDesconexion);
        peer.temporizadorDesconexion = setTimeout(() => {
          if (pc.connectionState === 'disconnected') {
            registrarFalloPeer(id);
            cerrarPeer(id);
            pintarReuniones();
            if (enVoz()) sincronizarPeers();
          }
        }, 6000);
      }
      pintarReuniones();
    };
    return peer;
  }

  // Malla solo con personas en reuniones. El de id menor ofrece; si la otra
  // persona aún no se ha unido a la voz, la oferta se repite cada pocos
  // segundos para enganchar cuando entre.
  function sincronizarPeers() {
    if (!enVoz() || !S.usuario) return;
    const deseadas = S.personas.filter((p) => p.sala === SALA_REUNIONES);
    const idsDeseados = new Set(deseadas.map((p) => String(p.id)));
    [...S.peers.keys()].forEach((id) => {
      if (!idsDeseados.has(id)) cerrarPeer(id);
    });
    deseadas.forEach((p) => {
      const fallo = S.fallosPeer.get(String(p.id));
      if (fallo && !S.peers.has(String(p.id)) && Date.now() < fallo.proximo) return;
      const peer = crearPeer(p.id);
      if (!esMenor(S.usuario.id, p.id)) return;
      const sinRespuesta = !peer.tieneRemoto && !peer.conectado
        && Date.now() - peer.ultimoIntento > 4500;
      if (peer.pc.signalingState === 'stable' && !peer.conectado
        && (peer.ultimoIntento === 0 || sinRespuesta)) {
        hacerOferta(peer);
      } else if (sinRespuesta && peer.pc.signalingState === 'have-local-offer') {
        peer.ultimoIntento = Date.now();
        peer.pc.setLocalDescription({ type: 'rollback' })
          .then(() => hacerOferta(peer))
          .catch(() => { cerrarPeer(p.id); sincronizarPeers(); });
      }
    });
  }

  async function aplicarIceEncolados(peer) {
    const cola = peer.colaIce.splice(0);
    for (const candidato of cola) {
      try { await peer.pc.addIceCandidate(candidato); } catch { /* candidato caduco */ }
    }
  }

  async function recibirSenal(senal) {
    if (!senal || !S.usuario || !enVoz()) return;
    const de = senal.de ?? senal.de_id ?? senal.remitente ?? senal.desde_id ?? senal.usuario_id;
    if (de == null || String(de) === String(S.usuario.id)) return;
    const tipo = String(senal.tipo || '').toLowerCase();
    const payload = comoObjeto(senal.payload);
    const peerPrevio = S.peers.get(String(de));
    if (peerPrevio) peerPrevio.recibioSenal = true;

    if (tipo === 'salir') {
      cerrarPeer(de);
      pintarReuniones();
      return;
    }
    if (tipo === 'oferta') {
      const descripcion = payload.descripcion || payload.sdp || payload;
      if (!descripcion || !descripcion.type) return;
      const peer = crearPeer(de);
      const pc = peer.pc;
      try {
        if (pc.signalingState === 'have-local-offer') {
          // Glare: mi oferta manda si soy el de id menor; si no, cedo.
          if (esMenor(S.usuario.id, de)) return;
          await pc.setLocalDescription({ type: 'rollback' });
        }
        await pc.setRemoteDescription(descripcion);
        peer.tieneRemoto = true;
        await aplicarIceEncolados(peer);
        const respuesta = await pc.createAnswer();
        await pc.setLocalDescription(respuesta);
        await enviarSenal(de, 'respuesta', { descripcion: pc.localDescription });
      } catch { /* señal caduca o incompatible; la otra parte reintenta */ }
      return;
    }
    if (tipo === 'respuesta') {
      const peer = S.peers.get(String(de));
      const descripcion = payload.descripcion || payload.sdp || payload;
      if (!peer || !descripcion || !descripcion.type) return;
      if (peer.pc.signalingState !== 'have-local-offer') return;
      try {
        await peer.pc.setRemoteDescription(descripcion);
        peer.tieneRemoto = true;
        await aplicarIceEncolados(peer);
      } catch { /* respuesta caduca */ }
      return;
    }
    if (tipo === 'ice') {
      const candidato = payload.candidato || payload.candidate || payload;
      if (!candidato || !candidato.candidate) return;
      const peer = crearPeer(de);
      if (peer.tieneRemoto) {
        try { await peer.pc.addIceCandidate(candidato); } catch { /* caduco */ }
      } else {
        peer.colaIce.push(candidato);
      }
    }
  }

  async function bucleSenales(generacion) {
    while (!S.destruido && enVoz() && generacion === S.generacionVoz) {
      const inicio = Date.now();
      try {
        const datos = await api('/api/senales?desde=' + encodeURIComponent(S.cursorSenales),
          { timeoutMs: 5000 });
        if (generacion !== S.generacionVoz || !enVoz()) return;
        const senales = Array.isArray(datos.senales) ? datos.senales : [];
        for (const senal of senales) await recibirSenal(senal);
        if (Number.isFinite(Number(datos.ultimo))) S.cursorSenales = Number(datos.ultimo);
        else if (senales.length && senales[senales.length - 1].id != null) {
          S.cursorSenales = senales[senales.length - 1].id;
        }
      } catch (error) {
        if (error && error.estado === 401) { sesionCaducada(); return; }
        // Sin señalización un momento: se reintenta en el siguiente ciclo.
      }
      const resto = 700 - (Date.now() - inicio);
      if (resto > 0) await esperar(resto);
    }
  }

  function mensajeErrorMicro(error) {
    if (!window.isSecureContext) {
      return 'El micrófono necesita una conexión segura (HTTPS). Puedes entrar solo a escuchar.';
    }
    const nombre = error && error.name;
    if (nombre === 'NotAllowedError' || nombre === 'SecurityError') {
      return 'Has denegado el permiso del micrófono. Actívalo en los ajustes del navegador ' +
        'para esta web y reinténtalo, o entra solo a escuchar.';
    }
    if (nombre === 'NotFoundError' || nombre === 'OverconstrainedError') {
      return 'No se encontró ningún micrófono en este dispositivo. Puedes entrar solo a escuchar.';
    }
    if (nombre === 'NotReadableError' || nombre === 'AbortError') {
      return 'El micrófono está ocupado por otra aplicación o no responde. Ciérrala y reinténtalo, ' +
        'o entra solo a escuchar.';
    }
    return 'No se pudo activar el micrófono. Reinténtalo o entra solo a escuchar.';
  }

  async function unirseAVoz({ conMicro }) {
    if (!S.usuario || S.sala !== SALA_REUNIONES) return;
    if (S.voz === 'uniendo' || S.voz === 'dentro') return;
    // Activar el micro estando en modo escucha: se rehace la malla con
    // pista local (salir + entrar), más fiable que renegociar a medias.
    if (S.voz === 'escuchando' && conMicro) salirDeVoz('');
    const generacion = ++S.generacionVoz;
    S.voz = 'uniendo';
    S.errorMicro = '';
    fijarNombrePropio();
    pintarReuniones();

    // Contexto de audio dentro del gesto del usuario, para niveles y
    // para que el audio remoto no lo bloquee el navegador.
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC && !S.contextoAudio) S.contextoAudio = new AC();
      if (S.contextoAudio && S.contextoAudio.state === 'suspended') {
        await S.contextoAudio.resume();
      }
    } catch { /* sin analizadores; la voz sigue funcionando */ }

    let stream = null;
    if (conMicro) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        S.voz = 'error-micro';
        S.errorMicro = mensajeErrorMicro(null);
        fijarNombrePropio();
        pintarReuniones();
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
      } catch (error) {
        if (generacion !== S.generacionVoz) return;
        S.voz = 'error-micro';
        S.errorMicro = mensajeErrorMicro(error);
        fijarNombrePropio();
        pintarReuniones();
        return;
      }
    }

    // Mientras pedíamos permiso pudo salir de la sala o cerrar sesión.
    if (generacion !== S.generacionVoz || !S.usuario || S.sala !== SALA_REUNIONES) {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (S.voz === 'uniendo') { S.voz = 'fuera'; pintarReuniones(); }
      return;
    }

    // Poner el cursor de señales al día descartando lo viejo, para no
    // responder ofertas de sesiones anteriores.
    try {
      const datos = await api('/api/senales?desde=' + encodeURIComponent(S.cursorSenales),
        { timeoutMs: 5000 });
      if (Number.isFinite(Number(datos.ultimo))) S.cursorSenales = Number(datos.ultimo);
    } catch { /* el bucle de señales lo reintenta */ }
    if (generacion !== S.generacionVoz || !S.usuario || S.sala !== SALA_REUNIONES) {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (S.voz === 'uniendo') { S.voz = 'fuera'; pintarReuniones(); }
      return;
    }

    S.stream = stream;
    S.silenciado = false;
    S.hablandoLocal = false;
    S.sonidoBloqueado = false;
    S.voz = conMicro ? 'dentro' : 'escuchando';
    prepararAnalizadorLocal();
    fijarNombrePropio();
    pintarReuniones();
    enviarPresenciaPronto();
    bucleSenales(generacion);
    sincronizarPeers();
    avisar(conMicro
      ? 'Estás en la voz de la sala de reuniones.'
      : 'Estás escuchando la sala de reuniones sin micrófono.');
  }

  function salirDeVoz(motivo) {
    const estaba = enVoz() || S.voz === 'uniendo' || S.voz === 'error-micro';
    if (!estaba) return;
    S.generacionVoz++;
    const destinatarios = new Set([
      ...[...S.peers.values()].map((p) => p.id),
      ...S.personas.filter((p) => p.sala === SALA_REUNIONES).map((p) => p.id),
    ]);
    if (enVoz()) {
      destinatarios.forEach((id) => {
        enviarSenal(id, 'salir', {}, { keepalive: true }).catch(() => { /* ya nos vamos */ });
      });
    }
    [...S.peers.keys()].forEach(cerrarPeer);
    if (S.stream) {
      S.stream.getTracks().forEach((t) => t.stop());
      S.stream = null;
    }
    try { S.fuenteLocal && S.fuenteLocal.disconnect(); } catch { /* ya cerrado */ }
    S.fuenteLocal = null;
    S.analizadorLocal = null;
    if (S.contextoAudio) {
      S.contextoAudio.close().catch(() => { /* ya cerrado */ });
      S.contextoAudio = null;
    }
    S.voz = 'fuera';
    S.silenciado = false;
    S.hablandoLocal = false;
    S.errorMicro = '';
    S.sonidoBloqueado = false;
    S.fallosPeer.clear();
    fijarNombrePropio();
    pintarReuniones();
    enviarPresenciaPronto();
    if (motivo) avisar(motivo);
  }

  function alternarSilencio() {
    if (S.voz !== 'dentro' || !S.stream) return;
    S.silenciado = !S.silenciado;
    S.stream.getAudioTracks().forEach((t) => { t.enabled = !S.silenciado; });
    if (S.silenciado) S.hablandoLocal = false;
    fijarNombrePropio();
    pintarReuniones();
    if (S.panelAbierto) pintarPersonas();
    enviarPresenciaPronto();
  }

  /* ============================ Eventos ============================ */

  btnCuenta.addEventListener('click', () => abrirPanel(!S.panelAbierto));
  btnCerrarPanel.addEventListener('click', () => abrirPanel(false));
  tabEntrar.addEventListener('click', () => { S.modoCuenta = 'login'; pintarModoCuenta(); });
  tabRegistro.addEventListener('click', () => { S.modoCuenta = 'registro'; pintarModoCuenta(); });
  form.addEventListener('submit', enviarCuenta);
  btnSalirCuenta.addEventListener('click', salirCuenta);
  btnEntrarCuenta.addEventListener('click', () => abrirPanel(true));
  btnUnirme.addEventListener('click', () => unirseAVoz({ conMicro: true }));
  btnReintentarMicro.addEventListener('click', () => unirseAVoz({ conMicro: true }));
  btnEscuchar.addEventListener('click', () => unirseAVoz({ conMicro: false }));
  btnActivarMicro.addEventListener('click', () => unirseAVoz({ conMicro: true }));
  btnSilenciar.addEventListener('click', alternarSilencio);
  btnReintentarConexion.addEventListener('click', () => {
    // Reintento manual: fuera esperas y peers a medias, malla de nuevo.
    [...S.fallosPeer.keys()].forEach((id) => cerrarPeer(id));
    S.fallosPeer.clear();
    pintarReuniones();
    sincronizarPeers();
    avisar('Reintentando la conexión de voz…');
  });
  btnSalirVoz.addEventListener('click', () => salirDeVoz('Has salido de la voz de la sala.'));
  btnSonido.addEventListener('click', () => {
    if (S.contextoAudio && S.contextoAudio.state === 'suspended') {
      S.contextoAudio.resume().catch(() => { /* sin gesto válido */ });
    }
    let alguno = false;
    S.peers.forEach((peer) => {
      peer.audio.play().then(() => {
        S.sonidoBloqueado = false;
        pintarReuniones();
      }).catch(() => { /* sigue bloqueado */ });
      alguno = true;
    });
    if (!alguno) { S.sonidoBloqueado = false; pintarReuniones(); }
  });

  function alPulsarFuera(evento) {
    if (!S.panelAbierto) return;
    if (panel.contains(evento.target) || btnCuenta.contains(evento.target)) return;
    abrirPanel(false);
  }
  document.addEventListener('pointerdown', alPulsarFuera);

  function alTeclar(evento) {
    if (evento.key === 'Escape' && S.panelAbierto) abrirPanel(false);
  }
  document.addEventListener('keydown', alTeclar);

  function alOcultarPagina() {
    // Avisar a la malla de que me voy; las pistas se paran al cerrar.
    if (enVoz() && S.usuario) {
      const ids = new Set([
        ...[...S.peers.values()].map((p) => p.id),
        ...S.personas.filter((p) => p.sala === SALA_REUNIONES).map((p) => p.id),
      ]);
      ids.forEach((id) => {
        const cuerpo = JSON.stringify({ para: id, tipo: 'salir', payload: {} });
        let enviado = false;
        if (navigator.sendBeacon) {
          enviado = navigator.sendBeacon('/api/senales',
            new Blob([cuerpo], { type: 'application/json' }));
        }
        if (!enviado) enviarSenal(id, 'salir', {}, { keepalive: true }).catch(() => {});
      });
    }
    if (S.stream) S.stream.getTracks().forEach((t) => t.stop());
  }
  window.addEventListener('pagehide', alOcultarPagina);

  /* ============================ Arranque ============================ */

  fijarNombrePropio(); // «Invitado» hasta saber la cuenta
  leerPosicion();
  pintarModoCuenta();
  pintarTodo();
  const temporizadorPosicion = setInterval(leerPosicion, 400);
  comprobarSesion();

  return {
    // Por si quien integra quiere forzar una revisión de sesión.
    refrescarCuenta: comprobarSesion,
    destruir() {
      S.destruido = true;
      salirDeVoz('');
      S.generacionSesion++;
      clearInterval(temporizadorPosicion);
      clearInterval(temporizadorNiveles);
      clearInterval(temporizadorPrediccion);
      if (S.envioPresenciaPendiente) clearTimeout(S.envioPresenciaPendiente);
      if (toastTemporizador) clearTimeout(toastTemporizador);
      document.removeEventListener('pointerdown', alPulsarFuera);
      document.removeEventListener('keydown', alTeclar);
      window.removeEventListener('pagehide', alOcultarPagina);
      raiz.remove();
    },
  };
}
