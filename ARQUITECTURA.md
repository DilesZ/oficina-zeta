# Oficina Zeta — cómo hacerlo real (¿con BBDD?)

## Respuesta corta

Sí: la vía real es **eventos de los agentes → BBDD gratuita → API → oficina**.
La web ya está preparada para eso sin rehacerla: lee de `/api/estado` con
polling cada 5 s y cae a `estado.json` si la API no responde (`datos.js`).

Hoy `/api/estado` es una función de Vercel que sirve la foto `estado.json`.
Mañana la misma función lee de la BBDD. La oficina no se entera del cambio.

## Arquitectura recomendada (coste cero)

```
Agente Muse (sesión real)
  │  POST /api/eventos  {tipo, agenteId, proyectoId, estado, tarea, progreso, enlace, ts}
  │  cabecera x-oficina-token: <secreto en variable de entorno de Vercel>
  ▼
Función Vercel api/eventos.js  (valida token y esquema, inserta)
  ▼
BBDD gratuita: Neon Postgres (free) o Supabase (free)
  tabla eventos(id, ts, agente_id, proyecto_id, tipo, estado, tarea, progreso, enlace)
  tabla agentes(id, nombre, rol, color, mesa)      -- catálogo, cambia poco
  tabla proyectos(id, nombre, descripcion, url, color)
  ▼
Función Vercel api/estado.js  (último evento por agente + proyectos + diagramas)
  ▼
Oficina Zeta (polling 5 s; mañana SSE/WebSocket si hiciera falta)
```

## Contrato de eventos

```json
{
  "tipo": "latido | tarea | progreso | fin",
  "agenteId": "graficos-3d",
  "proyectoId": "reino-del-saber",
  "estado": "trabajando | reunion | descanso",
  "tarea": "Zonas 3D de Conocimiento del Medio e Inglés",
  "progreso": 65,
  "etaMinutos": 40,          // estimación declarada: minutos que quedan
                             // (o "terminaEn": ISO; manda terminaEn)
  "enlace": "https://reino-del-saber.vercel.app/3d/",
  "ts": "2026-12-31T03:40:00+01:00"
}
```

Reglas: `agenteId`/`proyectoId` estables; latido cada 1–5 min mientras la
sesión vive; si un agente deja de latir >10 min, la API lo marca `descanso`
y su mesa se apaga en la oficina. `progreso` es estimación del propio
agente, no una medida objetiva.

**Cuenta atrás por agente** (2026-12-31): el evento puede declarar
`etaMinutos` o `terminaEn`; se persiste en `eventos.eta_minutos` /
`eventos.termina_en` (migración idempotente `ADD COLUMN IF NOT EXISTS` en
`api/_lib/db.js`, al primer uso) y `/api/estado` lo expone por agente junto
a `tareaDesde` y `ultimoTipo`. La oficina la pinta sobre el agente, en su
PC, en la lista y en la ficha (`cuenta-atras.js`), bajando cada segundo en
cliente sin recargar: `⏳ mm:ss est.` (o `h:mm h`), ámbar en el último
minuto y `+mm:ss · revisando estimación` si se pasa. Sin estimación, en
descanso, al 100 % o tras un evento `fin` no hay cuenta atrás. Es la
estimación que declara el agente, etiquetada como tal; no una promesa.
Emisión: `node emitir-evento.js tarea <agente> <proyecto> "<tarea>" <progreso> trabajando <etaMinutos>`.

## Estado de implementación

- `api/estado.js`: GET público; con `DATABASE_URL` lee Neon, sin ella sirve la foto.
- `api/eventos.js`: POST con `x-oficina-token` contra `OFICINA_TOKEN` (variable de entorno en Vercel).
- `db/schema.sql` + `db/sembrar.js`: tablas agentes/proyectos/eventos y siembra desde `estado.json`.
- Variables en Vercel: `DATABASE_URL` (Neon, proyecto oficina-zeta) y `OFICINA_TOKEN`. Ningún secreto en el repo.
- `production-snapshot/oficina.js`: la terraza de Valencia se accede desde la puerta del ventanal norte o con la tecla `8`; `production-snapshot/valencia-3d.js` monta el exterior tridimensional descrito al final de este documento. El service worker v40 guarda el mapa procesado para uso sin conexión.

