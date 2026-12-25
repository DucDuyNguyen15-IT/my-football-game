# Spec: sửa theo playtest 10/12/2026

Nguồn: người dùng chơi thử sau khi gộp 10 nhánh cải tiến (main `66cdfd8`).
Mỗi mục có **Hiện tại**, **Mong muốn**, **Tiêu chí chấp nhận (TCCN)**. Mục chỉ được đánh dấu xong khi:
- mọi TCCN đạt,
- có test bảo vệ (tên test ghi ở cột "Test"),
- gameplay thì có mục trong `docs/GAMEPLAY-NOTES.md`,
- `pnpm check` + `pnpm e2e` xanh, và người dùng đã xem tận mắt (ghi ngày duyệt).

Trước khi deploy: mọi mục ở đây phải "Xong" hoặc người dùng ghi rõ "hoãn".

| # | Mục | Trạng thái | Test | Người dùng duyệt |
|---|---|---|---|---|
| F0 | Rà lại các vòng sửa cũ, tìm mục sót (làm ĐẦU TIÊN) | Xong 10/12 — `docs/specs/playtest-history.md`, chờ duyệt | | |
| F1 | Tắc bóng có động tác, phạm lỗi phải có va chạm | Code xong 10/12 (ra chân 0,3 s, phạm lỗi theo hitbox), chờ người dùng xem | `tackle.test.ts`, `match.contain.test.ts`, `match.standtackle.test.ts`, `animation.test.ts` | |
| F2 | Bỏ banner "HẾT HIỆP 1" | Code xong 10/12, chờ người dùng xem | `MatchHud.test.tsx` (F2 + HalfTimeScreen) | |
| F3 | Chạy đà sút phạt đền | Code xong 10/12 (đi chậm rồi tăng tốc, đứng lùi 3,6 m, GAMEPLAY-NOTES mục 23), chờ người dùng xem | `match.limits.test.ts`, `shootout.test.ts` | |
| F4 | Rê bóng có động tác đẩy / kéo bóng | **Không duyệt 25/12** (người dùng xem video: rất khựng) — làm lại ở F19 | `match.dribble.test.ts` | |
| F5 | Không mất bóng khi đối thủ không làm gì | Code xong 10/12 (nguyên nhân: đồng đội máy đội người chơi tự tắc, GAMEPLAY-NOTES mục 22), chờ người dùng xem | `match.standtackle.test.ts` (F5) | |
| F6 | Chỉ đánh đầu khi hợp lý | Code xong, chờ người dùng xem | `header.test.ts`, `header.match.test.ts` | |
| F7 | Hiện chân thuận / chân nghịch trên thẻ | Code xong 10/12 (chi tiết thẻ ở Kho thẻ, `FootInfo`), chờ người dùng xem | `FootInfo.test.tsx` | |
| F8 | Model cầu thủ mới (Blender) | Code xong, chờ người dùng xem (25/12, nhánh `feat/player-model-v2`): lưới + 8 tóc + 4 râu, dáng mặt `faceWidth`/`jawRatio`, `build_heavy`, thân 7814 tam giác, số áo ôm lưng, râu ôm đường hàm, cổ áo hết răng cưa; GAMEPLAY-NOTES mục 24 | `playerModel.test.ts` | |
| F9 | Kính lúp xem chi tiết thẻ ở màn Đội hình | Code xong, chờ người dùng xem | `squadMagnifier.test.tsx`, `e2e/squad.spec.ts` | |
| F10 | Test render còn thiếu (bảng THAY NGƯỜI, trang Lịch sử trận) | Code xong | `MatchHud.test.tsx` nhóm "SubBoard", `matchShared.test.ts`, `HistoryPage.test.tsx` | |
| F11 | Demo đợt 10 agent cho người dùng duyệt | Chưa làm | | |
| F12 | Màn thay người trong trận hiện cả đội hình như màn Xếp đội hình | Code xong, chờ người dùng xem | `subLineup.test.tsx`, `session.test.ts` (unsub), `e2e/squad.spec.ts` | |
| F13 | Bản đồ nhiệt sau trận | Code xong, chờ người dùng xem (GAMEPLAY-NOTES mục 19) | `heatmap.test.ts`, `HeatMap.test.tsx` | |
| F14 | AI tạt cột gần / cột xa / tạt sệt | Code xong, chờ người dùng xem | `player.test.ts` (tạt từ cánh) | |
| F15 | Bình luận viên: chữ + giọng đọc TTS | **Bỏ 25/12** theo yêu cầu người dùng ("nghe rất không hay"), đã gỡ hết code và file âm thanh | | Không duyệt 25/12 |
| F16 | Lưu highlight và chọn góc camera khi phát lại | Code xong, chờ người dùng xem | `highlights.test.ts`, `replayCamera.test.ts`, `replay.test.ts`, `HighlightsPanel.test.tsx` | |
| F17 | Ăn mừng bàn thắng theo thẻ cầu thủ | Code xong 25/12 (5 kiểu, máy quay lia vào người ghi bàn, GAMEPLAY-NOTES mục 30), chờ người dùng xem | `animation.test.ts`, `playerModel.test.ts`, `replay.test.ts` | |
| F18 | Tuỳ chọn tốc độ trận | Code xong, chờ người dùng xem | `matches.speed.test.ts`, `matchLoop.test.ts`, `MatchSpeedUi.test.tsx` | |
| F19 | Rê bóng mượt theo nhịp đi/chạy, bóng va vào chân người khác | Code xong 25/12, chờ người dùng xem (GAMEPLAY-NOTES mục 31) | `dribble.test.ts` | |
| F20 | Thư viện 41 động tác Blender (7 nhóm) | Đủ 7 nhóm (41 động tác) dựng xong 25/12, hai agent Opus soát từng động tác; 09–21, 23–41 đã nối vào trận, 01–08 và 22 chỉ có trong Blender; chờ người dùng xem | tự kiểm trong `build_match_actions.py`, `build_match_actions_3_7.py`, `animation.test.ts` | |
| F21 | Động tác kỹ thuật (Shift trái) theo sao kỹ thuật | Code xong cả 4 bước 25/12, chờ người dùng xem | `card-generator.test.ts`, `FootInfo.test.tsx`, `match.skill.test.ts`, `playerModel.test.ts`, `view.test.ts` | |
| F22 | Hai chân xuyên nhau ở động tác nhóm 2; áo lún vào khe mông | Code xong 25/12, chờ người dùng xem | `verify_legs` trong `build_match_actions.py` | |
| F23 | Cầu thủ nháy lúc giao bóng | Code xong 26/12, chờ người dùng xem | `playerModel.test.ts` (không nháy lúc xuất phát), `pnpm motion` | |
| F24 | Bàn tay cứng, thủ môn ôm bóng gãy cổ tay; làm lại cú cứa lòng (24) | Code xong 26/12, chờ người dùng xem | `verify_hands` trong `build_match_actions.py` | |
| F25 | Cầu thủ ốm quá, tay nhìn kì | Code xong 26/12, chờ người dùng xem | `build_muscle.py` | |

