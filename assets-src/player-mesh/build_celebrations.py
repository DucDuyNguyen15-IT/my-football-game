# Dựng clip ăn mừng (F17) trên player-mesh-kit.blend, chạy ngầm:
#   blender -b player-mesh-kit.blend -P build_celebrations.py -- [thư mục ảnh xem thử]
# Ghi celebrations.json: góc xoay của từng xương so với tư thế nghỉ (toạ độ thế giới, trục Y lên như
# FBX) + dịch hông (m). `build-player-model.mjs` đổi sang góc cục bộ của Y Bot. Chỉ có chuyển động tự
# dựng, không có dữ liệu Mixamo. Ngón tay chỉ ghi độ nắm (`curl`), pipeline tự gập (ảnh xem thử không có).
# Khung toạ độ trong bảng tư thế: (trái, trước, lên) của cầu thủ, đơn vị mét.
import bpy, json, math, os, sys
from mathutils import Vector, Quaternion, Matrix

FPS = 30
HERE = os.path.dirname(os.path.abspath(__file__))
yb = bpy.data.objects['Armature']
P = 'mixamorig:'
B = lambda v: Vector((v[0], -v[1], v[2]))          # (trái, trước, lên) → Blender (mặt nhìn -Y)
arm_mw = yb.matrix_world
R0 = arm_mw.to_quaternion()
REST = {b.name[len(P):]: (arm_mw @ b.head_local, (R0 @ b.matrix_local.to_quaternion()).normalized())
        for b in yb.data.bones if b.name.startswith(P)}
head = lambda n: REST[n][0]

# ---- Tư thế ----
# hip: dịch hông; hipr / spine / headr: (cúi trước, nghiêng trái, xoay trái) độ; spine là tổng 3 đốt.
# lc/rc: độ nắm bàn tay (0 = duỗi, 1 = nắm đấm); li/ri: riêng ngón trỏ (chỉ tay thì 0).
# la/ra: hướng cánh tay trên, lf/rf: hướng cẳng tay (so với ngực); lk/rk: vị trí cổ chân; lp/rp: mũi chân chúc xuống (độ).
STAND = dict(hip=(0, 0, 0), hipr=(0, 0, 0), spine=(0, 0, 0), headr=(0, 0, 0),
             la=(.35, .05, -1), lf=(.15, .35, -1), ra=(-.35, .05, -1), rf=(-.15, .35, -1),
             lk=(.11, 0, .09), rk=(-.11, 0, .09), lp=0, rp=0, lc=1, li=1, rc=1, ri=1)
def pose(base=STAND, **kw): return {**base, **kw}

READY = pose(hip=(0, .02, -.10), hipr=(8, 0, 0), spine=(12, 0, 0), headr=(-10, 0, 0),
             la=(.5, -.4, -1), lf=(.1, .8, -.5), ra=(-.5, .3, -1), rf=(-.1, 1, .1),
             lk=(.12, .16, .09), rk=(-.12, -.18, .12), rp=20)

KNEEL = pose(hip=(0, 0, -.50), hipr=(-14, 0, 0), spine=(-14, 0, 0), headr=(-12, 0, 0),
             la=(1, .1, .45), lf=(.8, .25, .75), ra=(-1, .1, .45), rf=(-.8, .25, .75),
             lk=(.17, -.36, .07), rk=(-.17, -.36, .07), lp=80, rp=80)
SLIDE = [(0, READY),
         (.22, pose(KNEEL, hip=(0, .02, -.34), hipr=(4, 0, 0), spine=(6, 0, 0), la=(.9, -.5, -.4), lf=(.8, .1, -.2),
                    ra=(-.9, -.5, -.4), rf=(-.8, .1, -.2), lk=(.15, -.24, .16), rk=(-.15, -.28, .14), lp=55, rp=60)),
         (.42, pose(KNEEL, hip=(0, 0, -.52), hipr=(-6, 0, 0), spine=(-4, 0, 0))),
         (.75, KNEEL),
         (1.05, pose(KNEEL, spine=(-6, 0, 0), headr=(-4, 0, 0), la=(.8, .35, -.35), lf=(.1, .5, 1),
                     ra=(-.8, .35, -.35), rf=(-.1, .5, 1))),
         (1.35, pose(KNEEL, spine=(-20, 0, 0), headr=(-18, 0, 0), la=(.8, .05, .9), lf=(.4, .1, 1),
                     ra=(-.8, .05, .9), rf=(-.4, .1, 1))),
         (2.2, pose(KNEEL, spine=(-16, 0, 0), headr=(-14, 0, 0), la=(.85, .05, .8), lf=(.45, .1, 1),
                    ra=(-.85, .05, .8), rf=(-.45, .1, 1)))]