## Qué falta para que sea real de verdad

1. **Instrumentar a los agentes**: hoy las sesiones de Muse no emiten
   eventos solas. Haría falta que cada coordinador/subagente, al arrancar y
   al cambiar de tarea, haga el POST (una instrucción en su encargo o una
   skill). Sin eso, la BBDD estaría vacía y la oficina seguiría con la foto.
2. **Crear la BBDD** (Neon free, como Alimentación Pública) y guardar su
   cadena de conexión y el token de eventos como variables de entorno en
   Vercel. Nunca en el repo público.
3. **Escribir `api/eventos.js`** y cambiar `api/estado.js` a leer de la BBDD.
   La web, el 3D y las fichas no cambian.

## Límites y costes

- Coste cero con Neon/Supabase free + funciones Vercel Hobby, al volumen de
  un enjambre personal (miles de eventos/día como mucho).
- No es tiempo real de milisegundos: polling 5 s. Suficiente para ver
  «en qué está cada uno»; SSE sería el siguiente paso si se quisiera.
- Privacidad: los eventos llevan solo ids, tarea corta y progreso. Nada de
  secretos ni contenido de conversaciones en la BBDD, y el POST exige token
  porque el repo y la web son públicos.
- La tarea que se muestra es lo que el agente declara, no una ventana a su
  pantalla: «ver su PC en vivo» literal exigiría capturar su terminal, que
  no es lo que hace este diseño ni sería deseable publicarlo.

## Cuentas, presencia y voz en reuniones (2026-12-31)

- **Cuentas** (`api/cuentas.js` + `api/_lib/social.js`): registro/login con
  usuario y contraseña (scrypt con sal, comparación en tiempo constante),
  sesión en cookie `oz_sesion` httpOnly/Secure/SameSite=Lax de 30 días (en
  Neon solo el sha256 del token), rate limit 10 intentos/10 min por
  IP+usuario, errores genéricos. El **primer usuario registrado es admin**
  (David debe registrarse primero); el resto, invitados. Sin email ni datos
  personales más allá de usuario y nombre visible.
- **Presencia** (`api/presencia.js`): con sesión, el cliente publica su
  posición/sala/micro cada 1 s y lee a las demás personas (latido <15 s).
  Cada persona se ve como avatar animado con su nombre flotante estilo MMO;
  tu propio avatar se ve en tercera persona (cámara que sigue, zoom con
  rueda/pellizco hasta primera persona). Latencia práctica: ~1 s de sondeo
  + interpolación suave en cliente. Coste: unas pocas peticiones/s por
  persona a funciones Vercel + Neon free; pensado para grupos pequeños.
- **Voz en la sala de reuniones** (`social.js` + `api/senales.js`): al
  entrar en la sala se ofrece «Unirme con voz»; el permiso de micrófono se
  pide solo con ese gesto. Audio WebRTC en malla entre participantes de la
  sala (STUN público de Google, señalización por sondeo 700 ms vía Neon,
  solo entre presencias frescas en reuniones). Silenciar/activar, indicador
  de quién habla sobre el avatar y en la lista, salir de la sala corta el
  audio. **Nada se graba** y la voz va directa entre navegadores.
- **Límites honestos**: la malla escala mal (cada participante envía su
  audio a todos los demás; cómodo hasta ~6-8 personas). Sin servidor TURN
  (de pago) algunas redes con NAT estricto o cortafuegos corporativos no
  podrán conectar el audio aunque la señalización funcione; haría falta un
  TURN propio/gratuito limitado para esos casos. La presencia por sondeo no
  es tiempo real de milisegundos.

## Verdad de estado y trabajo agéntico (2026-12-31)

- **Latido honesto**: `POST /api/eventos` con `tipo:'latido'` sin tarea ni
  proyecto hereda la última asignación real (proyecto, tarea, progreso,
  enlace, ETA). Ningún latido reasigna a un agente ni renueva su estimación:
  el fallo de hoy era un script de latidos fijos que pisaba a todos a Reino
  cada 4 min. Ese script quedó parado y sustituido por `watchdog.js`.
- **Watchdog supervisado** (`node watchdog.js --bucle`): revisa
  `/api/estado` cada 2 min y late vacío solo a agentes con tarea abierta y
  >6 min sin actividad; supervisor que relanza al trabajador si cae,
  pidfile anti-duplicados, log en `/tmp/oficina-watchdog.log`.
