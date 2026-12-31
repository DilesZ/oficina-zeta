// POST /api/eventos — protegido con clave secreta en variable de entorno
// OFICINA_TOKEN (cabecera x-oficina-token). Nada de secretos en el repo.
// Cuerpo: {tipo, agenteId, proyectoId, estado, tarea, progreso, enlace}
const { getSql } = require('./_lib/db');

const TIPOS = ['latido', 'tarea', 'progreso', 'fin'];
const ESTADOS = ['trabajando', 'reunion', 'descanso'];

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'solo POST' });
  const token = process.env.OFICINA_TOKEN;
  if (!token) return res.status(503).json({ ok: false, error: 'OFICINA_TOKEN no configurado' });
  if (req.headers['x-oficina-token'] !== token) {
    return res.status(401).json({ ok: false, error: 'token inválido' });
  }
  const sql = getSql();
  if (!sql) return res.status(503).json({ ok: false, error: 'DATABASE_URL no configurado' });

  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = null; } }
  if (!b || !b.agenteId) return res.status(400).json({ ok: false, error: 'falta agenteId' });
  const tipo = TIPOS.includes(b.tipo) ? b.tipo : 'latido';
  const estado = ESTADOS.includes(b.estado) ? b.estado : 'trabajando';
  const tarea = String(b.tarea || '').slice(0, 280);
  const progreso = Number.isFinite(b.progreso)
    ? Math.max(0, Math.min(100, Math.round(b.progreso))) : null;
  const enlace = b.enlace && /^https:\/\//.test(b.enlace) ? String(b.enlace).slice(0, 500) : null;

  try {
    // Alta perezosa del agente/proyecto si aún no existen en el catálogo.
    await sql`insert into agentes (id, nombre, rol, color, mesa)
              values (${b.agenteId}, ${b.nombre || b.agenteId}, ${b.rol || 'Agente'},
                      ${b.color || '#5b3a9e'}, ${Number.isInteger(b.mesa) ? b.mesa : 0})
              on conflict (id) do nothing`;
    if (b.proyectoId) {
      await sql`insert into proyectos (id, nombre)
                values (${b.proyectoId}, ${b.proyectoId})
                on conflict (id) do nothing`;
    }
    const filas = await sql`
      insert into eventos (tipo, agente_id, proyecto_id, estado, tarea, progreso, enlace)
      values (${tipo}, ${b.agenteId}, ${b.proyectoId || null}, ${estado}, ${tarea}, ${progreso}, ${enlace})
      returning id, ts`;
    return res.status(201).json({ ok: true, id: filas[0].id, ts: filas[0].ts });
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'error de BBDD' });
  }
};