---

## F1. Tắc bóng có động tác, phạm lỗi phải có va chạm

**Hiện tại:** tắc đứng (người chơi giữ D; AI áp sát tự tắc, `match.ts` ~1930) giải quyết tức thì trong 1 tick, người tắc không có clip. `resolveStandTackle` (`packages/sim/src/actions/tackle.ts`): đứng sau lưng + bóng trong tầm = phạm lỗi chắc chắn, không xét thân người có chạm không; tắc hụt tung `STAND_TACKLE_FOUL_CHANCE`. Nhìn như hai người đứng gần nhau rồi bị thổi phạt.

**Mong muốn:** có động tác tắc nhìn thấy được, rồi mới có kết quả. Chỉ ngã / thổi phạt khi chân hoặc thân người tắc chạm người dẫn bóng.

**TCCN:**
1. Tắc đứng có pha ra chân ~0,3 s (clip hoặc tư thế code) trước khi tính kết quả; người tắc đứng yên không bao giờ gây phạm lỗi.
2. Phạm lỗi chỉ khi hitbox chân/thân người tắc chạm người dẫn bóng tại tick ra chân. Không chạm → tắc hụt (kể cả từ phía sau).
3. Người bị phạm lỗi phát clip vấp/ngã (`trip`).
4. AI theo đúng luật này (không tắc tức thì).
5. Golden hash cập nhật; PvP tất định (`match.pvp.test`, `pnpm e2e:determinism`).

## F2. Bỏ banner "HẾT HIỆP 1"

