"""Render small previews of the baked Mixamo clips for visual review."""

from __future__ import annotations

import sys
from pathlib import Path

import bpy


ROOT = Path(__file__).resolve().parents[2]
PROTOTYPES = ROOT / "source-3d" / "realistic" / "prototypes"


def main() -> None:
    name = sys.argv[sys.argv.index("--") + 1].lower() if "--" in sys.argv else "zeta"
    blend = PROTOTYPES / f"{name}-realistic-animated.blend"
    bpy.ops.wm.open_mainfile(filepath=str(blend))
    scene = bpy.context.scene
    scene.render.resolution_percentage = 55
    scene.cycles.samples = 8
    scene.cycles.use_denoising = True
    armature = next(obj for obj in scene.objects if obj.type == "ARMATURE")
    for action_name in ("Idle", "Work", "Walk", "Celebrate"):
        action = bpy.data.actions.get(action_name)
        armature.animation_data.action = action
        if action and len(action.slots):
            armature.animation_data.action_slot = action.slots[0]
        scene.frame_set((int(action.frame_range[0]) + int(action.frame_range[1])) // 2)
        scene.render.filepath = str(PROTOTYPES / f"{name}-{action_name.lower()}-preview.png")
        bpy.ops.render.render(write_still=True)
        print(f"POSE_PREVIEW {action_name} {scene.render.filepath}", flush=True)


if __name__ == "__main__":
    main()
