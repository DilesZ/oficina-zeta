"""Create an original PBR woman with the free MPFB / MakeHuman asset packs.

Run with the isolated Blender profile prepared by bootstrap_mpfb.py:
  $env:BLENDER_USER_RESOURCES = <the profile used by bootstrap_mpfb.py>
  blender --background --python source-3d/realistic/generate_mpfb_prototype.py -- <name>
"""

from __future__ import annotations

import importlib
import json
import sys
import tempfile
from array import array
from pathlib import Path

import bpy


REPO = Path(__file__).resolve().parents[2]
OUTPUT_DIR = REPO / "source-3d" / "realistic" / "prototypes"


def get_name() -> str:
    if "--" not in sys.argv:
        return "zeta"
    return sys.argv[sys.argv.index("--") + 1].lower()


def find_asset(asset_service, subdir: str, filename: str) -> Path:
    target = filename.casefold()
    for path in asset_service.list_mhclo_assets(subdir):
        if path.name.casefold() == target:
            return Path(path)
    for path in asset_service.list_mhmat_assets(subdir):
        if path.name.casefold() == target:
            return Path(path)
    raise FileNotFoundError(f"MPFB asset missing: {subdir}/{filename}")


def delete_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.curves, bpy.data.cameras, bpy.data.lights):
        for datablock in list(datablocks):
            if datablock.users == 0:
                datablocks.remove(datablock)


def configure_phenotype(target_service, name: str) -> dict:
    macro = target_service.get_default_macro_info_dict()
    macro.update({
        "gender": 0.0,
        "age": 0.48,
        "muscle": 0.38,
        "weight": 0.43,
        "height": 0.54 if name == "zeta" else 0.50,
        "proportions": 0.52,
        "cupsize": 0.38,
        "firmness": 0.52,
    })
    return macro


def add_asset(human_service, path: Path, basemesh, asset_type: str):
    return human_service.add_mhclo_asset(
        str(path), basemesh, asset_type=asset_type, subdiv_levels=0,
        material_type="MAKESKIN", set_up_rigging=True,
        interpolate_weights=True, import_subrig=True, import_weights=True,
    )


def apply_skin(filepath: Path, basemesh) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    basemesh.select_set(True)
    bpy.context.view_layer.objects.active = basemesh
    result = bpy.ops.mpfb.load_library_material(filepath=str(filepath))
    if "FINISHED" not in result:
        raise RuntimeError(f"Could not apply skin: {filepath}")


def recolor_hair(image, color_hex: str) -> None:
    raw = color_hex.lstrip("#")
    srgb = tuple(int(raw[index:index + 2], 16) / 255 for index in (0, 2, 4))
    linear = tuple(value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4 for value in srgb)
    channels = image.channels
    pixels = array("f", [0.0]) * (image.size[0] * image.size[1] * channels)
    image.pixels.foreach_get(pixels)
    stride = channels
    for index in range(0, len(pixels), stride):
        lum = 0.2126 * pixels[index] + 0.7152 * pixels[index + 1] + 0.0722 * pixels[index + 2]
        shade = 0.35 + 0.65 * lum
        pixels[index] = min(1.0, linear[0] * shade)
        pixels[index + 1] = min(1.0, linear[1] * shade)
        pixels[index + 2] = min(1.0, linear[2] * shade)
    image.pixels.foreach_set(pixels)


