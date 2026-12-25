# Chạy trong Blender sau build_shapes.py, trước khi xuất glb: áo + quần sau lưng phủ thẳng qua mông, không lún vào khe.
# Hai việc: căng phẳng vùng khe, và cho phần áo sau đi theo hông thay vì mỗi nửa theo một đùi.
import bpy
from mathutils import Vector

h = bpy.data.objects['Human']; mw = h.matrix_world; inv = mw.inverted().to_3x3()
names = [m.name for m in h.data.materials]; cloth = set()
for p in h.data.polygons:
    if names[p.material_index] in ('kit_shirt', 'kit_shorts'): cloth.update(p.vertices)
base = h.data.shape_keys.key_blocks[0].data if h.data.shape_keys else h.data.vertices
P = {i: mw @ base[i].co for i in cloth}
ramp = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(min(1, max(0, (x - a) / (b - a))))

# Căng vùng khe thành màng: mỗi đỉnh về trung bình các đỉnh kề, viền ngoài đứng yên nên tam giác không gập chồng.
near = {i: set() for i in cloth}
for e in h.data.edges:
    x, y = e.vertices
    if x in cloth and y in cloth: near[x].add(y); near[y].add(x)
mats = {i: set() for i in cloth}
for f in h.data.polygons:
    for i in f.vertices:
        if i in cloth: mats[i].add(names[f.material_index])
HEM_Y = .098
hem = {i for i, m in mats.items() if len(m) > 1}                          # gấu áo giữ độ cao, phủ thẳng qua khe
seat = [i for i, p in P.items() if .845 < p.z < 1.03 and abs(p.x) < .062 and p.y > -.01]
Q = {i: p.copy() for i, p in P.items()}
for _ in range(400):
    for i in seat:
        q = sum((Q[j] for j in near[i]), Vector()) / len(near[i])
        if i in hem: q.z = P[i].z; q.y = max(q.y, HEM_Y)
        Q[i] = q
for i in seat:
    delta = inv @ (Q[i] - P[i])
    for kb in (h.data.shape_keys.key_blocks if h.data.shape_keys else ()): kb.data[i].co += delta
    h.data.vertices[i].co += delta
P = Q

G = {n: h.vertex_groups['mixamorig:' + n] for n in ('Hips', 'LeftUpLeg', 'RightUpLeg')}
for i, p in P.items():
    if not (.80 < p.z < 1.06 and p.y > 0): continue
    w = {n: next((g.weight for g in h.data.vertices[i].groups if g.group == vg.index), 0) for n, vg in G.items()}
    tot = sum(w.values()); left = ramp(-.10, .10, p.x)
    thigh = tot * (1 - ramp(.80, 1.0, p.z)) * .9
    back = ramp(0, .04, p.y) * ramp(.80, .84, p.z)
    new = {'LeftUpLeg': thigh * left, 'RightUpLeg': thigh * (1 - left)}; new['Hips'] = tot - thigh
    for n, vg in G.items(): vg.add([i], w[n] + (new[n] - w[n]) * back, 'REPLACE')
h.data.update(); print('smooth_seat: đỉnh căng lại', len(seat))