**Hiện tại:** banner bật 3 s (`HALF_BANNER_MS`, `features/play/matchShared.ts`) đè lên màn Hết hiệp 1 mới (`HalfTimeScreen`, người dùng đã duyệt 10/12).

**TCCN:** hết hiệp 1 chỉ hiện `HalfTimeScreen`, không có banner, ở cả trận máy (`PlayPage`) và PvP (`PvpMatchPage`). Banner bàn thắng giữ nguyên.

## F3. Chạy đà sút phạt đền

**Hiện tại:** người sút đi chầm chậm rồi sút luôn, không thể sút mạnh như vậy.

**TCCN:** đi chậm vài bước rồi tăng tốc chạy vào bóng, chân chạm bóng khi đang chạy. Áp dụng phạt đền trong trận và luân lưu. Thời điểm bóng rời chân (tick) giữ đúng như sim quyết định (render không được lệch sim).

## F4. Rê bóng có động tác đẩy / kéo bóng

**Hiện tại:** bóng "dính" chân người dẫn (`DRIBBLE_OFFSET`, `rules/possession.ts`).

**TCCN:**
1. Đổi hướng trái/phải: chân đẩy bóng sang, bóng rời chân một nhịp rồi người đuổi theo.
2. Bấm ngược hướng đang dẫn: kéo bóng về sau bằng gầm giày rồi xoay người.
3. Không làm mất bóng vô cớ hơn trước (đo bằng `packages/sim/scripts/balance.ts`).

## F5. Không mất bóng khi đối thủ không làm gì

**Hiện tại:** AI đang dẫn bóng thì bóng tự "dính" sang cầu thủ đội người chơi dù chân còn xa và người chơi không bấm gì.

**TCCN:**
1. Tìm đúng nguyên nhân (nghi: vùng khống chế `findCapturer` / `controlRadiusAt`, `bodyBlock` của feat/ball-body, hoặc tranh chấp tự động khi áp sát), ghi vào GAMEPLAY-NOTES.
2. Bóng đang có người dẫn chỉ đổi chủ khi có tắc / xoạc / va chạm thật (gắn với F1) hoặc người dẫn đẩy bóng quá xa.
3. Có test: đối thủ đứng cạnh người dẫn bóng, không bấm gì, N tick → không đổi chủ.

## F6. Chỉ đánh đầu khi hợp lý

**Hiện tại:** bóng bổng tới là tự đánh đầu, kể cả khi còn xa khung thành và không có đồng đội phía trước (`actions/header.ts` `tryHeader`).

**TCCN:** đánh đầu khi (a) đủ gần khung thành đối phương để đánh đầu ghi bàn, (b) có đồng đội để đánh đầu chuyền, hoặc (c) phá bóng gần khung thành nhà. Còn lại đỡ ngực / khống chế bóng. Không phá cơ chế tự đổi người đón bóng bổng (GAMEPLAY-NOTES mục 21).

## F7. Hiện chân thuận / chân nghịch trên thẻ

**Hiện tại:** dữ liệu đã có từ 16/11 (`cards.foot`, `cards.weak_foot`; API `foot`, `weakFoot` ở `packages/shared/src/api/cards.ts`; PRD dòng 128, 174), sim đã dùng. Nhưng thẻ và trang chi tiết thẻ không hiển thị.

**TCCN:** thẻ (ít nhất trang chi tiết) hiện chân thuận (Phải / Trái / Hai chân) và chân nghịch x★ (2–5), có i18n vi + en, có test render.

## F8. Model cầu thủ mới

**Hiện tại:** cầu thủ là Y Bot của Mixamo (ma-nơ-canh trơn). Màu đội được tô theo các mốc độ cao cố định (`KIT_REGION_BOUNDS`, `render/kit.ts`). Mặt không theo miniface, chỉ có màu da/tóc lấy từ `avatarSpec`.

**Mong muốn:** model bán thực tế dựng bằng Blender MCP, theo ảnh tham khảo `ref/Soccer Player Character Turnaround Sheet.png` (thư mục cha của repo, không commit). Thân từ MPFB (CC0), nắn khớp armature Y Bot, giữ chữ T để mọi clip Mixamo chạy nguyên. Gồm một mesh thân + đồ, material slot `shirt/shorts/socks/skin/hair/boots` được chuyển thành thuộc tính `aRegion`. Mặt và tóc theo miniface của thẻ: `hairStyle` 8 kiểu → mesh tóc, `beard` → mesh râu, `faceWidth`/`jawRatio` → scale xương đầu hoặc shape key. Thân có shape key `build_heavy`. Không làm mặt/texture riêng cho từng thẻ. Kế hoạch chi tiết lưu ngoài repo (`~/.claude/plans/`).

