# PRD — Game bóng đá web: MFG (My Football Game)

_Phiên bản 1.3 — 2026-11-24 (bản đầu 2026-10-09) — Trạng thái: cần kiểm chứng bằng playtest._
_Nguồn: `docs/research.md` (Giai đoạn 1), phương án MVP **B — Cân bằng** (`docs/PROGRESS.md`), hỏi đáp với chủ dự án._
_Mọi con số kinh tế/tỉ lệ là **giá trị khởi điểm**, nằm trong file config phía server, được cân chỉnh sau playtest mà không cần sửa PRD (trừ khi đổi cơ chế)._
_Cập nhật 2026-11-24: thêm **PvP đá trực tiếp** (§4.2a, ADR-0012; chi tiết yêu cầu ở `docs/specs/pvp-realtime/spec.md`)._

---

## 1. Tầm nhìn

"FC Online thu nhỏ trên trình duyệt": mở web là chơi được ngay, có trận 2D nhanh 6 phút, trong đó **chỉ số thẻ tạo khác biệt người chơi nhìn thấy được trên sân**, gacha **minh bạch** (box draw) và kinh tế tiền ảo **không lạm phát**.

**Vấn đề:** fan FC Online chơi casual muốn có vòng lặp "mở thẻ → xây đội → đá" trong những khoảng 10–20 phút rảnh, nhưng FC Online nặng, phải cài và gắn với nạp tiền. Game web hiện có thì hoặc chỉ có gameplay (Haxball, Football Legends), hoặc chỉ có quản lý (Hattrick); chưa game nào gộp đủ cả ba (xem research.md §1).

**Bằng chứng:** chủ yếu là **giả định**. Mới có phân tích đối thủ (research.md), chưa có dữ liệu người dùng. Cần kiểm chứng bằng playtest với 5–10 fan FC Online trước khi phát hành.

**Giả thuyết chính:**
> Chúng tôi tin rằng **trận đấu 2D ngắn có chỉ số thẻ ảnh hưởng thấy được, cộng gacha box draw minh bạch** sẽ giữ chân **fan FC Online casual chơi trên trình duyệt**.
> Chúng tôi biết mình đúng khi **Retention D7 ≥ 15%** (≥ 15% tài khoản mới quay lại vào ngày thứ 7).

**Mục đích dự án:** vừa làm portfolio vừa phát hành thật. Làm một mình cùng AI. Mốc mục tiêu **~3–4 tháng nhưng mềm**, có thể kéo dài vì usage AI còn dùng cho việc khác. Ưu tiên làm xong Must trước rồi mới tới Should.

## 2. Người chơi mục tiêu

**Người chơi chính: fan FC Online chơi casual**
- Đã quen với thẻ, độ hiếm, ép thẻ, đội hình của FC Online.
- Ngữ cảnh: giờ nghỉ, máy yếu hoặc máy công cộng, không muốn cài game nặng, không muốn nạp tiền.
- Tình huống khởi phát: có 10–20 phút rảnh và muốn "mở vài gói, đá vài trận".
- Thành công với họ: sau một phiên chơi thấy đội mạnh hơn (thẻ mới, thẻ +), và trận thắng nhờ thẻ tốt *cảm nhận được*.

**Job to be done:** _Khi có 15 phút rảnh trên máy tính, tôi muốn mở thẻ và đá vài trận bóng nhanh, để thấy đội của mình mạnh dần lên mà không phải cài game hay tiêu tiền thật._

**Không nhắm tới:**
- Người chơi mobile (MVP chỉ hỗ trợ bàn phím PC).
- Người chơi cạnh tranh hardcore, cần xếp hạng ELO, ghép theo trình độ, netcode rollback. _(PvP đá trực tiếp đã có từ 20/11/2026 nhưng chỉ ghép ngẫu nhiên + giao hữu, chưa có xếp hạng — §4.2a, BACKLOG.)_
- Người thích quản lý thuần không điều khiển (kiểu Hattrick).
- Người muốn nạp tiền thật để mạnh nhanh (game không có thanh toán thật).

## 3. User stories

| ID | Là… | Tôi muốn… | Để… |
|---|---|---|---|
| US-01 | người chơi mới | đăng ký và có ngay một đội đủ người cùng 1 gói thẻ miễn phí | chơi được trong vòng 2 phút |
| US-02 | người chơi | đá trận 7v7 với máy, chọn mức Dễ/Khó | kiếm xu và thử đội hình |
| US-03 | người chơi | cảm nhận thẻ tốt chạy nhanh hơn, sút chuẩn hơn | thấy công sưu tầm có giá trị |
| US-04 | người chơi | mua gói thẻ và xem hộp còn bao nhiêu thẻ mỗi độ hiếm | biết rõ cơ hội, không thấy bị lừa |
| US-05 | người chơi | xem kho thẻ, lọc theo vị trí/độ hiếm, bán thẻ thừa | dọn kho và kiếm thêm xu |
| US-06 | người chơi | ép thẻ lên +1…+5 và biết trước tỉ lệ thành công | làm mạnh thẻ yêu thích |
| US-07 | người chơi | chọn sơ đồ, xếp 7 đá chính + dự bị | tối ưu đội theo lối chơi |
| US-08 | người chơi | thay người và quản lý thể lực trong trận | dùng tới cầu thủ dự bị |
| US-09 | người chơi | làm 3 nhiệm vụ mỗi ngày | có lý do quay lại hằng ngày |
| US-10 | người chơi | đăng nhập ở máy khác vẫn còn đội và xu | dữ liệu an toàn trên server |
| US-11 | chủ dự án | đo được D7 retention, số trận, số gói mở | biết giả thuyết đúng hay sai |

## 4. Phạm vi tính năng

### 4.1 MVP (MoSCoW)

| Ưu tiên | Tính năng | Lý do |
|---|---|---|
| Must | F1 Trận đấu 2D top-down 7v7 vs máy, 2 mức khó | Rủi ro lớn nhất, là lõi trải nghiệm |
| Must | F2 Luật trận: biên, phạm lỗi xoạc + thẻ vàng/đỏ, luân lưu khi hòa | Cho cảm giác "bóng đá thật" |
| Must | F3 Thể lực + thay người khi bóng chết | Cho dự bị và chỉ số Thể lực có ý nghĩa |
| Must | F4 Hệ thống thẻ: 4 độ hiếm, ~150 thẻ hư cấu, chỉ số ảnh hưởng gameplay | Vòng lặp sưu tầm |
| Must | F5 Mở gói kiểu box draw (gói 1 và gói 5) chạy ở server | Gacha minh bạch, chống gian lận |
| Must | F6 Đội hình: 3 sơ đồ, 7 chính + dự bị, phạt xếp sai vị trí | Vòng lặp xây đội |
| Must | F7 Ví xu + thưởng trận có giới hạn/ngày, sổ giao dịch | Kinh tế, chống lạm phát |
| Must | F8 Tài khoản: đăng ký/đăng nhập, dữ liệu ở server | Ràng buộc server-authoritative |
| Must | F9 Quà tân thủ | Rút ngắn thời gian tới trận đầu tiên |
| Should | F10 Ép thẻ +1→+5 có điểm may mắn | Chỗ tiêu xu (sink) chính, giữ chân lâu dài |
| Should | F11 Bán thẻ cho hệ thống | Dọn kho, sink thẻ |
| Should | F12 Nhiệm vụ ngày | Động lực quay lại → D7 |
| Should | F13 Ghi sự kiện phân tích (analytics) | Đo được giả thuyết |
| Could | F14 Hướng dẫn chơi trận đầu (tutorial) | Giảm bỡ ngỡ với điều khiển |

