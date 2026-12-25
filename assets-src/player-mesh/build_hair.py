# Chạy trong Blender sau build_kit.py: dựng 8 mesh tóc (hair_0..7, khớp hairStyle của miniface,
# packages/shared/src/avatar.ts) và 4 mesh râu (beard_1..4) bằng cách nhân bản vùng da đầu/mặt rồi
# đẩy ra theo pháp tuyến với độ dày riêng từng kiểu. Mọi đỉnh bám 100% xương mixamorig:Head.
import bpy, bmesh, math
from mathutils import Vector, Matrix

h = bpy.data.objects['Human']; yb = bpy.data.objects['Armature']
yb.data.pose_position = 'REST'; bpy.context.view_layer.update()
mw = h.matrix_world; mwi = mw.inverted(); n3 = mw.to_3x3()
# Tâm đầu đo từ hai tai: đầu lệch ~7 mm sang -x sau bước nắn tư thế.
C = Vector((-0.007, -0.024, 1.688))

def smooth01(a, b, x):
    t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t)

# Chân tóc theo góc quanh đầu (0° = trán, 180° = gáy): trán, góc thái dương, tóc mai trước tai,
# vòng trên tai, sau tai, gáy.
HAIRLINE = [(0, 1.742), (35, 1.735), (60, 1.705), (75, 1.668), (86, 1.680), (100, 1.712),
            (122, 1.690), (150, 1.648), (180, 1.640)]
def hairline(p, front=1.742):
    d = p - C; a = abs(math.degrees(math.atan2(d.x, -d.y)))
    for (a0, z0), (a1, z1) in zip(HAIRLINE, HAIRLINE[1:]):
        if a <= a1:  # smoothstep giữa các mốc: viền trơn, gáy tròn (tuyến tính thì gáy nhọn chữ V)
            z = z0 + (z1 - z0) * smooth01(a0, a1, a); break
    return z + (front - 1.742) * max(0.0, 1 - a / 45)

STYLES = {
    0: dict(t=lambda d, p: 0.003),
    1: dict(t=lambda d, p: 0.004 + 0.006 * smooth01(1.74, 1.80, p.z)),
    2: dict(t=lambda d, p: 0.006 + 0.010 * smooth01(1.74, 1.80, p.z)
            + 0.020 * smooth01(0.0, 0.08, -d.y) * smooth01(1.74, 1.79, p.z) * smooth01(-0.03, 0.05, d.x)),
    3: dict(front=1.722, t=lambda d, p: 0.006 + 0.008 * smooth01(1.73, 1.79, p.z)),
    4: dict(t=lambda d, p: 0.004 + 0.030 * math.exp(-(d.x / 0.022) ** 2) * smooth01(1.73, 1.80, p.z)),
    5: dict(t=lambda d, p: 0.012 + 0.004 * math.sin(90 * p.x) * math.sin(90 * p.y) * math.sin(90 * p.z)),
    6: dict(front=1.728, t=lambda d, p: 0.006 + 0.010 * smooth01(1.72, 1.80, p.z)
            + 0.006 * smooth01(0.01, 0.06, abs(d.x)) * smooth01(0.0, 0.08, -d.y)),
    7: dict(t=lambda d, p: 0.0045, bun=True),
}

from mathutils.bvhtree import BVHTree
_bm = bmesh.new(); _bm.from_mesh(h.data); _bm.transform(mw)
BODY = BVHTree.FromBMesh(_bm); _bm.free()

def shell(name, level, thick, mat, cuts=1):
    """level(p): khoảng cách có dấu tới chân tóc/viền râu (dương = có tóc)."""
    old = bpy.data.objects.get(name)
    if old: bpy.data.objects.remove(old, do_unlink=True)
    src = bmesh.new(); src.from_mesh(h.data); src.verts.ensure_lookup_table()
    skin = [i for i, m in enumerate(h.data.materials) if m.name == 'kit_skin'][0]
    sel = {v.index for v in src.verts if level(mw @ v.co) > -0.02}
    faces = [f for f in src.faces if f.material_index == skin and any(v.index in sel for v in f.verts)]
    bm = bmesh.new(); vmap = {}
    for f in faces:
        vs = []
        for v in f.verts:
            if v.index not in vmap: vmap[v.index] = bm.verts.new(mw @ v.co)
            vs.append(vmap[v.index])
        bm.faces.new(vs)
    src.free()
    # Chia nhỏ rồi ép lại lên da (mặt gần nhất) để đủ lưới tạo dáng, sau đó đẩy ra theo pháp tuyến da.
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True)
    on_skin = {}
    for v in bm.verts:
        loc, nor, _, _ = BODY.find_nearest(v.co); on_skin[v] = (loc, nor.normalized())
    # Cắt vỏ đúng theo đường đồng mức level = 0 (chân tóc): tách cạnh tại điểm nội suy rồi nối
    # trong từng mặt, nên viền theo đường cong trơn chứ không theo bậc cạnh lưới da.
    lv = {v: level(on_skin[v][0]) for v in bm.verts}
    cut = set()
    for e in [e for e in bm.edges if (lv[e.verts[0]] > 0) != (lv[e.verts[1]] > 0)]:
        a, b = e.verts; t = lv[a] / (lv[a] - lv[b])
        _, nv = bmesh.utils.edge_split(e, a, t)
        loc, nor, _, _ = BODY.find_nearest(nv.co); on_skin[nv] = (loc, nor.normalized())
        lv[nv] = 0.0; cut.add(nv)
    for f in list(bm.faces):
        vs = [v for v in f.verts if v in cut]
        if len(vs) == 2: bmesh.ops.connect_verts(bm, verts=vs)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if lv[v] < 0 and v not in cut], context='VERTS')
    for v in bm.verts:
        loc, nor = on_skin[v]
        # Viền nằm sát da (0,8 mm) rồi dày dần: chân tóc mỏng như thật, không có bậc.
        v.co = loc + nor * (0.0008 + thick(loc) * smooth01(0.0, 0.014, lv[v]))
    for f in bm.faces: f.smooth = True
    return bm

