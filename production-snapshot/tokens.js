// Tokens de Muse de David: valores por defecto y formato compartido
// (UI y pantalla 3D). No hay API pública automática: Zeta actualiza los
// valores en Neon con actualizar-tokens.js al consultar el estado, y la
// oficina los lee de /api/estado (campo tokens).
export const TOKENS_DEFECTO = {
  semanalUsadoPct: 100,
  semanalReinicia: '2027-01-05T08:14:00+01:00',
  promoRestantesMillones: 8916,
  promoUsadoPct: 1,
  actualizado: '2026-12-31T17:48:00+01:00',
};
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
export function normalizarTokens(t) {
  const d = TOKENS_DEFECTO, o = t && typeof t === 'object' ? t : {};
  return {
    semanalUsadoPct: Math.max(0, Math.min(100, num(o.semanalUsadoPct, d.semanalUsadoPct))),
    semanalReinicia: o.semanalReinicia || d.semanalReinicia,
    promoRestantesMillones: Math.max(0, num(o.promoRestantesMillones, d.promoRestantesMillones)),
    promoUsadoPct: Math.max(0, Math.min(100, num(o.promoUsadoPct, d.promoUsadoPct))),
    actualizado: o.actualizado || d.actualizado,
  };
}
export const fmtMillones = m => {
  const [ent, dec] = String(Math.round(m * 10) / 10).split('.');
  return ent.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (dec ? ',' + dec : '');
};
export function fmtFechaTokens(iso) {
  const f = new Date(iso);
  if (Number.isNaN(f.getTime())) return String(iso || '—');
  return new Intl.DateTimeFormat('es-ES', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    timeZone: 'Europe/Madrid',
  }).format(f);
}