### 4.2 Sau MVP (theo thứ tự ưu tiên)
1. **PvP bất đồng bộ**: đá với đội hình người khác do AI điều khiển, server mô phỏng, có bảng xếp hạng.
2. Chợ chuyển nhượng giữa người chơi, có phí chợ.
3. Điều khiển cảm ứng/mobile, tay cầm.
4. CLB/quốc tịch hư cấu + bonus "team color".
5. Xếp hạng mùa.
6. ~~PvP thời gian thực (netcode server authoritative).~~ **Đã đưa vào làm từ 20/11/2026** (người dùng giao trực tiếp), xem §4.2a. Phần chưa làm (ELO, rollback, nhiều instance, trang lịch sử trận) nằm ở `docs/BACKLOG.md`.

### 4.2a PvP đá trực tiếp (đã gộp main 2026-11-24)

Hai người chơi đá với nhau theo thời gian thực, mỗi người điều khiển đội mình bằng bộ phím và luật như đá với máy (§5). Yêu cầu đầy đủ: `docs/specs/pvp-realtime/spec.md`; quyết định kỹ thuật: [ADR-0012](adr/0012-pvp-lockstep.md).

| Mục | Quy định |
|---|---|
| Hai kiểu trận | Đội nhà/đội khách do server tung đồng xu lúc dựng trận (cả phòng lẫn hàng chờ). **Giao hữu** (tạo phòng, nhận mã 6 ký tự, bạn nhập mã; phòng hết hạn sau 10 phút): không xu, không tính nhiệm vụ, không tính vào 15 trận/ngày, UI báo trước khi đá. **Ghép ngẫu nhiên** (bấm "Tìm trận", ai vào hàng chờ trước được ghép trước, không xét sức đội hình): có thưởng |
| Hàng chờ | Sau 60 s hiện thêm nút "Đá với máy"; quá 5 phút tự rời hàng chờ. Mỗi tài khoản chỉ một lượt chờ hoặc một trận tại một thời điểm |
| Nhịp trận | Server giữ nhịp 60 tick/s và chạy sim bóng của riêng nó; tỉ số chính thức do server chốt, không tin tỉ số trình duyệt báo. Mỗi người dùng đội hình đã lưu, không có bước chọn đội riêng |
| Khác với đá máy | **Không có tạm dừng**. Mất focus/chuyển tab thì cầu thủ của người đó nhận phím rỗng. Nghỉ giữa hiệp: **cả hai** bấm chuyền mới đá tiếp, không thì tự đá sau 30 s. Thay người gửi qua server, chỉ có hiệu lực khi bóng chết. Điện thoại bị chặn như đá máy |
| Rớt mạng / bỏ trận | Cầu thủ người rớt đứng yên, trận vẫn chạy. Mỗi lần rớt được chờ tối đa 30 s, tổng rớt cả trận quá 60 s thì **xử thua**: tỉ số 3-0 cho người ở lại (giữ tỉ số nếu họ đang dẫn hơn 3 bàn). Đóng tab / bấm rời trận tính như rớt mạng. Cả hai cùng rớt quá 30 s thì huỷ trận, không thưởng |
| Lệch đồng bộ | Hai trình duyệt gửi mã băm trạng thái mỗi 60 tick để server đối chiếu. Lần lệch đầu của một bên: dựng lại màn hình theo diễn biến đúng của server. Lệch lần hai của cùng bên: bị xử thua. Cả hai cùng lệch lần hai: huỷ trận, không thưởng |
| Thưởng (chỉ ghép ngẫu nhiên) | Theo bảng thưởng máy **Khó** (§7.1), cộng đúng một lần mỗi người mỗi trận. Tính vào 15 trận/ngày và nhiệm vụ chung (chơi trận, thắng trận, ghi bàn, giữ sạch lưới), **không** tính nhiệm vụ "đá trận máy Khó". Người bị xử thua không nhận xu, không tính nhiệm vụ nhưng vẫn mất 1 lượt trong 15 trận/ngày. Hai tài khoản gặp nhau quá 3 trận ngẫu nhiên trong ngày thì các trận sau không thưởng (chống cày xu) |
| Giới hạn | Tối đa 50 phiên đồng thời (`PVP_MAX_SESSIONS`, quá thì báo máy chủ bận); 4 kết nối PvP mỗi IP; kết nối phải cùng nguồn (`Origin`) và đã đăng nhập; đăng xuất / xoá tài khoản ngắt mọi kết nối PvP |
| Ngoài phạm vi | ELO, bảng xếp hạng, ghép theo trình độ, rollback, nhiều máy chủ, điều khiển cảm ứng, xem trận, chat/bạn bè, trang lịch sử trận (không làm trong đợt này; phần có ý định làm sau nằm ở BACKLOG, chat/bạn bè thuộc §4.3) |

### 4.3 Không làm (kể cả khi người chơi yêu cầu)
- **Thanh toán bằng tiền thật dưới mọi hình thức**: ràng buộc cố định, gacha chỉ dùng xu.
- **Tên/ảnh cầu thủ thật, tên nhại cầu thủ thật, logo CLB, thương hiệu FIFA/EA**: rủi ro pháp lý khi phát hành (quyền nhân thân, nhãn hiệu). Dùng tên hư cấu "quen tai" (xem F4).
- **11v11**: AI khó cân bằng (research.md §3). _(Đồ hoạ 3D từng nằm ở mục này; bỏ ngày 2026-10-14 theo quyết định chủ dự án, xem ADR-0009 — vẫn giữ yêu cầu ≥ 55 FPS.)_
- **Việt vị**: khó hiển thị và khó hiểu trên sân 7v7 nhỏ.
- **Chat, clan, bạn bè**: cần kiểm duyệt nội dung, ngoài trọng tâm.
- **Tiền ảo thứ hai (premium)**: chỉ một loại xu cho đơn giản và minh bạch.
- **AI học tăng cường**: quá nặng, chỉ dùng AI theo luật.

## 5. Luật trận đấu (F1–F3)

