# Sổ tay bảo trì gameplay

Ghi chú các cơ chế gameplay vừa sửa theo `note.txt` (đợt 06/12/2026, từ `5f45bb8` tới HEAD). Mục đích: người sau sửa một chỗ thì biết chỗ đó kéo theo gì. Tên hằng số, file, test lấy từ code hiện tại.

## Quy tắc khi sửa gameplay

- `packages/sim` phải tất định: không `Math.random`, không DOM, không import Three.js. ESLint chặn các lỗi này. Không dùng `rng` mới ngoài luồng `rng` đã có.
- PvP chạy lockstep, hai client cùng chạy một `packages/sim`. Mọi thay đổi sim phải được build lại và chạy ở cả hai phía (web và server) cùng lúc; không để client cũ và mới lệch nhau.
- Đổi hành vi sim thì golden hash đổi. Sau khi sửa, chạy trong `packages/sim`:
  `pnpm --filter @pitch/sim exec tsx scripts/golden-hash.ts > src/golden-hash.json`
  Phải redirect vào file. Nếu test `golden hash (tất định số học)` trong `packages/sim/src/replay.test.ts` đỏ vì đổi có chủ đích, cập nhật hằng `toBe(...)` ở đó.
- Khi merge hai nhánh cùng đổi `packages/sim/src/golden-hash.json`, không tự gộp tay. Lấy bản của nhánh đích rồi chạy lại script.
- `pnpm check` (lint + typecheck + test) phải xanh trước mỗi commit. Test `apps/server/src/routes/matches.replay.test.ts` có timeout 30 s; khi máy tải nó có thể chập chờn, chạy lại riêng file đó trước khi kết luận lỗi.
- `apps/web/src/game` (render) chỉ hiển thị trạng thái sim, không quyết định luật. Luật, va chạm, lỗi, phạt nằm trong `packages/sim`.
- Clip Mixamo và `apps/web/public/models/player.glb` không commit (giấy phép). Dựng lại bằng `pnpm assets` từ `assets-src/mixamo/`. Thiếu file thì trận dùng cầu thủ khối.

## Các cơ chế

### 1. Ép thẻ không tốn xu

**Hành vi:** ép thẻ (+1 → +5) không mất xu. Trượt vẫn mất thẻ nguyên liệu. Nguyên liệu phải cùng độ hiếm trở lên so với thẻ được ép. Mở gói được ra thẻ trùng (đã có từ trước, PRD §6.5: thẻ trùng dùng làm phôi) — `pickCard` trong apps/server/src/domain/gacha.ts không lọc trùng, đừng thêm lọc.

**Code:** `apps/server/src/services/upgrade.ts` (`upgradeInTx`), `apps/server/src/domain/upgrade.ts` (`rollUpgrade`, `upgradeRate`, `isValidMaterial`), `apps/server/src/config/economy.ts` (`UPGRADE`), `packages/shared/src/api/config.ts` (`UpgradeStep`, `UpgradeConfig`).

**Hằng số chỉnh:**
- `UPGRADE.maxLevel` = 5: cấp tối đa.
- `UPGRADE.luckPerFail` = 10: trượt cộng thêm may mắn cho thẻ.
- `UPGRADE.steps[i].baseRate` = 100, 80, 60, 40, 25 (%): tỉ lệ cơ bản từ cấp `i` lên `i+1`. Tỉ lệ thật = min(100, baseRate + may mắn).

**Test bảo vệ:** `apps/server/src/domain/upgrade.test.ts`, `apps/server/src/routes/upgrade.test.ts`, `apps/web/src/features/upgrade/upgrade.test.ts`, `apps/web/src/features/upgrade/UpgradeStats.test.tsx`.

**Dễ vỡ / lưu ý:**
- Enum ledger `upgrade_fee` vẫn giữ cho bản ghi cũ. Đừng xoá enum này, nếu xoá thì bản ghi cũ lỗi khi đọc sổ cái.
- Không thêm lại trường phí vào `UpgradeStep` hay `UpgradeConfig`. Sau mỗi lần đổi, chạy `pnpm --filter @pitch/server ledger:check`.

### 2. Màn Hết hiệp 1 (không còn banner)

**Hành vi:** hết hiệp 1 chỉ hiện màn `HalfTimeScreen` (tỉ số to, dòng thời gian bàn thắng 0'–45', 3 hàng chỉ số, "Bấm [S] để tiếp tục"), cả trận máy và PvP. Banner chữ to "HẾT HIỆP 1" 3 s và dải `HalfTimeStrip` cũ đã bỏ (spec playtest-1012 F2, 10/12): banner đè lên màn mới. Banner bàn thắng (`BigBanner`, `GOAL_BANNER_MS`) giữ nguyên.

**Code:** `apps/web/src/features/play/screens.tsx` (`HalfTimeScreen`), render ở `PlayPage.tsx` và `PvpMatchPage.tsx`. Sim chờ S ở `half_time`, tự đá tiếp sau `HALF_TIME_MAX_TICKS` (30 s).

**Test bảo vệ:** `apps/web/src/features/play/MatchHud.test.tsx` (nhóm `HalfTimeScreen`, gồm test F2 không còn key `hud.halfBanner`).

**Dễ vỡ / lưu ý:** đừng thêm lại banner hết hiệp trong `useMatchHud` (`matchShared.ts`); hai trang PvP và máy dùng chung hook này.

### 3. Thay người: chờ bóng chết và bảng THAY NGƯỜI

**Hành vi:** bấm thay người khi đang đá thì lệnh được xếp chờ. Thay thật khi bóng chết. Khi đó hiện bảng THAY NGƯỜI khoảng 4 giây. Nút thay người vẫn bật, dòng gợi ý "Sẽ thay khi bóng ra ngoài cuộc". Không thay trong phạt đền, luân lưu hoặc sau hết trận.

**Màn thay người (spec playtest-1012 F12):** sơ đồ đội hình trên sân + hàng dự bị (dùng chung `LineupPitch` / `SlotCell` với màn Đội hình). Chọn dự bị rồi bấm người trên sân, hoặc kéo thả dự bị vào ô. Người vào nhận đúng ô của người ra (luật sim). Lệnh chờ hiện ngay ở ô người ra ("Sẽ thay khi bóng chết") kèm nút Hủy. Trận máy hủy ở client (`cancel_sub`); PvP gửi `{t:'unsub'}`, server bỏ lệnh chờ của chính đội đó. Server không báo lại trạng thái lệnh chờ: tải lại trang giữa trận thì sơ đồ không còn hiện lệnh cũ (server vẫn giữ và thực hiện).

**Code:** `packages/sim/src/rules/substitution.ts` (`canSubstituteNow`), `apps/web/src/game/render/pendingSub.ts` (`queueSub`, `flushPendingSub`), `apps/web/src/features/play/SubstitutionPanel.tsx` (màn thay người), `apps/web/src/features/squad/Lineup.tsx`, `apps/server/src/services/pvp/session.ts` (`requestSub`, `cancelSub`), `apps/web/src/features/play/MatchHud.tsx` (`SubBoard`), `apps/web/src/features/play/matchShared.ts` (`SUB_BOARD_MS`).

**Hằng số chỉnh:**
- `SUB_BOARD_MS` = 4000: thời gian bảng THAY NGƯỜI hiện.

**Test bảo vệ:** `apps/web/src/game/render/pendingSub.test.ts`, `apps/web/src/features/play/MatchHud.test.tsx` (nhóm "SubBoard": hiện người vào/ra, tên đội, `info` null thì không vẽ). `apps/web/src/features/play/matchShared.test.ts` (nhóm "useMatchHud: bảng THAY NGƯỜI": ẩn đúng sau `SUB_BOARD_MS`, hẹn giờ cũ không ẩn lượt thay mới). `apps/web/src/features/play/subLineup.test.tsx`, `apps/server/src/services/pvp/session.test.ts` (`unsub`), `e2e/squad.spec.ts`.

**Dễ vỡ / lưu ý:**
- Luật "chỉ thay khi bóng chết" nằm ở sim (`canSubstituteNow`), không ở UI. Đừng chỉ sửa UI.
- Chỉ có một lệnh chờ. Lệnh mới thay lệnh cũ. Lệnh sai cấu trúc thì giữ lệnh cũ (`queueSub`).
- `flushPendingSub` trả về `applied` để ghi input log đúng tick trước khi thay.

### 4. Hướng mặt cầu thủ khi chuyền, sút và tình huống cố định

**Hành vi:** cầu thủ máy xoay mặt về hướng định chuyền/sút trước khi đá, không đá khi hướng đá lệch quá xa hướng mặt. Máy thực hiện tình huống cố định chọn hướng trước giờ đá và xoay sẵn. Thủ môn không cầm bóng nhìn về phía bóng. Ở giao bóng, mũi tên không xoay người lúc chờ; chỉ khi bấm S/A mới quay về hướng chuyền.

**Code:** `packages/sim/src/match.ts` (`kickAim`, `keeperFacing`, `cpuAim` trong bước xử lý tình huống chết, `kickFacing` cho giao bóng), `packages/sim/src/ai/player.ts` (`decideRestartKick`).

**Hằng số chỉnh:**
- `AI_KICK_FACING_COS` = 0.85 (`packages/sim/src/match.ts`): cos ≈ 32°. Lệch hơn thì máy xoay trước, tick sau mới đá.
- `CPU_AIM_TICKS` = 12 (`packages/sim/src/match.ts`): số tick xoay sẵn trước giờ đá của máy.
- `AI_TURN_MOVE` = 0.3: độ lớn analog khi máy xoay người để đá.

**Test bảo vệ:** `packages/sim/src/match.facing.test.ts` (giữ mũi tên khi chờ không đổi hướng mặt; máy đá bóng chết quay mặt về bóng; thủ môn không cầm bóng nhìn về bóng).

**Dễ vỡ / lưu ý:**
- Thủ môn do người điều khiển không bị ép nhìn theo bóng (`keeperFacing` chỉ áp dụng khi `p.id !== human[p.team]`, xem commit `31edb60`).
- Đổi `AI_KICK_FACING_COS` đổi hành vi AI và golden hash cùng lúc.

### 5. Luật chạm bóng hai lần

**Hành vi:** người vừa thực hiện phạt, ném biên hoặc phạt góc chạm bóng lần hai trước khi người khác chạm thì đội kia được đá phạt gián tiếp tại chỗ bóng (không phạt đền). HUD báo "chạm hai lần". Máy thực hiện tránh bóng. Khi máy thực hiện không có người nhận tốt, nó chuyền cho đồng đội gần nhất thay vì đá vào khoảng trống.

