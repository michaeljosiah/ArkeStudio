"""Run with the ComfyUI Python interpreter: check-longcat-timing.py <ComfyUI directory>."""
import sys
import unittest
from pathlib import Path

if len(sys.argv) != 2:
    raise SystemExit(__doc__)
sys.path.insert(0, str(Path(sys.argv.pop()).resolve()))
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "vendor/comfyui/longcat-nodes"))
import comfy.cli_args
comfy.cli_args.args.cpu = True
from ArkeLongCatAvatar.nodes import FPS, segment_count
from ArkeLongCatAvatar.longcat_avatar.video_io import audio_frame_count


class RecordingLength(unittest.TestCase):
    def test_last_sample_of_each_segment(self):
        for rate in (16000, 24000, 44100, 48000):
            for segments in (1, 2, 3, 10):
                frames = 93 + (segments - 1) * 80
                boundary = frames * rate // FPS
                for offset in (-1, 0, 1):
                    with self.subTest(rate=rate, segments=segments, offset=offset):
                        count = audio_frame_count(boundary + offset, rate, FPS)
                        self.assertEqual(count, frames + (offset > 0))
                        self.assertEqual(segment_count(count), segments + (offset > 0))


if __name__ == "__main__":
    unittest.main()
