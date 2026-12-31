// GET /api/estado — público, solo lectura.
// Con DATABASE_URL (Neon): última asignación real por agente + salud.
// Sin BBDD o sin eventos: foto estado.json del repo. La web no cambia.
//
// Verdad de estado (2026-12-31): un agente con tarea abierta NO pasa a
// «descanso» por perder el latido; sigue en su mesa con salud 'sin-latido'
// y antigüedad visible, para que el fallo se vea y se arregle. Descanso
// solo si lo declara o cierra con evento 'fin'. Los eventos 'pieza'/'aviso'
// registran trabajo publicado/avisos sin pisar la asignación en curso.
const foto = require('../estado.json');
const { getSql, asegurarColumnas } = require('./_lib/db');
const { DEFECTO: TOKENS_DEFECTO } = require('./tokens');

const SIN_LATIDO_MS = 10 * 60 * 1000;
const REVISION_ETA_MS = 15 * 60 * 1000;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const sql = getSql();
  if (!sql) {
    return res.status(200).send(JSON.stringify({ ...foto, tokens: foto.tokens || TOKENS_DEFECTO, fuente: 'foto-estado.json' }));
  }
  try {
    await asegurarColumnas(sql);
    const agentes = await sql`
      select a.id, a.nombre, a.rol, a.color, a.mesa,
             e.proyecto_id as proyecto, e.estado, e.tarea, e.progreso, e.enlace, e.ts,
             e.tipo, e.eta_minutos, e.termina_en, ini.ts as tarea_desde,
             ult.ts as ultima_ts
      from agentes a
      left join lateral (
        select * from eventos
        where agente_id = a.id and tipo not in ('pieza', 'aviso')
        order by ts desc limit 1
      ) e on true
      left join lateral (
        select ts from eventos
        where agente_id = a.id and tipo = 'tarea' and tarea = e.tarea
        order by ts desc limit 1
      ) ini on true
      left join lateral (
        select ts from eventos where agente_id = a.id order by ts desc limit 1
      ) ult on true
      order by a.mesa`;
    if (!agentes.length) {
      return res.status(200).send(JSON.stringify({ ...foto, fuente: 'foto-sin-sembrar' }));
    }
    const proyectos = await sql`
      select id, nombre, descripcion, estado, ultima_actividad as "ultimaActividad",
             siguiente_paso as "siguientePaso", url, color, diagrama
      from proyectos order by nombre`;
    const tok = await sql`select semanal_usado_pct, semanal_reinicia,
      promo_restantes_millones, promo_usado_pct, actualizado
      from tokens_muse where id = 1`;
    const tokens = tok.length ? {
      semanalUsadoPct: Number(tok[0].semanal_usado_pct),
      semanalReinicia: new Date(tok[0].semanal_reinicia).toISOString(),
      promoRestantesMillones: Number(tok[0].promo_restantes_millones),
      promoUsadoPct: Number(tok[0].promo_usado_pct),
      actualizado: new Date(tok[0].actualizado).toISOString(),
    } : TOKENS_DEFECTO;
    const piezas = await sql`
      select agente_id as "agenteId", proyecto_id as proyecto, tarea, enlace, ts
      from eventos where tipo = 'pieza' order by ts desc limit 10`;
    const ultimasPiezas = piezas.map(p => ({
      agenteId: p.agenteId, proyecto: p.proyecto, tarea: p.tarea,
      enlace: p.enlace, ts: p.ts ? new Date(p.ts).toISOString() : null,
    }));
    const ahora = Date.now();
    let actualizado = foto.actualizado;
    const lista = agentes.map(a => {
      const ts = a.ultima_ts ? new Date(a.ultima_ts).getTime()
        : (a.ts ? new Date(a.ts).getTime() : 0);
      if (ts && (!actualizado || ts > new Date(actualizado).getTime())) {
        actualizado = new Date(ts).toISOString();
      }
      const estadoDeclarado = a.estado || 'trabajando';
      const cerrada = a.tipo === 'fin' || estadoDeclarado === 'descanso'
        || (Number.isFinite(a.progreso) && a.progreso >= 100);
      const tareaAbierta = !cerrada && !!a.tarea;
      const antiguedadSeg = ts ? Math.max(0, Math.round((ahora - ts) / 1000)) : null;
      const sinLatido = tareaAbierta && (!ts || ahora - ts > SIN_LATIDO_MS);
      const terminaMs = a.termina_en ? new Date(a.termina_en).getTime() : null;
      const vencido = tareaAbierta && terminaMs && terminaMs < ahora;
      // Cuenta atrás que se revisa sola: cada 15 min vencidos suma una
      // revisión automática etiquetada, sin fingir que el agente reestimó.
      const revisionesEta = vencido
        ? Math.floor((ahora - terminaMs) / REVISION_ETA_MS) + 1 : 0;
      const salud = cerrada ? 'descanso'
        : sinLatido ? 'sin-latido'
        : vencido ? 'vencido' : 'ok';
      return {
        id: a.id, nombre: a.nombre, rol: a.rol, color: a.color, mesa: a.mesa,
        proyecto: a.proyecto || null,
        estado: cerrada ? 'descanso' : estadoDeclarado,
        estadoDeclarado,
        tarea: a.tarea || 'Sin tarea declarada',
        tareaAbierta,
        progreso: a.progreso, enlace: a.enlace,
        ultimoTipo: a.tipo || null,
        etaMinutos: a.eta_minutos,
        terminaEn: terminaMs ? new Date(terminaMs).toISOString() : null,
        revisionesEta,
        tareaDesde: (a.tarea_desde || a.ts) ? new Date(a.tarea_desde || a.ts).toISOString() : null,
        ultimaActividad: ts ? new Date(ts).toISOString() : null,
        antiguedadSeg,
        salud,
      };
    });
    const agentesPorProyecto = {};
    for (const a of lista) {
      if (a.tareaAbierta && a.proyecto) {
        agentesPorProyecto[a.proyecto] = (agentesPorProyecto[a.proyecto] || 0) + 1;
      }
    }
    const salud = {
      trabajando: lista.filter(a => a.tareaAbierta).length,
      sinLatido: lista.filter(a => a.salud === 'sin-latido').length,
      vencidos: lista.filter(a => a.salud === 'vencido').length,
      descanso: lista.filter(a => a.salud === 'descanso').length,
      agentesPorProyecto,
      ultimaPieza: ultimasPiezas[0] || null,
      ultimasPiezas,
      generadoEn: new Date(ahora).toISOString(),
    };
    return res.status(200).send(JSON.stringify({
      actualizado,
      nota: 'Estado en vivo desde Neon: última asignación declarada por cada agente. Sin latido en 10 min con tarea abierta figura «sin latido» en su mesa, no descansando; descanso solo si lo declara o cierra la tarea.',
      fuente: 'neon',
      agentes: lista,
      proyectos,
      salud,
      tokens,
    }));
  } catch (e) {
    return res.status(200).send(JSON.stringify({ ...foto, tokens: foto.tokens || TOKENS_DEFECTO, fuente: 'foto-error-bbdd' }));
  }
};
