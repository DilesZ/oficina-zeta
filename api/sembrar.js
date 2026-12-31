// POST /api/sembrar — temporal, protegido con OFICINA_TOKEN.
// Crea tablas si faltan y siembra agentes/proyectos/eventos desde estado.json.
// Idempotente en catálogos; eventos de siembra solo si la tabla está vacía.
// Retirar este endpoint tras la siembra inicial.
const foto = require('../estado.json');
const { getSql } = require('./_lib/db');

const SENTENCIAS = [
  `create table if not exists agentes (
     id text primary key, nombre text not null, rol text not null,
     color text not null default '#5b3a9e', mesa int not null default 0)`,
  `create table if not exists proyectos (
     id text primary key, nombre text not null,
     descripcion text not null default '', estado text not null default '',
     ultima_actividad text not null default '', siguiente_paso text not null default '',
     url text, color text not null default '#5b3a9e',
     diagrama jsonb not null default '[]'::jsonb)`,
  `create table if not exists eventos (
     id bigserial primary key, ts timestamptz not null default now(),
     tipo text not null check (tipo in ('latido','tarea','progreso','fin')),
     agente_id text not null references agentes(id),
     proyecto_id text references proyectos(id),
     estado text not null default 'trabajando'
       check (estado in ('trabajando','reunion','descanso')),
     tarea text not null default '',
     progreso int check (progreso between 0 and 100), enlace text)`,
  `create index if not exists eventos_agente_ts on eventos (agente_id, ts desc)`,
];

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'solo POST' });
  if (!process.env.OFICINA_TOKEN || req.headers['x-oficina-token'] !== process.env.OFICINA_TOKEN) {
    return res.status(401).json({ ok: false, error: 'token inválido' });
  }
  const sql = getSql();
  if (!sql) return res.status(503).json({ ok: false, error: 'DATABASE_URL no configurado' });
  try {
    for (const s of SENTENCIAS) await sql.query(s);
    for (const p of foto.proyectos) {
      await sql`insert into proyectos (id, nombre, descripcion, estado, ultima_actividad, siguiente_paso, url, color, diagrama)
        values (${p.id}, ${p.nombre}, ${p.descripcion}, ${p.estado}, ${p.ultimaActividad}, ${p.siguientePaso}, ${p.url}, ${p.color}, ${JSON.stringify(p.diagrama)}::jsonb)
        on conflict (id) do update set nombre=excluded.nombre, descripcion=excluded.descripcion,
          estado=excluded.estado, ultima_actividad=excluded.ultima_actividad,
          siguiente_paso=excluded.siguiente_paso, url=excluded.url, color=excluded.color, diagrama=excluded.diagrama`;
    }
    for (const a of foto.agentes) {
      await sql`insert into agentes (id, nombre, rol, color, mesa)
        values (${a.id}, ${a.nombre}, ${a.rol}, ${a.color}, ${a.mesa})
        on conflict (id) do update set nombre=excluded.nombre, rol=excluded.rol, color=excluded.color, mesa=excluded.mesa`;
    }
    const conteo = await sql`select count(*)::int as n from eventos`;
    let eventos = 0;
    if (conteo[0].n === 0) {
      for (const a of foto.agentes) {
        await sql`insert into eventos (tipo, agente_id, proyecto_id, estado, tarea)
          values ('tarea', ${a.id}, ${a.proyecto}, ${a.estado}, ${a.tarea})`;
        eventos++;
      }
    }
    return res.status(200).json({ ok: true, agentes: foto.agentes.length, proyectos: foto.proyectos.length, eventosSembrados: eventos });
  } catch (e) {
    const detalle = String(e.message || '').replace(/postgres(?:ql)?:\/\/\S+/gi, '<url>').slice(0, 200);
    return res.status(500).json({ ok: false, error: 'error de BBDD', codigo: e.code || null, detalle });
  }
};
