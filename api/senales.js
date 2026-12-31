// /api/senales — señalización WebRTC por sondeo (sesión obligatoria).
// La voz va P2P entre navegadores; aquí solo viajan oferta/respuesta/ICE.
// POST {para, tipo:'oferta'|'respuesta'|'ice'|'salir', payload} -> {ok, id}.
//        Solo si emisor y receptor tienen presencia fresca (<15 s) en la
//        sala 'reuniones'; si no, 409. Payload: objeto JSON ≤16 KB.
// GET ?desde=N -> {senales: [{id, de, tipo, payload}], ultimo} con las
//        señales para mí de id > N y del último minuto (máx. 100 por
//        respuesta; 'ultimo' es el cursor para la siguiente llamada).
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
      const url = new URL(req.url || '/', 'http://oficina.local');
      const desdeCrudo = Number(url.searchParams.get('desde'));
      const desde = Number.isSafeInteger(desdeCrudo) && desdeCrudo > 0 ? desdeCrudo : 0;
      return res.status(200).json(await s.listarSenales(sql, yo.id, desde));
    }

    if (!s.origenValido(req)) return s.error(res, 403, 'origen no válido');
    const b = s.cuerpo(req);
    if (!b) return s.error(res, 400, 'cuerpo JSON no válido');
    if (typeof b.para !== 'string' || !b.para || b.para.length > 64) {
      return s.error(res, 400, 'falta para (id de la persona destinataria)');
    }
    if (b.para === yo.id) return s.error(res, 400, 'no puedes enviarte señales a ti');
    if (!s.TIPOS_SENAL.includes(b.tipo)) {
      return s.error(res, 400, `tipo debe ser uno de: ${s.TIPOS_SENAL.join(', ')}`);
    }
    const payload = s.payloadValido(b.payload);
    if (payload === null) {
      return s.error(res, 400, `payload debe ser un objeto JSON de ≤${s.PAYLOAD_MAX} bytes`);
    }
    const id = await s.enviarSenal(sql, yo.id, b.para, b.tipo, payload);
    if (id === null) {
      return s.error(res, 409,
        'emisor y receptor deben estar en la sala de reuniones con presencia fresca');
    }
    return res.status(201).json({ ok: true, id });
  } catch (e) {
    return s.error(res, 500, 'error de BBDD');
  }
};
