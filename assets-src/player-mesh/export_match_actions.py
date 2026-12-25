# Xuất động tác tự dựng (09-41) sang `match-actions.json` cho `pnpm assets` (apps/web/scripts/build-player-model.mjs):
#   blender -b player-mesh-kit.blend -P export_match_actions.py
# Mỗi clip ghi góc xoay thế giới của từng xương so với tư thế nghỉ (như celebrations.json). Người trong trận do sim di
# chuyển nên hông bỏ phần đi trên sân. Động tác có xoay người (`angle`): bỏ luôn phần xoay khỏi xương, ghi riêng vào
# `yaw` (độ, theo khung) để web tự xoay model, và `ball` = (trái, trước, cao) của bóng so với người theo hướng lúc vào.
import json, math, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
lib = {'__name__': 'lib', '__file__': os.path.join(HERE, 'build_match_actions_3_7.py')}
exec(compile(open(lib['__file__'], encoding='utf8').read(), lib['__file__'], 'exec'), lib)
rot, FPS, bake, sample = lib['rot'], lib['FPS'], lib['bake'], lib['sample']
TIP = 3                                                                  # ngón tay: ghi mỗi 3 khung cho file nhẹ

# tên trong game: (mã động tác, góc đổi hướng khi xoay người; None = clip thường)
CLIPS = {
    'dribble_slow': ('09', None), 'dribble_fast': ('10', None), 'cut': ('11', 90), 'skill_hook': ('13', -80), 'cruyff': ('14', 180),
    'skill_stepover': ('15', 45), 'skill_roulette': ('16', 360), 'chest': ('17', 0),
    'pass_short': ('18', None), 'pass_long': ('19', None), 'cross': ('20', None), 'backheel': ('21', None),
    'shot_power': ('23', None), 'shot_finesse': ('24', None), 'volley': ('25', None), 'bicycle': ('26', None),
    'header_jump': ('27', None), 'header_dive': ('28', None),
    'jockey': ('29', None), 'poke': ('30', None), 'tackle_slide': ('31', None), 'shield': ('32', None),
    'gk_set': ('33', None), 'gk_catch_alt': ('34', None), 'gk_dive_alt_left': ('35', None), 'gk_dive_high_alt_right': ('36', None),
    'gk_spread_left': ('37', None), 'gk_claim': ('38', None), 'gk_throw_alt': ('39', None),
    'trip_roll': ('40', None), 'celebrate_knees': ('41', None),
}

def load(code):
    for k, make in lib['DRIBBLING'].items():
        if k[:2] == code: n, at, v, _, ball, _ = make(); return n, at, v, ball, bool(v), None, None
    s = next(m for k, m in lib['ACTIONS'].items() if k[:2] == code)()
    return s['n'], s['at'], 0, s['ball'], s['loop'], s['fist'], s['grab']

r5 = lambda x: round(x, 5)
yup = lambda q: [r5(x) for x in (q.x, q.z, -q.y, q.w)]                    # Blender Z-up → FBX Y-up, xyzw
def export(code, angle):
    n, at, speed, ball, loop, fist, grab = load(code); K = [at(f % n if loop else f) for f in range(n + 1)]
    pose = sample(bake('_export', n, at, loop, body_step=1, fist=fist, grab=grab)); fingers = {}   # đọc lại từ action: gồm cả cổ tay, ngón tay
    yaws = [0] * (n + 1); balls = []
    if angle is not None:                                                # phần xoay chung: 0 → angle, phần vặn hông còn lại ở xương
        y0, y1 = K[0]['hipr'][2], K[-1]['hipr'][2]
        yaws = [k['hipr'][2] - (y0 + (y1 - angle - y0) * f / n) for f, k in enumerate(K)]
    bones, hips, prev = {}, [], {}
    for f, k in enumerate(K):
        D, G, off = pose(f + 1); un = rot(0, 0, -yaws[f]); keep = loop
        if angle is not None: b = ball(f); balls += [round(b.x + (-off.x), 4), round(b.y + off.y, 4), round(b.z, 4)]
        hips += [round(off.x, 4) if keep else 0, round(off.z, 4), round(-off.y, 4) if keep else 0]
        for c, q in D.items():
            q = (un @ q).normalized()
            if c in prev and prev[c].dot(q) < 0: q.negate()
            prev[c] = q; bones.setdefault(c, []).extend(yup(q))
        if f % TIP == 0 or f == n:
            for (S, finger, j), q in G.items(): fingers.setdefault(f'{S}Hand{finger}{j}', []).extend(yup(q))
    out = dict(fps=FPS, frames=n + 1, hips=hips, bones=bones, fingers=dict(times=[f for f in range(n + 1) if f % TIP == 0 or f == n], bones=fingers))
    if speed: out['speed'] = round(speed, 2)
    if angle is not None: out.update(angle=angle, yaw=[round(y, 2) for y in yaws], ball=balls)
    return out

out = {name: export(*spec) for name, spec in CLIPS.items()}
json.dump(out, open(os.path.join(HERE, 'match-actions.json'), 'w'), separators=(',', ':'))
print('CLIPS', {k: v['frames'] for k, v in out.items()}, 'yaw cuối', {k: v['yaw'][-1] for k, v in out.items() if 'yaw' in v})
