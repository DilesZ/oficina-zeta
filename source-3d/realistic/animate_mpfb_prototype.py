"""Bake natural, loopable work / walk / idle / celebration clips for MPFB's Mixamo rig."""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Euler, Matrix, Quaternion, Vector


ROOT = Path(__file__).resolve().parents[2]
PROTOTYPES = ROOT / "source-3d" / "realistic" / "prototypes"
FPS = 24


def prototype_name() -> str:
    return sys.argv[sys.argv.index("--") + 1].lower() if "--" in sys.argv else "zeta"


def bone_name(name: str) -> str:
    return "mixamorig:" + name


def make_action(armature, name: str, clip_frames: list[int], pose_function) -> None:
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    armature.animation_data_create()
    armature.animation_data.action = action
    if len(action.slots):
        armature.animation_data.action_slot = action.slots[0]
    pose_bones = armature.pose.bones
    rest = {pb.name: Quaternion((1, 0, 0, 0)) for pb in pose_bones}
    end = clip_frames[-1]

    for frame in clip_frames:
        phase = (frame - clip_frames[0]) / (end - clip_frames[0]) * math.tau
        for pb in pose_bones:
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = rest[pb.name]
            pb.location = (0, 0, 0)
            pb.scale = (1, 1, 1)
        bpy.context.scene.frame_set(frame)
        bpy.context.view_layer.update()
        pose_function(phase, frame)
        bpy.context.view_layer.update()
        for pb in pose_bones:
            if abs(pb.rotation_quaternion.dot(rest[pb.name])) < 0.999999:
                pb.keyframe_insert(data_path="rotation_quaternion", frame=frame, group=pb.name)
            if pb.name == bone_name("Hips") and pb.location.length > 0.0001:
                pb.keyframe_insert(data_path="location", frame=frame, group=pb.name)

    for layer in action.layers:
        for strip in layer.strips:
            bag = strip.channelbag(action.slots[0])
            if not bag:
                continue
            for curve in bag.fcurves:
                for key in curve.keyframe_points:
                    key.interpolation = "BEZIER"
                    key.handle_left_type = "AUTO_CLAMPED"
                    key.handle_right_type = "AUTO_CLAMPED"
    action.frame_range = (clip_frames[0], end)
    print(f"ACTION {name} frames={len(clip_frames)}", flush=True)


def reset_pose(armature) -> None:
    for pb in armature.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()


def point_bone(armature, name: str, direction) -> None:
    pb = armature.pose.bones.get(bone_name(name))
    if not pb:
        return
    bpy.context.view_layer.update()
    head = pb.head.copy()
    current = (pb.tail - pb.head).normalized()
    target = Vector(direction).normalized()
    delta = current.rotation_difference(target)
    rotation = delta @ pb.matrix.to_3x3().to_quaternion()
    pb.matrix = Matrix.Translation(head) @ rotation.to_matrix().to_4x4()
    bpy.context.view_layer.update()


def rotate(armature, name: str, x=0.0, y=0.0, z=0.0) -> None:
    pb = armature.pose.bones.get(bone_name(name))
    if pb:
        pb.rotation_quaternion = Euler((x, y, z), "XYZ").to_quaternion()


def relax_arms(armature, sway_left=0.0, sway_right=0.0, elbow=0.12) -> None:
    point_bone(armature, "LeftArm", (0.12, sway_left, -0.34))
    point_bone(armature, "RightArm", (-0.12, sway_right, -0.34))
    point_bone(armature, "LeftForeArm", (0.025, -0.015, -0.30 - elbow))
    point_bone(armature, "RightForeArm", (-0.025, -0.015, -0.30 - elbow))
    rotate(armature, "LeftHand", 0.04, 0.0, -0.04)
    rotate(armature, "RightHand", 0.04, 0.0, 0.04)


def make_idle(armature):
    def pose(phase, _frame):
        breath = math.sin(phase)
        relax_arms(armature, 0.012 * breath, -0.012 * breath)
        rotate(armature, "Spine", 0.012 * breath, 0.0, 0.0)
        rotate(armature, "Spine1", 0.016 * breath, 0.008 * math.sin(phase * 0.5), 0.0)
        rotate(armature, "Spine2", 0.009 * breath, 0.0, 0.0)
        rotate(armature, "Neck", 0.008 * math.sin(phase * 0.5), 0.012 * math.sin(phase * 0.7), 0.0)
        rotate(armature, "Head", 0.012 * math.sin(phase * 0.65), 0.035 * math.sin(phase * 0.45), 0.009 * math.sin(phase * 0.7))
    make_action(armature, "Idle", [1, 13, 25, 37, 49], pose)


