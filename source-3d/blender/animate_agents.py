import bpy, math, sys, os
from mathutils import Euler, Quaternion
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

def make(name, fn):
 act=bpy.data.actions.new(name); arm.animation_data_create(); arm.animation_data.action=act
 if len(act.slots): arm.animation_data.action_slot=act.slots[0]
 for fr in frames:
  phase=(fr-1)/48*math.tau
  for n,pb in pose.items(): pb.rotation_mode='QUATERNION'; pb.rotation_quaternion=rest[n]
  fn(phase,fr)
  for n,pb in pose.items():
   if abs(pb.rotation_quaternion.dot(rest[n])) < 0.999999: pb.keyframe_insert(data_path='rotation_quaternion',frame=fr,group=n)
 for fc in act.layers[0].strips[0].channelbag(act.slots[0]).fcurves:
  for k in fc.keyframe_points: k.interpolation='BEZIER'; k.handle_left_type='AUTO_CLAMPED'; k.handle_right_type='AUTO_CLAMPED'
 act.frame_range=(1,49)
 print('ACTION',name,'curves',sum(len(b.fcurves) for l in act.layers for s in l.strips for b in [s.channelbag(act.slots[0])]))

def apply(name, x=0,y=0,z=0):
 pb=pose.get(name)
 if pb: pb.rotation_quaternion=rest[name] @ Euler((x,y,z),'XYZ').to_quaternion()

def idle(p,fr):
 breath=math.sin(p)*.025
 for n in ('spine.002','spine.003'): apply(n,breath*.45,0,0)
 apply('spine.005',math.sin(p-.5)*.045,math.sin(p*.5)*.06,math.sin(p)*.025)
 for side,sgn in [('L',1),('R',-1)]:
  apply('upper_arm.'+side,math.sin(p+sgn)*.035,0,sgn*.02)
  apply('hand.'+side,0,0,math.sin(p+sgn)*.035)

def work(p,fr):
 tap=math.sin(p*3)
 apply('spine.002',-.05+math.sin(p)*.018,0,0)
 apply('spine.003',-.10+math.sin(p)*.012,0,0)
 apply('spine.005',-.08+math.sin(p*2)*.025,math.sin(p)*.035,0)
 for side,sgn in [('L',1),('R',-1)]:
  apply('upper_arm.'+side,-.30+tap*.045*sgn,-sgn*.22,sgn*.03)
  apply('forearm.'+side,-.80+tap*.10*sgn,-sgn*.35,0)
  apply('hand.'+side,-.10+tap*.12,0,0)
  apply('thigh.'+side,1.02+math.sin(p+sgn)*.025,0,0)
  apply('shin.'+side,-1.18+math.sin(p+sgn)*.025,0,0)
  apply('foot.'+side,.18,0,0)
  for finger in ('index','middle','ring','pinky'):
   for joint in range(1,4): apply(f'f_{finger}.0{joint}.{side}',.18+max(0,math.sin(p*3+joint+sgn))*.35,0,0)
  for joint in range(1,4): apply(f'thumb.0{joint}.{side}',.12+tap*.08,0,0)

def walk(p,fr):
 swing=math.sin(p); lift=max(0,math.cos(p))
 apply('spine.001',-.025,0,math.sin(p*2)*.035)
 apply('spine.002',math.sin(p*2)*.035,0,math.sin(p*2)*.025)
 apply('spine.005',math.sin(p)*.025,math.sin(p*.5)*.035,0)
 for side,sgn in [('L',1),('R',-1)]:
  leg=swing*sgn
  armSwing=math.sin(p+math.pi)*sgn
  apply('upper_arm.'+side,armSwing*.22,0,0)
  apply('forearm.'+side,-.65+abs(armSwing)*.40,0,0)
  apply('hand.'+side,armSwing*.12,0,0)
  apply('hand.'+side,0,0,0)
  apply('thigh.'+side,leg*.62,0,0)
  apply('shin.'+side,max(0,-leg)*.85,0,0)
  apply('foot.'+side,-max(0,leg)*.25,0,0)

def celebrate(p,fr):
 wave=math.sin(p*2)
 apply('spine.002',-.03,0,0)
 apply('spine.005',math.sin(p)*.04,0,math.sin(p)*.05)
 for side,sgn in [('L',1),('R',-1)]:
  apply('shoulder.'+side,0,0,sgn*.18)
  apply('upper_arm.'+side,-.15+wave*.05,0,sgn*(1.12+math.sin(p)*.08))
  apply('forearm.'+side,-.95+wave*.12,0,0)
  apply('hand.'+side,math.sin(p*3)*.25,0,0)
  for f in ('index','middle','ring','pinky'):
   for j in range(1,4): apply(f'f_{f}.0{j}.{side}',.12+abs(wave)*.2,0,0)
make('Idle',idle); make('Work',work); make('Walk',walk); make('Celebrate',celebrate)
# select all visible meshes and rig
bpy.ops.object.select_all(action='DESELECT'); arm.select_set(True)
for o in scene.objects:
 if o.type=='MESH': o.select_set(True)
bpy.context.view_layer.objects.active=arm
scene.render.fps=fps; scene.frame_start=1; scene.frame_end=49
print('EXPORT',dst)
print(bpy.ops.export_scene.gltf(filepath=dst,export_format='GLB',export_animations=True,export_force_sampling=True,export_frame_range=True,export_draco_mesh_compression_enable=True,use_selection=True))

