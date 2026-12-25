# Nhật ký tiến độ

Mỗi giai đoạn xong ghi 3–5 dòng: đã làm gì, quyết định nào đã chốt, việc còn dở. Mới nhất ở trên cùng.

---

## Playtest 10/12 + tính năng xem trận (2026-12-25), chờ người dùng xem
- Gộp F4, F6, F8–F10, F12–F18 của `docs/specs/playtest-1012/spec.md`: rê bóng đẩy/kéo, đánh đầu khi hợp lý, model cầu thủ mới, kính lúp ở Đội hình, thay người theo sơ đồ, bản đồ nhiệt, AI tạt 3 kiểu, bình luận viên chữ + giọng đọc (Piper, CC BY 4.0), highlight + 3 góc máy, 5 kiểu ăn mừng, tốc độ trận 0,75–1,5×.
- Tốc độ trận chốt ở server lúc bắt đầu (`matches.speed_pct`, migration 0009), mốc thời gian tối thiểu chia theo tốc độ này; PvP luôn 1×.
- Golden hash đổi có chủ đích (F4 + F6). Cân bằng 100 trận: thắng Dễ 94%, thắng Khó 8% (trước 88% / 14%), vẫn trong mục tiêu.
- Lúc ghép tìm ra: dựng số áo của model mới treo trang ~2 s khi vào trận, làm mất đếm ngược PvP (đã sửa còn ~0,16 s).

## Sửa gameplay theo góp ý playtest (2026-12-06)
- Sửa theo `note.txt` của người dùng, 21 commit từ `5f45bb8`: ép thẻ không tốn xu; banner "HẾT HIỆP 1" to và dòng nhắc dưới màn hình; thay người chờ bóng chết; cầu thủ và thủ môn máy quay mặt về hướng đá; giao bóng kẹp phần sân nhà.
- Tình huống cố định: luật chạm bóng hai lần, hàng rào đá phạt, ném biên (xoay tại chỗ, thanh lực, lấy đà), sút xoáy nhắm đích, đánh đầu bằng D có thanh lực, nhận bóng mượt, camera phạt đền. Thủ môn ôm bóng kẹp vòng cấm, W thả bóng. AI đồng đội xâm nhập vòng cấm ở cánh.
- Golden hash đổi có chủ đích (`packages/sim/src/golden-hash.json`). Chi tiết từng cơ chế, hằng số và test bảo vệ: `docs/GAMEPLAY-NOTES.md`.
- Còn bỏ ngỏ: hàng rào chưa cản được bóng (sim chưa có va chạm bóng–người); AI chưa tạt có chủ đích.

## PvP đá trực tiếp (2026-11-24) ✅ gộp main 47ab50d
- Hai người đá thời gian thực qua WebSocket: lockstep 60 Hz do server giữ nhịp, sim bóng trên server quyết tỉ số ([ADR-0012](adr/0012-pvp-lockstep.md)). Phòng bằng mã 6 ký tự (giao hữu) và hàng chờ (có thưởng như máy Khó); đội nhà/khách tung đồng xu.
- Rớt mạng quá 30 s/lần hoặc 60 s/trận bị xử thua; lệch mã băm lần hai bị xử thua; nghỉ giữa hiệp cần cả hai bấm chuyền; thưởng đúng một lần (`UNIQUE (pvp_match_id, user_id)`). Bảng mới `pvp_matches` (migration 0008) nên DB có 14 bảng.
- Công cụ soi chuyển động (C5): `pnpm motion`, `pnpm motion:pvp`. Test: `pnpm check` 1319 test, e2e 3 test (1 luồng chính + 2 PvP).
- Còn: T045 (chạy toàn bộ quickstart, đo SC-001/002/004/005) và T046 (playtest ≥ 3 người).

## Đợt 17–24/11/2026 — bảo mật, tài khoản, giao diện
- Bảo mật: SEC-07 server chạy lại `inputLog` để chốt tỉ số ([ADR-0011](adr/0011-server-replay-verification.md)), SEC-13a cookie thiết bị quen, SEC-14 phiên tối đa 90 ngày tuyệt đối.
- Đăng ký có ô đồng ý điều khoản; server chặn mật khẩu mức Đồng (quá yếu), kể cả gọi API thẳng.
- Giao diện: chế độ tối/sáng và song ngữ Việt/English (xem `docs/DESIGN.md` §5–6), rà UX theo 20 nguyên tắc, chặn trận 3D trên điện thoại.
- Trận: tình huống cố định, chân thuận/nghịch, model 3D cầu thủ.
- Đang làm review C (rà lại toàn đồ án sau ~60 commit mới), xem `.claude/collab/plan-review-C.md`.

