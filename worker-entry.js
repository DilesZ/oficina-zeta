import worker from './worker.js';

const GOJO_ID = 'orquestador';
const ROSTER = new Set([
  'zeta', 'graficos-3d', 'curriculo', 'qa', 'musica', 'datos', 'interfaz',
  'publicacion', 'zona-medio', 'zona-ingles', 'personajes', 'dominio',
  'rendimiento', 'accesibilidad', 'game-feel', 'eso', GOJO_ID,
]);
const PENDIENTE = 'Bloqueada por Gojo; pendiente de reasignación';

function limite(texto, max = 280) {
  texto = String(texto || '').trim();
  return texto.length > max ? texto.slice(0, max - 1) + '…' : texto;
}

function peticionInterna(path, init = {}) {
  return new Request(`https://oficina-zeta.internal${path}`, init);
}

async function llamar(path, env, init = {}) {
  return worker.fetch(peticionInterna(path, init), env);
}

async function publicarEvento(env, evento) {
  const respuesta = await llamar('/api/eventos', env, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-oficina-token': env.OFICINA_TOKEN,
    },
    body: JSON.stringify(evento),
  });
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok || !datos.ok) {
    throw new Error(`evento ${evento.tipo}/${evento.agenteId}: HTTP ${respuesta.status}`);
  }
  return datos;
}

function razonAlerta(agente, ahora) {
  const razones = [];
  const edad = Number(agente.antiguedadSeg);
  if (agente.salud === 'sin-latido') {
    razones.push(`sin latido ${Number.isFinite(edad) ? Math.floor(edad / 60) + ' min' : ''}`.trim());
  }
  const fin = agente.terminaEn ? new Date(agente.terminaEn).getTime() : NaN;
  if (agente.salud === 'vencido' || (Number.isFinite(fin) && fin < ahora)) {
    razones.push('ETA vencida');
  }
  return razones.length ? razones.join(' y ') : null;
}

function notaPendiente(tarea, razon) {
  const prefijo = `${PENDIENTE} (${razon}): `;
  return prefijo + limite(tarea, 280 - prefijo.length);
}

function leerPendiente(agente) {
  const tarea = String(agente.tarea || '');
  if (!tarea.startsWith(PENDIENTE + ' (')) return null;
  const separador = tarea.indexOf('): ');
  if (separador < 0) return null;
  return {
    agente,
    origenId: agente.id,
    proyecto: agente.proyecto || 'oficina-zeta',
    original: tarea.slice(separador + 3),
  };
}

function tareaReasignada(agente) {
  const m = String(agente.tarea || '').match(/^Reasignada por Gojo desde ([^:]+):/);
  return m ? m[1] : null;
}

async function cerrarBloqueada(env, agente, tarea, razon) {
  await publicarEvento(env, {
    tipo: 'fin',
    agenteId: agente.id,
    proyectoId: agente.proyecto || 'oficina-zeta',
    estado: 'descanso',
    tarea: notaPendiente(tarea, razon),
  });
}

async function marcarReasignada(env, item, destino) {
  await publicarEvento(env, {
    tipo: 'fin',
    agenteId: item.origenId,
    proyectoId: item.proyecto,
    estado: 'descanso',
    tarea: limite(`Reasignada por Gojo a ${destino.nombre || destino.id}: ${item.original}`),
  });
}

async function reasignar(env, item, destino) {
  await publicarEvento(env, {
    tipo: 'tarea',
    agenteId: destino.id,
    proyectoId: item.proyecto,
    estado: 'trabajando',
    tarea: limite(`Reasignada por Gojo desde ${item.origenId}: ${item.original}`),
    progreso: 0,
    etaMinutos: 15,
  });
}

