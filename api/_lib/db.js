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
module.exports = { getSql };
