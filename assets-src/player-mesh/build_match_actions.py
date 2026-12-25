# Thư viện động tác trận đấu (bpy.data.actions, 30 FPS), chạy trong Blender có armature cầu thủ:
#   exec(compile(open(r'...\build_match_actions.py', encoding='utf8').read(), 'build_match_actions', 'exec'))
# Nhóm 1 (di chuyển, 01-08), nhóm 2 (rê bóng, 09-17); nhóm 3-7 ở `build_match_actions_3_7.py` dùng chung phần CORE. Mọi chuyển động tự dựng, không có dữ liệu Mixamo.
# Toạ độ trong bảng: (trái, trước, lên) của cầu thủ, mét; góc: độ; mặt nhân vật nhìn -Y.
# Clip chạy tại chỗ: bàn chân trụ lùi đều đúng tốc độ `speed` (ghi vào action["speed"]), không trượt.
import bpy, math
from mathutils import Euler, Matrix, Quaternion, Vector

FPS = 30
TAU = 2 * math.pi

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
FINGER_ALT = {'Thumb': 'thumb', 'Index': 'f_index', 'Middle': 'f_middle', 'Ring': 'f_ring', 'Pinky': 'f_pinky'}
def finger_map():
    """(bên, ngón, đốt 1-3) → xương thật, Mixamo (`LeftHandIndex1`) hoặc Rigify (`f_index.01.L`)."""
    low = {b.name.split(':')[-1].lower(): b.name for b in rig.data.bones}
    names = {(S, f, j): (f'{S}hand{f}{j}'.lower(), f'{a}.0{j}.{S[0]}'.lower()) for S in SIDES for f, a in FINGER_ALT.items() for j in (1, 2, 3)}
    return {k: next(low[n] for n in ns if n in low) for k, ns in names.items() if any(n in low for n in ns)}
FINGERS = finger_map()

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
             lk=(.11, 0, .105), rk=(-.11, 0, .105), lp=0, rp=0, lt=0, rt=0, ly=0, ry=0,
             # Nhóm 3-7. tw: xoay quanh trục dọc thân (lăn người). lf/rf: chân tự do trong khung hông (trọng số,
             # đùi ra trước, dang, gập gối, duỗi mũi chân, xoay ngoài). lg/rg: tay ôm bóng ở `gp` (khung ngực, gốc là cổ).
             # lw/rw: cổ tay chống đất (trọng số, trái, trước, lên). hold: hai tay ôm cổ chân phải. lie: ép thân sát cỏ.
             tw=0, lf=(0, 0, 5, 5, 0, 0), rf=(0, 0, 5, 5, 0, 0), lg=0, rg=0, gp=(0, .35, 0),
             lw=(0, 0, 0, 0), rw=(0, 0, 0, 0), hold=0, lie=0)
def pose(base=STAND, **kw): return {**base, **kw}

def joints(D, off):
    """Vị trí mọi khớp theo góc xoay thế giới `D`."""
    P = {}
    for c in ORDER:
        a = PARENT[c]; P[c] = head(c) + off if a is None else P[a] + D.get(a, D['Hips']) @ (head(c) - head(a))
    return P

def leg_free(pel, S, sg, v):
    _, flex, abd, knee, point, out = v; b = math.radians(abd)
    d = lambda a: pel @ B((sg * math.sin(b), math.sin(math.radians(a)) * math.cos(b), -math.cos(math.radians(a)) * math.cos(b)))
    thigh = d(flex); ax = pel @ B((1, 0, 0)); ax = (ax - thigh * ax.dot(thigh)).normalized()    # bản lề gối vuông góc với đùi
    shin = Quaternion(ax, math.radians(knee)) @ thigh; tw = Quaternion(thigh, -sg * math.radians(out))
    U = tw @ aim(pel, S + 'UpLeg', S + 'Leg', thigh); L = aim(U, S + 'Leg', S + 'Foot', tw @ shin); F = L @ rot(point)
    return U, L, F, F

def arm_reach(D, P, S, wrist, hand, palm, pole, w):
    """Tay với tới `wrist`, bàn tay chỉ hướng `hand`, lòng tay nhìn `palm`; trộn trọng số `w`."""
    s = P[S + 'Arm']; v = wrist - s; L1 = (head(S + 'ForeArm') - head(S + 'Arm')).length; L2 = (head(S + 'Hand') - head(S + 'ForeArm')).length
    dist = min(v.length, (L1 + L2) * .995); v.normalize(); pole = (pole - v * pole.dot(v)).normalized()
    c = max(-1, min(1, (L1**2 + dist**2 - L2**2) / (2 * L1 * dist))); elbow = s + v * L1 * c + pole * L1 * math.sqrt(1 - c * c)
    A = aim(D.get(S + 'Shoulder', D['Hips']), S + 'Arm', S + 'ForeArm', (elbow - s).normalized())
    F = aim(A, S + 'ForeArm', S + 'Hand', (s + v * dist - elbow).normalized())
    H = (F @ (head(S + 'Hand') - head(S + 'ForeArm'))).normalized().rotation_difference(hand) @ F
    n = H @ Vector((0, 0, -1)); n = (n - hand * n.dot(hand)).normalized(); m = (palm - hand * palm.dot(hand)).normalized()
    mid = math.radians(-60 if S == 'Left' else 60)                        # tay lật ngửa tới ~250°, không lật ngược qua phía kia
    a = mid + (math.atan2(hand.dot(n.cross(m)), n.dot(m)) - mid + math.pi) % math.tau - math.pi; a *= w; H = Quaternion(hand, a) @ H
    F = Quaternion((s + v * dist - elbow).normalized(), a * .5) @ F         # cẳng tay chia nửa góc vặn
    # Trộn theo từng khớp (so với xương cha): cổ tay không lật khi hai tư thế quay lưng lại nhau.
    old, new = [D.get(S + 'Shoulder', D['Hips'])] + [D[S + c] for c in ('Arm', 'ForeArm', 'Hand')], [D.get(S + 'Shoulder', D['Hips']), A, F, H]
    q = old[0]
    for i, c in enumerate(('Arm', 'ForeArm', 'Hand'), 1): q = D[S + c] = q @ (old[i - 1].inverted() @ old[i]).slerp(new[i - 1].inverted() @ new[i], w)

def ramp(x, a, b):
    t = max(0, min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t)

def grip(k, P, q, S, sg, c, both):
    """Bàn tay áp lên bóng tâm `c`: (cổ tay, hướng ngón, pháp tuyến, hướng khuỷu). Bóng cao: hai tay sau bóng (chữ W);
    bóng trước bụng: hai tay ôm hông bóng từ dưới lên. Ngón chỉ theo cẳng tay nên cổ tay không gãy."""
    up, over = ramp(k['gp'][2], -.20, .20), ramp(k['gp'][2], .10, .40)
    n = B((sg * .88, .22, -.42)).normalized().lerp(B((sg * (.62 + .2 * over), -.76, -.12)).normalized(), up).normalized()
    n = (q @ n).lerp(B((0, -.75, -.65)).normalized(), 1 - both).normalized()
    pole = q @ B((sg * .45, -.5, -1)).lerp(B((sg, 0, -.7)), max(over, 1 - both))
    s = P[S + 'Arm']; h = q @ B((0, 1 - up, up + .2)); L1 = (head(S + 'ForeArm') - head(S + 'Arm')).length; L2 = (head(S + 'Hand') - head(S + 'ForeArm')).length
    for _ in range(8):
        h = (h - n * h.dot(n)).normalized(); wrist = c + n * PALM[1] - h * PALM[0]
        v = wrist - s; dist = min(v.length, (L1 + L2) * .995); v.normalize(); p = (pole - v * pole.dot(v)).normalized()
        a = max(-1, min(1, (L1**2 + dist**2 - L2**2) / (2 * L1 * dist))); h = h + (v * dist - v * L1 * a - p * L1 * math.sqrt(1 - a * a)).normalized() * 2
    h = (h - n * h.dot(n)).normalized()
    return c + n * PALM[1] - h * PALM[0], h, n, pole

def held(k, D, P):
    """Tâm bóng đang ôm trong tay."""
    c = next(c for c in ('Spine2', 'Spine1', 'Spine') if c in D)
    return P['Neck'] + D[c] @ B(k['gp'])

