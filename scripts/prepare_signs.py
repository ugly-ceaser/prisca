"""Clean the clinic signs from NSL-212 and export them for the avatar.

Source: "Nigerian Sign Language 212 Landmark Benchmark" by Adeleke Adeniyan (CC0)
https://www.kaggle.com/datasets/adelekeadeniyan/nsl-212-benchmark-dataset

Usage:
  python scripts/prepare_signs.py <nsl_212_arrays.npz> <dataset_metadata.json> <output.json>

Output coordinates: origin at the middle of the shoulders, 1 unit = shoulder
width, x to the viewer's right, y up, z towards the viewer.
"""
import json
import sys

import numpy as np

SIGNS = [
    "sick", "fever", "headache", "stomach pain", "hurt", "dizzy", "vomit", "blood",
    "emergency", "help", "hospital", "nurse", "medicine", "injection", "drink", "food",
    "water", "yes", "no", "thank you", "good morning", "how are you", "name", "today",
    "yesterday", "tomorrow", "now", "toilet", "okay", "again",
]
# Used in this order to replace signs whose hand tracking is not good enough.
SPARES = ["call", "stop", "time", "bad", "fine", "hot", "cold", "mother", "baby",
          "breathe", "heart", "ambulance", "fall", "cut", "bye", "person", "family"]
FRAMES, POINTS = 48, 75
L_HAND, R_HAND = slice(33, 54), slice(54, 75)
SHOULDERS, HIPS, WRISTS = (11, 12), (23, 24), (15, 16)
BODY = {"nose": 0, "leftShoulder": 11, "rightShoulder": 12, "leftElbow": 13,
        "rightElbow": 14, "leftWrist": 15, "rightWrist": 16, "leftHip": 23, "rightHip": 24}
ASPECT = 16 / 9           # the clips were filmed in landscape
MAX_WRIST_GAP = 0.45     # a hand further than this from a wrist is not attached to it
MAX_FILL = 5             # longest run of lost frames that is interpolated
RAISED = 0.45            # a wrist this far above the hips is signing, not resting
MIN_RAISED = 8           # a sign needs at least this many raised frames
MIN_COVERAGE = 0.8       # share of raised frames that must have a tracked hand


def normalise(clip):
    out = clip.astype("f8").copy()
    # Landmarks are fractions of frame width/height: undo the stretching.
    out[..., 0] *= ASPECT
    out[..., 2] *= ASPECT  # MediaPipe scales z like x
    centre = np.median(out[:, SHOULDERS].mean(1), axis=0)
    scale = np.median(np.linalg.norm(out[:, 11, :2] - out[:, 12, :2], axis=1))
    out[:, :33] = (out[:, :33] - centre) / scale
    out[:, 33:, :2] = (out[:, 33:, :2] - centre[:2]) / scale
    out[:, 33:, 2] /= scale  # hand depth is relative to its own wrist
    out[..., 1:] *= -1
    return out


def attach_hands(clip, raw):
    """Give each wrist the detection that is really on it; drop the rest."""
    hands = np.full((2, FRAMES, 21, 3), np.nan)
    for t in range(FRAMES):
        found = []
        for part in (L_HAND, R_HAND):
            if np.abs(raw[t, part]).sum() < 1e-6:
                continue
            hand = clip[t, part]
            for side, wrist in enumerate(WRISTS):
                found.append((np.linalg.norm(hand[0, :2] - clip[t, wrist, :2]), side, part.start, hand))
        used_sides, used_parts = set(), set()
        for gap, side, part, hand in sorted(found, key=lambda f: f[0]):
            if gap < MAX_WRIST_GAP and side not in used_sides and part not in used_parts:
                hands[side, t] = hand
                used_sides.add(side)
                used_parts.add(part)
    # Frames blended with "no hand" have a shrunken hand: reject size outliers.
    for side in range(2):
        size = np.linalg.norm(hands[side, :, 9] - hands[side, :, 0], axis=-1)
        if np.isfinite(size).any():
            hands[side, size < 0.45 * np.nanmedian(size)] = np.nan
    return hands


def drop_blips(hand, shortest=3):
    ok = np.isfinite(hand[:, 0, 0])
    t = 0
    while t < FRAMES:
        end = t
        while end < FRAMES and ok[end]:
            end += 1
        if 0 < end - t < shortest:
            hand[t:end] = np.nan
        t = max(end, t + 1)