def edge_ids(me):
    """Chỉ số đỉnh nằm trên viền hở của mesh."""
    bm = bmesh.new(); bm.from_mesh(me)
    ids = {v.index for e in bm.edges if e.is_boundary for v in e.verts}; bm.free(); return ids

def finish(bm, name, mat, budget):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    tris = sum(len(p.vertices) - 2 for p in me.polygons)
    if tris > budget:  # giữ ngân sách ≤ 10k tam giác/người (thân ~8,7k)
        # Không gộp đỉnh viền (nhóm 'edge', đảo ngược) để decimate không làm răng cưa chân tóc.
        keep = ob.vertex_groups.new(name='edge')
        keep.add(list(edge_ids(me)), 1.0, 'REPLACE')
        d = ob.modifiers.new('Decimate', 'DECIMATE'); d.ratio = budget / tris
        d.vertex_group = 'edge'; d.invert_vertex_group = True
        with bpy.context.temp_override(object=ob, active_object=ob):
            bpy.ops.object.modifier_apply(modifier='Decimate')
    if ob.vertex_groups.get('edge'): ob.vertex_groups.remove(ob.vertex_groups['edge'])
    me.materials.append(bpy.data.materials[mat])
    ob.parent = yb; ob.matrix_parent_inverse = yb.matrix_world.inverted()
    vg = ob.vertex_groups.new(name='mixamorig:Head'); vg.add(range(len(me.vertices)), 1.0, 'REPLACE')
    ob.modifiers.new('Armature', 'ARMATURE').object = yb
    return ob

report = {}
for k, st in STYLES.items():
    front = st.get('front', 1.742)
    def level(p, front=front):
        d = p - C
        if abs(d.x) > 0.074 and 1.635 < p.z < 1.722 and -0.03 < d.y < 0.035: return -1.0  # tai
        return p.z - hairline(p, front)
    bm = shell(f'hair_{k}', level, lambda p, st=st: st['t'](p - C, p), 'kit_hair')
    if st.get('bun'):
        M = Matrix.Translation(C + Vector((0, 0.07, 0.115))) @ Matrix.Diagonal((0.032, 0.03, 0.03, 1))
        bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=1.0, matrix=M)
        for f in bm.faces: f.smooth = True
    ob = finish(bm, f'hair_{k}', 'kit_hair', 700)
    report[ob.name] = sum(len(p.vertices) - 2 for p in ob.data.polygons)

# Râu (beard 1..4 của avatarSpec; 0 = không râu). Mỗi vùng là khoảng cách có dấu (m, dương = có râu),
# ghép bằng min (giao) / max (trừ) nên viền là đường thẳng/cong trơn sau khi cắt đồng mức.
def jawline(p):  # mép dưới xương hàm (đo trên lưới): đáy cằm z ≈ 1,566, dốc lên góc hàm dưới tai
    return 1.566 + 0.45 * max(0.0, p.y + 0.11)
def jaw(p):  # má + hàm: trước tai, dưới gò má, không lấn xuống cổ
    d = p - C
    return min(-d.y, 1.655 - p.z, p.z - jawline(p), 0.075 - abs(d.x))
def mouth_gap(p):  # dương = ngoài vùng miệng/ria
    d = p - C
    return max(1.60 - p.z, abs(d.x) - 0.05, d.y + 0.07)
BEARDS = {  # (vùng, độ dày)
    1: (lambda p: min(jaw(p), mouth_gap(p)), 0.004),                                              # quai nón
    2: (lambda p: min(p.z - 1.605, 1.622 - p.z, 0.03 - abs((p - C).x), -0.09 - (p - C).y), 0.003),  # ria
    3: (lambda p: min(p.z - 1.545, 1.598 - p.z, 0.025 - abs((p - C).x), -0.08 - (p - C).y), 0.004), # goatee
    # quai hàm: dải 2 cm dọc mép hàm, nối lên tóc mai trước tai.
    4: (lambda p: max(min(jaw(p), jawline(p) + 0.02 - p.z),
                      min(jaw(p), (p - C).y + 0.035, abs((p - C).x) - 0.05)), 0.002),
}
for k, (zone, t) in BEARDS.items():
    # ×3: dải râu hẹp (ria ~1,7 cm) vẫn đạt đủ độ dày trong dốc 14 mm của `shell`.
    bm = shell(f'beard_{k}', lambda p, z=zone: 3 * z(p), lambda p, t=t: t, 'kit_hair', cuts=1)
    ob = finish(bm, f'beard_{k}', 'kit_hair', 500)
    report[ob.name] = sum(len(p.vertices) - 2 for p in ob.data.polygons)
print(report)
