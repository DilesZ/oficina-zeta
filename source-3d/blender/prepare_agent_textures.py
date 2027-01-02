"""Create per-agent anime face, hair and fashion textures from b-MAG maps."""
from __future__ import annotations

import json
from pathlib import Path
from PIL import Image, ImageChops
try:
    import numpy as np
except ImportError:
    np = None

REPO = Path(__file__).resolve().parents[2]
TEXTURE_DIR = REPO / "source-3d" / "third-party" / "bmag" / "source" / "rigged-update" / "TEXTURES" / "DIFFUSE"
OUTPUT_DIR = REPO / "source-3d" / "derived" / "bmag-textures"
PROFILE_FILE = REPO / "source-3d" / "agents.json"

SKIN_SOURCE = (239, 211, 179)
HAIR_SOURCE = (140, 213, 230)
EYE_SOURCE = (66, 184, 167)

EYE_TEXTURES = [
    "eyes_01_open_DIFFUSE.png",
    "eyes_01_half_DIFFUSE.png",
]
MOUTH_TEXTURES = [
    "mouth_smile 01_DIFFUSE.png",
    "mouth_basic_normal_DIFFUSE.png",
    "mouth_smile 02_DIFFUSE.png",
    "mouth_basic_neutral_DIFFUSE.png",
]


def hex_rgb(value: str) -> tuple[int, int, int]:
    value = value.lstrip("#")
    return tuple(int(value[i:i + 2], 16) for i in (0, 2, 4))


def hsv_triplet(rgb: tuple[int, int, int]) -> tuple[int, int, int]:
    pixel = Image.new("RGB", (1, 1), rgb).convert("HSV").getpixel((0, 0))
    return tuple(int(x) for x in pixel)


def recolor(image: Image.Image, source_rgb: tuple[int, int, int], target_rgb: tuple[int, int, int]) -> Image.Image:
    alpha = image.convert("RGBA").getchannel("A")
    hsv = image.convert("RGB").convert("HSV")
    source_h, source_s, source_v = hsv_triplet(source_rgb)
    target_h, target_s, target_v = hsv_triplet(target_rgb)
    hue_delta = target_h - source_h
    sat_scale = target_s / max(1, source_s)
    val_scale = target_v / max(1, source_v)
    hue, sat, val = hsv.split()
    hue = hue.point([(i + hue_delta) % 256 for i in range(256)])
    sat = sat.point([min(255, round(i * sat_scale)) for i in range(256)])
    val = val.point([min(255, round(i * val_scale)) for i in range(256)])
    rgb = Image.merge("HSV", (hue, sat, val)).convert("RGB").convert("RGBA")
    rgb.putalpha(alpha)
    return rgb


def skin_and_eyes(image: Image.Image, skin: tuple[int, int, int], eyes: tuple[int, int, int]) -> Image.Image:
    original = image.convert("RGBA")
    skin_tinted = recolor(original, SKIN_SOURCE, skin)
    eye_tinted = recolor(original, EYE_SOURCE, eyes)
    source_hsv = original.convert("RGB").convert("HSV")
    hue, saturation, value = source_hsv.split()
    hue_mask = hue.point([255 if 70 <= i <= 155 else 0 for i in range(256)])
    sat_mask = saturation.point([255 if i >= 58 else 0 for i in range(256)])
    value_mask = value.point([255 if i >= 35 else 0 for i in range(256)])
    mask = ImageChops.multiply(ImageChops.multiply(hue_mask, sat_mask), value_mask)
    result = Image.composite(eye_tinted, skin_tinted, mask).convert("RGBA")
    result.putalpha(original.getchannel("A"))
    return result


def recolor_mech_clothes(image: Image.Image, outfit: tuple[int, int, int], accent: tuple[int, int, int], metal: tuple[int, int, int]) -> Image.Image:
    """Give the fitted b-MAG outfit a coordinated, jewel-tone fashion palette."""
    source = image.convert("RGB")
    outfit_shadow = tuple(round(v * 0.82) for v in outfit)
    trim = tuple(round(outfit[i] * 0.60 + accent[i] * 0.40) for i in range(3))
    palette = {
        (243, 243, 243): outfit,
        (54, 52, 48): (28, 27, 34),
        (244, 130, 109): metal,
        (54, 112, 109): trim,
        (31, 102, 102): outfit_shadow,
        (66, 150, 132): accent,
        (146, 146, 146): (92, 88, 91),
    }
    result = Image.new("RGB", source.size)
    result.putdata([palette.get(pixel, pixel) for pixel in source.getdata()])
    return result


