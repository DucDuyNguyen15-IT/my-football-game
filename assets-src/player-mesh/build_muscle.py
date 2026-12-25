# Chạy trong Blender sau smooth_seat.py, trước khi xuất glb: thêm cơ cho lưới `Human` (F25), khung xương giữ nguyên.
#   blender -b player-mesh-kit.blend -P build_muscle.py -- xuat     (lưu .blend và xuất player-mesh.glb)
# Đỉnh dời ra xa trục xương theo biên dạng bắp cơ; cùng độ dời cho mọi shape key nên `build_heavy` cộng thêm lên trên.
import bpy, math, os, sys
from mathutils import Vector

h = bpy.data.objects['Human']; yb = bpy.data.objects['Armature']; mw = h.matrix_world
assert not h.get('muscle'), 'lưới này đã thêm cơ'
bone = lambda n: yb.matrix_world @ yb.data.bones['mixamorig:' + n].head_local
ramp = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(min(1, max(0, (x - a) / (b - a))))
bell = lambda t, peak, width: math.exp(-((t - peak) / width) ** 2)
END = {'Shoulder': 'Arm', 'Arm': 'ForeArm', 'ForeArm': 'Hand', 'UpLeg': 'Leg', 'Leg': 'Foot'}

def amount(part, t, d, p):
    """Độ dày thêm (m): `t` dọc xương 0-1, `d` hướng ra khỏi trục (thế giới; -Y là trước), `p` vị trí đỉnh."""
    front, back = max(0, -d.y), max(0, d.y)
    if part == 'Shoulder': return .015
    if part == 'Arm': return .015 * bell(t, .12, .28) + .015 * bell(t, .58, .26) * (.7 + .4 * max(front, back)) + .003   # cơ delta, bắp trước/sau
    if part == 'ForeArm': return .013 * bell(t, .24, .30) + .0045
    if part == 'UpLeg': return (.019 * bell(t, .42, .38) + .003) * (.75 + .4 * front)
    if part == 'Leg': return .019 * bell(t, .28, .22) * (.5 + .7 * back) + .002
    if part == 'Neck': return .013
    side = abs(d.x)                                                      # thân: ngực, lưng xô, eo giữ gọn
    chest = ramp(1.20, 1.30, p.z) * (1 - ramp(1.44, 1.50, p.z)); lat = ramp(1.10, 1.26, p.z) * (1 - ramp(1.40, 1.46, p.z))
    pec = ramp(1.33, 1.41, p.z) * (1 - ramp(1.45, 1.50, p.z)); under = ramp(1.08, 1.20, p.z) * (1 - ramp(1.26, 1.34, p.z))   # ngực dày ở phần trên, lấp chỗ hõm bên dưới
    return .004 + (.017 * pec + .014 * under) * front + .014 * chest * back + .022 * lat * side

def grow(v):
    p = mw @ v.co; out = Vector()
    for g in v.groups:
        name = h.vertex_groups[g.group].name.split(':')[1]; side = next((s for s in ('Left', 'Right') if name.startswith(s)), ''); part = name[len(side):]
        if side and part not in END or not side and part not in ('Hips', 'Spine', 'Spine1', 'Spine2', 'Neck'): continue
        a = bone(name); b = bone(side + END[part]) if side else a + Vector((0, 0, .1)); ab = b - a; t = min(1, max(0, (p - a).dot(ab) / ab.length_squared))
        d = p - (a + ab * t) if side else Vector((p.x, p.y - a.y, 0))
        if d.length < 1e-4: continue
        d.normalize(); w = amount(part, t, d, p) * g.weight
        if part in ('UpLeg', 'Leg') and d.x * a.x < 0: d.x *= .25         # mặt trong đùi: hai chân không chạm nhau
        out += d * w
    return out * (1 - ramp(1.52, 1.57, p.z))                             # đầu giữ nguyên

move = [grow(v) for v in h.data.vertices]
near = [[] for _ in move]
for e in h.data.edges: a, b = e.vertices; near[a].append(b); near[b].append(a)
for _ in range(3): move = [(m + sum((move[j] for j in n), Vector()) / len(n)) / 2 if n else m for m, n in zip(move, near)]
inv = mw.inverted().to_3x3()
for i, m in enumerate(move):
    m = inv @ m
    for k in h.data.shape_keys.key_blocks if h.data.shape_keys else (): k.data[i].co += m
    h.data.vertices[i].co += m
h.data.update(); h['muscle'] = True
print('build_muscle: dày thêm nhiều nhất %.1f mm' % (max(m.length for m in move) * 1000))

if sys.argv[-1] == 'xuat':
    folder = os.path.dirname(bpy.data.filepath); src = open(os.path.join(folder, 'build_shapes.py'), encoding='utf8').read(); DIR = folder
    exec(src[src.index('bpy.ops.wm.save_as_mainfile'):])                 # phần lưu + xuất dùng chung