**TCCN:**
- Thân ≤ 8k tam giác, cộng tóc + râu ≤ 10k mỗi người. FPS trận không tụt quá 10% so với mốc 8.3.
- Mọi clip đang có phát đúng, không méo hay thủng lưới, không cần sửa hằng số sim.
- Màu đội tô đúng vùng, ranh giới sắc nét. Tóc, râu, dáng mặt khớp miniface của thẻ (cùng seed → cùng kiểu).
- Thiếu `assets-src/player-mesh/` thì `pnpm assets` vẫn ra Y Bot cũ; thiếu `player.glb` thì vẫn dùng cầu thủ khối.
- Không dùng mặt/logo thật. `player.glb`, nguồn Mixamo và mesh có armature Y Bot không commit.
- Có test (`aRegion` / fallback, chọn biến thể tất định, clone giữ biến thể riêng); có mục trong GAMEPLAY-NOTES; người dùng duyệt trong trận.

## F9. Kính lúp xem chi tiết thẻ ở màn Đội hình

**Hiện tại:** ở màn Đội hình, click vào cầu thủ không xem được chỉ số chi tiết; muốn xem phải sang Kho thẻ.

**Mong muốn:** click vào cầu thủ trong đội hình → hiện nút kính lúp ở bên phải thẻ; bấm kính lúp mở chi tiết chỉ số thẻ, giống hệt chi tiết ở Kho thẻ (dùng lại đúng component của Kho thẻ, không làm bản thứ hai).

**TCCN:**
1. Click cầu thủ (sân hoặc dự bị) → kính lúp hiện bên phải thẻ đó; click chỗ khác thì ẩn. Không phá thao tác đổi chỗ / thay người hiện có ở màn Đội hình.
2. Bấm kính lúp mở chi tiết thẻ cùng nội dung với Kho thẻ (gồm chân thuận / chân nghịch của F7).
3. Dùng được bằng bàn phím (Tab tới kính lúp, Enter mở, Esc đóng), có nhãn cho trình đọc màn hình, i18n vi + en.
4. Có test render / tương tác.

## F10. Test render còn thiếu (từ F0)

**Hiện tại:** bảng THAY NGƯỜI 4 s (`SubBoard`, `MatchHud.tsx`) và trang Lịch sử trận (`features/history/HistoryPage.tsx`) không có test web nào (server có `matches.history.test.ts`).

**TCCN:** `SubBoard` có test render (hiện người ra / người vào, ẩn sau `SUB_BOARD_MS`); `HistoryPage` có test render (phân biệt máy / PvP xếp hạng / giao hữu, tên đối thủ, trang rỗng). GAMEPLAY-NOTES mục 3 ghi đúng tên test.

## F11. Demo đợt 10 agent (từ F0)

**Hiện tại:** các tính năng gộp 09–10/12 (thống kê, quãng dừng, bóng va thân, tự đổi người đón bóng bổng, AI tạt cánh, tự xếp đội, zxcvbn, lịch sử trận) người dùng chưa xem tận mắt.

**TCCN:** bật `pnpm dev`, chỉ cho người dùng chỗ xem từng tính năng (hoặc quay video theo danh sách "Kiểm bằng mắt" trong `playtest-history.md`); ghi ngày duyệt từng dòng nhóm D của playtest-history.

## F12. Màn thay người trong trận hiện cả đội hình

**Hiện tại (người dùng báo 10/12):** màn thay người trong trận chỉ là danh sách chọn người ra / người vào, không biết cầu thủ vào sân sẽ đá vị trí nào.

**Mong muốn:** màn thay người hiện sơ đồ đội hình trên sân như màn Xếp đội hình (dùng lại component của màn Đội hình, không làm bản thứ hai) cùng hàng dự bị. Chọn cầu thủ dự bị rồi bấm cầu thủ trên sân, hoặc kéo cầu thủ dự bị thả vào vị trí trên sân, để xếp lệnh thay người. Người vào đá đúng vị trí của người ra. Lệnh vẫn chỉ thực hiện khi bóng chết (cơ chế hiện có, GAMEPLAY-NOTES mục 3).

