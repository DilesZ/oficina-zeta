// /api/cuentas — registro, login y sesión (cookie oz_sesion httpOnly).
// GET  -> {usuario: {id, usuario, nombre, rol} | null}
// POST {accion:'registro', usuario, contrasena, nombre?} -> crea cuenta y
//        sesión. El primer usuario registrado es admin; el resto, invitado.
// POST {accion:'login', usuario, contrasena} -> crea sesión.
// POST {accion:'logout'} -> borra la sesión y la cookie (idempotente).
// Errores: {ok:false, error}. Login genérico (no revela si el usuario
// existe); registro duplicado sí se dice claro. Sin DATABASE_URL: 503.
const { getSql } = require('./_lib/db');
const s = require('./_lib/social');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return s.error(res, 405, 'solo GET o POST');
  }
  const sql = getSql();
  if (!sql) {
    if (req.method === 'POST') res.setHeader('Set-Cookie', s.cookieBorrar());
    return s.sinBaseDeDatos(res, { usuario: null });
  }

  try {
    await s.asegurarSocial(sql);

    if (req.method === 'GET') {
      const usuario = await s.usuarioDeSesion(sql, req);
      return res.status(200).json({ usuario });
    }

    if (!s.origenValido(req)) return s.error(res, 403, 'origen no válido');
    const b = s.cuerpo(req);
    if (!b) return s.error(res, 400, 'cuerpo JSON no válido');

    if (b.accion === 'logout') {
      await s.borrarSesion(sql, req);
      res.setHeader('Set-Cookie', s.cookieBorrar());
      return res.status(200).json({ ok: true, usuario: null });
    }
    if (b.accion !== 'registro' && b.accion !== 'login') {
      return s.error(res, 400, "accion debe ser 'registro', 'login' o 'logout'");
    }

    const usuario = s.normalizarUsuario(b.usuario);
    // Límite por IP+usuario antes de gastar scrypt.
    const clave = `${b.accion}:${s.ipDe(req)}:${usuario.slice(0, 64)}`;
    const limite = await s.registrarIntento(sql, clave);
    if (!limite.permitido) {
      res.setHeader('Retry-After', String(limite.reintentaEn));
      return s.error(res, 429, 'demasiados intentos; espera unos minutos');
    }

    if (b.accion === 'registro') {
      if (!s.validarUsuario(usuario)) {
        return s.error(res, 400,
          'usuario: 3-24 caracteres, solo minúsculas, dígitos, punto, guion y guion bajo');
      }
      if (!s.validarContrasena(b.contrasena)) {
        return s.error(res, 400, 'contraseña: entre 8 y 128 caracteres');
      }
      const nombre = s.normalizarNombre(b.nombre, usuario);
      if (nombre === null) return s.error(res, 400, 'nombre visible: máximo 40 caracteres');
      const passHash = await s.hashContrasena(b.contrasena);
      const creado = await s.crearUsuario(sql, { usuario, nombre, passHash });
      if (!creado) return s.error(res, 409, 'ese usuario ya existe');
      await s.limpiarIntentos(sql, clave);
      const token = await s.crearSesion(sql, creado.id);
      res.setHeader('Set-Cookie', s.cookieSesion(token));
      return res.status(201).json({ ok: true, usuario: creado });
    }

    // login
    const autenticado = await s.autenticar(sql, usuario, b.contrasena);
    if (!autenticado) return s.error(res, 401, 'usuario o contraseña incorrectos');
    await s.limpiarIntentos(sql, clave);
    const token = await s.crearSesion(sql, autenticado.id);
    res.setHeader('Set-Cookie', s.cookieSesion(token));
    return res.status(200).json({ ok: true, usuario: autenticado });
  } catch (e) {
    return s.error(res, 500, 'error de BBDD');
  }
};
