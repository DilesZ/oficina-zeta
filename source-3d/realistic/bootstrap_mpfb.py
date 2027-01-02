"""Install the free MPFB addon and CC0/CC-BY assets in an isolated Blender profile."""

from __future__ import annotations

import sys
from pathlib import Path

import bpy


def argument_after_separator() -> Path:
    if "--" not in sys.argv:
        raise SystemExit("Pass the downloaded asset directory after --")
    return Path(sys.argv[sys.argv.index("--") + 1]).resolve()


def main() -> None:
    asset_root = argument_after_separator()
    addon_zip = asset_root / "mpfb2-latest.zip"
    installed = next(
        (name for name in bpy.context.preferences.addons.keys() if name.endswith(".mpfb")),
        None,
    )
    if installed is None:
        bpy.ops.extensions.package_install_files(
            filepath=str(addon_zip), repo="user_default", enable_on_install=True
        )
        installed = next(
            (name for name in bpy.context.preferences.addons.keys() if name.endswith(".mpfb")),
            None,
        )
    if installed is None:
        raise RuntimeError("Blender did not enable the MPFB extension")

    import importlib

    services = importlib.import_module(installed + ".services")
    AssetService = services.AssetService
    LocationService = services.LocationService

    data_root = Path(LocationService.get_user_data())
    data_root.mkdir(parents=True, exist_ok=True)
    for filename in (
        "makehuman_system_assets_cc0.zip",
        "skins01_cc0.zip",
        "hair02_ccby.zip",
    ):
        archive = asset_root / filename
        ok, error, fixed, details = AssetService.install_asset_pack_zip(
            str(archive), str(data_root), "BLOCK"
        )
        if not ok:
            raise RuntimeError(f"Could not install {filename}: {error}")
        print(f"ASSET_PACK {filename} fixed={fixed} details={details}", flush=True)

    AssetService.update_all_asset_lists()
    print("USER_DATA " + str(data_root), flush=True)
    for asset_type in ("clothes", "hair"):
        assets = AssetService.list_mhclo_assets(asset_type)
        print(f"MHCLO {asset_type} {len(assets)}", flush=True)
        for asset in assets:
            path = Path(asset)
            if any(fragment in str(path).lower() for fragment in ("female_casualsuit01", "female_elegantsuit01", "elvs_short_side_do", "elvs_adrienne_hair")):
                print(f"ASSET {asset_type} {path}", flush=True)

    skins = AssetService.list_mhmat_assets("skins")
    print(f"MHMAT skins {len(skins)}", flush=True)
    for asset in skins:
        path = Path(asset)
        if any(fragment in str(path).lower() for fragment in ("toigo_light_skin_female_ginger.mhmat", "toigo_light_skin_female_freckles.mhmat", "skalldyrssuppe_creamy_female.mhmat")):
            print(f"ASSET skins {path}", flush=True)


if __name__ == "__main__":
    main()
