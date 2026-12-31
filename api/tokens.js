// Tokens de Muse: GET público, POST protegido con OFICINA_TOKEN.
// No hay API pública automática de Muse: Zeta actualiza estos valores
// con actualizar-tokens.js cuando consulta el estado de la cuenta.
const { getSql, asegurarColumnas } = require('./_lib/db');
const DEFECTO = {
  semanalUsadoPct: 100, semanalReinicia: '2027-01-05T08:14:00+01:00',
  promoRestantesMillones: 8916, promoUsadoPct: 1,
  actualizado: '2026-12-31T17:48:00+01:00',
};
const pct = v => Number.isFinite(Number(v)) ? Math.max(0, Math.min(100, Number(v))) : null;
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const sql = getSql();
  if (req.method === 'GET') {
    if (!sql) return res.status(200).json({ tokens: DEFECTO, fuente: 'defecto' });
    try {
      await asegurarColumnas(sql);
      const f = await sql`select semanal_usado_pct, semanal_reinicia,
        promo_restantes_millones, promo_usado_pct, actualizado
        from tokens_muse where id = 1`;
      if (!f.length) return res.status(200).json({ tokens: DEFECTO, fuente: 'defecto-sin-sembrar' });
      const t = f[0];
      return res.status(200).json({ fuente: 'neon', tokens: {
        semanalUsadoPct: Number(t.semanal_usado_pct),
        semanalReinicia: new Date(t.semanal_reinicia).toISOString(),
        promoRestantesMillones: Number(t.promo_restantes_millones),
        promoUsadoPct: Number(t.promo_usado_pct),
        actualizado: new Date(t.actualizado).toISOString(),
      }});
    } catch { return res.status(200).json({ tokens: DEFECTO, fuente: 'defecto-error-bbdd' }); }
  }
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'solo GET/POST' });
  const token = process.env.OFICINA_TOKEN;
  if (!token) return res.status(503).json({ ok: false, error: 'OFICINA_TOKEN no configurado' });
  if (req.headers['x-oficina-token'] !== token) return res.status(401).json({ ok: false, error: 'token inválido' });
  if (!sql) return res.status(503).json({ ok: false, error: 'DATABASE_URL no configurado' });
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = null; } }
  b = b || {};
  const semanal = pct(b.semanalUsadoPct), promoPct = pct(b.promoUsadoPct);
  const promoM = Number.isFinite(Number(b.promoRestantesMillones)) && Number(b.promoRestantesMillones) >= 0
    ? Number(b.promoRestantesMillones) : null;
  const reinicia = b.semanalReinicia && Number.isFinite(new Date(b.semanalReinicia).getTime())
    ? new Date(b.semanalReinicia).toISOString() : null;
  if (semanal === null && promoPct === null && promoM === null && !reinicia) {
    return res.status(400).json({ ok: false, error: 'sin campos válidos' });
  }
  try {
    await asegurarColumnas(sql);
    const f = await sql`
      insert into tokens_muse (id, semanal_usado_pct, semanal_reinicia,
        promo_restantes_millones, promo_usado_pct, actualizado)
      values (1, ${semanal ?? DEFECTO.semanalUsadoPct},
        ${reinicia || DEFECTO.semanalReinicia},
        ${promoM ?? DEFECTO.promoRestantesMillones},
        ${promoPct ?? DEFECTO.promoUsadoPct}, now())
      on conflict (id) do update set
        semanal_usado_pct = coalesce(${semanal}, tokens_muse.semanal_usado_pct),
        semanal_reinicia = coalesce(${reinicia}, tokens_muse.semanal_reinicia),
        promo_restantes_millones = coalesce(${promoM}, tokens_muse.promo_restantes_millones),
        promo_usado_pct = coalesce(${promoPct}, tokens_muse.promo_usado_pct),
        actualizado = now()
      returning actualizado`;
    return res.status(200).json({ ok: true, actualizado: new Date(f[0].actualizado).toISOString() });
  } catch { return res.status(500).json({ ok: false, error: 'error de BBDD' }); }
};
module.exports.DEFECTO = DEFECTO;