---

## Bổ sung trận đấu — tình huống cố định, chân thuận/nghịch, đánh đầu (2026-11-16)
- Tình huống cố định của người chơi: camera sau lưng người đá, mũi tên ngắm, Shift+mũi tên chấm điểm chạm (cong/bổng/sệt theo điểm chạm), giữ phím tích lực nhả mới đá, phạt đền ngắm bằng vòng tròn 2D đổi màu theo lực. Thêm xoáy bóng (`BallState.spin`), sút xoáy Z+D, chỉnh vùng chạm bóng (bóng nhanh khó dính chân) và chọc khe bớt căng.
- Thẻ có chân thuận (migration 0004) và chân nghịch 2–5★ (migration 0005); máy tự chọn chân theo phía bóng, chân không thuận tăng sai số. Animation đá có bản chân trái, thủ môn bắt/đổ người theo độ cao bóng.
- Sim có đánh đầu và móc bóng (trước đó bóng cao hơn 1 m không ai chạm được); thủ môn ôm bóng bổng trong vòng cấm nhà.
- Cân bằng: người chơi giỏi sút phạt đền Dễ ~82% / Khó ~71%. AI-vs-AI 100 trận: đội mẫu thắng máy Dễ 81%, máy Khó 9% (trước 18%); đội thẻ thật 75% / 9% (trước 11%). Chủ dự án chốt giữ cân bằng sau đợt chỉnh vùng chạm bóng (khi đó Dễ 85% / Khó 8%).
- Đánh đầu qua lại mỗi tick (Fable review V1) đã sửa: không ai đánh đầu tiếp khi khoá chạm bóng của cú đánh đầu/móc bóng còn hạn.
- Cách làm: Opus code trên nhánh `feat/foot-animations`, Fable 5.2 review chéo (`.claude/collab/review-fable-setpiece-foot.md`), video duyệt animation trong trận quay bằng Playwright.

## Giai đoạn 8 — Kiểm thử, bảo mật, tối ưu (2026-11-14) ✅
- E2E luồng chính bằng Playwright (8.1); security review gacha/ví/API (8.2); hiệu năng (8.3): bundle, p95 mở gói 41–71 ms, truy vấn retention < 100 ms, **FPS cả trận trên Intel UHD: Cao 74,6 / Thấp 166,0 FPS TB**, 20 lần vào/ra trận không rò bộ nhớ; rà 36/36 tiêu chí PRD + checklist playtest (8.4). Tất cả ghi ở `docs/QA-REPORT.md`.
- Chốt: FPS đo tự động bằng Playwright điều khiển Chrome có giao diện (GPU thật), bản `vite build --mode test` cho phép `?autopilot=1`.
- Cách làm: Fable làm 8.1, 8.3 (phần tự động), 8.4; Opus review chéo, tự đo FPS/bộ nhớ, gộp `main`.
- Còn tồn (QA-REPORT §6): playtest 5–10 người chưa tổ chức; lỗi lưới nguyên liệu màn Ép thẻ lặp thẻ (T3, trung bình); trận có giật ngắn, 1% thấp nhất 6–19 FPS (T12); 7.7 chờ Client ID Google.

## Giai đoạn 7 — Tài khoản & kinh tế (2026-11-14) ✅
- Khoá đăng nhập + rate limit (7.1), kiểm kết quả trận & thưởng theo trần ngày GMT+7 (7.2), đối soát sổ cái + `ledger:check` + test đồng thời/tamper/401 mọi route ghi (7.3), nhiệm vụ ngày ghi `mission_reward` (7.4), analytics + trang admin retention/onboarding (7.5), onboarding + hướng dẫn trận đầu (7.6), đăng nhập Google (7.7). Kèm 8.2 security review (gộp cùng đợt).
- Chốt: mọi ghi nhiệm vụ/analytics chạy trong transaction nghiệp vụ sau `lockUser`; thứ tự khoá users → pack_boxes → player_cards (id tăng) → squads; rate limit chạy trước 401; không làm PvP trong MVP.
- Cách làm: Fable làm 7.3, Gemini làm 7.4–7.6 + 8.2 trên worktree riêng, Gemini review chéo, Opus review cuối + gộp (`6c44f0a`, 845 test xanh, `ledger:check` 0 lệch).
- Còn dở: 7.7 chờ Client ID Google thật; 8.1 E2E hoãn sang tuần sau; ghi chú cookie giả vẫn tra DB một lần trước rate limit; vài mục "Nên sửa" nhỏ của review 7.4/7.5 (bỏ invalidate missions thừa sau trận, mốc ngày admin lấy theo đồng hồ trình duyệt) chưa làm.