| Mục | Quy định |
|---|---|
| Góc nhìn (đổi 2026-10-14, ADR-0009) | 3D, camera kiểu truyền hình (nhìn chéo từ khán đài), bám bóng. Có mức đồ hoạ "Thấp" cho máy yếu |
| Số người | 7v7 (1 thủ môn + 6), người chơi điều khiển 1 cầu thủ, AI điều khiển phần còn lại |
| Thời lượng | 2 hiệp × 3 phút thời gian thật (ở tốc độ chuẩn 1×) + bù giờ, nghỉ giữa hiệp đổi sân (người chơi bấm chuyền để đá hiệp 2; **không bấm thì tự đá sau 30 s** — đổi 2026-11-14). **Trận vs máy chọn được tốc độ 0,75× / 1× / 1,25× / 1,5×** trước khi bắt đầu (chốt cố định suốt trận ở server, PvP luôn 1× — thêm 2026-12-25). Đồng hồ trong game hiển thị 0'–90', bù giờ hiện 45'+N' / 90'+N'. Đồng hồ chạy cả khi bóng chết; bù giờ = phần chờ thực hiện bóng chết vượt quá 3 s + 1 phút mỗi bàn thắng, làm tròn lên phút, tối đa 3 phút game (1 phút game = 4 s thật). Khi hiệp bước vào bù giờ, HUD hiện bảng "+N" (kiểu bảng điện của trọng tài thứ tư) vài giây rồi giữ "+N" nhỏ cạnh đồng hồ |
| Còi hết hiệp (đổi 2026-11-14) | Hết giờ khi đang chờ đá phạt đền → quả phạt đền vẫn được đá xong; có cú sút đang bay → chờ kết quả (vào lưới, thủ môn bắt hoặc cản bật ra xa khung thành, ra ngoài, có người khống chế; chạm nhẹ mà bóng vẫn đi về khung thành thì chờ tiếp) rồi mới thổi còi. Trong lúc chờ đồng hồ đứng. Trần an toàn: cú sút tối đa 3 s, phạt đền tối đa 20 s kể từ lúc đặt bóng |
| Đối thủ | Máy, mức **Dễ** (đội máy OVR TB ~60, AI phản ứng chậm, sai số chuyền/sút lớn) và **Khó** (OVR TB ~78, phản ứng nhanh) |
| Bóng ra ngoài | Ném biên / phạt góc / phát bóng, đơn giản hoá: tự đặt bóng, người chơi bấm chuyền để tiếp tục (AI tự thực hiện sau 3 giây nếu là đội máy). **Đặt thẳng cầu thủ vào vị trí (đổi 2026-11-15):** ở mọi tình huống cố định (ném biên, phạt góc, phát bóng, đá phạt, phạt đền, lượt luân lưu) cả hai đội được đặt ngay vào đội hình quanh bóng lúc bóng chết — người thực hiện sau bóng, đối phương ngoài khoảng cách tối thiểu — không ai đi bộ về. Màn hình giữ hình pha bóng (1,25 s sau phạm lỗi / 0,6 s bóng ra biên) rồi che màn chuyển cảnh, che kín mới hiện vị trí mới nên người xem không thấy cầu thủ nhảy chỗ |
| Giới hạn thời gian của người chơi (đổi 2026-11-14) | Thủ môn đội người chơi **ôm bóng bằng tay tối đa 10 s**; **mọi tình huống cố định — giao bóng, ném biên, phạt góc, phát bóng, đá phạt, phạt đền và lượt sút luân lưu — tối đa 15 s** (mở rộng 2026-11-15; trước đó chỉ đá phạt / phạt đền / luân lưu), tính **từ lúc người thực hiện đã đứng trước bóng và màn chuyển cảnh đã mở xong** (không còn tính từ tick phạm lỗi: mốc = tick bóng chết + thời gian giữ hình 1,25 s sau phạm lỗi / 0,6 s bóng ra biên / ~0,8 s sau bàn thắng / 1 s giữa hai lượt luân lưu + ~0,33 s mở màn, sim tự tính nên server chạy không có giao diện vẫn y hệt). Hết hạn thì máy thực hiện hộ (thủ môn phát bóng như thủ môn AI; các tình huống cố định do AI chọn cách thực hiện như khi đội máy được hưởng; đá phạt/phạt đền đang giữ nút sút thì sút luôn với lực đang nạp). **5 giây cuối** trên đầu cầu thủ hiện **vòng đếm ngược** (trước đó không hiện gì): vòng tròn nhỏ chỉ có viền, số 5 → 1 ở giữa, viền vàng chuyển dần sang đen theo chiều kim đồng hồ từ đỉnh, tới 0 thì cả vòng đen. Thủ môn đang ôm bóng xoay gắt không làm tuột bóng. Vòng đếm ngược áp cho mọi loại trên. Phím hành động bấm (hoặc còn giữ) lúc màn chuyển cảnh đang che không tác động trận: phải nhả ra rồi bấm lại. Chờ quá 3 s vẫn bị tính bù giờ như cũ |
| Phạm lỗi | Xoạc không chạm bóng trước, hoặc xoạc từ phía sau → phạm lỗi; **tắc đứng (D, đổi 2026-12-10)** chỉ phạm lỗi khi chân/thân người tắc chạm người dẫn bóng ở cuối pha ra chân 0,3 s mà không chạm bóng trước (hoặc chạm bóng nhưng thua tung và vẫn đụng người) — đứng gần nhau, hoặc tắc hụt kể cả từ phía sau, không phạt; đối phương được đá phạt tại chỗ (trong vòng cấm → phạt đền). Xoạc từ sau khi đối phương đang đối mặt khung thành → thẻ vàng; 2 thẻ vàng = đỏ; xoạc thô bạo (tốc độ cao từ phía sau) có xác suất thẻ đỏ trực tiếp. Thẻ đỏ: cầu thủ rời sân, đội chơi thiếu người. **Thủ môn không bao giờ bị thẻ đỏ**, tối đa 1 thẻ vàng: đã có vàng thì phạm lỗi tiếp chỉ thổi phạt, không rút thêm thẻ (giống FC Online, chốt 2026-11-15) |
| Hòa sau 2 hiệp | Đá **luân lưu** 5 lượt mỗi đội, sau đó đá đến khi phân thắng bại (sudden death) |
| Phạt đền (đổi 2026-11-14, 2026-11-15) | Tỉ lệ thành bàn mục tiêu **~75%** (đo bằng luân lưu AI 4.000 lượt: gặp máy Khó 75,0%; cú sút của máy Dễ 78,1%). Sai số cú sút phạt đền không phụ thuộc mức độ khó của máy, chỉ theo chỉ số Sút của người sút và Phản xạ của thủ môn. **Máy Dễ: thủ môn bắt phạt đền kém hơn (2026-11-15)** — xác suất đoán đúng hướng nhân 0,8 (đổi 2026-11-16 khi có vòng ngắm phạt đền; trước đó 0,5), nên người chơi ghi phạt đền trước máy Dễ dễ hơn: người chơi giỏi **~82%** (trước máy Khó ~71%), để AI đội khởi đầu sút hộ ~80%. Cú sút phạt đền của máy và mức Khó giữ nguyên |
| Thể lực | Mỗi cầu thủ có thanh thể lực 100%. Chạy nước rút làm thanh tụt nhanh, chạy thường tụt chậm, đứng yên hồi lại. Tốc độ hao phụ thuộc chỉ số Thể lực. Dưới 30% thì tốc độ tối đa và độ chính xác giảm dần |
| Thay người | Tối đa **3 lượt/trận**, chỉ khi bóng chết: giao bóng (đầu hiệp, sau bàn thắng), ném biên, phạt góc, phát bóng, **đá phạt**, nghỉ giữa hiệp. **Không thay lúc đang chờ đá phạt đền** và trong loạt luân lưu (làm rõ 2026-11-14). Mở menu thì trận tạm dừng. Đội máy cũng thay người khi cầu thủ dưới 30% thể lực. Thủ môn chỉ đổi thủ môn, cầu thủ ngoài sân chỉ đổi cầu thủ ngoài sân (thủ môn không bị đỏ nên không còn ngoại lệ thay thủ môn bị đỏ, bỏ 2026-11-15) |
| Điều khiển (kiểu FC Online, đổi 2026-10-11; DESIGN v2 §6.2 cũ, nay chỉ còn ở đây) | Mũi tên: di chuyển · E (giữ): chạy nước rút · **có bóng**: S = chuyền sệt, A = chuyền bổng — **giữ để nạp lực, nhả mới chuyền** (đổi 2026-10-14: lực càng lớn càng ưu tiên người nhận xa, bóng càng căng; bấm nhanh = chuyền ngắn; giao bóng và ném biên vẫn bấm là chuyền, các tình huống cố định khác xem dòng dưới), D = sút (giữ để tăng lực, nhả để sút); W = chọc khe, Q+W = chọc khe bổng — **cũng giữ để nạp lực, nhả mới chọc** (đổi 2026-11-03: lực lớn thì ưu tiên người xa, bóng dẫn xa hơn trước người nhận và căng hơn); có thanh lực trên đầu cầu thủ khi giữ S/A/D/W · **không có bóng**: S = đổi cầu thủ, A = xoạc, D (giữ) = áp sát, tắc bóng (có pha ra chân ~0,3 s rồi mới có kết quả; đội người chơi chỉ người đang điều khiển mới tắc, đồng đội máy không tự giật bóng) · Esc: tạm dừng (mọi lúc); mục thay người trong menu tạm dừng chỉ bật khi bóng chết. Không dùng Tab. W/Q+W: task 5.16 (xong), lực chọc khe: 5.23. **Z+D (thêm 2026-11-16)** = sút xoáy: bóng đi chếch ra rồi cong vào góc xa (lực ×0,85, sai số ×0,8). **Shift+mũi tên** = dời điểm chạm bóng khi đá phạt/phạt góc. **Shift khi đang dẫn bóng (thêm 2026-12-25)** = động tác kỹ thuật theo sao kỹ thuật của thẻ: đảo chân (2★), + hướng ngang = gảy má ngoài (3★), + hướng ngược = xoay compa (4★); thiếu sao thì không làm được. Không có phím chọn chân: máy tự chọn chân đá (xem dòng "Chân đá") |
| Tình huống cố định của người chơi (đổi 2026-11-16) | Đá phạt, phạt đền, phạt góc, thủ môn phát bóng của đội người chơi: camera chuyển ra **sau lưng người đá** (lùi 6,5 m, cao 1,7 m, ẩn cầu thủ đứng sát camera); ném biên, giao bóng giữ camera truyền hình; đội máy hưởng thì không đổi góc. Mũi tên trái/phải xoay hướng ngắm. **Đá phạt (S/A/D), phạt góc và phát bóng (S/A): giữ để tích lực, nhả mới đá** (giao bóng, ném biên vẫn bấm là đá). Thanh lực nhỏ, viền tối nền sáng, trên đầu người đá. **Điểm chạm** (đá phạt, phạt góc): widget góc dưới-phải; chạm lệch hai bên → bóng bổng tầm trung và cong rõ (má trong/má ngoài theo chân đá), chạm thấp → bổng hơn, chạm đỉnh → bóng sệt; độ xoáy có sai số theo chỉ số Sút. **Phạt đền:** giữ D lấy lực, vòng ngắm 2D hiện giữa khung thành từ lúc giữ D; nhả D thì người đá lấy đà 0,8 s, trong lúc đó mũi tên trái/phải dời vòng. Lực mạnh → vòng cao + to; màu đổi đều theo lực từ xanh lá (nhẹ nhất) tới đỏ (hết lực), quá lực (> 0,8) thì vòng nở to; bóng vào điểm ngẫu nhiên trong vòng. Người đá đứng lệch 0,3 m về phía ngược chân đá |
| Chân đá (thêm 2026-11-16) | Mỗi thẻ có **chân thuận** (phải / trái / hai chân) và **chân nghịch 2–5★**. Trong trận máy tự chọn chân: bóng lệch bên nào so với hướng đá (quá ~10°) thì chân bên đó đá, gần thẳng hướng thì chân thuận. Đá bằng chân không thuận thì sai số nhân ×1,1 (4★) / ×1,25 (3★) / ×1,5 (2★); 5★ = hai chân, không lệch. Animation đá có bản chân trái (lật gương) |
| Bóng bổng (thêm 2026-11-16) | Bóng cao hơn tầm khống chế bằng chân (1 m): thủ môn trong vòng cấm nhà ôm được bóng tới 2,2 m (băng ra bắt bóng tạt); không thì cầu thủ gần nhất trong 0,9 m **đánh đầu** bóng tới 2,5 m (**đổi 2026-12-25:** cầu thủ máy chỉ đánh đầu khi ở một trong hai vòng cấm hoặc có đồng đội trống phía trước, còn lại để bóng rơi rồi đỡ; người chơi vẫn đánh đầu bằng D) — trong vòng cấm đối phương là đánh đầu về khung thành (lực 0,5, sai số ×1,6), ngoài đó là đánh đầu phá/chuyền theo hướng tấn công hoặc hướng người chơi bấm. **Móc bóng:** cầu thủ Sút ≥ 70 trong vòng cấm đối phương, bóng 1–1,9 m, xác suất 20–55% theo chỉ số Sút. Thủ môn có động tác theo độ cao bóng: xúc bóng sệt, bắt thấp, bắt ngang ngực, bắt cao, bật nhảy bắt bóng tạt; đổ người cản bóng sệt, bay người, bay người vươn cao; với hụt khi thủng lưới bóng cao |
| Kết quả | Thắng / Hòa (thua hay thắng luân lưu) / Thua. Tỉ số và thẻ phạt hiển thị cuối trận |

