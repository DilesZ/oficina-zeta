// Capa de datos enchufable de Oficina Zeta.
// Hoy: /api/estado (función Vercel que sirve la foto) con caída a estado.json.
// Mañana: la misma /api/estado leyendo de una BBDD (Neon/Supabase) sin tocar la web.
//
// Contrato de eventos (lo que un agente real emitiría a POST /api/eventos):
// { tipo:'latido'|'tarea'|'progreso'|'fin', agenteId, proyectoId, estado,
//   tarea, progreso:0-100, enlace, ts:ISO }
// GET /api/estado devuelve { actualizado, nota, agentes:[...], proyectos:[...] }
// con el mismo esquema que estado.json. Ver ARQUITECTURA.md.

const FUENTES = ['/api/estado', 'estado.json'];

export async function cargarEstado() {
  for (const url of FUENTES) {
    try {
      const r = await fetch(url, { cache: 'no-store' });
      if (!r.ok) continue;
      const datos = await r.json();
      if (datos && Array.isArray(datos.agentes) && Array.isArray(datos.proyectos)) {
        return { estado: datos, fuente: url };
      }
    } catch { /* siguiente fuente */ }
  }
  throw new Error('No se pudo cargar el estado ni de /api/estado ni de estado.json');
}

// Polling suave: avisa solo si cambia `actualizado`. Devuelve función para parar.
export function vigilarEstado({ cadaMs = 5000, onCambio } = {}) {
  let ultimo = null;
  let vivo = true;
  const tick = async () => {
    if (!vivo) return;
    try {
      const { estado, fuente } = await cargarEstado();
      if (ultimo && estado.actualizado !== ultimo) onCambio && onCambio(estado, fuente);
      ultimo = estado.actualizado;
    } catch { /* sin red: se reintenta en el siguiente tick */ }
    if (vivo) setTimeout(tick, cadaMs);
  };
  tick();
  return () => { vivo = false; };
}
