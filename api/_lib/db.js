// Acceso a Neon. La cadena vive SOLO en la variable de entorno DATABASE_URL
// de Vercel. Sin ella, la API sirve la foto estado.json (modo local/demo).
let sql = null;
function getSql() {
  if (!process.env.DATABASE_URL) return null;
  if (!sql) {
    const { neon } = require('@neondatabase/serverless');
    sql = neon(process.env.DATABASE_URL);
  }
  return sql;
}
// Migración idempotente de la cuenta atrás: columnas de estimación en
// eventos. Se ejecuta una vez por instancia, al primer uso de la API.
let migracion = null;
function asegurarColumnas(sql) {
  if (!migracion) {
    migracion = (async () => {
      await sql`alter table eventos add column if not exists eta_minutos int`;
      await sql`alter table eventos add column if not exists termina_en timestamptz`;
    })().catch(e => { migracion = null; throw e; });
  }
  return migracion;
}
module.exports = { getSql, asegurarColumnas };