def reach_arms(k, D, off):
    P = joints(D, off); q = D[next(c for c in ('Spine2', 'Spine1', 'Spine') if c in D)]; both = min(1, k['lg'], k['rg'])
    for S, sg, g, sup in (('Left', 1, 'lg', 'lw'), ('Right', -1, 'rg', 'rw')):
        if k[g] > .01:
            wrist, h, n, pole = grip(k, P, q, S, sg, held(k, D, P), both)
            arm_reach(D, P, S, wrist, h, -n, pole, min(1, k[g]))
        if k[sup][0] > .01:
            w = B(k[sup][1:]); h = w - P[S + 'Arm']; h.z = 0; h = (h.normalized() + D['Hips'] @ B((0, 0, .3))); h.z = 0
            arm_reach(D, P, S, w, h.normalized(), Vector((0, 0, -1)), q @ B((sg, -.6, .2)), min(1, k[sup][0]))
        if k['hold'] > .01:
            a, b = P['RightLeg'], P['RightFoot']; t = b.lerp(a, .06 if sg > 0 else .30); ax = (a - b).normalized()
            n = (P[S + 'Arm'] - t); n = (n - ax * n.dot(ax)).normalized(); side = ax.cross(n) * (1 if ax.cross(n).dot(q @ B((sg, 0, 0))) > 0 else -1)
            n = (n + side).normalized(); h = ((t - P[S + 'Arm']).normalized() - side * .3).normalized(); h = (h - n * h.dot(n)).normalized()
            arm_reach(D, P, S, t + n * .07 - h * .08, h, -n, q @ B((sg, 0, -.7)), min(1, k['hold']))

def solve(k):
    """Tư thế → ({xương: xoay thế giới so với tư thế nghỉ}, dịch hông, độ hụt chân với không tới (m))."""
    D = {'Hips': rot(*k['hipr']) @ rot(0, 0, k['tw'])}
    spines = [c for c in ('Spine', 'Spine1', 'Spine2') if c in MAP]
    q = D['Hips']; step = rot(*(x / len(spines) for x in k['spine']))
    for c in spines: q = q @ step; D[c] = q
    hs = rot(*(x / 2 for x in k['headr'])); D['Neck'] = q @ hs; D['Head'] = D['Neck'] @ hs
    for S, key, sg in (('Left', 'la', 1), ('Right', 'ra', -1)):
        fwd, out, elbow, wrist = k[key]
        def d(ang, o):
            a, b = math.radians(ang), math.radians(o)
            return (q @ B((sg * math.sin(b), math.sin(a) * math.cos(b), -math.cos(a) * math.cos(b)))).normalized()
        side = out * .3 - elbow * .12; side += (out - elbow * .6 - side) * ramp(out, 40, 85)    # tay dang ngang: cẳng tay theo cánh tay, không rũ
        up, fo, ha = d(fwd, out), d(fwd + elbow, side), d(fwd + elbow + wrist, side)
        par = q
        if S + 'Shoulder' in MAP: par = D[S + 'Shoulder'] = q.slerp(aim(q, S + 'Arm', S + 'ForeArm', up), .12)
        D[S + 'Arm'] = aim(par, S + 'Arm', S + 'ForeArm', up)
        D[S + 'ForeArm'] = aim(D[S + 'Arm'], S + 'ForeArm', S + 'Hand', fo)
        D[S + 'Hand'] = fo.rotation_difference(ha) @ D[S + 'ForeArm']
    pel, off, miss = D['Hips'], B(k['hip']), 0
    for S, a, p, t, y, sg in (('Left', 'lk', 'lp', 'lt', 'ly', 1), ('Right', 'rk', 'rp', 'rt', 'ry', -1)):
        h = head('Hips') + off + pel @ (head(S + 'UpLeg') - head('Hips'))
        L1 = (head(S + 'Leg') - head(S + 'UpLeg')).length; L2 = (head(S + 'Foot') - head(S + 'Leg')).length
        free = k['lf' if S == 'Left' else 'rf']
        v = B(k[a]) - h; dist = min(v.length, (L1 + L2) * .998); miss = max(miss, (v.length - dist) * (free[0] < .01)); v.normalize()
        yaw = rot(0, 0, (k['hipr'][2] + k[y]) / 2)      # gối nhìn giữa hướng hông và mũi chân
        pole = yaw @ B((.10 * sg, 1, .15)); pole = (pole - v * pole.dot(v)).normalized()
        c = max(-1, min(1, (L1**2 + dist**2 - L2**2) / (2 * L1 * dist)))
        knee = h + v * L1 * c + pole * L1 * math.sqrt(1 - c * c)
        D[S + 'UpLeg'] = aim(yaw.slerp(pel, .5), S + 'UpLeg', S + 'Leg', (knee - h).normalized())
        D[S + 'Leg'] = aim(D[S + 'UpLeg'], S + 'Leg', S + 'Foot', (h + v * dist - knee).normalized())
        D[S + 'Foot'] = rot(k[p], 0, k[y]); D[S + 'ToeBase'] = rot(k[p] - k[t], 0, k[y])
        if free[0] > .01:
            for c, q in zip(('UpLeg', 'Leg', 'Foot', 'ToeBase'), leg_free(pel, S, sg, free)): D[S + c] = D[S + c].slerp(q, min(1, free[0]))
    if max(k['lg'], k['rg'], k['lw'][0], k['rw'][0], k['hold']) > .01: reach_arms(k, D, off)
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

def bake(name, n, pose_at, loop, body_step=2, speed=0, linear=(), fist=None, grab=None):
    """`pose_at(f)` cho f = 0..n → action `name`, khung 1..n+1 (loop: khung n+1 trùng khung 1).
    Hông + chân ghi mọi khung (IK), thân trên mỗi `body_step` khung. `linear`: khung chân trụ miết đất đều."""
    if old := bpy.data.actions.get(name): bpy.data.actions.remove(old)
    ad = rig.animation_data or rig.animation_data_create()
    act = ad.action = bpy.data.actions.new(name)
    act.use_fake_user = True
    for pb in rig.pose.bones: pb.matrix_basis = Matrix()
    prev, worst = {}, (0, 0)
    for i in range(n + 1):
        D, off, miss = solve(pose_at(i % n if loop else i)); worst = max(worst, (miss, i + 1))
        for c in ORDER:
            if c not in LEGS and i % body_step and i != n: continue
            pb, r = rig.pose.bones[MAP[c]], REST[c][1]
            dp = D.get(PARENT[c]) or Quaternion()
            set_rotation(pb, (r.inverted() @ dp.inverted() @ D[c] @ r).normalized(), i + 1, prev)
            if c == 'Hips':
                pb.location = pb.bone.matrix_local.to_quaternion().inverted() @ (MW.inverted().to_3x3() @ off)
                pb.keyframe_insert('location', frame=i + 1, group=pb.name)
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
    # Dữ liệu cho bàn tay, nằm trong action để chạy lại được: tay bận (0-1 mỗi khung), khung ôm bóng, khung nắm đấm.
    K = [pose_at(i % n if loop else i) for i in range(n + 1)]
    for S, g in (('Left', 'lg'), ('Right', 'rg')): act['hold_' + S] = [float(min(1, max(k[g], k['hold']))) for k in K]
    if grab: act['grab'] = list(grab)
    if fist: act['fist'] = list(fist)
    apply_fluid_hands_and_fingers(rig, act)
    if worst[0] > .004: print(f'  ! {name}: chân với hụt {worst[0] * 100:.1f} cm ở khung {worst[1]}')
    return act

BALL_R = .11
PALM = (.09, BALL_R + .025)                                              # giữa lòng tay cách cổ tay, cách tâm bóng khi ôm

# ============ CORE: bàn tay, cổ tay, ngón tay ============
CASCADE = {'Index': (15, 20, 12), 'Middle': (24, 30, 18), 'Ring': (34, 40, 24), 'Pinky': (44, 48, 30), 'Thumb': (20, 15, 10)}
FIST = {**{f: (72, 88, 55) for f in ('Index', 'Middle', 'Ring', 'Pinky')}, 'Thumb': (30, 35, 40)}
SPREAD = {'Index': (6, 8, 6), 'Middle': (6, 9, 7), 'Ring': (7, 10, 8), 'Pinky': (8, 12, 9), 'Thumb': (-8, 4, 4)}   # xoè chữ W
RELEASE = {'Index': (4, 4, 2), 'Middle': (5, 5, 3), 'Ring': (7, 7, 4), 'Pinky': (9, 9, 5), 'Thumb': (4, 4, 4)}
FAN = {'Index': 1, 'Middle': .25, 'Ring': -.45, 'Pinky': -1, 'Thumb': 0}  # xoè ngón: phần của góc xoè, dương về phía ngón cái
finger_axis = lambda finger, sg: Vector((.35, 0, sg)).normalized() if finger == 'Thumb' else Vector((0, sg, 0))
def finger_turn(finger, joint, sg, bend, splay):
    """Góc của một đốt so với đốt trước, trục thế giới ở tư thế nghỉ (chữ T, lòng tay úp)."""
    q = Quaternion(finger_axis(finger, sg), math.radians(bend))
    return Quaternion((0, 0, 1), -sg * math.radians(splay * FAN[finger])) @ q if joint == 1 else q