## Giai đoạn 6 — Thẻ & đội hình + nền server (2026-11-03) ✅
- Server Fastify + Postgres/Drizzle: đăng ký/đăng nhập phiên cookie, ví + sổ cái append-only, quà tân thủ, 150 thẻ hư cấu, gacha box draw 2/10/30/58 bằng CSPRNG (test 10.000 hộp chi-bình phương), idempotency, bán thẻ, đội hình, ép thẻ +1→+5 có may mắn (server 6.12a, màn ép 6.12b).
- Web: router + đăng nhập, cửa hàng + màn mở thẻ lật CSS 3D, kho thẻ, đội hình kéo-thả, đá trận bằng đội của mình (6.11: Dễ thắng 79%, Khó 13% — đạt PRD).
- 2026-11-03 thêm 5.23 (chọc khe W giữ-nhả có thanh lực, theo yêu cầu) và sửa shader cỏ 3D. Lần đầu chạy 3 agent song song (worktree riêng, DB test riêng `pitch_test_{a,b,c}`), tôi gộp + check + push từng task.
- Tiếp theo: Giai đoạn 7 — 7.3 (toàn vẹn sổ cái & thử sửa request).

## Giai đoạn 5 — MVP lõi: trận đấu offline (2026-10-25) ✅
- `packages/sim` tất định 60 tick/s: vật lý bóng 3D, cầu thủ theo chỉ số + thể lực, chuyền giữ-nhả có thanh lực, sút, chọc khe W/Q+W, xoạc/tắc/phạm lỗi/thẻ, bóng chết, luân lưu, thay người, AI 2 tầng + thủ môn, 2 mức khó cân chỉnh bằng mô phỏng (5.13). ~490 test Vitest.
- Render chuyển từ Phaser sang **Three.js** (ADR-0009): sân 3D camera truyền hình, cầu thủ Mixamo (không commit file, thiếu thì dùng khối), HUD React + minimap, menu Đồ hoạ (preset, đêm/hoàng hôn/ngày, SSAO tắt mặc định), khán giả ảnh động, replay quay chậm sau bàn thắng (S bỏ qua). Mức Cao ~80–90 FPS trên Intel UHD.
- Đổi tên game thành **MFG** (My Football Game), giữ package `@pitch/*`. Cuối giai đoạn: thủ môn ném tay từ vai, AI xoay người trước khi chuyền về sau, người nhận chạy đón theo đường bóng thật (cả máy).
- Còn dở: 5.18b `[~]` (đã thay bằng Mixamo 5.18d), 5.14 hướng dẫn trận đầu hoãn sang 7.6. Cơ chế mới chờ người dùng chơi thử. Tiếp theo: Giai đoạn 6 — `docs/plans/phase-6-cards-squad.md`.

## Giai đoạn 4 — Thiết kế UI/UX (2026-10-10) ✅
- Viết `docs/DESIGN.md`: phong cách "Sân đêm" (nền xanh đen, chữ trắng phấn, nút chanh, vạch kẻ sân làm khung UI, thẻ vát góc), font Barlow Condensed + Be Vietnam Pro, phác thảo 6 màn (menu, HUD, mở thẻ, kho, đội hình, cửa hàng).
- Design tokens: `apps/web/src/styles/tokens.css` + `docs/design/design-tokens.json` (cho Phaser). Màu độ hiếm Đồng/Bạc/Vàng/HT kèm nhãn + số ◆ + kiểu khung để không chỉ dựa vào màu; tương phản chữ đạt AA.
- Chốt: phím điều khiển (bỏ Tab, Esc tạm dừng mọi lúc), avatar vector sinh từ `avatar_seed`, viết tắt vị trí/chỉ số bằng tiếng Anh (GK/DF/MF/FW, PAC/SHO/…), ADR-0008 animation lật thẻ bằng CSS 3D + WAAPI (không thêm thư viện).
- Prototype `docs/design/prototypes/pack-opening.html` đã được duyệt. Tiếp theo: Giai đoạn 5 — task đầu tiên trong `docs/plans/phase-5-match-offline.md`.

