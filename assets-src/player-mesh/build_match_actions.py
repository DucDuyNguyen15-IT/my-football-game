# Thư viện động tác trận đấu (bpy.data.actions, 30 FPS), chạy trong Blender có armature cầu thủ:
#   exec(compile(open(r'...\build_match_actions.py', encoding='utf8').read(), 'build_match_actions', 'exec'))
# Xong nhóm 1 (di chuyển, 01-08). Mọi chuyển động tự dựng, không có dữ liệu Mixamo.
# Toạ độ trong bảng: (trái, trước, lên) của cầu thủ, mét; góc: độ; mặt nhân vật nhìn -Y.
# Clip chạy tại chỗ: bàn chân trụ lùi đều đúng tốc độ `speed` (ghi vào action["speed"]), không trượt.
import bpy, math
from mathutils import Matrix, Quaternion, Vector

FPS = 30

# ============ CORE: nhận diện rig ============
SIDES = ('Left', 'Right')
CANON = {'Hips': ('hips', 'pelvis', 'torso'), 'Spine': ('spine', 'spine_fk'),
         'Spine1': ('spine1', 'spine.001', 'spine_fk.001'), 'Spine2': ('spine2', 'spine.002', 'spine_fk.002', 'chest'),
         'Neck': ('neck',), 'Head': ('head',)}
LIMB = {'Shoulder': ('shoulder',), 'Arm': ('arm', 'upper_arm', 'upper_arm_fk'), 'ForeArm': ('forearm', 'forearm_fk'),
        'Hand': ('hand', 'hand_fk'), 'UpLeg': ('upleg', 'thigh', 'thigh_fk'), 'Leg': ('leg', 'shin', 'calf', 'shin_fk'),
        'Foot': ('foot', 'foot_fk'), 'ToeBase': ('toebase', 'toe', 'toe_fk')}

def bone_map(arm):
    """Tên chuẩn → tên xương thật, cho Mixamo / Rigify / Humanoid. Thiếu xương bắt buộc thì báo lỗi."""
    low = {b.name.split(':')[-1].lower(): b.name for b in arm.data.bones}
    m = {}
    for c, alts in CANON.items():
        m[c] = next((low[a] for a in alts if a in low), None)
    for side in SIDES:
        s = side[0].lower()
        for c, alts in LIMB.items():
            names = [f'{side.lower()}{a}' for a in alts] + [f'{a}.{s}' for a in alts] + [f'{a}_{s}' for a in alts]
            m[side + c] = next((low[n] for n in names if n in low), None)
    missing = [c for c, n in m.items() if n is None and c not in ('Spine1', 'Spine2', 'LeftShoulder', 'RightShoulder')]
    assert not missing, f'Rig thiếu xương: {missing}'
    return {c: n for c, n in m.items() if n}

def find_rig():
    o = bpy.context.view_layer.objects.active
    rigs = ([o] if o and o.type == 'ARMATURE' else []) + ([o.parent] if o and o.parent and o.parent.type == 'ARMATURE' else [])
    rigs += [bpy.data.objects.get('Armature')] + [x for x in bpy.data.objects if x.type == 'ARMATURE']
    return next(x for x in rigs if x)

rig = find_rig()
rig.data.pose_position = 'POSE'
MAP = bone_map(rig)
MW = rig.matrix_world.copy()
R0 = MW.to_quaternion()
REST = {c: (MW @ rig.data.bones[n].head_local, (R0 @ rig.data.bones[n].matrix_local.to_quaternion()).normalized())
        for c, n in MAP.items()}
INV = {n: c for c, n in MAP.items()}
head = lambda c: REST[c][0]
B = lambda v: Vector((v[0], -v[1], v[2]))

def ancestor(c):
    """Xương chuẩn gần nhất phía trên `c`."""
    b = rig.data.bones[MAP[c]].parent
    while b and b.name not in INV: b = b.parent
    return INV[b.name] if b else None
PARENT = {c: ancestor(c) for c in MAP}
ORDER = [INV[b.name] for b in rig.data.bones if b.name in INV]
FINGERS = [b.name for b in rig.data.bones if any(k in b.name for k in ('Index', 'Middle', 'Ring', 'Pinky', 'f_index', 'f_middle', 'f_ring', 'f_pinky'))]

