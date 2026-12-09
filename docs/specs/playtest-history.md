# Lịch sử yêu cầu playtest (rà lại 10/12/2026 — mục F0 của `playtest-1012/spec.md`)

Mỗi yêu cầu cũ của người dùng một dòng. Cột:
- **Test**: test tự động bảo vệ hành vi (— = không có).
- **Giao diện**: hành vi đã thấy được trong game chưa (Có / Thiếu / Không cần).
- **Duyệt**: người dùng đã xem tận mắt chưa, theo ghi chép (ngày) — "chưa ghi" = không có ghi chép duyệt, không có nghĩa là sai.
- **Mục F**: dòng nào thiếu test / thiếu giao diện / người dùng báo lại → mục F mới trong spec.

Nguồn: `note.txt` (06/12), `docs/GAMEPLAY-NOTES.md`, `docs/PRD.md` (các dòng "đổi/thêm 2026-11-…"), `docs/BACKLOG.md`, git log từ 14/11.

## A. note.txt + playtest 06/12 (GAMEPLAY-NOTES mục 1–17)

| # | Yêu cầu | Commit | Test | Giao diện | Duyệt | Mục F |
|---|---|---|---|---|---|---|
| A1 | Đánh đầu bằng D có thanh lực; thả ngang đầu = đánh đầu, thấp = sút | 6d956e1 | `header.match.test.ts` | Có | chưa ghi | F6 (10/12: tự đánh đầu vô lý) |
| A2 | Có động tác nhận bóng, không dính thẳng vào chân | 6d956e1, d85cae7, c822d55, 2883886 | `header.match.test.ts` (đỡ bóng 9 tick), `playerModel.test.ts` | Có | chưa ghi | F4 (10/12: bóng vẫn "dính" khi rê) |
| A3 | AI / thủ môn xoay mặt về hướng chuyền trước khi đá | a1dec03, 31edb60 | `match.facing.test.ts` | Có | chưa ghi | |
| A4 | Tình huống cố định không được tự chuyền cho mình (chạm 2 lần) | 46f0a0d | `match.doubletouch.test.ts` | Có (HUD "chạm hai lần") | chưa ghi | |
| A5 | Thay người chờ bóng chết + bảng THAY NGƯỜI | 45258ab | `pendingSub.test.ts`, `substitution.test.ts`, `MatchHud.test.tsx` (menu) | Có | chưa ghi | F10 (bảng THAY NGƯỜI 4 s chưa có test render) |
| A6 | Hết hiệp 1 phải có bảng to | 45258ab, 38a3ed5 → 66cdfd8 (HalfTimeScreen) | `MatchHud.test.tsx` (HalfTimeScreen) | Có | 10/12 (HalfTimeScreen) | F2 (bỏ banner thừa) |
| A7 | Sút xoáy nhắm đích, bóng cong từ chân | c46b718 | `shoot.test.ts` | Có | chưa ghi | |
| A8 | Thủ môn bên trái màn hình xoay sai hướng | a1dec03 | `match.facing.test.ts` (thủ môn nhìn bóng) | Có | chưa ghi | |
| A9 | Ném biên không được ném ra ngoài (kẹp ±80°) | 2a74f5c | `match.throwin.test.ts` | Có | chưa ghi | |
| A10 | Ném biên có thanh lực + lấy đà | 2a74f5c, 3d2275d | `match.throwin.test.ts` | Có | chưa ghi | |
| A11 | Giao bóng đứng yên, chỉ quay khi bấm S | a1dec03 | `match.facing.test.ts` | Có | chưa ghi | |
| A12 | Ném biên xoay tại chỗ, không dịch chuyển | 2a74f5c | `match.throwin.test.ts` | Có | chưa ghi | |
| A13 | Ép thẻ không tốn xu; mở được thẻ trùng | 4344b15 | `upgrade.test.ts` (domain, route, web), `UpgradeStats.test.tsx` | Có | chưa ghi | |
| A14 | Hàng rào đá phạt | a1e98d7, 5faa189 | `wall.test.ts`, `possession.test.ts` | Có | chưa ghi | |
| A15 | Đồng đội chạy vào vòng cấm khi dẫn bóng ở cánh | 9eb2f76 | `match.wing.test.ts` | Có | chưa ghi | |
| A16 | Camera phạt đền kiểu truyền hình, ẩn người chắn | 06068b5 | `camera.test.ts` | Có | chưa ghi | |
| A17 | Thủ môn ôm bóng không rời vòng cấm, W thả bóng, tư thế ôm | 1323319, b6cfe54 | `match.gkhold.test.ts` | Có | chưa ghi | |
| A18 | Giao bóng: mọi cầu thủ ở phần sân nhà | 9f2f4c0 | `match.gkhold.test.ts` ("giao bóng: mọi người ở phần sân nhà") | Có | chưa ghi | |
| A19 | Đồng đội máy (đội người chơi) không tự đánh đầu | 83c3827 | `header.match.test.ts` | Có | chưa ghi | |
| A20 | Móc bóng chỉ khi quay lưng về khung | c7e8560 | `volley.test.ts` | Có | chưa ghi | |
| A21 | Clip đi/chạy hai dáng, quay đầu, chạy chéo, đỡ bóng | 20bb337 | `animation.test.ts`, `playerModel.test.ts` | Có | chưa ghi | |