def downsample_source_images(max_edge: int = 1024, hair_color: str = "#3f2a20") -> None:
    jpeg_root = Path(tempfile.gettempdir()) / "ofiz-realistic-jpeg"
    jpeg_root.mkdir(parents=True, exist_ok=True)
    for image in list(bpy.data.images):
        if image.source == "VIEWER" or image.name == "Viewer Node":
            continue
        width, height = image.size
        if width <= 0 or height <= 0:
            continue
        path_text = image.filepath.replace("\\", "/").casefold()
        lower = image.name.casefold()
        is_hair_texture = "/hair/" in path_text and not any(token in lower for token in ("normal", "bump", "rough", "ao", "height"))
        if is_hair_texture:
            recolor_hair(image, hair_color)
        if max(width, height) > max_edge:
            scale = max_edge / max(width, height)
            image.scale(max(1, round(width * scale)), max(1, round(height * scale)))

        is_color_map = any(token in lower for token in ("diffuse", "skin", "eye", "teeth"))
        is_color_map = is_color_map or is_hair_texture
        is_data_map = any(token in lower for token in ("normal", "bump", "rough", "ao", "height"))
        if image.channels == 4:
            pixels = array("f", [0.0]) * (image.size[0] * image.size[1] * 4)
            image.pixels.foreach_get(pixels)
            has_transparency = any(pixels[index] < 0.999 for index in range(3, len(pixels), 4))
        else:
            has_transparency = False
        if is_color_map and not is_data_map and not has_transparency:
            jpeg_path = jpeg_root / (image.name.rsplit(".", 1)[0] + ".jpg")
            image.filepath_raw = str(jpeg_path)
            image.file_format = "JPEG"
            image.save()
        image.pack()