# ============ CORE: tư thế → góc xương ============
def rot(pitch, roll=0, yaw=0):
    """Cúi trước / nghiêng trái / xoay trái (độ)."""
    r = math.radians
    return Quaternion((0, 0, 1), r(yaw)) @ Quaternion((1, 0, 0), r(pitch)) @ Quaternion((0, 1, 0), r(roll))

def aim(parent, a, b, direction):
    d0 = parent @ (head(b) - head(a))
    return d0.rotation_difference(direction) @ parent

ANKLE = {s: head(s + 'Foot') - head(s + 'ToeBase') for s in SIDES}     # cổ chân so với khớp ngón
BALL_Z = head('LeftToeBase').z
def ankle_from_ball(side, ball, pitch, yaw=0):
    """Cổ chân khi khớp ngón ở `ball` (trái, trước) và gót nhấc `pitch` độ (âm: mũi hếch, tựa gót)."""
    lift = .2 * math.sin(math.radians(max(0, -pitch)))
    q = rot(pitch, 0, yaw)
    p = B((ball[0], ball[1], BALL_Z + lift)) + q @ ANKLE[side]
    return (p.x, -p.y, p.z)

# hip: dịch hông; hipr/spine/headr: (cúi, nghiêng trái, xoay trái), spine là tổng cả cột sống, headr so với ngực.
# la/ra: (đưa tay ra trước, dang ngang, gập khuỷu, gập cổ tay); lk/rk: cổ chân; lp/rp: gót nhấc; lt/rt: ngón gập lên so với bàn; ly/ry: mũi chân xoay trái.
STAND = dict(hip=(0, 0, 0), hipr=(0, 0, 0), spine=(0, 0, 0), headr=(0, 0, 0), la=(0, 12, 25, 0), ra=(0, 12, 25, 0),
             lk=(.11, 0, .105), rk=(-.11, 0, .105), lp=0, rp=0, lt=0, rt=0, ly=0, ry=0)
def pose(base=STAND, **kw): return {**base, **kw}

def solve(k):
    """Tư thế → ({xương: xoay thế giới so với tư thế nghỉ}, dịch hông, độ hụt chân với không tới (m))."""
    D = {'Hips': rot(*k['hipr'])}
    spines = [c for c in ('Spine', 'Spine1', 'Spine2') if c in MAP]
    q = D['Hips']; step = rot(*(x / len(spines) for x in k['spine']))
    for c in spines: q = q @ step; D[c] = q
    hs = rot(*(x / 2 for x in k['headr'])); D['Neck'] = q @ hs; D['Head'] = D['Neck'] @ hs
    for S, key, sg in (('Left', 'la', 1), ('Right', 'ra', -1)):
        fwd, out, elbow, wrist = k[key]
        def d(ang, o):
            a, b = math.radians(ang), math.radians(o)
            return (q @ B((sg * math.sin(b), math.sin(a) * math.cos(b), -math.cos(a) * math.cos(b)))).normalized()
        up, fo, ha = d(fwd, out), d(fwd + elbow, out * .3 - elbow * .12), d(fwd + elbow + wrist, out * .3 - elbow * .12)
        par = q
        if S + 'Shoulder' in MAP: par = D[S + 'Shoulder'] = q.slerp(aim(q, S + 'Arm', S + 'ForeArm', up), .12)
        D[S + 'Arm'] = aim(par, S + 'Arm', S + 'ForeArm', up)
        D[S + 'ForeArm'] = aim(D[S + 'Arm'], S + 'ForeArm', S + 'Hand', fo)
        D[S + 'Hand'] = fo.rotation_difference(ha) @ D[S + 'ForeArm']
    pel, off, miss = D['Hips'], B(k['hip']), 0
    for S, a, p, t, y, sg in (('Left', 'lk', 'lp', 'lt', 'ly', 1), ('Right', 'rk', 'rp', 'rt', 'ry', -1)):
        h = head('Hips') + off + pel @ (head(S + 'UpLeg') - head('Hips'))
        L1 = (head(S + 'Leg') - head(S + 'UpLeg')).length; L2 = (head(S + 'Foot') - head(S + 'Leg')).length
        v = B(k[a]) - h; dist = min(v.length, (L1 + L2) * .998); miss = max(miss, v.length - dist); v.normalize()
        yaw = rot(0, 0, (k['hipr'][2] + k[y]) / 2)      # gối nhìn giữa hướng hông và mũi chân
        pole = yaw @ B((.10 * sg, 1, .15)); pole = (pole - v * pole.dot(v)).normalized()
        c = max(-1, min(1, (L1**2 + dist**2 - L2**2) / (2 * L1 * dist)))
        knee = h + v * L1 * c + pole * L1 * math.sqrt(1 - c * c)
        D[S + 'UpLeg'] = aim(yaw.slerp(pel, .5), S + 'UpLeg', S + 'Leg', (knee - h).normalized())
        D[S + 'Leg'] = aim(D[S + 'UpLeg'], S + 'Leg', S + 'Foot', (h + v * dist - knee).normalized())
        D[S + 'Foot'] = rot(k[p], 0, k[y]); D[S + 'ToeBase'] = rot(k[p] - k[t], 0, k[y])
    return D, off, miss

