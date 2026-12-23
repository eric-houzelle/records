"""The track library: one folder per track under data/library/<id>/.

    track.json   title, artist, status, channels and their metrics
    peaks.json   waveforms
    mixes.json   saved mixes
    mix.flac, sw6/…   the stems (uploads only)

A track imported from the spike keeps its stems in the spike's folder, read
only: its `root` points there and nothing is ever written to it.
"""
from __future__ import annotations

import json
import re
import secrets
import shutil
import threading
import time
import unicodedata
from pathlib import Path

from .config import LIBRARY
from .engine import audio, layout

_lock = threading.RLock()
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,80}$")


def slugify(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Za-z0-9]+", "-", s).strip("-").lower()[:60] or "morceau"


def guess_title(filename: str) -> tuple[str, str]:
    """'01 Dire Straits - Money For Nothing.flac' -> ('Dire Straits', 'Money For Nothing')."""
    stem = Path(filename).stem
    stem = re.sub(r"^\s*\d{1,3}[\s._-]+", "", stem)
    stem = re.sub(r"\s*\((?:\d+-\d+|hi-?res|24[- ]?bit.*?)\)\s*$", "", stem, flags=re.I)
    if " - " in stem:
        artist, title = stem.split(" - ", 1)
        return artist.strip(), title.strip()
    return "", stem.strip()


def tags(path: Path) -> tuple[str, str]:
    """Artist and title from the file's tags when libsndfile can read them."""
    try:
        import soundfile as sf

        with sf.SoundFile(str(path)) as f:
            meta = f.copy_metadata()
        return meta.get("artist", "").strip(), meta.get("title", "").strip()
    except Exception:
        return "", ""


def tdir(track_id: str) -> Path:
    if not ID_RE.match(track_id):
        raise KeyError(track_id)
    return LIBRARY / track_id


def get(track_id: str) -> dict:
    p = tdir(track_id) / "track.json"
    if not p.exists():
        raise KeyError(track_id)
    return json.loads(p.read_text())


def save(track: dict) -> None:
    with _lock:
        d = tdir(track["id"])
        d.mkdir(parents=True, exist_ok=True)
        tmp = d / "track.json.tmp"
        tmp.write_text(json.dumps(track, indent=1, ensure_ascii=False))
        tmp.replace(d / "track.json")


def update(track_id: str, **fields) -> dict:
    with _lock:
        t = get(track_id)
        t.update(fields)
        save(t)
        return t


def all_tracks() -> list[dict]:
    out = []
    for p in LIBRARY.glob("*/track.json"):
        try:
            out.append(json.loads(p.read_text()))
        except (OSError, json.JSONDecodeError):
            continue
    # Uploads first, newest first; then the spike's songs in their numbered order.
    return sorted(out, key=lambda t: (t.get("origin") != "upload",
                                      -t.get("created", 0) if t.get("origin") == "upload" else 0,
                                      t.get("source_file", "")))


def root(track: dict) -> Path:
    return Path(track["root"])


def new_id(artist: str, title: str) -> str:
    base = slugify(f"{artist} {title}".strip())
    return f"{base}-{secrets.token_hex(3)}"


def create_upload(owner: str, filename: str, artist: str, title: str, opts: dict) -> dict:
    track_id = new_id(artist, title)
    d = tdir(track_id)
    d.mkdir(parents=True)
    track = {
        "id": track_id, "owner": owner, "artist": artist, "title": title, "origin": "upload",
        "root": str(d), "source_file": filename, "options": opts,
        "status": "queued", "created": time.time(),
    }
    save(track)
    return track


def finalize(track_id: str, processing: dict | None = None) -> dict:
    """Build the channels from the stems on disk, measure them, write the waveforms."""
    t = get(track_id)
    r = root(t)
    chans = layout.channels(r)
    if not chans:
        raise RuntimeError("aucune piste trouvée")
    summary, waves = audio.analyse(r, chans)
    (tdir(track_id) / "peaks.json").write_text(json.dumps(waves, separators=(",", ":")))
    fields = {"channels": chans, "summary": summary, "status": "ready", "error": None}
    if processing:
        fields["processing"] = processing
    return update(track_id, **fields)


def delete(track_id: str) -> None:
    """Remove the track's own folder. Stems of an imported track live elsewhere and stay."""
    d = tdir(track_id)
    if d.resolve().parent != LIBRARY.resolve():
        raise KeyError(track_id)
    shutil.rmtree(d)


# ---------------------------------------------------------------- cover art

