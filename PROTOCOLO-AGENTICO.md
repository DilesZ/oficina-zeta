# Protocolo agéntico de Oficina Zeta

Protocolo escrito y aplicable para que la oficina diga la verdad y el trabajo
avance en piezas pequeñas publicadas. Nace de cuatro fallos reales (2026-12-31):
latidos caídos que marcaban descanso falso, asignaciones pisadas por un proceso
de latidos que reasignaba a Reino, rondas de 1 h sin publicar pese al modo
rápido, y coordinadores silenciosos.

Regla madre: **la oficina solo muestra lo que un agente declaró de verdad.**
Ningún proceso inventa tarea, proyecto, progreso ni ETA de otro.

## 1. La pieza: unidad de trabajo ≤ ~15 min

- Una **pieza** es el trozo más pequeño que deja algo verificable y publicable:
  un archivo o grupo cohesivo, una zona, un arreglo con su prueba. Si no se
  puede describir en una frase con su verificación, es demasiado grande.
- Presupuesto: **≤ ~15 min** de trabajo de agente, incluida la verificación.
  Al asignarla se declara ETA ≤ 15 min; una ETA de 60 min es señal de que hay
  que trocear antes de empezar, no de trabajar más rápido.
- Una pieza en curso por agente. Nada de «ronda» que agrupa diez frentes: cada
  frente es su pieza, con su agente, su ETA y su publicación.
- El coordinador trocea antes de lanzar: si el encargo completo dura 1 h, lo
  parte en ≥ 4 piezas y lanza la primera tanda; las siguientes salen según se
  publican las anteriores, no al final de la hora.

## 2. Ciclo de una pieza (obligatorio, en orden)

1. **Asignar al arrancar.** En cuanto un agente empieza (o cambia de tarea),
   emite su asignación real:
   `node emitir-evento.js tarea <agente> <proyecto> "<tarea de la pieza>" 10 trabajando 15`
   Sin este evento, en la oficina no está trabajando: está en descanso, y es
   verdad a efectos de quien mira.
2. **Trabajar solo esa pieza.** Si aparece otro frente, se anota para la
   siguiente pieza; no se mezcla ni se alarga la ETA en silencio.
3. **Verificación mínima antes de publicar** (proporcional, pero nunca cero):
   - Sintaxis: `node --check` en cada JS tocado (o equivalente del lenguaje).
   - Una pasada real de lo cambiado: ejecutar la función, cargar la página o
     consultar el endpoint; en seco (`--seco`) si emitir tendría efectos.
   - Que no se han tocado archivos fuera del alcance de la pieza
     (`git status` / lista de archivos del envío).
   - Si la verificación falla, la pieza no se publica: se arregla dentro de la
     misma pieza o se escala (§5). Nunca se publica «a ver si en vivo va».
4. **Publicar la pieza verificada sin esperar al paquete.** En modo rápido,
   cada pieza verificada se publica en cuanto está, aunque queden piezas
   hermanas en curso. Acumular piezas sin publicar recrea la ronda de 1 h.
5. **Registrar la pieza** en la oficina con evento tipo `pieza` al publicarla:
   `node emitir-evento.js pieza <agente> <proyecto> "Pieza publicada: <qué> (<hash o URL>)" 100 trabajando`
   (Si la API desplegada aún no acepta el tipo `pieza`, el evento cae a
   `latido` sin romper nada; en cuanto la API lo acepte, queda como registro.)
6. **Cerrar o reasignar.** Al terminar: evento `fin` si no hay siguiente pieza,
   o nuevo evento `tarea` con la siguiente. Nunca dejar una tarea abierta que
   ya no se está haciendo: el watchdog la mantendría viva (§6) y la oficina
   mentiría por omisión.
7. **Informe breve al coordinador**: qué pieza, qué archivos, cómo se verificó,
   qué quedó publicado y qué sigue. Tres-cinco líneas; el detalle va en el
   registro de la pieza, no en un informe de una hora.

## 3. Asignación: arrancar, cambiar, cerrar

- **Arrancar / cambiar de proyecto o tarea** → evento `tarea` con proyecto,
  tarea y ETA reales, en el momento del cambio. Cambiar de proyecto sin
  emitirlo es lo que hacía que agentes de Oficina figuraran en Reino.
- **Progreso** → evento `progreso` solo con un avance real y medible; no
  rellenar con 50 fijo. Si no hay medida, no hay evento de progreso.
- **Cerrar** → evento `fin`. Es obligatorio aunque la siguiente pieza empiece
  enseguida (en ese caso, el nuevo `tarea` sustituye al `fin`).
