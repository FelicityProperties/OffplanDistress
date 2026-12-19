"""Scene 1 with a whip: the clip as generated, except the stretch where the model reshaped the tower (source frames
a..b), which goes by in n frames, fast and motion-blurred, so the change doesn't show.

  python3 -I tools/film/whip.py <in.mp4> <out.mp4> <a> <b> <n> [shutter=1.0] [fade_out=l1,l2,...] [fade_in=l1,l2,...]

Scene 1 (tools/film/manifest.json) was made with:
  <second take> tools/film/raw/scene-1.mp4 27 88 12 1.5 0.85,0.5,0.33,0.18,0.08 0.12,0.3,0.6,1.0
Needs python3 with numpy and opencv-python (with DIS optical flow), and ffmpeg on the PATH.

Output: frames 0..a, n frames of the whip, then frames b..end; 1920x1080, 24 fps. The last frames before the whip (one
per length in `fade_in`, ending at frame a) and the first frames after it (one per length in `fade_out`, starting at
frame b) are streaked along their own motion by those lengths (in source frames, centred on the frame); every other
frame outside the whip is as generated.
In the whip the speed (source frames per output frame) rises from 1 to a peak and back to 1. Each frame stands for a
window of 1 + shutter x (speed - 1) source frames around its position. Where the window is two frames or wider, each
source frame in it is smeared along its own motion (optical flow from it to the next frame: the near tower moves much
more than the far city) over its own share of the window, and the shares are averaged, so the copies join into one
streak. Where the window is narrower (the whip's first and last frames), the nearest source frame alone is smeared over
the whole window, so the picture never shows two copies side by side and its blur sits between its neighbours'.
`fade_in` builds the blur up over a few frames before the whip and `fade_out` lets it die away after it, so the
picture never turns blurred or sharp at once.
Two flows are used. The wide windows use DIS at its medium preset, at half size. A single streaked frame shows any
error in its flow on its own, and the medium preset sometimes moves a plain surface (a soffit, a slab edge) the wrong
way, which a streak turns into a wedge; so the single-frame streaks (the whip's first and last frames and the fades)
use a finer DIS (bigger patches, more iterations, refined down to the half-size grid itself), smoothed over a few
pixels so that no small patch can move on its own.
"""
import math
import subprocess
import sys

if len(sys.argv) < 6:
    sys.exit(__doc__ or "usage: python3 -I tools/film/whip.py <in.mp4> <out.mp4> <a> <b> <n> [shutter=1.0] [fade_out=l1,l2,...] [fade_in=l1,l2,...]")

import cv2
import numpy as np

src, out = sys.argv[1:3]
a, b, n = int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
shutter = float(sys.argv[6]) if len(sys.argv) > 6 else 1.0
fade_out = [float(x) for x in sys.argv[7].split(",")] if len(sys.argv) > 7 else []
fade_in = [float(x) for x in sys.argv[8].split(",")] if len(sys.argv) > 8 else []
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
if not (0 < a < b < L and n >= 1 and b - a > n + 1 and len(fade_in) <= a and b + len(fade_out) <= L):
    sys.exit(f"need 0 < a < b < {L}, b - a > n + 1, at most a fade_in frames and b + {len(fade_out)} fade_out "
             f"frames <= {L}")

# How each point moves from one source frame to the next: DIS optical flow at half size. `dis` (medium preset) for the
# wide windows; `fine` (bigger patches, more iterations, finest scale the half-size grid) for single-frame streaks.
dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
fine = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
fine.setPatchSize(12)
fine.setPatchStride(3)
fine.setGradientDescentIterations(50)
fine.setVariationalRefinementIterations(10)
fine.setFinestScale(0)
SMOOTH = 5.0  # Gaussian sigma for the fine flow, in half-size pixels
flows = {}


