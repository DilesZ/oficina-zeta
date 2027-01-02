// Panel de chat por departamentos de Oficina Zeta (estilo WhatsApp).
//
// Botón flotante 💬 + panel con selector de departamento/responsable:
// David (admin) escribe una instrucción, queda 'en_cola' en Neon vía
// /api/departamentos, el puente local la asigna al responsable y aquí se
// ve el estado (en cola / asignada / en curso / hecha) y la respuesta del
// agente, por polling cada 5 s con el panel abierto (15 s cerrado, para
// el contador del botón; en pausa con la pestaña oculta).
//
// Solo el admin puede enviar: si no hay sesión o la cuenta no es admin se
// avisa de que hay que registrarse primero (el primer registrado es
// admin, ver api/cuentas.js) y el envío queda desactivado. El registro /
// login vive en social.js; este panel solo lee el veredicto de la API.
//
// Integración (la hace quien monta la oficina):
//   <link rel="stylesheet" href="departamentos.css">
//   import { montarDepartamentos } from './departamentos.js';
//   montarDepartamentos({ contenedor: document.getElementById('ui') });
//
// Sin innerHTML con datos del servidor: todo texto va por textContent.

const DEPARTAMENTOS = [
  { id: 'direccion', nombre: 'Dirección', responsable: 'orquestador', responsableNombre: 'Gojo', descripcion: 'Orquestador: reparte y coordina al resto' },
  { id: 'programacion', nombre: 'Programación', responsable: 'zeta', responsableNombre: 'Zeta', descripcion: 'Código, webs y arreglos' },
  { id: 'diseno', nombre: 'Diseño', responsable: 'personajes', responsableNombre: 'Mimo', descripcion: 'Personajes, arte y aspecto visual' },
  { id: 'musica', nombre: 'Música', responsable: 'musica', responsableNombre: 'Lira', descripcion: 'Música, sonido y ambiente' },
  { id: 'datos', nombre: 'Datos/IA', responsable: 'datos', responsableNombre: 'Nodo', descripcion: 'Datos, estado e IA' },
  { id: 'calidad', nombre: 'Calidad/QA', responsable: 'qa', responsableNombre: 'Argos', descripcion: 'Verificación en PC y móvil' },
  { id: 'publicacion', nombre: 'Publicación', responsable: 'publicacion', responsableNombre: 'Faro', descripcion: 'Despliegues y puesta en vivo' },
  { id: 'producto', nombre: 'Producto/Negocio', responsable: 'dominio', responsableNombre: 'Eco', descripcion: 'Producto, ingresos y negocio' },
];
const ESTADOS = {
  en_cola: { etiqueta: 'En cola', icono: '🕐' },
  asignada: { etiqueta: 'Asignada', icono: '📌' },
  en_curso: { etiqueta: 'En curso', icono: '⚙️' },
  hecha: { etiqueta: 'Hecha', icono: '✓✓' },
  error: { etiqueta: 'Error', icono: '⚠️' },
};
const ACTIVOS = new Set(['en_cola', 'asignada', 'en_curso']);
const TEXTO_MAX = 2000;

function el(tag, clase, texto) {
  const n = document.createElement(tag);
  if (clase) n.className = clase;
  if (texto != null) n.textContent = texto;
  return n;
}
function hora(iso) {
  const t = iso ? new Date(iso) : null;
  if (!t || Number.isNaN(t.getTime())) return '';
  const hoy = new Date();
  const mismoDia = t.toDateString() === hoy.toDateString();
  const hhmm = t.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  return mismoDia ? hhmm
    : `${t.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })} ${hhmm}`;
}

