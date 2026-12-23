"""Paths and constants. Every path can be moved with an environment variable."""
from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(os.environ.get("STUDIO_DATA", ROOT / "data"))
LIBRARY = DATA / "library"          # one folder per track: track.json, peaks.json, mixes.json, stems
MODELS = Path(os.environ.get("STUDIO_MODELS", ROOT / "models"))
PY = Path(os.environ.get("STUDIO_PYTHON", ROOT / ".venv" / "bin" / "python"))

SR = 44100                 # the rate the models run at; everything is stored and played at it
CHUNK_S = 10               # playback streams each channel in chunks of this length
CHUNK_FRAMES = SR * CHUNK_S
PEAKS = 1600               # waveform points per channel
MAX_UPLOAD = 1 << 30       # 1 GiB

LIBRARY.mkdir(parents=True, exist_ok=True)
