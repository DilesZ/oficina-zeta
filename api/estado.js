// GET /api/estado — público, solo lectura.
// Con DATABASE_URL (Neon): último evento por agente + catálogo de proyectos.
// Sin BBDD o sin eventos: foto estado.json del repo. La web no cambia.
const foto = require('../estado.json');
const { getSql, asegurarColumnas } = require('./_lib/db');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const sql = getSql();
  if (!sql) {
    return res.status(200).send(JSON.stringify({ ...foto, fuente: 'foto-estado.json' }));
  }
  try {
    await asegurarColumnas(sql);
    const agentes = await sql`
      select a.id, a.nombre, a.rol, a.color, a.mesa,
             e.proyecto_id as proyecto, e.estado, e.tarea, e.progreso, e.enlace, e.ts,
             e.tipo, e.eta_minutos, e.termina_en, ini.ts as tarea_desde
      from agentes a
      left join lateral (
        select * from eventos where agente_id = a.id order by ts desc limit 1
      ) e on true
      left join lateral (
        select ts from eventos
        where agente_id = a.id and tipo = 'tarea' and tarea = e.tarea
        order by ts desc limit 1
      ) ini on true
      order by a.mesa`;
    if (!agentes.length) {
      return res.status(200).send(JSON.stringify({ ...foto, fuente: 'foto-sin-sembrar' }));
    }
    const proyectos = await sql`
      select id, nombre, descripcion, estado, ultima_actividad as "ultimaActividad",
             siguiente_paso as "siguientePaso", url, color, diagrama
      from proyectos order by nombre`;
    const ahora = Date.now();
    let actualizado = foto.actualizado;
    const lista = agentes.map(a => {
      const ts = a.ts ? new Date(a.ts).getTime() : 0;
      if (ts && (!actualizado || ts > new Date(actualizado).getTime())) {
        actualizado = new Date(ts).toISOString();
      }
      const sinLatido = !ts || ahora - ts > 10 * 60 * 1000;
      return {
        id: a.id, nombre: a.nombre, rol: a.rol, color: a.color, mesa: a.mesa,
        proyecto: a.proyecto || (proyectos[0] && proyectos[0].id) || null,
        estado: sinLatido ? 'descanso' : (a.estado || 'trabajando'),
        tarea: a.tarea || 'Sin tarea declarada',
        progreso: a.progreso, enlace: a.enlace,
        ultimoTipo: a.tipo || null,
        etaMinutos: a.eta_minutos,
        terminaEn: a.termina_en ? new Date(a.termina_en).toISOString() : null,
        tareaDesde: (a.tarea_desde || a.ts) ? new Date(a.tarea_desde || a.ts).toISOString() : null,
        ultimaActividad: a.ts ? new Date(a.ts).toISOString() : null,
      };
    });
    return res.status(200).send(JSON.stringify({
      actualizado,
      nota: 'Estado en vivo desde Neon: último evento declarado por cada agente; la cuenta atrás es la estimación que declara cada agente. Sin latido en 10 min, el agente figura en descanso.',
      fuente: 'neon',
      agentes: lista,
      proyectos,
    }));
  } catch (e) {
    return res.status(200).send(JSON.stringify({ ...foto, fuente: 'foto-error-bbdd' }));
  }
};