def gray(j):
    return cv2.cvtColor(cv2.resize(G[j], (W // 2, H // 2), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)


def flow(j, kind="medium"):
    """Where each point of source frame j moves by frame j + 1, in pixels (full size)."""
    if (j, kind) not in flows:
        if kind == "medium":
            f = dis.calc(gray(j), gray(j + 1), None)
        else:
            f = cv2.GaussianBlur(fine.calc(gray(j), gray(j + 1), None), (0, 0), SMOOTH)
        flows[(j, kind)] = cv2.resize(f, (W, H), interpolation=cv2.INTER_LINEAR) * 2
    return flows[(j, kind)]


YS, XS = np.mgrid[0:H, 0:W].astype(np.float32)


# Speed in source frames per output frame: a raised cosine from 1 up to its peak and back to 1 over the whip.
T = n + 1
A = 2 * ((b - a) / T - 1)


def pos(u):
    return a + u + A / 2 * (u - T / (2 * math.pi) * math.sin(2 * math.pi * u / T))


def speed(u):
    return 1 + A * (1 - math.cos(2 * math.pi * u / T)) / 2


def smear(j, s0, s1, kind="medium"):
    """Source frame j moved along its own flow from s0 to s1 of it (s = 1 is where it is one frame later), averaged
    over 24 evenly spaced steps; float32."""
    F = flow(j, kind)
    k = 24
    acc = np.zeros((H, W, 3), np.float32)
    for i in range(k):
        s = s0 + (s1 - s0) * i / (k - 1)
        acc += cv2.remap(G[j], XS - s * F[..., 0], YS - s * F[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
    return acc / k


def whip_frame(p, w):
    """The picture over the window p - w/2 .. p + w/2 (in source frames)."""
    if w < 2:
        j = int(round(p))
        return smear(j, p - j - w / 2, p - j + w / 2, "fine")
    lo_, hi_ = p - w / 2, p + w / 2
    acc = np.zeros((H, W, 3), np.float32)
    tot = 0.0
    for j in range(max(0, int(math.floor(lo_ + 0.5))), min(L - 1, int(math.floor(hi_ + 0.5))) + 1):
        lo, hi = max(lo_, j - 0.5), min(hi_, j + 0.5)  # frame j's share of the window
        if hi <= lo:
            continue
        acc += smear(j, lo - j, hi - j) * (hi - lo)
        tot += hi - lo
    return acc / tot


def u8(img):
    return np.clip(img + 0.5, 0, 255).astype(np.uint8)


def streaked(j, length):
    """Source frame j streaked along its own (fine) motion by `length` source frames, centred on it."""
    return u8(smear(j, -length / 2, length / 2, "fine")).tobytes()


ff = subprocess.Popen(
    ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", "24", "-i", "-",
     "-vf", VF_OUT, "-c:v", "libx264", "-preset", "slow", "-crf", "10", "-pix_fmt", "yuv420p", *TAGS,
     "-movflags", "+faststart", out],
    stdin=subprocess.PIPE,
)
plan = []
first_in = a + 1 - len(fade_in)  # the first frame streaked by fade_in
for j, f in enumerate(G[: a + 1]):
    ff.stdin.write(streaked(j, fade_in[j - first_in]) if j >= first_in else f.tobytes())
for u in range(1, n + 1):
    p, v = pos(u), speed(u)
    w = 1 + shutter * (v - 1)
    plan.append((round(p, 2), round(v, 2), round(w, 2)))
    ff.stdin.write(u8(whip_frame(p, w)).tobytes())
for i, f in enumerate(G[b:]):
    ff.stdin.write(streaked(b + i, fade_out[i]) if i < len(fade_out) else f.tobytes())
ff.stdin.close()
print(f"{a + 1 + n + L - b + 1} frames; whip (position, speed, window in source frames): {plan}"
      + (f"; frames {first_in}..{a} streaked by {fade_in}" if fade_in else "")
      + (f"; frames {b}..{b + len(fade_out) - 1} streaked by {fade_out}" if fade_out else ""), file=sys.stderr)
sys.exit(ff.wait())