**Code:** `packages/sim/src/match.ts` (`trackDoubleTouch`, trường `restartToucher` trong `MatchState`, gọi từ `step`), `packages/sim/src/rules/fouls.ts` (`indirectFreeKick`), `packages/sim/src/ai/team.ts` (`avoidId` trong `planTeam`), `packages/sim/src/ai/player.ts` (nhánh chuyền đồng đội trong `decideRestartKick`), `apps/web/src/features/play/hud.ts` (`doubleTouch` → `hud.evDoubleTouch`).

**Hằng số chỉnh:** không có hằng riêng; `trackDoubleTouch` dùng `FOUL_PAUSE_TICKS` (quãng dừng như phạm lỗi).

**Test bảo vệ:** `packages/sim/src/match.doubletouch.test.ts` (gồm test quét 24 trận autopilot không có lỗi chạm hai lần).

**Dễ vỡ / lưu ý:**
- "Chạm" là đổi chủ bóng, hoặc có `kickLock` mới (đánh đầu, móc bóng, cản phá, bật chân). Người khác chạm trước thì xoá `restartToucher`.
- Sim chưa phân biệt phạt trực tiếp và gián tiếp, nên dùng đá phạt thường.

### 6. Ném biên: xoay tại chỗ, kẹp góc, thanh lực và lấy đà

**Hành vi:** ném biên xoay người bằng mũi tên nhưng cầu thủ đứng yên, không dịch chuyển. Hướng ném kẹp trong ±80° quanh hướng vào sân, không ném thẳng ra ngoài. Nhả nút với lực dưới 0,5 thì ném ngay. Từ 0,5 trở lên thì lấy đà: lùi tối đa 2 m trong nửa đầu, chạy lại trong nửa sau (0,8 s tổng). Tốc độ ném từ 9 đến 18 m/s theo lực.

**Code:** `packages/sim/src/rules/restarts.ts` (nhánh `throw_in` trong `holdRestart`, `throwBack`), `packages/sim/src/rules/setPieceAim.ts` (`clampThrowAim`, `AIMED_RESTARTS` có `throw_in`), `packages/sim/src/match.ts` (kẹp hướng, khởi tạo `throwRunUp`, tốc độ theo `THROW_SPEED_RANGE`), `apps/web/src/game/three/playerModel.ts` (`THROW_IN_HOLD_SEC`, `maskClip`: thân trên giữ bóng, chân chạy).

**Hằng số chỉnh:**
- `THROW_RUNUP_MIN_POWER` = 0.5: ngưỡng lực để lấy đà.
- `THROW_RUNUP_TICKS` = round(0,8 × 60): tổng thời gian lấy đà.
- `THROW_RUNUP_BACK` = 2 (m): quãng lùi tối đa.
- `THROW_SPEED_RANGE` = [9, 18] (m/s): tốc độ ném theo lực.
- `THROW_IN_RELEASE_Z` = 2 (m): độ cao bóng rời tay.
- Góc kẹp 80°: hai hằng `THROW_MAX_COS`, `THROW_MAX_SIN` trong `setPieceAim.ts` (không export).
- `THROW_IN_HOLD_SEC` = 1.2 (render).

**Test bảo vệ:** `packages/sim/src/match.throwin.test.ts` (xoay tại chỗ; không quá ±80°; lực thấp ném ngay; lực cao lùi ~2 m rồi chạy lại; autopilot không ném ra ngoài sân).

**Dễ vỡ / lưu ý:**
- Khi đứng yên, vị trí người ném lấy theo hướng vào sân (`home`), không theo `aim`. Đừng đổi về theo `aim`, nếu không người ném sẽ dịch chuyển như trước.
- Hai hằng cos/sin của góc kẹp là hằng cứng để tất định. Đổi góc phải tính lại cả hai.

### 7. Sút xoáy: nhắm đích, bóng cong từ chân

**Hành vi:** sút xoáy nhắm cùng điểm đích như sút thường. Nếu đích lệch một bên khung, bóng đi chếch ra ngoài rồi cong vào. Nếu đích ở giữa, bóng cong theo chân thuận. Lực tối đa chỉ bằng 85% sút thường.

**Code:** `packages/sim/src/actions/shoot.ts` (`finesseShot`, `crossY`), gọi từ `packages/sim/src/match.ts` (nhánh sút có `finesse`, và nhánh đánh đầu/sút một chạm).

**Hằng số chỉnh:**
- `FINESSE_POWER_MULT` = 0.85, `FINESSE_ERROR_MULT` = 0.8, `FINESSE_SPIN` = 0.8.
- `FINESSE_AIM_DEADZONE` = 0.3 (không export): |aimY| trên mức này thì xoáy theo phía đích.
- `FINESSE_SOLVE_ITERS` = 3 (không export): số vòng giải lặp góc phát.

**Test bảo vệ:** `packages/sim/src/actions/shoot.test.ts` (đích giữa: chân phải cong sang trái; sút xoáy nhẹ hơn sút thường cùng lực).

**Dễ vỡ / lưu ý:**
- `crossY` mô phỏng bằng `stepBall` và không dùng rng. Đừng thêm ngẫu nhiên vào đây, sẽ hỏng tất định.
- Vòng giải lặp chạy mỗi cú sút xoáy. Đổi số vòng đổi kết quả góc phát, kéo theo golden hash.

### 8. Đánh đầu bằng D, sút một chạm và lệnh chờ

**Hành vi:** khi bóng bổng vào tầm đầu, giữ D để nạp lực (thanh lực như sút). Thả D lúc bóng ngang đầu thì đánh đầu. Thả D lúc bóng thấp trong tầm thì sút một chạm. Không nạp lực thì không đánh đầu; bóng rơi xuống chân và được bắt. Lệnh chờ sau khi thả D hết hạn sau 0,3 s thì huỷ.

**Code:** `packages/sim/src/match.ts` (`aerialPending`, nhánh thả D trong bước xử lý người chơi, `aerialOk`, `holdsKick`), `packages/sim/src/actions/header.ts` (`headerKick`, `tryHeader`, `keeperClaim`, `HumanHeader`).

**Hằng số chỉnh:**
- `AERIAL_PENDING_TICKS` = 18 (0,3 s): thời hạn lệnh chờ.
- `AERIAL_INCOMING_RADIUS` = 8 (m): bóng/đường chuyền cách người chơi trong bán kính này thì giữ D chuyển sang nạp lực đón bóng.
- `HEADER_MAX_Z` = 2.5 (m), `HEADER_REACH` = 0.9 (m): cửa sổ độ cao và tầm với đánh đầu.
- `HEADER_SHOT_POWER` = 0.5, `HEADER_SHOT_ERROR_MULT` = 1.6: đánh đầu ghi bàn của máy. Máy chỉ đánh đầu khi có lý do (mục 26).
- `HEADER_PASS_SPEED` = 11 (m/s), `HEADER_PASS_VZ` = 3, `HEADER_PASS_SPREAD` = 0.25: đánh đầu chuyền/phá. Người chơi nhân tốc độ với (0,5 + lực).
- `KEEPER_CLAIM_REACH` = 1.3 (m): thủ môn băng ra bắt bóng bổng.

**Test bảo vệ:** `packages/sim/src/actions/header.match.test.ts` (nạp lực rồi thả khi bóng bổng thì đánh đầu; thả khi bóng thấp thì sút một chạm; không nạp thì không đánh đầu; lệnh chờ hết hạn thì huỷ), `packages/sim/src/actions/header.test.ts`.

**Dễ vỡ / lưu ý:**
- Đội có người chơi chỉ người đang điều khiển đánh đầu (xem mục 9).
- Đánh đầu lặp mỗi tick bị chặn bởi khoá chạm `touch: 'header'` còn hạn (`aerialLocked`), test trong `header.match.test.ts`.

### 9. Đội có người chơi không tự đánh đầu

**Hành vi:** trong đội có người chơi, cả đồng đội do máy điều khiển cũng không tự đánh đầu hay sút một chạm bóng bổng. Chỉ người đang điều khiển mới làm việc đó. Đội máy và chế độ autopilot vẫn tự đánh đầu, khi có lý do (mục 26).

**Code:** `packages/sim/src/match.ts`: `aerialOk` = `human[p.team] === null` (và các điều kiện khoá, người vừa thực hiện tình huống cố định).

**Hằng số chỉnh:** không có.

**Test bảo vệ:** `packages/sim/src/actions/header.match.test.ts` ("đội có người chơi: đồng đội máy gần bóng bổng không tự đánh đầu").

**Dễ vỡ / lưu ý:** đổi điều kiện `aerialOk` là thay đổi lớn về trải nghiệm, phải kiểm cả trận có người và trận autopilot.

### 10. Nhận bóng mượt và tư thế đỡ bóng

**Hành vi:** bóng vào chân không dính thẳng. Trong 0,15 s (9 tick) bóng được nội suy từ chỗ chạm về điểm dẫn bóng. Khi đang đỡ, người nhận chạy chậm hơn (còn 50% tốc độ). Trên render, chân nâng lên đỉnh đúng lúc bóng tới, rồi hạ xuống.

**Code:** `packages/sim/src/match.ts` (`firstTouch`, đoạn nội suy trong bước bóng sống), `apps/web/src/game/three/playerModel.ts` (`receiveAmp`, `receivePose`, `RECEIVE_*`).

**Hằng số chỉnh:**
- Sim: `RECEIVE_TICKS` = 9 (tick), `RECEIVE_MOVE_SCALE` = 0.5.
- Render: `RECEIVE_UP_SEC` = 0.15, `RECEIVE_HOLD_SEC` = 0.08, `RECEIVE_DOWN_SEC` = 0.25, `RECEIVE_THIGH_Z` = 0.5.

**Test bảo vệ:** `packages/sim/src/actions/header.match.test.ts` ("đỡ bóng: bóng nội suy mượt, tới điểm dẫn bóng sau 9 tick"), `apps/web/src/game/three/playerModel.test.ts`.

**Dễ vỡ / lưu ý:** `RECEIVE_TICKS` (sim) và `RECEIVE_UP_SEC` (render) phải khớp nhau, cùng khoảng 0,15 s. Đổi một bên thì đổi bên kia.

### 11. Móc bóng chỉ khi quay lưng về khung thành