- **Gojo en Cloudflare** (`worker-entry.js`): cada 5 min lee el estado vivo
  de Neon, bloquea las tareas con latido perdido o ETA vencida y reasigna
  cada tarea a un agente declarado en descanso. Si no queda nadie libre, la
  conserva marcada como pendiente de reasignación. No se asigna desde la foto
  estática cuando Neon no está disponible.
- **Salud derivada** en `/api/estado`: por agente `antiguedadSeg`, `salud`
  (`ok|sin-latido|vencido|descanso`), `tareaAbierta`, `estadoDeclarado`,
  `revisionesEta`; raíz `salud` con agentes por proyecto, conteos y
  `ultimaPieza`/`ultimasPiezas`. Con tarea abierta y sin latido >10 min el
  agente sigue en su mesa como «sin latido» (alerta), no descansando:
  descanso solo si lo declara o cierra con `fin`.
- **Registro de piezas**: eventos `tipo:'pieza'` (y `'aviso'`) registran
  trabajo publicado/avisos sin pisar la asignación en curso; la oficina
  muestra la última pieza en el panel de salud.
- **Cuenta atrás auto-revisada**: al vencerse, cada 15 min suma una
  revisión automática etiquetada (`revisionesEta`, «revisión auto ×N»),
  sin fingir que el agente reestimó.
- **Protocolo**: `PROTOCOLO-AGENTICO.md` — piezas ≤~15 min, verificación
  mínima, publicar sin esperar al paquete, silencio de coordinador ≤10 min
  con aviso, escalado si una pieza pasa de ~20 min sin publicar.

## Contador luminoso de tokens de Muse (2026-12-31)

- Pedido por David: tokens semanales y promocionales (no caducan) en un
  contador luminoso en la oficina. Panel en la UI (`ui.js`/`ui.css`,
  clase `oz-tokens`) y pantalla en la pared del open space (`oficina.js`,
  canvas emisivo en el tabique este): semanal con % libre/usado y fecha
  de reinicio, promocionales con millones restantes y % usado, y fecha
  de última actualización. Refresco en sitio sin parpadeo: solo se
  repinta si cambian los valores (firma en `datos.js` incluye `tokens`).
- **Fuente**: tabla `tokens_muse` en Neon (migración idempotente en
  `api/_lib/db.js`), expuesta en `/api/estado` (campo `tokens`) y en
  `GET /api/tokens`; escritura `POST /api/tokens` protegida con
  `OFICINA_TOKEN`. Valores por defecto sembrados en código/`estado.json`
  (31 dic 2026: semanal 100 % usado, reinicia 5 ene 08:14 CET;
  promocionales 8.916 M restantes, 1 % usado) hasta la primera escritura.
- **Límite honesto**: no hay API pública automática de tokens de Muse.
  Zeta consulta el estado de la cuenta y actualiza con
  `node actualizar-tokens.js <semanalUsadoPct> <reiniciaISO>
  <promoMillones> <promoUsadoPct>` (token local `.secreto-token`, nunca
  en el repo). La fecha mostrada dice cuándo se actualizó por última vez.

## Terraza panorámica de Valencia (2027-01-02)

- La oficina exterior se genera como escena Three.js con huellas reales de
  edificios, calles, agua y zonas verdes de Valencia, consultadas a Overpass
  y reducidas a un JSON local de 2,8 MB (`production-snapshot/valencia/ciudad-3d.json`).
- El suelo incorpora una ortofoto PNOA-MA como textura del terreno horizontal;
  los edificios, hitos y vías conservan geometría tridimensional encima.
- El cauce verde del Turia, la Ciutat de les Arts i les Ciències, el puente
  Assut de l'Or y el centro histórico usan geometría 3D. La terraza queda a
  escala de una planta alta; los vehículos circulan por vías principales.
- El mapa se carga en paralelo al resto de la oficina. `scripts/build_valencia_city.py`
  reduce una exportación Overpass `out tags geom` para regenerar el asset.
- Atribución en la propia terraza: © OpenStreetMap contributors, ODbL, y
  © IGN/CNIG PNOA-MA, CC BY 4.0.