def make_work(armature):
    def pose(phase, _frame):
        # Knees stay in front of the seat, lower legs hang toward the floor.
        point_bone(armature, "LeftUpLeg", (0.02, -0.80, -0.38))
        point_bone(armature, "RightUpLeg", (-0.02, -0.80, -0.38))
        point_bone(armature, "LeftLeg", (0.0, 0.10, -0.80))
        point_bone(armature, "RightLeg", (0.0, 0.10, -0.80))
        point_bone(armature, "LeftFoot", (0.0, -0.94, -0.08))
        point_bone(armature, "RightFoot", (0.0, -0.94, -0.08))
        rotate(armature, "Spine", 0.06, 0.0, 0.0)
        rotate(armature, "Spine1", 0.11 + math.sin(phase * 2.0) * 0.01, 0.0, 0.0)
        rotate(armature, "Spine2", 0.045 + math.sin(phase) * 0.008, 0.0, 0.0)
        # Hands settle above the keyboard and alternate light keystrokes.
        tap_l = math.sin(phase * 6.0) * 0.025
        tap_r = math.sin(phase * 6.7 + 1.1) * 0.025
        point_bone(armature, "LeftArm", (0.13, -0.15, -0.18))
        point_bone(armature, "RightArm", (-0.13, -0.15, -0.18))
        point_bone(armature, "LeftForeArm", (0.04, -0.25, 0.03 + tap_l))
        point_bone(armature, "RightForeArm", (-0.04, -0.25, 0.03 + tap_r))
        rotate(armature, "LeftHand", 0.18 + tap_l, 0.0, -0.06)
        rotate(armature, "RightHand", 0.18 + tap_r, 0.0, 0.06)
        rotate(armature, "Neck", 0.04 + math.sin(phase * 0.5) * 0.01, 0.0, 0.0)
        rotate(armature, "Head", 0.035 + math.sin(phase * 0.65) * 0.012, 0.014 * math.sin(phase * 0.7), 0.0)
        for side, offset in (("Left", 0.0), ("Right", 1.1)):
            for finger in ("Index", "Middle", "Ring", "Pinky"):
                pulse = max(0.0, math.sin(phase * 6.0 + offset + len(finger) * 0.6))
                for joint in (1, 2, 3):
                    rotate(armature, f"{side}Hand{finger}{joint}", 0.05 + pulse * 0.13, 0.0, 0.0)
            rotate(armature, side + "HandThumb1", 0.08 + max(0.0, math.sin(phase * 6.0 + offset)) * 0.08, 0.0, 0.0)
    make_action(armature, "Work", list(range(1, 49, 3)) + [49], pose)


def make_walk(armature):
    def pose(phase, _frame):
        stride = math.sin(phase)
        counter = math.sin(phase + math.pi)
        point_bone(armature, "LeftUpLeg", (0.0, -stride * 0.38, -0.91))
        point_bone(armature, "RightUpLeg", (0.0, -counter * 0.38, -0.91))
        flex_l = max(0.0, math.cos(phase - 0.4)) * 0.35
        flex_r = max(0.0, math.cos(phase + math.pi - 0.4)) * 0.35
        point_bone(armature, "LeftLeg", (0.0, 0.10 + flex_l, -0.78))
        point_bone(armature, "RightLeg", (0.0, 0.10 + flex_r, -0.78))
        point_bone(armature, "LeftFoot", (0.0, -0.96, -0.12 + flex_l * 0.15))
        point_bone(armature, "RightFoot", (0.0, -0.96, -0.12 + flex_r * 0.15))
        arm_l = -stride * 0.20
        arm_r = -counter * 0.20
        point_bone(armature, "LeftArm", (0.12, arm_l, -0.32))
        point_bone(armature, "RightArm", (-0.12, arm_r, -0.32))
        point_bone(armature, "LeftForeArm", (0.02, arm_l * 0.55 - 0.02, -0.27))
        point_bone(armature, "RightForeArm", (-0.02, arm_r * 0.55 - 0.02, -0.27))
        rotate(armature, "Hips", 0.0, 0.012 * stride, 0.018 * stride)
        rotate(armature, "Spine", 0.012 * stride, 0.0, -0.008 * stride)
        rotate(armature, "Spine1", 0.018 * math.sin(phase * 2.0), 0.0, -0.012 * stride)
        rotate(armature, "Spine2", 0.012 * math.sin(phase * 2.0), 0.0, 0.0)
        rotate(armature, "Neck", 0.008 * math.sin(phase * 2.0), 0.0, 0.0)
        rotate(armature, "Head", 0.006 * math.sin(phase), 0.008 * math.sin(phase * 0.5), 0.0)
        hips = armature.pose.bones.get(bone_name("Hips"))
        if hips:
            hips.location.z = 0.01 * (1.0 - math.cos(phase * 2.0))
    make_action(armature, "Walk", list(range(1, 25, 3)) + [25], pose)


