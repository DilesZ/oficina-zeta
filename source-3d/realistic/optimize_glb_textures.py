"""Convert opaque embedded GLB textures to JPEG while preserving alpha maps."""

from __future__ import annotations

import io
import json
import struct
import sys
from pathlib import Path

from PIL import Image


MAX_TEXTURE_EDGE = 768


def convert_image(data: bytes, name: str) -> tuple[bytes, str] | None:
    try:
        image = Image.open(io.BytesIO(data))
        image.load()
    except Exception:
        return None

    has_alpha = False
    if image.mode in {"RGBA", "LA"}:
        alpha = image.getchannel("A")
        has_alpha = alpha.getextrema() != (255, 255)
    elif image.mode == "P" and "transparency" in image.info:
        has_alpha = True

    if max(image.size) > MAX_TEXTURE_EDGE:
        factor = MAX_TEXTURE_EDGE / max(image.size)
        size = (max(1, round(image.width * factor)), max(1, round(image.height * factor)))
        image = image.resize(size, Image.Resampling.LANCZOS)

    if has_alpha:
        output = io.BytesIO()
        image.convert("RGBA").save(output, format="PNG", optimize=True, compress_level=9)
        encoded = output.getvalue()
        return (encoded, "image/png") if len(encoded) < len(data) else None

    output = io.BytesIO()
    quality = 82 if any(token in name.casefold() for token in ("normal", "bump", "rough", "ao", "height")) else 86
    image.convert("RGB").save(output, format="JPEG", quality=quality, optimize=True, progressive=False)
    encoded = output.getvalue()
    return (encoded, "image/jpeg") if len(encoded) < len(data) else None