**Tiêu chí chấp nhận F1–F3**
- [x] Trận chạy đủ 2 hiệp × 3 phút + bù giờ (±1 giây), đổi sân sau hiệp 1, đạt **≥ 55 FPS trung bình** trên laptop tầm trung (Chrome, tích hợp GPU) với 14 cầu thủ. _(2026-11-14: Intel UHD, Cao 74,6 / Thấp 166,0 FPS TB — `docs/QA-REPORT.md` §2.4, §4.2.)_
- [x] Vật lý bóng chạy theo bước thời gian cố định (60 tick/s). Cùng trạng thái ban đầu và cùng chuỗi input thì cho cùng kết quả (test tự động).
- [x] Bóng qua hết vạch biên dọc → ném biên cho đội không chạm bóng cuối; qua vạch cuối sân → phạt góc hoặc phát bóng đúng luật (test tự động cho cả 3 trường hợp).
- [x] Xoạc không chạm bóng trước → phạm lỗi, đá phạt; phạm lỗi trong vòng cấm → phạt đền; vàng thứ 2 → đỏ và cầu thủ rời sân (test tự động).
- [x] Hòa sau 2 hiệp → luân lưu 5 lượt, rồi sudden death cho tới khi có kết quả.
- [x] Thay người chỉ mở được khi bóng chết (không phải lúc chờ phạt đền), tối đa 3 lượt, cầu thủ bị thẻ đỏ không được thay; thủ môn phạm lỗi tối đa thẻ vàng, không bao giờ bị đỏ (test tự động; đổi 2026-11-15).
- [x] Không có tình huống nào chờ người chơi vô hạn làm trận không kết thúc: thủ môn ôm bóng 10 s, mọi tình huống cố định (giao bóng, ném biên, phạt góc, phát bóng, đá phạt, phạt đền, luân lưu) 15 s, nghỉ giữa hiệp 30 s (test tự động). _(2026-11-14, mở rộng 2026-11-15)_
- [x] Hết giờ lúc chờ phạt đền hoặc cú sút đang bay: tình huống được đá xong rồi mới hết hiệp (test tự động). _(2026-11-14)_
- [x] Mức Khó cho tỉ lệ thắng của máy cao hơn Dễ rõ rệt: mô phỏng AI-vs-AI 100 trận, đội "người" dùng đội khởi đầu, thắng máy Dễ ≥ 60% số trận và thắng máy Khó ≤ 30%.
- [x] Cùng một tình huống sút, cầu thủ Sút 90 vào khung thành nhiều hơn cầu thủ Sút 55 ít nhất 25 điểm % (mô phỏng 1.000 cú sút).

## 6. Hệ thống thẻ (F4–F6, F10–F11)

### 6.1 Độ hiếm và kho thẻ

| Độ hiếm | OVR | Số mẫu thẻ (~150) | Màu (DESIGN.md §3.1) |
|---|---|---|---|
| Đồng | 50–64 | ~60 | Nâu đồng |
| Bạc | 65–74 | ~45 | Bạc |
| Vàng | 75–84 | ~30 | Vàng |
| Huyền thoại | 85–94 | ~15 | Tím/đen ánh |

