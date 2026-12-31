// Contador luminoso de tokens: UI + refresco en sitio sin recarga.
const { chromium } = require('/home/hatch/workspace/verificacion-movil/node_modules/playwright');
const { spawn } = require('child_process');
const path = require('path');
const DIR = path.join(__dirname, '..');
const PUERTO = 8171;
const esperar = ms => new Promise(r => setTimeout(r, ms));
let promo = 8916;
function estado() {
  return {
    actualizado: new Date().toISOString(), fuente: 'neon', nota: 'mock',
    agentes: [{ id: 'zeta', nombre: 'Zeta', rol: 'Coordinador', mesa: 0, proyecto: 'oficina-zeta', color: '#e11d48', estado: 'trabajando', tarea: 'Tokens', progreso: 50 }],
    proyectos: [{ id: 'oficina-zeta', nombre: 'Oficina Zeta', color: '#7c3aed', diagrama: [{ etiqueta: 'Avance', valor: 80 }] }],
    tokens: { semanalUsadoPct: 100, semanalReinicia: '2027-01-05T08:14:00+01:00', promoRestantesMillones: promo, promoUsadoPct: 1, actualizado: '2026-12-31T17:48:00+01:00' },
  };
}
(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PUERTO)], { cwd: DIR, stdio: 'ignore' });
  await esperar(800);
  const nav = await chromium.launch();
  const errores = [];
  for (const [nombre, vp] of [['pc', { width: 1440, height: 900 }], ['movil', { width: 390, height: 844 }]]) {
    promo = 8916;
    const ctx = await nav.newContext({ viewport: vp, serviceWorkers: 'block' });
    const pag = await ctx.newPage();
    pag.on('pageerror', e => errores.push(nombre + ': ' + e.message));
    await pag.route('**/api/estado', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(estado()) }));
    await pag.goto(`http://127.0.0.1:${PUERTO}/`, { waitUntil: 'networkidle' });
    await esperar(2500);
    const txt = await pag.locator('.oz-tokens').innerText();
    console.log(nombre, JSON.stringify(txt.replace(/\n/g, ' | ')));
    if (!txt.includes('0 % libre') || !txt.includes('8.916 M') || !txt.includes('no caducan')) throw new Error('contador incompleto ' + nombre);
    await pag.screenshot({ path: path.join(__dirname, 'tokens-' + nombre + '.png') });
    if (nombre === 'pc') {
      promo = 8900; // cambio en refresco: debe verse sin recargar
      await pag.bringToFront(); await esperar(11000);
      const txt2 = await pag.locator('.oz-tokens').innerText();
      console.log('refresco', JSON.stringify(txt2.replace(/\n/g, ' | ')));
      if (!txt2.includes('8.900 M')) throw new Error('refresco tokens no aplicado');
    }
    await ctx.close();
  }
  await nav.close(); srv.kill();
  if (errores.length) throw new Error('errores: ' + errores.join('; '));
  console.log('TOKENS OK');
})().catch(e => { console.error(e); process.exit(1); });
