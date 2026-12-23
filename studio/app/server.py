"""HTTP API of the studio. The web front (Next.js, ../frontend) calls it under /api.

Every route but /api/health needs a signed-in user (see auth.py), and a user
only ever sees their own tracks: another user's track answers 404.

    python -m app.server [--port 8770] [--host 127.0.0.1]
"""
from __future__ import annotations

import argparse
import json
import shutil
import tempfile
from pathlib import Path
from typing import Annotated

import anyio

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, Response
from starlette.background import BackgroundTask

from . import auth, jobs, library
from .config import CHUNK_S, DATA, MAX_UPLOAD, SR
from .engine import audio

AUDIO_EXT = {".flac", ".wav", ".aif", ".aiff", ".mp3", ".ogg", ".m4a", ".alac", ".wv"}
PUBLIC = ("id", "artist", "title", "origin", "status", "error", "options", "created",
          "source_file", "summary", "channels", "processing")
# Every track gets the full separation: 6 stems, drums split in 6, lead and backing vocals.
FULL = {"drums": True, "vocals": True}

app = FastAPI(title="Studio", docs_url="/api/docs", openapi_url="/api/openapi.json")
User = Annotated[str, Depends(auth.user_id)]


def _track(track_id: str, uid: str) -> dict:
    try:
        t = library.get(track_id)
    except KeyError:
        raise HTTPException(404, "morceau introuvable")
    if t.get("owner") != uid:
        raise HTTPException(404, "morceau introuvable")
    return t


def _public(t: dict, full: bool = True) -> dict:
    out = {k: t.get(k) for k in PUBLIC}
    if not full:
        out.pop("channels", None)
        out["channel_count"] = len(t.get("channels") or [])
    cover = library.cover_path(t["id"])
    out["cover"] = int(cover.stat().st_mtime) if cover else None  # also the image's version, for caches
    out["progress"] = jobs.progress(t["id"])
    if t.get("status") == "queued":
        q = jobs.queued()
        out["queue_position"] = q.index(t["id"]) + 1 if t["id"] in q else None
    return out


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/me")
def me(uid: User):
    return {"user_id": uid, "tracks": sum(1 for t in library.all_tracks() if t.get("owner") == uid)}


# ---------------------------------------------------------------- tracks

@app.get("/api/tracks")
def list_tracks(uid: User):
    return [_public(t, full=False) for t in library.all_tracks() if t.get("owner") == uid]


@app.get("/api/tracks/{track_id}")
def get_track(track_id: str, uid: User):
    return _public(_track(track_id, uid))


@app.get("/api/tracks/{track_id}/peaks")
def get_peaks(track_id: str, uid: User):
    _track(track_id, uid)
    p = library.tdir(track_id) / "peaks.json"
    if not p.exists():
        raise HTTPException(404, "pas encore de formes d'onde")
    return Response(p.read_bytes(), media_type="application/json",
                    headers={"Cache-Control": "private, max-age=3600"})


@app.get("/api/tracks/{track_id}/audio/{key}/{index}")
def get_chunk(track_id: str, key: str, index: int, uid: User):
    t = _track(track_id, uid)
    if t.get("status") != "ready":
        raise HTTPException(409, "morceau pas prêt")
    if key == "original":
        rel = "mix.flac"
    else:
        rel = next((c["file"] for c in t["channels"] if c["key"] == key), None)
        if rel is None:
            raise HTTPException(404, "piste inconnue")
    try:
        data = audio.chunk_flac(library.root(t) / rel, index)
    except IndexError:
        raise HTTPException(416, "au-delà de la fin")
    return Response(data, media_type="audio/flac",
                    headers={"Cache-Control": "private, max-age=31536000, immutable"})


@app.post("/api/tracks")
async def upload(uid: User, file: UploadFile = File(...), artist: str = Form(""), title: str = Form("")):
    name = Path(file.filename or "morceau").name
    ext = Path(name).suffix.lower()
    if ext not in AUDIO_EXT:
        raise HTTPException(415, f"format non pris en charge ({ext or 'sans extension'})")
    tmp = Path(tempfile.mkstemp(dir=DATA, suffix=ext)[1])
    size = 0
    try:
        with tmp.open("wb") as out:
            while chunk := await file.read(1 << 20):
                size += len(chunk)
                if size > MAX_UPLOAD:
                    raise HTTPException(413, "fichier trop gros (1 Go maximum)")
                out.write(chunk)
        if size == 0:
            raise HTTPException(400, "fichier vide")
        t_artist, t_title = library.tags(tmp)
        g_artist, g_title = library.guess_title(name)
        track = library.create_upload(
            uid, name, artist.strip() or t_artist or g_artist, title.strip() or t_title or g_title, dict(FULL))
        source = library.tdir(track["id"]) / f"source{ext}"
        shutil.move(str(tmp), source)
        library.adopt_embedded_cover(track["id"], source)
    finally:
        tmp.unlink(missing_ok=True)
    jobs.enqueue(track["id"])
    return _public(library.get(track["id"]), full=False)