def wrap_ball():
    """Góc từng đốt để ngón nằm sát mặt bóng khi lòng tay áp bóng như `grip` (tính một lần trên rig)."""
    out = {}
    for f in FINGER_ALT:
        if ('Left', f, 3) not in FINGERS: continue
        bone = [rig.data.bones[FINGERS['Left', f, j]] for j in (1, 2, 3)]; wrist = head('LeftHand'); c = wrist + Vector((PALM[0], 0, -PALM[1]))
        def clear(a):                                                    # khe hở nhỏ nhất giữa ngón và mặt bóng
            p, q, low = MW @ bone[0].head_local, Quaternion(), 9
            for j, b in enumerate(bone, 1):
                q = q @ finger_turn(f, j, 1, a * (1, 1.1, .7)[j - 1], 4); d = q @ (MW @ b.tail_local - MW @ b.head_local)
                low = min(low, (p + d * .5 - c).length, (p + d - c).length); p = p + d
            return low - BALL_R - .008
        a = max((a for a in range(0, 50) if clear(a) >= 0), default=0); out[f] = (a, a * 1.1, a * .7)
    return out
WRAP = wrap_ball()

def sample(action):
    """`at(khung)` → ({xương chuẩn: xoay thế giới so với tư thế nghỉ}, {(bên, ngón, đốt): góc so với đốt trước}, dịch hông)."""
    C = {(fc.data_path, fc.array_index): fc for fc in fcurves(action)}
    def local(name, f):
        pb = rig.pose.bones[name]; quat = pb.rotation_mode == 'QUATERNION'; path = f'pose.bones["{name}"].' + ('rotation_quaternion' if quat else 'rotation_euler')
        v = [C[path, i].evaluate(f) if (path, i) in C else float(quat and i == 0) for i in range(4 if quat else 3)]
        return Quaternion(v).normalized() if quat else Euler(v, pb.rotation_mode).to_quaternion()
    def at(f):
        D = {}
        for c in ORDER: r = REST[c][1]; D[c] = (D.get(PARENT[c]) or Quaternion()) @ r @ local(MAP[c], f) @ r.inverted()
        G = {}
        for k, name in FINGERS.items(): r = (R0 @ rig.data.bones[name].matrix_local.to_quaternion()).normalized(); G[k] = r @ local(name, f) @ r.inverted()
        path = f'pose.bones["{MAP["Hips"]}"].location'; loc = Vector([C[path, i].evaluate(f) if (path, i) in C else 0 for i in range(3)])
        return D, G, MW.to_3x3() @ (rig.data.bones[MAP['Hips']].matrix_local.to_quaternion() @ loc)
    return at

def apply_fluid_hands_and_fingers(armature, action, mode='auto', frame_offset=2):
    """Cổ tay trễ theo cẳng tay + ngón tay sống, ghi vào `action` (cẳng tay, bàn tay, 5 ngón). Chạy lại trên action đã xử lý thì bỏ qua.
    mode: 'auto' | 'idle' (chỉ nhịp thở) | 'power' (gồng cả clip). `frame_offset`: số khung cổ tay trễ hơn cẳng tay."""
    assert armature == rig, 'chạy lại script với armature này đang được chọn'
    if action.get('fluid_hands'): return
    (rig.animation_data or rig.animation_data_create()).action = action
    n, loop = round(action.curve_frame_range[1]) - 1, action.use_cyclic; at = sample(action); K = [at(f + 1)[0] for f in range(n + 1)]
    idx = (lambda f: f % n) if loop else (lambda f: max(0, min(n, f)))
    def smooth(v, times=1):
        for _ in range(times): v = [v[idx(f - 1)] * .25 + v[f] * .5 + v[idx(f + 1)] * .25 for f in range(n + 1)]
        return v
    grab, fist = action.get('grab'), action.get('fist'); prev = {}; chest = next(c for c in ('Spine2', 'Spine1', 'Spine') if c in MAP)
    mix = lambda a, b, t: {f: tuple(x + (y - x) * t for x, y in zip(a[f], b[f])) for f in a}
    for S, sg in (('Left', 1), ('Right', -1)):
        hold = list(action.get('hold_' + S) or [0] * (n + 1)); own = max(hold) > .9
        turn = []
        for f in range(n + 1):
            a, b = idx(f - 1), idx(f + 1); q = K[a][S + 'ForeArm'].inverted() @ K[b][S + 'ForeArm']; q = -q if q.w < 0 else q
            turn.append(Vector(q.to_exponential_map()) * math.degrees(1) / max(1, b - a if not loop else 2))
        turn = smooth(turn); palm = [v.y * sg for v in turn]; thumb = [-v.z * sg for v in turn]   # vung về phía lòng tay / phía ngón cái (độ mỗi khung)
        side = [(K[f][chest].inverted() @ K[f][S + 'Arm'] @ Vector((sg, 0, 0))).x * sg for f in range(n + 1)]
        opened = smooth([ramp(x, .55, .90) for x in side], 2)
        # Tay buông: lòng bàn tay nhìn vào người, ngón cái hướng trước (không úp ra sau).
        neutral = []
        for f in range(n + 1):
            q = K[f][S + 'Hand']; ax = q @ Vector((sg, 0, 0)); p = q @ Vector((0, 0, -1)); want = K[f][chest] @ B((-sg, -.25, 0)); want = want - ax * want.dot(ax)
            a = math.degrees(math.atan2(ax.dot(p.cross(want)), p.dot(want))) if want.length > .3 else 0
            neutral.append(max(-70, min(70, a)) * sg * ramp(want.length, .3, .7) * (1 - ramp(abs(a), 110, 160)) * (1 - opened[f]) * .8)
        neutral = smooth(neutral, 3)
        power = [1.0] * (n + 1) if mode == 'power' else smooth([ramp(v.length, 6, 18) * (1 - o) for v, o in zip(turn, opened)], 3)
        drag = lambda v, f: math.tanh(v[idx(f - frame_offset)] / 7) * (mode != 'idle')
        flex = smooth([-16 * drag([p + .6 * t for p, t in zip(palm, thumb)], f) - 4 - 8 * opened[f] for f in range(n + 1)])
        dev, twist = smooth([-8 * drag(thumb, f) for f in range(n + 1)]), smooth([12 * drag(thumb, f) for f in range(n + 1)])
        for f in range(n + 1):
            free = 1 - hold[f]; g = f % n if loop else f; fl = flex[g] * free; splay = 2 + 6 * opened[g]; bend = {}
            for i, (k, v) in enumerate(CASCADE.items()):
                breath = 4 * math.sin(TAU * g / n * max(1, round(n / 40)) + i * .9) * (1 - power[g])
                bend[k] = tuple(a * (1 - .55 * opened[g]) + (20 * power[g] + breath) * w * (.4 if k == 'Thumb' else 1) for a, w in zip(v, (1, 1, .6)))
            if own and grab and hold[grab[1] - (grab[1] == n)] < .5: bend = mix(bend, WRAP, ramp(hold[f], .2, 1))   # tay này nhả bóng sớm
            elif own and grab:
                f0, f1 = grab
                if f0 and f < f0 + 2: bend = mix(mix(bend, SPREAD, ramp(f, f0 - 8, f0 - 5)), WRAP, ramp(f, f0 - 1, f0 + 2)); splay += (10 - splay) * ramp(f, f0 - 8, f0 - 5)
                elif f <= f1: bend, splay = WRAP, 10 - 6 * ramp(f, f0, f0 + 4) if f0 else 4
                if f0: fl -= 6 * ramp(f, f0 - 1, f0 + 1) * (1 - ramp(f, f0 + 2, f0 + 6))    # cổ tay nhún hấp thụ lực
                if f1 < n and f > f1 - 2:                                 # buông bóng: vẩy cổ tay, búng đầu ngón
                    if f > f1: bend, splay = mix(mix(WRAP, RELEASE, ramp(f, f1, f1 + 2)), bend, ramp(f, f1 + 5, f1 + 12)), 6
                    snap = ramp(f, f1 - 2, f1 + 2) * (1 - ramp(f, f1 + 4, f1 + 11)); fl = fl * (1 - snap) + 35 * snap
            if fist: bend = mix(bend, FIST, ramp(f, fist[0], fist[0] + 4) * (1 - ramp(f, fist[1] - 4, fist[1])))
            r = math.radians; fore, hand = K[g][S + 'ForeArm'], K[g][S + 'Hand']; turn_in = neutral[g] * free / 2; tw = Quaternion((1, 0, 0), r(twist[g] * free + turn_in))
            new_fore = fore @ tw
            new_hand = new_fore @ (fore.inverted() @ hand) @ Quaternion((1, 0, 0), r(turn_in)) @ Quaternion((0, 0, 1), -sg * r(dev[g] * free)) @ Quaternion((0, sg, 0), r(fl))
            for c, q, par in (('ForeArm', new_fore, K[g][S + 'Arm']), ('Hand', new_hand, new_fore)):
                R = REST[S + c][1]; set_rotation(rig.pose.bones[MAP[S + c]], (R.inverted() @ par.inverted() @ q @ R).normalized(), f + 1, prev)
            if f % 2 and f != n: continue
            for (side_, k, j), name in FINGERS.items():
                if side_ != S: continue
                R = (R0 @ rig.data.bones[name].matrix_local.to_quaternion()).normalized()
                set_rotation(rig.pose.bones[name], (R.inverted() @ finger_turn(k, j, sg, bend[k][j - 1], splay) @ R).normalized(), f + 1, prev)
    mine = [f'"{m}"' for m in (*FINGERS.values(), *(MAP[S + c] for S in SIDES for c in ('ForeArm', 'Hand')))]
    for fc in fcurves(action):
        if not any(m in fc.data_path for m in mine): continue
        for kp in fc.keyframe_points: kp.interpolation = 'BEZIER'; kp.handle_left_type = kp.handle_right_type = 'AUTO_CLAMPED'
        if loop and not fc.modifiers: fc.modifiers.new('CYCLES')
        fc.update()
    action['fluid_hands'] = True