def recolor_short_skirt(image: Image.Image, outfit: tuple[int, int, int], accent: tuple[int, int, int], metal: tuple[int, int, int]) -> Image.Image:
    """Turn the b-MAG pleated silhouette into a dark, tailored fashion look."""
    source = image.convert("RGB")
    skirt = tuple(round(outfit[i] * 0.66 + accent[i] * 0.34) for i in range(3))
    skirt_shadow = tuple(round(v * 0.62) for v in skirt)
    light_accent = tuple(round(metal[i] * 0.72 + 235 * 0.28) for i in range(3))
    palette = {
        (231, 231, 231): outfit,
        (78, 78, 78): skirt,
        (54, 52, 48): skirt_shadow,
        (32, 31, 28): (24, 23, 28),
        (178, 178, 178): metal,
        (146, 146, 146): (92, 88, 91),
        (231, 197, 194): light_accent,
        (231, 104, 119): accent,
    }
    if np is not None:
        pixels = np.asarray(source, dtype=np.int16)
        centers = np.asarray(tuple(palette), dtype=np.int16)
        targets = np.asarray(tuple(palette.values()), dtype=np.uint8)
        distances = ((pixels[:, :, None, :] - centers[None, None, :, :]) ** 2).sum(axis=3)
        nearest = distances.argmin(axis=2)
        closest_distance = np.take_along_axis(distances, nearest[:, :, None], axis=2)[:, :, 0]
        mapped = targets[nearest]
        recolored = np.where((closest_distance <= 32 ** 2)[:, :, None], mapped, pixels).astype(np.uint8)
        return Image.fromarray(recolored)

    centers = tuple(palette)
    result = Image.new("RGB", source.size)
    def mapped(pixel: tuple[int, int, int]) -> tuple[int, int, int]:
        nearest = min(centers, key=lambda color: sum((pixel[i] - color[i]) ** 2 for i in range(3)))
        distance = sum((pixel[i] - nearest[i]) ** 2 for i in range(3))
        return palette[nearest] if distance <= 32 ** 2 else pixel
    result.putdata([mapped(pixel) for pixel in source.getdata()])
    return result


def main() -> None:
    profiles = json.loads(PROFILE_FILE.read_text(encoding="utf-8"))
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    for index, profile in enumerate(profiles):
        agent_dir = OUTPUT_DIR / profile["id"]
        agent_dir.mkdir(parents=True, exist_ok=True)
        skin = hex_rgb(profile["piel"])
        hair = hex_rgb(profile["cabello"])
        eyes = hex_rgb(profile["acento"])
        eye_file = EYE_TEXTURES[1] if index % 5 == 3 else EYE_TEXTURES[0]
        mouth_file = MOUTH_TEXTURES[index % len(MOUTH_TEXTURES)]

        body = recolor(Image.open(TEXTURE_DIR / "BODY DIFFUSE.png"), SKIN_SOURCE, skin)
        hair_map = recolor(Image.open(TEXTURE_DIR / "HAIR DIFFUSE.png"), HAIR_SOURCE, hair)
        eye_map = skin_and_eyes(Image.open(TEXTURE_DIR / eye_file), skin, eyes)
        mouth_map = recolor(Image.open(TEXTURE_DIR / mouth_file), SKIN_SOURCE, skin)
        mech_clothes = recolor_mech_clothes(
            Image.open(TEXTURE_DIR / "MECH DIFFUSE.png"),
            hex_rgb(profile["ropa"]),
            eyes,
            hex_rgb(profile["metal"]),
        )
        short_skirt = recolor_short_skirt(
            Image.open(TEXTURE_DIR / "SCHOOL DIFFUSE.png"),
            hex_rgb(profile["ropa"]),
            eyes,
            hex_rgb(profile["metal"]),
        )

        for name, image in (
            ("body", body),
            ("hair", hair_map),
            ("eyes", eye_map),
            ("mouth", mouth_map),
            ("mech-clothes", mech_clothes),
            ("short-skirt", short_skirt),
        ):
            path = agent_dir / (name + ".png")
            image.save(path, format="PNG", optimize=True)
        print("ZETA_TEXTURES", profile["id"], eye_file, mouth_file)


if __name__ == "__main__":
    main()
