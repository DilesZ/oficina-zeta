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
      await sql`create table if not exists tokens_muse (
        id int primary key check (id = 1),
        semanal_usado_pct numeric not null,
        semanal_reinicia timestamptz not null,
        promo_restantes_millones numeric not null,
        promo_usado_pct numeric not null,
        actualizado timestamptz not null default now())`;
      // Tipos 'pieza'/'aviso' (registro de piezas publicadas y avisos de
      // coordinador): relaja el check de tipo si aún es el antiguo.
      await sql`do $$ declare c record; begin
        for c in select conname from pg_constraint
          where conrelid = 'eventos'::regclass and contype = 'c'
            and pg_get_constraintdef(oid) like '%tipo%'
            and pg_get_constraintdef(oid) not like '%pieza%'
        loop execute 'alter table eventos drop constraint ' || quote_ident(c.conname); end loop;
        if not exists (select 1 from pg_constraint
          where conrelid = 'eventos'::regclass and conname = 'eventos_tipo_check') then
          alter table eventos add constraint eventos_tipo_check
            check (tipo in ('latido','tarea','progreso','fin','pieza','aviso'));
        end if;
      end $$`;
    })().catch(e => { migracion = null; throw e; });
  }
  return migracion;
}
module.exports = { getSql, asegurarColumnas };