def apply_to_all_actions():
    """Nâng cấp bàn tay cho mọi action tự dựng trong file (đã xử lý thì bỏ qua; clip quay người thật giữ nguyên tay gốc)."""
    for a in list(bpy.data.actions):
        if 'speed' in a and any(MAP['LeftHand'] in fc.data_path for fc in fcurves(a)): apply_fluid_hands_and_fingers(rig, a)

def verify_hands(act, limit=65):
    """Cổ tay không gãy (góc cẳng tay - bàn tay) và ngón có chuyển động."""
    at = sample(act); X = Vector((1, 0, 0)); worst = (0, 0, ''); lo, hi = 999, -999
    for f in range(1, int(act.frame_end) + 1):
        D, G, _ = at(f)
        for S in SIDES:
            worst = max(worst, (math.degrees((D[S + 'ForeArm'] @ X).angle(D[S + 'Hand'] @ X)), f, S)); a = math.degrees(G[S, 'Middle', 2].angle); lo, hi = min(lo, a), max(hi, a)
    ok = worst[0] <= limit and hi - lo > 2
    print(f"  cổ tay gập nhiều nhất {worst[0]:.0f}° (khung {worst[1]} {worst[2]}), ngón giữa {lo:.0f}-{hi:.0f}°{'' if ok else '   <-- TAY CỨNG / GÃY CỔ TAY'}")
    return ok

def ball_ctrl():
    """`Ball_Ctrl` + quả bóng con để xem (có thì dùng lại)."""
    ball = bpy.data.objects.get('Ball_Ctrl')
    if not ball:
        ball = bpy.data.objects.new('Ball_Ctrl', None); ball.empty_display_size = BALL_R
        bpy.context.scene.collection.objects.link(ball)
    if not bpy.data.objects.get('SoccerBall'):
        import bmesh
        bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=1, radius=BALL_R)
        spots = [v.co.normalized() for v in bm.verts]; bm.free()
        bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=4, radius=BALL_R)
        for f in bm.faces: f.smooth = True; f.material_index = int(max(f.calc_center_median().normalized().dot(c) for c in spots) > .94)
        me = bpy.data.meshes.new('SoccerBall'); bm.to_mesh(me); bm.free()
        for n, c in (('ball_white', (.9, .9, .9, 1)), ('ball_dark', (.05, .05, .06, 1))):
            m = bpy.data.materials.get(n) or bpy.data.materials.new(n); m.diffuse_color = c; me.materials.append(m)
        o = bpy.data.objects.new('SoccerBall', me); o.parent = ball; bpy.context.scene.collection.objects.link(o)
    ball.rotation_mode = 'QUATERNION'
    return ball

def key_ball(name, n, ball_at, loop=False, speed=0, spin=None):
    """`ball_at(f)` → (trái, trước, lên), f = 0..n → action `<name>_Ball`, bóng lăn theo quãng đường thật;
    `spin`: (từ khung, trục, độ mỗi khung) khi bóng bay xoáy."""
    ball = ball_ctrl(); name += '_Ball'
    if old := bpy.data.actions.get(name): bpy.data.actions.remove(old)
    ad = ball.animation_data or ball.animation_data_create()
    act = ad.action = bpy.data.actions.new(name); act.use_fake_user = True
    P = [B(ball_at(f % n if loop else f)) for f in range(n + 1)]; step = Vector((0, -speed / FPS, 0))
    turn, k = Quaternion(), 1
    if loop and speed:                                                   # làm tròn số vòng lăn để nối khít
        a = speed / FPS * n / BALL_R; k = max(1, round(a / math.tau)) * math.tau / a
    for f, p in enumerate(P):
        if f:
            d = p - P[f - 1] + step
            if loop: d.x = 0
            if spin and f > spin[0]: turn = Quaternion(B(spin[1]).normalized(), math.radians(spin[2])) @ turn
            else: turn = Quaternion(Vector((0, 0, 1)).cross(d), d.length / BALL_R * k) @ turn if d.length > 1e-6 else turn
        if f and ball.rotation_quaternion.dot(turn) < 0: turn = -turn
        ball.location, ball.rotation_quaternion = p, turn
        for path in ('location', 'rotation_quaternion'): ball.keyframe_insert(path, frame=f + 1)
    for fc in fcurves(act):
        for kp in fc.keyframe_points: kp.interpolation = 'BEZIER'; kp.handle_left_type = kp.handle_right_type = 'AUTO_CLAMPED'
        if loop: fc.modifiers.new('CYCLES')
        fc.update()
    act.use_frame_range = True; act.frame_start, act.frame_end = 1, n + 1; act.use_cyclic = loop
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

def table(keys, ends=0):
    """Bảng tư thế [(khung, pose)] → pose_at(f), nội suy từng thành phần. `ends`: vận tốc hai đầu (None: giữ đà)."""
    def at(f):
        out = {}
        for c, v in STAND.items():
            if isinstance(v, tuple): out[c] = tuple(spline([(k, p[c][i]) for k, p in keys], f, ends, ends) for i in range(len(v)))
            else: out[c] = spline([(k, p[c]) for k, p in keys], f, ends, ends)
        return out
    return at

# ============ NHÓM 1: DI CHUYỂN ============

def gait(n, stance, front, back, pitch, swing, width=.10, direction=(0, 1), hip_z=-.03, bounce=.02, high_mid=False,
         lean=(3, 4), yaw=5, counter=9, roll=3, shift=.015, arm=(0, 20, 12, 25, 10), head_yaw=0, toe_out=5, legs_phase=(0, .5), swing_right=None):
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
        s = (ph - stance) / (1 - stance); sw = swing_right if swing_right and side == 'Right' else swing
        (d0, a0, p0), (d1, a1, p1) = planted(1), planted(0)
        vs = -v * (1 - stance) * n / FPS                                   # nối vận tốc với pha trụ
        d = spline([(0, d0)] + [(k[0], k[1]) for k in sw] + [(1, d1)], s, vs * .6, vs * .6)
        z = spline([(0, a0[2])] + [(k[0], k[2]) for k in sw] + [(1, a1[2])], s)
        p = spline([(0, p0)] + [(k[0], k[3]) for k in sw] + [(1, p1)], s)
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

# lk/rk trong bảng `footwork` là khớp ngón (trái, trước, nhấc); đổi sang cổ chân SAU nội suy để mũi trụ đứng yên khi xoay.
def fl(x, y, p, yaw, up=0): return dict(lk=(x, y, up), lp=p, lt=0 if up else max(0, p), ly=yaw)
def fr(x, y, p, yaw, up=0): return dict(rk=(x, y, up), rp=p, rt=0 if up else max(0, p), ry=yaw)

def footwork(keys, ends=None):
    """Bảng tư thế có chân đặt theo mũi chân → (pose_at, {(chân, khung) đang trụ})."""
    at = table(keys, ends)
    def ankles(f):
        k = at(f)
        for S, a, p, y in (('Left', 'lk', 'lp', 'ly'), ('Right', 'rk', 'rp', 'ry')):
            q = ankle_from_ball(S, k[a], k[p], k[y]); k[a] = (q[0], q[1], q[2] + k[a][2])
        return k
    planted = {(S, f) for S, a in (('Left', 'lk'), ('Right', 'rk')) for (f0, p), (f1, q) in zip(keys, keys[1:])
               if p[a] == q[a] and p[a][2] == 0 for f in range(math.ceil(f0), int(f1))}
    return ankles, planted

def mirror(keys):
    flip = lambda v: (v[0], -v[1], -v[2])
    side = lambda v: (-v[0], v[1], v[2])
    return [(f, dict(hip=side(p['hip']), hipr=flip(p['hipr']), spine=flip(p['spine']), headr=flip(p['headr']), la=p['ra'], ra=p['la'],
                     lk=side(p['rk']), rk=side(p['lk']), lp=p['rp'], rp=p['lp'], lt=p['rt'], rt=p['lt'], ly=-p['ry'], ry=-p['ly'],
                     tw=-p['tw'], lf=p['rf'], rf=p['lf'], lg=p['rg'], rg=p['lg'], gp=side(p['gp']), lie=p['lie'], hold=p['hold'],
                     lw=(p['rw'][0], *side(p['rw'][1:])), rw=(p['lw'][0], *side(p['lw'][1:])))) for f, p in keys]

