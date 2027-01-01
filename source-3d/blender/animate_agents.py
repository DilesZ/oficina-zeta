import bpy, math, sys, os
from mathutils import Euler, Matrix, Quaternion, Vector
src, dst = sys.argv[-2], sys.argv[-1]
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=src)
arm=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
pose=arm.pose.bones
arm.animation_data_create()
arm.animation_data.action=None
for pb in pose:
 pb.rotation_mode='QUATERNION'
 pb.rotation_quaternion=Quaternion((1,0,0,0))
 pb.location=(0,0,0)
 pb.scale=(1,1,1)
bpy.context.view_layer.update()
rest={n:Quaternion((1,0,0,0)) for n in pose.keys()}
for a in list(bpy.data.actions): bpy.data.actions.remove(a)
scene=bpy.context.scene
fps=24
frames=list(range(1,49,6))+[49]
work_frames=list(range(1,49,3))+[49]
walk_frames=list(range(1,25,3))+[25]

def make(name, fn, clip_frames=frames):
 act=bpy.data.actions.new(name); arm.animation_data_create(); arm.animation_data.action=act
 if len(act.slots): arm.animation_data.action_slot=act.slots[0]
 end=clip_frames[-1]
 for fr in clip_frames:
  phase=(fr-clip_frames[0])/(end-clip_frames[0])*math.tau
  for n,pb in pose.items(): pb.rotation_mode='QUATERNION'; pb.rotation_quaternion=rest[n]
  fn(phase,fr)
  for n,pb in pose.items():
   if abs(pb.rotation_quaternion.dot(rest[n])) < 0.999999: pb.keyframe_insert(data_path='rotation_quaternion',frame=fr,group=n)
 for fc in act.layers[0].strips[0].channelbag(act.slots[0]).fcurves:
  for k in fc.keyframe_points: k.interpolation='BEZIER'; k.handle_left_type='AUTO_CLAMPED'; k.handle_right_type='AUTO_CLAMPED'
 act.frame_range=(clip_frames[0],end)
 print('ACTION',name,'curves',sum(len(b.fcurves) for l in act.layers for s in l.strips for b in [s.channelbag(act.slots[0])]))

def apply(name, x=0,y=0,z=0):
 pb=pose.get(name)
 if pb: pb.rotation_quaternion=rest[name] @ Euler((x,y,z),'XYZ').to_quaternion()

def point_bone(name, direction):
 pb=pose.get(name)
 if not pb: return
 bpy.context.view_layer.update()
 head=pb.head.copy()
 actual=(pb.tail-pb.head).normalized()
 target=Vector(direction).normalized()
 delta=actual.rotation_difference(target)
 rotation=delta @ pb.matrix.to_3x3().to_quaternion()
 pb.matrix=Matrix.Translation(head) @ rotation.to_matrix().to_4x4()
 bpy.context.view_layer.update()

def idle(p,fr):
 breath=math.sin(p)*.025
 for n in ('spine.002','spine.003'): apply(n,breath*.45,0,0)
 apply('spine.005',math.sin(p-.5)*.045,math.sin(p*.5)*.06,math.sin(p)*.025)
 for side,sgn in [('L',1),('R',-1)]:
  sway=math.sin(p+sgn)*.025
  point_bone('upper_arm.'+side,(sgn*.18,sway,-.30))
  point_bone('forearm.'+side,(-sgn*.02,-sway*.35,-.35))
  apply('hand.'+side,.04+math.sin(p+sgn)*.035,0,sgn*.025)

def work(p,fr):
 apply('spine.002',-.035+math.sin(p)*.012,0,0)
 apply('spine.003',-.055+math.sin(p)*.010,0,0)
 apply('spine.005',-.08+math.sin(p*2)*.025,math.sin(p)*.035,0)
 for side,sgn in [('L',1),('R',-1)]:
  offset=0 if side=='L' else 1.55
  tap=math.sin(p*4+offset)
  point_bone('upper_arm.'+side,(sgn*.045,-.10+tap*.025,-.33))
  point_bone('forearm.'+side,(sgn*.02,-.33+tap*.045,-.13-max(0,tap)*.035))
  apply('hand.'+side,.10+max(0,tap)*.18,0,sgn*(.035+tap*.04))
  # Seated at the desk: thighs point forward, knees stay ahead of the chair,
  # shins angle back down to the floor, and toes point toward the keyboard.
  point_bone('thigh.'+side,(0,-.93,-.36))
  point_bone('shin.'+side,(0,.68,-.73))
  point_bone('foot.'+side,(0,-.985,-.17))
  for finger_index,finger in enumerate(('index','middle','ring','pinky')):
   pulse=max(0,math.sin(p*6+offset+finger_index*.9))
   for joint in range(1,4):
    apply(f'f_{finger}.0{joint}.{side}',.08+pulse*(.24 if joint<3 else .16),0,0)
  for joint in range(1,4): apply(f'thumb.0{joint}.{side}',.08+max(0,tap)*.12,0,0)

def walk(p,fr):
 swing=math.sin(p); lift=max(0,math.cos(p))
 apply('spine.001',-.025,0,math.sin(p*2)*.035)
 apply('spine.002',math.sin(p*2)*.035,0,math.sin(p*2)*.025)
 apply('spine.005',math.sin(p)*.025,math.sin(p*.5)*.035,0)
 for side,sgn in [('L',1),('R',-1)]:
  leg=swing*sgn
  armSwing=math.sin(p+math.pi)*sgn
  point_bone('upper_arm.'+side,(sgn*.14,armSwing*.24,-.28))
  point_bone('forearm.'+side,(sgn*.02,armSwing*.12,-.32))
  apply('hand.'+side,armSwing*.12,0,sgn*.025)
  apply('thigh.'+side,leg*.34,0,0)
  apply('shin.'+side,max(0,-leg)*.45,0,0)
  apply('foot.'+side,-max(0,leg)*.15,0,0)

def celebrate(p,fr):
 wave=math.sin(p*2)
 apply('spine.002',-.03,0,0)
 apply('spine.005',math.sin(p)*.04,0,math.sin(p)*.05)
 for side,sgn in [('L',1),('R',-1)]:
  apply('shoulder.'+side,0,0,sgn*.18)
  point_bone('upper_arm.'+side,(sgn*.12,-.12,.32+wave*.035))
  point_bone('forearm.'+side,(sgn*.03,-.08,.35+wave*.025))
  apply('hand.'+side,math.sin(p*3)*.25,0,0)
  for f in ('index','middle','ring','pinky'):
   for j in range(1,4): apply(f'f_{f}.0{j}.{side}',.12+abs(wave)*.2,0,0)
make('Idle',idle); make('Work',work,work_frames); make('Walk',walk,walk_frames); make('Celebrate',celebrate)
# select all visible meshes and rig
bpy.ops.object.select_all(action='DESELECT'); arm.select_set(True)
for o in scene.objects:
 if o.type=='MESH': o.select_set(True)
bpy.context.view_layer.objects.active=arm
scene.render.fps=fps; scene.frame_start=1; scene.frame_end=49
print('EXPORT',dst)
print(bpy.ops.export_scene.gltf(filepath=dst,export_format='GLB',export_animations=True,export_force_sampling=True,export_frame_range=True,export_draco_mesh_compression_enable=True,use_selection=True))

