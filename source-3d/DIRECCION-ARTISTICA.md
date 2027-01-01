# Personajes 3D de Oficina Zeta

## Base elegida

Los 22 agentes usan el rig anime b-MAG de murilo.kleine, publicado con licencia CC BY 4.0. La base aporta el cuerpo humanoide, la cara, el rig y cuatro opciones de pelo. La ropa se conserva del modelo base, tal como pidió el usuario.

Cada ID de agente conserva su identidad de datos y recibe una combinación propia de tono de piel, color de pelo, color de ojos, textura de expresión y silueta de pelo. Las variaciones se generan desde `agents.json`; no se altera el ID que usa la aplicación.

El recurso es una base anime estilizada de detalle medio. La aplicación no presenta estos personajes como modelos creados desde cero ni como arte de nivel AAA. Si más adelante se necesita una silueta o calidad de producción completamente original, hará falta una fase de modelado y texturizado artístico dedicada.

## Rig y movimiento

Los GLB conservan el esqueleto del modelo. `oficina.js` aplica rotaciones y pequeños desplazamientos a sus huesos según el estado real y el movimiento de cada agente: trabajo, espera, paseo, pensamiento, saludo, error y finalización. Las poses se calculan en Three.js; los GLB no llevan clips de animación horneados.

## Archivos

- Catálogo visual: `source-3d/agents.json`.
- Modelo fuente editable: `source-3d/third-party/bmag/source/rigged-update/ANIME GIRL - FINAL UPDATE.blend`.
- Generación de paletas y expresiones: `source-3d/blender/prepare_agent_textures.py`.
- Exportación de GLB y retratos: `source-3d/blender/export_bmag_agents.py`.
- Personajes comprimidos: `models/agents/<id>.glb`.
- Retratos de ficha y lista: `models/agents/previews/<id>.png`.

Los GLB se exportan con compresión Draco. La app carga los modelos gradualmente y conserva el avatar de respaldo hasta que termina cada descarga.

## Regenerar

Con Python y Pillow instalados, genera las texturas de perfil:

```powershell
python source-3d/blender/prepare_agent_textures.py
```

Después, con Blender 5.3:

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --python source-3d/blender/export_bmag_agents.py
```

Para exportar un solo agente sin renderizar su retrato:

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' --background --python source-3d/blender/export_bmag_agents.py -- --only zeta --no-render
```

La atribución completa está en `source-3d/third-party/bmag/ATTRIBUTION.md`.