- Phân bố vị trí trong mỗi độ hiếm xấp xỉ: TM 12%, Hậu vệ 30%, Tiền vệ 30%, Tiền đạo 28%.
- **Tên hư cấu "quen tai"**: tên hợp với quốc tịch giả định, kèm biệt danh lối chơi (VD: _Rafinho Duarte – "Ma tốc độ"_). **Không** dựa trên một cầu thủ thật cụ thể nào. Dữ liệu thẻ nằm trong file seed riêng.
- Thẻ gồm: tên, biệt danh, vị trí, độ hiếm, chỉ số, OVR, ảnh đại diện vẽ/sinh tự động (không dùng ảnh thật).
- Thuộc tính CLB/quốc tịch để **sau MVP**.

### 6.2 Chỉ số (thang 1–99) và tác động trong trận

| Chỉ số | Áp dụng | Tham số gameplay |
|---|---|---|
| Tốc độ | Cầu thủ ngoài sân | Tốc độ tối đa, gia tốc |
| Sút | Cầu thủ ngoài sân | Lực sút tối đa, sai số góc sút |
| Chuyền | Cầu thủ ngoài sân | Sai số góc/lực chuyền, tầm chuyền bổng |
| Rê bóng | Cầu thủ ngoài sân | Độ dính bóng khi xoay hướng, khả năng giữ bóng khi bị tranh |
| Phòng ngự | Cầu thủ ngoài sân | Bán kính/tỉ lệ tranh bóng, xoạc sạch (ít phạm lỗi hơn) |
| Thể lực | Mọi cầu thủ | Tốc độ hao thể lực |
| Phản xạ | Thủ môn | Thời gian phản ứng với cú sút |
| Bắt bóng | Thủ môn | Tỉ lệ bắt dính hay đẩy ra |
| Vị trí | Thủ môn | Chọn vị trí đứng, bán kính bao phủ |
| Phát bóng | Thủ môn | Độ chính xác phát bóng/chuyền |
| Chân thuận (thêm 2026-11-16) | Mọi cầu thủ | Phải / trái / hai chân. Quyết định chân đá khi bóng gần thẳng hướng, vị trí đứng khi đá phạt, má trong/má ngoài khi chạm lệch. Không tính vào OVR |
| Chân nghịch 2–5★ (thêm 2026-11-16) | Mọi cầu thủ | Sai số khi đá bằng chân không thuận: 5★ không lệch (= hai chân), 4★ ×1,1, 3★ ×1,25, 2★ ×1,5. Không tính vào OVR |

**Phân bố chân trong 150 thẻ hư cấu** (sinh ngẫu nhiên lúc tạo danh mục, không lấy từ dữ liệu thật): 111 phải, 33 trái, 6 hai chân (4%, chốt ≤ 5%). Chân nghịch: 2★ chỉ ở thẻ Đồng (29) và ít thẻ Bạc (5); 3★ phổ biến nhất (74); 4★ 36; 5★ 6 (chính là 6 thẻ hai chân).

**OVR** = trung bình có trọng số theo nhóm vị trí (làm tròn):
- Tiền đạo: Sút 30, Tốc độ 25, Rê 20, Chuyền 10, Thể lực 10, Phòng ngự 5
- Tiền vệ: Chuyền 30, Rê 20, Thể lực 20, Sút 10, Tốc độ 10, Phòng ngự 10
- Hậu vệ: Phòng ngự 40, Tốc độ 20, Thể lực 20, Chuyền 15, Rê 5
- Thủ môn: Phản xạ 35, Bắt bóng 30, Vị trí 25, Phát bóng 10, (Thể lực dùng riêng cho hao thể lực)

### 6.3 Mở gói — box draw (F5)

- Mỗi người chơi có **1 hộp riêng 100 phiếu**: **2 Huyền thoại / 10 Vàng / 30 Bạc / 58 Đồng**.
- Mỗi thẻ mở ra là bốc 1 phiếu **không hoàn lại**: bốc độ hiếm trước, rồi chọn ngẫu nhiên đều 1 mẫu thẻ trong độ hiếm đó.
- Hộp hết phiếu thì tự làm mới với đủ 100 phiếu.
- UI luôn hiển thị số phiếu còn lại theo từng độ hiếm, và tỉ lệ của lần bốc kế tiếp (= số còn lại / tổng còn lại).
- Tỉ lệ khởi điểm tương đương **2% / 10% / 30% / 58%**, được công bố trong trang "Tỉ lệ".

| Gói | Giá | Nội dung |
|---|---|---|
| Gói 1 thẻ | 100 xu | Bốc 1 phiếu |
| Gói 5 thẻ | 450 xu (rẻ 10%) | Bốc 5 phiếu. **Đảm bảo ≥ 1 Bạc trở lên**: nếu 4 phiếu đầu đều là Đồng và hộp còn phiếu Bạc+, phiếu thứ 5 được bốc trong nhóm Bạc+ (theo tỉ lệ số còn lại). Nếu hộp chỉ còn Đồng thì không đảm bảo, và UI báo trước khi mua |

**Tiêu chí chấp nhận F5**
- [x] Toàn bộ việc bốc thẻ, trừ xu, thêm thẻ vào kho chạy ở **server** trong **một DB transaction**. Client chỉ gửi "mua gói X" và nhận kết quả.
- [x] Không đủ xu → server từ chối, xu và hộp giữ nguyên.
- [x] Mở hết 100 phiếu thì nhận **đúng** 2/10/30/58 thẻ theo độ hiếm (test tự động trên nhiều hộp).
- [x] Mô phỏng 10.000 hộp: tần suất độ hiếm của từng vị trí bốc khớp lý thuyết (kiểm định chi-bình phương, p > 0,01).
- [x] Gói 5 không bao giờ ra 5 Đồng khi hộp còn ít nhất 1 phiếu Bạc+ (test tự động).
- [x] Bộ sinh ngẫu nhiên phía server dùng CSPRNG (`crypto`), không dùng `Math.random`.
- [x] Gửi trùng request (bấm 2 lần, gửi lại) không mở 2 lần: request mang idempotency key.
- [x] Sau khi mở, kho thẻ và số phiếu còn lại hiển thị đúng mà không cần tải lại trang.

### 6.4 Đội hình (F6)

- Đội hình gồm **7 đá chính + tối đa 5 dự bị**. Một thẻ chỉ được ở một vị trí.
- **3 sơ đồ:** 2-3-1 (cân bằng), 3-2-1 (phòng ngự), 2-2-2 (tấn công), không tính thủ môn.
- Xếp thẻ vào ô khác nhóm vị trí → **−15% mọi chỉ số** của thẻ đó trong trận. UI hiện cảnh báo đỏ.
- **Ô GK chỉ nhận thẻ thủ môn** (không áp phạt −15% mà chặn hẳn): server từ chối lưu đội hình và từ chối vào trận nếu ô GK là cầu thủ ngoài sân (chốt 2026-11-16; nhờ vậy đội luôn có thủ môn trên sân, bỏ ngoại lệ thay thủ môn dự bị lúc chờ phạt đền).
- **Chỉ số đội** = trung bình OVR hiệu lực (đã trừ phạt sai vị trí) của 7 người đá chính.

