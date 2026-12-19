"""Scene 4 from clean footage: the journey played back (scene 3, 2, 1 reversed, one sharp frame at a time, at an even
apparent speed), then a dawn-to-dusk dissolve on the aerial into the dusk keyframe.

  python3 -I tools/film/rewind.py <scene-3.mp4> <scene-2.mp4> <scene-1.mp4> <k5.png> <out.mp4> [rewind_frames=96] [total=121] [whip=lo-hi:frames] [change=2]

Scene 4 (tools/film/manifest.json) was made with: tools/film/raw/scene-3.mp4 tools/film/raw/scene-2.mp4
tools/film/raw/scene-1.mp4 <k5> tools/film/raw/scene-4.mp4 96 121 28-39:5 2
Needs python3 with numpy and opencv-python (with DIS optical flow), and ffmpeg on the PATH.

Output: 1920x1080, 24 fps, `total` frames; frame 0 is scene 3's last frame (so the cut from scene 3 is seamless) and
the last frames are exactly k5 (so the end poster is the approved keyframe). The rewind picks its frames by how far the
picture has moved (the mean optical flow), not by frame number, so it does not hesitate where each clip's camera starts
and stops (the joins), and among whole frames it picks the ones that keep the speed on screen steadiest (`change`
weighs a change of speed against drifting from the ideal timing). Scene 1's whip (its frames lo..hi, already
motion-blurred) goes by in about `frames` frames.
"""
import subprocess
import sys

import cv2
import numpy as np

s3, s2, s1, k5p, out = sys.argv[1:6]
R = int(sys.argv[6]) if len(sys.argv) > 6 else 96
N = int(sys.argv[7]) if len(sys.argv) > 7 else 121
whip = None
if len(sys.argv) > 8:
    span, _, kf = sys.argv[8].partition(":")
    lo, _, hi = span.partition("-")
    whip = (int(lo), int(hi), float(kf or 5))
W, H = 1920, 1080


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

# How far the picture moves from each frame to the next: the mean length of the optical flow, at half size.
dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
small = [cv2.cvtColor(cv2.resize(f, (W // 2, H // 2), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY) for f in G]


def motion(a, b):
    return float(np.mean(np.hypot(*np.moveaxis(dis.calc(small[a], small[b], None), 2, 0)))) * 2


# The steps that touch the whip's blurred frames are not measured (blur fools the flow): they share one cost, set below.
in_whip = np.zeros(L, bool)
if whip:
    lo, hi, _ = whip
    in_whip[max(0, L - hi - 1): L - lo + 1] = True
# Measured over SPAN frames at a time and shared out: where the camera barely moves, the flow's noise (a pixel or so
# per frame, in every direction) adds up frame by frame but not across a span, so frame-by-frame sums make the slow
# parts (the clips' ends, at the joins) look faster than they are, and the rewind would slow down there.
SPAN = 4
step = np.array([motion(j, j + 1) for j in range(L)])
acc, cnt = np.zeros(L), np.zeros(L)
for w in range(L - SPAN + 1):
    if not in_whip[w: w + SPAN].any():
        acc[w: w + SPAN] += motion(w, w + SPAN) / SPAN
        cnt[w: w + SPAN] += 1
move = np.where(cnt > 0, acc / np.maximum(cnt, 1), step)


def ease(x):
    s = x * x * x * (x * (x * 6 - 15) + 10)  # smootherstep
    return 0.35 * x + 0.65 * s


CHANGE = float(sys.argv[9]) if len(sys.argv) > 9 else 2.0


def whole(T, C, kmax=40):
    """Whole frames, from 0 to L and never the same one twice, for a rewind whose picture should have moved T[i] (in
    pixels, C[j] being how far it has moved by source frame j) by its frame i. What the eye follows is the speed, the
    picture's movement from one frame to the next: steps of 1, 2, 1, 2 source frames read as a judder, 1, 1, 1, 2, 2, 2
    as a change of speed. So a frame costs its distance from T[i] squared, in frames' worth of movement at that point,
    and a change of speed between two frames costs CHANGE times its size relative to the slower one."""
    n = len(T)
    T = np.asarray(T, float)
    u = np.maximum(np.gradient(T), 1e-3)  # the ideal speed at each frame
    K = np.arange(1, kmax + 1)
    v_in = np.full((kmax, L + 1), np.nan)  # v_in[k - 1, j]: the speed of a step of k frames that ends at j
    v_out = np.full((kmax, L + 1), np.nan)  # v_out[k - 1, j]: the speed of a step of k frames that starts at j
    for k in K:
        v_in[k - 1, k:] = C[k:] - C[:-k]
        v_out[k - 1, : L + 1 - k] = C[k:] - C[: L + 1 - k]
    with np.errstate(invalid="ignore"):
        a, b = v_out[:, None, :], v_in[None, :, :]
        P = CHANGE * np.abs(a - b) / np.maximum(np.minimum(a, b), 0.5)  # [next step, previous step, j]
    P[np.isnan(P)] = np.inf
    err = ((C[None, :] - T[:, None]) / u[:, None]) ** 2
    best = np.full((kmax, L + 1), np.inf)  # best[k - 1, j]: least cost with this frame at j, reached by a step of k
    best[:, 0] = 0.0  # frame 0 is G[0], whatever "step" led there (so the first real step pays no change)
    back = np.zeros((n, kmax, L + 1), np.int16)
    for i in range(1, n):
        tot = np.broadcast_to(best[None], P.shape) if i == 1 else best[None] + P
        arg = np.argmin(tot, axis=1)  # [next step, j]: the best step into j before it
        low = np.take_along_axis(tot, arg[:, None, :], axis=1)[:, 0, :]
        nxt = np.full((kmax, L + 1), np.inf)
        for k in K:
            nxt[k - 1, k:] = low[k - 1, : L + 1 - k] + err[i, k:]
            back[i, k - 1, k:] = arg[k - 1, : L + 1 - k]
        best = nxt
    k = int(np.argmin(best[:, L]))
    if not np.isfinite(best[k, L]):
        sys.exit("no path to the last frame")
    idx, j = [L], L
    for i in range(n - 1, 0, -1):
        k_prev = int(back[i, k, j])
        j -= k + 1
        idx.append(j)
        k = k_prev
    return np.array(idx[::-1])


def timeline(c):
    """The source frame for each frame of the rewind, with each whip step costing c (in pixels of movement)."""
    C = np.concatenate([[0.0], np.cumsum(np.where(in_whip, c, move))])
    return whole(np.array([ease(i / (R - 1)) for i in range(R)]) * C[-1], C)


# The whip's cost: whatever gives it about the asked number of frames of the rewind.
c = float(np.median(move))
if whip:
    want = whip[2]
    lo_c, hi_c = 0.0, float(move.sum())
    for _ in range(24):
        c = (lo_c + hi_c) / 2
        tl = timeline(c)
        got = int(np.sum((tl >= L - whip[1]) & (tl <= L - whip[0])))
        if got < want:
            lo_c = c
        else:
            hi_c = c
idx = timeline(c)
print(f"rewind frames (source index; scene 1 frame k is {L} - k): {idx.tolist()}", file=sys.stderr)
print(f"movement per step, px: median {np.median(move):.1f}, whip step cost {c:.1f}", file=sys.stderr)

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
