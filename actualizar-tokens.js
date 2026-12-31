#!/usr/bin/env node
// Actualiza los tokens de Muse que muestra la oficina.
// No hay API pública automática: Zeta consulta el estado y ejecuta esto.
// Uso: node actualizar-tokens.js <semanalUsadoPct> <semanalReiniciaISO> <promoRestantesMillones> <promoUsadoPct>
// Ej.: node actualizar-tokens.js 100 2027-01-05T08:14:00+01:00 8916 1
// El token se lee de .secreto-token (600, fuera del repo); nunca se imprime.
const fs = require('fs');
const path = require('path');
async function main() {
  const [semanalUsadoPct, semanalReinicia, promoRestantesMillones, promoUsadoPct] = process.argv.slice(2);
  if (!semanalUsadoPct) { console.error('Uso: node actualizar-tokens.js <semanalUsadoPct> <reiniciaISO> <promoMillones> <promoUsadoPct>'); process.exit(1); }
  const token = fs.readFileSync(path.join(__dirname, '.secreto-token'), 'utf8').trim();
  const r = await fetch('https://oficina-zeta-seven.vercel.app/api/tokens', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-oficina-token': token },
    body: JSON.stringify({
      semanalUsadoPct: Number(semanalUsadoPct), semanalReinicia,
      promoRestantesMillones: Number(promoRestantesMillones), promoUsadoPct: Number(promoUsadoPct),
    }),
  });
  console.log(r.status, JSON.stringify(await r.json().catch(() => ({}))));
  if (!r.ok) process.exit(1);
}
main().catch(e => { console.error(e.message); process.exit(1); });
