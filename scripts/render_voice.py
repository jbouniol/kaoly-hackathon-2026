# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["kokoro-onnx==0.6.1", "soundfile==0.13.1"]
# ///
"""Render bilingual English and French field guide replies offline, without customer data."""

import argparse
import hashlib
import json
import subprocess
from pathlib import Path

import numpy as np
import onnxruntime as ort
import soundfile as sf
from kokoro_onnx import Kokoro

WEB = Path(__file__).resolve().parents[1] / "web"
MODEL = "kokoro-v1.0.onnx"
VOICES = "voices-v1.0.bin"
PROFILES = {
    "en": ("af_heart", "en-us", 1.0, WEB / "generated/voice-en.json"),
    "fr": ("ff_siwis", "fr-fr", 1.02, WEB / "generated/voice-fr.json"),
}


def encode_mp3(samples: np.ndarray, rate: int, text: str) -> bytes:
    peak = float(np.max(np.abs(samples)))
    if not 0.4 < len(samples) / rate < 18 or not 0.02 < peak < 4:
        raise ValueError(f"Check voice rendering for {text!r}")
    # Preserve the natural dynamics within each reply and leave room for MP3 peaks.
    scaled = samples * min(0.85 / peak, 1.35)
    return subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-v",
            "error",
            "-f",
            "f32le",
            "-ar",
            str(rate),
            "-ac",
            "1",
            "-i",
            "pipe:0",
            "-map_metadata",
            "-1",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "64k",
            "-f",
            "mp3",
            "pipe:1",
        ],
        input=scaled.astype("<f4").tobytes(),
        check=True,
        capture_output=True,
    ).stdout


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "model_dir", type=Path, help="Directory with Kokoro 1.0 ONNX and voice weights"
    )
    parser.add_argument(
        "--lang", choices=["en", "fr", "all"], default="all", help="Language to render"
    )
    parser.add_argument(
        "--force", action="store_true", help="Re-render phrases even if MP3 exists"
    )
    args = parser.parse_args()
    for _, _, _, manifest in PROFILES.values():
        if not manifest.exists():
            manifest.write_text("{}\n", encoding="utf-8")
    all_phrases: dict[str, list[str]] = json.loads(
        subprocess.check_output(
            ["pnpm", "exec", "tsx", "scripts/voice-lines.ts"], cwd=WEB
        )
    )
    selected = ["en", "fr"] if args.lang == "all" else [args.lang]
    target = WEB / "public/audio/guide"
    target.mkdir(parents=True, exist_ok=True)
    speech: Kokoro | None = None
    active: set[str] = set()
    for code, (voice, lang, speed, manifest) in PROFILES.items():
        existing: dict[str, str] = json.loads(manifest.read_text(encoding="utf-8"))
        if code not in selected:
            active.update(existing.values())
            continue
        phrases = all_phrases.get(code, [])
        if not phrases:
            raise ValueError(f"No guide replies to render for {code}")
        index: dict[str, str] = {}
        rendered = 0
        for text in phrases:
            cached = existing.get(text)
            if not args.force and cached and (target / f"{cached}.mp3").is_file():
                index[text] = cached
                continue
            if speech is None:
                options = ort.SessionOptions()
                options.intra_op_num_threads = 4
                options.inter_op_num_threads = 1
                session = ort.InferenceSession(
                    str(args.model_dir / MODEL),
                    sess_options=options,
                    providers=["CPUExecutionProvider"],
                )
                speech = Kokoro.from_session(session, str(args.model_dir / VOICES))
            samples, rate = speech.create(
                text.replace("’", "'"),
                voice=voice,
                lang=lang,
                speed=speed,
                sentence_pause=0.17,
                clause_pause=0.08,
            )
            audio = encode_mp3(samples, rate, text)
            name = hashlib.sha256(audio).hexdigest()[:20]
            path = target / f"{name}.mp3"
            path.write_bytes(audio)
            if sf.info(path).samplerate != rate:
                raise ValueError(f"Invalid MP3: {name}")
            index[text] = name
            rendered += 1
            if rendered % 40 == 0:
                print(f"[{code}] Rendered {rendered} new phrases", flush=True)
        manifest.write_text(
            json.dumps(index, ensure_ascii=False, sort_keys=True, indent=2) + "\n",
            encoding="utf-8",
        )
        active.update(index.values())
        print(
            f"[{code}] {len(index)} total ({rendered} newly rendered, {len(index) - rendered} reused)"
        )
    for clip in target.glob("*.mp3"):
        if clip.stem not in active:
            clip.unlink()


if __name__ == "__main__":
    main()
