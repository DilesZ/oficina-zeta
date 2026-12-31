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
// - oficina.setNombrePropio(nombre) (opcional): nombre sobre mi avatar en
//   tercera persona; se llama con el nombre/usuario al saber la cuenta y
//   con «Invitado» sin sesión o al salir.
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

// Sala según la posición, tal como manda el contrato de presencia.
export function calcularSala(x, z) {
  if (x > 2 && z > 0) return 'reuniones';
  if (x > 2 && z <= 0) return 'proyectos';
  if (x <= -9 && z < -4) return 'cafe';
  return 'open-space';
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

  function fijarNombrePropio() {
    if (typeof oficina.setNombrePropio === 'function') {
      try { oficina.setNombrePropio(miNombre()); } catch { /* otro frente */ }
    }
  }

  /* ============================ DOM ============================ */

  const raiz = el('div', 'ozs-root');

  // Botón de cuenta (siempre visible, no bloquea la oficina).
  const btnCuenta = boton('ozs-btn-cuenta');
  btnCuenta.setAttribute('aria-haspopup', 'dialog');
  btnCuenta.setAttribute('aria-expanded', 'false');
  const avatarBtn = el('span', 'ozs-avatar ozs-avatar-btn', '?');
  avatarBtn.setAttribute('aria-hidden', 'true');
  const textoBtnCuenta = el('span', 'ozs-btn-cuenta-texto', 'Entrar');
  const puntoBtn = el('span', 'ozs-punto');
  puntoBtn.setAttribute('aria-hidden', 'true');
  btnCuenta.append(avatarBtn, textoBtnCuenta, puntoBtn);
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
  const btnEscuchar = boton('ozs-btn ozs-btn-suave', 'Escuchar sin micrófono');
  const btnSilenciar = boton('ozs-btn ozs-btn-suave', 'Silenciarme');
  btnSilenciar.setAttribute('aria-pressed', 'false');
  const btnActivarMicro = boton('ozs-btn ozs-btn-suave', '🎙 Activar mi micrófono');
  const btnSonido = boton('ozs-btn ozs-btn-suave', '🔊 Activar sonido');
  const btnSalirVoz = boton('ozs-btn ozs-btn-peligro-suave', 'Salir de la voz');
  acciones.append(btnEntrarCuenta, btnUnirme, btnReintentarMicro, btnEscuchar,
    btnSilenciar, btnActivarMicro, btnSonido, btnSalirVoz);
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
      const firma = [d.nombre, d.detalle, d.estado, d.hablando, d.micro, d.yo].join('|');
      if (fila.firma !== firma) {
        fila.firma = firma;
        fila.avatar.textContent = iniciales(d.nombre);
        fila.avatar.style.background = colorDe(d.id);
        fila.nombre.textContent = d.nombre + (d.yo ? ' (tú)' : '');
        fila.detalle.textContent = d.detalle;
        fila.estado.textContent = d.estado;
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

  function pintarPersonas() {
    if (!S.usuario) return;
    const datos = [{
      clave: 'yo', id: S.usuario.id, nombre: miNombre(), yo: true,
      detalle: NOMBRES_SALA[S.sala] || S.sala,
      estado: S.hablandoLocal ? '🎙 hablando' : (microActivo() ? '🎙' : ''),
      hablando: S.hablandoLocal, micro: microActivo(),
    }];
    [...S.personas]
      .sort((a, b) => (a.sala === SALA_REUNIONES ? 0 : 1) - (b.sala === SALA_REUNIONES ? 0 : 1)
        || a.nombre.localeCompare(b.nombre, 'es'))
      .forEach((p) => datos.push({
        clave: String(p.id), id: p.id, nombre: p.nombre,
        detalle: NOMBRES_SALA[p.sala] || p.sala,
        estado: p.hablando ? '🎙 hablando' : (p.micro ? '🎙' : ''),
        hablando: p.hablando, micro: p.micro,
      }));
    pintarFilas(listaPersonas, filasPersonas, datos);
    cuentaPersonas.textContent = String(datos.length);
    vacioPersonas.hidden = S.personas.length > 0;
  }

  function pintarCuenta() {
    const u = S.usuario;
    avatarBtn.textContent = u ? iniciales(miNombre()) : '👤';
    avatarBtn.style.background = u ? colorDe(u.id) : '';
    textoBtnCuenta.textContent = u ? miNombre() : 'Entrar';
    btnCuenta.classList.toggle('ozs-con-sesion', Boolean(u));
    btnCuenta.setAttribute('aria-label', u
      ? 'Tu cuenta: ' + miNombre() + '. Ver personas conectadas'
      : 'Entrar o crear una cuenta');
    vistaSinSesion.hidden = Boolean(u);
    vistaConSesion.hidden = !u;
    if (u) {
      avatarYo.textContent = iniciales(miNombre());
      avatarYo.style.background = colorDe(u.id);
      nombreYo.textContent = miNombre();
      const partes = ['@' + u.usuario];
      if (u.rol) partes.push(u.rol);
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
    if (!enSala) return;

    const enReuniones = S.personas.filter((p) => p.sala === SALA_REUNIONES);
    const datos = [];
    if (S.usuario) {
      let estadoYo = 'en la sala';
      if (S.voz === 'uniendo') estadoYo = 'uniéndome…';
      else if (S.voz === 'escuchando') estadoYo = 'escuchando, sin micro';
      else if (S.voz === 'dentro') {
        estadoYo = S.hablandoLocal ? '🎙 hablando'
          : (S.silenciado ? '🔇 silenciado' : '🎙 micro activo');
      }
      datos.push({
        clave: 'yo', id: S.usuario.id, nombre: miNombre(), yo: true,
        detalle: estadoYo, estado: S.hablandoLocal ? '🎙' : '',
        hablando: S.hablandoLocal, micro: microActivo(),
      });
    }
    enReuniones.forEach((p) => {
      const peer = S.peers.get(String(p.id));
      let detalle;
      if (peer && peer.conectado) {
        detalle = p.hablando ? '🎙 hablando' : (p.micro ? 'en voz · 🎙' : 'en voz · sin micro o silenciado');
      } else if (peer && enVoz()) detalle = 'conectando voz…';
      else detalle = p.micro ? 'en la sala · 🎙' : 'en la sala';
      datos.push({
        clave: String(p.id), id: p.id, nombre: p.nombre,
        detalle, estado: p.hablando ? '🎙' : '',
        hablando: p.hablando || Boolean(peer && peer.hablando), micro: p.micro,
      });
    });
    pintarFilas(listaParticipantes, filasParticipantes, datos);
    listaParticipantes.hidden = datos.length === 0;

    const chip = !S.usuario ? 'sin cuenta'
      : S.voz === 'dentro' ? (S.silenciado ? '🔇 silenciado' : '🎙 en voz')
      : S.voz === 'escuchando' ? '👂 escuchando'
      : S.voz === 'uniendo' ? 'uniéndome…'
      : 'fuera de la voz';
    if (chipVoz.textContent !== chip) chipVoz.textContent = chip;
    chipVoz.classList.toggle('ozs-chip-activo', enVoz());

    let texto;
    if (!S.usuario) {
      texto = 'Estás en la sala de reuniones. Para hablar con quien esté aquí, entra con tu cuenta.';
    } else if (S.voz === 'uniendo') texto = 'Pidiendo permiso del micrófono y conectando…';
    else if (S.voz === 'dentro') {
      texto = enReuniones.length
        ? 'Estás en la voz de la sala. Habla con normalidad; el anillo marca quién habla.'
        : 'Estás en la voz de la sala. Cuando alguien entre y se una, lo oirás aquí.';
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
    btnSilenciar.textContent = S.silenciado ? 'Activar micrófono' : 'Silenciarme';
    btnSilenciar.setAttribute('aria-pressed', String(S.silenciado));
    btnSilenciar.classList.toggle('ozs-btn-silenciado', S.silenciado);
    btnActivarMicro.hidden = S.voz !== 'escuchando';
    btnSonido.hidden = !enVoz() || !S.sonidoBloqueado;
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
    if (typeof oficina.actualizarPersonas === 'function') {
      try { oficina.actualizarPersonas(S.personas, miId); } catch { /* otro frente */ }
    }
    if (S.panelAbierto) pintarPersonas();
    pintarReuniones();
    if (enVoz()) sincronizarPeers();
  }

  function sesionCaducada() {
    if (!S.usuario) return;
    salirDeVoz('');
    S.generacionSesion++;
    S.usuario = null;
    S.personas = [];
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
        fijarNombrePropio();
        pintarTodo();
      }
    } catch {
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
    S.personas = [];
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
      S.nivelLocal = nivelDe(S.analizadorLocal, datosNivel);
      if (S.nivelLocal > 0.045) ultimoHablaLocal = Date.now();
      hablando = Date.now() - ultimoHablaLocal < 350;
    }
    if (hablando !== S.hablandoLocal) {
      S.hablandoLocal = hablando;
      enviarPresenciaPronto();
      pintarReuniones();
      if (S.panelAbierto) pintarPersonas();
    }
    let cambioRemoto = false;
    S.peers.forEach((peer) => {
      let habla = false;
      if (peer.analizador) {
        const nivel = nivelDe(peer.analizador, datosNivel);
        if (nivel > 0.045) peer.ultimoHabla = Date.now();
        habla = Date.now() - (peer.ultimoHabla || 0) < 350;
      }
      if (habla !== peer.hablando) {
        peer.hablando = habla;
        cambioRemoto = true;
      }
    });
    if (cambioRemoto) pintarReuniones();
  }
  const temporizadorNiveles = setInterval(vigilarNiveles, 150);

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
      ultimoIntento: 0, analizador: null, fuente: null,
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
      if (estado === 'failed' || estado === 'closed') {
        cerrarPeer(id);
        if (enVoz()) sincronizarPeers();
      } else if (estado === 'disconnected') {
        if (peer.temporizadorDesconexion) clearTimeout(peer.temporizadorDesconexion);
        peer.temporizadorDesconexion = setTimeout(() => {
          if (pc.connectionState === 'disconnected') {
            cerrarPeer(id);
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
    pintarReuniones();
    enviarPresenciaPronto();
    if (motivo) avisar(motivo);
  }

  function alternarSilencio() {
    if (S.voz !== 'dentro' || !S.stream) return;
    S.silenciado = !S.silenciado;
    S.stream.getAudioTracks().forEach((t) => { t.enabled = !S.silenciado; });
    if (S.silenciado) S.hablandoLocal = false;
    pintarReuniones();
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
      if (S.envioPresenciaPendiente) clearTimeout(S.envioPresenciaPendiente);
      if (toastTemporizador) clearTimeout(toastTemporizador);
      document.removeEventListener('pointerdown', alPulsarFuera);
      document.removeEventListener('keydown', alTeclar);
      window.removeEventListener('pagehide', alOcultarPagina);
      raiz.remove();
    },
  };
}
