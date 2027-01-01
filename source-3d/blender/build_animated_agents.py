"""Bake four animation clips into the production GLB agent models."""
from pathlib import Path
import os
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BLENDER = Path(r"C:\Program Files\Blender Foundation\Blender 5.3\blender.exe")
ANIMATOR = Path(__file__).with_name("animate_agents.py")
MODELS = ROOT / "production-snapshot" / "models" / "agents"

for source in sorted(MODELS.glob("*.glb")):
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
