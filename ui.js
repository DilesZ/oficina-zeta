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
// - estado: { actualizado, nota, agentes: [...], proyectos: [...] }
// - onTeletransporte(idSala): 'entrada' | 'open-space' | 'sala-proyectos'
//   | 'reuniones' | 'cafe'.
// - onPaseo(activo: boolean): se llama al activar/desactivar el paseo
//   automático (también con false si el usuario se teletransporta a mano).

import { cuentaAtras } from './cuenta-atras.js';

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

export function montarUI({ contenedor, estado, onTeletransporte, onPaseo } = {}) {
  if (!contenedor) throw new Error('montarUI: falta el contenedor');
  let datos = estado || {};
  let agentes = Array.isArray(datos.agentes) ? datos.agentes : [];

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
  btnAviso.addEventListener('click', () => {
    if (alternar(btnAviso, detalleAviso)) {
      ayuda.hidden = true;
      btnAyuda.setAttribute('aria-expanded', 'false');
    }
  });
  btnAyuda.addEventListener('click', () => {
    if (alternar(btnAyuda, ayuda)) {
      detalleAviso.hidden = true;
      btnAviso.setAttribute('aria-expanded', 'false');
    }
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
  btnAgentes.append(
    liveDot,
    el('span', null, 'Agentes trabajando'),
    el('span', 'oz-agents-count', String(agentes.length)),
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
  listaAgentes.replaceChildren();
  if (cuentaAgentes) cuentaAgentes.textContent = String(agentes.length);
  if (!agentes.length) {
    listaAgentes.append(el('li', 'oz-empty', 'Ahora mismo no hay agentes en la oficina.'));
  }
  agentes.forEach((agente) => {
    const li = el('li');
    const btn = el('button', 'oz-agent-btn');
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Ver ficha de ' + (agente.nombre || 'agente'));

    const avatar = el('span', 'oz-avatar', iniciales(agente.nombre));
    avatar.setAttribute('aria-hidden', 'true');
    if (agente.color) avatar.style.setProperty('--oz-agent-color', agente.color);

    const info = el('span', 'oz-agent-info');
    const nombreFila = el('span', 'oz-agent-name');
    nombreFila.append(el('span', null, agente.nombre || 'Agente'));
    if (agente.estado) nombreFila.append(el('span', 'oz-agent-estado', agente.estado));
    info.append(nombreFila);
    const meta = [agente.rol, agente.proyecto].filter(Boolean).join(' · ');
    if (meta) info.append(el('span', 'oz-agent-meta', meta));
    if (agente.tarea) info.append(el('span', 'oz-agent-task', agente.tarea));
    const cuentaEl = elementoCuenta(agente);
    if (cuentaEl) info.append(cuentaEl);

    btn.append(avatar, info);
    btn.addEventListener('click', () => abrirFicha('agente', agente));
    li.append(btn);
    listaAgentes.append(li);
  });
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

  function abrirFicha(tipo, datosFicha) {
    const d = datosFicha || {};
    fichaActual = { tipo, id: d.id };
    fichaContenido.replaceChildren();
    if (d.color) ficha.style.setProperty('--oz-ficha-color', d.color);
    else ficha.style.removeProperty('--oz-ficha-color');

    if (tipo === 'agente') {
      const cabecera = el('div', 'oz-ficha-head');
      const avatar = el('span', 'oz-avatar', iniciales(d.nombre));
      avatar.setAttribute('aria-hidden', 'true');
      if (d.color) avatar.style.setProperty('--oz-agent-color', d.color);
      const textos = el('div');
      textos.append(el('p', 'oz-ficha-kicker', 'Agente'));
      const titulo = el('h2', 'oz-ficha-title', d.nombre || 'Agente');
      titulo.id = 'oz-ficha-titulo';
      textos.append(titulo);
      cabecera.append(avatar, textos);
      fichaContenido.append(cabecera);
      if (d.estado) fichaContenido.append(el('span', 'oz-estado-chip', d.estado));
      const filas = el('dl', 'oz-ficha-rows');
      [fila('Rol', d.rol), fila('Proyecto', d.proyecto), fila('Tarea actual', d.tarea),
       fila('En esta tarea desde', formatearFecha(d.tareaDesde))]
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
    ficha.scrollTop = 0;
    btnCerrar.focus({ preventScroll: true });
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

  // Cuenta atrás en cliente: cada segundo se actualizan solo los textos,
  // sin repintar lista ni ficha y sin tocar la escena.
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
  }, 1000);

  // Refresco en sitio: fecha, nota y lista solo si cambiaron; ficha abierta al día.
  function actualizarEstado(nuevo) {
    if (!nuevo) return;
    const agentesCambiaron = JSON.stringify(nuevo.agentes || []) !== JSON.stringify(agentes);
    datos = nuevo;
    pintarFecha();
    if (nuevo.nota) notaEl.textContent = nuevo.nota;
    if (agentesCambiaron) {
      agentes = Array.isArray(nuevo.agentes) ? nuevo.agentes : [];
      pintarAgentes();
    }
    if (fichaActual && !backdrop.hidden) {
      const lista = fichaActual.tipo === 'agente' ? (nuevo.agentes || []) : (nuevo.proyectos || []);
      const fresco = lista.find(x => x.id === fichaActual.id);
      if (fresco) abrirFicha(fichaActual.tipo, fresco);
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