## B. Tình huống cố định, chân, đánh đầu (16–17/11, PRD dòng 126–129, 174–175)

| # | Yêu cầu | Commit | Test | Giao diện | Duyệt | Mục F |
|---|---|---|---|---|---|---|
| B1 | Camera sau lưng người đá (đá phạt, phạt đền, phạt góc, phát bóng) | 4958fb7, dbd2757, 0d8dc24 | `camera.test.ts` | Có | 16/11 (video) | |
| B2 | Mũi tên ngắm, Shift dời điểm chạm, widget điểm chạm | 0f9a099, 25804c2, 5f034d9 | `setPieceAim.test.ts`, `view.test.ts` | Có | 16/11 (video) | |
| B3 | Giữ S/A tích lực ở đá phạt / phạt góc / phát bóng | a3d4b58 | `match.fouls.test.ts`, `view.test.ts` | Có | chưa ghi (sửa sau video) | |
| B4 | Phạt đền vòng ngắm 2D đổi màu theo lực, lấy đà 0,8 s | 42e83a7, 2510f74, 8f69b29 | `setPieceAim.test.ts`, `view.test.ts`, `match.penalty.test.ts` | Vòng: Có. Chạy đà: **Thiếu** (đứng 0,8 s rồi sút) | 16/11 (vòng) | F3 |
| B5 | Sút xoáy Z+D | 9966746, f3e47e6 | `shoot.test.ts`, `ball.test.ts` | Có | chưa ghi | |
| B6 | Chân thuận + chân nghịch 2–5★, máy tự chọn chân | ae95989, 3d36f87 | `foot.test.ts`, `card-generator.test.ts` | Trong trận: Có. Trên thẻ: **Thiếu** | chưa ghi | F7 |
| B7 | Animation đá chân trái (lật gương) | d6da33a | `animation.test.ts` | Có | 16/11 (video trong trận) | |
| B8 | Thủ môn bắt theo độ cao, đổ người, với hụt, bật nhảy bắt bóng tạt | 5281eef, 7df2795 | `playerModel.test.ts`, `goalkeeper.test.ts` | Có | 16/11 (video trong trận) | |
| B9 | Sim đánh đầu + thủ môn băng ra bắt bóng bổng | 1b6f80c, 9de0a36 | `header.test.ts`, `header.match.test.ts` | Có | chưa ghi | F6 |
| B10 | Bóng nhanh khó dính chân, có thể bật ra (hitbox) | 0653d58 | `possession.test.ts` | Có | 16/11 (chốt cân bằng) | F5 (10/12: mất bóng vô lý) |

## C. Luật trận 14–15/11 (PRD dòng 116–125)

| # | Yêu cầu | Commit | Test | Giao diện | Duyệt | Mục F |
|---|---|---|---|---|---|---|
| C1 | Hạn 15 s mọi tình huống cố định, vòng đếm ngược 5 s | fed3cd0 | `match.limits.test.ts`, `view.test.ts` | Có | chưa ghi | |
| C2 | Đặt thẳng cầu thủ vào vị trí, che màn chuyển cảnh | 6f239e8 | `match.deadball.test.ts`, `transition.test.ts` | Có | chưa ghi | |
| C3 | Thủ môn không bị đỏ, tối đa 1 vàng | 0b02676, 0899aa9 | `match.fouls.test.ts` | Có | chưa ghi | |
| C4 | Máy Dễ bắt phạt đền kém hơn | 4c2c768, ae95989 | `match.penalty.test.ts`, `balance.slow.test.ts` | Không cần | chưa ghi | |
| C5 | Còi hết hiệp chờ phạt đền / cú sút đang bay | (14/11) | `match.limits.test.ts` | Có | chưa ghi | |
| C6 | Ô GK chỉ nhận thẻ thủ môn | c3f04f2 | `squad.test.ts` (server, shared) | Có | chưa ghi | |