export function montarDepartamentos({ contenedor = document.body } = {}) {
  const S = {
    abierto: false,
    departamento: 'direccion', // 'todos' = ver todos, sin enviar
    departamentos: DEPARTAMENTOS,
    instrucciones: [],
    usuario: null,
    sesionResuelta: false,
    esAdmin: false,
    cargado: false,
    enviando: false,
    error: '',
    temporizador: null,
    vivo: true,
    firma: '',
  };

  // ---------- DOM ----------
  const raiz = el('div', 'ozd-root');

  const boton = el('button', 'ozd-fab');
  boton.type = 'button';
  boton.setAttribute('aria-label', 'Abrir chat de departamentos');
  boton.setAttribute('aria-expanded', 'false');
  boton.append(el('span', 'ozd-fab-icono', '💬'));
  const insignia = el('span', 'ozd-insignia');
  insignia.hidden = true;
  boton.append(insignia);

  const panel = el('section', 'ozd-panel');
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Chat de departamentos');

  const cabecera = el('header', 'ozd-cabecera');
  const avatar = el('span', 'ozd-avatar', 'G');
  const titulos = el('div', 'ozd-titulos');
  const titulo = el('strong', 'ozd-titulo', 'Dirección · Gojo');
  const subtitulo = el('span', 'ozd-subtitulo', 'Orquestador: reparte y coordina al resto');
  titulos.append(titulo, subtitulo);
  const cerrar = el('button', 'ozd-cerrar', '✕');
  cerrar.type = 'button';
  cerrar.setAttribute('aria-label', 'Cerrar chat de departamentos');
  cabecera.append(avatar, titulos, cerrar);

  const barraSelector = el('div', 'ozd-selector-barra');
  const etiquetaSelector = el('label', 'ozd-selector-etiqueta', 'Departamento');
  const selector = el('select', 'ozd-selector');
  etiquetaSelector.htmlFor = 'ozd-selector-departamento';
  selector.id = 'ozd-selector-departamento';
  barraSelector.append(etiquetaSelector, selector);

  const aviso = el('p', 'ozd-aviso');
  aviso.hidden = true;
  aviso.setAttribute('role', 'status');

  const lista = el('div', 'ozd-lista');
  lista.setAttribute('aria-live', 'polite');

  const pie = el('form', 'ozd-pie');
  const entrada = el('textarea', 'ozd-entrada');
  entrada.rows = 1;
  entrada.maxLength = TEXTO_MAX;
  entrada.placeholder = 'Escribe una instrucción…';
  entrada.setAttribute('aria-label', 'Instrucción para el departamento');
  const enviar = el('button', 'ozd-enviar', '➤');
  enviar.type = 'submit';
  enviar.setAttribute('aria-label', 'Enviar instrucción');
  pie.append(entrada, enviar);

  panel.append(cabecera, barraSelector, aviso, lista, pie);
  raiz.append(boton, panel);
  contenedor.append(raiz);

  // ---------- pintado ----------
  function depActual() {
    return S.departamentos.find(d => d.id === S.departamento) || null;
  }
  function activasDe(id) {
    return S.instrucciones.filter(i => i.departamento === id && ACTIVOS.has(i.estado)).length;
  }

  function pintarSelector() {
    const previo = selector.value || S.departamento;
    selector.replaceChildren();
    const todos = el('option', '', 'Todos los departamentos');
    todos.value = 'todos';
    selector.append(todos);
    for (const d of S.departamentos) {
      const n = activasDe(d.id);
      const op = el('option', '',
        `${d.nombre} · ${d.responsableNombre}${n ? ` (${n} activa${n > 1 ? 's' : ''})` : ''}`);
      op.value = d.id;
      selector.append(op);
    }
    selector.value = [...selector.options].some(o => o.value === previo) ? previo : 'direccion';
    S.departamento = selector.value;
  }

  function pintarCabecera() {
    const dep = depActual();
    if (dep) {
      titulo.textContent = `${dep.nombre} · ${dep.responsableNombre}`;
      subtitulo.textContent = dep.descripcion || `Responsable: ${dep.responsable}`;
      avatar.textContent = (dep.responsableNombre || '?').slice(0, 1).toUpperCase();
    } else {
      titulo.textContent = 'Departamentos';
      subtitulo.textContent = 'Todas las instrucciones de la oficina';
      avatar.textContent = 'Z';
    }
  }

  function pintarAviso() {
    let texto = '';
    if (S.error) texto = S.error;
    else if (S.cargado && !S.usuario) {
      texto = 'Regístrate primero para dar instrucciones: el primer registrado es el admin. '
        + 'El registro está en el panel de cuenta de la oficina.';
    } else if (S.cargado && !S.esAdmin) {
      texto = `Tu cuenta (${S.usuario.usuario}) no es admin: solo el admin —el primer registrado— `
        + 'puede dar instrucciones a los departamentos.';
    } else if (S.departamento === 'todos') {
      texto = 'Elige un departamento para enviarle una instrucción.';
    }
    aviso.textContent = texto;
    aviso.hidden = !texto;
    const puedeEnviar = S.esAdmin && S.departamento !== 'todos' && !S.enviando;
    entrada.disabled = !puedeEnviar;
    enviar.disabled = !puedeEnviar;
    const dep = depActual();
    entrada.placeholder = dep
      ? `Instrucción para ${dep.nombre} (${dep.responsableNombre})…`
      : 'Elige un departamento…';
  }

  function burbujaPropia(ins) {
    const fila = el('div', 'ozd-fila ozd-propia');
    const burbuja = el('div', 'ozd-burbuja');
    if (S.departamento === 'todos') {
      burbuja.append(el('span', 'ozd-dep', `${ins.departamentoNombre} · ${ins.responsableNombre}`));
    }
    burbuja.append(el('p', 'ozd-texto', ins.texto));
    const meta = el('span', 'ozd-meta');
    const est = ESTADOS[ins.estado] || { etiqueta: ins.estado, icono: '' };
    const chip = el('span', `ozd-estado ozd-estado-${ins.estado}`, `${est.icono} ${est.etiqueta}`);
    meta.append(el('span', 'ozd-hora', hora(ins.creado)), chip);
    burbuja.append(meta);
    fila.append(burbuja);
    return fila;
  }

  function burbujaAgente(ins) {
    const fila = el('div', 'ozd-fila ozd-agente');
    const burbuja = el('div', 'ozd-burbuja');
    burbuja.append(el('span', 'ozd-nombre', ins.responsableNombre || ins.responsable));
    burbuja.append(el('p', 'ozd-texto', ins.respuesta));
    burbuja.append(el('span', 'ozd-meta', hora(ins.actualizado)));
    fila.append(burbuja);
    return fila;
  }

  function pintarLista() {
    const visibles = S.departamento === 'todos'
      ? S.instrucciones
      : S.instrucciones.filter(i => i.departamento === S.departamento);
    const cercaDelFinal = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 120;
    lista.replaceChildren();
    if (!visibles.length) {
      const dep = depActual();
      lista.append(el('p', 'ozd-vacio', dep
        ? `Sin instrucciones todavía para ${dep.nombre}. Escribe la primera y ${dep.responsableNombre} la tomará de la cola.`
        : 'Sin instrucciones todavía. Elige un departamento y escribe la primera.'));
    }
    for (const ins of visibles) {
      lista.append(burbujaPropia(ins));
      if (ins.respuesta) lista.append(burbujaAgente(ins));
      else if (ins.estado === 'en_curso') {
        lista.append(el('p', 'ozd-sistema', `${ins.responsableNombre} está en ello…`));
      } else if (ins.estado === 'asignada') {
        lista.append(el('p', 'ozd-sistema', `Asignada a ${ins.responsableNombre}.`));
      }
    }
    if (cercaDelFinal || !S.cargado) lista.scrollTop = lista.scrollHeight;
  }

  function pintarInsignia() {
    const n = S.instrucciones.filter(i => ACTIVOS.has(i.estado)).length;
    insignia.textContent = n > 99 ? '99+' : String(n);
    insignia.hidden = n === 0;
    boton.setAttribute('aria-label', n
      ? `Abrir chat de departamentos (${n} instrucción${n > 1 ? 'es' : ''} activa${n > 1 ? 's' : ''})`
      : 'Abrir chat de departamentos');
  }

  function pintar() {
    pintarSelector();
    pintarCabecera();
    pintarAviso();
    pintarLista();
    pintarInsignia();
  }

  // ---------- red ----------
  async function api(ruta, { metodo = 'GET', cuerpo } = {}) {
    const r = await fetch(ruta, {
      method: metodo,
      headers: cuerpo ? { 'Content-Type': 'application/json' } : undefined,
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      cache: 'no-store',
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
        ? AbortSignal.timeout(10000) : undefined,
    });
    const datos = await r.json().catch(() => ({}));
    return { ok: r.ok, estadoHttp: r.status, datos };
  }

  async function refrescar() {
    // Esta API requiere sesión. La cuenta comunica su estado, así que un
    // visitante no genera una petición 401 al abrir la oficina ni en polling.
    if (!S.vivo || !S.sesionResuelta) return;
    if (!S.usuario) {
      S.cargado = true;
      S.esAdmin = false;
      S.error = '';
      S.instrucciones = [];
      S.firma = '';
      pintar();
      return;
    }
    try {
      const { datos } = await api('/api/departamentos?limite=100');
      if (Array.isArray(datos.departamentos) && datos.departamentos.length) {
        S.departamentos = datos.departamentos;
      }
      S.usuario = datos.usuario || null;
      S.esAdmin = !!datos.esAdmin;
      if (Array.isArray(datos.instrucciones)) S.instrucciones = datos.instrucciones;
      // 401/403 ya traen usuario/esAdmin: el aviso lo pinta pintarAviso.
      S.error = datos.ok === false && datos.usuario === undefined
        ? (datos.error || 'La oficina no responde ahora mismo.') : '';
      S.cargado = true;
    } catch {
      if (!S.cargado) S.error = 'Sin conexión con la oficina; reintento en unos segundos.';
    }
    const firma = JSON.stringify([
      S.usuario && S.usuario.usuario, S.esAdmin, S.error,
      S.instrucciones.map(i => [i.id, i.estado, i.respuesta, i.actualizado]),
    ]);
    if (firma !== S.firma) { S.firma = firma; pintar(); }
    else pintarInsignia();
  }

  function programar() {
    if (!S.vivo) return;
    clearTimeout(S.temporizador);
    if (!S.usuario) return;
    S.temporizador = setTimeout(async () => {
      if (!document.hidden && S.usuario) await refrescar();
      programar();
    }, S.abierto ? 5000 : 15000);
  }

  function alCambiarSesion(evento) {
    S.sesionResuelta = true;
    S.usuario = evento.detail?.usuario || null;
    S.esAdmin = false;
    S.error = evento.detail?.error || '';
    S.firma = '';
    if (!S.usuario) {
      clearTimeout(S.temporizador);
      S.instrucciones = [];
      S.cargado = true;
      pintar();
      return;
    }
    S.cargado = false;
    refrescar().finally(programar);
  }

  async function enviarInstruccion() {
    const texto = entrada.value.trim();
    const dep = depActual();
    if (!texto || !dep || !S.esAdmin || S.enviando) return;
    S.enviando = true;
    pintarAviso();
    try {
      const { ok, datos } = await api('/api/departamentos', {
        metodo: 'POST',
        cuerpo: { departamento: dep.id, texto },
      });
      if (ok && datos.instruccion) {
        entrada.value = '';
        ajustarEntrada();
        S.error = '';
        if (!S.instrucciones.some(i => i.id === datos.instruccion.id)) {
          S.instrucciones = [...S.instrucciones, datos.instruccion];
        }
        S.firma = '';
        pintar();
        lista.scrollTop = lista.scrollHeight;
      } else {
        S.error = datos.error || 'No se pudo enviar la instrucción.';
        if (datos.usuario !== undefined) {
          S.usuario = datos.usuario; S.esAdmin = !!datos.esAdmin;
        }
        pintar();
      }
    } catch {
      S.error = 'Sin conexión: la instrucción no se envió. Reinténtalo.';
      pintar();
    } finally {
      S.enviando = false;
      pintarAviso();
      if (S.abierto) entrada.focus({ preventScroll: true });
    }
  }

  function ajustarEntrada() {
    entrada.style.height = 'auto';
    entrada.style.height = `${Math.min(entrada.scrollHeight, 120)}px`;
  }

  // ---------- eventos ----------
  function abrir() {
    S.abierto = true;
    panel.hidden = false;
    boton.setAttribute('aria-expanded', 'true');
    raiz.classList.add('ozd-abierto');
    refrescar().then(() => { lista.scrollTop = lista.scrollHeight; });
    programar();
    if (!entrada.disabled) entrada.focus({ preventScroll: true });
  }
  function cerrarPanel() {
    S.abierto = false;
    panel.hidden = true;
    boton.setAttribute('aria-expanded', 'false');
    raiz.classList.remove('ozd-abierto');
    programar();
    boton.focus({ preventScroll: true });
  }
  boton.addEventListener('click', () => (S.abierto ? cerrarPanel() : abrir()));
  cerrar.addEventListener('click', cerrarPanel);
  panel.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.stopPropagation(); cerrarPanel(); }
  });
  selector.addEventListener('change', () => {
    S.departamento = selector.value;
    S.firma = '';
    pintar();
    lista.scrollTop = lista.scrollHeight;
    if (!entrada.disabled) entrada.focus({ preventScroll: true });
  });
  entrada.addEventListener('input', ajustarEntrada);
  entrada.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      enviarInstruccion();
    }
  });
  pie.addEventListener('submit', e => {
    e.preventDefault();
    enviarInstruccion();
  });

  window.addEventListener('oficina:sesion-cambiada', alCambiarSesion);
  pintar();

  return {
    abrir,
    cerrar: cerrarPanel,
    refrescar,
    destruir() {
      S.vivo = false;
      clearTimeout(S.temporizador);
      window.removeEventListener('oficina:sesion-cambiada', alCambiarSesion);
      raiz.remove();
    },
  };
}

export default montarDepartamentos;
