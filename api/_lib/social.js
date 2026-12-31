// Cuentas, presencia y señalización WebRTC de Oficina Zeta (Neon, coste cero).
// Sin DATABASE_URL los endpoints responden 503: aquí no hay foto de reserva
// porque una cuenta falsa sería peor que un error honesto.
//
// Seguridad:
// - Contraseñas con scrypt (sal aleatoria por usuario), formato
//   scrypt$N$r$p$sal$hash en base64url; comparación timingSafeEqual.
// - Sesión: token aleatorio de 32 bytes en cookie httpOnly; en la BBDD solo
//   vive su sha256, así que filtrar la tabla no da sesiones válidas.
// - Login con error genérico y verificación señuelo si el usuario no existe
//   (mismo mensaje y mismo coste de scrypt exista o no).
// - Registro/login limitados por IP+usuario (10 intentos / 10 min).
const crypto = require('node:crypto');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);

// ---------- constantes del contrato ----------
const COOKIE = 'oz_sesion';
const SESION_MS = 30 * 24 * 3600 * 1000;      // 30 días
const PRESENCIA_FRESCA_S = 15;                // GET presencia / puerta de señales
const SENALES_VENTANA_S = 60;                 // GET señales: solo último minuto
const PAYLOAD_MAX = 16384;                    // bytes de JSON por señal (SDP cabe)
const LIMITE_INTENTOS = 10;                   // registro/login por IP+usuario
const VENTANA_INTENTOS_MIN = 10;
const SALAS = ['entrada', 'open-space', 'sala-proyectos', 'reuniones', 'cafe'];
const TIPOS_SENAL = ['oferta', 'respuesta', 'ice', 'salir'];
const LIMITES = { x: [-14, 14], z: [-10, 10] };

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
// Hash válido de una contraseña aleatoria desconocida: verificar contra él
// cuando el usuario no existe iguala el tiempo del login.
const HASH_SENUELO = 'scrypt$16384$8$1$aHURVvxuUtElfyA_G-Mwtg$Ovgj_PYII-pyGr1B7Mh2gm9Ns5cS2S1sjlxaM49oOc_S4_u_r9QyQhCWj9j-kRzFeD33Iaqsshxo5bm8iQQw_Q';

// ---------- helpers puros (probados en verificacion/probar-api-social.js) ----------
const RE_USUARIO = /^[a-z0-9_.-]{3,24}$/;

function normalizarUsuario(v) {
  return typeof v === 'string' ? v.trim().toLowerCase() : '';
}
function validarUsuario(v) {
  return RE_USUARIO.test(normalizarUsuario(v));
}
function validarContrasena(v) {
  return typeof v === 'string' && v.length >= 8 && v.length <= 128;
}
// Nombre visible opcional ≤40; vacío => el propio usuario. null si se pasa.
function normalizarNombre(v, usuario) {
  if (v == null || v === '') return usuario;
  if (typeof v !== 'string') return null;
  const limpio = v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().replace(/\s+/g, ' ');
  if (!limpio) return usuario;
  return limpio.length <= 40 ? limpio : null;
}

async function hashContrasena(contrasena) {
  const sal = crypto.randomBytes(16);
  const hash = await scrypt(contrasena, sal, SCRYPT.keylen,
    { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 64 * 1024 * 1024 });
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p,
    sal.toString('base64url'), hash.toString('base64url')].join('$');
}

async function verificarContrasena(contrasena, guardado) {
  try {
    const partes = String(guardado || '').split('$');
    if (partes.length !== 6 || partes[0] !== 'scrypt') return false;
    const N = Number(partes[1]), r = Number(partes[2]), p = Number(partes[3]);
    // Parámetros acotados: un hash manipulado en BBDD no debe disparar CPU/RAM.
    if (!Number.isInteger(N) || N < 1024 || N > 1048576 || (N & (N - 1)) !== 0) return false;
    if (!Number.isInteger(r) || r < 1 || r > 32) return false;
    if (!Number.isInteger(p) || p < 1 || p > 16) return false;
    const sal = Buffer.from(partes[4], 'base64url');
    const esperado = Buffer.from(partes[5], 'base64url');
    if (!sal.length || esperado.length < 16 || esperado.length > 128) return false;
    const calculado = await scrypt(String(contrasena), sal, esperado.length,
      { N, r, p, maxmem: 256 * 1024 * 1024 });
    return calculado.length === esperado.length &&
      crypto.timingSafeEqual(calculado, esperado);
  } catch { return false; }
}