def pivot():
    """Phanh gấp rồi quay trái 180°: chân phải cắm phía trước, trụ xoay tại chỗ, đạp ngược lại."""
    return footwork([
        (0, pose(hip=(0, -.36, -.05), hipr=(8, 0, 8), spine=(10, 0, -14), headr=(-12, 0, 5), la=(28, 12, 90, 0), ra=(-40, 12, 80, 0),
                 **fl(.08, -.66, 40, 0), **fr(-.09, .08, -5, 0, .20))),
        (4, pose(hip=(0, -.08, -.09), hipr=(-6, 0, 0), spine=(-4, 0, 0), headr=(4, 0, 0), la=(30, 45, 55, 0), ra=(10, 50, 50, 0),
                 **fl(.12, -.30, 40, 0, .10), **fr(-.13, .46, -18, 10))),
        (7, pose(hip=(0, .06, -.18), hipr=(-4, 3, 15), spine=(4, 0, 6), headr=(0, 0, 14), la=(18, 62, 45, 0), ra=(24, 60, 45, 0),
                 **fl(.20, .02, 5, 20), **fr(-.13, .46, 0, 35))),
        (11, pose(hip=(-.01, .12, -.18), hipr=(6, 8, 65), spine=(10, 0, 22), headr=(-6, 0, 28), la=(-20, 66, 50, 0), ra=(48, 50, 55, 0),
                  **fl(.20, .02, 22, 70), **fr(-.13, .46, 8, 75))),
        (14, pose(hip=(-.02, .10, -.17), hipr=(10, 6, 120), spine=(12, 0, 20), headr=(-10, 0, 22), la=(-30, 50, 65, 0), ra=(42, 40, 70, 0),
                  **fl(.10, -.19, 25, 135, .12), **fr(-.13, .46, 14, 125))),
        (17, pose(hip=(-.02, .05, -.155), hipr=(14, 2, 172), spine=(14, 0, 6), headr=(-14, 0, 4), la=(-34, 25, 85, 0), ra=(32, 25, 80, 0),
                  **fl(-.10, -.34, 0, 180), **fr(-.13, .46, 30, 168))),
        (21, pose(hip=(0, -.16, -.10), hipr=(16, 0, 186), spine=(16, 0, -12), headr=(-18, 0, 6), la=(-42, 14, 88, 0), ra=(38, 14, 92, 0),
                  **fl(-.10, -.34, 0, 180), **fr(.04, .20, 62, 180, .17))),
        (24, pose(hip=(0, -.36, -.06), hipr=(16, 0, 180), spine=(16, 0, 0), headr=(-20, 0, 0), la=(-5, 12, 90, 0), ra=(0, 12, 90, 0),
                  **fl(-.10, -.34, 14, 180), **fr(.08, -.40, 35, 180, .27))),
        (27, pose(hip=(0, -.57, -.07), hipr=(14, 0, 172), spine=(15, 0, 16), headr=(-20, 0, -8), la=(38, 12, 95, 0), ra=(-44, 12, 85, 0),
                  **fl(-.10, -.34, 42, 180), **fr(.08, -1.02, 5, 180, .25))),
    ])

LOCOMOTION = {
    '02_Walk_Tactical': (36, WALK), '03_Jog_Positioning': (24, JOG), '04_Sprint_FullSpeed': (16, SPRINT),
    '05_Backpedal_Defense': (22, BACK), '06_SideShuffle_Left': (20, shuffle(1)), '07_SideShuffle_Right': (20, shuffle(-1)),
}

def build_locomotion():
    out = [bake('01_Idle_Match_Ready', 60, idle, True, body_step=4)]
    for name, (n, (at, v, linear)) in LOCOMOTION.items(): out.append(bake(name, n, at, True, speed=v, linear=linear))
    at, planted = pivot(); out.append(bake('08_HardStop_Pivot180', 27, at, False, linear=planted))
    return out

# ============ NHÓM 2: RÊ BÓNG & KỸ THUẬT ============
def toe_joint(k, S):
    """Khớp ngón (trái, trước, nhấc) và hướng mũi chân của tư thế `k`."""
    a, p, y = ('lk', 'lp', 'ly') if S == 'Left' else ('rk', 'rp', 'ry')
    v = B(k[a]) - rot(k[p], 0, k[y]) @ ANKLE[S]
    return Vector((v.x, -v.y, v.z - BALL_Z)), k[y]

def chest(k):
    """Tâm bóng khi tựa trước ngực."""
    D, off, _ = solve(k); p = head('Hips') + off; chain = [c for c in ('Hips', 'Spine', 'Spine1', 'Spine2') if c in MAP]
    for a, b in zip(chain, chain[1:]): p = p + D[a] @ (head(b) - head(a))
    p = p + D[chain[-1]] @ B((0, .175 + BALL_R, .03))
    return Vector((p.x, -p.y, p.z))

def ball_track(at, keys):
    """Quỹ đạo bóng: [(khung, chỗ)], chỗ = (trái, trước, lên) | ('Left'/'Right', (trái, trước) theo bàn chân[, cao]) | 'chest'.
    Hai mốc liền cùng dính một chỗ: bóng đi theo chỗ đó. Còn lại: bóng thấp lăn chậm dần, bóng cao rơi tự do."""
    def place(w, f):
        if w == 'chest': return chest(at(f))
        if isinstance(w[0], str):
            j, yaw = toe_joint(at(f), w[0]); q = rot(0, 0, yaw) @ B((*w[1], 0))
            return Vector((j.x + q.x, j.y - q.y, j.z + w[2] if len(w) > 2 else BALL_R))
        return Vector(w)
    glued = lambda w: w == 'chest' or isinstance(w[0], str)
    def ball(f):
        i = max(j for j in range(len(keys) - 1) if keys[j][0] <= f); (f0, w0), (f1, w1) = keys[i], keys[i + 1]
        if glued(w0) and w0 == w1: return place(w0, f)
        t = (f - f0) / (f1 - f0); a, b = place(w0, f0), place(w1, f1)
        air = max(a.z, b.z) > BALL_R + .02
        p = a.lerp(b, t if air else t * (1.3 - .3 * t))
        if air: p.z += .5 * 9.81 * t * (1 - t) * ((f1 - f0) / FPS) ** 2
        return p
    return ball

def dribble(at, n, touches, out, side=.07):
    """Bóng trong clip lặp: mỗi lần chạm [(khung, chân)] đẩy bóng vọt lên trước `out` m rồi người đuổi kịp."""
    def spot(f, S):
        j, _ = toe_joint(at(f), S); return Vector((side if S == 'Left' else -side, j.y + BALL_R + .026, BALL_R))
    def ball(f):
        past = [(f - t) % n for t, _ in touches]; i = past.index(min(past)); (f0, S0), (f1, S1) = touches[i], touches[(i + 1) % len(touches)]
        t = past[i] / ((f1 - f0) % n or n); a, b = spot(f0, S0), spot(f1, S1)
        p = a.lerp(b, t); p.y += out * 4 * t * (1 - t); return p
    return ball

def look(at, pitch):
    """Đầu cúi `pitch(f)` độ so với phương ngang, bất kể thân đổ bao nhiêu."""
    def f2(f):
        k = at(f); k['headr'] = (pitch(f) - k['hipr'][0] - k['spine'][0], *k['headr'][1:]); return k
    return f2

def slow_dribble():
    at, v, lin = gait(24, .58, .28, -.25, [(0, -6), (.2, 0), (.6, 6), (.85, 22), (1, 40)],
                      [(.3, -.27, .24, 45), (.6, -.02, .16, 18), (.82, .13, .115, 4)],
                      width=.10, hip_z=-.085, bounce=.02, high_mid=True, lean=(8, 9), yaw=7, counter=7, roll=4, shift=.02,
                      arm=(0, 16, 24, 50, 8), toe_out=12)
    at = look(at, lambda f: 33 + 3 * math.cos(2 * TAU * f / 24))
    return 24, at, v, lin, dribble(at, 24, [(10, 'Right'), (22, 'Left')], .10), {('Right', 10), ('Left', 22)}

def speed_knock():
    n, st = 16, .22; ph = st + (1 - st) * .86                             # chân phải chạm bóng ở khung 4
    o = (ph - 3 / n) % 1
    sw = [(.18, -.56, .45, 78), (.38, -.27, .50, 62), (.58, .12, .42, 28), (.78, .43, .30, 4)]
    at, v, lin = gait(n, st, .42, -.40, [(0, 6), (.25, 2), (.55, 10), (1, 50)], sw,
                      width=.06, hip_z=-.06, bounce=.028, lean=(10, 12), yaw=10, counter=10, roll=4, shift=.005,
                      arm=(-8, 48, 14, 88, 12), toe_out=-4, legs_phase=((o + .5) % 1, o),
                      swing_right=[*sw[:2], (.58, .10, .36, 34), (.86, .36, .20, 35)])
    at = look(at, lambda f: 12 + 14 * math.cos(TAU * (f - 3) / n))        # cúi nhìn lúc chạm, ngẩng lên khi bóng đi
    return n, at, v, lin, dribble(at, n, [(3, 'Right')], .45, side=.05), {('Right', 3)}

