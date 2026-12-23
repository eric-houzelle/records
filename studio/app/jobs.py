"""One worker thread runs the separations, one at a time (they share the GPU)."""
from __future__ import annotations

import queue
import threading
import time
import traceback
from pathlib import Path

from . import library
from .engine import pipeline

_queue: "queue.Queue[str]" = queue.Queue()
_progress: dict[str, dict] = {}
_lock = threading.Lock()


def enqueue(track_id: str) -> None:
    with _lock:
        _progress[track_id] = {"stage": None, "pct": 0.0, "eta_s": None}
    _queue.put(track_id)


def progress(track_id: str) -> dict | None:
    with _lock:
        p = _progress.get(track_id)
        return dict(p) if p else None


def _source(track: dict) -> Path:
    d = library.tdir(track["id"])
    found = sorted(d.glob("source.*"))
    if not found:
        raise RuntimeError("fichier source introuvable")
    return found[0]


def _run(track_id: str) -> None:
    track = library.update(track_id, status="processing", error=None)
    src = _source(track)
    opts = track.get("options", {})
    duration = None
    try:
        import soundfile as sf

        duration = sf.info(str(src)).duration
    except Exception:
        pass
    plan = pipeline.stages(opts)
    weights = {k: w for k, _, w in plan}
    labels = {k: label for k, label, _ in plan}
    total_w = sum(weights.values())
    order = [k for k, _, _ in plan]
    t0 = time.monotonic()

    def report(stage: str, frac: float) -> None:
        i = order.index(stage)
        done_w = sum(weights[k] for k in order[:i]) + weights[stage] * frac
        pct = done_w / total_w
        elapsed = time.monotonic() - t0
        if duration:
            eta = max(0.0, (total_w - done_w) * duration)
        else:
            eta = elapsed * (1 - pct) / pct if pct > 0.02 else None
        with _lock:
            _progress[track_id] = {"stage": stage, "stage_label": labels[stage], "step": i + 1,
                                   "steps": len(order), "pct": round(pct, 4),
                                   "eta_s": round(eta) if eta is not None else None,
                                   "elapsed_s": round(elapsed)}

    processing = pipeline.run(src, library.root(track), opts, report)
    report("finish", 0.5)
    processing["total_s"] = round(time.monotonic() - t0, 1)
    library.finalize(track_id, processing)


def _worker() -> None:
    while True:
        track_id = _queue.get()
        try:
            _run(track_id)
        except Exception as e:  # keep the worker alive; show the error on the track
            traceback.print_exc()
            try:
                library.update(track_id, status="failed", error=str(e)[-2000:])
            except KeyError:
                pass
        finally:
            with _lock:
                _progress.pop(track_id, None)
            _queue.task_done()


def start() -> None:
    threading.Thread(target=_worker, name="separation", daemon=True).start()
    # Jobs cut short by a restart start again.
    for t in sorted(library.all_tracks(), key=lambda t: t.get("created", 0)):
        if t.get("origin") == "upload" and t.get("status") in ("queued", "processing"):
            enqueue(t["id"])


def queued() -> list[str]:
    return list(_queue.queue)
