# Personajes PBR gratuitos

Estos modelos fueron un prototipo gratuito. La oficina volvió a usar las chicas anime originales, con un GLB animado por agente en `production-snapshot/models/agents/`. Los GLB PBR de `production-snapshot/models/agents/pbr/` quedan sin uso en la escena.

El flujo de Blender y MPFB que sigue documentado aquí permite regenerar esos prototipos sin servicios de pago ni créditos.

## Construcción

1. Instala Blender y deja MPFB y sus paquetes gratuitos en un perfil aislado con `bootstrap_mpfb.py`.
2. Ejecuta `generate_mpfb_prototype.py` para `zeta` y `gojo`.
3. Ejecuta `animate_mpfb_prototype.py` para ambos modelos.
4. Optimiza los GLB animados con `optimize_glb_textures.py`.
5. Usa `render_mpfb_poses.py` para revisar Idle, Work, Walk y Celebrate.

Los cuatro clips usan el rig Mixamo incluido por MPFB. El optimizador quita morph targets faciales sin uso en la oficina, conserva mallas y texturas PBR, y reduce el tamaño final a unos 3,6 MB y 2,9 MB.

## Créditos y licencias

- MakeHuman system assets y skins01: CC0.
- Peinados `elvs_adrienne_hair` y `elvs_short_side_do`: Elvaerwyn, paquete comunitario MakeHuman hair02, marcado `CC_by` en sus metadatos. Los peinados se adaptaron al color y a la iluminación de estos personajes. La atribución al autor se conserva en `production-snapshot/models/agents/pbr/ATTRIBUTION.md`.
- MPFB: código AGPL-3.0 usado como herramienta de generación; no se incluye en el Worker.
