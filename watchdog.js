#!/usr/bin/env node
// Watchdog de latidos de la Oficina Zeta (ver PROTOCOLO-AGENTICO.md §6).
//
// Supervisa GET /api/estado cada 2 min. Si un agente con tarea abierta lleva
// >6 min sin actividad (la oficina marca descanso a los 10), emite SOLO un
// latido vacío en su nombre: tipo "latido", sin tarea ni proyecto ni progreso
// ni ETA, para que la API herede su última asignación. Nunca inventa tarea,
// proyecto ni ETA, y nunca late por quien no tiene tarea abierta o declaró
// descanso reciente.
//
// Uso:
//   node watchdog.js           una pasada real
//   node watchdog.js --seco    una pasada en seco (lee y dice, no emite)
//   node watchdog.js --bucle   supervisión continua, autosupervisada: un
//                              proceso padre relanza al trabajador si muere
//                              (espera creciente, máx. 60 s). Pidfile en
//                              /tmp/oficina-watchdog.pid evita duplicados.
// Registro: /tmp/oficina-watchdog.log (sin secretos; el token se lee de
// .secreto-token, 600, y nunca se imprime ni se registra).
// Base alternativa: OFICINA_BASE=https://... node watchdog.js
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const BASE = (process.env.OFICINA_BASE || 'https://oficina-zeta-seven.vercel.app').replace(/\/$/, '');
const LOG = process.env.OFICINA_WATCHDOG_LOG || '/tmp/oficina-watchdog.log';
const PIDFILE = '/tmp/oficina-watchdog.pid';
const INTERVALO_MS = 2 * 60 * 1000; // comprobar cada 2 min
const UMBRAL_MIN = 6;               // rescatar tras >6 min sin latido
const SECO = process.argv.includes('--seco');

function registrar(linea) {
  const texto = `${new Date().toISOString()} ${linea}`;
  console.log(texto);
  try { fs.appendFileSync(LOG, texto + '\n'); } catch { /* el log nunca tumba al watchdog */ }
}

function leerToken() {
  return fs.readFileSync(path.join(__dirname, '.secreto-token'), 'utf8').trim();
}

// ¿Tiene el agente una tarea abierta según /api/estado?
// - Si la API expone tareaAbierta/trabajando, manda ese campo.
// - Si no: tarea declarada con texto real y último tipo distinto de "fin".
//   Un descanso declarado hace <=10 min es real (no se late); pasado ese
//   plazo el estado "descanso" puede ser solo falta de latido, y se rescata.
function tareaAbierta(a, edadMin) {
  if (typeof a.tareaAbierta === 'boolean') return a.tareaAbierta;
  if (typeof a.trabajando === 'boolean') return a.trabajando;
  if (a.ultimoTipo === 'fin') return false;
  const tarea = String(a.tarea || '').trim();
  if (!tarea || tarea === 'Sin tarea declarada') return false;
  if (a.estado === 'descanso' && edadMin <= 10) return false;
  return true;
}

async function emitirLatidoVacio(agenteId, token) {
  // Solo tipo y agente: sin proyectoId/tarea/progreso/etaMinutos. La API
  // hereda la última asignación; aquí no se inventa nada.
  const r = await fetch(`${BASE}/api/eventos`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-oficina-token': token },
    body: JSON.stringify({ tipo: 'latido', agenteId, estado: 'trabajando' }),
  });
  await r.text().catch(() => '');
  return r.status;
}

async function pasada() {
  let estado;
  try {
    const r = await fetch(`${BASE}/api/estado`, { headers: { 'cache-control': 'no-store' } });
    if (!r.ok) { registrar(`ERROR /api/estado HTTP ${r.status}; sin pasada`); return; }
    estado = await r.json();
  } catch (e) {
    registrar(`ERROR leyendo /api/estado: ${e.message}; sin pasada`);
    return;
  }
  const agentes = Array.isArray(estado.agentes) ? estado.agentes : [];
  const ahora = Date.now();
  let token = null;
  let rescatados = 0;
  for (const a of agentes) {
    const ts = a.ultimaActividad ? new Date(a.ultimaActividad).getTime() : 0;
    if (!ts) continue; // sin actividad conocida no hay nada que rescatar
    const edadMin = (ahora - ts) / 60000;
    if (edadMin <= UMBRAL_MIN) continue;
    if (!tareaAbierta(a, edadMin)) continue;
    if (SECO) {
      registrar(`SECO latiría por ${a.id}: tarea abierta, ${edadMin.toFixed(1)} min sin latido (no emitido)`);
      rescatados++;
      continue;
    }
    try {
      if (!token) token = leerToken();
      const status = await emitirLatidoVacio(a.id, token);
      registrar(`latido vacío para ${a.id}: ${edadMin.toFixed(1)} min sin latido -> HTTP ${status}`);
      if (status >= 200 && status < 300) rescatados++;
    } catch (e) {
      registrar(`ERROR latido para ${a.id}: ${e.message}`);
    }
  }
  registrar(`pasada ${SECO ? 'en seco ' : ''}completa: ${agentes.length} agentes, ${rescatados} ${SECO ? 'por rescatar' : 'rescatados'}`);
}

// --- Autosupervisión: el padre relanza al trabajador si muere ---
function supervisor() {
  try {
    const previo = Number(fs.readFileSync(PIDFILE, 'utf8').trim());
    if (previo && previo !== process.pid) {
      process.kill(previo, 0); // lanza si no existe
      console.error(`watchdog ya corriendo (pid ${previo}); no arranco otro`);
      process.exit(1);
    }
  } catch { /* sin pidfile o pid muerto: seguir */ }
  fs.writeFileSync(PIDFILE, String(process.pid));

  let espera = 1000;
  let hijo = null;
  let parando = false;
  const lanzar = () => {
    hijo = spawn(process.execPath, [__filename, '--bucle'], {
      env: { ...process.env, OFICINA_WATCHDOG_HIJO: '1' },
      stdio: 'inherit',
    });
    hijo.on('exit', (codigo, senal) => {
      if (parando) return;
      registrar(`trabajador watchdog caído (código ${codigo}, señal ${senal}); relanzo en ${espera / 1000} s`);
      setTimeout(lanzar, espera);
      espera = Math.min(espera * 2, 60000);
    });
    // Si vive >1 min, la espera de relanzamiento vuelve a empezar.
    setTimeout(() => { espera = 1000; }, 60000).unref();
  };
  const parar = () => {
    parando = true;
    try { fs.unlinkSync(PIDFILE); } catch { /* ya no estaba */ }
    if (hijo) hijo.kill('SIGTERM');
    process.exit(0);
  };
  process.on('SIGTERM', parar);
  process.on('SIGINT', parar);
  registrar(`watchdog supervisor pid ${process.pid}: trabajador cada ${INTERVALO_MS / 60000} min, umbral ${UMBRAL_MIN} min`);
  lanzar();
}

async function trabajador() {
  await pasada();
  if (process.argv.includes('--bucle')) {
    setInterval(() => { pasada().catch(e => registrar(`ERROR pasada: ${e.message}`)); }, INTERVALO_MS);
  }
}

if (process.argv.includes('--bucle') && !process.env.OFICINA_WATCHDOG_HIJO && !SECO) {
  supervisor();
} else {
  trabajador().catch(e => { registrar(`ERROR fatal: ${e.message}`); process.exit(1); });
}
