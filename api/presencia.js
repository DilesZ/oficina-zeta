// /api/presencia — dónde está cada persona en la oficina (sesión obligatoria).
// POST {x, z, yaw, sala, micro, hablando} -> upsert de mi presencia.
//        x se acota a [-14,14], z a [-10,10]; sala: 'entrada' |
//        'open-space' | 'sala-proyectos' | 'reuniones' | 'cafe'
//        (defecto 'open-space'). Respuesta {ok:true, actualizado}.
// GET  -> {personas: [{id, usuario, nombre, rol, x, z, yaw, sala, micro,
//        hablando, actualizado}]} solo con latido de hace <15 s (yo incluido).
// Sin sesión: 401. Sin DATABASE_URL: 503.
const { getSql } = require('./_lib/db');
const s = require('./_lib/social');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return s.error(res, 405, 'solo GET o POST');
  }
  const sql = getSql();
  if (!sql) return s.sinBaseDeDatos(res);

  try {
    await s.asegurarSocial(sql);
    const yo = await s.usuarioDeSesion(sql, req);
    if (!yo) return s.error(res, 401, 'no autenticado');
    await s.limpiezaOcasional(sql);

    if (req.method === 'GET') {
      return res.status(200).json({ personas: await s.listarPresencia(sql) });
    }

    if (!s.origenValido(req)) return s.error(res, 403, 'origen no válido');
    const b = s.cuerpo(req);
    if (!b) return s.error(res, 400, 'cuerpo JSON no válido');
    if (!Number.isFinite(b.x) || !Number.isFinite(b.z)) {
      return s.error(res, 400, 'x y z deben ser números');
    }
    if (b.yaw != null && !Number.isFinite(b.yaw)) {
      return s.error(res, 400, 'yaw debe ser un número');
    }
    const sala = s.normalizarSala(b.sala);
    if (!sala) return s.error(res, 400, `sala debe ser una de: ${s.SALAS.join(', ')}`);
    const micro = b.micro === true;
    const actualizado = await s.guardarPresencia(sql, yo.id, {
      x: s.acotar(b.x, s.LIMITES.x),
      z: s.acotar(b.z, s.LIMITES.z),
      yaw: s.normalizarYaw(Number.isFinite(b.yaw) ? b.yaw : 0),
      sala,
      micro,
      hablando: micro && b.hablando === true,
    });
    return res.status(200).json({ ok: true, actualizado });
  } catch (e) {
    return s.error(res, 500, 'error de BBDD');
  }
};