def optimize(source: Path, destination: Path) -> dict:
    raw = source.read_bytes()
    if raw[:4] != b"glTF":
        raise ValueError(f"Not a GLB file: {source}")
    _, version, total_length = struct.unpack_from("<4sII", raw, 0)
    if version != 2 or total_length != len(raw):
        raise ValueError("Unsupported or truncated GLB")

    chunks = []
    cursor = 12
    while cursor < len(raw):
        length, chunk_type = struct.unpack_from("<I4s", raw, cursor)
        cursor += 8
        chunks.append((chunk_type, raw[cursor:cursor + length]))
        cursor += length
    json_chunk = next(payload for kind, payload in chunks if kind == b"JSON")
    binary_chunk = next((payload for kind, payload in chunks if kind == b"BIN\x00"), b"")
    document = json.loads(json_chunk.decode("utf-8").rstrip(" \t\r\n\x00"))

    # MPFB's base mesh carries facial expression morph targets. The office
    # drives four skeletal clips and does not use morph targets, so remove
    # these unused payloads before packing the final game-ready GLB.
    for mesh in document.get("meshes", []):
        mesh.pop("weights", None)
        mesh.pop("extras", None)
        for primitive in mesh.get("primitives", []):
            primitive.pop("targets", None)
    for node in document.get("nodes", []):
        node.pop("weights", None)

    accessors = document.get("accessors", [])
    used_accessors: set[int] = set()
    for mesh in document.get("meshes", []):
        for primitive in mesh.get("primitives", []):
            used_accessors.update(primitive.get("attributes", {}).values())
            if "indices" in primitive:
                used_accessors.add(primitive["indices"])
    for animation in document.get("animations", []):
        for sampler in animation.get("samplers", []):
            used_accessors.add(sampler["input"])
            used_accessors.add(sampler["output"])
    for skin in document.get("skins", []):
        if "inverseBindMatrices" in skin:
            used_accessors.add(skin["inverseBindMatrices"])

    accessor_remap = {old: new for new, old in enumerate(sorted(used_accessors))}
    kept_accessors = [accessors[old] for old in sorted(used_accessors)]
    used_views: set[int] = set()
    for accessor in kept_accessors:
        if "bufferView" in accessor:
            used_views.add(accessor["bufferView"])
        sparse = accessor.get("sparse", {})
        for section in (sparse.get("indices", {}), sparse.get("values", {})):
            if "bufferView" in section:
                used_views.add(section["bufferView"])
    for image in document.get("images", []):
        if "bufferView" in image:
            used_views.add(image["bufferView"])
    for mesh in document.get("meshes", []):
        for primitive in mesh.get("primitives", []):
            for extension in primitive.get("extensions", {}).values():
                if "bufferView" in extension:
                    used_views.add(extension["bufferView"])

    old_views = document.get("bufferViews", [])
    view_remap = {old: new for new, old in enumerate(sorted(used_views))}
    kept_old_views = sorted(used_views)

    def remap_accessor(index: int) -> int:
        return accessor_remap[index]

    for mesh in document.get("meshes", []):
        for primitive in mesh.get("primitives", []):
            primitive["attributes"] = {key: remap_accessor(value) for key, value in primitive.get("attributes", {}).items()}
            if "indices" in primitive:
                primitive["indices"] = remap_accessor(primitive["indices"])
            for extension in primitive.get("extensions", {}).values():
                if "bufferView" in extension:
                    extension["bufferView"] = view_remap[extension["bufferView"]]
    for animation in document.get("animations", []):
        for sampler in animation.get("samplers", []):
            sampler["input"] = remap_accessor(sampler["input"])
            sampler["output"] = remap_accessor(sampler["output"])
    for skin in document.get("skins", []):
        if "inverseBindMatrices" in skin:
            skin["inverseBindMatrices"] = remap_accessor(skin["inverseBindMatrices"])
    for accessor in kept_accessors:
        if "bufferView" in accessor:
            accessor["bufferView"] = view_remap[accessor["bufferView"]]
        sparse = accessor.get("sparse", {})
        for section in (sparse.get("indices", {}), sparse.get("values", {})):
            if "bufferView" in section:
                section["bufferView"] = view_remap[section["bufferView"]]
    for image in document.get("images", []):
        if "bufferView" in image:
            image["bufferView"] = view_remap[image["bufferView"]]
    document["accessors"] = kept_accessors
    document["bufferViews"] = [old_views[index] for index in kept_old_views]

    replacements: dict[int, bytes] = {}
    for image in document.get("images", []):
        if "bufferView" not in image:
            continue
        index = image["bufferView"]
        view = document["bufferViews"][index]
        old_view = old_views[kept_old_views[index]]
        offset = old_view.get("byteOffset", 0)
        original = binary_chunk[offset:offset + old_view["byteLength"]]
        compressed = convert_image(original, image.get("name", ""))
        if compressed is not None:
            replacements[index] = compressed[0]
            image["mimeType"] = compressed[1]

    rebuilt = bytearray()
    for index, view in enumerate(document.get("bufferViews", [])):
        while len(rebuilt) % 4:
            rebuilt.append(0)
        old_view = old_views[kept_old_views[index]]
        old_offset = old_view.get("byteOffset", 0)
        old_data = binary_chunk[old_offset:old_offset + old_view["byteLength"]]
        payload = replacements.get(index, old_data)
        view["byteOffset"] = len(rebuilt)
        view["byteLength"] = len(payload)
        rebuilt.extend(payload)
    while len(rebuilt) % 4:
        rebuilt.append(0)
    if document.get("buffers"):
        document["buffers"][0]["byteLength"] = len(rebuilt)

    json_bytes = json.dumps(document, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4:
        json_bytes += b" "
    binary_bytes = bytes(rebuilt)
    output = bytearray(struct.pack("<4sII", b"glTF", 2, 0))
    output.extend(struct.pack("<I4s", len(json_bytes), b"JSON"))
    output.extend(json_bytes)
    output.extend(struct.pack("<I4s", len(binary_bytes), b"BIN\x00"))
    output.extend(binary_bytes)
    struct.pack_into("<I", output, 8, len(output))
    destination.write_bytes(output)
    return {
        "source_bytes": len(raw),
        "optimized_bytes": len(output),
        "converted_images": len(replacements),
        "removed_morph_targets": True,
        "animations": [item.get("name") for item in document.get("animations", [])],
    }


def main() -> None:
    if "--" not in sys.argv:
        raise SystemExit("Pass source and destination GLB paths after --")
    args = sys.argv[sys.argv.index("--") + 1:]
    if len(args) != 2:
        raise SystemExit("Expected source and destination GLB paths")
    result = optimize(Path(args[0]), Path(args[1]))
    print(json.dumps(result, indent=2), flush=True)


if __name__ == "__main__":
    main()