**Tiêu chí chấp nhận F6**
- [x] Kéo-thả thẻ từ kho vào ô; đổi sơ đồ thì giữ các thẻ còn hợp lệ, thẻ thừa chuyển về dự bị hoặc kho.
- [x] Không vào được trận nếu thiếu thủ môn hoặc chưa đủ 7 người đá chính (thông báo rõ thiếu gì).
- [x] Không lưu được đội hình có cầu thủ ngoài sân ở ô GK (test tự động; 2026-11-16).
- [x] Chỉ số đội và cảnh báo sai vị trí cập nhật ngay khi thay đổi.
- [x] Đội hình lưu ở server, đăng nhập máy khác vẫn còn.
- [x] Thẻ đang nằm trong đội hình không thể bán hay dùng làm nguyên liệu ép.

### 6.5 Ép thẻ +1→+5 (F10)

| Cấp đích | +1 | +2 | +3 | +4 | +5 |
|---|---|---|---|---|---|
| Tỉ lệ thành công cơ bản | 100% | 80% | 60% | 40% | 25% |
| **Tổng** cộng vào mọi chỉ số ở cấp đó (không cộng thêm từ các cấp trước; tối đa 99) | +1 | +2 | +3 | +5 | +7 |

- **Ép thẻ không tốn xu** (đã bỏ phí xu); chi phí duy nhất là thẻ nguyên liệu.
- Mỗi lần ép tiêu **1 thẻ nguyên liệu cùng độ hiếm trở lên**: thẻ trùng hay thẻ khác đều được, miễn không nằm trong đội hình. Nguyên liệu đã có cấp + vẫn bị mất (UI cảnh báo).
- **Thất bại:** giữ nguyên cấp, mất nguyên liệu (không mất xu), thẻ được **+10% điểm may mắn** cộng vào tỉ lệ lần ép sau (cộng dồn, tỉ lệ tối đa 100%). Điểm may mắn reset về 0 khi ép thành công. Điểm may mắn gắn với từng thẻ.

**Tiêu chí chấp nhận F10**
- [x] Trước khi ép, UI hiển thị: tỉ lệ = cơ bản + may mắn, chỉ số sau khi ép.
- [x] Ép chạy hoàn toàn ở server trong 1 DB transaction (xoá nguyên liệu, quay tỉ lệ, cập nhật cấp/may mắn, ghi giao dịch).
- [x] Mô phỏng 10.000 lần ép mỗi cấp (may mắn = 0) cho tỉ lệ thành công lệch không quá ±1,5 điểm % so với bảng.
- [x] Sau 3 lần trượt liên tiếp ở +5, lần thứ 4 có tỉ lệ 55%.
- [x] Không ép được thẻ đã +5; không ép khi nguyên liệu không hợp lệ.

### 6.6 Bán thẻ (F11)

| Đồng | Bạc | Vàng | Huyền thoại |
|---|---|---|---|
| 10 xu | 25 xu | 80 xu | 300 xu |

- Giá bán không phụ thuộc cấp +. Giá trị kỳ vọng khi bán lại một thẻ từ gói ≈ 27 xu, thấp hơn nhiều so với giá gói 90–100 xu/thẻ, nên không thể "mua gói rồi bán lời".

**Tiêu chí chấp nhận F11**
- [x] Bán một hoặc nhiều thẻ cùng lúc, có hộp xác nhận nếu trong số đó có thẻ Vàng+ hoặc thẻ đã +.
- [x] Không bán được thẻ trong đội hình. Bán thẻ và cộng xu xảy ra trong cùng 1 DB transaction.

## 7. Kinh tế tiền ảo (F7, F9, F12)

**Tiền tệ:** 1 loại duy nhất là **Xu**. Không mua được bằng tiền thật.

### 7.1 Nguồn vào (faucet)

| Nguồn | Giá trị |
|---|---|
| Trận vs máy **Dễ** (thắng / hòa / thua) | 60 / 30 / 15 |
| Trận vs máy **Khó** (thắng / hòa / thua) | 120 / 60 / 30 |
| Thắng luân lưu | Bằng thưởng hòa + 50% chênh lệch giữa thắng và hòa (Dễ 45, Khó 90) |
| Thua luân lưu | 2/3 thưởng hòa — vẫn hơn thua thường vì đã cầm hòa 2 hiệp (Dễ 20, Khó 40). Chốt 2026-11-04 |
| Nhiệm vụ ngày (3 nhiệm vụ, reset 00:00 GMT+7) | ~50 xu mỗi nhiệm vụ, tổng ~150. Nhiệm vụ lấy từ một danh sách, VD: "Thắng 1 trận", "Ghi 3 bàn", "Mở 1 gói", "Đá 1 trận mức Khó". Xong mà quên nhận trước 00:00 → server tự nhận hộ; lần vào game kế tiếp hiện bảng thông báo các phần thưởng đã tự nhận (chốt 15/11/2026) |
| Bán thẻ | Xem F11 |
| Quà tân thủ (F9) | **11 thẻ Đồng cố định** (1 TM, 3 HV, 4 TV, 3 TĐ = 7 chính + 4 dự bị, đủ cho sơ đồ 2-3-1) + **1 gói 5 thẻ miễn phí** bốc từ hộp của người chơi |

**Giới hạn:** tối đa **15 trận có thưởng/ngày**. Từ trận 16 vẫn đá được nhưng thưởng = 0, và UI báo trước khi vào trận.

**PvP ghép ngẫu nhiên (§4.2a):** dùng đúng bảng thưởng máy **Khó** ở trên (thắng / hòa / thua 120 / 60 / 30), tính chung vào 15 trận/ngày với đá máy. Người bị xử thua không nhận xu nhưng vẫn bị trừ 1 lượt; trận giao hữu không có xu và không tính lượt.

### 7.2 Nơi tiêu (sink)
- Mua gói (sink chính về số lượng).
- Thẻ nguyên liệu bị tiêu huỷ khi ép (sink thẻ).

### 7.3 Nhịp tiến triển mục tiêu
- Người chơi đều đặn (~6 trận/ngày, trộn Dễ/Khó, làm đủ nhiệm vụ): **~600 xu/ngày ≈ 6–7 thẻ/ngày**.
- Huyền thoại đầu tiên: trung bình sau ~34 lần bốc, tức **~5–7 ngày**. Muộn nhất là khi bốc hết hộp, ~15 ngày.
- Người chơi chơi tối đa (15 trận Khó thắng hết + nhiệm vụ) có thu nhập trần ~1.950 xu/ngày. Con số này giới hạn tốc độ lạm phát và bot.

### 7.4 Quy tắc bắt buộc
- Mọi thay đổi xu và thẻ chạy **ở server**, trong **DB transaction**, và có **bản ghi transaction** (loại, số lượng, số dư sau, tham chiếu trận/gói/ép).
- Mọi con số trong mục 6–7 nằm trong file config phía server.

**Tiêu chí chấp nhận F7, F9, F12**
- [x] Số dư xu luôn bằng tổng các bản ghi giao dịch của người chơi (test đối soát).
- [x] Số dư không bao giờ âm, kể cả khi 2 request mua gói đến gần như cùng lúc (test đồng thời).
- [x] Thưởng trận chỉ được cấp khi: có **match token** do server phát lúc bắt đầu trận; mỗi token chỉ dùng 1 lần; thời gian từ lúc phát token tới lúc nộp kết quả ≥ 6 phút ở tốc độ 1× (trận máy tốc độ khác chia theo tốc độ đã chốt lúc bắt đầu trận ở server: 0,75× / 1× / 1,25× / 1,5×, PvP luôn 1×; không tin tốc độ gửi lúc nộp); tỉ số hợp lý (mỗi đội ≤ 20 bàn); chưa vượt 15 trận có thưởng trong ngày.
- [x] Tài khoản mới nhận đúng 11 thẻ khởi đầu + 1 gói 5 miễn phí, đúng một lần.
- [x] Nhiệm vụ ngày cập nhật tiến độ theo sự kiện ở server, nhận thưởng một lần, reset lúc 00:00 GMT+7.