CROUCH = pose(hip=(0, -.05, -.30), hipr=(24, 0, 0), spine=(22, 0, 0), headr=(-26, 0, 0),
              la=(.4, -.8, -.7), lf=(.2, -.2, -1), ra=(-.4, -.8, -.7), rf=(-.2, .5, -.8),
              lk=(.14, .03, .09), rk=(-.14, -.03, .09))
AIR = pose(hip=(0, .02, .42), hipr=(-6, 0, 8), spine=(-8, -6, 10), headr=(-16, 0, 0),
           la=(.8, .2, -.5), lf=(.1, .7, .6), ra=(-.18, .15, 1), rf=(-.02, .1, 1),
           lk=(.13, -.10, .62), rk=(-.12, -.32, .74), lp=35, rp=50)
# Gồng: chân rộng, ưỡn ngực, hai nắm đấm kéo xuống ngang hông.
ROAR = pose(hip=(0, 0, -.13), hipr=(4, 0, 0), spine=(-6, 0, 0), headr=(-10, 0, 0),
            la=(.75, -.25, -.7), lf=(.12, .85, -.25), ra=(-.75, -.25, -.7), rf=(-.12, .85, -.25),
            lk=(.27, .05, .09), rk=(-.27, -.05, .09))
JUMP = [(0, READY), (.24, CROUCH),
        (.42, pose(AIR, hip=(0, 0, .16), ra=(-.4, .5, .7), rf=(-.1, .4, 1), lk=(.12, -.04, .27), rk=(-.12, -.10, .29), lp=55, rp=55)),
        (.62, AIR),
        (.82, pose(AIR, hip=(0, 0, .14), hipr=(4, 0, 4), spine=(4, 0, 4), lk=(.16, .02, .25), rk=(-.16, -.05, .27), lp=30, rp=30)),
        (.98, pose(CROUCH, hip=(0, -.02, -.24), lk=(.27, .05, .09), rk=(-.27, -.05, .09), la=(.7, .3, -.4), lf=(-.1, .4, .9), ra=(-.7, .3, -.3), rf=(.1, .4, .9))),
        (1.2, pose(ROAR, hip=(0, 0, -.17), spine=(14, 0, 0), headr=(-6, 0, 0), la=(.7, .35, -.45), lf=(-.15, .35, 1), ra=(-.7, .35, -.45), rf=(.15, .35, 1))),
        (1.42, ROAR),
        (1.75, pose(ROAR, hip=(0, 0, -.15), spine=(-9, 0, 0), headr=(-13, 0, 0))),
        (2.2, ROAR)]

SKY = pose(hip=(0, .02, -.02), hipr=(-4, 0, 0), spine=(-14, 0, 0), headr=(-24, 0, 0),
           la=(.42, .22, 1), lf=(.12, .12, 1), ra=(-.42, .22, 1), rf=(-.12, .12, 1), li=0, ri=0,
           lk=(.13, .08, .09), rk=(-.13, -.10, .09))
POINT = [(0, READY),
         (.32, pose(hip=(0, .02, -.05), spine=(6, 0, 0), headr=(4, 0, 0), la=(.5, .55, -.75), lf=(-.45, .55, .65),
                    ra=(-.5, .55, -.75), rf=(.45, .55, .65), lk=(.13, .08, .09), rk=(-.13, -.10, .09))),
         (.55, pose(SKY, spine=(-2, 0, 0), headr=(-8, 0, 0), la=(.6, .6, .25), lf=(-.1, .35, 1), ra=(-.6, .6, .25), rf=(.1, .35, 1))),
         (.85, SKY),
         (1.45, pose(SKY, hip=(0, .02, 0), spine=(-17, 0, 0), headr=(-27, 0, 0))),
         (1.85, pose(hip=(0, 0, -.02), spine=(-8, 0, 0), headr=(-8, 0, 0), la=(1, .2, .1), lf=(.9, .35, .3),
                     ra=(-1, .2, .1), rf=(-.9, .35, .3), lk=(.13, .08, .09), rk=(-.13, -.10, .09), lc=.3, li=.3, rc=.3, ri=.3)),
         (2.2, pose(hip=(0, 0, -.02), spine=(-9, 0, 0), headr=(-10, 0, 0), la=(1, .15, .16), lf=(.9, .3, .4),
                    ra=(-1, .15, .16), rf=(-.9, .3, .4), lk=(.13, .08, .09), rk=(-.13, -.10, .09), lc=.3, li=.3, rc=.3, ri=.3))]

# Giương cung: chân trái bước dài phía trước, thân xoay sang phải; tay trái giữ cung, tay phải kéo dây.
LUNGE = pose(hip=(0, .06, -.24), hipr=(0, 0, -42), spine=(-6, -6, -18), headr=(-10, 0, 52),
             lk=(.10, .48, .09), rk=(-.14, -.42, .11), rp=18)