async function rondaGojo(env, cron = '*/5 * * * *') {
  if (!env.OFICINA_TOKEN) throw new Error('falta OFICINA_TOKEN en el Worker');

  const respuesta = await llamar('/api/estado', env, {
    headers: { 'Cache-Control': 'no-store' },
  });
  if (!respuesta.ok) throw new Error(`/api/estado devolvió HTTP ${respuesta.status}`);
  const estado = await respuesta.json();
  if (estado.fuente !== 'neon') {
    console.log(`[gojo] ronda ${cron} omitida: no hay estado vivo de Neon`);
    return;
  }

  const agentes = (Array.isArray(estado.agentes) ? estado.agentes : [])
    .filter(a => ROSTER.has(a.id));
  const porId = new Map(agentes.map(a => [a.id, a]));
  const ahora = Date.now();
  const pendientes = [];
  const asignadas = new Map();
  for (const agente of agentes) {
    if (agente.tareaAbierta) {
      const origenId = tareaReasignada(agente);
      if (origenId) asignadas.set(origenId, agente);
    }
    if (agente.id === GOJO_ID) continue;
    const pendiente = !agente.tareaAbierta && agente.estado === 'descanso'
      ? leerPendiente(agente) : null;
    if (pendiente) pendientes.push(pendiente);
  }

  const bloqueables = agentes
    .filter(a => a.id !== GOJO_ID && a.tareaAbierta === true)
    .map(agente => ({ agente, razon: razonAlerta(agente, ahora) }))
    .filter(x => x.razon)
    .sort((a, b) => (b.agente.antiguedadSeg || 0) - (a.agente.antiguedadSeg || 0));

  let bloqueadas = 0;
  for (const { agente, razon } of bloqueables) {
    try {
      await cerrarBloqueada(env, agente, agente.tarea, razon);
      pendientes.push({
        agente,
        origenId: agente.id,
        proyecto: agente.proyecto || 'oficina-zeta',
        original: String(agente.tarea || ''),
      });
      bloqueadas++;
    } catch (error) {
      console.error(`[gojo] no pudo bloquear ${agente.id}: ${error.message}`);
    }
  }

  const fuentesPendientes = new Set(pendientes.map(x => x.origenId));
  const libres = agentes
    .filter(a => a.id !== GOJO_ID && a.estado === 'descanso'
      && a.tareaAbierta === false && !fuentesPendientes.has(a.id))
    .sort((a, b) => (a.antiguedadSeg || 0) - (b.antiguedadSeg || 0));
  let reasignadas = 0;
  let reintentos = 0;
  let quedanPendientes = 0;

  for (const item of pendientes) {
    // Si la tarea se asignó pero no llegó a actualizarse el origen, reconoce
    // el marcador de destino y no la duplica en la siguiente ronda.
    const destinoExistente = asignadas.get(item.origenId);
    if (destinoExistente) {
      try { await marcarReasignada(env, item, destinoExistente); } catch (error) {
        console.error(`[gojo] no pudo cerrar la cola ${item.origenId}: ${error.message}`);
      }
      continue;
    }
    const destino = libres.shift();
    if (!destino) { quedanPendientes++; continue; }
    try {
      await reasignar(env, item, destino);
      asignadas.set(item.origenId, destino);
      reasignadas++;
      try { await marcarReasignada(env, item, destino); } catch (error) {
        console.error(`[gojo] asignó a ${destino.id}; queda pendiente limpiar ${item.origenId}: ${error.message}`);
      }
    } catch (error) {
      // Si el destino no aceptó la asignación, conserva la tarea en cola.
      libres.unshift(destino);
      reintentos++;
      quedanPendientes++;
      console.error(`[gojo] no pudo reasignar ${item.origenId} a ${destino.id}: ${error.message}`);
    }
  }

  const gojo = porId.get(GOJO_ID);
  if (gojo) {
    const texto = `Ronda cada 5 min: ${bloqueadas} bloqueadas, ${reasignadas} reasignadas, ${quedanPendientes} pendientes; ${libres.length} agentes libres.`;
    try {
      await publicarEvento(env, {
        tipo: 'tarea',
        agenteId: GOJO_ID,
        proyectoId: 'oficina-zeta',
        estado: 'trabajando',
        tarea: limite(texto),
        etaMinutos: 10,
      });
    } catch (error) {
      console.error(`[gojo] no pudo actualizar su estado: ${error.message}`);
    }
  }

  console.log(`[gojo] ronda ${cron}: ${bloqueables.length} alertas, ${bloqueadas} bloqueadas, ${reasignadas} reasignadas, ${quedanPendientes} pendientes, ${libres.length} libres, ${reintentos} errores`);
}

export default {
  fetch(request, env, ctx) {
    return worker.fetch(request, env, ctx);
  },
  scheduled(controller, env, ctx) {
    ctx.waitUntil(rondaGojo(env, controller.cron).catch(error => {
      console.error(`[gojo] error en ronda: ${error.message}`);
    }));
  },
};