## 8. Tài khoản & phân tích (F8, F13)

- Đăng ký bằng tên đăng nhập + mật khẩu (email để khôi phục là tuỳ chọn). Mật khẩu băm bằng thuật toán chậm (bcrypt/argon2). Phiên đăng nhập dùng cookie httpOnly. Đăng ký chặn mật khẩu mức Đồng (quá yếu: ngắn, thuộc danh sách phổ biến, trùng tên đăng nhập, lặp/dãy ký tự); server kiểm lại bằng cùng hàm trong `packages/shared`, gọi API thẳng cũng không lách được.
- Không có chế độ khách trong MVP.
- Analytics ghi sự kiện: `register`, `login`, `session_seen` (1 lần/ngày/người, khi gọi API đã đăng nhập), `match_start`, `match_end`, `pack_open`, `upgrade`, `mission_claim`, và sáu sự kiện PvP `pvp_matched`, `pvp_start`, `pvp_end`, `pvp_disconnect`, `pvp_forfeit`, `pvp_desync`. Dữ liệu này đủ để tính D1/D7 retention, số trận/ngày, số gói mở/ngày.
- Người chơi **"quay lại ngày N"** = có ít nhất 1 sự kiện bất kỳ vào ngày thứ N (GMT+7) sau ngày đăng ký.

**Tiêu chí chấp nhận F8, F13**
- [x] Đăng ký → đăng nhập → đăng xuất hoạt động. Sai mật khẩu 5 lần trong 15 phút thì tạm khoá đăng nhập 15 phút với thiết bị lạ; thiết bị đã đăng nhập thành công trước đó (cookie `did`) có giới hạn riêng, nên người lạ gõ sai không khoá được chủ tài khoản.
- [x] Mọi API thay đổi dữ liệu đều yêu cầu đăng nhập và chỉ tác động lên tài khoản của chính người gọi.
- [x] Có một truy vấn hoặc trang admin đơn giản cho ra D7 retention theo nhóm ngày đăng ký.

## 9. Luồng người chơi chính

1. Đăng ký → nhận 11 thẻ khởi đầu + 1 gói 5 miễn phí.
2. Mở gói miễn phí (xem animation lật thẻ).
3. Màn đội hình: sơ đồ 2-3-1 đã được xếp sẵn, có thể đổi thẻ mới vào.
4. Chọn "Đá với máy", mức Dễ → đá trận 6 phút.
5. Nhận xu, tiến độ nhiệm vụ tăng.
6. Cửa hàng: mua gói và xem hộp còn bao nhiêu phiếu.
7. Ép thẻ, bán thẻ thừa.
8. Thử mức Khó.

**Mục tiêu:** từ lúc đăng ký đến lúc bắt đầu trận đầu tiên **≤ 2 phút**.

## 10. Chỉ số thành công

| Chỉ số | Mục tiêu | Cách đo |
|---|---|---|
| **Retention D7** (chính) | ≥ 15% | Analytics F13 |
| Người chơi thật tháng đầu phát hành | ≥ 50 tài khoản có ≥ 1 trận | Analytics F13 |
| Hiệu năng trận | ≥ 55 FPS TB, laptop tầm trung | Đo ở Giai đoạn 8 |
| Thời gian tới trận đầu | ≤ 2 phút (trung vị) | `register` → `match_start` |
| Playtest trước phát hành | ≥ 7/10 người thấy "thẻ tốt khác biệt rõ trên sân" | Khảo sát 5–10 fan FC Online |

## 11. Hướng kỹ thuật & rủi ro

**Khả thi: TRUNG BÌNH.** Gacha, kinh tế và tài khoản là CRUD + transaction, dễ làm. Phần khó là trận 7v7 với AI "có cảm giác" và thể lực/thay người, trong khi chỉ có một người làm trong 3–4 tháng.

Hướng kỹ thuật (sẽ chốt bằng ADR ở bước 2 của Giai đoạn 2, PRD không quyết định):
- Render 3D bằng Three.js (ADR-0009, thay Phaser 3 của ADR-0002), vật lý bóng tự viết, **module mô phỏng dùng chung client/server** (xác minh log input ở MVP; PvP đá trực tiếp dùng lockstep, ADR-0012; PvP bất đồng bộ để sau MVP).
- AI 2 tầng + steering behaviors (research.md §2).
- Trận vs máy chạy ở client. Server chỉ phát match token và kiểm tra kết quả.
- Trận PvP đá trực tiếp: server giữ nhịp 60 Hz qua WebSocket, chạy sim bóng riêng làm nguồn sự thật cho tỉ số và phân xử; hai trình duyệt chạy cùng sim theo khung input do server phát (ADR-0012, `docs/ARCHITECTURE.md` §5.4).

| Rủi ro | Khả năng | Giảm thiểu |
|---|---|---|
| Ôm phạm vi B (thể lực, thay người, thẻ phạt, luân lưu) không kịp 3–4 tháng khi làm một mình | Cao | Làm theo thứ tự Must → Should. Thể lực/thay người/luân lưu làm sau khi trận cơ bản đã vui. Có thể lùi F10 (ép thẻ) và F12 (nhiệm vụ) nếu trễ |
| AI 7v7 khó cân bằng, trận nhàm | Cao | Prototype AI sớm; dùng test mô phỏng AI-vs-AI để chỉnh tham số |
| Gian lận kết quả trận vs máy (trận chạy ở client) | Thấp | Client gửi log input theo tick; server chạy lại sim (worker thread) và tự tính tỉ số (ADR-0011, 19/11/2026), cộng match token, thời lượng tối thiểu, giới hạn 15 trận/ngày. Còn lại: bot/macro điều khiển input hợp lệ |
| Hai tài khoản của một người cày xu ở PvP ghép ngẫu nhiên | Thấp–TB | Giới hạn 3 trận/ngày cho mỗi cặp tài khoản, 15 trận/ngày chung với đá máy, thưởng đúng một lần mỗi trận. Còn lại: nhiều tài khoản luân phiên nhiều đối tượng |
| Sim bóng của server làm nặng luồng chính, hoặc hai màn hình lệch nhau | Thấp–TB | `PVP_MAX_SESSIONS` = 50 theo số đo p99; so mã băm mỗi 60 tick, lệch thì dựng lại hoặc xử thua; test tất định trên 3 trình duyệt |
| Lạm phát xu | Thấp–TB | Có trần thu nhập/ngày, có sink (ép thẻ); theo dõi tổng xu toàn server |
| Tên hư cấu không đủ "quen" với fan | Trung bình | Biệt danh lối chơi, tên đúng chất quốc tịch; kiểm tra lại trong playtest |

## 12. Câu hỏi mở

- [x] Tên chính thức của game: **MFG** (My Football Game) — chốt 2026-10-25.
- [ ] Phím điều khiển chi tiết. Chốt ở Giai đoạn 4 sau khi thử prototype.
- [x] Ảnh đại diện thẻ: avatar vector sinh từ `avatar_seed` (`apps/web/src/components/card/Avatar.tsx`).
- [ ] OVR đội máy (~60 / ~78) và độ trễ phản ứng AI cần cân chỉnh qua playtest.
- [x] Xác minh trận bằng log input: **làm ngay trong MVP** — server chạy lại sim từ seed + đội đã lưu + log input (chốt 2026-11-19, ADR-0011). PvP bất đồng bộ để sau.
- [x] PvP thời gian thực: lockstep do server giữ nhịp, server có sim bóng, không dùng Colyseus (chốt 2026-11-20, ADR-0012). Các chi tiết ghép trận / thưởng / rớt mạng đã chốt cùng ngày ở phần Clarifications của `docs/specs/pvp-realtime/spec.md`.
- [ ] Hosting và chi phí vận hành khi phát hành thật. Chốt ở ADR hosting.
- [ ] Chính sách quyền riêng tư/điều khoản khi thu thập analytics lúc phát hành.

