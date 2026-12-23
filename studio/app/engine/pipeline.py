"""From an uploaded file to the stems of the console.

    source  ->  mix.flac (44.1 kHz)  ->  BS-RoFormer SW: 6 stems + residual
                                        drums  -> DrumSep: 6 parts + residual   (option)
                                        vocals -> karaoke: lead / backing + residual (option)

Models and their settings come from the spike (records/spike/README.md), which
compared them by ear on ten songs.
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

import numpy as np
import soundfile as sf

from ..config import MODELS, PY, SR
from . import audio

ENGINE = Path(__file__).resolve().parent


@dataclass
class Model:
    key: str
    filename: str
    label: str
    rename: dict[str, str] = field(default_factory=dict)
    rtf: float = 1.0  # seconds of compute per second of audio on an M4 Pro (spike, 10 songs)


SW6 = Model("sw6", "BS-Roformer-SW.ckpt", "BS-RoFormer SW (jarredou)", rtf=0.51)
DRUMSEP = Model("drumsep", "MDX23C-DrumSep-aufr33-jarredou.ckpt", "DrumSep MDX23C (aufr33, jarredou)", rtf=0.21)
KARAOKE = Model("karaoke", "mel_band_roformer_karaoke_becruily.ckpt", "Karaoke Mel-RoFormer (becruily)",
                rename={"vocals": "lead_vocals", "instrumental": "backing_vocals"}, rtf=1.70)

Progress = Callable[[str, float], None]  # (stage key, fraction of that stage done)


def stages(opts: dict) -> list[tuple[str, str, float]]:
    """(key, label, expected seconds per second of audio) of a job, in order."""
    out = [("prepare", "Préparation", 0.02), ("sw6", "Séparation en 6 pistes", SW6.rtf)]
    if opts.get("drums", True):
        out.append(("drumsep", "Batterie détaillée", DRUMSEP.rtf))
    if opts.get("vocals", True):
        out.append(("karaoke", "Voix lead et chœurs", KARAOKE.rtf))
    out.append(("finish", "Finalisation", 0.06))
    return out


# ---------------------------------------------------------------- steps

def prepare(src: Path, dest: Path) -> dict:
    """Decode any format and resample to 44.1 kHz the way audio-separator does."""
    import librosa

    try:
        info = sf.info(str(src))
        source = {"samplerate": info.samplerate, "channels": info.channels,
                  "subtype": info.subtype, "duration_s": round(info.duration, 2)}
        readable = src
    except Exception:  # not readable by libsndfile (AAC, ALAC…): decode with ffmpeg
        readable = dest.with_name("decoded.wav")
        subprocess.run([str(PY.parent / "ffmpeg"), "-y", "-v", "error", "-i", str(src),
                        "-c:a", "pcm_f32le", str(readable)], check=True)
        info = sf.info(str(readable))
        source = {"samplerate": info.samplerate, "channels": info.channels,
                  "subtype": "decoded", "duration_s": round(info.duration, 2)}
    y, _ = librosa.load(str(readable), sr=SR, mono=False)
    if y.ndim == 1:
        y = np.stack([y, y])
    sf.write(str(dest), np.ascontiguousarray(y[:2].T), SR, subtype="PCM_24")
    if readable != src:
        readable.unlink(missing_ok=True)
    return source


def separate(model: Model, src: Path, dest: Path, progress: Callable[[float], None]) -> dict:
    """Run one model on src; leave <stem>.flac files in dest."""
    tmp = dest.with_name(dest.name + ".tmp")
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    cmd = [str(PY), str(ENGINE / "sep_cli.py"), "--",
           "-m", model.filename, "--model_file_dir", str(MODELS), "--output_dir", str(tmp),
           "--output_format", "FLAC", "--use_soundfile", "--normalization", "1.0",
           "--log_level", "info", str(src)]
    t0 = time.monotonic()
    env = {**os.environ, "PYTHONUNBUFFERED": "1"}
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env)
    tail, mps = b"", False
    assert p.stdout
    while True:
        b = p.stdout.read1(4096) if hasattr(p.stdout, "read1") else p.stdout.read(4096)
        if not b:
            break
        tail = (tail + b)[-20000:]
        mps = mps or b"setting Torch device to MPS" in tail
        pct = re.findall(rb"(\d{1,3})%\|", b)
        if pct:
            progress(min(int(pct[-1]), 100) / 100)
    if p.wait() != 0:
        raise RuntimeError(f"{model.label} a échoué : " + tail.decode(errors="replace")[-1500:])
    device = "mps" if mps else "cpu"
    files = sorted(tmp.glob("*.flac"))
    if not files:
        raise RuntimeError(f"{model.label} n'a produit aucune piste")
    for f in files:
        found = re.findall(r"_\(([^)]+)\)", f.stem)
        stem = found[-1].lower().replace(" ", "_") if found else f.stem
        f.rename(tmp / f"{model.rename.get(stem, stem)}.flac")
    shutil.rmtree(dest, ignore_errors=True)
    tmp.rename(dest)
    return {"model": model.label, "file": model.filename, "wall_s": round(time.monotonic() - t0, 1), "device": device}


def write_residual(ref: Path, folder: Path) -> None:
    """residual.flac = ref − sum of the stems of folder, so that they sum back exactly."""
    y = audio.read(ref).astype(np.float64)
    for f in sorted(folder.glob("*.flac")):
        if f.stem != "residual":
            y -= audio.read(f, len(y))
    sf.write(str(folder / "residual.flac"), y.astype(np.float32), SR, subtype="PCM_24")


def run(src: Path, root: Path, opts: dict, progress: Progress) -> dict:
    """The whole job. Returns what goes into track.json under `processing`."""
    runs = {}
    progress("prepare", 0)
    source = prepare(src, root / "mix.flac")
    progress("prepare", 1)

    progress("sw6", 0)
    runs["sw6"] = separate(SW6, root / "mix.flac", root / "sw6", lambda f: progress("sw6", f))
    write_residual(root / "mix.flac", root / "sw6")

    if opts.get("drums", True):
        progress("drumsep", 0)
        runs["drumsep"] = separate(DRUMSEP, root / "sw6/drums.flac", root / "sw6/drums__drumsep",
                                   lambda f: progress("drumsep", f))
        write_residual(root / "sw6/drums.flac", root / "sw6/drums__drumsep")
    if opts.get("vocals", True):
        progress("karaoke", 0)
        runs["karaoke"] = separate(KARAOKE, root / "sw6/vocals.flac", root / "sw6/vocals__karaoke",
                                   lambda f: progress("karaoke", f))
        write_residual(root / "sw6/vocals.flac", root / "sw6/vocals__karaoke")
    progress("finish", 0)
    return {"source": source, "runs": runs}