**Hành vi:** móc bóng (volley/scissor) bổng chỉ thử khi cầu thủ quay lưng về khung thành. Xác suất thử tăng theo chỉ số Sút từ 70 đến 99.

**Code:** `packages/sim/src/actions/volley.ts` (`tryScissor`, `scissorChance`), gọi từ `packages/sim/src/match.ts`.

**Hằng số chỉnh:**
- `SCISSOR_MAX_FACING_DOT` = -0.3: dot(hướng mặt, hướng tới khung) phải nhỏ hơn ngưỡng này.
- `SCISSOR_MIN_SHOOTING` = 70, `SCISSOR_CHANCE_RANGE` = [0.2, 0.55].
- `SCISSOR_REACH` = 1 (m), `SCISSOR_MAX_Z` = 1.9 (m), `SCISSOR_ERROR_MULT` = 1.8.

**Test bảo vệ:** `packages/sim/src/actions/volley.test.ts`.

**Dễ vỡ / lưu ý:** dấu của dot dễ đảo. Quay lưng thì dot âm. Đổi ngưỡng là đổi tần suất móc bóng của cả người chơi và máy.

### 12. Hàng rào đá phạt

**Hành vi:** đá phạt cách khung trong 30 m (góc đủ mở) thì đội phòng ngự xếp hàng rào 2 đến 4 người tuỳ khoảng cách. Hàng rào cách bóng 9,15 m trên đường bóng tới khung, lệch về cột gần, cách nhau 0,6 m, quay mặt về bóng và đứng yên tới khi bóng được đá. Thủ môn đứng lệch về phía không có rào. Hàng rào cản bóng bằng va chạm bóng với thân người (xem dưới).

**Code:** `packages/sim/src/rules/wall.ts` (`buildWall`), `packages/sim/src/rules/restarts.ts` (`setupRestart` gắn `restart.wall`, `holdRestart` giữ từng ô), `packages/sim/src/types.ts` (`WallSlot`, `Restart.wall`). Va chạm bóng với thân người: `rules/possession.ts` (`bodyBlock`), gọi ở `match.ts` bước 6 ngay sau `findCapturer`.

**Hằng số chỉnh:**
- `WALL_DISTANCE` = 9.15 (m), `WALL_SPACING` = 0.6 (m).
- `WALL_TIERS` = [[20, 4], [25, 3], [30, 2]]: khoảng cách tới số người.
- `WALL_MIN_OPENING` = 0.5: góc tới khung đủ mở (≈ 60°).
- `BODY_HEIGHT` = 1.9 (m, đáy bóng thấp hơn thì chạm thân, cao hơn bay qua đầu), `BODY_BLOCK_MIN_SPEED` = 3 (m/s), `BODY_RESTITUTION` = 0.35, `BODY_KEEP_VZ` = 0.5 (possession.ts).

**Test bảo vệ:** `packages/sim/src/rules/wall.test.ts` (4 test: vị trí và mặt; số người theo khoảng cách và xa 40 m không xếp; thủ môn lệch phía, rào đứng yên tới khi đá; sút thấp vào rào bị chặn, vọt qua đầu đi tiếp), `packages/sim/src/rules/possession.test.ts` (`bodyBlock`).

**Dễ vỡ / lưu ý:**
- Người đang điều khiển nếu là thành viên hàng rào vẫn bị giữ ở ô đó. Đã chấp nhận (chú thích trong `types.ts`).
- Vị trí thủ môn trong `buildWall` là hằng cứng (`goal.x - sign * 0.8`, `-side * GOAL_WIDTH * 0.25`).
- Đổi `WALL_TIERS` hay hình học hàng rào đổi golden hash.
- `bodyBlock` chỉ chạy khi `findCapturer` trả null (không ai khống chế): người trong bán kính khống chế vẫn bắt/hỏng bóng theo luật cũ (`MISCONTROL_*`). Áp cho mọi cầu thủ ngoài sân (không chỉ hàng rào), trừ thủ môn, người đang bị khoá chạm và người nằm sân; chạm thân thì người đó thành người chạm cuối (`lastTouchTeam`), bị khoá chạm `KICK_LOCK_TICKS` và `lastShot = null`. Chạm tay không xét.
- Bóng ở độ cao 1–1,9 m (quá `CONTROL_HEIGHT`) mà không bị đánh đầu cũng bật khỏi thân, trừ bóng đang rơi ≤ 1,5 m không phải cú sút thì được đỡ ngực (mục 26).

### 13. Đồng đội xâm nhập vòng cấm khi dẫn bóng ở cánh

**Hành vi:** đội đang tấn công, người giữ bóng ở hành lang cánh và trong 1/3 cuối sân: 3 tiền đạo/tiền vệ trên cùng chạy vào vòng cấm (cột gần, cột xa, điểm penalty) để đón cross. Một người hỗ trợ gần lùi về chuyền. Đội không dồn về phía bóng quá mức.

**Code:** `packages/sim/src/ai/team.ts` (`planTeam`, nhánh `wing`).

**Hằng số chỉnh:**
- `WING_BAND` = 7 (m): bề rộng hành lang cánh tính từ biên.
- `BOX_THIRD` = 20 (m): cách vạch cuối tối đa để tính là 1/3 cuối.
- `BOX_RUNNERS` = 3, `BOX_SPOTS` (điểm đón tương đối), `SUPPORT_GAP` = 7 (m).
- `followY` = 0.1 khi cánh (thay cho `BALL_FOLLOW_Y` = 0.35).

**Test bảo vệ:** `packages/sim/src/match.wing.test.ts`.

**Dễ vỡ / lưu ý:** nhánh chỉ bật khi `mode === 'attack'`, không bóng chết và đúng đội giữ bóng. Đổi `WING_BAND` hay `BOX_THIRD` thì đội hình AI đổi toàn bộ, không chỉ tình huống cánh.

### 13b. AI tạt có chủ đích từ cánh: cột gần / cột xa / sệt

**Hành vi:** cầu thủ AI cầm bóng ở hành lang cánh, 1/3 cuối, có đồng đội trong/sát vòng cấm thì tạt thay vì rê. Ba kiểu:
- **Sệt** (căng / trả ngược, hành động chuyền `ground` vào chân, đón trước theo đà chạy): đường lăn không bị đối thủ nào chắn (thủ môn cũng tính), người nhận cách hậu vệ >= `PRESSURE_DIST`, cách tối đa 28 m, và trống không kém người trống nhất quá `CROSS_GROUND_BIAS`.
- **Bổng cột gần** (người nhận cùng phía bóng, hoặc đứng giữa) / **cột xa** (phía đối diện): điểm rơi kéo ngang một nửa về cột đó. Chọn người mà cả chỗ đứng lẫn điểm rơi xa hậu vệ nhất.

Mỗi lượt cầm bóng có một roll tất định (hash của `ownerSinceTick` và chỉ số người cầm, không tiêu rng); tạt khi roll < `crossRate` x (0,5 + passing/200). Roll cố định trong lượt nên đã quyết tạt thì không quay lại rê; kiểu tạt tính lại mỗi tick theo vị trí (đường sệt bị chắn giữa lúc xoay người thì đổi sang bổng). Sút tốt vẫn ưu tiên hơn tạt.

**Code:** `packages/sim/src/ai/player.ts` (`crossOption`, `decideCarrier`), `ai/difficulty.ts` (`crossRate`), `match.ts` (truyền `crossRoll`, `crossRate`).

**Hằng số chỉnh:** `crossRate` = 0,3 (Dễ), 0,6 (Khó), 0,5 (teammate, proxy); `CROSS_WING_BAND` = 7, `CROSS_THIRD` = 20 (khớp `WING_BAND`, `BOX_THIRD`), `CROSS_BOX_MARGIN` = 2, `CROSS_MIN_DIST` = 6, `CROSS_AHEAD` = 1,5, `CROSS_LEAD_SEC` = 0,5, `CROSS_GROUND_BIAS` = 1 (m; tăng thì tạt sệt nhiều hơn).

**Test bảo vệ:** `packages/sim/src/ai/player.test.ts` (nhóm "tạt từ cánh").

**Dễ vỡ / lưu ý:** đổi `crossRate` hay hằng vùng đổi golden hash và số bàn TB. Hằng vùng tạt chép riêng khỏi team.ts, phải đổi cùng nhau.

### 14. Camera phạt đền kiểu truyền hình, ẩn cầu thủ chắn khung

**Hành vi:** phạt đền (cả đội khách và loạt luân lưu) dùng góc truyền hình: camera sau người sút, cao, lệch một bên, nhìn về khung. Cầu thủ đứng giữa camera và khung bị ẩn, trừ người sút và thủ môn.

**Code:** `apps/web/src/game/render/camera.ts` (`setPieceCamera`, `penaltyCamera`, `penaltyBlockers`), `apps/web/src/game/three/MatchRenderer.ts` (gọi `penaltyBlockers` và `setPieceCamera`).

**Hằng số chỉnh:**
- `PEN_BACK` = 8 (m), `PEN_HEIGHT` = 3.2 (m), `PEN_SIDE` = 1.8 (m).
- `PEN_AHEAD` = `PENALTY_SPOT_DIST`, `PEN_LOOK_Y` = 0.6.
- `PEN_BLOCK_RADIUS` = 1.5 (m, export).

**Test bảo vệ:** `apps/web/src/game/render/camera.test.ts` (dùng góc phạt đền cho cả đội khách và khi autopilot; ẩn người đứng trên đường nhìn, giữ người sút và thủ môn).

**Dễ vỡ / lưu ý:** đây là render, không đổi luật. Camera luôn lệch về phía +z để mọi hướng sân giống nhau.

### 15. Thủ môn ôm bóng: kẹp vòng cấm, W thả bóng, tư thế ôm

**Hành vi:** thủ môn cầm bóng bằng tay không rời được vòng cấm nhà. Muốn ra thì bấm W để thả bóng xuống chân; sau đó không được cầm tay lại cho tới khi người khác chạm bóng. Giữ bóng quá 10 s thì máy tự phát bóng như thủ môn AI. Khi chạy, thân trên ôm bóng trước ngực.

**Code:** `packages/sim/src/match.ts` (`clampToOwnPenaltyArea`, `keeperHoldsNow`, nhánh W trong bước người chơi, `backPass`), `packages/sim/src/rules/fouls.ts` (`isKeeperHandling`), `packages/sim/src/rules/limits.ts` (`KEEPER_HOLD_MAX_TICKS`), `apps/web/src/game/three/playerModel.ts` (`KEEPER_HOLD_SEC`, clip `gk_catch`, `CARRY_LOWER`), `apps/web/src/features/play/screens.tsx` (gợi ý phím W).

