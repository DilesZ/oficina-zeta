// POST /api/eventos — protegido con clave secreta en variable de entorno
// OFICINA_TOKEN (cabecera x-oficina-token). Nada de secretos en el repo.
// Cuerpo: {tipo, agenteId, proyectoId, estado, tarea, progreso, enlace,
//          etaMinutos?, terminaEn?, nombre?, rol?, color?, mesa?,
//          soloCatalogo?} — estimación declarada por el agente de cuándo
//          termina su tarea actual (cuenta atrás en la oficina).
// nombre/rol/color/mesa actualizan el catálogo del agente (alta de nuevos
// especialistas, cambio de rol o de mesa). Con soloCatalogo:true solo se
// toca el catálogo y no se inserta evento: no pisa la tarea en curso.
const { getSql, asegurarColumnas } = require('./_lib/db');

const TIPOS = ['latido', 'tarea', 'progreso', 'fin', 'pieza', 'aviso'];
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
  // Estimación de fin de tarea: terminaEn (ISO) manda; si no, etaMinutos
  // desde ahora. Un evento 'fin' limpia la cuenta atrás.
  let etaMinutos = Number.isFinite(b.etaMinutos)
    ? Math.max(1, Math.min(10080, Math.round(b.etaMinutos))) : null;
  let terminaEn = null;
  if (b.terminaEn) {
    const t = new Date(b.terminaEn).getTime();
    if (Number.isFinite(t) && t > Date.now() - 3600e3 && t < Date.now() + 7 * 24 * 3600e3) {
      terminaEn = new Date(t).toISOString();
      etaMinutos = Math.max(1, Math.round((t - Date.now()) / 60000));
    }
  } else if (etaMinutos) {
    terminaEn = new Date(Date.now() + etaMinutos * 60000).toISOString();
  }
  if (tipo === 'fin') { etaMinutos = null; terminaEn = null; }

  try {
    await asegurarColumnas(sql);
    // Latido honesto: si no declara tarea/proyecto, hereda la última
    // asignación real del agente. Nunca inventa ni pisa proyecto/tarea/ETA
    // (el fallo de hoy: latidos fijos reasignaban a todos a Reino).
    let proyectoId = b.proyectoId || null;
    let tareaFinal = tarea, estadoFinal = estado, progresoFinal = progreso;
    let etaFinal = etaMinutos, terminaFinal = terminaEn, enlaceFinal = enlace;
    if (tipo === 'latido' && !tarea && !proyectoId) {
      const prev = await sql`select proyecto_id, estado, tarea, progreso, enlace, eta_minutos, termina_en
        from eventos where agente_id = ${b.agenteId} and tipo not in ('pieza','aviso')
        order by ts desc limit 1`;
      if (prev.length) {
        proyectoId = prev[0].proyecto_id; tareaFinal = prev[0].tarea || '';
        estadoFinal = prev[0].estado || estadoFinal; progresoFinal = prev[0].progreso;
        enlaceFinal = prev[0].enlace; etaFinal = prev[0].eta_minutos;
        terminaFinal = prev[0].termina_en ? new Date(prev[0].termina_en).toISOString() : null;
      }
    }
    if (tipo === 'pieza' && progresoFinal === null) progresoFinal = 100;
    // Alta perezosa del agente/proyecto si aún no existen en el catálogo;
    // si el evento declara nombre/rol/color/mesa, el catálogo se actualiza
    // solo en esos campos (los no declarados quedan como estaban).
    const nombre = b.nombre ? String(b.nombre).slice(0, 60) : null;
    const rol = b.rol ? String(b.rol).slice(0, 80) : null;
    const color = b.color && /^#[0-9a-fA-F]{6}$/.test(b.color) ? b.color : null;
    const mesa = Number.isInteger(b.mesa) ? Math.max(0, Math.min(63, b.mesa)) : null;
    await sql`insert into agentes (id, nombre, rol, color, mesa)
              values (${b.agenteId}, ${nombre || b.agenteId}, ${rol || 'Agente'},
                      ${color || '#5b3a9e'}, ${mesa ?? 0})
              on conflict (id) do update set
                nombre = coalesce(${nombre}, agentes.nombre),
                rol = coalesce(${rol}, agentes.rol),
                color = coalesce(${color}, agentes.color),
                mesa = coalesce(${mesa}, agentes.mesa)`;
    if (b.soloCatalogo) return res.status(200).json({ ok: true, catalogo: b.agenteId });
    if (proyectoId) {
      await sql`insert into proyectos (id, nombre)
                values (${proyectoId}, ${proyectoId})
                on conflict (id) do nothing`;
    }
    const filas = await sql`
      insert into eventos (tipo, agente_id, proyecto_id, estado, tarea, progreso, enlace, eta_minutos, termina_en)
      values (${tipo}, ${b.agenteId}, ${proyectoId}, ${estadoFinal}, ${tareaFinal}, ${progresoFinal}, ${enlaceFinal}, ${etaFinal}, ${terminaFinal})
      returning id, ts, termina_en`;
    return res.status(201).json({ ok: true, id: filas[0].id, ts: filas[0].ts,
      terminaEn: filas[0].termina_en ? new Date(filas[0].termina_en).toISOString() : null });
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'error de BBDD' });
  }
};