## Giai đoạn 3 — Kiến trúc & kế hoạch triển khai (2026-10-10) ✅
- Viết `docs/ARCHITECTURE.md`: sơ đồ module, schema 13 bảng (CHECK xu ≥ 0, ledger append-only, khoá theo thứ tự users → pack_boxes → player_cards → squads), 19 endpoint `/api/v1`, luồng mở thẻ server (idempotency + FOR UPDATE + CSPRNG), match token.
- `docs/plans/`: 42 task cho GĐ5–9 (blueprint, đã qua review phản biện, sửa 23 phát hiện). Đưa đăng nhập/ví cơ bản từ GĐ7 lên GĐ6 vì gacha server cần biết người chơi.
- Skeleton pnpm monorepo (`apps/web`, `apps/server`, `packages/sim`, `packages/shared`): `pnpm dev/test/lint/typecheck/build` chạy được; lint chặn Phaser/DOM/`Math.random` trong sim. TypeScript khoá 6.0 (typescript-eslint chưa hỗ trợ TS 7).
- Chốt thêm trong PRD: ép thẻ +5 = tổng +7 chỉ số; D7 retention tính theo "có sự kiện bất kỳ", thêm `session_seen`.
- Cần cài Docker Desktop trước task 6.1a (Postgres). Tiếp theo: Giai đoạn 4 — DESIGN.md.

## Giai đoạn 2 — Spec (PRD) & quyết định kỹ thuật (2026-10-09) ✅
- Viết `docs/PRD.md`: 7v7 vs máy (2 hiệp × 3 phút, phạm lỗi/thẻ, luân lưu, thể lực + thay người), 4 độ hiếm Đồng→Huyền thoại, hộp 100 phiếu (2/10/30/58), gói 1 thẻ 100 xu / gói 5 thẻ 450 xu, ép +1→+5 có điểm may mắn, giới hạn 15 trận thưởng/ngày, mục tiêu D7 ≥ 15%.
- Chốt tên cầu thủ hư cấu "quen tai", **không** dùng tên nhại (rủi ro pháp lý khi phát hành).
- 7 ADR: TS monorepo + `packages/sim` dùng chung, Phaser 3, React + Vite, Fastify, PostgreSQL + Drizzle, không realtime trong MVP, Docker Compose (hosting còn proposed).
- Thời hạn ~3–4 tháng là mốc mềm. Tiếp theo: Giai đoạn 3 — ARCHITECTURE.md, kế hoạch task, skeleton.

## Giai đoạn 1 — Nghiên cứu & ý tưởng (2026-10-09) ✅
- Viết `docs/research.md`: so sánh FC Online, eFootball, Haxball, Football Legends, Hattrick; nghiên cứu engine 2D/3D, vật lý bóng, AI cầu thủ.
- **Đã chốt: phương án MVP B — Cân bằng**: 2D top-down 7v7 đá với máy (2 mức khó), 4 độ hiếm, gói box draw ~150 thẻ hư cấu, ép thẻ +1→+5, 3 sơ đồ, nhiệm vụ ngày + phí ép thẻ.
- Hướng kỹ thuật đề xuất (chưa phải ADR): Phaser 3/PixiJS, vật lý bóng tự viết dùng chung client/server, AI 2 tầng + steering behaviors.
- Tiếp theo: Giai đoạn 2 — viết PRD và ADR.

## Giai đoạn 0 — Khởi động (2026-10-08) ✅
- Tạo khung tài liệu: `docs/PROGRESS.md`, `docs/BACKLOG.md`, `docs/adr/`, `docs/plans/`.
- Khởi tạo git, thêm `.gitignore` cho dự án web (Node/JS).
- Chưa có quyết định kỹ thuật nào. Tiếp theo: Giai đoạn 1 — Nghiên cứu & ý tưởng.