**Hằng số chỉnh:**
- `KEEPER_AREA_MARGIN` = 1 (m, `packages/sim/src/match.ts`): biên an toàn trong vòng cấm để bóng trong tay vẫn nằm trong vòng cấm.
- `KEEPER_HOLD_MAX_TICKS` = 10 s (`packages/sim/src/rules/limits.ts`).
- `KEEPER_HOLD_SEC` = 0.9 (render): khung cuối của clip `gk_catch`.

**Test bảo vệ:** `packages/sim/src/match.gkhold.test.ts` (giữ mũi tên ra ngoài 3 s vẫn trong vòng cấm; bấm W thì bóng xuống chân và dẫn ra được; người chơi giữ mũi tên về sân đối thủ 3 s dừng ở vạch giữa sân).

**Dễ vỡ / lưu ý:**
- `backPass` là trạng thái qua các tick. Đổi chỗ đặt hay xoá nó ảnh hưởng `isKeeperHandling` và `keeperClaim` (thủ môn băng ra bắt bóng bổng).
- Mọi thay đổi `backPass` cần chạy lại `match.gkhold.test.ts`.

### 16. Giao bóng: mọi cầu thủ kẹp phần sân nhà

**Hành vi:** từ lúc chờ giao bóng tới khi bóng được đá, mọi cầu thủ (kể cả người chơi đang điều khiển) đứng ở phần sân nhà. Không ai vượt vạch giữa sân.

**Code:** `packages/sim/src/rules/restarts.ts` (`keepOwnHalf`, gọi trong `holdRestart` khi `restart.type === 'kickoff'`).

**Hằng số chỉnh:** `CENTER_CIRCLE_RADIUS` = 6 (m, `packages/sim/src/pitch.ts`) là bán kính vòng tròn giữa sân, dùng cho khoảng cách giữ.

**Test bảo vệ:** không có test riêng cho `keepOwnHalf`. Test gián tiếp: `packages/sim/src/match.gkhold.test.ts` (test "dừng ở vạch giữa sân").

**Dễ vỡ / lưu ý:** `keepOwnHalf` không chỉ đặt lại vị trí mà còn bỏ vận tốc hướng sang đối phương. Lý do xem commit `9f2f4c0`.

### 17. Clip đi/chạy hai dáng, quay người, chạy chéo, đỡ bóng bằng clip

**Hành vi:** chỉ ở render, không đụng sim. Mỗi cầu thủ có một trong hai dáng chạy (`run` / `run_alt`), chọn tất định theo hash id nên hai máy PvP và các lần xem lại giống nhau. Đổi hướng gấp từ 60° thì phát clip quay trái/phải, từ 135° thì quay đầu 180°. Chân đang nhịp chạy mà tốc độ còn thấp (xuất phát sau giao bóng), hoặc đang chạy mà rẽ dưới 135°, thì chỉ xoay người, không chen clip quay (bị cắt sau ~0,2 s, nhìn như nháy); đỡ bóng cũng vậy. Hướng chạy lệch 30–60° so với mặt thì dùng clip chạy chéo. Đỡ bóng: bóng cao hơn đùi thì đỡ bằng gối, thấp thì má trong hoặc giữ bóng; đang chạy nhanh thì dùng tư thế dựng bằng code (mục 10) để khỏi khựng.

**Code:** `apps/web/scripts/build-player-model.mjs` (nạp clip, mirror trái-phải, bỏ xoay dọc hông), `apps/web/src/game/render/animation.ts` (`runStyleFor`, `turnClipFor`, `locomotionFor`), `apps/web/src/game/three/playerModel.ts` (`receiveClipFor`, logic chọn clip trong `ModelActor`).

**Hằng số chỉnh:**
- `TURN_MIN` = 60°, `TURN_180_MIN` = 135° (`animation.ts`).
- `STRIDE_DWELL_SEC` = 0.5: giữ clip bước tối thiểu, chống nhấp nháy giữa đi/chạy.
- `TURN_COOLDOWN_SEC` = 0.5, `TURN_MIN_SPEED` = 1.2.
- `RECEIVE_CLIP_MAX_SPEED` = 2.5: nhanh hơn thì đỡ bóng bằng tư thế code.

**Test bảo vệ:** `apps/web/src/game/render/animation.test.ts` (dáng chạy, clip quay, chạy chéo), `apps/web/src/game/three/playerModel.test.ts` (chọn clip đỡ bóng).

**Dễ vỡ / lưu ý:** FBX gốc ở `assets-src/mixamo/extra/` (gitignore), máy mới phải chép lại rồi `pnpm assets`. Thiếu clip nào thì `turnClipFor` trả null và cầu thủ chỉ xoay người như cũ. Không dùng `Math.random` khi chọn clip, vì PvP và replay cần kết quả giống nhau.

### 18. Thanh lực chuyền: giữ S/A/W để nạp, nhả mới chuyền

**Hành vi:** đã có từ PRD §5 (đổi 2026-10-14), đừng làm lại. Cầu thủ người chơi đang giữ bóng bấm S (chuyền sệt), A (chuyền bổng) hoặc W (chọc khe; W + phím phụ = chọc khe bổng) thì bắt đầu nạp lực, giữ thì lực tăng, nhả mới chuyền. Giữ dưới 6 tick tính là bấm nhanh, lực 0, chuyền y như trước khi có thanh lực. Lực cao thì ưu tiên người nhận xa hơn và bóng sệt căng hơn. Đang nạp sút D thì không bắt đầu nạp chuyền. Mất bóng (xoay gắt tuột bóng) hay thủ môn ôm bóng quá hạn thì huỷ lượt nạp. Thủ môn ôm bóng bấm W là thả bóng xuống chân, không phải chọc khe (mục 15). Đá phạt, phạt góc, phát bóng, giao bóng dùng cùng cơ chế nạp (commit a3d4b58); ném biên có thanh lực riêng (mục 6). AI không nạp, tự chọn lực.

**Code:** `packages/sim/src/actions/pass.ts` (`passPower`, hằng `PASS_*`), `packages/sim/src/match.ts` (nhánh "S/A/W: bấm bắt đầu nạp lực" trong vòng lặp đội người chơi; `releasePass` cho tình huống cố định), `packages/sim/src/types.ts` (`MatchState.passCharge`), `apps/web/src/game/render/view.ts` (`chargeMeter` vẽ thanh cho `ground`/`lob`/`through`), `apps/web/src/i18n/vi.ts` (`tut.pass.title`, `hud.powerTitle`).

**Hằng số chỉnh (`pass.ts`):**
- `PASS_TAP_TICKS` = 6: giữ ngắn hơn là bấm nhanh (lực 0).
- `PASS_FULL_CHARGE_TICKS` = 48 (0,8 s): đầy thanh.
- `PASS_POWER_PREF_DIST` = 30 m (lực đầy), khoảng cách ưu tiên ngắn nhất 8 m (lực 0); `PASS_POWER_DIST_WEIGHT` = 0.03.
- `PASS_POWER_ARRIVAL_BONUS` = 6 m/s: cộng vào vận tốc bóng sệt tới chân người nhận khi lực đầy.

**Test bảo vệ:** `packages/sim/src/match.test.ts` ("lực chuyền (giữ S/A, nhả mới chuyền)", bấm nhanh chuyền ở tick nhả), `packages/sim/src/match.pvp.test.ts` (nạp lực hai đội độc lập), `packages/sim/src/match.fouls.test.ts` (nạp lực ở đá phạt), `apps/web/src/game/render/view.test.ts` (thanh lực).

**Dễ vỡ / lưu ý:**
- Chuyền xảy ra ở tick **nhả** phím, không phải tick bấm. Test hay script bấm phím chuyền phải giữ ít nhất 1 tick rồi nhả.
- `passCharge` nằm trong `MatchState` (được băm): đổi hằng `PASS_*` đổi golden hash, chạy thêm `test:slow` và `balance`.
- Không đổi `PlayerInput` để có thanh lực: thời gian giữ suy ra từ trạng thái phím qua các tick, nên replay và giao thức PvP giữ nguyên.

### 19. Thống kê trận (người ghi bàn, kiến tạo, cú sút, trúng đích, kiểm soát bóng, bản đồ nhiệt)

**Hành vi:** sim ghi `MatchState.stats` cho màn kết quả (trận máy; PvP cũng có số liệu vì chạy cùng `stepBoth`).
- **Sút trúng đích** (`isOnTarget`): lúc bóng rời chân, đường bay thẳng vào trong hai cột và dưới xà ở vạch cuối khung thành đối phương. Bóng vào lưới hoặc bị thủ môn cản đều tính vì đã hướng vào khung.
- **Kiểm soát bóng:** số tick có người giữ bóng (`ballOwnerId`) khi `phase === 'play'`; bóng tự do không tính cho đội nào. Tỉ lệ = tick đội mình / tổng hai đội (web: `possessionPercent`, chưa ai giữ thì 50–50).
- **Người ghi bàn / kiến tạo:** người chạm bóng cuối (dẫn bóng, hoặc `kickLock` đổi) là người ghi bàn; người chạm trước đó cùng đội trong `ASSIST_MAX_TICKS` là người kiến tạo. Đội kia chạm cuối thì là phản lưới, không có kiến tạo.
- **Cú sút:** thủ môn phát bóng, ném, goal kick không cộng vào `shots` (hàm `addShot(shots, team, kicker)` bỏ qua kicker `GK`, trừ phạt đền). Vẫn đặt `lastShot` như cũ để thủ môn đối phương phản ứng: đừng bỏ `lastShot` của cú đá thủ môn, sẽ đổi hành vi sim và golden hash.
- **Bản đồ nhiệt:** 4 lần/giây (`HEAT_SAMPLE_TICKS`), khi `phase === 'play'` và không ở quãng dừng / luân lưu, cộng vị trí cầu thủ (trừ thủ môn) vào lưới 12 × 8 ô của đội. Toạ độ xoay theo `attackSign` nên đội nào cũng tấn công về col lớn ở cả hai hiệp. Web: thu gọn trong màn kết quả (đá máy và PvP), đội mình tấn công lên, đối phương tấn công xuống; độ đậm so với ô đông nhất của đội đang xem. PvP vào lại giữa trận có đủ số liệu vì `replayToState` chạy lại qua `step`. Không gửi lên server.

