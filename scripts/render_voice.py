# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["kokoro-onnx==0.6.1", "soundfile==0.13.1"]
# ///
"""Render the deterministic French field guide, never microphone or customer data."""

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
VOICE = "ff_siwis"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "model_dir", type=Path, help="Directory with Kokoro 1.0 ONNX and voice weights"
    )
    args = parser.parse_args()
    phrases: list[str] = json.loads(
        subprocess.check_output(
            ["pnpm", "exec", "tsx", "scripts/voice-lines.ts"], cwd=WEB
        )
    )
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(
        str(args.model_dir / MODEL),
        sess_options=options,
        providers=["CPUExecutionProvider"],
    )
    speech = Kokoro.from_session(session, str(args.model_dir / VOICES))
    target = WEB / "public/audio/guide"
    target.mkdir(parents=True, exist_ok=True)
    index = {}
    for text in phrases:
        samples, rate = speech.create(
            text.replace("’", "'"),
            voice=VOICE,
            lang="fr-fr",
            speed=1.02,
            sentence_pause=0.17,
            clause_pause=0.08,
        )
        peak = float(np.max(np.abs(samples)))
        if not 0.4 < len(samples) / rate < 18 or not 0.02 < peak < 4:
            raise ValueError(f"Check voice rendering for {text!r}")
        # Preserve the natural dynamics within each reply and leave room for MP3 peaks.
        samples = samples * min(0.85 / peak, 1.35)
        audio = subprocess.run(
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
            input=samples.astype("<f4").tobytes(),
            check=True,
            capture_output=True,
        ).stdout
        name = hashlib.sha256(audio).hexdigest()[:20]
        path = target / f"{name}.mp3"
        path.write_bytes(audio)
        if sf.info(path).samplerate != rate:
            raise ValueError(f"Invalid MP3: {name}")
        index[text] = name
        if len(index) % 40 == 0:
            print(f"Rendered {len(index)}/{len(phrases)} phrases", flush=True)
    manifest = WEB / "generated/voice-fr.json"
    manifest.write_text(
        json.dumps(index, ensure_ascii=False, sort_keys=True, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"French guide: {len(index)} phrases")


if __name__ == "__main__":
    main()
