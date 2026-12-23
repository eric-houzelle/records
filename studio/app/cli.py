"""Command line.

    python -m app.cli import-spike [../spike/out]   register the spike's songs (no owner yet)
    python -m app.cli claim <clerk user id>         give the tracks without owner to that user
"""
from __future__ import annotations

import argparse
from pathlib import Path

from . import library
from .config import ROOT


def main() -> None:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("import-spike", help="register the spike's songs; their stems are read in place")
    s.add_argument("out", nargs="?", type=Path, default=ROOT.parent / "spike" / "out")
    c = sub.add_parser("claim", help="give every track without owner to this Clerk user (user_…)")
    c.add_argument("user_id")
    a = ap.parse_args()
    if a.cmd == "claim":
        if not a.user_id.startswith("user_"):
            raise SystemExit("un identifiant Clerk commence par user_")
        ids = library.claim(a.user_id)
        print(f"{len(ids)} morceau(x) rattaché(s) à {a.user_id}")
    elif a.cmd == "import-spike":
        ids = library.import_spike(a.out.resolve())
        print(f"{len(ids)} morceau(x) dans la bibliothèque")


if __name__ == "__main__":
    main()