RUN = pose(hip=(0, 0, -.05), hipr=(9, 0, 7), spine=(10, 0, -14), headr=(2, 0, 6), la=(-34, 16, 80, 0), ra=(26, 16, 88, 0),
           **fr(-.09, -.28, 38, 0), **fl(.10, .42, -4, 0, .16))           # đang chạy: chân phải đạp, chân trái đưa tới

def trick(n, keys, ball, contacts):
    at, planted = footwork(keys)
    return n, at, 0, planted, ball_track(at, ball), contacts

CUT_LEFT = [
    (0, RUN),
    (4, pose(hip=(0, .40, -.09), hipr=(6, 2, 0), spine=(8, 2, 0), headr=(12, 0, 0), la=(-10, 40, 60, 0), ra=(5, 40, 60, 0),
             **fl(.25, .72, -10, 10), **fr(-.12, -.02, 55, 0, .16))),
    (7, pose(hip=(.03, .58, -.15), hipr=(6, 9, 4), spine=(10, 6, -8), headr=(14, -6, 4), la=(-16, 62, 45, 0), ra=(16, 58, 45, 0),
             **fl(.25, .72, 0, 18), **fr(-.24, .66, 14, 0, .08))),
    (9, pose(hip=(.06, .64, -.17), hipr=(8, 12, 14), spine=(12, 6, -10), headr=(14, -8, 8), la=(-26, 66, 45, 0), ra=(28, 60, 45, 0),
             **fl(.25, .72, 4, 28), **fr(-.19, .97, -4, 8, .03))),
    (12, pose(hip=(.12, .68, -.16), hipr=(10, 12, 45), spine=(12, 4, -4), headr=(10, -6, 18), la=(-30, 60, 55, 0), ra=(36, 50, 55, 0),
              **fl(.25, .72, 14, 50), **fr(.08, 1.00, 0, 45, .04))),
    (16, pose(hip=(.32, .78, -.12), hipr=(14, 6, 84), spine=(14, 0, 6), headr=(2, 0, 4), la=(-10, 30, 80, 0), ra=(8, 30, 80, 0),
              **fl(.25, .72, 38, 75), **fr(.46, .88, -2, 86))),
    (20, pose(hip=(.55, .80, -.09), hipr=(15, 0, 90), spine=(15, 0, 10), headr=(-6, 0, 0), la=(20, 16, 90, 0), ra=(-26, 16, 85, 0),
              **fl(.40, .68, 55, 90, .26), **fr(.46, .88, 0, 90))),
    (25, pose(hip=(.82, .81, -.055), hipr=(14, 0, 82), spine=(14, 0, -6), headr=(-10, 0, 4), la=(-36, 14, 85, 0), ra=(36, 14, 92, 0),
              **fl(1.14, .73, 0, 90, .24), **fr(.46, .88, 42, 90))),
]
def cut(side):
    c = [(0, (-.05, .82, BALL_R)), (8, 'in'), (12, 'in'), (25, (1.85, 1.00, BALL_R))]
    foot, x = ('Right', 1) if side == 'Left' else ('Left', -1)
    c = [(f, (foot, (.155 * x, .0)) if w == 'in' else (w[0] * x, w[1], w[2])) for f, w in c]
    return trick(25, CUT_LEFT if side == 'Left' else mirror(CUT_LEFT), c, {(foot, f) for f in range(8, 13)})

HOOK = [
    (0, RUN),
    (4, pose(hip=(.01, .40, -.08), hipr=(2, 2, -12), spine=(6, 0, 14), headr=(20, 0, 0), la=(40, 50, 40, 0), ra=(-22, 36, 45, 0),
             **fl(.17, .64, -8, 5), **fr(-.13, -.02, 68, 0, .28))),
    (7, pose(hip=(.02, .54, -.12), hipr=(4, 0, 0), spine=(10, -2, 4), headr=(20, 0, 0), la=(20, 58, 40, 0), ra=(-20, 50, 45, 0),
             **fl(.17, .64, 0, 5), **fr(-.07, .56, 34, 12, .07))),
    (10, pose(hip=(-.02, .62, -.15), hipr=(8, -10, 4), spine=(12, -6, -10), headr=(16, 4, -8), la=(10, 60, 45, 0), ra=(-6, 60, 45, 0),
              **fl(.17, .64, 4, 0), **fr(-.03, .93, 12, 32, .03))),
    (13, pose(hip=(-.10, .68, -.14), hipr=(10, -12, -20), spine=(12, -4, -16), headr=(10, 4, -14), la=(20, 50, 55, 0), ra=(-20, 55, 50, 0),
              **fl(.17, .64, 26, -12), **fr(-.32, .97, 6, 10, .04))),
    (16, pose(hip=(-.30, .76, -.12), hipr=(14, -6, -56), spine=(14, 0, -10), headr=(0, 0, -6), la=(24, 28, 80, 0), ra=(-26, 28, 80, 0),
              **fl(.10, .68, 60, -50, .10), **fr(-.62, .70, -2, -70))),
    (19, pose(hip=(-.56, .80, -.09), hipr=(15, 0, -78), spine=(15, 0, -4), headr=(-6, 0, 0), la=(-4, 16, 88, 0), ra=(0, 16, 88, 0),
              **fl(-.38, .92, 58, -78, .27), **fr(-.62, .70, 0, -75))),
    (23, pose(hip=(-.90, .82, -.055), hipr=(14, 0, -72), spine=(14, 0, 10), headr=(-10, 0, -4), la=(-38, 14, 85, 0), ra=(36, 14, 92, 0),
              **fl(-1.22, .94, 0, -78, .24), **fr(-.62, .70, 40, -75))),
]
def outside_hook():
    w = ('Right', (-.155, .03))
    return trick(23, HOOK, [(0, (-.12, .80, BALL_R)), (10, w), (13, w), (23, (-1.52, 1.10, BALL_R))], {('Right', f) for f in range(10, 14)})

CRUYFF = [
    (0, RUN),
    (4, pose(hip=(.02, .34, -.08), hipr=(0, 2, -14), spine=(4, 0, 16), headr=(20, 0, 0), la=(46, 50, 35, 0), ra=(-24, 36, 40, 0),
             **fl(.235, .60, -6, 5), **fr(-.13, -.06, 70, 0, .30))),
    (8, pose(hip=(.04, .52, -.11), hipr=(4, 2, 6), spine=(10, 0, -2), headr=(22, 0, 0), la=(10, 60, 40, 0), ra=(4, 50, 45, 0),
             **fl(.235, .60, 0, 10), **fr(-.21, .80, 24, 25, .19))),
    (11, pose(hip=(.05, .58, -.15), hipr=(8, 4, 26), spine=(14, 0, 0), headr=(20, 0, 6), la=(-10, 62, 45, 0), ra=(24, 56, 45, 0),
              **fl(.235, .60, 4, 25), **fr(-.07, 1.00, 16, 80, .03))),
    (14, pose(hip=(.08, .57, -.17), hipr=(12, 4, 44), spine=(16, 0, 12), headr=(18, 0, 14), la=(-24, 60, 50, 0), ra=(30, 56, 50, 0),
              **fl(.235, .60, 12, 58), **fr(-.12, .80, 14, 84, .03))),
    (17, pose(hip=(.14, .56, -.16), hipr=(14, 2, 98), spine=(16, 0, 18), headr=(14, 0, 20), la=(-26, 50, 60, 0), ra=(26, 50, 60, 0),
              **fl(.235, .60, 20, 105), **fr(.04, .90, 24, 112, .09))),
    (19, pose(hip=(.21, .50, -.14), hipr=(15, 0, 138), spine=(16, 0, 14), headr=(8, 0, 12), la=(-14, 38, 72, 0), ra=(12, 38, 70, 0),
              **fl(.235, .60, 28, 140), **fr(.34, .80, 22, 148, .11))),
    (22, pose(hip=(.29, .36, -.11), hipr=(16, 0, 172), spine=(15, 0, 6), headr=(0, 0, 4), la=(6, 24, 85, 0), ra=(-8, 24, 82, 0),
              **fl(.235, .60, 46, 168), **fr(.42, .36, -2, 180))),
    (25, pose(hip=(.31, .20, -.08), hipr=(16, 0, 184), spine=(15, 0, -4), headr=(-6, 0, 0), la=(26, 14, 90, 0), ra=(-30, 14, 86, 0),
              **fl(.21, .34, 60, 180, .27), **fr(.42, .36, 6, 180))),
    (29, pose(hip=(.32, -.01, -.055), hipr=(14, 0, 174), spine=(14, 0, 14), headr=(-10, 0, -6), la=(-36, 14, 85, 0), ra=(36, 14, 92, 0),
              **fl(.22, -.34, 0, 180, .24), **fr(.42, .36, 42, 180))),
]
def cruyff():
    w = ('Right', (.155, .0))
    return trick(29, CRUYFF, [(0, (-.06, .78, BALL_R)), (11, w), (14, w), (29, (.22, -.80, BALL_R))], {('Right', f) for f in range(11, 15)})