# ============ CORE: ghi keyframe ============
LEGS = ('Hips', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase')

def fcurves(action):
    if hasattr(action, 'fcurves'): return list(action.fcurves)          # Blender ≤ 4.x
    return [f for l in action.layers for s in l.strips for cb in s.channelbags for f in cb.fcurves]

def set_rotation(pb, q, frame, prev):
    if pb.rotation_mode == 'QUATERNION':
        if pb.name in prev and prev[pb.name].dot(q) < 0: q = -q
        prev[pb.name] = q; pb.rotation_quaternion = q; path = 'rotation_quaternion'
    else:
        mode = pb.rotation_mode if pb.rotation_mode != 'AXIS_ANGLE' else 'XYZ'
        pb.rotation_mode = mode
        e = q.to_euler(mode, prev[pb.name]) if pb.name in prev else q.to_euler(mode)
        prev[pb.name] = e; pb.rotation_euler = e; path = 'rotation_euler'
    pb.keyframe_insert(path, frame=frame, group=pb.name)

def bake(name, n, pose_at, loop, body_step=2, speed=0, linear=()):
    """`pose_at(f)` cho f = 0..n → action `name`, khung 1..n+1 (loop: khung n+1 trùng khung 1).
    Hông + chân ghi mọi khung (IK), thân trên mỗi `body_step` khung. `linear`: khung chân trụ miết đất đều."""
    if old := bpy.data.actions.get(name): bpy.data.actions.remove(old)
    ad = rig.animation_data or rig.animation_data_create()
    act = ad.action = bpy.data.actions.new(name)
    act.use_fake_user = True
    for pb in rig.pose.bones: pb.matrix_basis = Matrix()
    prev, worst = {}, 0
    for i in range(n + 1):
        D, off, miss = solve(pose_at(i % n if loop else i)); worst = max(worst, miss)
        for c in ORDER:
            if c not in LEGS and i % body_step and i != n: continue
            pb, r = rig.pose.bones[MAP[c]], REST[c][1]
            dp = D.get(PARENT[c]) or Quaternion()
            set_rotation(pb, (r.inverted() @ dp.inverted() @ D[c] @ r).normalized(), i + 1, prev)
            if c == 'Hips':
                pb.location = pb.bone.matrix_local.to_quaternion().inverted() @ (MW.inverted().to_3x3() @ off)
                pb.keyframe_insert('location', frame=i + 1, group=pb.name)
    # Bàn tay khép tự nhiên (không xoè).
    for f in FINGERS:
        pb = rig.pose.bones[f]; r = (R0 @ pb.bone.matrix_local.to_quaternion()).normalized()
        sg = 1 if (MW @ pb.bone.head_local).x > 0 else -1
        set_rotation(pb, r.inverted() @ Quaternion((0, sg, 0), math.radians(28)) @ r, 1, prev)
    for fc in fcurves(act):
        for kp in fc.keyframe_points:
            kp.interpolation = 'BEZIER'; kp.handle_left_type = kp.handle_right_type = 'AUTO_CLAMPED'
        for S in SIDES:
            if any(f'"{MAP[S + c]}"' in fc.data_path for c in ('UpLeg', 'Leg', 'Foot')):
                for kp in fc.keyframe_points:
                    if (S, round(kp.co.x) - 1) in linear: kp.interpolation = 'LINEAR'
        if loop: fc.modifiers.new('CYCLES')
        fc.update()
    act.use_frame_range = True; act.frame_start, act.frame_end = 1, n + 1; act.use_cyclic = loop
    act['speed'] = speed
    if worst > .004: print(f'  ! {name}: chân với hụt {worst * 100:.1f} cm')
    return act

def key_ball(name, keys):
    """Đồng bộ `Ball_Ctrl` với động tác: `keys` = [(khung, (trái, trước, lên))] → action `<name>_Ball`."""
    ball = bpy.data.objects.get('Ball_Ctrl') or bpy.data.objects.get('SoccerBall')
    if not ball:
        ball = bpy.data.objects.new('Ball_Ctrl', None); ball.empty_display_type = 'SPHERE'; ball.empty_display_size = .11
        bpy.context.scene.collection.objects.link(ball)
    if old := bpy.data.actions.get(name + '_Ball'): bpy.data.actions.remove(old)
    ad = ball.animation_data or ball.animation_data_create()
    act = ad.action = bpy.data.actions.new(name + '_Ball'); act.use_fake_user = True
    for f, p in keys: ball.location = B(p); ball.keyframe_insert('location', frame=f)
    return act

# ============ CORE: nội suy ============
def spline(keys, t, v0=None, v1=None):
    """Hermite qua [(t, giá trị)], tiếp tuyến Catmull-Rom; `v0`/`v1`: vận tốc hai đầu."""
    ts, ys = [k[0] for k in keys], [k[1] for k in keys]; n = len(ts)
    t = max(ts[0], min(ts[-1], t))
    m = [(ys[min(i + 1, n - 1)] - ys[max(i - 1, 0)]) / (ts[min(i + 1, n - 1)] - ts[max(i - 1, 0)]) for i in range(n)]
    for i in range(1, n - 1):                                             # điểm cực trị thì phẳng, không vọt
        if (ys[i] - ys[i - 1]) * (ys[i + 1] - ys[i]) <= 0: m[i] = 0
    if v0 is not None: m[0] = v0
    if v1 is not None: m[-1] = v1
    i = max(j for j in range(n - 1) if ts[j] <= t); h = ts[i + 1] - ts[i]; s = (t - ts[i]) / h
    return ((2*s**3 - 3*s**2 + 1) * ys[i] + (s**3 - 2*s**2 + s) * h * m[i]
            + (3*s**2 - 2*s**3) * ys[i + 1] + (s**3 - s**2) * h * m[i + 1])

def table(keys):
    """Bảng tư thế [(khung, pose)] → pose_at(f), nội suy từng thành phần."""
    def at(f):
        out = {}
        for c, v in STAND.items():
            if isinstance(v, tuple): out[c] = tuple(spline([(k, p[c][i]) for k, p in keys], f, 0, 0) for i in range(len(v)))
            else: out[c] = spline([(k, p[c]) for k, p in keys], f, 0, 0)
        return out
    return at

# ============ NHÓM 1: DI CHUYỂN ============
TAU = 2 * math.pi

def gait(n, stance, front, back, pitch, swing, width=.10, direction=(0, 1), hip_z=-.03, bounce=.02, high_mid=False,
         lean=(3, 4), yaw=5, counter=9, roll=3, shift=.015, arm=(0, 20, 12, 25, 10), head_yaw=0, toe_out=5, legs_phase=(0, .5)):
    """Chu kỳ bước. `stance`: phần chu kỳ chân chạm đất; khớp ngón đi từ `front` về `back` (m) theo `direction`.
    `pitch`: [(0..1 trong pha trụ, gót nhấc)]; `swing`: [(0..1 pha đưa chân, dọc hướng đi, cao cổ chân, gót nhấc)].
    `arm`: (lệch, biên độ, dang, khuỷu, khuỷu thay đổi). Trả (pose_at, tốc độ m/s, khung chân trụ)."""
    v = (front - back) / (stance * n / FPS)
    dx, dy = direction
    def foot(side, ph):
        sg = 1 if side == 'Left' else -1
        out = toe_out * sg
        def planted(s):
            d = front + (back - front) * s; p = spline(pitch, s)
            a = ankle_from_ball(side, (sg * width + dx * d, dy * d), p, out)
            return (a[0] - sg * width) * dx + a[1] * dy, a, p
        if ph < stance:
            _, a, p = planted(ph / stance)
            return a, p, max(0, p)
        s = (ph - stance) / (1 - stance)
        (d0, a0, p0), (d1, a1, p1) = planted(1), planted(0)
        vs = -v * (1 - stance) * n / FPS                                   # nối vận tốc với pha trụ
        d = spline([(0, d0)] + [(k[0], k[1]) for k in swing] + [(1, d1)], s, vs * .6, vs * .6)
        z = spline([(0, a0[2])] + [(k[0], k[2]) for k in swing] + [(1, a1[2])], s)
        p = spline([(0, p0)] + [(k[0], k[3]) for k in swing] + [(1, p1)], s)
        side_off = a0[0] if dy else a0[0] - dx * d0
        toe = max(0, p0) * max(0, 1 - s / .3) + max(0, p1) * max(0, (s - .8) / .2)
        return (side_off + dx * d, dy * d if dy else a0[1], z), p, toe
    def at(f):
        ph = f / n; pl, pr = (ph + legs_phase[0]) % 1, (ph + legs_phase[1]) % 1
        c = math.cos(TAU * pl); mid = math.cos(TAU * (pl - stance / 2))
        z = hip_z + bounce * math.cos(2 * TAU * (pl - stance / 2 - (0 if high_mid else .25)))
        (lk, lp, lt), (rk, rp, rt) = foot('Left', pl), foot('Right', pr)
        bias, amp, out, elbow, flex = arm
        look = head_yaw * math.sin(TAU * ph)
        # Tay trễ hơn chân một chút, cổ tay trễ hơn nữa (overlapping).
        ca, cw = math.cos(TAU * (pl - .03)), math.cos(TAU * (pl - .12))
        return pose(hip=(shift * mid, 0, z), hipr=(lean[0], -roll * mid, -yaw * c),
                    spine=(lean[1] + 1.5 * math.cos(2 * TAU * pl), roll * mid * 1.2, (yaw + counter) * c),
                    headr=(-(lean[0] + lean[1]) * .75, 0, -counter * c + look),
                    la=(bias - amp * ca, out, elbow - flex * ca, -8 * cw), ra=(bias + amp * ca, out, elbow + flex * ca, 8 * cw),
                    lk=lk, rk=rk, lp=lp, rp=rp, lt=lt, rt=rt, ly=toe_out, ry=-toe_out)
    linear = {(S, f) for f in range(n) for S, o in zip(SIDES, legs_phase) if (f / n + o) % 1 < stance - 1.01 / n}
    return at, v, linear

def idle(f):
    a = TAU * f / 60; br = math.sin(2 * a); w = math.sin(a)
    crouch = ankle_from_ball('Left', (.20, .10), 4, 8), ankle_from_ball('Right', (-.20, .10), 4, -8)
    return pose(hip=(.03 * w, .07, -.010 + .004 * br), hipr=(5, -2.5 * w, 3 * w), spine=(7 - 2 * br, 2 * w, -3 * w),
                headr=(-8 + br, 0, 12 * math.sin(a + .6)), la=(4 + 2 * br, 14 + br, 25 + 3 * br, 5), ra=(4 + 2 * br, 14 + br, 25 - 3 * w, 5),
                lk=crouch[0], rk=crouch[1], lp=4, rp=4, lt=4, rt=4, ly=8, ry=-8)

WALK = gait(36, .60, .47, -.30, [(0, -18), (.15, 0), (.55, 3), (.8, 18), (1, 42)],
            [(.3, -.28, .22, 48), (.6, .08, .15, 8), (.85, .36, .15, -14)],
            width=.09, hip_z=-.035, bounce=.018, high_mid=True, lean=(2, 3), yaw=6, counter=5, roll=4, shift=.022,
            arm=(2, 20, 11, 20, 8), head_yaw=8, toe_out=7)
JOG = gait(24, 10 / 24, .40, -.36, [(0, -3), (.2, 0), (.5, 4), (.8, 22), (1, 44)],
           [(.25, -.46, .36, 62), (.5, -.14, .31, 38), (.75, .24, .17, 5)],
           width=.075, hip_z=-.065, bounce=.03, lean=(4, 6), yaw=8, counter=8, roll=4, shift=.01,
           arm=(-8, 28, 12, 80, 8), toe_out=4)
SPRINT = gait(16, .22, .42, -.40, [(0, 6), (.25, 2), (.55, 10), (1, 50)],
              [(.18, -.56, .45, 78), (.38, -.27, .50, 62), (.58, .12, .42, 28), (.78, .43, .30, 4)],
              width=.055, hip_z=-.055, bounce=.028, lean=(11, 14), yaw=10, counter=10, roll=4, shift=.005,
              arm=(-10, 52, 9, 90, 12), toe_out=1)
BACK = gait(22, .50, .24, -.22, [(0, 28), (.25, 8), (.5, 0), (1, 6)],
            [(.35, -.05, .22, 15), (.7, .20, .20, 28)],
            width=.13, direction=(0, -1), hip_z=-.12, bounce=.012, lean=(12, 12), yaw=4, counter=4, roll=2, shift=.012,
            arm=(6, 12, 38, 50, 5), toe_out=6)
def shuffle(side):
    return gait(20, .55, .15, -.15, [(0, 14), (.3, 6), (.7, 6), (1, 20)], [(.5, .02, .165, 16)],
                width=.29, direction=(side, 0), hip_z=-.115, bounce=.012, lean=(14, 8), yaw=0, counter=0, roll=2, shift=.02,
                arm=(12, 4, 40, 45, 3), toe_out=10, legs_phase=(0, .5))

def pivot():
    """Phanh gấp rồi quay trái 180°: chân phải cắm phía trước, trụ xoay tại chỗ, đạp ngược lại."""
    # lk/rk ở đây là khớp ngón (trái, trước, nhấc); đổi sang cổ chân sau nội suy để mũi trụ đứng yên khi xoay.
    fl = lambda x, y, p, yaw, up=0: dict(lk=(x, y, up), lp=p, lt=0 if up else max(0, p), ly=yaw)
    fr = lambda x, y, p, yaw, up=0: dict(rk=(x, y, up), rp=p, rt=0 if up else max(0, p), ry=yaw)
    at = table([
        (0, pose(hip=(0, 0, -.05), hipr=(8, 0, 8), spine=(10, 0, -14), headr=(-12, 0, 5), la=(28, 12, 90, 0), ra=(-40, 12, 80, 0),
                 **fl(.08, -.30, 40, 0), **fr(-.09, .44, -5, 0, .20))),
        (4, pose(hip=(0, -.08, -.09), hipr=(-6, 0, 0), spine=(-4, 0, 0), headr=(4, 0, 0), la=(30, 45, 55, 0), ra=(10, 50, 50, 0),
                 **fl(.12, -.05, 20, 0, .08), **fr(-.13, .46, -18, 10))),
        (7, pose(hip=(0, .06, -.18), hipr=(-4, 3, 15), spine=(4, 0, 6), headr=(0, 0, 14), la=(18, 62, 45, 0), ra=(24, 60, 45, 0),
                 **fl(.20, .02, 5, 20), **fr(-.13, .46, 0, 35))),
        (11, pose(hip=(-.01, .12, -.18), hipr=(6, 8, 65), spine=(10, 0, 22), headr=(-6, 0, 28), la=(-20, 66, 50, 0), ra=(48, 50, 55, 0),
                  **fl(.20, .02, 22, 70), **fr(-.13, .46, 8, 75))),
        (14, pose(hip=(-.02, .10, -.17), hipr=(10, 6, 120), spine=(12, 0, 20), headr=(-10, 0, 22), la=(-30, 50, 65, 0), ra=(42, 40, 70, 0),
                  **fl(.10, -.19, 25, 135, .12), **fr(-.13, .46, 14, 125))),
        (17, pose(hip=(-.02, .02, -.14), hipr=(14, 2, 172), spine=(14, 0, 6), headr=(-14, 0, 4), la=(-34, 25, 85, 0), ra=(32, 25, 80, 0),
                  **fl(-.10, -.34, 0, 180), **fr(-.13, .46, 30, 168))),
        (21, pose(hip=(0, -.16, -.10), hipr=(16, 0, 186), spine=(16, 0, -12), headr=(-18, 0, 6), la=(-42, 14, 88, 0), ra=(38, 14, 92, 0),
                  **fl(-.10, -.34, 0, 180), **fr(.04, .20, 62, 180, .17))),
        (24, pose(hip=(0, -.36, -.06), hipr=(16, 0, 180), spine=(16, 0, 0), headr=(-20, 0, 0), la=(-5, 12, 90, 0), ra=(0, 12, 90, 0),
                  **fl(-.10, -.34, 14, 180), **fr(.08, -.40, 35, 180, .27))),
        (27, pose(hip=(0, -.57, -.07), hipr=(14, 0, 172), spine=(15, 0, 16), headr=(-20, 0, -8), la=(38, 12, 95, 0), ra=(-44, 12, 85, 0),
                  **fl(-.10, -.34, 42, 180), **fr(.08, -1.02, 5, 180, .25))),
    ])
    def ankles(f):
        k = at(f)
        for S, a, p, y in (('Left', 'lk', 'lp', 'ly'), ('Right', 'rk', 'rp', 'ry')):
            q = ankle_from_ball(S, k[a], k[p], k[y]); k[a] = (q[0], q[1], q[2] + k[a][2])
        return k
    return ankles

PIVOT_PLANTED = {('Right', f) for f in range(4, 16)} | {('Left', f) for f in (7, 8, 9)} | {('Left', f) for f in range(17, 26)}

LOCOMOTION = {
    '02_Walk_Tactical': (36, WALK), '03_Jog_Positioning': (24, JOG), '04_Sprint_FullSpeed': (16, SPRINT),
    '05_Backpedal_Defense': (22, BACK), '06_SideShuffle_Left': (20, shuffle(1)), '07_SideShuffle_Right': (20, shuffle(-1)),
}

def build_locomotion():
    out = [bake('01_Idle_Match_Ready', 60, idle, True, body_step=4)]
    for name, (n, (at, v, linear)) in LOCOMOTION.items(): out.append(bake(name, n, at, True, speed=v, linear=linear))
    out.append(bake('08_HardStop_Pivot180', 27, pivot(), False))
    return out

# ============ TỰ KIỂM: đo trên xương thật sau khi ghi ============
def verify(act, contacts=None, speed=0, direction=(0, 1)):
    """Đo loop, chân lún đất, độ trượt của khớp ngón khi trụ, góc gập gối/đùi."""
    sc = bpy.context.scene; rig.animation_data.action = act
    n = int(act.frame_end) - 1; P = {}
    for f in range(1, n + 2):
        sc.frame_set(f)
        P[f] = {c: rig.matrix_world @ rig.pose.bones[MAP[c]].head for c in ORDER}
    loop = max((P[1][c] - P[n + 1][c]).length for c in ORDER)
    low = min(P[f][S + 'ToeBase'].z for f in P for S in SIDES) - BALL_Z
    slide = 0
    for S, f in contacts or ():
        d = P[f + 2][S + 'ToeBase'] - P[f + 1][S + 'ToeBase']
        slide = max(slide, (Vector((d.x, d.y)) - Vector((-direction[0], direction[1])) * (speed / FPS)).length)
    ang = lambda a, b: math.degrees(a.angle(b))
    knee = max(ang(p[S + 'Leg'] - p[S + 'UpLeg'], p[S + 'Foot'] - p[S + 'Leg']) for p in P.values() for S in SIDES)
    thigh = max(math.degrees(math.atan2(-(p[S + 'Leg'] - p[S + 'UpLeg']).y, -(p[S + 'Leg'] - p[S + 'UpLeg']).z)) for p in P.values() for S in SIDES)
    hz = [p['Hips'].z for p in P.values()]
    cross = min(p['LeftFoot'].x - p['RightFoot'].x for p in P.values())
    print(f"{act.name:24} {n:3}f v={speed:4.1f} loop={loop*1000:5.1f}mm trượt={slide*1000:5.1f}mm/khung lún={low*1000:6.1f}mm "
          f"gối={knee:4.0f}° đùi={thigh:4.0f}° nhún={(max(hz)-min(hz))*100:4.1f}cm hai chân cách={cross:.2f}")
    if act.use_cyclic: assert loop < .002, act.name
    assert slide < .006 and low > -.012, act.name

if __name__ in ('__main__', 'build_match_actions'):
    bpy.context.scene.render.fps = FPS
    acts = build_locomotion()
    for a in acts:
        spec = LOCOMOTION.get(a.name)
        if spec: verify(a, spec[1][2], spec[1][1], {'05': (0, -1), '06': (1, 0), '07': (-1, 0)}.get(a.name[:2], (0, 1)))
        else: verify(a, PIVOT_PLANTED if a.name[:2] == '08' else None)