**Code:** `packages/sim/src/stats/matchStats.ts` (`trackStats`, `isOnTarget`, `sampleHeat`); `features/play/HeatMap.tsx` + `heatmap.css`, gọi trong `stepBoth` (`match.ts`); kiểu `MatchStats`/`GoalRecord` ở `types.ts`. Web: `toHudSnapshot` (`hud.ts`), `ResultScreen` (`screens.tsx`), tên cầu thủ ở `MatchResultView` (`PlayPage.tsx`).

**Hằng số chỉnh:** `ASSIST_MAX_TICKS` = 10 s (`matchStats.ts`).

**Test bảo vệ:** `packages/sim/src/stats/matchStats.test.ts` (trúng đích, kiến tạo, bàn khớp tỉ số, thủ môn phát bóng không là cú sút), `apps/web/src/features/play/MatchHud.test.tsx` (màn kết quả), `stats/heatmap.test.ts`, `features/play/HeatMap.test.tsx`.

**Dễ vỡ / lưu ý:** `stats` nằm NGOÀI `stateHash`, đừng đưa vào hash (sẽ đổi golden hash). Số liệu suy từ chênh lệch hai state liên tiếp nên không đổi hành vi sim. Giới hạn: `isOnTarget` bỏ qua xoáy và sức cản; luân lưu không tính vào sút/bàn; người vừa mất bóng có thể bị tính là người chạm cuối.

### 20. Quãng dừng sau bàn thắng và sau phạm lỗi

**Hành vi:** bàn thắng: sim dừng 2 s (cầu thủ phanh dần tại chỗ, bóng rung lưới, đồng hồ trận và input đứng) rồi mới xếp giao bóng. Phạm lỗi (kể cả chạm hai lần): dừng 1 s rồi mới xếp đá phạt / phạt đền, nên clip xoạc / ngã phát ở chỗ cũ. Luân lưu không có quãng dừng. Hết hiệp ngay sau bàn thắng phút chót: hết quãng dừng rồi mới thổi còi. Thay người chỉ mở khi tình huống đã xếp (bóng chưa tính là chết trong quãng dừng).

**Code:** `packages/sim/src/match.ts` (`enterPause`, `stepPause`, nhánh `deadPause` trong `advance`, `runClock`, `trackShot`, `nextDeadline`; điểm vào ở `exitPlay` và `enterFoul`, `trackDoubleTouch`), `packages/sim/src/types.ts` (`MatchState.deadPause`), web: `MatchRenderer.ts` (`onGoal`, `syncFoulCall`, `finishReplay` chạy nốt quãng dừng), `render/transition.ts`, `render/replay.ts`.

**Hằng số chỉnh:** `GOAL_PAUSE_TICKS` = 2 s, `FOUL_PAUSE_TICKS` = 1 s (`rules/restarts.ts`). `readyTick` giờ tính từ lúc xếp xong (không còn cộng thời gian giữ hình bàn thắng / phạm lỗi, `GOAL_HOLD_TICKS` và `FOUL_HOLD_TICKS` đã bỏ). `REPLAY_START_TICKS` (web) = 110 tick: phát lại bắt đầu gần hết quãng dừng để thấy ăn mừng (mục 30); đoạn phát lại vẫn chỉ tới `REPLAY_AFTER_TICKS` = 50 tick sau bàn thắng.

**Test bảo vệ:** `match.limits.test.ts` (nhóm "quãng dừng sau bàn thắng"), `match.fouls.test.ts` ("quãng dừng"), `render/transition.test.ts`.

**Dễ vỡ / lưu ý:**
- Trong quãng dừng `phase` vẫn là `play`, `restart` là null, `ballDead` false: test phải chạy hết `deadPause` (helper `settle`) trước khi kiểm tra `restart`.
- Web không còn CutHold cho bàn thắng / phạm lỗi (sim tự dừng); CutHold chỉ còn cho bóng ra biên. PvP hiện quãng dừng tự nhiên vì không có phần giữ hình phía client.
- Người nhận thẻ đỏ rời sân ngay lúc phạm lỗi (đầu quãng dừng).

### 21. Tự đổi người đón bóng bổng

**Hành vi:** đội có người chơi (cả hai bên PvP): khi bóng bổng bay tự do (đỉnh cao >= 1,5 m), tự chuyển quyền điều khiển sang người nhận dự kiến, hoặc cầu thủ ngoài sân gần điểm rơi nhất nếu gần hơn người đang điều khiển ít nhất 1,5 m. Chỉ xét một lần mỗi đường bóng (`aerialSwitched`, reset khi có người giữ bóng hoặc bóng lăn đất). Không đổi khi đang giữ nút đổi người/chuyền/D, đang nạp lực hay có lệnh chờ đánh đầu.

**Code:** `packages/sim/src/match.ts`: bước 1b trong `stepPlay`, `aerialLanding` (mô phỏng `stepBall` tìm điểm rơi), `AERIAL_SWITCH_MARGIN`, `AERIAL_MIN_APEX`; cờ `aerialSwitched` trong `MatchState`.

**Test bảo vệ:** `packages/sim/src/actions/aerialSwitch.test.ts`.

**Dễ vỡ / lưu ý:** nếu bị chặn bởi nút đang giữ thì tick sau thử lại (cờ chưa đặt). Điểm rơi tính bằng chính vật lý bóng nên đổi `physics/ball.ts` là đổi hành vi này. Đã chuyền có người nhận thì `controlledId` vốn đã đổi ngay lúc đá (5.17).

### 22. Tắc đứng có pha ra chân, phạm lỗi cần va chạm (F1) và không tự mất bóng (F5)

**Hành vi:** giữ D khi đối thủ dẫn bóng và bóng trong tầm tắc đứng (`standTackleReachFor`): người tắc bắt đầu ra chân (`standTackle[id] = { startTick, dir }`, `dir` chốt lúc bắt đầu), 18 tick (0,3 s) bước nhẹ theo `dir` (không điều khiển được), tới tick `startTick + 18` mới tính kết quả bằng hình học (`resolveStandTackle`): chân là đoạn dài `standTackleReachFor` từ tâm người tắc theo `dir`.
- Chân chạm bóng (`STAND_TACKLE_BALL_REACH`) → tung `standTackleWinChance`; thắng giành bóng. Thua tung: phạm lỗi nếu chân/thân cũng chạm người dẫn bóng, không thì `failed` (hồi chiêu).
- Không chạm bóng nhưng chân/thân chạm người dẫn bóng → phạm lỗi (`fromBehind` nếu đứng sau lưng, không thô bạo). Không chạm gì → `failed`, kể cả từ phía sau.
- Người tắc không bấm D / đứng yên không bao giờ gây phạm lỗi. Đã bỏ `STAND_TACKLE_FOUL_CHANCE` (tung xác suất không cần va chạm). Xoạc (A, `resolveTackle`) giữ nguyên.
- AI người áp sát (vai `press`, bước 2c) cũng bắt đầu ra chân rồi mới có kết quả (không tắc tức thì, vẫn không bắt đầu khi đứng sau lưng người dẫn bóng hay khi thủ môn đang ôm bóng).
- **Nguyên nhân F5:** bước 2c từng chạy cả cho đội người chơi: đồng đội do máy điều khiển có vai `press` tự tắc đứng người dẫn bóng của đội máy, thắng thì `ballOwnerId = presser.id` và `controlledId` nhảy sang người đó — người chơi không bấm gì mà bóng "dính" sang đội mình. Test `match.standtackle.test.ts` (bỏ điều kiện chặn thì đỏ: `home-P2` có `standTackle`). Đã loại trừ: `findCapturer`/`controlRadiusAt` và `bodyBlock` chỉ chạy khi bóng tự do (bước 6, `!owner`), bóng đang có chủ dính chân qua `dribbleBall` nên không bị chúng giật. Cách sửa: đội người chơi (`isHuman` và không autopilot) thì đồng đội máy không tự tắc; muốn giành bóng phải tự giữ D. Chọn cách này vì nhỏ nhất và đúng nguyên tắc "đổi chủ chỉ khi có tắc/xoạc/va chạm thật do người chơi gây ra". Lưu ý: người dẫn bóng AI có thể tự chuyền/đá nhẹ rồi người đứng sát nhặt bóng tự do — đó là quyết định của AI, không phải giật bóng.
- Render: bắt đầu ra chân phát clip `pass` (hoặc `pass_l`) làm động tác ra chân (không cần clip Mixamo mới); người bị phạm lỗi phát `trip` ngay lúc quãng dừng `deadPause` bắt đầu (trước đây chỉ khi tình huống đã xếp).

**Code:** `packages/sim/src/actions/tackle.ts` (`resolveStandTackle(players, tackler, dir, ball, ownerId, rng)`), `match.ts` (bắt đầu ra chân người chơi ở nhánh giữ D bước 2; chốt kết quả + bắt đầu AI ở bước 2c; bước di chuyển `lunge`), `types.ts` (`MatchState.standTackle`, lọc theo tick như `standTackleCooldown`), web: `render/animation.ts`.

**Hằng số chỉnh (`stats/params.ts`):** `STAND_TACKLE_WINDUP_TICKS` = 18, `STAND_TACKLE_LUNGE` = 0,5, `STAND_TACKLE_BALL_REACH` = 0,35 m, `STAND_TACKLE_BODY_MARGIN` = −0,2 m (chân chạm người khi tâm người cách đoạn chân ≤ `PLAYER_RADIUS` + margin; hoặc hai thân chạm nhau ≤ 2×`PLAYER_RADIUS`). Cân bằng (100 trận, `pnpm --filter @pitch/sim balance`): thắng Dễ 80% → 90%, thắng Khó 14% → 14%; phạm lỗi đội Dễ ~0,8 → ~1,3 / trận.

**Test bảo vệ:** `actions/tackle.test.ts` (hình học), `match.contain.test.ts` (nhóm "pha ra chân": đúng tick, đứng yên không lỗi, hụt kể cả từ sau), `match.standtackle.test.ts` (AI ra chân, F5), `render/animation.test.ts`.

**Dễ vỡ / lưu ý:**
- Đổi tầm/hit-box tắc đổi tỉ lệ phạm lỗi mạnh (thua tung + chạm người = phạm lỗi): chạy `pnpm balance` sau khi sửa. Golden hash đổi.
- `dir` chốt lúc bắt đầu nên người dẫn bóng chạy thoát trong 0,3 s thì tắc hụt (cố ý).
- Nếu sau này muốn đồng đội máy của đội người chơi tự phòng ngự thì phải cho họ qua pha ra chân và KHÔNG tự đổi `controlledId` khi thắng.

