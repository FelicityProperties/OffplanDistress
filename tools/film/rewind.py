"""Scene 4 from clean footage: the journey played back (scene 3, 2, 1 reversed, one whole frame at a time, at an even
apparent speed on a desktop screen and on a phone), scene 1's whip played back as a short swoop, then a dawn-to-dusk
dissolve on the aerial into the dusk keyframe.

  python3 -I tools/film/rewind.py <scene-3.mp4> <scene-2.mp4> <scene-1.mp4> <k5.png> <out.mp4> [rewind_frames=96] [total=121] [swoop=40,38,36,34,32,30,28]

Scene 4 (tools/film/manifest.json) was made with: tools/film/raw/scene-3.mp4 tools/film/raw/scene-2.mp4
tools/film/raw/scene-1.mp4 <k5> tools/film/raw/scene-4.mp4 96 121 40,38,36,34,32,30,28
Needs python3 with numpy and opencv-python (with DIS optical flow), and ffmpeg on the PATH.

Output: 1920x1080, 24 fps, `total` frames; frame 0 is scene 3's last frame (so the cut from scene 3 is seamless) and
the last three frames are exactly k5 (so the end poster is the approved keyframe). The rewind's `rewind_frames` frames
are whole source frames, never two blended and never the same one twice, picked like this:

- How far the picture moves from one frame to another is measured with optical flow, four ways: the mean and the
  median length of the flow over the whole frame (what a desktop screen shows, in pixels of a 1600-wide frame) and
  over the phone crop (x 656..1264, what a phone shows, in pixels of the crop shown about 724 wide). Every step the
  rewind could take (from a frame to any of the next 24, while the picture moves less than about 75 px on a desktop)
  is measured directly, frame to frame.
- The timing follows the phone crop's median. Held steady by it, the pace also stays even on a desktop (both were
  measured); held steady by the whole frame's mean, the phone's view slows down where the balcony doors pass close
  to the camera. The speed rises from 1.5 px a frame at the start, holds whatever steady speed fills the frames, takes
  the swoop as it comes, then eases from at most 10 px a frame down to 1.5 before the dissolve.
- `swoop` lists scene 1's frames that play its whip backwards, in order, as they are (blurred). Every second frame
  keeps the swoop short and its peak speed down. For scene 1 as made, 40 is the first frame of the blur's fade after
  the whip and 28 the whip's first frame, so the swoop sets in and ends on lightly blurred frames; the whole frames
  next to it come from scene 1's fades before and after the whip (its frames 43, 26 and 24 in the scene 4 as made),
  so the blur builds up into the swoop and dies away after it over a few frames.
- Of the whole frames, the rewind takes the ones nearest that timing, and every change of speed costs, in all four
  measures (relative to the slower step, and more at speed): one of more than 1.42 times at 8 px a frame or more
  reads as a change of gear and is all but ruled out, as is one of more than 1.7 times at any speed. The first and
  last steps move at most 3 px in every measure, so the rewind starts and stops without a jolt.
"""
import math
import subprocess
import sys

if len(sys.argv) < 6:
    sys.exit(__doc__ or "usage: python3 -I tools/film/rewind.py <scene-3.mp4> <scene-2.mp4> <scene-1.mp4> <k5.png> <out.mp4> [rewind_frames=96] [total=121] [swoop=40,38,36,34,32,30,28]")

import cv2
import numpy as np

s3, s2, s1, k5p, out = sys.argv[1:6]
R = int(sys.argv[6]) if len(sys.argv) > 6 else 96
N = int(sys.argv[7]) if len(sys.argv) > 7 else 121
SWOOP = [int(x) for x in (sys.argv[8] if len(sys.argv) > 8 else "40,38,36,34,32,30,28").split(",")]
W, H = 1920, 1080
X0, X1 = 656, 1264  # the phone crop: the middle of the frame, full height
# Flow lengths (full-size pixels) to pixels as shown: the whole frame on a 1600-wide desktop frame, the phone crop at
# about 724 wide (whole frame mean, whole frame median, phone crop mean, phone crop median).
UNIT = np.array([1600 / W, 1600 / W, 1.19, 1.19])


