# Chạy trong Blender (qua MCP) trên player-mesh.blend đã lưu: Human (chữ T, gắn armature Y Bot).
# Giảm lưới → cắt đường viền → gán vùng kit_* → tạo khối đồ (áo, quần, tất, giày).
import bpy, bmesh, math
from mathutils import Vector, Matrix
from collections import Counter

yb = bpy.data.objects['Armature']; yb.data.pose_position = 'REST'
h = bpy.data.objects['Human']
bpy.context.view_layer.update()
mw = h.matrix_world; mwi = mw.inverted(); n3 = mw.to_3x3()
W = lambda v: mw @ v.co

# Bản lưới đầy đủ để bake normal map sau này.
if 'Human_hi' not in bpy.data.objects:
    hi = h.copy(); hi.data = h.data.copy(); hi.name = 'Human_hi'
    bpy.context.collection.objects.link(hi); hi.hide_set(True)

TARGET_TRIS = 7100  # sau khi cắt viền + mũi giày + mắt thân ≈ 7,9k (TCCN ≤ 8k)
tris = sum(len(p.vertices) - 2 for p in h.data.polygons)
if tris > TARGET_TRIS * 1.2:
    d = h.modifiers.new('Decimate', 'DECIMATE'); d.ratio = TARGET_TRIS / tris
    d.use_symmetry = True; d.symmetry_axis = 'X'
    bpy.context.view_layer.objects.active = h
    h.modifiers.move(h.modifiers.find('Decimate'), 0)
    bpy.ops.object.modifier_apply(modifier='Decimate')

BOOT_TOP, SOCK_TOP, SHORTS_HEM, SHIRT_HEM, SLEEVE_X = 0.115, 0.47, 0.61, 0.90, 0.36
# Đỉnh vai (r ≥ 0,13 m từ trục cổ) cao tới ~1,49 m nên cổ áo phải ở trên mức đó.
COLLAR_Z, NECK_R = 1.505, 0.115
V_BASE, V_SLOPE = 1.42, 1.3  # cổ chữ V: z = V_BASE + V_SLOPE·|x|

bm = bmesh.new(); bm.from_mesh(h.data)
def cut(co_w, no_w, pred):
    co = mwi @ Vector(co_w); no = (n3.transposed() @ Vector(no_w)).normalized()
    fs = [f for f in bm.faces if pred(mw @ f.calc_center_median())]
    es = set(e for f in fs for e in f.edges); vs = set(v for f in fs for v in f.verts)
    bmesh.ops.bisect_plane(bm, geom=list(vs) + list(es) + fs, plane_co=co, plane_no=no, dist=0.0005)
for z in (BOOT_TOP, SOCK_TOP, SHORTS_HEM, SHIRT_HEM):
    cut((0, 0, z), (0, 0, 1), lambda c: c.z < 1.1 and abs(c.x) < 0.4)
for s in (1, -1):
    cut((SLEEVE_X * s, 0, 0), (1, 0, 0), lambda c, s=s: c.z > 1.2 and c.x * s > 0.25)
neck_r = lambda c: math.hypot(c.x, c.y * 0.85)
# Viền cổ (chữ V + vòng quanh cổ) cắt theo đường đồng mức collar = 0 (dương = da): tách cạnh đúng
# điểm đổi dấu rồi nối trong mặt, nên viền trơn chứ không theo bậc cạnh tam giác.
def collar(p):
    return max(p.z - 1.56, min(-p.y, p.z - (V_BASE + V_SLOPE * abs(p.x))),
               min(p.z - COLLAR_Z, NECK_R - neck_r(p)))
in_neck = lambda c: 1.38 < c.z < 1.58 and abs(c.x) < 0.16
new = set()
for e in [e for e in bm.edges if all(in_neck(mw @ v.co) for v in e.verts)]:
    a, b = e.verts; pa, pb = mw @ a.co, mw @ b.co
    if (collar(pa) > 0) == (collar(pb) > 0): continue
    lo, hi = 0.0, 1.0
    for _ in range(12):
        t = (lo + hi) / 2
        if (collar(pa.lerp(pb, t)) > 0) == (collar(pa) > 0): lo = t
        else: hi = t
    new.add(bmesh.utils.edge_split(e, a, min(0.95, max(0.05, lo)))[1])
for f in list(bm.faces):
    vs = [v for v in f.verts if v in new]
    if len(vs) == 2: bmesh.ops.connect_verts(bm, verts=vs)
bm.normal_update(); bm.to_mesh(h.data); bm.free()

COLS = {'shirt': (0.85, 0.85, 0.85, 1), 'shorts': (0.2, 0.3, 0.8, 1), 'socks': (0.9, 0.9, 0.2, 1),
        'skin': (0.8, 0.6, 0.45, 1), 'hair': (0.1, 0.07, 0.05, 1), 'boots': (0.1, 0.1, 0.1, 1)}
