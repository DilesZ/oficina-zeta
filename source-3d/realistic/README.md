# Personajes PBR gratuitos

Este flujo crea dos NPC adultos para Oficina Zeta con Blender y MPFB, sin servicios de pago ni créditos. Los dos GLB listos para Three.js están en `production-snapshot/models/agents/pbr/`; se asignan con una selección estable por ID y una variación sutil de altura. La oficina conserva los colores PBR originales de piel, pelo y ropa para no oscurecer ni teñir las texturas.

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