BOW = [(0, READY),
       (.38, pose(LUNGE, hip=(0, .04, -.17), spine=(6, 0, -4), headr=(0, 0, 36), la=(.8, .5, -.2), lf=(.6, .8, 0),
                  ra=(.1, .8, -.35), rf=(.8, .6, .2))),
       (.62, pose(LUNGE, la=(1, .05, .32), lf=(1, .05, .34), ra=(-.1, .85, .12), rf=(1, .25, .22))),
       (1.05, pose(LUNGE, hip=(0, .02, -.26), la=(1, -.02, .36), lf=(1, 0, .38), ra=(-1, .12, .06), rf=(.9, .42, .2))),
       (1.28, pose(LUNGE, hip=(0, .01, -.27), la=(1, -.02, .37), lf=(1, 0, .39), ra=(-1, .06, .10), rf=(.9, .42, .2))),
       (1.40, pose(LUNGE, hip=(0, .06, -.24), la=(1, 0, .34), lf=(1, 0, .36), ra=(-1, -.1, .16), rf=(-.6, .2, .8), rc=.3, ri=.2)),
       (2.2, pose(LUNGE, la=(1, 0, .38), lf=(1, 0, .40), ra=(-1, -.1, .22), rf=(-.75, .15, .75), rc=.3, ri=.2))]

CLIPS = {'celebrate_slide': SLIDE, 'celebrate_jump': JUMP, 'celebrate_sky': POINT, 'celebrate_bow': BOW}

# ---- Nội suy đơn điệu (không vọt quá mốc nên chân không xuyên đất) ----
def pchip(ts, ys, t):
    if t <= ts[0]: return ys[0]
    if t >= ts[-1]: return ys[-1]
    n = len(ts); h = [ts[i + 1] - ts[i] for i in range(n - 1)]
    d = [(ys[i + 1] - ys[i]) / h[i] for i in range(n - 1)]
    m = [0.0] * n
    for i in range(1, n - 1):
        if d[i - 1] * d[i] > 0:
            w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
    i = max(k for k in range(n - 1) if ts[k] <= t); s = (t - ts[i]) / h[i]
    return ((2*s**3 - 3*s**2 + 1) * ys[i] + (s**3 - 2*s**2 + s) * h[i] * m[i]
            + (-2*s**3 + 3*s**2) * ys[i+1] + (s**3 - s**2) * h[i] * m[i+1])
def sample(keys, t):
    ts = [k[0] for k in keys]; out = {}
    for f, v in STAND.items():
        if isinstance(v, tuple):
            seq = [Vector(k[1][f]) for k in keys]
            if f in ('la', 'lf', 'ra', 'rf'): seq = [x.normalized() for x in seq]
            out[f] = tuple(pchip(ts, [x[a] for x in seq], t) for a in range(3))
        else: out[f] = pchip(ts, [k[1][f] for k in keys], t)
    return out

def rot(pitch, roll, yaw):
    """Cúi trước / nghiêng trái / xoay trái (độ) trong khung Blender, mặt nhìn -Y."""
    r = math.radians
    return (Quaternion((0, 0, 1), r(yaw)) @ Quaternion((1, 0, 0), r(pitch)) @ Quaternion((0, 1, 0), r(roll)))
def aim(parent, a, b, direction):
    """Xoay (thế giới, so với nghỉ) để đoạn a→b chỉ theo `direction`, ít xoắn nhất so với xương cha."""
    d0 = parent @ (head(b) - head(a)); return d0.rotation_difference(direction) @ parent