## 13. Nhật ký quyết định

| Quyết định | Lựa chọn | Phương án khác | Lý do |
|---|---|---|---|
| Phạm vi MVP | B — Cân bằng | A Gọn, C Tham vọng | Chủ dự án chọn ở Giai đoạn 1 |
| Thời lượng trận | 2 × 3 phút | 2 × 2, người chơi tự chọn | Nhiều tình huống hơn, vẫn ngắn |
| Bù giờ (GĐ5, task 5.5) | Đồng hồ chạy liên tục + bù giờ theo thời gian chờ bóng chết > 3 s và bàn thắng, tối đa 3' | Dừng đồng hồ khi bóng chết; bù cố định theo sự kiện; ngẫu nhiên | Chủ dự án chọn: giữ cảm giác bóng đá thật, chống câu giờ |
| Luật | Biên, phạm lỗi + thẻ, luân lưu khi hòa; **không** việt vị | Thêm việt vị | Việt vị khó hiểu trên sân 7v7 nhỏ |
| Giới hạn thời gian (2026-11-14, sau review B1) | Thủ môn ôm bóng 10 s (ban đầu 6 s, đổi 2026-11-15), mọi tình huống cố định 15 s tính từ lúc chuyển cảnh xong (ban đầu chỉ đá phạt/phạt đền/luân lưu, tính từ lúc đặt bóng; đổi 2026-11-15), nghỉ giữa hiệp 30 s; hết hạn máy làm hộ, 5 giây cuối có vòng đếm ngược trên đầu cầu thủ | Chờ vô hạn (như trước); phạt mất bóng khi quá hạn | Chủ dự án chọn: trận luôn kết thúc, chống câu giờ mà không phạt nặng người chơi mới |
| Còi hết hiệp (2026-11-14) | Chờ phạt đền và cú sút đang bay xong mới thổi | Thổi đúng giờ, huỷ tình huống | Chủ dự án chọn: mất quả phạt đền vì hết giờ gây ức chế |
| Phạt đền (2026-11-14) | ~75% thành bàn, sai số không theo mức độ khó | Giữ 56–70% như đo ở review B1 | Chủ dự án chọn: gần tỉ lệ bóng đá thật |
| Thủ môn phạm lỗi (2026-11-15, thay quyết định "thay người khi thủ môn bị đỏ" 2026-11-14) | Thủ môn tối đa thẻ vàng, không bao giờ bị đỏ | Thủ môn dự bị vào thay một cầu thủ ngoài sân; cầu thủ ngoài sân bắt gôn | Chủ dự án chọn: giống FC Online, đội không phải đá không thủ môn |
| Điều khiển tình huống cố định (2026-11-16) | Camera sau lưng người đá + mũi tên ngắm + Shift chấm điểm chạm + giữ phím tích lực, nhả mới đá; phạt đền ngắm bằng vòng tròn | Giữ camera truyền hình, bấm là đá | Chủ dự án chọn: giống FC Online, cú đá phạt có kỹ năng |
| Chân thuận / chân nghịch (2026-11-16) | Chân thuận + chân nghịch 2–5★ kiểu FIFA; máy tự chọn chân theo phía bóng, không có phím ép chân; hai chân ≤ 5% thẻ | Chỉ chân thuận; phím chọn chân | Chủ dự án chọn: thêm chiều sâu cho thẻ mà không thêm phím |
| Đánh đầu (2026-11-16) | Sim có đánh đầu + móc bóng; thủ môn ôm bóng bổng trong vòng cấm nhà | Bóng cao không ai chạm (như trước) | Trước đó bóng bổng bay qua mọi người, tạt bóng vô nghĩa |
| Thể lực | Thể lực + 3 lượt thay khi bóng chết | Không có / chỉ thanh sprint | Cho dự bị và chỉ số Thể lực ý nghĩa |
| Input | Chỉ bàn phím PC | + tay cầm, + cảm ứng | Giảm phạm vi |
| Độ hiếm | Đồng/Bạc/Vàng/Huyền thoại | Thường/Hiếm/Sử thi/HT; C/B/A/S | Dễ hiểu, quen với fan bóng đá |
| Chỉ số | 6 chỉ số ngoài sân + 4 của thủ môn | 6 chung; 15+ | Mỗi chỉ số gắn thẳng vào tham số gameplay |
| Vị trí | 4 nhóm | Vị trí chi tiết | Đủ cho 7v7 |
| Tên cầu thủ | Hư cấu "quen tai" | Tên nhại cầu thủ thật | Tránh rủi ro quyền nhân thân/nhãn hiệu khi phát hành |
| Rút thẻ | Hộp 100 phiếu riêng mỗi người | Hộp 50; random + bảo hiểm | Minh bạch, có trần chắc chắn |
| Gói | Gói 1 + gói 5 (≥1 Bạc) | Chỉ gói 3; gói theo vị trí | Đơn giản, có lựa chọn |
| Thẻ trùng | Làm nguyên liệu ép + bán | Giữ nguyên | Tạo sink thẻ |
| Ép thất bại | Giữ cấp + điểm may mắn +10% | Tụt cấp; mất trắng | Ít ức chế cho người chơi casual |
| Chống cày | 15 trận có thưởng/ngày | Giảm dần; không giới hạn | Dễ hiểu, giới hạn lạm phát |
| Quà tân thủ | 11 thẻ Đồng + 1 gói 5 | Chỉ tặng xu; chỉ đội | Có đội đủ vị trí ngay, được trải nghiệm mở thẻ |
| Ưu tiên sau MVP | PvP bất đồng bộ | Chợ, mobile, PvP realtime | Rủi ro thấp, tái dùng module mô phỏng _(đổi 2026-11-20: người dùng giao làm PvP realtime trước, xem dòng dưới)_ |
| PvP thời gian thực (2026-11-20) | Lockstep, server giữ nhịp + sim bóng | Colyseus gửi state, server chỉ chuyển tiếp, P2P WebRTC, rollback | Sim đã tất định nên chỉ cần gửi input; server vẫn biết tỉ số và lúc hết trận (ADR-0012) |
| Kết quả trận PvP ghép ngẫu nhiên (2026-11-20) | Thưởng như máy Khó, tính vào 15 trận/ngày; giao hữu không thưởng | Bảng thưởng riêng; mọi trận đều thưởng | Không đẻ thêm nguồn xu mới, chống cày bằng hai tài khoản |
| Chỉ số thành công | Retention D7 ≥ 15% | Số tài khoản; chỉ cần demo | Đo đúng giả thuyết "giữ chân" |

## 14. Liên kết tới các giai đoạn triển khai

Không lập lịch riêng, các phần dùng theo `docs/ROADMAP.md`:
- Giai đoạn 5 → F1–F3 (+F14)
- Giai đoạn 6 → F4–F6, F10, F11
- Giai đoạn 7 → F7–F9, F12, F13 (PvP bất đồng bộ là sau MVP)
- PvP đá trực tiếp (§4.2a) → `docs/specs/pvp-realtime/tasks.md` (ngoài các giai đoạn trên, người dùng giao riêng)
- Giai đoạn 8 → kiểm các tiêu chí chấp nhận và chỉ số hiệu năng