**TCCN:**
1. Màn thay người hiện sơ đồ đội hình hiện tại trên sân + hàng dự bị, cùng kiểu với màn Xếp đội hình.
2. Hai cách xếp lệnh: chọn dự bị → bấm người trên sân, hoặc kéo thả dự bị vào vị trí. Dùng được bằng bàn phím, có nhãn cho trình đọc màn hình, i18n vi + en.
3. Lệnh đang chờ hiện ngay trên sơ đồ (người vào ở vị trí người ra, ghi "Sẽ thay khi bóng chết"); hủy được trước khi thực hiện.
4. Giữ luật cũ: thay khi bóng chết, giới hạn số lần thay, không thay trong phạt đền / luân lưu / sau hết trận; PvP cũng đúng. Bảng THAY NGƯỜI 4 s vẫn hiện.
5. Có test render / tương tác; cập nhật GAMEPLAY-NOTES mục 3.

## F13. Bản đồ nhiệt sau trận

**Hiện tại:** màn kết quả chỉ có số liệu dạng số (cú sút, trúng đích, kiểm soát bóng, thẻ); không biết cầu thủ đã hoạt động ở đâu trên sân.

**Mong muốn:** màn kết quả (trận máy và PvP) có bản đồ nhiệt vị trí cầu thủ, xem được đội mình và đối phương.

**TCCN:**
1. Số liệu gom theo tick khi `phase === 'play'` vào lưới ô thô cỡ cố định; nằm ngoài `stateHash`, không đổi hành vi sim, golden hash giữ nguyên. PvP vào lại giữa trận vẫn đủ số liệu. Không gửi lên server.
2. Đội mình luôn tấn công lên trên (đã tính đổi sân hiệp 2), đối phương tấn công xuống.
3. Mặc định thu gọn, màn kết quả không tràn thêm ở 1366×768.
4. Không chỉ dựa vào màu: chú giải, tỉ lệ theo ba phần sân bằng chữ, mô tả cho trình đọc màn hình; i18n vi + en.
5. Có test gom ô, chỉ khi đang đá, lật hướng, hiển thị có / không có dữ liệu.

## F15. Bình luận viên: chữ + giọng đọc TTS (người dùng yêu cầu 25/12)

**Hiện tại:** trận không có bình luận, web chưa có âm thanh nào.

**Mong muốn:** dòng bình luận bằng chữ cho các sự kiện chính, kèm giọng đọc tiếng Việt. Giọng tạo sẵn trên máy dev bằng mô hình TTS mã nguồn mở (dự kiến Piper), đóng gói thành file âm thanh; không gọi dịch vụ TTS khi chơi.

**TCCN:**
1. Có câu cho: giao bóng, bàn thắng, cứu thua, sút hỏng, phạm lỗi, thẻ, phạt đền, thay người, hết hiệp, hết trận. Mỗi loại có nhiều câu, không lặp ngay câu vừa đọc.
2. Bàn thắng ngắt câu đang đọc; sự kiện nhỏ không chen vào câu quan trọng.
3. Bật/tắt giọng, âm lượng, bật/tắt chữ, nhớ lựa chọn. Tắt giọng vẫn còn chữ. i18n: chữ vi + en.
4. Trận máy và PvP đều có; chỉ là render, không đổi sim hay golden hash.
5. Tải lười, tổng âm thanh ≤ 3 MB. Thiếu file âm thanh thì còn chữ, không lỗi.
6. Giấy phép của giọng và dữ liệu huấn luyện cho phép dùng trong game công khai, ghi nguồn. Không nhái giọng người thật.

## F16. Lưu highlight và chọn góc camera khi phát lại (người dùng yêu cầu 25/12)

**Hiện tại:** chỉ tự phát lại chậm sau bàn thắng, một góc camera (`render/replay.ts`).

**TCCN:**
1. Bàn thắng (và cứu thua / cú sút trúng đích đáng xem) được giữ lại; màn kết quả có danh sách highlight để xem lại.
2. Khi phát lại đổi được góc camera (truyền hình, sau khung thành, theo bóng), dùng được bằng bàn phím.
3. Bộ nhớ có trần; vào/ra trận nhiều lần không rò. Trận máy và PvP đều có, không đổi sim.