# Decoded and encoded with the BT.709 matrix, which the clips are tagged with, so the footage keeps its exact colours
# (OpenCV's decoder would shift them slightly), the keyframe is converted the same way, and the output is tagged like
# the generated clips.
VF_IN = f"scale={W}:{H}:in_color_matrix=bt709:in_range=tv:flags=lanczos+accurate_rnd+full_chroma_int"
VF_OUT = "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p"
TAGS = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"]


def frames(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vf", VF_IN, "-f", "rawvideo", "-pix_fmt", "bgr24", "-"],
                         check=True, stdout=subprocess.PIPE).stdout
    fs = list(np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3))
    if len(fs) < 2:
        sys.exit(f"{path}: {len(fs)} frames")
    return fs


# The journey backwards: scene 3 from its end, then scene 2 and scene 1 from their ends, each join skipping the frame
# that repeats the previous clip's first one.
F1 = frames(s1)
G = frames(s3)[::-1] + frames(s2)[::-1][1:] + F1[::-1][1:]
L = len(G) - 1  # last index (the aerial, scene 1's first frame); scene 1's frame k is G[L - k]
k5 = cv2.resize(cv2.imread(k5p), (W, H), interpolation=cv2.INTER_AREA)
SW = [L - k for k in SWOOP]  # the swoop's frames in G
if not (0 < SWOOP[-1] and SWOOP[0] < len(F1) - 1 and len(SW) > 1 and all(x < y for x, y in zip(SW, SW[1:]))):
    sys.exit(f"swoop: scene 1 frames from late to early, between 1 and {len(F1) - 2}")

