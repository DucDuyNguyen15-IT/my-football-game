# Chạy trong Blender sau build_kit.py + build_hair.py: thêm shape key `build_heavy` (thân to con) và
# `jaw` (hàm, −1..1; thân + râu), lưu player-mesh-kit.blend rồi xuất player-mesh.glb.
import bpy, bmesh, os
from mathutils import Vector

DIR = os.path.dirname(bpy.data.filepath)
h = bpy.data.objects['Human']; yb = bpy.data.objects['Armature']
yb.data.pose_position = 'REST'; bpy.context.view_layer.update()
mw = h.matrix_world; mwi3 = mw.inverted().to_3x3()

def smooth01(a, b, x):
    t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t)

def add_key(ob, name, deltas, lo=0.0):
    """deltas: độ dời thế giới (m) theo chỉ số đỉnh."""
    if not ob.data.shape_keys: ob.shape_key_add(name='Basis', from_mix=False)
    k = ob.shape_key_add(name=name, from_mix=False)
    inv = ob.matrix_world.inverted().to_3x3()
    for i, d in enumerate(deltas): k.data[i].co = ob.data.vertices[i].co + inv @ d
    k.slider_min = lo; k.value = 0.0

for ob in bpy.data.objects:
    if ob.type == 'MESH' and ob.data.shape_keys: ob.shape_key_clear()

# build_heavy: đẩy đỉnh ra xa trục xương, độ dày theo trọng số xương (m). Đầu, tay, bàn chân giữ nguyên.
BONES = {  # xương: (xương cuối đoạn, độ dày)
    'Hips': ('Spine', 0.016), 'Spine': ('Spine1', 0.024), 'Spine1': ('Spine2', 0.022), 'Spine2': ('Neck', 0.020),
    'Neck': ('Head', 0.006),
}
for s in ('Left', 'Right'):
    BONES.update({s + 'Shoulder': (s + 'Arm', 0.016), s + 'Arm': (s + 'ForeArm', 0.012),
                  s + 'ForeArm': (s + 'Hand', 0.005), s + 'UpLeg': (s + 'Leg', 0.017), s + 'Leg': (s + 'Foot', 0.008)})
head = lambda n: yb.matrix_world @ yb.data.bones['mixamorig:' + n].head_local

def heavy(v):
    p = mw @ v.co; out = Vector()
    for g in v.groups:
        name = h.vertex_groups[g.group].name.split(':')[1]
        if name not in BONES: continue
        end, amt = BONES[name]; a, b = head(name), head(end); ab = b - a
        r = p - (a + ab * min(1, max(0, (p - a).dot(ab) / ab.length_squared)))
        if name.startswith(('Hips', 'Spine')): r.z = 0
        if r.length < 1e-4: continue
        r.normalize()
        if name.endswith(('UpLeg', 'Leg')) and r.x * a.x < 0: r.x *= 0.15  # mặt trong đùi: không chạm nhau
        if name.startswith('Spine') and r.y < 0 and name != 'Spine2': r *= 1.25  # bụng
        out += r * amt * g.weight
    return out * (1 - smooth01(1.50, 1.56, p.z))

d = [heavy(v) for v in h.data.vertices]
# Làm mượt trường độ dời để ranh giới xương không gợn.
nb = [[] for _ in d]
for e in h.data.edges:
    a, b = e.vertices; nb[a].append(b); nb[b].append(a)
for _ in range(4):
    d = [(d[i] + sum((d[j] for j in n), Vector()) / len(n)) * 0.5 if n else d[i] for i, n in enumerate(nb)]
add_key(h, 'build_heavy', d)

# jaw: nới/thu bề ngang hàm quanh tâm đầu; cùng một hàm theo vị trí nên râu bám theo da.
C = Vector((-0.007, -0.024, 1.688))
def jaw(p):
    w = smooth01(1.540, 1.580, p.z) * (1 - smooth01(1.625, 1.675, p.z)) * (1 - smooth01(-0.005, 0.04, p.y - C.y))
    return Vector(((p.x - C.x) * 0.08 * w, 0, 0))
for ob in [h] + [bpy.data.objects[f'beard_{k}'] for k in range(1, 5)]:
    add_key(ob, 'jaw', [jaw(ob.matrix_world @ v.co) for v in ob.data.vertices], lo=-1.0)

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(DIR, 'player-mesh-kit.blend'))
out = [yb, h] + [bpy.data.objects[f'hair_{k}'] for k in range(8)] + [bpy.data.objects[f'beard_{k}'] for k in range(1, 5)]
for ob in bpy.context.view_layer.objects: ob.select_set(False)
for ob in out: ob.hide_set(False); ob.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(DIR, 'player-mesh.glb'), export_format='GLB', use_selection=True,
                          export_animations=False, export_morph=True, export_morph_normal=False)
print('tris thân', sum(len(p.vertices) - 2 for p in h.data.polygons))
