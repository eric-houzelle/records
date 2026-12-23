"""The console layout: which stem file feeds which channel.

A track folder holds the stems in the layout the separation writes:

    mix.flac                               the original, at 44.1 kHz
    sw6/{bass,drums,guitar,other,piano,vocals,residual}.flac
    sw6/drums__drumsep/{kick,snare,toms,hh,ride,crash,residual}.flac
    sw6/vocals__karaoke/{lead_vocals,backing_vocals,residual}.flac

When drums or vocals were split, their parts replace them on the console; the
`residual` of each level holds what the models left out, so that the channels
always sum back to the original.
"""
from __future__ import annotations

from pathlib import Path

GROUPS = [
    {"key": "vox", "name": "Voix", "color": "#e8a33d"},
    {"key": "drums", "name": "Batterie", "color": "#d9534f"},
    {"key": "inst", "name": "Instruments", "color": "#4aa3df"},
    {"key": "rest", "name": "Reste", "color": "#8a8f98"},
]

# key, name, group, file, replaced by the split folder when it exists (split, parent)
_VOX = [
    ("lead", "Voix lead", "sw6/vocals__karaoke/lead_vocals.flac"),
    ("backing", "Chœurs", "sw6/vocals__karaoke/backing_vocals.flac"),
    ("vox_rest", "Voix · reste", "sw6/vocals__karaoke/residual.flac"),
]
_DRUMS = [
    ("kick", "Grosse caisse", "sw6/drums__drumsep/kick.flac"),
    ("snare", "Caisse claire", "sw6/drums__drumsep/snare.flac"),
    ("toms", "Toms", "sw6/drums__drumsep/toms.flac"),
    ("hh", "Charleston", "sw6/drums__drumsep/hh.flac"),
    ("ride", "Ride", "sw6/drums__drumsep/ride.flac"),
    ("crash", "Crash", "sw6/drums__drumsep/crash.flac"),
    ("drums_rest", "Batterie · reste", "sw6/drums__drumsep/residual.flac"),
]
_INST = [
    ("bass", "Basse", "sw6/bass.flac"),
    ("guitar", "Guitare", "sw6/guitar.flac"),
    ("piano", "Piano · claviers", "sw6/piano.flac"),
    ("other", "Autres", "sw6/other.flac"),
]

HINTS = {
    "vox_rest": "Ce que la séparation voix lead / chœurs n'a attribué à aucune des deux.",
    "drums_rest": "Ce que la séparation de la batterie n'a attribué à aucun fût ni cymbale : souvent la pièce et les overheads.",
    "residual": "Tout ce qu'aucune piste n'a capté : réverbérations, effets, artefacts. Avec lui, la somme des pistes redonne l'original.",
    "other": "Tout instrument hors voix, batterie, basse, guitare et piano : cordes, cuivres, synthés…",
}


def channels(root: Path) -> list[dict]:
    """The channels of a track folder, in console order."""
    out: list[dict] = []

    def add(key: str, name: str, group: str, rel: str) -> None:
        if (root / rel).exists():
            out.append({"key": key, "name": name, "group": group, "file": rel, "hint": HINTS.get(key, "")})

    if (root / "sw6/vocals__karaoke").is_dir():
        for k, n, f in _VOX:
            add(k, n, "vox", f)
    else:
        add("vocals", "Voix", "vox", "sw6/vocals.flac")
    if (root / "sw6/drums__drumsep").is_dir():
        for k, n, f in _DRUMS:
            add(k, n, "drums", f)
    else:
        add("drums", "Batterie", "drums", "sw6/drums.flac")
    for k, n, f in _INST:
        add(k, n, "inst", f)
    add("residual", "Reste", "rest", "sw6/residual.flac")
    return out