## F17. Ăn mừng bàn thắng theo thẻ cầu thủ (người dùng yêu cầu 25/12)

**Hiện tại:** có quãng dừng 2 s sau bàn thắng nhưng không có động tác. `assets-src/mixamo/` chưa có clip ăn mừng nào.

**TCCN:**
1. Người ghi bàn ăn mừng, kiểu chọn tất định theo thẻ (cùng thẻ → cùng kiểu), có ít nhất 3 kiểu. Phản lưới thì không ăn mừng.
2. Có clip Mixamo thì dùng, thiếu thì tư thế dựng bằng code.
3. Nằm gọn trong quãng dừng hiện có, không làm đổi sim; trận máy và PvP đều có.

## F18. Tuỳ chọn tốc độ trận (người dùng yêu cầu 25/12)

**Hiện tại:** trận luôn chạy 1×. Server từ chối trận có số tick nhiều hơn thời gian thật trôi qua (chống gian lận, `services/matches.ts`), nên chạy nhanh hơn 1× hiện sẽ mất thưởng.

**TCCN:**
1. Trận máy chọn được 0,75× / 1× / 1,25× / 1,5×, nhớ lựa chọn. PvP luôn 1×.
2. Server biết tốc độ được phép và kiểm thời gian theo đó; client gửi tốc độ lạ bị từ chối. Không nới chống gian lận cho trận 1×.
3. Cùng input thì kết quả trận giống nhau ở mọi tốc độ (sim không đổi).

## F19. Rê bóng mượt theo nhịp đi/chạy, bóng va vào chân người khác (người dùng báo 25/12)

**Hiện tại:** xem video tổng hợp, người dùng thấy rê bóng rất khựng. Bóng nằm ở khoảng cách cố định trước mặt, không theo bước chân; đổi hướng thì một tư thế chân bị cộng đè lên clip chạy; bóng đang dẫn đi xuyên qua chân đối thủ.

**Mong muốn:** dẫn bóng liền với động tác đi và chạy; bóng đang lăn gặp chân cầu thủ khác thì có va chạm.

**TCCN:**
1. Khi dẫn, bóng được chạm đúng lúc bàn chân vung tới trước, lăn ra rồi người đuổi kịp ở lần chạm sau; nhịp lấy từ chính clip đi/chạy đang phát.
2. Đổi hướng, nhận bóng, dừng: vị trí bóng liên tục, không nhảy giữa hai khung.
3. Bóng đang dẫn gặp chân cầu thủ khác thì bị đẩy lệch vòng qua, không đi xuyên chân, không đổi chủ (giữ F5).
4. Chỉ đổi phần hiển thị: golden hash và cân bằng giữ nguyên.

## F14. AI tạt cột gần / cột xa / tạt sệt

**Hiện tại:** AI tạt từ cánh chỉ có một kiểu: bổng vào đồng đội thoáng nhất trong/sát vòng cấm (GAMEPLAY-NOTES mục 13b).

**Mong muốn:** khi đã quyết định tạt, AI chọn theo vị trí đồng đội và hậu vệ: bổng cột gần, bổng cột xa, hoặc sệt (căng / trả ngược).

**TCCN:**
1. Tạt sệt chỉ khi đường lăn tới đồng đội không bị chắn và người đó không bị kèm sát; bị chắn thì tạt bổng.
2. Tạt bổng chọn cột gần hoặc cột xa theo chỗ thoáng hậu vệ; điểm rơi lệch về cột đó.
3. Qua nhiều trận thấy đủ cả ba kiểu.
4. `crossRate` giữ nguyên, sút tốt vẫn ưu tiên hơn tạt, roll cố định trong lượt cầm bóng, tất định.
5. Dùng hành động chuyền sẵn có (`ground` / `lob`); cân bằng độ khó vẫn đạt.

## F0. Rà lại các vòng sửa cũ (làm đầu tiên)

**Lý do:** các vòng feedback trước (note.txt 06/12, đợt 10 agent 09–10/12, tình huống cố định + chân thuận 16/11, …) không có tiêu chí chấp nhận và không ghi người dùng duyệt; F7 là ví dụ có dữ liệu + test nhưng sót giao diện.

