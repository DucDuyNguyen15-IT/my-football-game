# /// script
# requires-python = ">=3.10,<3.13"
# dependencies = ["piper-tts"]
# ///
"""
Tạo file giọng đọc bình luận tiếng Việt từ `apps/web/src/features/play/commentaryLines.json`.

Nguồn giọng & giấy phép (đã kiểm trước khi dùng):
- Model: Piper `vi_VN-vais1000-medium` (rhasspy/piper-voices, đóng gói MIT)
  https://huggingface.co/rhasspy/piper-voices/tree/main/vi/vi_VN/vais1000/medium
- Bộ dữ liệu huấn luyện: VAIS-1000 Vietnamese Speech Synthesis Corpus
  (Quoc Truong Do & Chi Mai Luong, IEEE DataPort) — giấy phép CC BY 4.0
  https://ieee-dataport.org/documents/vais-1000-vietnamese-speech-synthesis-corpus
  https://creativecommons.org/licenses/by/4.0/
- Base model fine-tune: NVIDIA Hi-Fi TTS (`hifi_tts_92`, OpenSLR SLR109,
  dữ liệu nguồn LibriVox public domain, dataset CC BY 4.0)
  https://www.openslr.org/109/

Cách chạy (từ gốc repo):
  uv run --python 3.12 apps/web/scripts/build-commentary-audio.py
  uv run --python 3.12 apps/web/scripts/build-commentary-audio.py --skip-download

File `.onnx` / `.onnx.json` tải về để ở `assets-src/piper/` (KHÔNG commit).
File nén `.mp3` xuất ra `apps/web/public/audio/commentary/vi/<id>.mp3` (tổng ≤ 3 MB).
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tempfile
import urllib.request
import wave
from pathlib import Path

BASE_URL = "https://huggingface.co/rhasspy/piper-voices/resolve/main/vi/vi_VN/vais1000/medium"
MODEL_NAME = "vi_VN-vais1000-medium"
MODEL_FILES = (
    f"{MODEL_NAME}.onnx",
    f"{MODEL_NAME}.onnx.json",
    "MODEL_CARD",
)
EXPECTED_LICENSE_SUBSTR = "creativecommons.org/licenses/by/4.0"
MAX_TOTAL_BYTES = 3 * 1024 * 1024  # 3 MB

ROOT = Path(__file__).resolve().parents[3]
LINES_PATH = ROOT / "apps" / "web" / "src" / "features" / "play" / "commentaryLines.json"
MODEL_DIR = ROOT / "assets-src" / "piper"
OUT_DIR = ROOT / "apps" / "web" / "public" / "audio" / "commentary" / "vi"


def download_model_files(skip_download: bool) -> Path:
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    for filename in MODEL_FILES:
        dest = MODEL_DIR / filename
        if dest.exists() and dest.stat().st_size > 0:
            continue
        if skip_download:
            raise FileNotFoundError(f"Thiếu file model (đang bật --skip-download): {dest}")
        url = f"{BASE_URL}/{filename}"
        print(f"Tải {url} -> {dest}")
        urllib.request.urlretrieve(url, dest)

    card_path = MODEL_DIR / "MODEL_CARD"
    card_text = card_path.read_text(encoding="utf-8")
    if EXPECTED_LICENSE_SUBSTR not in card_text.lower():
        raise RuntimeError(
            f"MODEL_CARD không chứa giấy phép kỳ vọng ({EXPECTED_LICENSE_SUBSTR}); dừng tạo giọng!"
        )
    return MODEL_DIR / f"{MODEL_NAME}.onnx"


def load_lines() -> list[tuple[str, str]]:
    data = json.loads(LINES_PATH.read_text(encoding="utf-8"))
    items: list[tuple[str, str]] = []
    seen: set[str] = set()
    for category, entries in data.items():
        if not isinstance(entries, list):
            raise ValueError(f"Loại câu không hợp lệ: {category}")
        for entry in entries:
            line_id = str(entry["id"]).strip()
            vi_text = str(entry["vi"]).strip()
            if not line_id or not vi_text:
                raise ValueError(f"Mục thiếu id hoặc vi ở {category}: {entry}")
            if line_id in seen:
                raise ValueError(f"Trùng id câu: {line_id}")
            seen.add(line_id)
            items.append((line_id, vi_text))
    return items


def encode_mp3(wav_path: Path, mp3_path: Path, bitrate: str) -> None:
    cmd = [
        "ffmpeg",
        "-y",
        "-loglevel",
        "error",
        "-i",
        str(wav_path),
        "-ac",
        "1",
        "-ar",
        "22050",
        "-af",
        "silenceremove=start_periods=1:start_silence=0.02:start_threshold=-50dB",
        "-c:a",
        "libmp3lame",
        "-b:a",
        bitrate,
        str(mp3_path),
    ]
    subprocess.run(cmd, check=True)


def synthesize_all(model_path: Path, items: list[tuple[str, str]], bitrate: str) -> int:
    from piper import PiperVoice

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    voice = PiperVoice.load(str(model_path))

    with tempfile.TemporaryDirectory(prefix="piper-commentary-") as tmp:
        tmp_dir = Path(tmp)
        for line_id, vi_text in items:
            wav_path = tmp_dir / f"{line_id}.wav"
            mp3_path = OUT_DIR / f"{line_id}.mp3"
            with wave.open(str(wav_path), "wb") as wav_file:
                voice.synthesize_wav(vi_text, wav_file)
            encode_mp3(wav_path, mp3_path, bitrate)
            if not mp3_path.exists() or mp3_path.stat().st_size == 0:
                raise RuntimeError(f"File âm thanh rỗng: {mp3_path}")

    # Xoá file .mp3 cũ không còn trong danh sách câu.
    valid_names = {f"{line_id}.mp3" for line_id, _ in items}
    for old_file in OUT_DIR.glob("*.mp3"):
        if old_file.name not in valid_names:
            old_file.unlink()

    total_bytes = sum((OUT_DIR / f"{line_id}.mp3").stat().st_size for line_id, _ in items)
    return total_bytes


def main() -> int:
    parser = argparse.ArgumentParser(description="Tạo giọng đọc bình luận tiếng Việt bằng Piper.")
    parser.add_argument(
        "--skip-download",
        action="store_true",
        help="Không tải model từ mạng, chỉ dùng file đã có trong assets-src/piper/.",
    )
    parser.add_argument(
        "--bitrate",
        default="48k",
        help="Bitrate MP3 ban đầu (mặc định 48k; tự hạ xuống 32k nếu vượt 3 MB).",
    )
    args = parser.parse_args()

    model_path = download_model_files(args.skip_download)
    items = load_lines()
    print(f"Tổng số câu: {len(items)} — bắt đầu tổng hợp ({args.bitrate})...")
    total_bytes = synthesize_all(model_path, items, args.bitrate)
    used_bitrate = args.bitrate

    if total_bytes > MAX_TOTAL_BYTES and args.bitrate != "32k":
        print(
            f"Tổng dung lượng {total_bytes / (1024 * 1024):.2f} MB vượt 3 MB, nén lại ở 32k..."
        )
        total_bytes = synthesize_all(model_path, items, "32k")
        used_bitrate = "32k"

    total_kb = total_bytes / 1024
    total_mb = total_bytes / (1024 * 1024)
    print(
        f"Xong: {len(items)} file ({used_bitrate}), tổng {total_kb:.1f} KB ({total_mb:.2f} MB)."
    )
    if total_bytes > MAX_TOTAL_BYTES:
        print("CẢNH BÁO: tổng dung lượng vẫn vượt giới hạn 3 MB!", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