# How far the picture moves: the optical flow, measured at half size.
dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
small = [cv2.cvtColor(cv2.resize(f, (W // 2, H // 2), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY) for f in G]


def motion(a, b):
    """How far the picture moves from G[a] to G[b], in full-size pixels: the whole frame's mean and median flow length,
    then the phone crop's."""
    m = np.hypot(*np.moveaxis(dis.calc(small[a], small[b], None), 2, 0)) * 2
    c = m[:, X0 // 2: X1 // 2]
    return np.array([m.mean(), np.median(m), c.mean(), np.median(c)])


# The picture's progress, frame by frame, measured over SPAN frames at a time and shared out: where the camera barely
# moves, the flow's noise (a pixel or so per frame, in every direction) adds up frame by frame but not across a span.
SPAN = 4
acc, cnt = np.zeros((L, 4)), np.zeros(L)
for w in range(L - SPAN + 1):
    acc[w: w + SPAN] += motion(w, w + SPAN) / SPAN
    cnt[w: w + SPAN] += 1
move = acc / cnt[:, None]
TIME = 3  # the measure the timing follows: the phone crop's median
C = np.concatenate([[0.0], np.cumsum(move[:, TIME] * UNIT[TIME])])  # progress by each source frame, px as shown

# The speed of every step the rewind could take (V[k, j]: from G[j] to G[j + k], px as shown, all four measures),
# measured frame to frame: a step's movement is not the sum of its single frames' (where the camera turns or the
# picture is blurred, those overshoot). Steps into or out of the middle of the swoop are never taken.
KMAX, REACH = 24, 90.0  # at most 24 frames, and 90 full-size pixels of the whole frame's mean movement
reach = np.concatenate([[0.0], np.cumsum(move[:, 0])])
b0, b1 = SW[0], SW[-1]
V = np.full((KMAX + 1, L + 1, 4), np.nan)
for j in range(L):
    for k in range(1, KMAX + 1):
        if j + k > L or (k > 1 and reach[j + k] - reach[j] > REACH):
            break
        if j + k <= b0 or j >= b1:
            V[k, j] = motion(j, j + k) * UNIT
VS = np.array([motion(x, y) * UNIT for x, y in zip(SW, SW[1:])])  # the swoop's own steps

# The speed wanted at each point of the journey (in the timing measure, by progress c): rising from V0 at A_IN (px a
# frame, per frame) to a steady speed, then after the swoop at most VCAP, falling to V1 at A_OUT.
V0, A_IN = 1.5, 2.2
V1, A_OUT, VCAP = 1.5, 0.5, 10.0
CL = C[L]
m = len(SW) - 1  # the swoop's steps


def v_pre(c, v):
    return np.minimum(v, np.sqrt(V0 ** 2 + 2 * A_IN * c))


def v_tail(c):
    return np.minimum(VCAP, np.sqrt(V1 ** 2 + 2 * A_OUT * np.maximum(CL - c, 0)))


def duration(v, c0, c1, n=6000):
    """How many frames it takes to get from progress c0 to c1 at speed v(c): the running total, and where."""
    cs = np.linspace(c0, c1, n + 1)
    mid = (cs[1:] + cs[:-1]) / 2
    return np.concatenate([[0], np.cumsum((cs[1:] - cs[:-1]) / v(mid))]), cs


# The steady speed: whatever makes the way to the swoop, the swoop and the way from it fill the rewind's frames.
n_tail = duration(v_tail, C[b1], CL)[0][-1]
lo, hi = 1.0, 300.0
for _ in range(60):
    vc = (lo + hi) / 2
    if duration(lambda c: v_pre(c, vc), 0, C[b0])[0][-1] + m + n_tail > R - 1:
        lo = vc
    else:
        hi = vc
tp, cp = duration(lambda c: v_pre(c, vc), 0, C[b0])
tt, ct = duration(v_tail, C[b1], CL)
when = np.full(L + 1, np.nan)  # the rewind frame by which each source frame should be reached
when[: b0 + 1] = np.interp(C[: b0 + 1], cp, tp)
when[b1:] = (R - 1) - (tt[-1] - np.interp(C[b1:], ct, tt))


def v_want(c):
    return np.where(c <= C[b0], v_pre(c, vc), v_tail(c))


WEIGHT = np.array([1.0, 0.5, 0.5, 1.0])  # how much each measure's changes of speed count (the means and the medians)


def change(a, b):
    """The cost of a step of speed b after one of speed a (all four measures, summed): the square of their log-ratio,
    counted from 3 px a frame up and in full from 8, plus 40 for a change of gear (over 1.42 times at 8 px a frame or
    more) and 40 for a jump (over 1.7 times at any speed)."""
    with np.errstate(divide="ignore", invalid="ignore"):
        r = np.abs(np.log(np.maximum(b, 1e-3) / np.maximum(a, 1e-3)))
        top = np.maximum(a, b)
        p = 10 * np.clip((top - 3) / 5, 0.05, 1) * r * r + 40 * ((top >= 8) & (r > math.log(1.42)))
        p = p + 40 * (r > math.log(1.7))
    return (p * WEIGHT).sum(-1)


def path(j0, j1, i0, n, before=None, after=None, first_max=None, last_max=None):
    """The best whole frames from G[j0] to G[j1] in exactly n steps, the first step leaving at rewind frame i0. Each
    frame costs the square of its distance from when it is wanted (in 2 frames), each step the square of the
    log-ratio of its speed to the speed wanted there, and each change of speed `change`; `before` and `after` are
    the speeds of the steps just before and after the path (a change from or to them counts 0.3), and the first and
    last steps can be held to at most first_max and last_max px a frame in every measure."""
    n_j = j1 - j0
    K = np.arange(1, KMAX + 1)
    cost = np.full((KMAX, n_j + 1), np.inf)  # cost[k - 1, jj]: a step of k from G[j0 + jj]
    v_out = np.full((KMAX, n_j + 1, 4), np.nan)  # its speeds
    for k in K:
        for jj in range(n_j + 1 - k):
            j = j0 + jj
            if not np.isnan(V[k, j, TIME]):
                cost[k - 1, jj] = math.log(V[k, j, TIME] / v_want((C[j] + C[j + k]) / 2)) ** 2
                v_out[k - 1, jj] = V[k, j]
    v_in = np.full((KMAX, n_j + 1, 4), np.nan)  # v_in[k - 1, jj]: the speeds of a step of k that ends at G[j0 + jj]
    for k in K:
        v_in[k - 1, k:] = v_out[k - 1, : n_j + 1 - k]
    P = change(v_in[None], v_out[:, None])  # [next step, previous step, jj]
    P[np.isnan(P)] = np.inf

    def late(i):  # how far each frame would be from when it is wanted, if it were rewind frame i
        return ((i - when[j0: j1 + 1]) / 2) ** 2

    first = cost[:, 0].copy()
    if before is not None:
        first += 0.3 * change(before[None, :], v_out[:, 0, :])
    if first_max is not None:
        first[~(np.nan_to_num(v_out[:, 0, :], nan=1e9) <= first_max).all(1)] = np.inf
    best = np.full((KMAX, n_j + 1), np.inf)  # best[k - 1, jj]: least cost with this frame at jj, reached by a step of k
    for k in K:
        if k <= n_j:
            best[k - 1, k] = first[k - 1] + late(i0 + 1)[k]
    back = [None]
    for s in range(2, n + 1):
        tot = best[None] + P
        arg = np.argmin(tot, axis=1)  # [next step, jj]: the best step into jj before it
        low = np.take_along_axis(tot, arg[:, None, :], axis=1)[:, 0, :]
        nxt = np.full((KMAX, n_j + 1), np.inf)
        bk = np.zeros((KMAX, n_j + 1), np.int16)
        t = late(i0 + s)
        for k in K:
            nxt[k - 1, k:] = low[k - 1, : n_j + 1 - k] + cost[k - 1, : n_j + 1 - k] + t[k:]
            bk[k - 1, k:] = arg[k - 1, : n_j + 1 - k]
        best = nxt
        back.append(bk)
    end = best[:, n_j].copy()
    v_last = np.array([V[k, j1 - k] if j1 - k >= j0 else np.full(4, np.nan) for k in K])
    if after is not None:
        end += 0.3 * np.nan_to_num(change(v_last, after[None, :]), nan=np.inf)
    if last_max is not None:
        end[~(np.nan_to_num(v_last, nan=1e9) <= last_max).all(1)] = np.inf
    k = int(np.argmin(end))
    if not np.isfinite(end[k]):
        return np.inf, None
    total = float(end[k])
    idx, jj = [j1], n_j
    for s in range(n - 1, 0, -1):
        k_prev = int(back[s][k, jj])
        jj -= k + 1
        idx.append(j0 + jj)
        k = k_prev
    idx.append(j0)
    return total, idx[::-1]


# The way to the swoop, the swoop, and the way from it, with the swoop starting at about the frame the timing says.
choice = (np.inf, None)
n_c = int(round(when[b0]))
for n0 in range(n_c - 3, n_c + 4):
    n1 = R - 1 - m - n0
    if n0 < 1 or n1 < 1:
        continue
    c0, p0 = path(0, b0, 0, n0, after=VS[0], first_max=3.0)
    c1, p1 = path(b1, L, n0 + m, n1, before=VS[-1], last_max=3.0)
    if c0 + c1 < choice[0]:
        choice = (c0 + c1, (n0, p0, p1))
if choice[1] is None:
    sys.exit("no path: too few or too many rewind frames for this footage")
n0, p0, p1 = choice[1]
idx = p0 + SW[1:-1] + p1
speed = np.array([VS[SW.index(a)] if a in SW and b in SW else V[b - a, a] for a, b in zip(idx, idx[1:])])
print(f"rewind frames (source index; scene 1 frame k is {L} - k): {idx}", file=sys.stderr)
print(f"steady speed {vc:.1f} px a frame (phone crop median); swoop at rewind frames {n0}..{n0 + m}", file=sys.stderr)
print("speed per step, desktop (whole frame mean, px of 1600):", " ".join(f"{x:.0f}" for x in speed[:, 0]),
      file=sys.stderr)
print("speed per step, phone (crop median, px of 724):", " ".join(f"{x:.0f}" for x in speed[:, TIME]), file=sys.stderr)

ff = subprocess.Popen(
    ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", "24", "-i", "-",
     "-vf", VF_OUT, "-c:v", "libx264", "-preset", "slow", "-crf", "10", "-pix_fmt", "yuv420p", *TAGS,
     "-movflags", "+faststart", out],
    stdin=subprocess.PIPE,
)
for j in idx:
    ff.stdin.write(G[j].tobytes())
# The dissolve: the aerial at dawn (the tower being built) into the same view at dusk (finished, lights on); the last
# three frames are the keyframe itself.
D = N - R
A = G[L].astype(np.float32)
B = k5.astype(np.float32)
for i in range(D):
    x = min(1.0, (i + 1) / (D - 2))
    a = x * x * (3 - 2 * x)
    f = np.clip(A * (1 - a) + B * a + 0.5, 0, 255).astype(np.uint8) if a < 1 else k5
    ff.stdin.write(f.tobytes())
ff.stdin.close()
sys.exit(ff.wait())