def setup_preview(basename: str) -> Path:
    scene = bpy.context.scene
    # This machine has an older Intel HD 620 driver; EEVEE can crash it.
    # CPU Cycles keeps the free local preview reliable.
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 20
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 600
    scene.render.resolution_y = 750
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.world.color = (0.055, 0.065, 0.09)

    camera_data = bpy.data.cameras.new("Portrait Camera")
    camera = bpy.data.objects.new("Portrait Camera", camera_data)
    scene.collection.objects.link(camera)
    camera.location = (0.0, -4.4, 1.20)
    target = bpy.mathutils.Vector((0.0, 0.0, 0.98)) if hasattr(bpy, "mathutils") else None
    if target is None:
        from mathutils import Vector
        target = Vector((0.0, 0.0, 0.98))
    camera.rotation_euler = (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 2.25
    scene.camera = camera

    def area_light(name: str, location, energy: float, color, size: float):
        data = bpy.data.lights.new(name, "AREA")
        obj = bpy.data.objects.new(name, data)
        scene.collection.objects.link(obj)
        obj.location = location
        data.energy = energy
        data.color = color
        data.shape = "DISK"
        data.size = size
        obj.rotation_euler = (target - obj.location).to_track_quat("-Z", "Y").to_euler()

    area_light("Key warm", (3.0, -3.2, 4.2), 520, (1.0, 0.78, 0.62), 3.2)
    area_light("Fill cool", (-3.0, -2.0, 2.4), 390, (0.57, 0.73, 1.0), 3.5)
    area_light("Hair rim", (0.5, 2.0, 3.2), 680, (0.72, 0.82, 1.0), 2.0)

    floor_mesh = bpy.data.meshes.new("Preview floor")
    floor_mesh.from_pydata([(-4, -4, -0.02), (4, -4, -0.02), (4, 4, -0.02), (-4, 4, -0.02)], [], [(0, 1, 2, 3)])
    floor_mesh.materials.clear()
    floor = bpy.data.objects.new("Preview floor", floor_mesh)
    scene.collection.objects.link(floor)
    floor_mat = bpy.data.materials.new("Preview floor neutral")
    floor_mat.diffuse_color = (0.045, 0.055, 0.08, 1.0)
    floor.data.materials.append(floor_mat)
    floor.hide_render = False

    preview = OUTPUT_DIR / f"{basename}-preview.png"
    scene.render.filepath = str(preview)
    return preview


def main() -> None:
    name = get_name()
    if name not in {"zeta", "gojo"}:
        raise ValueError("Prototype name must be zeta or gojo")

    addon_module = "bl_ext.user_default.mpfb"
    if addon_module not in bpy.context.preferences.addons.keys():
        bpy.ops.preferences.addon_enable(module=addon_module)

    services = importlib.import_module(addon_module + ".services")
    AssetService = services.AssetService
    HumanService = services.HumanService
    TargetService = services.TargetService

    skin_filename = "toigo_light_skin_with_natural_makeup.mhmat" if name == "zeta" else "toigo_light_skin_female_freckles.mhmat"
    hair_filename = "elvs_adrienne_hair.mhclo" if name == "zeta" else "elvs_short_side_do.mhclo"
    clothing_filename = "female_elegantsuit01.mhclo" if name == "zeta" else "female_casualsuit01.mhclo"
    shoe_filename = "shoes04.mhclo" if name == "zeta" else "shoes05.mhclo"

    skin = find_asset(AssetService, "skins", skin_filename)
    hair = find_asset(AssetService, "hair", hair_filename)
    clothes = find_asset(AssetService, "clothes", clothing_filename)
    shoes = find_asset(AssetService, "clothes", shoe_filename)
    eyes = find_asset(AssetService, "eyes", "high-poly.mhclo")
    eyebrows = find_asset(AssetService, "eyebrows", "eyebrow003.mhclo")
    lashes = find_asset(AssetService, "eyelashes", "eyelashes01.mhclo")
    teeth = find_asset(AssetService, "teeth", "teeth_base.mhclo")

    delete_scene()
    basemesh = HumanService.create_human(
        mask_helpers=True, detailed_helpers=False, extra_vertex_groups=True,
        feet_on_ground=True, scale=0.1,
        macro_detail_dict=configure_phenotype(TargetService, name),
    )
    basemesh.name = "Zeta · PBR human" if name == "zeta" else "Gojo · PBR human"

    rig = HumanService.add_builtin_rig(basemesh, "mixamo", import_weights=True)
    if rig is None:
        raise RuntimeError("MPFB did not create its Mixamo rig")
    rig.name = "Zeta · Mixamo rig" if name == "zeta" else "Gojo · Mixamo rig"

    apply_skin(skin, basemesh)
    for asset_path, asset_type in (
        (eyes, "Eyes"), (eyebrows, "Eyebrows"), (lashes, "Eyelashes"),
        (teeth, "Teeth"), (hair, "Hair"), (clothes, "Clothes"), (shoes, "Clothes"),
    ):
        add_asset(HumanService, asset_path, basemesh, asset_type)
        print(f"ATTACHED {asset_type} {asset_path.name}", flush=True)

    downsample_source_images(1024, "#38271f" if name == "zeta" else "#98866d")

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    preview = setup_preview(name)
    bpy.ops.render.render(write_still=True)

    bpy.ops.object.select_all(action="DESELECT")
    for obj in bpy.context.scene.objects:
        if obj.type in {"MESH", "ARMATURE"} and obj.name != "Preview floor":
            obj.select_set(True)
    bpy.context.view_layer.objects.active = rig

    glb_path = OUTPUT_DIR / f"{name}-realistic.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path), export_format="GLB", use_selection=True,
        export_skins=True, export_animations=True, export_force_sampling=True,
        export_yup=True, export_apply=False, export_tangents=True,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=8,
        export_materials="EXPORT", export_image_format="AUTO",
    )

    blend_path = OUTPUT_DIR / f"{name}-realistic.blend"
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))

    bones = [bone.name for bone in rig.data.bones]
    report = {
        "name": name,
        "preview": str(preview),
        "glb": str(glb_path),
        "blend": str(blend_path),
        "glb_bytes": glb_path.stat().st_size,
        "bones": bones,
        "meshes": [obj.name for obj in bpy.context.scene.objects if obj.type == "MESH"],
    }
    report_path = OUTPUT_DIR / f"{name}-report.json"
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("MODEL_REPORT " + json.dumps({k: v for k, v in report.items() if k != "bones"}), flush=True)
    print("BONES " + ", ".join(bones), flush=True)


if __name__ == "__main__":
    main()