## D. Đợt 10 agent (09–10/12)

| # | Yêu cầu | Commit | Test | Giao diện | Duyệt | Mục F |
|---|---|---|---|---|---|---|
| D1 | Thống kê trận (sút, trúng đích, kiểm soát bóng, ghi bàn/kiến tạo) | a3074cc | `matchStats.test.ts`, `MatchHud.test.tsx` | Có | chưa (demo chưa làm) | F11 |
| D2 | Quãng dừng sau bàn thắng (2 s) / phạm lỗi (1 s) | c426ed6 | `match.limits.test.ts`, `match.fouls.test.ts`, `transition.test.ts` | Có | chưa | F11 |
| D3 | Bóng va thân người bật ra, hàng rào chặn bóng | 5faa189 | `possession.test.ts`, `wall.test.ts` | Có | chưa | F5 (nghi gây mất bóng), F11 |
| D4 | Tự đổi người đón bóng bổng | 605141d | `aerialSwitch.test.ts` | Có | chưa | F11 |
| D5 | AI tạt bổng từ cánh | d4151b1 | `player.test.ts` | Có | chưa | F11 |
| D6 | Thanh lực chuyền S/A/W | (đã có từ 10/14) | `match.test.ts`, `view.test.ts` | Có | chưa | |
| D7 | Tự xếp đội mạnh nhất, khoá Lưu khi thiếu người | b0b5971, e707148 | `squad.test.ts` (web) | Có | chưa | F11 |
| D8 | Đo độ mạnh mật khẩu zxcvbn-ts | 1db1eda | `passwordStrength.test.ts`, `PasswordStrengthMeter.test.tsx` | Có | chưa | F11 |
| D9 | Tải lười các màn menu | (09/12) | — (đo bằng kích thước bundle) | Không cần | Không cần | |
| D10 | Trang lịch sử trận | 2966b45 | `matches.history.test.ts` (server). Web: — | Có | chưa | F10 (trang web chưa có test), F11 |
| D11 | Màn Hết hiệp 1 phương án A | 66cdfd8 | `MatchHud.test.tsx` | Có | 10/12 | F2 |

## Kiểm bằng mắt trước deploy

Trước mỗi deploy quay video / chụp màn hình từng mục cho người dùng duyệt (kịch bản cấy tình huống: xem `xem-tinh-huong-co-dinh/DOC-TRUOC.txt`):

1. Chạy / đi / quay người / chạy chéo (A21)
2. Nhận bóng, rê bóng đổi hướng, kéo bóng (A2, F4)
3. Chuyền sệt / bổng / chọc khe có thanh lực (D6)
4. Sút thường, sút xoáy Z+D (A7, B5)
5. Đánh đầu, móc bóng, tự đổi người đón bóng bổng (A1, A20, B9, D4, F6)
6. Tắc đứng, xoạc, phạm lỗi + quãng dừng 1 s + thẻ (F1, D2, C3)
7. Mất bóng khi bị áp sát không tắc (F5)
8. Đá phạt: camera sau lưng, điểm chạm, hàng rào (B1–B3, A14)
9. Phạt đền + luân lưu: vòng ngắm, chạy đà, camera truyền hình (B4, A16, F3)
10. Ném biên (A9, A10, A12), giao bóng (A11, A18), phạt góc, phát bóng
11. Thủ môn: ôm bóng, W thả bóng, bắt theo độ cao, đổ người (A17, B8)
12. Bàn thắng: quãng dừng 2 s, phát lại, banner bàn thắng (D2)
13. Hết hiệp 1: chỉ HalfTimeScreen (F2, D11); thay người + bảng THAY NGƯỜI (A5)
14. Màn kết quả: thống kê (D1); lịch sử trận (D10)
15. Thẻ: chân thuận / chân nghịch (F7), kính lúp ở Đội hình (F9), tự xếp đội (D7)
16. Đăng ký: thanh độ mạnh mật khẩu (D8)