**Việc:** viết `docs/specs/playtest-history.md`: mỗi yêu cầu cũ một dòng gồm yêu cầu, commit, test bảo vệ, đã lên giao diện chưa, người dùng duyệt chưa. Nguồn: `note.txt`, `docs/GAMEPLAY-NOTES.md` (22 mục), `docs/PRD.md` (các dòng "thêm 2026-…"), `docs/PROGRESS.md`, BACKLOG đã gạch.

**TCCN:**
1. Mọi yêu cầu cũ có dòng trong playtest-history.
2. Dòng nào thiếu test hoặc chưa lên giao diện → thêm thành mục F mới trong spec này.
3. Có danh sách "kiểm bằng mắt trước deploy" (chạy, sút, phạt đền, phạm lỗi, thẻ, …); trước mỗi deploy quay video / chụp màn hình từng mục cho người dùng duyệt.

## F20. Thư viện động tác Blender (người dùng giao 25/12)

- **Hiện tại:** clip đi/chạy trong trận là Mixamo; thiếu lùi, bước ngang, phanh quay 180°, các pha rê/sút/thủ môn riêng.
- **Mong muốn:** 41 Action 30 FPS tự dựng bằng `bpy`, 7 nhóm, ban đầu làm từng nhóm rồi dừng; 25/12 người dùng bảo làm hết một lượt và nhờ agent Opus soát lại.
- **Tiêu chí:** loop khít (khung đầu = khung cuối); chân trụ không trượt (< 6 mm/khung ở tốc độ `action["speed"]`); chân không lún đất; bóng sát giày ở khung chạm và không xuyên bàn chân; hông nhún và vai ngược hông; F-curve Bezier AUTO_CLAMPED, fake user.
- **Cách chạy:** `assets-src/player-mesh/build_match_actions.py` trong Blender có armature cầu thủ; script tự đo và báo lỗi nếu không đạt.

## F21. Động tác kỹ thuật theo sao kỹ thuật (người dùng giao 25/12)

**Hiện tại:** các động tác 09–17 chỉ có trong Blender; trận không có phím hay luật kỹ thuật nào; thẻ không có sao kỹ thuật.

**Mong muốn (người dùng chốt):** phím kỹ thuật là **Shift trái**; mỗi động tác khó khác nhau và cần số sao tối thiểu, thiếu sao thì không làm được; càng nhiều sao làm càng mượt; thẻ cầu thủ có sao kỹ thuật.

**Sao tối thiểu và cách bấm (Claude đề xuất, chỉnh được):**

| Động tác | Clip | Cách bấm khi đang dẫn bóng | Sao tối thiểu |
|---|---|---|---|
| Rê chậm / rê tốc độ / đỡ ngực | 09, 10, 17 | tự động | không cần |
| Cắt vào trong 90° | 11, 12 | tự động khi bẻ hướng gần vuông góc | không cần |
| Đảo chân | 15 | Shift, không bấm hướng hoặc hướng chạy tới | 2★ |
| Gảy má ngoài | 13 | Shift + hướng sang bên | 3★ |
| Cruyff 180° | 14 | tự động khi bấm ngược hướng; thiếu sao thì kéo bóng như hiện nay | 3★ |
| Roulette 360° | 16 | Shift + hướng ngược lại | 4★ |

**TCCN:**
1. Thẻ có sao kỹ thuật 1–5, hiện ở chi tiết thẻ (vi + en), đi vào trận cho cả đội người, đội máy, PvP và người vào thay. Trận cũ / dữ liệu demo không có = 1 sao.
2. Bấm Shift khi thiếu sao: không có động tác, không mất bóng, màn hình báo ngắn "Cần x★".
3. Dư sao so với mức tối thiểu thì làm nhanh hơn, ít hỏng hơn. Hỏng thì bóng văng ra phía trước thành bóng tự do; tỉ lệ dùng PRNG của trận (tất định).
4. Trong nhịp động tác, hậu vệ ra chân tắc đúng lúc bóng được kéo đi thì hụt; tắc trúng nhịp bóng hở hoặc ập vào từ hướng đi tới thì vẫn cướp được. Có thời gian chờ giữa hai lần.
5. Shift lúc bóng chết giữ nguyên nghĩa cũ (dời điểm chạm bóng đá phạt / phạt góc).
6. Máy cũng dùng kỹ thuật theo đúng sao; tỉ lệ thắng theo độ khó vẫn trong khoảng của test cân bằng.
7. PvP tất định trên 3 trình duyệt; golden hash cập nhật có chủ đích. Log input không đổi (Shift = `adjust` đã có trong replay và PvP).
8. Hình khớp với luật: chân chạm bóng đúng nhịp, chuyển từ/đến clip chạy không giật.

