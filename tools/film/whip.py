"""Scene 1 with a whip: the clip as generated, except the stretch where the model reshaped the tower (source frames
a..b), which goes by in n frames, fast and motion-blurred, so the change doesn't show.

  python3 -I tools/film/whip.py <in.mp4> <out.mp4> <a> <b> <n> [shutter=1.0]

Scene 1 (tools/film/manifest.json) was made with: <second take> tools/film/raw/scene-1.mp4 27 88 12 1.5
Needs python3 with numpy and opencv-python (with DIS optical flow), and ffmpeg on the PATH.

Output: frames 0..a as they are, n frames of the whip, then frames b..end as they are. 1920x1080, 24 fps.
In the whip the speed (source frames per output frame) rises from 1 to a peak and back to 1. Each frame is blurred
over a window of 1 + shutter x (speed - 1) source frames: those frames averaged, then each point smeared along its own
motion from one source frame to the next there (optical flow: the near tower moves much more than the far city), which
joins the averaged copies into streaks. The smear grows from nothing at speed 1 to one frame's motion once the window
is two frames wide, so the whip sets in and lands without a jump in sharpness.
"""
import math
import subprocess
import sys

import cv2
import numpy as np

src, out = sys.argv[1:3]
a, b, n = int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
shutter = float(sys.argv[6]) if len(sys.argv) > 6 else 1.0
W, H = 1920, 1080

# Decoded and encoded with the BT.709 matrix, which the clips are tagged with, so untouched frames keep their exact
# colours (OpenCV's decoder would shift them slightly) and the output is tagged like the generated clips.
VF_IN = f"scale={W}:{H}:in_color_matrix=bt709:in_range=tv:flags=lanczos+accurate_rnd+full_chroma_int"
VF_OUT = "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p"
TAGS = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"]
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", src, "-vf", VF_IN, "-f", "rawvideo", "-pix_fmt", "bgr24", "-"],
                     check=True, stdout=subprocess.PIPE).stdout
G = list(np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3))
L = len(G) - 1
if not (0 < a < b < L and n >= 1 and b - a > n + 1):
    sys.exit(f"need 0 < a < b < {L} and b - a > n + 1")

# How each point moves from one source frame to the next: DIS optical flow at half size.
dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)


def gray(j):
    return cv2.cvtColor(cv2.resize(G[j], (W // 2, H // 2), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)


def flow(j):
    """Where each point of source frame j moves by frame j + 1, in pixels (full size)."""
    f = dis.calc(gray(j), gray(j + 1), None)
    return cv2.resize(f, (W, H), interpolation=cv2.INTER_LINEAR) * 2


YS, XS = np.mgrid[0:H, 0:W].astype(np.float32)


# Speed in source frames per output frame: a raised cosine from 1 up to its peak and back to 1 over the whip.
T = n + 1
A = 2 * ((b - a) / T - 1)


def pos(u):
    return a + u + A / 2 * (u - T / (2 * math.pi) * math.sin(2 * math.pi * u / T))


def speed(u):
    return 1 + A * (1 - math.cos(2 * math.pi * u / T)) / 2


def sample(p, w):
    """Source frames around position p, averaged over a window of w frames (each frame a box one frame wide)."""
    lo_, hi_ = p - w / 2, p + w / 2
    acc = np.zeros((H, W, 3), np.float32)
    tot = 0.0
    for j in range(int(math.floor(lo_ + 0.5)), int(math.floor(hi_ + 0.5)) + 1):
        lo, hi = max(lo_, j - 0.5), min(hi_, j + 0.5)
        if hi <= lo:
            continue
        acc += G[min(L, max(0, j))].astype(np.float32) * (hi - lo)
        tot += hi - lo
    return np.clip(acc / tot + 0.5, 0, 255).astype(np.uint8)


def streak(img, F, length, k=24):
    """img averaged over k copies, each point moved along its flow F from -length/2 to +length/2 of it."""
    if length <= 1e-3:
        return img
    acc = np.zeros((H, W, 3), np.float32)
    for i in range(k):
        s = length * (i / (k - 1) - 0.5)
        acc += cv2.remap(img, XS - s * F[..., 0], YS - s * F[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    return np.clip(acc / k + 0.5, 0, 255).astype(np.uint8)


ff = subprocess.Popen(
    ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", "24", "-i", "-",
     "-vf", VF_OUT, "-c:v", "libx264", "-preset", "slow", "-crf", "10", "-pix_fmt", "yuv420p", *TAGS,
     "-movflags", "+faststart", out],
    stdin=subprocess.PIPE,
)
plan = []
for f in G[: a + 1]:
    ff.stdin.write(f.tobytes())
for u in range(1, n + 1):
    p, v = pos(u), speed(u)
    w = 1 + shutter * (v - 1)
    j = min(b - 1, max(a, int(round(p))))
    F = flow(j)
    length = min(1.0, w - 1)
    plan.append((round(p, 2), round(v, 2), round(w, 2), round(length, 2), round(float(np.percentile(np.hypot(F[..., 0], F[..., 1]), 95)), 1)))
    ff.stdin.write(streak(sample(p, w), F, length).tobytes())
for f in G[b:]:
    ff.stdin.write(f.tobytes())
ff.stdin.close()
print(f"{a + 1 + n + L - b + 1} frames; whip (position, speed, window, smear, p95 motion px/frame): {plan}",
      file=sys.stderr)
sys.exit(ff.wait())
