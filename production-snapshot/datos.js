// Capa de datos enchufable de Oficina Zeta.
// /api/estado lee de Neon; caída a estado.json. Refrescos en segundo plano:
// nunca recargan la página ni muestran carga; solo avisan si el contenido
// (timeout amplio, 10 s: en móviles lentos un timeout corto abortaba cada
// refresco y el estado se quedaba congelado)
// (agentes/proyectos) cambió de verdad, no por la marca de tiempo.
//
// Contrato de eventos (POST /api/eventos):
// { tipo:'latido'|'tarea'|'progreso'|'fin', agenteId, proyectoId, estado,
//   tarea, progreso:0-100, enlace, etaMinutos?, terminaEn?, ts:ISO }
// etaMinutos/terminaEn: estimación declarada de fin de la tarea actual;
// /api/estado la devuelve por agente con tareaDesde para la cuenta atrás.
// GET /api/estado devuelve { actualizado, nota, agentes:[...], proyectos:[...] }

const FUENTES = ['/api/estado', 'estado.json'];
// Roster canónico: ids fuera de esta lista son basura de eventos mal
// formados y no se pintan ni en la escena ni en la lista de agentes.
const ROSTER = new Set(['zeta','graficos-3d','curriculo','qa','musica','datos','interfaz','publicacion','zona-medio','zona-ingles','personajes','dominio','rendimiento','accesibilidad','game-feel','eso','orquestador']);
const limpiar = datos => { datos.agentes = (datos.agentes || []).filter(a => ROSTER.has(a.id)); return datos; };
const CLAVE_CACHE = 'oficina-zeta-estado';

export function estadoCacheado() {
  try {
    const datos = JSON.parse(localStorage.getItem(CLAVE_CACHE) || 'null');
    if (datos && Array.isArray(datos.agentes) && Array.isArray(datos.proyectos)) return limpiar(datos);
  } catch { /* sin caché */ }
  return null;
}

function guardarCache(estado) {
  try { localStorage.setItem(CLAVE_CACHE, JSON.stringify(estado)); } catch { /* lleno */ }
}

export async function cargarEstado() {
  for (const url of FUENTES) {
    try {
      const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (!r.ok) continue;
      const datos = await r.json();
      if (datos && Array.isArray(datos.agentes) && Array.isArray(datos.proyectos)) {
        limpiar(datos); guardarCache(datos);
        return { estado: datos, fuente: url };
      }
    } catch { /* siguiente fuente */ }
  }
  throw new Error('No se pudo cargar el estado ni de /api/estado ni de estado.json');
}

const firma = estado => JSON.stringify([estado.agentes, estado.proyectos, estado.tokens]);

// Polling en segundo plano: avisa solo si agentes/proyectos cambiaron.
// Si la API tarda o falla, se mantiene lo pintado y se reintenta.
export function vigilarEstado({ cadaMs = 5000, inicial = null, onCambio } = {}) {
  let ultimaFirma = inicial ? firma(inicial) : null;
  let vivo = true;
  const tick = async () => {
    if (!vivo) return;
    if (!document.hidden) {
      try {
        const { estado, fuente } = await cargarEstado();
        const f = firma(estado);
        if (ultimaFirma !== null && f !== ultimaFirma && onCambio) onCambio(estado, fuente);
        ultimaFirma = f;
      } catch { /* sin red: se mantiene lo anterior */ }
    }
    if (vivo) setTimeout(tick, cadaMs);
  };
  setTimeout(tick, cadaMs);
  return () => { vivo = false; };
}