- Nadie emite asignaciones en nombre de otro agente. Cada agente declara lo
  suyo; el coordinador declara lo suyo (coordinar también es una tarea, con
  su ETA de pieza).

## 4. Latido honesto

- El latido dice solo «sigo vivo con la tarea que ya declaré». Por eso es un
  evento `latido` **vacío**: sin tarea, sin proyecto, sin progreso, sin ETA.
  La API hereda la última asignación del agente; el latido no la reescribe.
- **Prohibido** el latido que reasigna: ningún proceso periódico puede emitir
  `tarea` con textos fijos ni ETAs renovadas (eso era `latidos-reino.js`
  viejo: pisaba proyecto/tarea de los 16 agentes cada 4 min y resucitaba
  ETAs de 60 min eternamente).
- Los latidos los emite `watchdog.js` (§6), no cada agente a mano y no
  `emitir-evento.js` sin argumentos (sus valores por defecto pondrían
  proyecto `oficina-zeta` y tarea vacía: pisaría la asignación).
- Si un agente no tiene tarea abierta, nadie late por él: figura en descanso
  porque está en descanso. El descanso falso se arregla declarando la tarea
  y manteniendo el latido, no inventando actividad.

## 5. Silencio y escalado

- **Límite de silencio del coordinador: 10 min.** Aunque no haya pieza
  terminada, el coordinador avisa en la oficina (evento `progreso` o `tarea`
  actualizada sobre su propia asignación) y en el chat qué está corriendo,
  qué se ha publicado y qué bloquea. Silencio > 10 min = fallo del
  coordinador, no «está trabajando».
- **Pieza > 20 min sin publicar → escalar**, sin esperar a que acabe:
  1. Trocear: publicar ya la parte verificada y reasignar el resto como
     pieza nueva con ETA propia, o
  2. Avisar con el bloqueo concreto: qué falta, de quién depende y qué se
     necesita. «Sigo en ello» no es un aviso válido.
- El mismo escalado aplica si la ETA declarada se agota sin publicación: se
  redeclara con motivo o se trocea; no se deja la cuenta atrás en cero
  mientras se sigue trabajando en silencio.
- Agente sin latido > 6 min con tarea abierta: lo rescata el watchdog (§6) y
  queda registrado; si se repite con el mismo agente, el coordinador revisa
  si ese agente sigue vivo de verdad o hay que cerrar su tarea con `fin`.

## 6. Watchdog de latidos (`watchdog.js`)

- Supervisa `GET /api/estado` cada **2 min**.
- Si un agente tiene **tarea abierta** (declaró `tarea`/`progreso` y no ha
  cerrado con `fin`) y lleva **> 6 min** sin actividad (la oficina marca
  descanso a los 10), emite **solo** un `latido` vacío en su nombre: sin
  tarea ni proyecto, para que la API herede su última asignación. Nunca
  inventa ni renueva ETA.
- No late por agentes sin tarea abierta, ni por quien declaró descanso
  reciente: su descanso es real.
- Cada rescate se registra en `/tmp/oficina-watchdog.log` (hora, agente,
  minutos sin latido, resultado). Un rescate repetido es síntoma: o el
  agente murió con la tarea abierta (cerrarla con `fin`) o su proceso de
  trabajo no declara progreso.
- Se autosupervisa: en modo `--bucle` un proceso supervisor relanza al
  trabajador si muere, con espera creciente; un pidfile evita duplicados.
- Uso:
  - `node watchdog.js --seco` — una pasada en seco: lee el estado, dice qué
    haría, no emite nada.
  - `node watchdog.js` — una pasada real.
  - `node watchdog.js --bucle` — supervisión continua (lo que debe quedar
    corriendo; sustituye a cualquier proceso de latidos anterior).
- El token se lee de `.secreto-token` (600, fuera del repo) y nunca se
  imprime ni se registra.

## 7. Qué no hacer (resumen de los fallos que esto evita)

- No rondas de 1 h: piezas de ≤ 15 min publicadas al verificarse.
- No latidos que asignan, ni ETAs fijas renovadas por un temporizador.
- No coordinador silencioso > 10 min, ni pieza > 20 min sin publicar ni
  avisar con el bloqueo.
- No cerrar el día con tareas abiertas que ya no se hacen: `fin` o
  reasignación, siempre.
- No publicar sin la verificación mínima de §2.3, y no declarar «en vivo»
  sin haberlo comprobado en lo servido.
