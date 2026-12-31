#!/usr/bin/env node
// OBSOLETO — sustituido por watchdog.js (ver PROTOCOLO-AGENTICO.md §4 y §6).
//
// La versión anterior reasignaba a los 16 agentes a Reino cada 4 min con
// tareas fijas, progreso 50 y ETAs de 60 min renovadas: pisaba la asignación
// real de quien estuviera en otro proyecto y hacía mentir a la oficina.
//
// Ahora este archivo es solo un puente honesto a watchdog.js, que lee
// /api/estado y late vacío únicamente por agentes con tarea abierta y >6 min
// sin latido, sin tocar su tarea/proyecto/ETA. Mismos argumentos:
//   node latidos-reino.js           una pasada
//   node latidos-reino.js --seco    una pasada en seco
//   node latidos-reino.js --bucle   supervisión continua (autosupervisada)
// Ojo: un proceso viejo ya en marcha sigue ejecutando el código antiguo en
// memoria hasta que se le para; reescribir este archivo no lo detiene.
const { spawn } = require('child_process');
const path = require('path');

console.error('latidos-reino.js está obsoleto: delegando en watchdog.js (latido honesto)');
const hijo = spawn(process.execPath,
  [path.join(__dirname, 'watchdog.js'), ...process.argv.slice(2)],
  { stdio: 'inherit' });
hijo.on('exit', (codigo, senal) => {
  if (senal) process.kill(process.pid, senal);
  else process.exit(codigo ?? 0);
});
for (const senal of ['SIGTERM', 'SIGINT']) {
  process.on(senal, () => hijo.kill(senal));
}
