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
//   | 'reuniones' | 'cafe'.
// - onPaseo(activo: boolean): se llama al activar/desactivar el paseo
//   automático (también con false si el usuario se teletransporta a mano).

import { cuentaAtras } from './cuenta-atras.js';
import { normalizarTokens, fmtMillones, fmtFechaTokens } from './tokens.js';
import { retratoAgente } from './agent-models.js';

const SALAS = [
  { id: 'entrada', nombre: 'Entrada', icono: '<path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16"/><path d="M2 21h20"/><path d="M12.5 12h.01"/>' },
  { id: 'open-space', nombre: 'Open space', icono: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8"/><path d="M12 16v4"/>' },
  { id: 'sala-proyectos', nombre: 'Sala de proyectos', icono: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M7 13l3.5-4 3 3L17 8"/><path d="M12 17v3"/><path d="M8.5 21h7"/>' },
  { id: 'reuniones', nombre: 'Reuniones', icono: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 20c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 15.2c2.2.3 3.7 1.9 4.1 4.3"/>' },
  { id: 'cafe', nombre: 'Café', icono: '<path d="M4 9h13v6a5 5 0 0 1-5 5h-3a5 5 0 0 1-5-5z"/><path d="M17 10h1.5a2.8 2.8 0 0 1 0 5.6H17"/><path d="M8 3.5c0 1-1 1.4-1 2.4M12 3.5c0 1-1 1.4-1 2.4"/>' },
];

const ICONO_PASEO = '<circle cx="6" cy="19" r="2.6"/><circle cx="18" cy="5" r="2.6"/><path d="M8.2 17.4C12 14 12 10 15.8 6.6" stroke-dasharray="3 3"/>';
const ICONO_CHEVRON = '<path d="m6 9 6 6 6-6"/>';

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

function iniciales(nombre) {
  const partes = String(nombre || '?').trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '?';
  return (partes[0][0] + (partes.length > 1 ? partes[1][0] : '')).toUpperCase();
}

function pintarRetrato(avatar, agente) {
  const retrato = retratoAgente(agente && agente.id);
  if (!retrato) return;
  avatar.classList.add('oz-avatar-retrato');
  avatar.style.setProperty('--oz-agent-portrait', `url("${retrato}")`);
  avatar.textContent = '';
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

export function montarUI({ contenedor, estado, onTeletransporte, onPaseo } = {}) {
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
    fechaEl.textContent = fecha ? 'Estado actualizado el ' + fecha : 'Estado sin fecha de actualización';
  };
  pintarFecha();
  brandText.append(fechaEl);
  brand.append(logo, brandText);
  topbar.append(brand);

  const acciones = el('div', 'oz-topbar-actions');

  const btnAviso = el('button', 'oz-chip-btn');
  btnAviso.type = 'button';
  btnAviso.setAttribute('aria-expanded', 'false');
  const punto = el('span', 'oz-dot');
  punto.setAttribute('aria-hidden', 'true');
  btnAviso.append(punto, el('span', null, 'Estado en vivo · se refresca solo'));
  acciones.append(btnAviso);

  const btnAyuda = el('button', 'oz-chip-btn', 'Controles');
  btnAyuda.type = 'button';
  btnAyuda.setAttribute('aria-expanded', 'false');
  acciones.append(btnAyuda);
  topbar.append(acciones);

  /* ----- Panel de salud (resumen visible + detalle desplegable) ----- */
  const btnSalud = el('button', 'oz-salud-resumen');
  btnSalud.type = 'button';
  btnSalud.setAttribute('aria-expanded', 'false');
  btnSalud.setAttribute('aria-label', 'Salud de los agentes: ver detalle');
  const saludPunto = el('span', 'oz-salud-punto');
  saludPunto.setAttribute('aria-hidden', 'true');
  const saludTexto = el('span', 'oz-salud-texto');
  const saludChevron = el('span', 'oz-chevron');
  saludChevron.setAttribute('aria-hidden', 'true');
  saludChevron.innerHTML =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICONO_CHEVRON + '</svg>';
  btnSalud.append(saludPunto, saludTexto, saludChevron);
  const saludDetalle = el('div', 'oz-salud-detalle');
  saludDetalle.hidden = true;
  topbar.append(btnSalud, saludDetalle);

  /* ----- Contador luminoso de tokens de Muse ----- */
  const cajaTokens = el('div', 'oz-tokens');
  cajaTokens.setAttribute('aria-label', 'Tokens de Muse');
  const tokTitulo = el('div', 'oz-tokens-titulo', '✦ TOKENS DE MUSE');
  const tokSemanal = el('div', 'oz-tokens-fila');
  const tokPromo = el('div', 'oz-tokens-fila');
  const tokFecha = el('div', 'oz-tokens-fecha');
  cajaTokens.append(tokTitulo, tokSemanal, tokPromo, tokFecha);
  topbar.append(cajaTokens);
  let tokensFirma = '';
  function pintarTokens() {
    const t = normalizarTokens(datos.tokens);
    const firma = JSON.stringify(t);
    if (firma === tokensFirma) return; // sin parpadeo en refresco
    tokensFirma = firma;
    const resta = Math.max(0, 100 - t.semanalUsadoPct);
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
    tokFecha.textContent = 'Actualizado el ' + fmtFechaTokens(t.actualizado) +
      ' · sin API automática, lo actualiza Zeta';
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
    return {
      foto: !raizSalud && !conLatido,
      alertas, trabajando, sinLatido, descanso, vencidos,
      porProyecto, ultimaPieza, ultimasPiezas,
      latidoMasRecienteSeg: antiguedades.length ? Math.min(...antiguedades) : null,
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
      if (s.latidoMasRecienteSeg != null) partes.push('latido ' + haceTexto(s.latidoMasRecienteSeg));
      const piezaMs = s.ultimaPieza ? fechaMs(s.ultimaPieza.ts) : null;
      if (piezaMs != null) {
        partes.push('pieza ' + new Intl.DateTimeFormat('es-ES',
          { hour: '2-digit', minute: '2-digit' }).format(new Date(piezaMs)));
      }
    }
    const texto = partes.join(' · ');
    if (texto !== saludResumenTexto) {
      saludResumenTexto = texto;
      saludTexto.textContent = texto;
      btnSalud.title = texto;
    }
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
      agentes: agentes.map((a) => [a.id, a.nombre, a.salud, a.tareaAbierta, a.estado, a.proyecto]),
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
          el('span', 'oz-salud-alerta-nombre', agente.nombre || agente.id || 'Agente'),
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
  topbar.append(detalleAviso);

  const ayuda = el('div', 'oz-help');
  ayuda.hidden = true;
  const listaAyuda = el('ul');
  [
    ['W A S D', 'Moverse por la oficina (también flechas)'],
    ['Ratón', 'Arrastrar para mirar alrededor'],
    ['Clic', 'Tocar un agente, un PC o una pizarra para ver su ficha'],
    ['Móvil', 'Joystick para moverse y arrastrar para mirar'],
    ['Esc', 'Cerrar la ficha abierta'],
  ].forEach(([tecla, texto]) => {
    const li = el('li');
    li.append(el('kbd', null, tecla), el('span', null, texto));
    listaAyuda.append(li);
  });
  ayuda.append(listaAyuda);
  topbar.append(ayuda);

  function alternar(boton, panel) {
    const abrir = panel.hidden;
    panel.hidden = !abrir;
    boton.setAttribute('aria-expanded', String(abrir));
    return abrir;
  }
  function cerrarOtrosPaneles(excepto) {
    [[btnAviso, detalleAviso], [btnAyuda, ayuda], [btnSalud, saludDetalle]].forEach(([btn, panel]) => {
      if (panel !== excepto) {
        panel.hidden = true;
        btn.setAttribute('aria-expanded', 'false');
      }
    });
  }
  btnAviso.addEventListener('click', () => {
    if (alternar(btnAviso, detalleAviso)) cerrarOtrosPaneles(detalleAviso);
  });
  btnAyuda.addEventListener('click', () => {
    if (alternar(btnAyuda, ayuda)) cerrarOtrosPaneles(ayuda);
  });
  btnSalud.addEventListener('click', () => {
    if (alternar(btnSalud, saludDetalle)) cerrarOtrosPaneles(saludDetalle);
  });

  raiz.append(topbar);

  /* ----- Salas + paseo automático ----- */
  const navSalas = el('nav', 'oz-panel oz-rooms');
  navSalas.setAttribute('aria-label', 'Salas de la oficina');
  navSalas.append(el('p', 'oz-rooms-title', 'Salas'));

  let paseoActivo = false;
  const botonesSala = new Map();

  const btnPaseo = el('button', 'oz-paseo-btn');
  btnPaseo.type = 'button';
  btnPaseo.setAttribute('aria-pressed', 'false');
  const paseoEstado = el('span', 'oz-paseo-state', 'Off');
  btnPaseo.append(iconoSVG(ICONO_PASEO), el('span', null, 'Paseo automático'), paseoEstado);

  function fijarPaseo(activo, avisar) {
    paseoActivo = activo;
    btnPaseo.setAttribute('aria-pressed', String(activo));
    paseoEstado.textContent = activo ? 'On' : 'Off';
    if (avisar && typeof onPaseo === 'function') onPaseo(activo);
  }

  SALAS.forEach((sala) => {
    const btn = el('button', 'oz-room-btn');
    btn.type = 'button';
    btn.append(iconoSVG(sala.icono), el('span', null, sala.nombre));
    btn.addEventListener('click', () => {
      botonesSala.forEach((b) => {
        b.classList.remove('is-active');
        b.removeAttribute('aria-current');
      });
      btn.classList.add('is-active');
      btn.setAttribute('aria-current', 'true');
      if (paseoActivo) fijarPaseo(false, true);
      if (typeof onTeletransporte === 'function') onTeletransporte(sala.id);
    });
    botonesSala.set(sala.id, btn);
    navSalas.append(btn);
  });

  btnPaseo.addEventListener('click', () => fijarPaseo(!paseoActivo, true));
  navSalas.append(btnPaseo);
  raiz.append(navSalas);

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
  btnAgentes.append(
    liveDot,
    el('span', null, 'Agentes trabajando'),
    el('span', 'oz-agents-count', String(agentes.length)),
    alertasAgentes,
    chevron
  );

  const listaAgentes = el('ul', 'oz-agents-list');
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
  agentes.forEach((agente) => {
    const li = el('li');
    const btn = el('button', 'oz-agent-btn');
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Ver ficha de ' + (agente.nombre || 'agente'));

    const alerta = alertaDe(agente);
    const avatar = el('span', 'oz-avatar' +
      (agente.salud ? ' oz-avatar-' + agente.salud : ''), iniciales(agente.nombre));
    avatar.setAttribute('aria-hidden', 'true');
    if (agente.color) avatar.style.setProperty('--oz-agent-color', agente.color);
    pintarRetrato(avatar, agente);

    const info = el('span', 'oz-agent-info');
    const nombreFila = el('span', 'oz-agent-name');
    nombreFila.append(el('span', null, agente.nombre || 'Agente'));
    if (agente.estado) nombreFila.append(el('span', 'oz-agent-estado', agente.estado));
    info.append(nombreFila);
    const meta = [agente.rol, agente.proyecto].filter(Boolean).join(' · ');
    if (meta) info.append(el('span', 'oz-agent-meta', meta));
    if (agente.tarea) info.append(el('span', 'oz-agent-task', agente.tarea));

    const seg = antiguedadActual(agente);
    if (seg != null || alerta.motivos.length) {
      const filaSalud = el('span', 'oz-agent-salud');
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

    const cuentaEl = elementoCuenta(agente);
    if (cuentaEl) info.append(cuentaEl);

    btn.append(avatar, info);
    btn.addEventListener('click', () =>
      abrirFicha('agente', agentes.find((a) => a.id === agente.id) || agente));
    li.append(btn);
    listaAgentes.append(li);
  });
  listaAgentes.scrollTop = scrollPrevio;
  }
  pintarAgentes();

  // En móvil arranca plegado para no tapar la escena; en PC, abierto.
  const esMovil = window.matchMedia('(max-width: 760px)').matches;
  listaAgentes.hidden = esMovil;
  btnAgentes.setAttribute('aria-expanded', String(!esMovil));
  btnAgentes.addEventListener('click', () => alternar(btnAgentes, listaAgentes));

  panelAgentes.append(btnAgentes, listaAgentes);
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

  function fila(etiqueta, valor) {
    if (valor == null || valor === '') return null;
    const div = el('div', 'oz-ficha-row');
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
    bloque.append(el('h3', 'oz-diagrama-title', 'Avance'));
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
    if (d.color) ficha.style.setProperty('--oz-ficha-color', d.color);
    else ficha.style.removeProperty('--oz-ficha-color');

    if (tipo === 'agente') {
      const cabecera = el('div', 'oz-ficha-head');
      const avatar = el('span', 'oz-avatar' + (d.salud ? ' oz-avatar-' + d.salud : ''),
        iniciales(d.nombre));
      avatar.setAttribute('aria-hidden', 'true');
      if (d.color) avatar.style.setProperty('--oz-agent-color', d.color);
      pintarRetrato(avatar, d);
      const textos = el('div');
      textos.append(el('p', 'oz-ficha-kicker', 'Agente'));
      const titulo = el('h2', 'oz-ficha-title', d.nombre || 'Agente');
      titulo.id = 'oz-ficha-titulo';
      textos.append(titulo);
      cabecera.append(avatar, textos);
      fichaContenido.append(cabecera);
      const creditoModelo = el('p', 'oz-modelo-credit');
      creditoModelo.append(document.createTextNode('Modelo base b-MAG · '));
      const enlaceModelo = el('a', null, 'murilo.kleine · CC BY 4.0 ↗');
      enlaceModelo.href = 'https://sketchfab.com/3d-models/rigged-anime-girl-outfits-facial-expressions-7deb2ee3b4da42769c2578e5d761a73c';
      enlaceModelo.target = '_blank';
      enlaceModelo.rel = 'noopener noreferrer';
      creditoModelo.append(enlaceModelo);
      fichaContenido.append(creditoModelo);
      if (d.estado) fichaContenido.append(el('span', 'oz-estado-chip', d.estado));
      const alerta = alertaDe(d);
      if (alerta.motivos.length) {
        fichaContenido.append(el('p',
          'oz-ficha-alerta' + (alerta.vencido ? ' oz-ficha-alerta-peligro' : ''),
          '⚠ ' + alerta.motivos.join(' y ') +
          (alerta.sinLatido ? ': puede estar colgado o haber terminado sin avisar' : '')));
      }
      const filas = el('dl', 'oz-ficha-rows');
      [fila('Rol', d.rol), fila('Proyecto', nombreProyecto(d.proyecto) || d.proyecto),
       fila('Tarea actual', d.tarea),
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
        const div = el('div', 'oz-ficha-row');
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
      fichaContenido.append(el('p', 'oz-ficha-kicker', 'Proyecto'));
      const titulo = el('h2', 'oz-ficha-title', d.nombre || 'Proyecto');
      titulo.id = 'oz-ficha-titulo';
      fichaContenido.append(titulo);
      if (d.descripcion) fichaContenido.append(el('p', 'oz-ficha-subtitle', d.descripcion));
      if (d.estado) fichaContenido.append(el('span', 'oz-estado-chip', d.estado));
      const filas = el('dl', 'oz-ficha-rows');
      [
        fila('Última actividad', formatearFecha(d.ultimaActividad) || d.ultimaActividad),
        fila('Siguiente paso', d.siguientePaso),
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
    if (evento.key === 'Escape') cerrarFicha();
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
    // Extra opcional: retira la UI y sus escuchas si se remonta la escena.
    destruir() {
      clearInterval(temporizadorCuenta);
      document.removeEventListener('keydown', alTeclar);
      raiz.remove();
    },
  };
}