STEPOVER = [
    (0, RUN),
    (4, pose(hip=(.03, .32, -.09), hipr=(8, 3, 4), spine=(12, 0, -4), headr=(18, 0, 0), la=(10, 34, 60, 0), ra=(-10, 34, 60, 0),
             **fl(.20, .50, -4, 5), **fr(-.02, .34, 34, 5, .22))),
    (6, pose(hip=(.04, .42, -.09), hipr=(6, 4, 10), spine=(12, 0, -10), headr=(20, 0, 0), la=(-6, 48, 50, 0), ra=(14, 46, 50, 0),
             **fl(.20, .50, 0, 5), **fr(.06, .84, 12, 12, .29))),
    (8, pose(hip=(-.02, .48, -.12), hipr=(8, -6, -2), spine=(12, -8, -12), headr=(16, 6, 0), la=(6, 56, 45, 0), ra=(4, 58, 45, 0),
             **fl(.20, .50, 4, 2), **fr(-.22, .98, 4, -5, .20))),
    (10, pose(hip=(-.12, .54, -.16), hipr=(10, -10, -12), spine=(12, -12, -14), headr=(12, 10, 4), la=(22, 58, 45, 0), ra=(-14, 60, 45, 0),
              **fl(.20, .50, 14, 0), **fr(-.42, .80, 0, -18))),
    (13, pose(hip=(-.13, .62, -.16), hipr=(10, -4, -4), spine=(12, -4, -4), headr=(16, 4, 6), la=(6, 56, 50, 0), ra=(4, 54, 50, 0),
              **fl(-.10, .60, 34, -12, .08), **fr(-.42, .80, 2, -18))),
    (15, pose(hip=(-.08, .68, -.15), hipr=(10, 4, 8), spine=(12, 4, 2), headr=(16, 0, 6), la=(-8, 54, 50, 0), ra=(14, 50, 50, 0),
              **fl(-.17, .92, 14, -22, .03), **fr(-.42, .80, 8, -14))),
    (18, pose(hip=(.06, .78, -.13), hipr=(12, 9, 24), spine=(13, 4, 8), headr=(10, -4, 8), la=(-20, 44, 60, 0), ra=(24, 40, 60, 0),
              **fl(.12, 1.02, 6, 4, .04), **fr(-.42, .80, 36, 5))),
    (21, pose(hip=(.24, .92, -.11), hipr=(15, 4, 42), spine=(15, 0, 6), headr=(-2, 0, 2), la=(-22, 24, 84, 0), ra=(20, 24, 84, 0),
              **fl(.45, 1.10, -2, 44), **fr(-.22, .84, 62, 35, .14))),
    (24, pose(hip=(.44, 1.12, -.08), hipr=(15, 0, 48), spine=(15, 0, -4), headr=(-6, 0, 0), la=(4, 14, 90, 0), ra=(-4, 14, 90, 0),
              **fl(.45, 1.10, 2, 45), **fr(.24, 1.08, 56, 45, .27))),
    (27, pose(hip=(.66, 1.34, -.055), hipr=(14, 0, 54), spine=(14, 0, -16), headr=(-10, 0, 6), la=(34, 14, 92, 0), ra=(-38, 14, 85, 0),
              **fl(.45, 1.10, 40, 45), **fr(.82, 1.66, 0, 45, .24))),
]
def step_over():
    w = ('Left', (.155, .03))
    return trick(27, STEPOVER, [(0, (0, .76, BALL_R)), (15, w), (18, w), (27, (1.06, 1.82, BALL_R))], {('Left', f) for f in range(15, 19)})

SOLE = 2 * BALL_R - .005                                                  # gầm giày đặt trên đỉnh bóng
ROULETTE = [
    (0, pose(RUN, **fl(.15, .36, -4, 0, .05))),
    (3, pose(hip=(.03, .22, -.09), hipr=(6, 2, 0), spine=(10, 0, 2), headr=(20, 0, 0), la=(8, 40, 55, 0), ra=(-14, 40, 55, 0),
             **fl(.18, .40, 0, 8), **fr(-.08, .34, 18, 0, .30))),
    (6, pose(hip=(.05, .34, -.11), hipr=(4, 4, 14), spine=(10, 0, 4), headr=(22, 0, 4), la=(-10, 60, 45, 0), ra=(16, 58, 45, 0),
             **fl(.18, .40, 2, 25), **fr(-.05, .70, 2, 10, SOLE))),
    (9, pose(hip=(.06, .42, -.12), hipr=(6, 4, 74), spine=(12, 0, 14), headr=(18, 0, 14), la=(-24, 62, 50, 0), ra=(26, 58, 50, 0),
             **fl(.18, .40, 14, 78), **fr(-.05, .48, 4, 60, SOLE))),
    (10.5, pose(hip=(.05, .51, -.125), hipr=(7, 2, 110), spine=(12, 0, 15), headr=(15, 0, 17), la=(-24, 60, 50, 0), ra=(24, 60, 50, 0),
                **fl(.18, .40, 24, 105), **fr(.09, .72, 6, 115, .20))),
    (12, pose(hip=(.04, .60, -.13), hipr=(8, 0, 146), spine=(12, 0, 16), headr=(12, 0, 20), la=(-20, 58, 50, 0), ra=(20, 60, 50, 0),
              **fl(.18, .40, 34, 130), **fr(.18, .86, 4, 160))),
    (13.5, pose(hip=(.03, .67, -.13), hipr=(8, -2, 180), spine=(12, 0, 16), headr=(13, 0, 21), la=(-5, 58, 50, 0), ra=(3, 61, 50, 0),
                **fl(0, .42, 20, 168, SOLE + .06), **fr(.18, .86, 8, 188))),
    (15, pose(hip=(.02, .74, -.13), hipr=(8, -4, 214), spine=(12, 0, 16), headr=(14, 0, 22), la=(10, 58, 50, 0), ra=(-14, 62, 50, 0),
              **fl(-.22, .56, 4, 205, SOLE), **fr(.18, .86, 12, 215))),
    (19, pose(hip=(-.02, .92, -.12), hipr=(8, -4, 288), spine=(12, 0, 14), headr=(12, 0, 16), la=(16, 50, 55, 0), ra=(-22, 54, 55, 0),
              **fl(-.22, 1.06, 4, 285, SOLE), **fr(.18, .86, 24, 285))),
    (23, pose(hip=(.06, 1.10, -.11), hipr=(13, 0, 344), spine=(14, 0, 8), headr=(2, 0, 6), la=(-8, 28, 80, 0), ra=(6, 28, 80, 0),
              **fl(.21, 1.27, -2, 352), **fr(.18, .86, 46, 335))),
    (27, pose(hip=(.11, 1.38, -.08), hipr=(15, 0, 364), spine=(15, 0, -4), headr=(-6, 0, 0), la=(16, 14, 90, 0), ra=(-20, 14, 86, 0),
              **fl(.21, 1.27, 2, 360), **fr(.03, 1.16, 58, 360, .27))),
    (30, pose(hip=(.11, 1.60, -.055), hipr=(14, 0, 368), spine=(14, 0, -16), headr=(-10, 0, 6), la=(36, 14, 92, 0), ra=(-38, 14, 85, 0),
              **fl(.21, 1.27, 38, 360), **fr(.02, 1.96, 0, 360, .20))),
    (33, pose(hip=(.11, 1.88, -.06), hipr=(14, 0, 364), spine=(14, 0, -10), headr=(-10, 0, 4), la=(24, 14, 90, 0), ra=(-28, 14, 85, 0),
              **fl(.20, 1.44, 66, 360, .24), **fr(.02, 2.16, -2, 360))),
]
def roulette():
    a, b = ('Right', (0, 0)), ('Left', (0, 0))
    return trick(33, ROULETTE, [(0, (-.05, .64, BALL_R)), (6, a), (9, a), (15, b), (19, b), (33, (0, 3.0, BALL_R))],
                 {('Right', f) for f in range(6, 10)} | {('Left', f) for f in range(15, 20)})