function generarToken() { return crypto.randomBytes(32).toString('base64url'); }
function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}
function cookieSesion(token) {
  return `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESION_MS / 1000}`;
}
function cookieBorrar() {
  return `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}
function tokenDeCookie(req) {
  const cabecera = (req && req.headers && req.headers.cookie) || '';
  for (const parte of String(cabecera).split(';')) {
    const i = parte.indexOf('=');
    if (i > 0 && parte.slice(0, i).trim() === COOKIE) {
      const v = parte.slice(i + 1).trim();
      return /^[A-Za-z0-9_-]{20,128}$/.test(v) ? v : null;
    }
  }
  return null;
}
// POST solo desde el propio origen cuando el navegador manda Origin
// (la cookie SameSite=Lax ya frena el CSRF clásico; esto es el cinturón).
function origenValido(req) {
  const origen = req && req.headers && req.headers.origin;
  if (!origen) return true;
  try { return new URL(origen).host === req.headers.host; } catch { return false; }
}
function ipDe(req) {
  const h = (req && req.headers) || {};
  const primera = String(h['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = primera || String(h['x-real-ip'] || '').trim() ||
    (req && req.socket && req.socket.remoteAddress) || 'sin-ip';
  return ip.slice(0, 64);
}
function cuerpo(req) {
  let b = req && req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { return null; } }
  return b && typeof b === 'object' && !Array.isArray(b) ? b : null;
}
function acotar(v, [min, max]) { return Math.max(min, Math.min(max, v)); }
function normalizarYaw(v) {
  const dosPi = Math.PI * 2;
  return ((v + Math.PI) % dosPi + dosPi) % dosPi - Math.PI;
}
// Acepta los ids de sala de la UI y el alias interno 'proyectos'.
function normalizarSala(v) {
  if (v == null || v === '') return 'open-space';
  if (v === 'proyectos') return 'sala-proyectos';
  return SALAS.includes(v) ? v : null;
}
function payloadValido(payload) {
  if (payload == null) return {};
  if (typeof payload !== 'object' || Array.isArray(payload)) return null;
  try {
    return JSON.stringify(payload).length <= PAYLOAD_MAX ? payload : null;
  } catch { return null; }
}
function fechaISO(v) { return v ? new Date(v).toISOString() : null; }
function usuarioPublico(fila) {
  return fila ? { id: fila.id, usuario: fila.usuario, nombre: fila.nombre, rol: fila.rol } : null;
}

// ---------- migración idempotente (una vez por instancia) ----------
let migracion = null;
function asegurarSocial(sql) {
  if (!migracion) {
    migracion = (async () => {
      await sql`create table if not exists usuarios (
        id text primary key,
        usuario text not null unique,
        nombre text not null,
        pass_hash text not null,
        rol text not null default 'invitado' check (rol in ('admin','invitado')),
        creado timestamptz not null default now())`;
      // Como mucho un admin: cierra la carrera de dos primeros registros.
      await sql`create unique index if not exists usuarios_unico_admin
        on usuarios (rol) where rol = 'admin'`;
      await sql`create table if not exists sesiones (
        token_hash text primary key,
        usuario_id text not null references usuarios(id) on delete cascade,
        expira timestamptz not null)`;
      await sql`create index if not exists sesiones_usuario on sesiones (usuario_id)`;
      await sql`create table if not exists presencia (
        usuario_id text primary key references usuarios(id) on delete cascade,
        x double precision not null default 0,
        z double precision not null default 0,
        yaw double precision not null default 0,
        sala text not null default 'open-space',
        micro boolean not null default false,
        hablando boolean not null default false,
        actualizado timestamptz not null default now())`;
      await sql`create table if not exists senales (
        id bigserial primary key,
        de text not null references usuarios(id) on delete cascade,
        para text not null references usuarios(id) on delete cascade,
        tipo text not null check (tipo in ('oferta','respuesta','ice','salir')),
        payload jsonb not null default '{}'::jsonb,
        creado timestamptz not null default now())`;
      await sql`create index if not exists senales_para_id on senales (para, id)`;
      await sql`create table if not exists intentos (
        clave text primary key,
        n int not null default 0,
        ventana timestamptz not null default now())`;
    })().catch(e => { migracion = null; throw e; });
  }
  return migracion;
}

// Limpieza ocasional (como mucho cada 10 min por instancia): sesiones
// caducadas, señales e intentos viejos y presencia abandonada. Si falla,
// no tumba la petición que la disparó.
let ultimaLimpieza = 0;
async function limpiezaOcasional(sql) {
  const ahora = Date.now();
  if (ahora - ultimaLimpieza < 10 * 60 * 1000) return;
  ultimaLimpieza = ahora;
  try {
    await sql`delete from sesiones where expira < now()`;
    await sql`delete from senales where creado < now() - interval '10 minutes'`;
    await sql`delete from intentos where ventana < now() - interval '1 hour'`;
    await sql`delete from presencia where actualizado < now() - interval '1 hour'`;
  } catch { /* la próxima instancia lo reintenta */ }
}

// ---------- rate limit registro/login ----------
async function registrarIntento(sql, clave) {
  const filas = await sql`
    insert into intentos (clave, n, ventana) values (${clave}, 1, now())
    on conflict (clave) do update set
      n = case when intentos.ventana < now() - make_interval(mins => ${VENTANA_INTENTOS_MIN})
               then 1 else intentos.n + 1 end,
      ventana = case when intentos.ventana < now() - make_interval(mins => ${VENTANA_INTENTOS_MIN})
               then now() else intentos.ventana end
    returning n, ventana`;
  const n = filas[0] ? Number(filas[0].n) : 1;
  const ventana = filas[0] ? new Date(filas[0].ventana).getTime() : Date.now();
  const reintentaEn = Math.max(1,
    Math.ceil((ventana + VENTANA_INTENTOS_MIN * 60000 - Date.now()) / 1000));
  return { permitido: n <= LIMITE_INTENTOS, n, reintentaEn };
}
async function limpiarIntentos(sql, clave) {
  await sql`delete from intentos where clave = ${clave}`;
}

// ---------- cuentas y sesiones ----------
async function crearUsuario(sql, { usuario, nombre, passHash }) {
  const id = crypto.randomUUID();
  const insertar = (rolForzado) => sql`
    insert into usuarios (id, usuario, nombre, pass_hash, rol)
    select ${id}, ${usuario}, ${nombre}, ${passHash},
           coalesce(${rolForzado},
             case when exists (select 1 from usuarios) then 'invitado' else 'admin' end)
    on conflict (usuario) do nothing
    returning id, usuario, nombre, rol`;
  try {
    const filas = await insertar(null);
    return filas[0] ? usuarioPublico(filas[0]) : null; // null = ya existe
  } catch (e) {
    // Carrera por ser el primer usuario: el índice único de admin rechaza
    // al segundo; se reintenta como invitado.
    const texto = `${e && e.constraint || ''} ${e && e.message || ''}`;
    if (!/usuarios_unico_admin/.test(texto)) throw e;
    const filas = await insertar('invitado');
    return filas[0] ? usuarioPublico(filas[0]) : null;
  }
}

// Devuelve el usuario si las credenciales valen; null en cualquier otro
// caso, sin distinguir "no existe" de "contraseña mal" (ni en tiempo).
async function autenticar(sql, usuario, contrasena) {
  const filas = await sql`
    select id, usuario, nombre, rol, pass_hash from usuarios where usuario = ${usuario}`;
  const fila = filas[0] || null;
  const valida = validarContrasena(contrasena);
  const ok = await verificarContrasena(
    valida ? contrasena : 'contrasena-no-valida',
    fila ? fila.pass_hash : HASH_SENUELO);
  return fila && valida && ok ? usuarioPublico(fila) : null;
}

async function crearSesion(sql, usuarioId) {
  const token = generarToken();
  const expira = new Date(Date.now() + SESION_MS).toISOString();
  await sql`insert into sesiones (token_hash, usuario_id, expira)
            values (${hashToken(token)}, ${usuarioId}, ${expira})`;
  return token;
}

async function usuarioDeSesion(sql, req) {
  const token = tokenDeCookie(req);
  if (!token) return null;
  const filas = await sql`
    select u.id, u.usuario, u.nombre, u.rol
    from sesiones s join usuarios u on u.id = s.usuario_id
    where s.token_hash = ${hashToken(token)} and s.expira > now()`;
  return usuarioPublico(filas[0] || null);
}

async function borrarSesion(sql, req) {
  const token = tokenDeCookie(req);
  if (token) await sql`delete from sesiones where token_hash = ${hashToken(token)}`;
}

// ---------- presencia ----------
async function guardarPresencia(sql, usuarioId, { x, z, yaw, sala, micro, hablando }) {
  const filas = await sql`
    insert into presencia (usuario_id, x, z, yaw, sala, micro, hablando, actualizado)
    values (${usuarioId}, ${x}, ${z}, ${yaw}, ${sala}, ${micro}, ${hablando}, now())
    on conflict (usuario_id) do update set
      x = excluded.x, z = excluded.z, yaw = excluded.yaw, sala = excluded.sala,
      micro = excluded.micro, hablando = excluded.hablando, actualizado = now()
    returning actualizado`;
  return fechaISO(filas[0] && filas[0].actualizado) || new Date().toISOString();
}

async function listarPresencia(sql) {
  const filas = await sql`
    select u.id, u.usuario, u.nombre, u.rol,
           p.x, p.z, p.yaw, p.sala, p.micro, p.hablando, p.actualizado
    from presencia p join usuarios u on u.id = p.usuario_id
    where p.actualizado > now() - make_interval(secs => ${PRESENCIA_FRESCA_S})
    order by u.nombre, u.usuario`;
  return filas.map(f => ({
    id: f.id, usuario: f.usuario, nombre: f.nombre, rol: f.rol,
    x: Number(f.x), z: Number(f.z), yaw: Number(f.yaw), sala: f.sala,
    micro: !!f.micro, hablando: !!f.hablando, actualizado: fechaISO(f.actualizado),
  }));
}

// ---------- señales WebRTC ----------
// Solo entre dos personas con presencia fresca en 'reuniones': la sala de
// voz no se puede usar para mandar señales a quien está en otra parte.
async function enviarSenal(sql, de, para, tipo, payload) {
  const filas = await sql`
    insert into senales (de, para, tipo, payload)
    select ${de}, ${para}, ${tipo}, ${JSON.stringify(payload)}::jsonb
    where exists (select 1 from presencia
                  where usuario_id = ${de} and sala = 'reuniones'
                    and actualizado > now() - make_interval(secs => ${PRESENCIA_FRESCA_S}))
      and exists (select 1 from presencia
                  where usuario_id = ${para} and sala = 'reuniones'
                    and actualizado > now() - make_interval(secs => ${PRESENCIA_FRESCA_S}))
    returning id`;
  return filas[0] ? Number(filas[0].id) : null; // null = alguno fuera de reuniones
}

async function listarSenales(sql, para, desde) {
  const filas = await sql`
    select id, de, tipo, payload from senales
    where para = ${para} and id > ${desde}
      and creado > now() - make_interval(secs => ${SENALES_VENTANA_S})
    order by id asc limit 100`;
  const senales = filas.map(f => ({
    id: Number(f.id), de: f.de, tipo: f.tipo, payload: f.payload,
  }));
  return { senales, ultimo: senales.length ? senales[senales.length - 1].id : desde };
}

// ---------- respuestas comunes ----------
function sinBaseDeDatos(res, extra) {
  return res.status(503).json({
    ok: false, error: 'base de datos no configurada (falta DATABASE_URL)', ...extra,
  });
}
function error(res, estado, mensaje) {
  return res.status(estado).json({ ok: false, error: mensaje });
}

module.exports = {
  COOKIE, SESION_MS, PRESENCIA_FRESCA_S, SENALES_VENTANA_S, PAYLOAD_MAX,
  LIMITE_INTENTOS, VENTANA_INTENTOS_MIN, SALAS, TIPOS_SENAL, LIMITES,
  normalizarUsuario, validarUsuario, validarContrasena, normalizarNombre,
  hashContrasena, verificarContrasena, generarToken, hashToken,
  cookieSesion, cookieBorrar, tokenDeCookie, origenValido, ipDe, cuerpo,
  acotar, normalizarYaw, normalizarSala, payloadValido, fechaISO, usuarioPublico,
  asegurarSocial, limpiezaOcasional, registrarIntento, limpiarIntentos,
  crearUsuario, autenticar, crearSesion, usuarioDeSesion, borrarSesion,
  guardarPresencia, listarPresencia, enviarSenal, listarSenales,
  sinBaseDeDatos, error,
};
