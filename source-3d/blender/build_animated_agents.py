"""Bake four animation clips into the production GLB agent models."""
from pathlib import Path
import argparse
import os
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BLENDER = Path(r"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe")
ANIMATOR = Path(__file__).with_name("animate_agents.py")
DEFAULT_MODELS = ROOT / "production-snapshot" / "models" / "agents"
parser = argparse.ArgumentParser()
parser.add_argument("--model-dir", type=Path, default=DEFAULT_MODELS)
parser.add_argument("--only", help="animate one agent GLB")
args = parser.parse_args()
MODELS = args.model_dir

sources = sorted(MODELS.glob(args.only + ".glb")) if args.only else sorted(MODELS.glob("*.glb"))
if not sources:
    raise SystemExit("No se encontraron modelos GLB para animar")
for source in sources:
    fd, temp_name = tempfile.mkstemp(prefix="ofiz-animated-", suffix=".glb")
    os.close(fd)
    temp = Path(temp_name)
    try:
        result = subprocess.run(
            [str(BLENDER), "-b", "--python", str(ANIMATOR), "--", str(source), str(temp)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.STDOUT,
            check=False,
        )
        if result.returncode != 0 or not temp.exists() or temp.stat().st_size < 200_000:
            raise RuntimeError(f"Blender export failed for {source.name} (exit {result.returncode})")
        temp.replace(source)
        print(f"OK {source.name} {source.stat().st_size}", flush=True)
    finally:
        temp.unlink(missing_ok=True)
