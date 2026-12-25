# Nguồn và giấy phép giọng bình luận tiếng Việt

Các file âm thanh trong thư mục `vi/` được tạo sẵn bằng mô hình TTS mã nguồn mở chạy cục bộ (không gọi dịch vụ TTS trên mạng khi chơi).

## Giọng đã chọn

- **Model TTS:** Piper `vi_VN-vais1000-medium` (`rhasspy/piper-voices`, đóng gói theo giấy phép [MIT](https://opensource.org/licenses/MIT))
  - Nguồn model: <https://huggingface.co/rhasspy/piper-voices/tree/main/vi/vi_VN/vais1000/medium>
  - File `MODEL_CARD` đã kiểm tra ngày 25/12/2026: single speaker, 22.050 Hz, fine-tuned từ `hifi_tts_92`.
- **Bộ dữ liệu huấn luyện:** *VAIS-1000 Vietnamese Speech Synthesis Corpus* (Quoc Truong Do & Chi Mai Luong)
  - Nguồn dữ liệu: <https://ieee-dataport.org/documents/vais-1000-vietnamese-speech-synthesis-corpus>
  - Giấy phép: **[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)** — cho phép dùng công khai và thương mại, yêu cầu ghi nguồn và nêu rõ thay đổi.
- **Base model fine-tune:** NVIDIA Hi-Fi Multi-Speaker English TTS (`hifi_tts_92`, người đọc LibriVox phạm vi công cộng)
  - Nguồn dữ liệu: <https://www.openslr.org/109/>
  - Giấy phép: **[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)**
- **Thay đổi đã thực hiện:** Tổng hợp các câu bình luận hư cấu từ `apps/web/src/features/play/commentaryLines.json` bằng `piper-tts`, cắt khoảng lặng đầu và nén thành MP3 mono 22.050 Hz bằng FFmpeg (`apps/web/scripts/build-commentary-audio.py`). Không nhái giọng hay câu cửa miệng của bình luận viên ngoài đời.

## Giọng đã loại

- `vi_VN-vivos-x_low`: dữ liệu VIVOS theo giấy phép `CC-BY-NC-SA-4.0` (cấm thương mại).
- `vi_VN-25hours_single-low`: không có tuyên bố giấy phép dữ liệu rõ ràng từ nguồn gốc.