h.data.materials.clear(); idx = {}
for i, (n, c) in enumerate(COLS.items()):
    m = bpy.data.materials.get('kit_' + n) or bpy.data.materials.new('kit_' + n)
    m.use_nodes = True
    next(nd for nd in m.node_tree.nodes if nd.type == 'BSDF_PRINCIPLED').inputs['Base Color'].default_value = c
    m.diffuse_color = c; h.data.materials.append(m); idx[n] = i

def region(c):
    z, ax = c.z, abs(c.x)
    if z < BOOT_TOP: return 'boots'
    if z < SOCK_TOP: return 'socks'
    if z < SHORTS_HEM: return 'skin'
    if z < SHIRT_HEM: return 'shorts'
    if ax >= SLEEVE_X and z > 1.2: return 'skin'
    if collar(c) > 0: return 'skin'                  # đầu + cổ
    return 'shirt'
cnt = Counter()
for p in h.data.polygons:
    r = region(mw @ p.center)
    P = [mw @ h.data.vertices[i].co for i in p.vertices]
    if all(in_neck(q) for q in P):  # đỉnh nằm trên viền có collar ≈ 0 nên lấy tổng
        r = 'skin' if sum(collar(q) for q in P) > 0 else 'shirt'
    p.material_index = idx[r]; cnt[r] += 1


names = list(COLS)
BI = idx['boots']

# Giày: cắt bỏ phần ngón chân (7,5 cm trước mũi), dựng mũi giày tròn bằng 3 vòng thu nhỏ + đỉnh.
bm = bmesh.new(); bm.from_mesh(h.data)
tips = {}
for side in (1, -1):
    fs = [f for f in bm.faces if f.material_index == BI and (mw @ f.calc_center_median()).x * side > 0]
    ymin = min((mw @ v.co).y for f in fs for v in f.verts); ycut = ymin + 0.075
    tips[side] = ymin
    es = set(e for f in fs for e in f.edges); vs = set(v for f in fs for v in f.verts)
    bmesh.ops.bisect_plane(bm, geom=list(vs) + list(es) + fs, plane_co=mwi @ Vector((0, ycut, 0)),
                           plane_no=(n3.transposed() @ Vector((0, 1, 0))).normalized(), dist=0.0003)
    dele = [f for f in bm.faces if f.material_index == BI and (mw @ f.calc_center_median()).x * side > 0
            and (mw @ f.calc_center_median()).y < ycut]
    bmesh.ops.delete(bm, geom=dele, context='FACES')
bnd = set(e for e in bm.edges if e.is_boundary)
loops = []
while bnd:
    e = bnd.pop(); loop = [e.verts[0], e.verts[1]]
    while True:
        nxt = [x for x in loop[-1].link_edges if x in bnd]
        if not nxt: break
        bnd.discard(nxt[0]); o = nxt[0].other_vert(loop[-1])
        if o == loop[0]: break
        loop.append(o)
    loops.append(loop)
assert len(loops) == 2, [len(l) for l in loops]
for loop in loops:
    P = [mw @ v.co for v in loop]
    C0 = sum(P, Vector()) / len(P); side = 1 if C0.x > 0 else -1
    tip = Vector((C0.x - side * 0.005, tips[side] - 0.012, 0.028))
    rings = [loop]
    for t in (0.35, 0.65, 0.88):
        a = t * math.pi / 2; s = math.cos(a); c = C0.lerp(tip, math.sin(a))
        ring = []
        for p in P:
            q = c + (p - C0) * s
            q.z = max(q.z, 0.0) if p.z > 0.01 else 0.0
            ring.append(bm.verts.new(mwi @ q))
        rings.append(ring)
    tv = bm.verts.new(mwi @ tip); n = len(loop)
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(n):
            bm.faces.new((r0[i], r0[(i + 1) % n], r1[(i + 1) % n], r1[i])).material_index = BI
    for i in range(n):
        bm.faces.new((rings[-1][i], rings[-1][(i + 1) % n], tv)).material_index = BI
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

regs = lambda v: set(names[f.material_index] for f in v.link_faces)
for reg, it, fac in (('shirt', 4, 0.5), ('shorts', 4, 0.6), ('socks', 3, 0.5), ('boots', 3, 0.5)):
    vs = [v for v in bm.verts if regs(v) == {reg}]
    for _ in range(it):
        bmesh.ops.smooth_vert(bm, verts=vs, factor=fac, use_axis_x=True, use_axis_y=True, use_axis_z=reg != 'boots')
bm.normal_update()