COVER = "cover.jpg"
COVER_MAX = 12 * 2**20  # bytes accepted for an image


def cover_path(track_id: str) -> Path | None:
    p = tdir(track_id) / COVER
    return p if p.exists() else None


def set_cover(track_id: str, data: bytes) -> None:
    """Store an image as the track's cover: decoded, flattened to RGB, at most 1000 px, JPEG."""
    import io

    from PIL import Image, ImageOps

    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except Exception:
        raise ValueError("image illisible")
    img = ImageOps.exif_transpose(img).convert("RGB")
    img.thumbnail((1000, 1000), Image.LANCZOS)
    tmp = tdir(track_id) / (COVER + ".tmp")
    img.save(tmp, "JPEG", quality=90, optimize=True)
    tmp.replace(tdir(track_id) / COVER)


def remove_cover(track_id: str) -> None:
    (tdir(track_id) / COVER).unlink(missing_ok=True)


def embedded_cover(src: Path) -> bytes | None:
    """The picture embedded in an audio file (FLAC picture block, ID3 APIC, MP4 covr), if any."""
    import subprocess

    from .config import PY

    ffmpeg = Path(PY).parent / "ffmpeg"
    try:
        r = subprocess.run([str(ffmpeg), "-v", "error", "-i", str(src), "-an", "-map", "0:v:0", "-frames:v", "1",
                            "-f", "image2pipe", "-c:v", "png", "-"], capture_output=True, timeout=30)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return r.stdout if r.returncode == 0 and r.stdout else None


def adopt_embedded_cover(track_id: str, src: Path) -> bool:
    data = embedded_cover(src)
    if not data:
        return False
    try:
        set_cover(track_id, data)
    except ValueError:
        return False
    return True


# ---------------------------------------------------------------- mixes

def mixes(track_id: str) -> dict:
    p = tdir(track_id) / "mixes.json"
    return json.loads(p.read_text()) if p.exists() else {}


def save_mix(track_id: str, name: str, state: dict) -> dict:
    with _lock:
        m = mixes(track_id)
        m[name] = {"state": state, "saved": time.time()}
        p = tdir(track_id) / "mixes.json"
        p.with_suffix(".tmp").write_text(json.dumps(m, ensure_ascii=False))
        p.with_suffix(".tmp").replace(p)
        return m


def delete_mix(track_id: str, name: str) -> dict:
    with _lock:
        m = mixes(track_id)
        m.pop(name, None)
        (tdir(track_id) / "mixes.json").write_text(json.dumps(m, ensure_ascii=False))
        return m


def claim(owner: str) -> list[str]:
    """Give every track that has no owner yet (the spike's) to this user."""
    done = []
    with _lock:
        for t in all_tracks():
            if not t.get("owner"):
                t["owner"] = owner
                save(t)
                done.append(t["id"])
    return done


def first_user(uid: str) -> list[str]:
    """The first account to sign in on this machine becomes its owner and gets
    the tracks that have no owner (the spike's). Later accounts start empty."""
    f = LIBRARY.parent / "owner.json"
    with _lock:
        if f.exists():
            return []
        f.write_text(json.dumps({"user_id": uid, "since": time.time()}))
        return claim(uid)


# ---------------------------------------------------------------- spike import

def import_spike(spike_out: Path) -> list[str]:
    """Register the spike's separated songs, reading their stems in place."""
    done = []
    for manifest in sorted(spike_out.glob("*/manifest.json")):
        folder = manifest.parent
        if not (folder / "sw6").is_dir():
            continue
        m = json.loads(manifest.read_text())
        artist, title = guess_title(m["source"]["file"])
        track_id = slugify(f"{artist} {title}")
        try:
            existing = get(track_id)
            if existing.get("status") == "ready":
                done.append(track_id)
                continue
        except KeyError:
            pass
        runs = m.get("runs", {})
        save({
            "id": track_id, "artist": artist, "title": title, "origin": "spike",
            "root": str(folder), "source_file": m["source"]["file"],
            "options": {"drums": "sw6/drums__drumsep" in runs, "vocals": "sw6/vocals__karaoke" in runs},
            "status": "processing", "created": manifest.stat().st_mtime,
            "processing": {"source": {k: m["source"][k] for k in ("samplerate", "channels", "subtype", "duration_s")},
                           "runs": {k: {"wall_s": v.get("wall_s"), "device": v.get("device_log")} for k, v in runs.items()
                                    if k.startswith("sw6")}},
        })
        finalize(track_id)
        done.append(track_id)
        print(f"  {artist} – {title}")
    return done
