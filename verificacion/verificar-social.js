// Dos sesiones Playwright: registro, verse en oficina (3ª persona MMO),
// sala de reuniones con micrófono falso y WebRTC entre ambas.
// API simulada en memoria con el mismo contrato que api/cuentas|presencia|senales.
const { chromium } = require('/home/hatch/workspace/verificacion-movil/node_modules/playwright');
const { spawn } = require('child_process');
const path = require('path');
const DIR = path.join(__dirname, '..');
const PUERTO = 8157;
const esperar = ms => new Promise(r => setTimeout(r, ms));

const usuarios = new Map(); // usuario -> {id,usuario,nombre,rol,pass}
const sesiones = new Map(); // token -> usuario
const presencia = new Map(); // id -> persona
let senales = []; let seqSenal = 0; let seqUser = 0;

async function mockApi(route) {
  const req = route.request();
  const url = new URL(req.url());
  const cookie = (req.headers()['cookie'] || '').match(/oz_sesion=([^;]+)/);
  const yo = cookie ? sesiones.get(cookie[1]) : null;
  const json = (status, obj, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers, body: JSON.stringify(obj) });
  if (url.pathname === '/api/estado') return json(200, require('../estado.json'));
  if (url.pathname === '/api/cuentas') {
    if (req.method() === 'GET') return json(200, { usuario: yo ? pub(yo) : null });
    const b = req.postDataJSON();
    if (b.accion === 'logout') { if (cookie) sesiones.delete(cookie[1]); return json(200, { ok: true, usuario: null }); }
    if (b.accion === 'registro') {
      if (usuarios.has(b.usuario)) return json(409, { ok: false, error: 'ese usuario ya existe' });
      const u = { id: 'u' + (++seqUser), usuario: b.usuario, nombre: b.nombre || b.usuario, rol: seqUser === 1 ? 'admin' : 'invitado', pass: b.contrasena };
      usuarios.set(b.usuario, u);
      const t = 'tok' + u.id; sesiones.set(t, u);
      return json(201, { ok: true, usuario: pub(u) }, { 'set-cookie': `oz_sesion=${t}; HttpOnly; Path=/` });
    }
    const u = usuarios.get(b.usuario);
    if (!u || u.pass !== b.contrasena) return json(401, { ok: false, error: 'usuario o contraseña incorrectos' });
    const t = 'tok' + u.id; sesiones.set(t, u);
    return json(200, { ok: true, usuario: pub(u) }, { 'set-cookie': `oz_sesion=${t}; HttpOnly; Path=/` });
  }
  if (!yo) return json(401, { ok: false, error: 'sin sesión' });
  if (url.pathname === '/api/presencia') {
    if (req.method() === 'POST') {
      const b = req.postDataJSON();
      presencia.set(yo.id, { id: yo.id, usuario: yo.usuario, nombre: yo.nombre, rol: yo.rol, x: b.x, z: b.z, yaw: b.yaw, sala: b.sala, micro: !!b.micro, hablando: !!b.hablando, actualizado: new Date().toISOString(), ts: Date.now() });
      return json(200, { ok: true });
    }
    const personas = [...presencia.values()].filter(p => Date.now() - p.ts < 15000);
    return json(200, { personas });
  }
  if (url.pathname === '/api/senales') {
    if (req.method() === 'POST') {
      const b = req.postDataJSON();
      senales.push({ id: ++seqSenal, de: yo.id, para: b.para, tipo: b.tipo, payload: b.payload });
      return json(201, { ok: true, id: seqSenal });
    }
    const desde = Number(url.searchParams.get('desde') || 0);
    const mias = senales.filter(s => s.para === yo.id && s.id > desde);
    return json(200, { senales: mias, ultimo: mias.length ? mias[mias.length - 1].id : desde });
  }
  return json(404, { ok: false });
}
const pub = u => ({ id: u.id, usuario: u.usuario, nombre: u.nombre, rol: u.rol });

(async () => {
  const servidor = spawn('python3', ['-m', 'http.server', String(PUERTO)], { cwd: DIR, stdio: 'ignore' });
  await esperar(800);
  const browser = await chromium.launch({
    executablePath: '/home/hatch/workspace/verificacion-movil/chrome-linux64/chrome',
    args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });
  const errores = [];
  const nuevaSesion = async () => {
    const ctx = await browser.newContext({ viewport: { width: 800, height: 500 }, permissions: ['microphone'] });
    await ctx.route('**/api/**', mockApi);
    const page = await ctx.newPage();
    page.on('pageerror', e => errores.push(String(e)));
    await page.goto(`http://127.0.0.1:${PUERTO}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.ozs-btn-cuenta',{timeout:120000,state:'attached'}); await esperar(1000);
    return page;
  };
  const registrar = async (page, usuario, nombre) => {
    await page.locator('.ozs-btn-cuenta').click();
    await esperar(500);
    const crear = page.locator('button', { hasText: /^Crear cuenta$/ }).first();
    if (await crear.count()) { await crear.click(); await esperar(300); }
    await page.locator('input[name="usuario"], input[autocomplete="username"]').first().fill(usuario);
    const nombreInput = page.locator('input[name="nombre"]').first();
    if (await nombreInput.count()) await nombreInput.fill(nombre);
    await page.locator('input[type="password"]').first().fill('clave-segura-123');
    await page.locator('button', { hasText: /Crear cuenta y entrar/i }).click();
    await esperar(2500);
  };
  try {
    const a = await nuevaSesion();
    const b = await nuevaSesion();
    await registrar(a, 'david', 'David');
    await registrar(b, 'amiga', 'Amiga');
    await esperar(3000);
    const infoA = await a.evaluate(() => window.__oficinaZeta.info());
    const infoB = await b.evaluate(() => window.__oficinaZeta.info());
    console.log('A:', JSON.stringify(infoA));
    console.log('B:', JSON.stringify(infoB));
    if (!infoA.avatarPropio || infoA.nombrePropio !== 'David') throw new Error('Avatar/nombre propio de David mal');
    if (infoA.personas < 1 || infoB.personas < 1) throw new Error('No se ven entre sí');
    await a.screenshot({ path: path.join(__dirname, 'social-tercera-persona.png') });
    // A reuniones y voz en ambas
    for (const page of [a, b]) {
      await page.evaluate(() => window.__oficinaZeta.teletransportar('reuniones'));
    }
    await esperar(3500);
    for (const page of [a, b]) {
      const btn = page.locator('button', { hasText: /Unirme con voz/i }).first();
      if (!(await btn.count())) throw new Error('Sin botón Unirme con voz');
      await btn.click();
      await esperar(1500);
    }
    await esperar(8000);
    const textoA = await a.evaluate(() => document.body.innerText);
    const textoB = await b.evaluate(() => document.body.innerText);
    console.log('A reuniones:', /Amiga/.test(textoA), '| B reuniones:', /David/.test(textoB));
    await a.screenshot({ path: path.join(__dirname, 'social-reuniones-voz.png') });
    const audios = await a.evaluate(() => [...document.querySelectorAll('audio')].map(x => ({ src: !!x.srcObject, paused: x.paused })));
    console.log('audios remotos en A:', JSON.stringify(audios));
    console.log('errores página:', errores.length, errores.slice(0, 5));
    if (errores.length) throw new Error('Errores de página');
    console.log('SOCIAL OK');
  } finally {
    await browser.close();
    servidor.kill();
  }
})().catch(e => { console.error('FALLO', e.message); process.exit(1); });
