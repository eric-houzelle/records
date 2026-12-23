"""Run audio-separator's CLI on a chosen device (copied from the spike).

Usage: python sep.py [--device auto|cpu] [--keep-normalize] -- <audio-separator args...>

audio-separator always picks MPS when it is available. To measure the CPU,
we hide MPS from torch before the tool is imported.
"""
import os
import sys
from pathlib import Path


def main() -> None:
    argv = sys.argv[1:]
    device, keep_normalize = "auto", False
    while argv and argv[0] != "--":
        flag = argv.pop(0)
        if flag == "--device":
            device = argv.pop(0)
        elif flag == "--keep-normalize":
            keep_normalize = True
        else:
            sys.exit(f"unknown option {flag!r}")
    if argv[:1] == ["--"]:
        argv = argv[1:]
    if device not in ("auto", "cpu"):
        sys.exit(f"unknown device {device!r} (auto|cpu)")

    # ffmpeg is linked into the venv's bin (from imageio-ffmpeg).
    os.environ["PATH"] = f"{Path(sys.executable).parent}{os.pathsep}{os.environ.get('PATH', '')}"

    if device == "cpu":
        import torch

        torch.backends.mps.is_available = lambda: False  # type: ignore[assignment]

    if not keep_normalize:
        # Never rescale input or stems: they must still sum to the mix. The CLI
        # refuses a threshold above 1, and at 1 it would still scale down any
        # stem peaking above full scale; neutralise the function instead.
        from audio_separator.separator.uvr_lib_v5 import spec_utils

        spec_utils.normalize = lambda wave, max_peak=1.0, min_peak=None: wave

    from audio_separator.utils.cli import main as cli_main

    sys.argv = ["audio-separator", *argv]
    cli_main()


if __name__ == "__main__":
    main()