### 23. Chạy đà phạt đền: đi chậm rồi tăng tốc (F3)

**Hành vi:** người sút phạt đền (trong trận và luân lưu) chờ lùi sau bóng `PENALTY_STANDOFF` = 3,6 m (sân thu nhỏ: chấm 8 m, vòng cấm 12 m, nên vẫn trong vòng cấm). Nhả D (máy: tự bắt đầu) thì lấy đà `PENALTY_RUNUP_TICKS` (1,6 s, không đổi): quãng đã chạy = W·t + (1−W)·t³ với `PENALTY_WALK_SHARE` W = 0,3, nên đầu pha đi bộ ~0,6 m/s, cuối pha chạy ~4,6 m/s (trên `RUN_MIN_SPEED` 4 của web) — chân chạm bóng khi đang chạy. Tick bóng rời chân vẫn là `releaseTick`, render không lệch sim.

**Code:** `packages/sim/src/rules/restarts.ts` (`penaltyGap`, `penaltyRunUpSpeed`, nhánh người thực hiện trong `holdRestart`: `vel` = đạo hàm quãng chạy để web tự chọn clip đi → chạy).

**Test bảo vệ:** `match.limits.test.ts` ("máy đá phạt đền…": tốc độ đầu < 1,5 m/s, cuối > 4 m/s, không giảm), `rules/shootout.test.ts` (người sút đứng sẵn trong `PENALTY_STANDOFF`).

**Dễ vỡ / lưu ý:** đổi `PENALTY_STANDOFF` / `PENALTY_WALK_SHARE` đổi golden hash; standoff lớn hơn ~4 m thì người sút đứng ra ngoài vòng cấm và có thể che camera phạt đền. Không dùng `**` trong sim (luật lint tất định).
### 24. Model cầu thủ dựng bằng Blender (F8): vùng màu theo slot, tóc/râu/dáng mặt/dáng người theo miniface

**Hành vi:** có `assets-src/player-mesh/player-mesh.glb` thì `pnpm assets` thay lưới Y Bot bằng lưới Blender (MPFB, đồ bóng đá, ~8k tam giác thân) + 8 mesh tóc `hair_0..7` + 4 mesh râu `beard_1..4`. Trận hiện tóc `hair_<hairStyle>` và râu `beard_<beard>` của `avatarSpec(avatarSeed ?? playerId)` (khớp miniface thẻ), ẩn các mesh còn lại. `faceWidth` = co ngang xương `mixamorigHead` (17,5/18,8/20 → 0,93/1/1,06, tóc và râu theo cùng), `jawRatio` = shape key `jaw` −1/0/1 (thân + râu). Dáng người = shape key `build_heavy` mức 0 / 0,5 / 1 theo `avatarBuild(seed)` (băm riêng, không đụng thứ tự rút của `avatarSpec`; chỉ hiển thị, sim không đổi). Số áo là lưới chia ô ôm theo lưng từng dáng (`backPlateGeometry`, cách lưng 1,2 cm). Thiếu file thì giữ lưới Y Bot và cách đoán vùng theo độ cao như cũ.

**Code:**
- Blender: `assets-src/player-mesh/build_kit.py` (giảm lưới, vùng `kit_*`), `build_hair.py` (vỏ tóc/râu cắt theo đường đồng mức chân tóc, viền được giữ khi decimate), rồi `build_shapes.py` (shape key, lưu `player-mesh-kit.blend`, xuất `player-mesh.glb`). Chạy lại: mở `player-mesh.blend`, chạy lần lượt 3 script. Sau đó `smooth_seat.py` (áo phủ thẳng qua mông, F22) và `build_muscle.py -- xuat` (thêm cơ vai, ngực, lưng, tay, chân rồi lưu + xuất lại, F25; độ dày chỉnh trong `amount`, mỗi lưới chỉ chạy một lần). File `.blend`/`.glb` không commit (gắn armature Y Bot của Mixamo).
- `apps/web/scripts/build-player-model.mjs` (`useBlenderMesh`): gắn lưới mới vào **khung xương FBX Y Bot** theo tên xương (khung xương glb của Blender có trục xương khác, clip Mixamo sẽ méo), đặt đỉnh theo toạ độ thế giới lúc nghỉ rồi bind lại. Slot vật liệu → `aRegion` = vùng + 1 (`SLOT_REGION`; 7 = mắt). Shape key đi theo (độ dời chỉ xoay + co); thân gộp 1 geometry, không simplify thêm (material `kit`).
- `apps/web/src/game/three/playerModel.ts`: shader `kitColor()` đọc `_aregion` (GLTFLoader hạ chữ thường `_AREGION`), 0 thì `bodyRegionFrag(aRestPos)`; vùng ≥ 6 = `EYE_RGB`. `setAvatarSeed` bật/tắt `hair_k` / `beard_k`.

**Giới hạn:** thân ≤ 8k (đang 7814), tổng ≤ 10k tam giác/người (tóc 0,7k, râu ≤ 0,5k). Thêm 1–2 draw call/người.

**Test bảo vệ:** `playerModel.test.ts` (chọn tóc/râu, dáng mặt, dáng người tất định và riêng từng bản clone; số áo bám lưng theo dáng; shader dùng `aRegion`, thiếu thì `aRestPos`).

**Dễ vỡ / lưu ý:**
- Đổi tên slot trong Blender phải sửa `SLOT_REGION` (pipeline báo lỗi slot lạ). Thêm xương mới không có trong Y Bot → pipeline báo lỗi.
- `mergeGeometries` làm mất `morphTargetsRelative`: quên đặt lại thì thân nổ tung khi `build_heavy` > 0.
- Viền cổ áo cắt theo đường đồng mức `collar()` và áo chỉ nhô 2 mm sát viền (`build_kit.py`): cắt theo bậc tam giác hoặc nhô đủ 12 mm tại viền thì cổ áo răng cưa.
- Râu bám trên `jawline()` (`build_hair.py`, đo trên lưới): hạ mép dưới xuống là râu tràn xuống cổ; decimate râu lưới chia 2 lần thì râu quai nón thủng.
- Clip hiện không có track `scale`; clip mới có track scale ở xương đầu sẽ ghi đè bề ngang mặt.
- Chưa làm: normal map (cố ý không làm).
- **Dễ vỡ, hiệu năng:** `backPlateGeometry` phải tính đỉnh theo xương một lần rồi bắn tia vào lưới tĩnh. Bắn thẳng vào `SkinnedMesh` thì treo trang ~0,7 s mỗi dáng người lúc vào trận, làm mất đếm ngược PvP (bắt được bằng `e2e/pvp.spec.ts` US1).

### 30. Ăn mừng bàn thắng theo thẻ (F17)

**Hành vi:** người ghi bàn ăn mừng trong quãng dừng 2 s sau bàn thắng (trận máy và PvP). 5 kiểu: trượt gối, bật nhảy đấm tay, chỉ tay lên trời, giương cung, `rally` (clip Mixamo). Kiểu chọn theo `avatar_seed` của thẻ: cùng thẻ → cùng kiểu. Phản lưới và luân lưu không ăn mừng. Trận máy: phát lại bắt đầu 1,83 s sau bàn thắng (trước là 0,83 s).

**Code:**
- `assets-src/player-mesh/build_celebrations.py`: chạy ngầm bằng Blender trên `player-mesh-kit.blend`, tư thế viết theo hướng tay + vị trí cổ chân (IK), ra `celebrations.json` (góc so với tư thế nghỉ, không commit). Thêm tham số thư mục sau `--` thì vẽ ảnh xem thử.
- `apps/web/scripts/build-player-model.mjs` (`addCelebrations`): đổi sang góc cục bộ của khung xương FBX. `rallying.fbx` nằm trong `OPTIONAL_CLIPS`.
- Bàn tay: clip Mixamo bỏ track ngón, nên `fingerCurl` đặt tư thế gốc của ngón là khép hờ (`RELAXED`) cho **mọi** clip; ăn mừng ghi đè bằng `lc/li/rc/ri` (độ nắm, ngón trỏ riêng) trong bảng tư thế. Phải gọi khi khung xương còn ở tư thế nghỉ, và khép hờ **sau** khi bind lưới.
- Web: `render/animation.ts` (`CELEBRATE_CLIPS`, `celebrateClipFor`, sự kiện `celebrate`), `three/playerModel.ts` (`celebrate`, `shouldEnd`), `render/replay.ts` (`REPLAY_START_TICKS`, `replayFrames`).

**Test bảo vệ:** `animation.test.ts`, `playerModel.test.ts`, `replay.test.ts` (nhóm F17).

**Dễ vỡ / lưu ý:** thêm hoặc bớt kiểu trong `CELEBRATE_CLIPS` làm nhiều thẻ đổi kiểu. `REPLAY_START_TICKS` phải nhỏ hơn `GOAL_PAUSE_TICKS`. Không đụng sim. Thiếu file clip thì bỏ kiểu đó, không lỗi.
- **Máy quay:** lúc ăn mừng lia vào người ghi bàn (`celebrationCamera`, `celebrantId` trong `MatchRenderer`), dùng chung `setPieceW`/`setPieceCam` với góc sau lưng người đá. Khung giữ lúc khép stinger lấy từ `view`, không phải `cam`, nếu không hình nhảy về góc rộng. Test: `camera.test.ts`.

### 25. Rê bóng có động tác đẩy / kéo bóng (F4)

**Hành vi:** người dẫn (người chơi lẫn AI) đang chạy ≥ 1,5 m/s mà bấm hướng lệch hơn 60° so với mặt thì đẩy bóng sang hướng mới: bóng rời chân 0,3 s (xa nhất thêm ~0,45 m) rồi người đuổi theo. Bấm ngược hẳn (≥ ~154°) thì kéo bóng qua dưới thân về sau rồi xoay người. Trong nhịp đó bóng **vẫn của người dẫn** (không xét bắt bóng / bật thân, F5). Cú chạm **chỉ đổi chỗ bóng nằm giữa hai tick**: đầu mỗi tick bóng được tính lại là sát chân, nên tắc, xoạc, chuyền, sút và AI xử y như không có cú chạm (bóng chuyền/sút đi từ chân, có thể thấy bóng giật về chân một khung). Lý do: cho đối thủ tắc theo bóng đang đẩy thì số lần mất bóng tăng ~20%. Người chưa xoay xong thì bóng chờ ở hướng mới tới 1 s rồi trôi về trước mặt. Cú chạm làm bóng ra ngoài vạch thì bỏ, bóng dính chân như cũ. Thủ môn ôm bóng và lúc đang đỡ bóng (`firstTouch`) không chạm.