**Các bước:** (1) sao kỹ thuật cho dữ liệu + giao diện thẻ; (2) luật trong `packages/sim`; (3) xuất clip 01–17 từ Blender vào game, nối loại tự động trước, rồi loại bấm Shift; (4) máy dùng kỹ thuật + cân bằng lại + e2e, tất định, đo FPS.

## F22. Hai chân xuyên nhau, áo dính vào người (người dùng báo 25/12)

**Hiện tại:** clip 11, 12, 13, 14, 16 có 21 khung hai chân xuyên nhau (sâu nhất 10 cm); lưới áo bám theo khe mông, mỗi nửa áo bị kéo theo một đùi. Lỗi áo có cả ở model trong trận.

**Mong muốn:** chân không bao giờ đi xuyên nhau; áo rũ thẳng qua mông.

**TCCN:**
1. Mọi clip tự dựng: khoảng hở đùi / ống / bàn chân hai bên > 1 cm ở mọi khung và hai chân không bắt chéo chữ X quá 5 cm theo hướng hông (người dùng báo lại ở Cruyff 25/12: bản cũ chéo 45 cm), script báo lỗi nếu không đạt (áp dụng cho cả nhóm 3–7).
2. Áo phía sau là một mảng liền, không thấy khe, kể cả khi chạy nước rút và khi xoay người.
3. `smooth_seat.py` chạy sau `build_shapes.py`; `player.glb` trong game dựng lại từ lưới đã sửa.

## F23. Cầu thủ nháy lúc giao bóng (người dùng báo 25/12)

**Hiện tại:** lúc xuất phát, clip quay người kiểu đi bộ chen vào nhịp chạy rồi bị cắt sau ~0,2 s. **Mong muốn:** chạy liền mạch. **TCCN:** `pnpm motion` không còn đoạn nhấp nháy có clip quay người; test bảo vệ trong `playerModel.test.ts`.

## F24. Bàn tay mềm và cú cứa lòng (người dùng báo 26/12)

**Hiện tại:** ngón tay gập đều một góc suốt clip, ngón cái chĩa ngang, cổ tay đổi chiều cùng lúc với cẳng tay; thủ môn ôm bóng (34) gãy cổ tay gần 90°. Cứa lòng (24) giống chuyền lòng.

**TCCN:**
1. `apply_fluid_hands_and_fingers(armature, action, mode)` chạy cho mọi Action: ngón cong tăng dần từ trỏ tới út, ngón cái khép; cổ tay trễ 2–4 khung so với cẳng tay; tay gồng thì nắm thêm, tay dang giữ thăng bằng thì mở và xoè; đi/đứng có nhịp co duỗi ±4°.
2. Thủ môn: xoè tay chữ W trước khi chạm 6 khung, ôm sát mặt bóng lúc chạm; cổ tay không gập quá 65° ở mọi clip. Ném biên có cú vẩy cổ tay 35°.
3. Cứa lòng 38 khung, 6 pha: vào bóng chếch 42–48°, chân trụ cách bóng 25–28 cm, thân nghiêng 28–35° về chân trụ, háng mở, miết quanh bóng khung 20–21, chân vắt chéo cao, chân trụ nhón xoay 25–35°; bóng bay cong và cắm.
4. Clip trong trận dựng lại từ cùng Action; FPS không giảm.

## F25. Cầu thủ đô hơn (người dùng báo 26/12)

**Hiện tại:** thân mảnh, bắp tay và cẳng tay nhỏ nên bàn tay trông to quá khổ. **Mong muốn:** dáng cầu thủ săn chắc, đô hơn một chút, không phải dáng lực sĩ.

**TCCN:** vai, ngực, lưng xô, tay, đùi, bắp chân dày hơn, eo gần như giữ nguyên; chiều cao, khung xương và số tam giác không đổi; tay không lún vào thân ở các động tác chạy, sút; dáng to con (`build_heavy`) vẫn khác dáng thường; số áo sau lưng vẫn nằm sát áo.