FT = ('Right', (0, .10), .15)                                             # bóng nằm trên mu bàn chân
CHEST_DROP = [
    (0, pose(hip=(0, .02, -.04), hipr=(4, 0, 0), spine=(4, 0, 0), headr=(-30, 0, 0), la=(6, 20, 35, 0), ra=(6, 20, 35, 0),
             **fl(.15, .14, 2, 8), **fr(-.15, .10, 2, -8))),
    (3, pose(hip=(.04, .01, -.06), hipr=(3, 2, 0), spine=(2, 0, 0), headr=(-32, 0, 0), la=(12, 30, 40, 0), ra=(4, 30, 40, 0),
             **fl(.15, .14, 0, 8), **fr(-.15, .10, 20, -8))),
    (6, pose(hip=(.03, -.03, -.07), hipr=(0, 2, -4), spine=(-3, 0, 2), headr=(-28, 0, 2), la=(16, 42, 45, 0), ra=(6, 42, 45, 0),
             **fl(.15, .14, 0, 8), **fr(-.17, -.04, 18, -14, .06))),
    (9, pose(hip=(.0, -.07, -.08), hipr=(-3, 0, -6), spine=(-8, 0, 4), headr=(-18, 0, 2), la=(14, 54, 50, 0), ra=(8, 54, 50, 0),
             **fl(.15, .14, 0, 8), **fr(-.18, -.18, 8, -20))),
    (13, pose(hip=(-.01, -.04, -.08), hipr=(-6, 0, -4), spine=(-16, 0, 4), headr=(2, 0, 0), la=(2, 64, 55, -10), ra=(0, 64, 55, -10),
              **fl(.15, .14, 0, 8), **fr(-.18, -.18, 6, -20))),
    (16, pose(hip=(-.01, -.02, -.07), hipr=(-6, 0, -4), spine=(-18, 0, 4), headr=(12, 0, 0), la=(-4, 68, 55, -14), ra=(-6, 68, 55, -14),
              **fl(.15, .14, 0, 8), **fr(-.18, -.18, 10, -20))),
    (19, pose(hip=(.0, -.08, -.13), hipr=(-2, 0, -4), spine=(-8, 0, 4), headr=(22, 0, 0), la=(12, 60, 50, 0), ra=(10, 60, 50, 0),
              **fl(.15, .14, 0, 8), **fr(-.18, -.18, 6, -20))),
    (22, pose(hip=(.05, -.03, -.10), hipr=(4, 3, -2), spine=(8, 0, 2), headr=(26, 0, 0), la=(16, 50, 50, 0), ra=(4, 50, 50, 0),
              **fl(.15, .14, 0, 8), **fr(-.18, -.18, 28, -18))),
    (25, pose(hip=(.10, .04, -.08), hipr=(4, 5, 2), spine=(14, -2, 0), headr=(24, 0, 0), la=(10, 48, 48, 0), ra=(-8, 46, 48, 0),
              **fl(.15, .14, 0, 8), **fr(-.10, .50, 0, -6, .07))),
    (28, pose(hip=(.08, .06, -.09), hipr=(6, 3, 2), spine=(14, 0, 0), headr=(24, 0, 0), la=(6, 38, 46, 0), ra=(0, 38, 46, 0),
              **fl(.15, .14, 2, 8), **fr(-.10, .50, 2, -6, .03))),
    (31, pose(hip=(.03, .12, -.08), hipr=(8, 0, 2), spine=(12, 0, -2), headr=(20, 0, 0), la=(6, 28, 48, 0), ra=(4, 28, 48, 0),
              **fl(.15, .14, 8, 8), **fr(-.10, .24, 2, -6))),
]
def chest_drop():
    return trick(31, CHEST_DROP, [(0, (0, 4.6, 2.2)), (16, 'chest'), (19, 'chest'), (26, FT), (28, FT), (31, (-.08, .72, BALL_R))], {('Right', 26), ('Right', 28)})

DRIBBLING = {
    '09_Dribble_Slow_CloseControl': slow_dribble, '10_Dribble_Fast_SpeedKnock': speed_knock,
    '11_Dribble_CutInside_90_Left': lambda: cut('Left'), '12_Dribble_CutInside_90_Right': lambda: cut('Right'),
    '13_Dribble_OutsideHook_Cut': outside_hook, '14_Skill_CruyffTurn_180': cruyff, '15_Skill_StepOver_Feint': step_over,
    '16_Skill_Roulette_360': roulette, '17_FirstTouch_ChestAndDrop': chest_drop,
}

def build_dribbling():
    bad = []
    for name, make in DRIBBLING.items():
        n, at, v, planted, ball, touch = make()
        a = bake(name, n, at, bool(v), speed=v, linear=planted); b = key_ball(name, n, ball, bool(v), v)
        verify(a, planted, v); ok = verify_ball(a, b, touch); ok = verify_legs(a) and ok; ok = verify_hands(a) and ok; bad += [] if ok else [name]
    assert not bad, f'Chưa đạt: {bad}'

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

LEG_R = {'UpLeg': .07, 'Leg': .05, 'Foot': .045}                          # bán kính đùi, ống chân, bàn chân (m)
def verify_legs(act, cross_max=.05):
    """Hai chân không xuyên nhau (hở > 1 cm giữa đùi dưới / ống / bàn chân) và không bắt chéo chữ X (< 5 cm theo hướng hông)."""
    sc = bpy.context.scene; rig.animation_data.action = act; low, cross = (9, 0), (-9, 0)
    at = lambda c, end='head': rig.matrix_world @ getattr(rig.pose.bones[MAP[c]], end)
    def near(p, a, b): return (p - a.lerp(b, max(0, min(1, (p - a).dot(b - a) / (b - a).length_squared)))).length
    for f in range(1, int(act.frame_end) + 1):
        sc.frame_set(f); P = {}
        for S in SIDES:
            hip, knee, ankle, tip = at(S + 'UpLeg'), at(S + 'Leg'), at(S + 'Foot'), at(S + 'ToeBase', 'tail')
            P[S] = {'UpLeg': (hip.lerp(knee, .5), knee), 'Leg': (knee, ankle), 'Foot': (ankle, tip)}
        side = at('LeftUpLeg') - at('RightUpLeg'); side.z = 0             # hướng trái của hông: chân trái phải nằm bên đó
        cross = max(cross, (-(at('LeftFoot') - at('RightFoot')).dot(side.normalized()), f))
        for m, (a, b) in P['Left'].items():
            for n, (c, d) in P['Right'].items():
                if m == n == 'UpLeg': continue
                g = min(min(near(a.lerp(b, i / 8), c, d), near(c.lerp(d, i / 8), a, b)) for i in range(9)) - LEG_R[m] - LEG_R[n]
                low = min(low, (g, f))
    print(f"  hai chân hở ít nhất {low[0]*100:.1f} cm (khung {low[1]}){'' if low[0] > .01 and cross[0] < cross_max else '   <-- LỒNG CHÂN'}; bắt chéo nhiều nhất {max(0, cross[0])*100:.0f} cm (khung {cross[1]})")
    return low[0] > .01 and cross[0] < cross_max

def verify_ball(act, ball_act, touch):
    """Khoảng cách tâm bóng tới trục bàn chân: khung chạm phải sát da giày, khung khác không được xuyên."""
    sc = bpy.context.scene; rig.animation_data.action = act; ball = ball_ctrl(); ball.animation_data.action = ball_act
    def dist(S, c):
        pb = rig.pose.bones; pts = [rig.matrix_world @ pb[MAP[S + 'Foot']].head, rig.matrix_world @ pb[MAP[S + 'ToeBase']].head, rig.matrix_world @ pb[MAP[S + 'ToeBase']].tail]
        out = []
        for a, b in zip(pts, pts[1:]):
            t = max(0, min(1, (c - a).dot(b - a) / (b - a).length_squared)); out.append((c - a.lerp(b, t)).length)
        return min(out)
    T, near = [], (9, 0, '')
    for i in range(int(act.frame_end)):
        sc.frame_set(i + 1); c = ball.matrix_world.translation
        for S in SIDES:
            d = dist(S, c)
            if (S, i) in touch: T.append(d)
            near = min(near, (d, i + 1, S))
    ok = min(T) > .105 and max(T) < .21 and near[0] > .105
    print(f"  bóng: khung chạm cách trục bàn chân {min(T)*100:.0f}-{max(T)*100:.0f} cm, gần nhất {near[0]*100:.1f} cm (khung {near[1]} {near[2]}){'' if ok else '   <-- XEM LẠI'}")
    return ok

if __name__ in ('__main__', 'build_match_actions'):
    bpy.context.scene.render.fps = FPS
    acts = build_locomotion()
    for a in acts:
        spec = LOCOMOTION.get(a.name)
        if spec: verify(a, spec[1][2], spec[1][1], {'05': (0, -1), '06': (1, 0), '07': (-1, 0)}.get(a.name[:2], (0, 1)))
        else: verify(a, pivot()[1] if a.name[:2] == '08' else None)
    assert all([verify_legs(a) and verify_hands(a) for a in acts]), 'hai chân xuyên nhau / tay cứng'
    build_dribbling()
