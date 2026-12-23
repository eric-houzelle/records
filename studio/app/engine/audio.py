"""Audio helpers: channel analysis, playback chunks and mix rendering."""
from __future__ import annotations

import io
import math
from pathlib import Path

import numpy as np
import soundfile as sf

from ..config import CHUNK_FRAMES, PEAKS, SR

EMPTY_DB = -60.0  # a channel this far below the mix is treated as empty


def _db(v: float) -> float:
    return round(20 * math.log10(max(v, 1e-12)), 1)


def read(path: Path, frames: int | None = None) -> np.ndarray:
    """(n, 2) float32. Mono is doubled; with `frames`, padded or cut to that length."""
    y, sr = sf.read(str(path), dtype="float32", always_2d=True)
    if sr != SR:
        raise ValueError(f"{path.name}: {sr} Hz, expected {SR}")
    if y.shape[1] == 1:
        y = np.repeat(y, 2, axis=1)
    if frames is not None:
        if len(y) > frames:
            y = y[:frames]
        elif len(y) < frames:
            y = np.pad(y, ((0, frames - len(y)), (0, 0)))
    return y


def peaks(y: np.ndarray, points: int = PEAKS) -> list[int]:
    """Max |sample| over `points` buckets, 0..1000 (linear)."""
    a = np.abs(y).max(axis=1)
    edges = np.linspace(0, len(a), points + 1).astype(int)
    out = np.maximum.reduceat(a, edges[:-1]) if len(a) else np.zeros(points)
    return [int(min(v, 1.0) * 1000) for v in out]


def metrics(y: np.ndarray, mix_rms: float) -> dict:
    mono = y.mean(axis=1)
    win = SR // 2
    k = len(mono) // win
    frames = mono[: k * win].reshape(k, win) if k else mono[None, :]
    frame_db = 20 * np.log10(np.sqrt((frames ** 2).mean(axis=1)) + 1e-12)
    rms = float(np.sqrt((y.astype(np.float64) ** 2).mean()))
    rel = _db(rms / max(mix_rms, 1e-12))
    return {
        "rel_db": rel,
        "peak_dbfs": _db(float(np.abs(y).max())),
        "clipped": int((np.abs(y) >= 0.99997).sum()),
        "active_pct": round(float((frame_db > -45).mean() * 100), 1),
        "empty": rel < EMPTY_DB,
    }


def analyse(root: Path, channels: list[dict]) -> tuple[dict, dict]:
    """Metrics of each channel against the mix, and waveforms. Reads one file at a time."""
    mix = read(root / "mix.flac")
    n = len(mix)
    mix_rms = float(np.sqrt((mix.astype(np.float64) ** 2).mean()))
    waves = {"original": peaks(mix)}
    total = np.zeros_like(mix, dtype=np.float64)
    del mix
    for ch in channels:
        y = read(root / ch["file"], n)
        total += y
        ch["metrics"] = metrics(y, mix_rms)
        waves[ch["key"]] = peaks(y)
    mix = read(root / "mix.flac")
    err = float(np.abs(mix - total).max())
    summary = {
        "frames": n,
        "duration_s": round(n / SR, 3),
        "mix_rms_dbfs": _db(mix_rms),
        "sum_error_dbfs": _db(err),  # how far the sum of the channels is from the original
    }
    return summary, waves


def chunk_flac(path: Path, index: int) -> bytes:
    """Chunk `index` of a file as a standalone 24-bit FLAC (frames [i*C, (i+1)*C))."""
    with sf.SoundFile(str(path)) as f:
        start = index * CHUNK_FRAMES
        if start >= f.frames:
            raise IndexError(index)
        f.seek(start)
        y = f.read(min(CHUNK_FRAMES, f.frames - start), dtype="float32", always_2d=True)
    if y.shape[1] == 1:
        y = np.repeat(y, 2, axis=1)
    buf = io.BytesIO()
    sf.write(buf, y, SR, format="FLAC", subtype="PCM_24")
    return buf.getvalue()


def _pan(y: np.ndarray, p: float) -> np.ndarray:
    """The Web Audio StereoPannerNode on a stereo input, so the render matches playback."""
    if p == 0:
        return y
    l, r = y[:, 0], y[:, 1]
    if p < 0:
        x = (p + 1) * math.pi / 2
        return np.stack([l + r * math.cos(x), r * math.sin(x)], axis=1)
    x = p * math.pi / 2
    return np.stack([l * math.cos(x), r + l * math.sin(x)], axis=1)


def render(root: Path, channels: list[dict], mix: dict, dest: Path, fmt: str,
           start_s: float = 0.0, end_s: float | None = None) -> dict:
    """Render a mix to `dest`, block by block.

    out = master * (original + sum over channels of (pan(gain * stem) - stem))

    Written this way, a neutral mix (every gain 1, no pan, master 1) returns the
    original bit for bit, whatever the rounding of the stems on disk.
    """
    gains = mix.get("channels", {})
    master = float(mix.get("master", 1.0))
    active = []
    for ch in channels:
        g = gains.get(ch["key"], {})
        gain, pan = float(g.get("gain", 1.0)), float(g.get("pan", 0.0))
        if gain != 1.0 or pan != 0.0:
            active.append((ch, gain, max(-1.0, min(1.0, pan))))

    subtype = {"flac24": ("FLAC", "PCM_24"), "wav32f": ("WAV", "FLOAT"), "wav24": ("WAV", "PCM_24")}[fmt]
    files = {ch["key"]: sf.SoundFile(str(root / ch["file"])) for ch, _, _ in active}
    peak, clipped = 0.0, 0
    try:
        with sf.SoundFile(str(root / "mix.flac")) as src, \
             sf.SoundFile(str(dest), "w", SR, 2, format=subtype[0], subtype=subtype[1]) as out:
            a = max(0, int(round(start_s * SR)))
            b = src.frames if end_s is None else min(src.frames, int(round(end_s * SR)))
            src.seek(a)
            for f in files.values():
                f.seek(min(a, f.frames))
            pos = a
            while pos < b:
                n = min(CHUNK_FRAMES, b - pos)
                y = src.read(n, dtype="float64", always_2d=True)
                if y.shape[1] == 1:
                    y = np.repeat(y, 2, axis=1)
                for ch, gain, pan in active:
                    s = files[ch["key"]].read(n, dtype="float64", always_2d=True)
                    if s.shape[1] == 1:
                        s = np.repeat(s, 2, axis=1)
                    if len(s) < n:
                        s = np.pad(s, ((0, n - len(s)), (0, 0)))
                    y += _pan(gain * s, pan) - s
                if master != 1.0:
                    y *= master
                peak = max(peak, float(np.abs(y).max()))
                if fmt != "wav32f":
                    clipped += int((np.abs(y) > 1.0).sum())
                out.write(y)
                pos += n
    finally:
        for f in files.values():
            f.close()
    return {"peak_dbfs": _db(peak), "clipped": clipped, "neutral": not active and master == 1.0}
