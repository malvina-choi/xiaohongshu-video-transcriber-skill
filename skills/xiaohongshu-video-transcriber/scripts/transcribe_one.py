#!/usr/bin/env python3
import json
import os
import sys
from pathlib import Path

from faster_whisper import WhisperModel


def main() -> int:
    if len(sys.argv) < 3:
        print("Usage: transcribe_one.py <media_file> <output_json>", file=sys.stderr)
        return 2

    media_file = Path(sys.argv[1])
    output_json = Path(sys.argv[2])
    if not media_file.exists():
        print(f"Media file not found: {media_file}", file=sys.stderr)
        return 2

    model_name = os.environ.get("WHISPER_MODEL", "base")
    language = os.environ.get("WHISPER_LANGUAGE", "zh")
    model = WhisperModel(model_name, device="cpu", compute_type="int8")
    segments, info = model.transcribe(
        str(media_file),
        language=language,
        vad_filter=True,
        beam_size=5,
    )

    rows = []
    text_parts = []
    for segment in segments:
        text = segment.text.strip()
        if not text:
            continue
        rows.append({"start": round(segment.start, 2), "end": round(segment.end, 2), "text": text})
        text_parts.append(text)

    output_json.parent.mkdir(parents=True, exist_ok=True)
    output_json.write_text(
        json.dumps(
            {
                "language": info.language,
                "language_probability": info.language_probability,
                "duration": info.duration,
                "text": "\n".join(text_parts),
                "segments": rows,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
