"""Export the licensed b-MAG rig as the distinct Office Zeta agent models."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector

REPO = Path(__file__).resolve().parents[2]
ASSET_DIR = REPO / "source-3d" / "third-party" / "bmag" / "source" / "rigged-update"
SOURCE_BLEND = ASSET_DIR / "ANIME GIRL - FINAL UPDATE.blend"
PROFILE_FILE = REPO / "source-3d" / "agents.json"
TEXTURE_ROOT = REPO / "source-3d" / "derived" / "bmag-textures"
MODEL_DIR = REPO / "models" / "agents"
PREVIEW_DIR = MODEL_DIR / "previews"

HAIR_COLLECTIONS = {
    "original": "Collection 6",
    "bob": "Collection 7",
    "long": "Collection 8",
    "short": "Collection 9",
}
HAIR_STYLE = {
    "barrido": "original", "corto": "short", "bob": "bob", "trenza": "original",
    "rizo": "bob", "asimetrico": "original", "recogido": "long", "despeinado": "short",
    "onda": "long", "fade": "short", "liso": "original",
}
HAIR_OBJECTS = {
    "Collection 6": "HAIR REF ORIGINAL.000",
    "Collection 7": "hair cute.000",
    "Collection 8": "hair cute.001",
    "Collection 9": "hair.001",
}

OUTFIT_OBJECTS = {
    "city": {"the kid.007", "the kid.018", "Torus.001", "the kid.008", "the kid.013"},
    "mech": {"the kid.004", "the kid.006", "the kid.003", "the kid.001", "the kid.011", "the kid.005"},
    "school": {"the kid.010", "the kid.019", "the kid.020", "the kid.009"},
}


def image_for(material_name: str, agent_id: str) -> Path | None:
    per_agent = {
        "MAIN BODY": "body.png",
        "EYES": "eyes.png",
        "MOUTH": "mouth.png",
        "HAIR": "hair.png",
    }
    if material_name == "CITY CLOTHES":
        return ASSET_DIR / "TEXTURES" / "DIFFUSE" / "CITY DIFFUSE.png"
    if material_name == "MECH CLOTHES":
        return TEXTURE_ROOT / agent_id / "mech-clothes.png"
    if material_name == "SCHOOL CLOTHES":
        return TEXTURE_ROOT / agent_id / "short-skirt.png"
    filename = per_agent.get(material_name)
    return TEXTURE_ROOT / agent_id / filename if filename else None


def make_material(material: bpy.types.Material, agent_id: str) -> None:
    image_path = image_for(material.name, agent_id)
    if not image_path or not image_path.exists():
        return
    material.use_nodes = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    nodes.clear()
    output = nodes.new("ShaderNodeOutputMaterial")
    output.location = (520, 20)
    shader = nodes.new("ShaderNodeBsdfPrincipled")
    shader.location = (250, 20)
    if material.name == "HAIR":
        shader.inputs["Roughness"].default_value = .38
        if "Coat Weight" in shader.inputs:
            shader.inputs["Coat Weight"].default_value = .24
            shader.inputs["Coat Roughness"].default_value = .28
    elif material.name == "EYES":
        shader.inputs["Roughness"].default_value = .22
        if "Coat Weight" in shader.inputs:
            shader.inputs["Coat Weight"].default_value = .18
    elif material.name in {"MAIN BODY", "MOUTH"}:
        shader.inputs["Roughness"].default_value = .65
        if "Subsurface Weight" in shader.inputs:
            shader.inputs["Subsurface Weight"].default_value = .035
    else:
        shader.inputs["Roughness"].default_value = .62

    image = bpy.data.images.load(str(image_path), check_existing=True)
    image.filepath = str(image_path)
    image.colorspace_settings.name = "sRGB"
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = image
    tex.interpolation = "Linear"
    tex.location = (-300, 80)
    links.new(tex.outputs["Color"], shader.inputs["Base Color"])
    links.new(shader.outputs["BSDF"], output.inputs["Surface"])


def look_at(obj: bpy.types.Object, point: tuple[float, float, float]) -> None:
    obj.rotation_euler = (Vector(point) - obj.location).to_track_quat("-Z", "Y").to_euler()


def setup_preview(samples: int) -> None:
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 320
    scene.render.resolution_y = 320
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "AgX"
    scene.world.use_nodes = True
    scene.world.node_tree.nodes.get("Background").inputs["Color"].default_value = (.06, .07, .12, 1)
    scene.world.node_tree.nodes.get("Background").inputs["Strength"].default_value = .6

    camera_data = bpy.data.cameras.new("Zeta · retrato anime")
    camera = bpy.data.objects.new("Zeta · retrato anime", camera_data)
    scene.collection.objects.link(camera)
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 2.05
    camera.location = (0, -3.4, 1.02)
    look_at(camera, (0, 0, .98))
    scene.camera = camera
    for name, location, energy, size in (
        ("Zeta · key", (-3, -3, 3.2), 500, 3),
        ("Zeta · fill", (3, -2, 2.0), 260, 3),
        ("Zeta · rim", (0, 2, 2.7), 420, 2),
    ):
        data = bpy.data.lights.new(name, "AREA")
        data.energy = energy
        data.shape = "DISK"
        data.size = size
        light = bpy.data.objects.new(name, data)
        scene.collection.objects.link(light)
        light.location = location
        look_at(light, (0, 0, 1.15))


def set_agent_scene(profile: dict, render: bool, outfit: str) -> tuple[bpy.types.Object, list[bpy.types.Object]]:
    bpy.ops.wm.open_mainfile(filepath=str(SOURCE_BLEND))
    rig = bpy.data.objects["metarig"]
    hair_collection = HAIR_COLLECTIONS[HAIR_STYLE.get(profile.get("pelo"), "original")]
    hair_object = bpy.data.objects[HAIR_OBJECTS[hair_collection]]
    selected_names = {"metarig", "the kid.000", *OUTFIT_OBJECTS[outfit], HAIR_OBJECTS[hair_collection]}
    selected = [obj for obj in bpy.data.objects if obj.name in selected_names]
    if len(selected) != len(selected_names):
        raise RuntimeError("Faltan objetos b-MAG seleccionados para " + profile["id"])
    for collection in bpy.data.collections:
        collection.hide_viewport = False
        collection.hide_render = False
    for obj in bpy.data.objects:
        enabled = obj.name in selected_names
        if obj.type == "MESH":
            obj.hide_render = not enabled
        if enabled:
            obj.hide_set(False)
            obj.hide_viewport = False
    for material in bpy.data.materials:
        make_material(material, profile["id"])
    # Keep the source rig at rest. Oficina Zeta applies small procedural
    # animations in Three.js so each profile shares one compact GLB path.
    rig.animation_data_clear()
    rig["Attribution"] = "b-MAG by murilo.kleine, CC BY 4.0"
    rig["Source"] = "https://sketchfab.com/3d-models/rigged-anime-girl-outfits-facial-expressions-7deb2ee3b4da42769c2578e5d761a73c"
    if render:
        setup_preview(4)
        bpy.context.scene.frame_set(0)
    return rig, selected


def export_profile(profile: dict, render: bool, draco_level: int, outfit: str, model_dir: Path) -> None:
    rig, selected = set_agent_scene(profile, render, outfit)
    model_dir.mkdir(parents=True, exist_ok=True)
    preview_dir = model_dir / "previews"
    preview_dir.mkdir(parents=True, exist_ok=True)
    if render:
        preview = preview_dir / (profile["id"] + ".png")
        bpy.context.scene.render.filepath = str(preview)
        bpy.ops.render.render(write_still=True)
    bpy.context.scene.frame_set(0)
    bpy.ops.object.select_all(action="DESELECT")
    for obj in selected:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = rig
    output = model_dir / (profile["id"] + ".glb")
    bpy.ops.export_scene.gltf(
        filepath=str(output), export_format="GLB", use_selection=True,
        export_animations=False, export_nla_strips=False, export_skins=True,
        export_morph=True, export_yup=True, export_apply=True,
        export_materials="EXPORT", export_texcoords=True, export_normals=True,
        export_tangents=False, export_cameras=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=draco_level,
        export_lights=False, export_extras=True,
    )
    print("ZETA_BMAG_MODEL", profile["id"], outfit, HAIR_STYLE.get(profile.get("pelo"), "original"), output.stat().st_size)


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", help="export just one stable agent id")
    parser.add_argument("--outfit", choices=tuple(OUTFIT_OBJECTS), default="city")
    parser.add_argument("--split-outfits", action="store_true", help="alternate 11 fitted shorts and 11 short-skirt outfits")
    parser.add_argument("--output-dir", type=Path, default=MODEL_DIR)
    parser.add_argument("--no-render", action="store_true", help="skip preview PNG rendering")
    parser.add_argument("--draco-level", type=int, default=5)
    args = parser.parse_args(argv)
    all_profiles = json.loads(PROFILE_FILE.read_text(encoding="utf-8"))
    outfit_by_id = {
        profile["id"]: ("mech" if index % 2 == 0 else "school")
        for index, profile in enumerate(all_profiles)
    }
    profiles = all_profiles
    if args.only:
        profiles = [profile for profile in profiles if profile["id"] == args.only]
    if not profiles:
        raise SystemExit("No se encontró el perfil solicitado")
    for profile in profiles:
        export_profile(
            profile,
            render=not args.no_render,
            draco_level=max(0, min(10, args.draco_level)),
            outfit=outfit_by_id[profile["id"]] if args.split_outfits else args.outfit,
            model_dir=args.output_dir,
        )


if __name__ == "__main__":
    main()