**Đổi luật cũ:** người chơi bấm ngược khi **không** nước rút thì không còn tuột bóng (`losesBallOnTurn` bị bỏ qua, thành cú kéo). Đang giữ nước rút, hoặc xoay gắt chưa tới mức ngược hẳn, vẫn tuột theo Rê bóng như trước.

**Code:** `rules/possession.ts` (`startTouch`, `touchBall`, `isPullBack`), `match.ts` (điều kiện tuột ở bước 2; bước 4 đặt bóng), `types.ts` (`DribbleTouch`, `MatchState.dribbleTouch`); web: chỗ vẽ bóng nay theo mục 31 (sự kiện `dribble_touch` và `TOUCH_POSE` đã bỏ); cầu thủ khối vẫn vẽ bóng theo sim.

**Hằng số chỉnh (`rules/possession.ts`):** `TOUCH_TICKS` 18, `TOUCH_HOLD_TICKS` 60, `TOUCH_BLEND_TICKS` 12, `TOUCH_MIN_SPEED` 1,5, `TOUCH_TURN_COS` 0,5, `PULL_BACK_COS` −0,9, `PUSH_GAP` 0,45.

**Test bảo vệ:** `match.dribble.test.ts`, `match.test.ts` (nước rút + bấm ngược = mất bóng), `rules/possession.test.ts`.

**Dễ vỡ / lưu ý:** đừng bỏ dòng đặt bóng sát chân đầu `stepPlay` — bỏ thì đối thủ tắc theo bóng đang đẩy và người dẫn mất bóng nhiều hơn (đo lại bằng `pnpm balance`). Đổi hằng số ở trên đổi golden hash. Ngoài `stepPlay`, `state.ball` của người dẫn không chắc bằng người + `facing` × `DRIBBLE_OFFSET`.

### 26. Máy chỉ đánh đầu khi có lý do, còn lại đỡ ngực (F6)

**Hành vi:** cầu thủ máy (đội máy, autopilot, cả hai phía) chỉ đánh đầu khi: (a) đứng trong vòng cấm đối phương (dứt điểm), (b) có đồng đội trống phía trước (hình nón ±60°, ≤ 12 m, không đối thủ nào trong 2 m) — đánh đầu chuyền về phía người đó, hoặc (c) đứng trong vòng cấm nhà (phá). Còn lại để bóng rơi: bóng đang rơi có đáy cao 1–1,5 m, không phải cú sút, được đỡ luôn (dùng cơ chế đỡ bóng mục 10, `firstTouch.height` > 1 nên web dùng tư thế đỡ cao bằng đùi/gối). Đỡ ngực áp cho mọi cầu thủ ngoài sân, kể cả của người chơi. Người chơi bấm D vẫn đánh đầu như cũ ở bất kỳ đâu (mục 8, 9). Tự đổi người (mục 21) không đổi.

**Code:** `packages/sim/src/actions/header.ts` (`headerReason`, `tryHeader`, `headerKick` tham số `aim`), `packages/sim/src/match.ts` (biến `chest` ở bước 6).

**Hằng số chỉnh:** `HEADER_PASS_RANGE` = 12, `HEADER_MATE_SPACE` = 2, `CHEST_MAX_Z` = 1.5 (m). Cân bằng (100 trận mỗi mức): thắng Dễ 88% → 90%, thắng Khó 14% → 13%; tổng số cú đánh đầu giảm từ ~4450 còn ~1540, tổng bàn 820 → 846.

**Test bảo vệ:** `actions/header.test.ts` (a, b, c, còn lại), `actions/header.match.test.ts` ("máy không có lý do đánh đầu thì đỡ bóng cao ngang ngực").

**Dễ vỡ / lưu ý:** không có clip đỡ ngực riêng. Đỡ ngực gọi `findCapturer` với `z` giả = `CONTROL_HEIGHT` để không sửa `possession.ts`; `findCapturer` đổi cách xét độ cao thì xem lại. Golden hash đổi.

### 28. Lưu highlight và 3 góc camera phát lại (F16)

**Hành vi:** `HighlightRecorder` ghi lại các pha bàn thắng, cứu thua (bắt dính hoặc đẩy bóng) và sút trúng đích trong cả trận máy và PvP (bỏ qua loạt luân lưu; không đụng `packages/sim`, golden hash không đổi). Các sự kiện cùng phía khung thành trong `HIGHLIGHT_MERGE_TICKS` (3 s) được gộp/nâng cấp theo ưu tiên `goal > save > shot_on_target` để không trùng pha. Mỗi khung đã lưu bỏ `ai` (`stripStateForHighlight`). PvP vẫn KHÔNG phát lại giữa trận, chỉ xem lại từ màn kết quả.

**Trần bộ nhớ:**
- `HIGHLIGHT_BEFORE_TICKS` = 150 (2,5 s trước sự kiện), `HIGHLIGHT_AFTER_TICKS` = 50 (0,83 s sau sự kiện, độc lập với `REPLAY_AFTER_TICKS` để không bị ảnh hưởng khi F17 đổi hằng đó).
- `MAX_HIGHLIGHTS` = 12 pha / trận; `MAX_HIGHLIGHT_FRAMES` = 2 400 khung hình tổng cộng; `ESTIMATED_FRAME_BYTES` = 4 096 byte/khung → `MAX_HIGHLIGHT_BYTES` = 9 830 400 byte (~9,38 MiB).
- Khi đầy trần, loại pha ưu tiên thấp nhất (cũ nhất nếu cùng ưu tiên); bàn thắng không bị cứu thua hay sút trúng đích đẩy ra. Rời trận (`dispose()`), renderer gọi `flush()` lần cuối rồi `clear()` toàn bộ buffer (`highlights` và `history`) để không rò bộ nhớ khi vào/ra trận nhiều lần.

**3 góc camera phát lại:** `broadcast` (Truyền hình), `behind_goal` (Sau khung thành), `follow_ball` (Theo bóng, mặc định để giữ tương thích cũ). Đổi góc bằng phím `1`/`2`/`3`, `C` (xoay vòng) hoặc nhóm nút có `aria-pressed` và vùng `aria-live="polite"`; đổi góc đặt `replayCam = null` để cắt dứt khoát không lướt xuyên lưới. `clampReplayCamera` ép `pos.y >= REPLAY_CAM_MIN_Y` (1 m) và nếu điểm rơi vào hộp bao lưới cộng lề `NET_CAM_MARGIN` (1,2 m) thì nâng lên trên xà để không chui qua lưới hay xuống dưới sân.

**Code:** `apps/web/src/game/render/highlights.ts`, `apps/web/src/game/render/replay.ts`, `apps/web/src/game/bridge.ts`, `apps/web/src/game/three/MatchRenderer.ts` (hỗ trợ `replayClip` standalone cho modal), `apps/web/src/game/MatchCanvas.tsx`, `apps/web/src/features/play/HighlightsPanel.tsx` + `highlights.css`, `screens.tsx` (`highlightsSlot`), `PlayPage.tsx`, `PvpMatchPage.tsx`.

**Test bảo vệ:** `apps/web/src/game/render/highlights.test.ts`, `apps/web/src/game/render/replayCamera.test.ts`, `apps/web/src/game/render/replay.test.ts`, `apps/web/src/features/play/HighlightsPanel.test.tsx`.

**Dễ vỡ / lưu ý:** không đổi `REPLAY_AFTER_TICKS` trong F16 (F17 quản lý thời điểm bắt đầu phát lại sau bàn thắng). Trong `HighlightRecorder`, khi tick nhảy cóc (catchup PvP) phải bỏ `pending` đang dở và xoá `preBuffer` để không ghép khung đứt quãng.

### 29. Tuỳ chọn tốc độ trận máy (F18)

**Hành vi:** trước trận máy chọn được 0,75× / 1× / 1,25× / 1,5× (`MATCH_SPEEDS`), lưu lại vào `localStorage` (`mfg.play.speed`). Tốc độ chốt ở server lúc `POST /api/v1/matches` (lưu `matches.speed_pct` 75/100/125/150, có ràng buộc DB CHECK `matches_speed_pct_valid`) và cố định suốt trận (không có nút đổi giữa trận). PvP luôn 1× và không có tuỳ chọn. Trong `MatchRenderer`, chỉ `simDt = activeDt * matchSpeed` (vòng lặp tích luỹ tick, `cutHold`, hoạt ảnh/camera sống) đổi theo tốc độ; chuyển cảnh stinger và phát lại quay chậm vẫn chạy theo giờ thật. `packages/sim` không đổi: cùng input và số tick cho cùng `stateHash` ở mọi tốc độ.

**Chống gian lận:**
- `StartMatchRequest` chỉ chấp nhận đúng 4 giá trị `0.75 | 1 | 1.25 | 1.5` (mặc định `1`); tốc độ lạ bị từ chối ở schema (400).
- `SubmitMatchResultRequest` KHÔNG nhận trường `speed`. Server luôn đọc `matches.speed_pct` đã chốt trong DB:
  - Thời gian tối thiểu = `ceil((minDurationSec * 1000) / speed)` (`minDurationMsForSpeed`). Trận 1× giữ nguyên 360 000 ms (không nới).
  - So tick với giờ thật: `(ticks / (TICK_RATE * speed)) * 1000 <= elapsedMs + REPLAY_CLOCK_SLACK_MS` (`expectedRealMsForTicks`). Trận 1× giữ nguyên công thức cũ.
  - Trận 1,5× cần ≥ 240 s; trận 0,75× cần ≥ 480 s. Trần thưởng 15 trận/ngày giữ nguyên.

**Code:** `packages/shared/src/match.ts` (`MATCH_SPEEDS`, `DEFAULT_MATCH_SPEED`, `MatchSpeed`), `packages/shared/src/api/matches.ts` (`StartMatchRequest`, `StartedMatch`), `apps/server/src/db/schema.ts` + `drizzle/0009_match_speed.sql`, `apps/server/src/services/matches.ts`, `apps/server/src/routes/matches.ts`, `apps/server/src/config/env.ts`, `apps/web/src/game/render/matchLoop.ts`, `apps/web/src/game/three/MatchRenderer.ts`, `apps/web/src/game/MatchCanvas.tsx`, `apps/web/src/api/matches.ts`, `apps/web/src/features/play/PreMatch.tsx`, `PlayPage.tsx`, `screens.tsx`.

