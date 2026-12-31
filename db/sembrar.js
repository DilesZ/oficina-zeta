// Siembra Neon desde estado.json. Uso (con la cadena SOLO en el entorno):
//   DATABASE_URL=... node db/sembrar.js
// No pongas la cadena en el repo ni en el chat.
const fs = require('fs');
const path = require('path');
const { neon } = require('@neondatabase/serverless');

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('Falta DATABASE_URL en el entorno');
  const sql = neon(process.env.DATABASE_URL);
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  for (const sentencia of schema.split(';').map(s => s.trim()).filter(Boolean)) {
    await sql.query(sentencia);
  }
  const estado = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'estado.json'), 'utf8'));
  for (const p of estado.proyectos) {
    await sql`insert into proyectos (id, nombre, descripcion, estado, ultima_actividad, siguiente_paso, url, color, diagrama)
      values (${p.id}, ${p.nombre}, ${p.descripcion}, ${p.estado}, ${p.ultimaActividad}, ${p.siguientePaso}, ${p.url}, ${p.color}, ${JSON.stringify(p.diagrama)}::jsonb)
      on conflict (id) do update set nombre=excluded.nombre, descripcion=excluded.descripcion,
        estado=excluded.estado, ultima_actividad=excluded.ultima_actividad,
        siguiente_paso=excluded.siguiente_paso, url=excluded.url, color=excluded.color, diagrama=excluded.diagrama`;
  }
  for (const a of estado.agentes) {
    await sql`insert into agentes (id, nombre, rol, color, mesa)
      values (${a.id}, ${a.nombre}, ${a.rol}, ${a.color}, ${a.mesa})
      on conflict (id) do update set nombre=excluded.nombre, rol=excluded.rol, color=excluded.color, mesa=excluded.mesa`;
    await sql`insert into eventos (tipo, agente_id, proyecto_id, estado, tarea)
      values ('tarea', ${a.id}, ${a.proyecto}, ${a.estado}, ${a.tarea})`;
  }
  console.log('Sembrado:', estado.agentes.length, 'agentes,', estado.proyectos.length, 'proyectos');
}
main().catch(e => { console.error(e.message); process.exit(1); });