def fill_gaps(hand):
    seen = np.flatnonzero(np.isfinite(hand[:, 0, 0]))
    for a, b in zip(seen[:-1], seen[1:]):
        if 1 < b - a <= MAX_FILL + 1:
            for t in range(a + 1, b):
                w = (t - a) / (b - a)
                hand[t] = (1 - w) * hand[a] + w * hand[b]


def smooth(track):
    """Light 5-frame smoothing that never reads across missing frames."""
    out, weights = track.copy(), np.array([1, 4, 6, 4, 1], "f8")
    for t in range(len(track)):
        if np.isnan(track[t]).any():
            continue
        total, acc = 0.0, np.zeros_like(track[t])
        for offset, w in zip(range(-2, 3), weights):
            j = t + offset
            if 0 <= j < len(track) and not np.isnan(track[j]).any():
                acc += w * track[j]
                total += w
        out[t] = acc / total
    return out


def prepare(raw):
    clip = normalise(raw)
    hands = attach_hands(clip, raw)
    for hand in hands:
        drop_blips(hand)
        fill_gaps(hand)
    seen = np.isfinite(hands[:, :, 0, 0])
    hip = clip[:, HIPS, 1].mean()
    raised = np.stack([clip[:, w, 1] > hip + RAISED for w in WRISTS])
    # Judge each arm on its own, so one good hand cannot hide a lost one.
    lifted = raised.sum(1)
    main = int(lifted.argmax())
    coverage, review = [], False
    for i in range(2):
        if lifted[i] < MIN_RAISED:
            continue
        if i != main and not seen[i].any() and lifted[i] < lifted[main] / 2:
            # Looks like an idle arm held up briefly, but a fluent signer must
            # confirm that no second hand is missing from the sign.
            review = True
            continue
        coverage.append(float((seen[i] & raised[i]).sum() / lifted[i]))
    score = min(coverage, default=0.0)
    active = np.flatnonzero(seen.any(0))
    if not len(active):
        return None, 0.0
    start, end = max(active[0] - 2, 0), min(active[-1] + 2, FRAMES - 1)
    body = smooth(clip[:, list(BODY.values())])
    hands = np.stack([smooth(h) for h in hands])
    # The hand model places the wrist better than the body model does.
    for side, name in enumerate(("leftWrist", "rightWrist")):
        seen = np.isfinite(hands[side, :, 0, 0])
        body[seen, list(BODY).index(name), :2] = hands[side, seen, 0, :2]
    window = slice(start, end + 1)
    as_list = lambda a: [None if np.isnan(f).any() else np.round(f, 3).tolist() for f in a]
    sign = {"frames": int(end - start + 1), "body": as_list(body[window]),
            "leftHand": as_list(hands[0, window]), "rightHand": as_list(hands[1, window]),
            "checkSecondHand": review}
    return sign, score


def best_clip(data, label):
    """Use the original clip if it passes, otherwise the best training clip."""
    shape = (-1, FRAMES, POINTS, 3)
    original = data["X_test"][data["y_test"] == label].reshape(shape)
    sign, score = prepare(original[0])
    if score >= MIN_COVERAGE:
        return sign, score, "original"
    others = [prepare(c) for c in data["X_train"][data["y_train"] == label].reshape(shape)]
    other, other_score = max(others, key=lambda r: r[1])
    return (other, other_score, "training") if other_score > score else (sign, score, "original")


def main(arrays, metadata, output):
    with np.load(arrays, allow_pickle=False) as f:
        data = {key: f[key] for key in ("X_train", "y_train", "X_test", "y_test")}
    with open(metadata, encoding="utf-8") as f:
        index = {name: int(i) for i, name in json.load(f)["class_mapping"].items()}
    signs, rejected = {}, []
    for name in SIGNS + SPARES:
        if len(signs) == len(SIGNS):
            break
        sign, score, clip = best_clip(data, index[name])
        passed = score >= MIN_COVERAGE
        print(f"{name:13} {score:4.0%} {clip:9}"
              f"{' REJECTED' if not passed else ' check second hand' if sign['checkSecondHand'] else ''}")
        if passed:
            signs[name] = sign
        else:
            rejected.append(name)
    result = {
        "source": "Nigerian Sign Language 212 Landmark Benchmark, Adeleke Adeniyan, CC0",
        "sourceUrl": "https://www.kaggle.com/datasets/adelekeadeniyan/nsl-212-benchmark-dataset",
        "communityValidated": False,
        "bodyPoints": list(BODY), "signs": signs,
    }
    with open(output, "w", encoding="utf-8") as f:
        json.dump(result, f, separators=(",", ":"))
    print(f"\nexported {len(signs)} signs, rejected: {rejected or 'none'}")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