def solve(k):
    """Tư thế → {xương: góc xoay thế giới so với nghỉ}, dịch hông."""
    D = {}; off = B(k['hip'])
    D['Hips'] = rot(*k['hipr'])
    step = rot(*(x / 3 for x in k['spine'])); q = D['Hips']
    for n in ('Spine', 'Spine1', 'Spine2'): q = q @ step; D[n] = q
    hs = rot(*(x / 2 for x in k['headr'])); D['Neck'] = q @ hs; D['Head'] = D['Neck'] @ hs
    for S, u, f in (('Left', 'la', 'lf'), ('Right', 'ra', 'rf')):
        up = (q @ B(k[u])).normalized(); fo = (q @ B(k[f])).normalized()
        # Vai nâng theo một phần tay để vai không gãy khi giơ cao.
        sh = q.slerp(aim(q, S + 'Arm', S + 'ForeArm', up), 0.18)
        D[S + 'Shoulder'] = sh; D[S + 'Arm'] = aim(sh, S + 'Arm', S + 'ForeArm', up)
        D[S + 'ForeArm'] = aim(D[S + 'Arm'], S + 'ForeArm', S + 'Hand', fo); D[S + 'Hand'] = D[S + 'ForeArm']
    pel = D['Hips']; hips = head('Hips') + off
    for S, a, p in (('Left', 'lk', 'lp'), ('Right', 'rk', 'rp')):
        h = hips + pel @ (head(S + 'UpLeg') - head('Hips')); tgt = B(k[a])
        L1 = (head(S + 'Leg') - head(S + 'UpLeg')).length; L2 = (head(S + 'Foot') - head(S + 'Leg')).length
        v = tgt - h; dist = min(v.length, (L1 + L2) * .999); v.normalize()
        pole = pel @ B((.12 if S == 'Left' else -.12, 1, .25)); pole = (pole - v * pole.dot(v)).normalized()
        c = (L1**2 + dist**2 - L2**2) / (2 * L1 * dist); c = max(-1, min(1, c))
        knee = h + v * L1 * c + pole * L1 * math.sqrt(1 - c * c)
        D[S + 'UpLeg'] = aim(pel, S + 'UpLeg', S + 'Leg', (knee - h).normalized())
        D[S + 'Leg'] = aim(D[S + 'UpLeg'], S + 'Leg', S + 'Foot', (h + v * dist - knee).normalized())
        D[S + 'Foot'] = rot(k[p], 0, k['hipr'][2] * .6); D[S + 'ToeBase'] = D[S + 'Foot'] if k[p] > 60 else D[S + 'Foot'] @ rot(-k[p], 0, 0)
    return D, off

yup = lambda q: [round(x, 5) for x in (q.x, q.z, -q.y, q.w)]   # Blender Z-up → FBX Y-up, thứ tự xyzw
def bake(keys):
    n = round(keys[-1][0] * FPS) + 1; tracks = {}; hips = []; prev = {}; curl = {'Left': [], 'Right': []}
    for i in range(n):
        k = sample(keys, i / FPS); D, off = solve(k)
        curl['Left'] += [round(k['lc'], 3), round(k['li'], 3)]; curl['Right'] += [round(k['rc'], 3), round(k['ri'], 3)]
        hips += [round(off.x, 4), round(off.z, 4), round(-off.y, 4)]
        for b, q in D.items():
            q = q.normalized()
            if b in prev and prev[b].dot(q) < 0: q.negate()
            prev[b] = q; tracks.setdefault(b, []).extend(yup(q))
    return dict(fps=FPS, frames=n, hips=hips, bones=tracks, curl=curl)

out = {name: bake(keys) for name, keys in CLIPS.items()}
json.dump(out, open(os.path.join(HERE, 'celebrations.json'), 'w'), separators=(',', ':'))
print('CLIPS', {k: v['frames'] for k, v in out.items()})

# ---- Ảnh xem thử ----
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
if args:
    yb.data.pose_position = 'POSE'
    if yb.animation_data: yb.animation_data_clear()
    for o in bpy.data.objects:
        if o.type == 'MESH': o.hide_render = o.name not in ('Human', 'hair_2')
        if o.type in ('LIGHT', 'CAMERA'): o.hide_render = True
    def apply(keys, t):
        D, off = solve(sample(keys, t))
        for pb in yb.pose.bones: pb.matrix_basis = Matrix()
        order = [b for b in yb.data.bones if b.name.startswith(P)]
        for b in order:
            n = b.name[len(P):]
            if n not in D: continue
            pb = yb.pose.bones[b.name]; pn = b.parent.name[len(P):] if b.parent else None
            dp = D.get(pn, Quaternion()); r = REST[n][1]
            pb.rotation_mode = 'QUATERNION'; pb.rotation_quaternion = r.inverted() @ dp.inverted() @ D[n] @ r
            if n == 'Hips': pb.location = b.matrix_local.to_quaternion().inverted() @ (arm_mw.inverted().to_3x3() @ off)
    sc = bpy.context.scene
    try: sc.render.engine = 'BLENDER_WORKBENCH'
    except TypeError as e: print(e)
    sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'MATERIAL'; sc.display.shading.show_shadows = True
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 2.7
    bpy.ops.mesh.primitive_plane_add(size=6)
    sc.render.resolution_x = sc.render.resolution_y = 230; sc.render.film_transparent = False
    os.makedirs(args[0], exist_ok=True)
    for name, keys in CLIPS.items():
        for vi, az in enumerate((28, 90)):
            a = math.radians(az); d = Vector((math.sin(a), -math.cos(a), .18)).normalized()
            cam.location = Vector((0, 0, 1.1)) + d * 6; cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
            for i in range(8):
                apply(keys, keys[-1][0] * i / 7); bpy.context.view_layer.update()
                sc.render.filepath = os.path.join(args[0], f'{name}_{vi}{i}.png'); bpy.ops.render.render(write_still=True)
