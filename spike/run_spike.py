"""Separation spike: run several off-the-shelf models on a folder of FLACs,
compute the exact residual of each, and index everything for the listening page.

    python run_spike.py separate tracks/            # every FLAC of the folder
    python run_spike.py separate tracks/a.flac      # one track
    python run_spike.py bench tracks/a.flac         # CPU vs GPU timings on an excerpt
    python run_spike.py index                       # rebuild out/index.json only

Everything is computed at 44.1 kHz, the rate the models run at: the mix is
resampled the same way audio-separator resamples it (librosa, soxr_hq).
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import time
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parent
PY = ROOT / ".venv" / "bin" / "python"
MODELS_DIR = ROOT / "models"
OUT = ROOT / "out"
SR = 44100


@dataclass
class Model:
    key: str            # folder name and label in the page
    filename: str       # audio-separator model file
    label: str
    rename: dict[str, str] = field(default_factory=dict)  # stem name in file -> our name
    device: str = "auto"  # "cpu" where the GPU (MPS) gives wrong results


# On MPS (torch 2.15, audio-separator 0.49.1) htdemucs_6s returns garbage:
# stems sum to 2.8x the mix, correlation 0.26. Correct on CPU (0.99).
DEMUCS6 = Model("demucs6", "htdemucs_6s.yaml", "Demucs htdemucs_6s", device="cpu")
SW6 = Model("sw6", "BS-Roformer-SW.ckpt", "BS-RoFormer SW (jarredou)")
DRUMSEP = Model("drumsep", "MDX23C-DrumSep-aufr33-jarredou.ckpt", "DrumSep MDX23C")
KARAOKE = Model(
    "karaoke",
    "mel_band_roformer_karaoke_becruily.ckpt",
    "Karaoke Mel-RoFormer (becruily)",
    rename={"vocals": "lead_vocals", "instrumental": "backing_vocals"},
)

PRIMARY = [DEMUCS6, SW6]
# Second pass, on a stem of the best primary model: (model, parent model, parent stem).
SECONDARY = [(DRUMSEP, SW6, "drums"), (KARAOKE, SW6, "vocals")]


# ---------------------------------------------------------------- helpers

def slugify(name: str) -> str:
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    s = re.sub(r"[^A-Za-z0-9]+", "-", s).strip("-").lower()
    return s or "track"


def load_mix_44k(path: Path) -> np.ndarray:
    """(n, channels) float32 at 44.1 kHz, resampled as audio-separator does."""
    import librosa

    y, _ = librosa.load(str(path), sr=SR, mono=False)
    if y.ndim == 1:
        y = np.stack([y, y])
    return np.ascontiguousarray(y.T, dtype=np.float32)


def read_stem(path: Path, n: int, ch: int) -> tuple[np.ndarray, int]:
    y, sr = sf.read(str(path), dtype="float32", always_2d=True)
    if sr != SR:
        raise RuntimeError(f"{path.name}: {sr} Hz, expected {SR}")
    if y.shape[1] == 1 and ch == 2:
        y = np.repeat(y, 2, axis=1)
    mismatch = y.shape[0] - n
    if mismatch > 0:
        y = y[:n]
    elif mismatch < 0:
        y = np.pad(y, ((0, -mismatch), (0, 0)))
    return y, mismatch


def db(v: float) -> float:
    return round(float(20 * np.log10(max(v, 1e-12))), 1)


def stem_metrics(y: np.ndarray, mix_rms: float) -> dict:
    mono = y.mean(axis=1)
    win = SR // 2
    k = len(mono) // win
    frames = mono[: k * win].reshape(k, win) if k else mono[None, :]
    frame_db = 20 * np.log10(np.sqrt((frames ** 2).mean(axis=1)) + 1e-12)
    rms = float(np.sqrt((y ** 2).mean()))
    return {
        "rms_dbfs": db(rms),
        "rel_to_mix_db": db(rms / max(mix_rms, 1e-12)),
        "peak_dbfs": db(float(np.abs(y).max())),
        "clipped_samples": int((np.abs(y) >= 0.99997).sum()),
        "active_pct": round(float((frame_db > -45).mean() * 100), 1),
    }


def run_timed(cmd: list[str]) -> dict:
    """Run a command under /usr/bin/time -l; return wall time and memory."""
    t0 = time.monotonic()
    p = subprocess.run(["/usr/bin/time", "-l", *cmd], capture_output=True, text=True)
    wall = time.monotonic() - t0
    if p.returncode != 0:
        sys.stderr.write(p.stdout[-4000:] + p.stderr[-4000:])
        raise RuntimeError(f"command failed ({p.returncode}): {' '.join(cmd[:6])}...")
    def grab(label: str) -> int | None:
        m = re.search(rf"(\d+)\s+{label}", p.stderr)
        return int(m.group(1)) if m else None
    rss, foot = grab("maximum resident set size"), grab("peak memory footprint")
    log = p.stdout + p.stderr
    return {
        "wall_s": round(wall, 1),
        "max_rss_gb": round(rss / 2**30, 2) if rss else None,
        "peak_footprint_gb": round(foot / 2**30, 2) if foot else None,
        "device_log": "mps" if "setting Torch device to MPS" in log else "cpu",
    }


def separate(model: Model, src: Path, dest: Path, device: str | None = None) -> dict:
    """Run one model on src; leave <stem>.flac files in dest. Returns timings.

    device None uses the model's own setting; "auto" or "cpu" forces it (bench).
    """
    device = device or model.device
    tmp = dest.with_name(dest.name + ".tmp")
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    cmd = [
        str(PY), str(ROOT / "sep.py"), "--device", device, "--",
        "-m", model.filename,
        "--model_file_dir", str(MODELS_DIR),
        "--output_dir", str(tmp),
        "--output_format", "FLAC",
        "--use_soundfile",          # the pydub path truncates to int16
        "--normalization", "1.0",   # and sep.py disables rescaling altogether
        "--log_level", "info",
        str(src),
    ]
    timing = run_timed(cmd)
    files = sorted(tmp.glob("*.flac"))
    if not files:
        raise RuntimeError(f"{model.key}: no output in {tmp}")
    for f in files:
        found = re.findall(r"_\(([^)]+)\)", f.stem)
        stem = found[-1].lower().replace(" ", "_") if found else f.stem
        f.rename(tmp / f"{model.rename.get(stem, stem)}.flac")
    shutil.rmtree(dest, ignore_errors=True)
    tmp.rename(dest)
    return timing


def residual_and_metrics(ref: np.ndarray, folder: Path, exclude: set[str] = frozenset()) -> dict:
    """Exact residual of the stems of `folder` against `ref`; writes residual.flac."""
    n, ch = ref.shape
    ref_rms = float(np.sqrt((ref ** 2).mean()))
    total = np.zeros_like(ref, dtype=np.float64)
    stems, mismatches = {}, {}
    for f in sorted(folder.glob("*.flac")):
        if f.stem == "residual" or f.stem in exclude:
            continue
        y, mm = read_stem(f, n, ch)
        total += y
        stems[f.stem] = stem_metrics(y, ref_rms)
        if mm:
            mismatches[f.stem] = mm
    res = (ref.astype(np.float64) - total).astype(np.float32)
    sf.write(str(folder / "residual.flac"), res, SR, subtype="PCM_24")
    return {
        "stems": stems,
        "residual": stem_metrics(res, ref_rms),
        "length_mismatch_samples": mismatches,
    }


# ---------------------------------------------------------------- commands

def process_track(src: Path, force: bool, device: str) -> None:
    slug = slugify(src.stem)
    tdir = OUT / slug
    tdir.mkdir(parents=True, exist_ok=True)
    manifest_path = tdir / "manifest.json"
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}

    info = sf.info(str(src))
    manifest["source"] = {
        "file": src.name, "path": str(src), "samplerate": info.samplerate,
        "channels": info.channels, "subtype": info.subtype,
        "duration_s": round(info.duration, 2),
    }
    print(f"\n=== {src.name}  ({info.samplerate} Hz, {info.subtype}, {info.duration:.0f} s)")

    # The page plays the mix at 44.1 kHz too, so that every channel lines up.
    mix = load_mix_44k(src)
    mix_path = tdir / "mix.flac"
    if force or not mix_path.exists():
        sf.write(str(mix_path), mix, SR, subtype="PCM_24")

    runs = manifest.setdefault("runs", {})
    for model in PRIMARY:
        dest = tdir / model.key
        if force or not dest.exists():
            print(f"  {model.key:9} ...", end="", flush=True)
            runs[model.key] = {"model": model.filename, "input": "mix", **separate(model, mix_path, dest, None if device == "auto" else device)}
            print(f" {runs[model.key]['wall_s']} s on {runs[model.key]['device_log']}")
        runs[model.key].update(residual_and_metrics(mix, dest))

    for model, parent, parent_stem in SECONDARY:
        parent_file = tdir / parent.key / f"{parent_stem}.flac"
        dest = tdir / parent.key / f"{parent_stem}__{model.key}"
        key = f"{parent.key}/{parent_stem}__{model.key}"
        if not parent_file.exists():
            print(f"  {key}: no {parent_stem} stem, skipped")
            continue
        if force or not dest.exists():
            print(f"  {key:22} ...", end="", flush=True)
            runs[key] = {"model": model.filename, "input": f"{parent.key}/{parent_stem}",
                         **separate(model, parent_file, dest, None if device == "auto" else device)}
            print(f" {runs[key]['wall_s']} s on {runs[key]['device_log']}")
        ref, _ = read_stem(parent_file, *mix.shape)
        runs[key].update(residual_and_metrics(ref, dest))

    manifest_path.write_text(json.dumps(manifest, indent=1, ensure_ascii=False))
    for k, r in runs.items():
        stems = ", ".join(f"{s} {m['rel_to_mix_db']:+.0f}" for s, m in r["stems"].items())
        print(f"  {k:28} residual {r['residual']['rel_to_mix_db']:+6.1f} dB | {stems}")


def build_index() -> None:
    """out/index.json: tracks, and per track the views the page can mix."""
    tracks = []
    for manifest_path in sorted(OUT.glob("*/manifest.json")):
        tdir = manifest_path.parent
        m = json.loads(manifest_path.read_text())
        runs = m.get("runs", {})
        views = []
        for model in PRIMARY:
            if model.key not in runs:
                continue
            r = runs[model.key]
            channels = [{"name": s, "file": f"{model.key}/{s}.flac", **r["stems"][s]} for s in r["stems"]]
            channels.append({"name": "residual", "file": f"{model.key}/residual.flac", **r["residual"]})
            views.append({"key": model.key, "label": model.label, "timing": _timing(r), "channels": channels})

        # Composite: the best primary model with its stems split further.
        parent = SW6.key
        if parent in runs:
            r = runs[parent]
            channels, timing, split = [], [_timing(r)], set()
            for model, p, parent_stem in SECONDARY:
                key = f"{p.key}/{parent_stem}__{model.key}"
                if p.key != parent or key not in runs:
                    continue
                split.add(parent_stem)
                sub = runs[key]
                timing.append(_timing(sub))
                for s, met in sub["stems"].items():
                    channels.append({"name": s, "group": parent_stem, "file": f"{key}/{s}.flac", **met})
                channels.append({"name": f"{parent_stem} residual", "group": parent_stem,
                                 "file": f"{key}/residual.flac", **sub["residual"]})
            if split:
                for s, met in r["stems"].items():
                    if s not in split:
                        channels.append({"name": s, "file": f"{parent}/{s}.flac", **met})
                channels.append({"name": "residual", "file": f"{parent}/residual.flac", **r["residual"]})
                views.append({
                    "key": f"{parent}+split", "label": f"{SW6.label} + {' + '.join(sorted(split))} split",
                    "timing": {"wall_s": round(sum(t["wall_s"] for t in timing), 1),
                               "max_rss_gb": max((t["max_rss_gb"] or 0) for t in timing)},
                    "channels": channels,
                })
        tracks.append({"slug": tdir.name, "source": m["source"], "views": views})
    (OUT / "index.json").write_text(json.dumps({"tracks": tracks}, indent=1, ensure_ascii=False))
    print(f"index: {len(tracks)} track(s) -> {OUT / 'index.json'}")


def _timing(r: dict) -> dict:
    return {k: r.get(k) for k in ("wall_s", "max_rss_gb", "peak_footprint_gb", "device_log")}


def bench(src: Path, seconds: float, start: float) -> None:
    """Time each primary model on an excerpt, GPU (auto) then CPU."""
    import librosa

    y, _ = librosa.load(str(src), sr=SR, mono=False, offset=start, duration=seconds)
    y = np.stack([y, y]) if y.ndim == 1 else y
    bdir = OUT / "_bench"
    bdir.mkdir(parents=True, exist_ok=True)
    excerpt = bdir / "excerpt.flac"
    sf.write(str(excerpt), y.T, SR, subtype="PCM_24")
    results = []
    for model in PRIMARY + [DRUMSEP, KARAOKE]:
        for device in ("auto", "cpu"):
            t = separate(model, excerpt, bdir / f"{model.key}_{device}", device)
            t.update(model=model.key, device=device, rtf=round(t["wall_s"] / seconds, 2))
            results.append(t)
            print(f"  {model.key:9} {device:5} {t['wall_s']:6.1f} s  x{t['rtf']:.2f} real time  "
                  f"rss {t['max_rss_gb']} GB  footprint {t['peak_footprint_gb']} GB  ({t['device_log']})")
    (bdir / "bench.json").write_text(json.dumps(
        {"source": src.name, "excerpt_s": seconds, "start_s": start, "results": results}, indent=1))


def main() -> None:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("separate")
    s.add_argument("inputs", nargs="+", type=Path)
    s.add_argument("--force", action="store_true", help="recompute existing outputs")
    s.add_argument("--device", default="auto", choices=["auto", "cpu"])
    b = sub.add_parser("bench")
    b.add_argument("input", type=Path)
    b.add_argument("--seconds", type=float, default=30)
    b.add_argument("--start", type=float, default=60)
    sub.add_parser("index")
    a = ap.parse_args()

    if a.cmd == "separate":
        files = []
        for p in a.inputs:
            files += sorted(p.glob("*.flac")) if p.is_dir() else [p]
        for f in files:
            process_track(f, a.force, a.device)
            build_index()  # listen to finished tracks while the rest runs
    elif a.cmd == "bench":
        bench(a.input, a.seconds, a.start)
    else:
        build_index()


if __name__ == "__main__":
    main()
