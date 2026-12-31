# Oficina Zeta — datos

## Qué es `estado.json`

Una **foto del estado** de los proyectos de David en el momento indicado en
`actualizado`, no telemetría en vivo. La oficina 3D la lee para colocar a los
agentes en sus mesas y pintar las pizarras de proyecto; todo el movimiento que
se vea entre una actualización y la siguiente es **simulación visual**, no
actividad real medida.

- Los **proyectos** (nombre, descripción, estado, última actividad, siguiente
  paso y URL) salen de la memoria de Zeta y son fieles a ella, incluidos los
  matices incómodos: p. ej. la «Biblioteca Infinita» de Reino del Saber consta
  aprobada para publicar pero con el despliegue en vivo **por verificar**, y
  Sculta en Astra consta en local sin publicar. No se ha inventado ningún
  hecho como real.
- Los **agentes** son una representación creíble del enjambre (coordinador
  Zeta, gráficos 3D, currículo, QA, música, datos, interfaz y publicación)
  asignada a proyectos y tareas coherentes con lo último conocido. No son
  procesos reales ni personas: son el reparto visual de la oficina.
- Las barras de `diagrama` (contenido, gráficos, QA, publicación…) son
  **estimaciones** de avance hechas a ojo desde la memoria, no mediciones.
  Sirven para comparar frentes de un vistazo; no deben leerse como porcentajes
  auditados. Un 0 en «Publicación» significa literalmente «nada publicado».

## Fuente

Generado el 2026-12-31 a partir de:

- `~/MEMORY.md` (estado vigente resumido de cada proyecto).
- `~/memory/topics/rpg-educativo.md` — Reino del Saber.
- `~/memory/topics/rpg-sakura.md` — Astra: Crónicas de Sakura.
- `~/memory/topics/cuerdas-aire.md` — Cuerdas en el aire.
- `~/memory/topics/alimentacion.md` — Alimentación (app personal).
- `~/memory/topics/alimentacion-publica.md` — Alimentación Pública.
- `~/memory/topics/producto-digital.md` — hojas de cálculo y SellerPack.

Las URLs son solo las que constan en esa memoria:
reino-del-saber.vercel.app, astra-cronicas-de-sakura.vercel.app,
cuerdas-aire.vercel.app, alimentacion-saludable-paiporta.vercel.app y
alimentacion-publica.vercel.app. Hojas de cálculo y SellerPack no tienen URL
(`null`) porque están solo en local, sin publicar.

## Esquema

```json
{
  "actualizado": "ISO 8601 con zona, p. ej. 2026-12-31T03:36:13+01:00",
  "nota": "aviso honesto que la web puede mostrar tal cual",
  "agentes": [
    {
      "id": "slug único",
      "nombre": "nombre visible",
      "rol": "rol en el enjambre",
      "proyecto": "id de un proyecto de la lista de abajo",
      "estado": "trabajando | reunion | descanso",
      "tarea": "qué está haciendo, en una frase",
      "color": "#hex",
      "mesa": "entero 0..15, único por agente"
    }
  ],
  "proyectos": [
    {
      "id": "slug único",
      "nombre": "nombre visible",
      "descripcion": "qué es, en 1-2 frases",
      "estado": "estado fiel a la memoria, con sus matices",
      "ultimaActividad": "fecha y qué pasó",
      "siguientePaso": "lo siguiente que toca o que se espera de David",
      "url": "https://… o null si no está publicado",
      "color": "#hex",
      "diagrama": [{ "etiqueta": "frente", "valor": "0-100, estimación" }]
    }
  ]
}
```

## Cómo actualizarlo

**Hoy, a mano (o pidiéndoselo a Zeta):** editar `estado.json`, poner en
`actualizado` la fecha real de la edición y republicar la web como el resto de
proyectos (push a main, despliegue automático en Vercel). Al editar:

1. Contrastar cada cambio con la memoria o con un hecho verificado; si algo
   no consta, no se afirma (se escribe «por verificar» o se omite).
2. Mantener los `id` estables: la web puede guardar posiciones o enlaces por
   id. Añadir proyectos/agentes nuevos con id nuevo, no reciclar.
3. `mesa` entre 0 y 15 y sin repetir; `estado` solo uno de los tres valores;
   `valor` de diagrama entre 0 y 100.
4. Validar antes de publicar: `python3 -m json.tool estado.json > /dev/null`
   (o `node -e "JSON.parse(require('fs').readFileSync('estado.json','utf8'))"`).

**Script futuro (si se quiere automatizar la foto):** un script local que,
cuando Zeta cierra una pieza o una vez al día, regenere `estado.json` desde
las fuentes de arriba (memoria + temas) y lo deje listo para el siguiente
envío agrupado a main. Seguiría siendo una foto con fecha, solo que tomada
más a menudo y sin teclearla. No necesita servidor ni coste: corre en local
y el resultado es el mismo archivo estático.

## Límites honestos de «en vivo»

Con una web estática en Vercel Hobby y coste cero, **no hay telemetría en
vivo posible** de los agentes: no existe un canal por el que los agentes que
trabajan en sesiones de Muse publiquen su actividad en tiempo real a la
página, y fingirlo sería mentir. Lo que la oficina puede mostrar con
honestidad es:

- La foto fechada de `estado.json` (esto), con su `actualizado` visible.
- Simulación visual entre fotos, etiquetada como tal en la propia `nota`.

**Vía real futura, si algún día se quiere actividad de verdad:** que cada
sesión/agente escriba un latido («heartbeat») con su proyecto y tarea en un
almacén gratuito con API (p. ej. una tabla en Neon Free como la de
Alimentación Pública, o un archivo en un repo actualizado por la API de
GitHub) y que la oficina lo lea al cargar o cada pocos minutos. Eso ya sería
«casi en vivo» (con la cadencia del latido), pero exige instrumentar las
sesiones para que escriban ese latido, cuidar credenciales y no filtrar nada
privado en un JSON público. Sin esa instrumentación, cualquier «en vivo»
sería decoración. De momento no está hecho ni prometido: la foto fechada es
el contrato.

**Actualización 2026-12-31:** la vía real ya existe: Neon vía
`/api/estado` (lectura pública) y `POST /api/eventos` protegido con
`OFICINA_TOKEN`; `estado.json` queda como foto de reserva. Los eventos
aceptan `etaMinutos` (cuenta atrás declarada) y `nombre`/`rol`/`color`/
`mesa` para dar de alta o actualizar el catálogo de un agente; con
`soloCatalogo:true` se actualiza el catálogo sin insertar evento ni pisar
la tarea en curso. La planta tiene 16 mesas (0..15): enjambre de 16
especialistas de Reino del Saber.