def off(v):
    r = regs(v); p = W(v); o = 0.0
    if 'shirt' in r:
        o = max(o, 0.012
                + (0.018 * max(0, (1.0 - p.z) / 0.1) if p.z < 1.0 and abs(p.x) < 0.3 else 0)
                + (0.015 * max(0, (abs(p.x) - 0.28) / 0.08) if p.z > 1.2 else 0))
    if 'shorts' in r: o = max(o, 0.018 + 0.02 * max(0, (0.80 - p.z) / 0.19))
    if 'socks' in r: o = max(o, 0.006)
    if 'boots' in r: o = max(o, 0.006)
    return o
# Sát viền cổ áo chỉ nhô 2 mm, dày dần trong 3,5 cm: nhô đủ 12 mm ngay tại viền thì thành gờ răng cưa.
neckline = [W(v) for v in bm.verts if in_neck(W(v)) and {'skin', 'shirt'} <= regs(v)]
def thick(v):
    o = off(v); p = W(v)
    if o > 0.002 and 'shirt' in regs(v) and p.z > 1.3:
        t = min(1.0, min((p - q).length for q in neckline) / 0.035)
        o = 0.002 + (o - 0.002) * t * t * (3 - 2 * t)
    return o
moves = [(v, mwi @ (W(v) + (n3 @ v.normal).normalized() * thick(v))) for v in bm.verts if off(v) > 0]
for v, c in moves: v.co = c
for v in bm.verts:
    p = W(v)
    if p.z < 0.012: v.co = mwi @ Vector((p.x, p.y, 0.0))
for f in bm.faces: f.smooth = True
bm.normal_update(); bm.to_mesh(h.data); bm.free(); h.data.update()

# Trọng số cho lưới giày mới: lấy từ thân đầy đủ (mặt gần nhất), rồi chuẩn hoá.
boot_v = sorted(set(i for p in h.data.polygons if p.material_index == BI for i in p.vertices))
sel = h.vertex_groups.new(name='_boot_sel'); sel.add(boot_v, 1.0, 'REPLACE')
dt = h.modifiers.new('DT', 'DATA_TRANSFER'); dt.object = bpy.data.objects['Human_hi']
dt.use_vert_data = True; dt.data_types_verts = {'VGROUP_WEIGHTS'}; dt.vert_mapping = 'POLYINTERP_NEAREST'
dt.layers_vgroup_select_src = 'ALL'; dt.layers_vgroup_select_dst = 'NAME'; dt.vertex_group = '_boot_sel'
bpy.context.view_layer.objects.active = h
h.modifiers.move(h.modifiers.find('DT'), 0)
bpy.ops.object.modifier_apply(modifier='DT')
h.vertex_groups.remove(h.vertex_groups['_boot_sel'])
bpy.ops.object.mode_set(mode='WEIGHT_PAINT'); bpy.ops.object.vertex_group_normalize_all(lock_active=False)
bpy.ops.object.mode_set(mode='OBJECT')
print('regions', dict(cnt), 'tris', sum(len(p.vertices) - 2 for p in h.data.polygons))

# Làm mượt mũi giày (vòng thu nhỏ để lại đầu nhọn), giữ đế phẳng.
bm = bmesh.new(); bm.from_mesh(h.data)
cap = [v for v in bm.verts if v.link_faces and all(f.material_index == BI for f in v.link_faces) and W(v).y < -0.07]
for _ in range(6):
    bmesh.ops.smooth_vert(bm, verts=cap, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    for v in cap:
        p = W(v)
        if p.z < 0.006: p.z = 0.0; v.co = mwi @ p
bm.normal_update(); bm.to_mesh(h.data); bm.free(); h.data.update()

# Mắt: hai khối cầu dẹt gắn xương đầu (slot kit_eyes → vùng 6, web tô gần đen).
m = bpy.data.materials.get('kit_eyes') or bpy.data.materials.new('kit_eyes')
m.diffuse_color = (0.05, 0.03, 0.02, 1)
h.data.materials.append(m)
bm = bmesh.new(); bm.from_mesh(h.data)
n0 = len(bm.verts)
for c in ((0.026, -0.107, 1.679), (-0.040, -0.106, 1.676)):
    M = mwi @ Matrix.Translation(c) @ Matrix.Diagonal((0.013, 0.009, 0.0075, 1))
    for v in bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=1.0, matrix=M)['verts']:
        for f in v.link_faces: f.material_index = len(h.data.materials) - 1; f.smooth = True
bm.to_mesh(h.data); n1 = len(bm.verts); bm.free(); h.data.update()
h.vertex_groups['mixamorig:Head'].add(range(n0, n1), 1.0, 'REPLACE')
print('tris cuối', sum(len(p.vertices) - 2 for p in h.data.polygons))
