"""Validate H.264 delivery, timing and camera metadata for the deployed editions.

Run with Python 3.9+ and ffprobe on PATH. This inspects every video packet;
use --decode for an additional full decode using ffmpeg.
"""
import argparse
from fractions import Fraction
import json
from pathlib import Path
import struct
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def check_faststart(path):
    """Read top-level ISO BMFF boxes, ignoring payload bytes that resemble box names."""
    with path.open("rb") as file:
        while header := file.read(8):
            size, kind = struct.unpack(">I4s", header)
            if size == 1:
                size, = struct.unpack(">Q", file.read(8))
                size -= 8
            if kind == b"moov":
                return
            if kind == b"mdat" or size < 8:
                break
            file.seek(size - 8, 1)
    raise ValueError(f"{path} requires moov before mdat for fast start")


def check(name, duration, decode):
    directory = ROOT / "static" / "film"
    path = directory / f"{name}.mp4"
    track = json.loads((directory / f"{name}.json").read_text())
    if path.stat().st_size >= 100 * 1024 * 1024:
        raise ValueError(f"{name} exceeds GitHub's file limit")
    check_faststart(path)
    info = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-of", "json", "-select_streams", "v",
        "-show_entries", "stream=codec_name,pix_fmt,codec_tag_string,width,height,time_base,duration_ts:packet=pts",
        str(path)
    ]))
    stream, = info["streams"]
    if (stream["codec_name"], stream["pix_fmt"], stream["codec_tag_string"]) != ("h264", "yuv420p", "avc1"):
        raise ValueError(f"{name} requires 8-bit 4:2:0 H.264 with the avc1 tag")
    if stream["width"] * 9 != stream["height"] * 16:
        raise ValueError(f"{name} requires a 16:9 picture for overlay alignment")
    tick = Fraction(stream["time_base"])
    fps = track["fps"]
    frames = duration * fps
    pts = sorted(packet["pts"] for packet in info["packets"])
    if tick * stream["duration_ts"] != duration or len(pts) != frames or len(track["tags"]) != frames:
        raise ValueError(f"{name} does not match the original study duration and tag count")
    for i, stamp in enumerate(pts):
        if stamp * tick * fps != i:
            raise ValueError(f"{name} at frame {i} has unexpected presentation timestamp {stamp * tick}")
    cuts = [frame for frame, _ in track["cuts"]]
    if not cuts or cuts[0] != 0 or cuts[-1] >= frames or cuts != sorted(set(cuts)):
        raise ValueError(f"{name} has missing, unordered or out-of-range cuts")
    if decode:
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", str(path),
                        "-map", "0:v:0", "-f", "null", "-"], check=True)
    print(f"{name} {stream['width']}×{stream['height']} {fps} fps, {frames} frames, {len(cuts)} shots")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--decode", action="store_true")
    args = parser.parse_args()
    study = json.loads((ROOT / "tests/fixtures/study-timing.json").read_text())
    for level, fixture in study.items():
        check(level, fixture["duration"], args.decode)