def make_celebrate(armature):
    def pose(phase, _frame):
        wave = math.sin(phase * 2.0)
        # A single shoulder-height wave keeps the gesture friendly and avoids
        # the stiff double-arm Y pose common in quick NPC rigs.
        point_bone(armature, "LeftArm", (0.10, -0.04, -0.01 + wave * 0.018))
        point_bone(armature, "RightArm", (-0.10, -0.03, 0.32 - wave * 0.025))
        point_bone(armature, "LeftForeArm", (0.02, -0.05, -0.01))
        point_bone(armature, "RightForeArm", (-0.02, -0.05, 0.27))
        rotate(armature, "LeftHand", 0.04 + wave * 0.14, 0.0, -0.08)
        rotate(armature, "RightHand", 0.10 - wave * 0.14, 0.0, 0.08)
        rotate(armature, "Spine", -0.025, 0.0, 0.0)
        rotate(armature, "Spine1", -0.035 + math.sin(phase) * 0.018, 0.0, math.sin(phase) * 0.015)
        rotate(armature, "Head", -0.025, 0.025 * math.sin(phase), 0.0)
    make_action(armature, "Celebrate", [1, 13, 25, 37, 49], pose)


def main() -> None:
    name = prototype_name()
    source = PROTOTYPES / f"{name}-realistic.blend"
    bpy.ops.wm.open_mainfile(filepath=str(source))
    armature = next((obj for obj in bpy.context.scene.objects if obj.type == "ARMATURE"), None)
    if armature is None:
        raise RuntimeError("The MPFB prototype does not contain an armature")

    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    make_idle(armature)
    make_work(armature)
    make_walk(armature)
    make_celebrate(armature)

    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.frame_start = 1
    scene.frame_end = 49
    armature.animation_data.action = bpy.data.actions.get("Work")
    if armature.animation_data.action and len(armature.animation_data.action.slots):
        armature.animation_data.action_slot = armature.animation_data.action.slots[0]
    scene.frame_set(25)

    output = PROTOTYPES / f"{name}-realistic-animated.glb"
    bpy.ops.object.select_all(action="DESELECT")
    for obj in scene.objects:
        if obj.type in {"MESH", "ARMATURE"} and obj.name != "Preview floor":
            obj.select_set(True)
    bpy.context.view_layer.objects.active = armature
    bpy.ops.export_scene.gltf(
        filepath=str(output), export_format="GLB", use_selection=True,
        export_animation_mode="ACTIONS",
        export_skins=True, export_animations=True, export_force_sampling=True,
        export_frame_range=False, export_yup=True, export_apply=False,
        export_tangents=True, export_image_format="AUTO",
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=8,
        export_nla_strips=False,
    )

    blend_path = PROTOTYPES / f"{name}-realistic-animated.blend"
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    report = {
        "name": name,
        "glb": str(output),
        "glb_bytes": output.stat().st_size,
        "actions": sorted(action.name for action in bpy.data.actions),
        "bone_count": len(armature.data.bones),
    }
    (PROTOTYPES / f"{name}-animation-report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("ANIMATION_REPORT " + json.dumps(report), flush=True)


if __name__ == "__main__":
    main()
