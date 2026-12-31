// Cuenta atrás de la tarea actual de un agente.
// La estimación la declara el propio agente (etaMinutos/terminaEn en su
// evento); esto solo la pinta. Sin estimación, en descanso o con la tarea
// terminada no hay cuenta atrás: no se finge precisión que no existe.

function dos(n) { return String(n).padStart(2, '0'); }

// Segundos -> "42:10" (<1 h) o "1:05 h" (>=1 h).
export function formatoDuracion(segundos) {
  const s = Math.max(0, Math.round(segundos));
  if (s >= 3600) return Math.floor(s / 3600) + ':' + dos(Math.floor((s % 3600) / 60)) + ' h';
  return dos(Math.floor(s / 60)) + ':' + dos(s % 60);
}

// Devuelve { texto, clase } o null si no aplica.
// clase: 'normal' | 'urgente' (último minuto) | 'vencido' (pasó la estimación).
export function cuentaAtras(agente, ahoraMs = Date.now()) {
  if (!agente || !agente.terminaEn) return null;
  if (agente.estado === 'descanso') return null;
  if (agente.ultimoTipo === 'fin') return null;
  if (Number.isFinite(agente.progreso) && agente.progreso >= 100) return null;
  const fin = new Date(agente.terminaEn).getTime();
  if (!Number.isFinite(fin)) return null;
  const restaMs = fin - ahoraMs;
  if (restaMs < 0) {
    const rev = agente.revisionesEta ? ' · revisión auto ×' + agente.revisionesEta : '';
    return { texto: '+' + formatoDuracion(-restaMs / 1000) + ' · revisando estimación' + rev, clase: 'vencido' };
  }
  return {
    texto: '⏳ ' + formatoDuracion(restaMs / 1000) + ' est.',
    clase: restaMs <= 60 * 1000 ? 'urgente' : 'normal',
  };
}