**Hằng số chỉnh:** `MATCH_SPEEDS = [0.75, 1, 1.25, 1.5]`, `DEFAULT_MATCH_SPEED = 1`, `MAX_FRAME_SEC = 0.25`, `REPLAY_CLOCK_SLACK_MS = 5000`.

**Test bảo vệ:** `apps/server/src/routes/matches.speed.test.ts` (tốc độ lạ 400, CHECK DB, 1,5× đúng hạn được thưởng, 1× chạy nhanh 422, giả mạo `speed: 1.5` lúc nộp vẫn 422, 0,75× nộp ở 360 s vẫn 422), `apps/web/src/game/render/matchLoop.test.ts`, `apps/web/src/features/play/MatchSpeedUi.test.tsx`.

**Dễ vỡ / lưu ý:** không bao giờ thêm trường tốc độ vào `SubmitMatchResultRequest` hay cho đổi tốc độ giữa trận — nếu không sẽ mở lỗ nộp nhanh hơn tốc độ thật. Đổi `MATCH_SPEEDS` phải sửa đồng thời `MatchSpeed` (shared), `pctToSpeed` (server) và CHECK `matches_speed_pct_valid` (migration mới).

### 31. Bóng đang dẫn vẽ theo nhịp chân (F19)

**Hành vi:** chỉ ở render, sim không đổi (luật, tắc, chuyền vẫn tính bóng sát chân). Khi có người dẫn trong bóng sống, bóng được vẽ thành các nhịp: chạm đúng lúc bàn chân của clip đi/chạy vung tới trước, lăn ra xa rồi người đuổi kịp ở lần chạm sau. Chạy càng nhanh bóng lăn càng xa; nước rút thì chỉ chạm một chân. Đổi hướng: bóng đi trước sang hướng bấm, thân xoay theo. Bấm ngược: bóng ở trước chân lúc hãm, thân bắt đầu quay mới kéo qua. Bóng gần chân người khác thì bị đẩy lệch vòng qua, **không đổi chủ** (giữ nguyên tắc F5). Vừa chuyền / sút / mất bóng thì trượt về đường bóng của sim trong `BALL_BLEND_SEC`.
Clip quay người và clip đỡ bóng nhả ngay khi người đã chạy nhanh hơn `WALK_MAX_SPEED` (trước đây chân đứng mà người vẫn trôi ~0,6 s).

**Code:** `apps/web/src/game/render/dribble.ts` (`CarriedBall`, `legPush`), `three/playerModel.ts` (`strideContacts` đo lúc và chỗ chân chạm từ chính clip, `nextContact`, `shouldEnd`), `three/MatchRenderer.ts` (`carryBall`).

**Hằng số chỉnh:** `GAP_PER_SPEED` 0,045 và `MAX_GAP` 0,4 (bóng lăn xa), `ONE_FOOT_SPEED` 6,8, `MIN_TOUCH_SEC` 0,22 / `MAX_TOUCH_SEC` 0,45, `FOLLOW_RATE` 12, `LEG_CLEARANCE` 0,36, `TOE_TO_BALL` 0,16.

**Test bảo vệ:** `render/dribble.test.ts`.

**Dễ vỡ / lưu ý:** thay clip đi/chạy thì nhịp tự đo lại, nhưng clip phải có xương `mixamorig*ToeBase` và người hướng +Z. Bóng vẽ lệch bóng sim tới ~0,4 m: đừng dùng vị trí mesh bóng để tính luật.

### 32. Động tác kỹ thuật bằng Shift, theo sao kỹ thuật (F21)

**Hành vi:** đang dẫn bóng trong bóng sống, bấm Shift (`adjust`): không bấm hướng / hướng tới = đảo chân (2★), sang bên = gảy má ngoài (3★), ngược lại = roulette (4★). Thiếu sao thì động tác không chạy, bóng vẫn ở chân, trên đầu cầu thủ hiện "Cần x★" ~1,2 s. Nửa đầu động tác chạy chậm lại theo hướng cũ, tới `cutAt` thì bẻ sang hướng ra và bứt tốc. Trong khoảng `safe`, cú tắc đứng hụt, trừ khi người tắc đứng ngay trên hướng ra (~37°) hoặc động tác bị hỏng. Hỏng thì bóng văng về hướng ra thành bóng tự do. Dư sao: ngắn hơn 8% mỗi sao và ít hỏng hơn; Rê bóng cao cũng bớt hỏng. Xong phải chờ 1,5 s; 0,4 s đầu bẻ hướng không tuột bóng.
Máy làm khi có đối thủ chặn trước mặt 1,2–2,6 m, xác suất theo sao, roll cố định theo lượt cầm bóng.

**Code:** `packages/sim/src/actions/skill.ts`, `match.ts` (`trySkill`, `failing`, `turnSafe`, bước 2c tắc đứng), `types.ts` (`SkillMove`, `MatchState.skill`, `skillCooldown`).

**Hằng số chỉnh:** bảng `SKILLS`, `SKILL_FASTER_PER_STAR` 0,08, `SKILL_FAIL_BASE` 0,22 (−0,08 mỗi sao dư, −0,004 mỗi điểm Rê trên 70, kẹp 0,02–0,4), `SKILL_COOLDOWN_TICKS` 90, `SKILL_GRACE_TICKS` 24, `SETUP_PACE` 0,5 (hạ từ 0,75 để chân trụ của clip bớt trượt), `AI_SKILL_RANGE`, `AI_SKILL_RATE_PER_STAR` 0,12.

**Test bảo vệ:** `match.skill.test.ts`; cân bằng: `ai/balance.test.ts`.

**Dễ vỡ / lưu ý:** cầu thủ không có `skillMoves` là 1★ nên không tiêu rng: golden hash và replay cũ giữ nguyên. Bóng chết xoá `skill` và `skillCooldown`. Shift lúc bóng chết vẫn là dời điểm chạm bóng.

### 33. Động tác dựng bằng Blender trong trận (F20, F21)

**Hành vi:** chỉ là phần hình, luật không đổi. Clip chọn theo điều sim đã làm:

- Dẫn bóng: đi chậm dùng `dribble_slow`, chạy từ 4 m/s dùng `dribble_fast`, ở giữa vẫn là clip chạy nhẹ.
- Đẩy bóng đổi hướng ≥ ~60° → `cut`; kéo bóng quay lại → `cruyff` nếu người dẫn đủ 3★, thiếu thì như cũ; bấm Shift → `skill_*`, kéo giãn vừa khít số tick của sim; bóng tới ngang ngực → `chest`.
- Sút: bóng cao > 0,45 m → `volley`; xoáy ngang → `shot_finesse`; > 23 m/s → `shot_power`; còn lại clip cũ. Chuyền: bóng bổng → `pass_long`, đang chạy nhanh → `cross`; ngược hướng mặt → `backheel`. Đánh đầu < 1,25 m → `header_dive`, > 1,7 m → `header_jump`. Móc bóng → `bicycle`. Tắc đứng → `poke`.
- Đứng yên: bị áp sát sau lưng → `shield`; đứng gần người có bóng của đối phương → `jockey`; thủ môn có bóng trong 28 m → `gk_set`.
- Xoạc, ngã, đổ người, bắt bóng, ném bóng: luân phiên clip cũ và clip mới (`ALTERNATES`).

Trong động tác có xoay người, model tự xoay theo đường `yaw` của clip (co theo góc sim cần) và bóng vẽ theo đường `ball` của clip; mất bóng giữa chừng thì bỏ động tác và vấp một nhịp.

**Bàn tay (F24):** cổ tay trễ 2 khung so với cẳng tay, ngón cong dần từ trỏ tới út, gồng thì nắm thêm, tay dang thì mở và xoè; tay ôm bóng xoay theo cẳng tay để cổ tay không gãy và ngón nằm sát mặt bóng. Tất cả nằm trong `apply_fluid_hands_and_fingers`, `grip`, `wrap_ball` của `build_match_actions.py`; `verify_hands` báo lỗi khi cổ tay gập quá 65°. File xuất đọc lại từ Action đã xử lý, ngón tay ghi mỗi 3 khung (`TIP`). Clip Mixamo không có track ngón nên dùng tư thế thả lỏng `RELAXED` trong `build-player-model.mjs`, cùng số với `CASCADE`.

**Code:** `render/animation.ts` (`kickClip`, `headerClip`, `locomotionFor`), `three/playerModel.ts` (`updateTrick`, `trickBall`, `idleClipFor`, `ONE_SHOT`), `three/MatchRenderer.ts` (`carryBall`), `three/skillHint.ts`; dựng clip: `assets-src/player-mesh/build_match_actions.py`, `build_match_actions_3_7.py`, xuất bằng `export_match_actions.py` ra `match-actions.json` (không commit) rồi `pnpm assets`.

**Hằng số chỉnh:** `start`/`speed` trong `ONE_SHOT` (lúc chân chạm bóng trong clip phải khớp tick bóng rời chân), `CUT_START`, `CRUYFF_START`, `TRICK_BLEND_SEC`.

**Test bảo vệ:** `animation.test.ts` ("cú sút / chuyền chọn động tác…"), `playerModel.test.ts` ("động tác kỹ thuật (F21)"), `view.test.ts` (`missingSkillStars`).

**Dễ vỡ / lưu ý:** sửa số khung trong Blender thì phải sửa `start` ở `ONE_SHOT`. Không nối 01–08 (đi/chạy đang dùng clip người dùng đã duyệt) và 22 (ném biên: tư thế giơ bóng canh theo clip cũ).

## Việc còn bỏ ngỏ

- AI ít khi tạt (đo 25/12: khoảng 1 quả mỗi 10 trận AI đấu AI) nên ba kiểu tạt (mục 13b) khó thấy trong một trận; muốn thấy nhiều hơn phải tăng `crossRate` / nới hành lang cánh, cần người dùng quyết.
- Vòng tròn giữa sân 6 m và giữ bóng thủ môn 10 s là số cho sân 11 người; chưa xét cho sân 7v7 thu nhỏ.
- Số liệu camera phạt đền và ngưỡng hành lang cánh (`WING_BAND`, `BOX_THIRD`) chưa playtest kỹ.