@app.post("/api/tracks/{track_id}/retry")
def retry(track_id: str, uid: User):
    t = _track(track_id, uid)
    if t.get("origin") != "upload" or t.get("status") != "failed":
        raise HTTPException(409, "rien à relancer")
    library.update(track_id, status="queued", error=None, options=dict(FULL))
    jobs.enqueue(track_id)
    return {"ok": True}


@app.patch("/api/tracks/{track_id}")
async def rename(track_id: str, request: Request, uid: User):
    _track(track_id, uid)
    body = await request.json()
    fields = {k: str(body[k]).strip()[:200] for k in ("artist", "title") if k in body}
    return _public(library.update(track_id, **fields), full=False)


@app.delete("/api/tracks/{track_id}")
def delete(track_id: str, uid: User):
    t = _track(track_id, uid)
    if t.get("status") == "processing":
        raise HTTPException(409, "séparation en cours")
    library.delete(track_id)
    return {"ok": True}


# ---------------------------------------------------------------- cover art

@app.get("/api/tracks/{track_id}/cover")
def get_cover(track_id: str, uid: User):
    _track(track_id, uid)
    p = library.cover_path(track_id)
    if p is None:
        raise HTTPException(404, "pas de pochette")
    return FileResponse(p, media_type="image/jpeg", headers={"Cache-Control": "private, no-cache"})


@app.put("/api/tracks/{track_id}/cover")
async def put_cover(track_id: str, request: Request, uid: User):
    _track(track_id, uid)
    data = b""
    async for chunk in request.stream():
        data += chunk
        if len(data) > library.COVER_MAX:
            raise HTTPException(413, "image trop grosse (12 Mo maximum)")
    try:
        await anyio.to_thread.run_sync(library.set_cover, track_id, data)
    except ValueError as e:
        raise HTTPException(415, str(e))
    return _public(library.get(track_id), full=False)


@app.delete("/api/tracks/{track_id}/cover")
def del_cover(track_id: str, uid: User):
    _track(track_id, uid)
    library.remove_cover(track_id)
    return _public(library.get(track_id), full=False)


# ---------------------------------------------------------------- mixes

@app.get("/api/tracks/{track_id}/mixes")
def get_mixes(track_id: str, uid: User):
    _track(track_id, uid)
    return library.mixes(track_id)


@app.put("/api/tracks/{track_id}/mixes/{name}")
async def put_mix(track_id: str, name: str, request: Request, uid: User):
    _track(track_id, uid)
    name = name.strip()[:80]
    if not name:
        raise HTTPException(400, "nom vide")
    body = await request.body()
    if len(body) > 200_000:
        raise HTTPException(413, "mix trop gros")
    return library.save_mix(track_id, name, json.loads(body))


@app.delete("/api/tracks/{track_id}/mixes/{name}")
def del_mix(track_id: str, name: str, uid: User):
    _track(track_id, uid)
    return library.delete_mix(track_id, name)


# ---------------------------------------------------------------- render

@app.post("/api/tracks/{track_id}/render")
async def render(track_id: str, request: Request, uid: User):
    t = _track(track_id, uid)
    if t.get("status") != "ready":
        raise HTTPException(409, "morceau pas prêt")
    body = await request.json()
    fmt = body.get("format", "flac24")
    if fmt not in ("flac24", "wav24", "wav32f"):
        raise HTTPException(400, "format inconnu")
    ext = ".flac" if fmt == "flac24" else ".wav"
    out_dir = DATA / "renders"
    out_dir.mkdir(exist_ok=True)
    dest = Path(tempfile.mkstemp(dir=out_dir, suffix=ext)[1])
    start, end = body.get("start_s"), body.get("end_s")
    info = await anyio.to_thread.run_sync(lambda: audio.render(
        library.root(t), t["channels"], body.get("mix", {}), dest, fmt,
        float(start or 0), float(end) if end is not None else None))
    base = " - ".join(x for x in (t.get("artist"), t.get("title")) if x) or t["id"]
    suffix = "original" if info["neutral"] else "mix"
    return FileResponse(dest, filename=f"{base} ({suffix}){ext}",
                        media_type="audio/flac" if ext == ".flac" else "audio/wav",
                        headers={"X-Peak-dBFS": str(info["peak_dbfs"]), "X-Clipped": str(info["clipped"]),
                                 "X-Neutral": "1" if info["neutral"] else "0",
                                 "Access-Control-Expose-Headers": "X-Peak-dBFS, X-Clipped, X-Neutral"},
                        background=BackgroundTask(dest.unlink, missing_ok=True))


@app.get("/api/status")
def status(uid: User):
    return {"sample_rate": SR, "chunk_s": CHUNK_S, "queue_length": len(jobs.queued())}


def main() -> None:
    import uvicorn

    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8770)
    a = ap.parse_args()
    jobs.start()
    uvicorn.run(app, host=a.host, port=a.port, log_level="warning")


if __name__ == "__main__":
    main()
