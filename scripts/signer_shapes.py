"""Geometry and painting helpers for build_signers.py."""
import numpy as np
from scipy import ndimage
from scipy.spatial import ConvexHull

SHOULDER, ELBOW, WRIST = (np.array(p) for p in ([17.2, 138, -6.1], [35.9, 121, -6.3], [52.4, 106.3, 3.1]))


def hexa(colour):
    return np.array([int(colour[i:i + 2], 16) for i in (0, 2, 4)], float)


def smooth(x, a, b):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def to_world(p):
    return np.c_[p[:, 0], p[:, 2], -p[:, 1]]


def to_mesh(p):
    return np.c_[p[:, 0], -p[:, 2], p[:, 1]]


def normals(points, faces):
    """Smooth normals, shared between vertices at the same place."""
    _, same = np.unique(np.round(points, 2), axis=0, return_inverse=True)
    same = same.ravel()
    a, b, c = (points[faces[:, i]] for i in range(3))
    face = np.cross(b - a, c - a)
    total = np.zeros((same.max() + 1, 3))
    for i in range(3):
        np.add.at(total, same[faces[:, i]], face)
    n = total[same]
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)


def subdivide(mesh, faces, chosen):
    """Splits the chosen triangles in four so sleeves can puff smoothly."""
    edges = np.sort(np.concatenate([faces[chosen][:, [0, 1]], faces[chosen][:, [1, 2]], faces[chosen][:, [2, 0]]]), 1)
    unique, index = np.unique(edges, axis=0, return_inverse=True)
    first = len(mesh["P"])
    mid = {k: (mesh[k][unique[:, 0]] + mesh[k][unique[:, 1]]) / 2 for k in ("P", "N", "U")}
    blend = np.zeros((len(unique), 80))
    for end in (0, 1):
        for k in range(4):
            np.add.at(blend, (np.arange(len(unique)), mesh["J"][unique[:, end], k]), mesh["W"][unique[:, end], k] / 2)
    joints = np.argsort(-blend, 1)[:, :4]
    weights = np.take_along_axis(blend, joints, 1)
    mid.update(J=joints, W=weights / weights.sum(1, keepdims=True))
    out = {k: np.concatenate([mesh[k], mid[k]]) for k in mesh}
    ab, bc, ca = (first + index.ravel()).reshape(3, -1)
    a, b, c = faces[chosen].T
    new = np.concatenate([np.c_[a, ab, ca], np.c_[ab, b, bc], np.c_[ca, bc, c], np.c_[ab, bc, ca]])
    return out, np.concatenate([faces[~chosen], new])


def rasterise(uv, values, faces, size):
    """Paints per-vertex values into texture space. Returns the image and where it has data."""
    out, seen = np.zeros((size, size, values.shape[1]), "f4"), np.zeros((size, size), bool)
    px = np.c_[uv[:, 0], 1 - uv[:, 1]] * size - .5
    for f in faces:
        p = px[f]
        lo = np.clip(np.floor(p.min(0)).astype(int) - 1, 0, size)
        hi = np.clip(np.ceil(p.max(0)).astype(int) + 2, 0, size)
        d = (p[1, 0] - p[0, 0]) * (p[2, 1] - p[0, 1]) - (p[2, 0] - p[0, 0]) * (p[1, 1] - p[0, 1])
        if abs(d) < 1e-6 or (hi <= lo).any():
            continue
        x, y = np.meshgrid(np.arange(lo[0], hi[0]), np.arange(lo[1], hi[1]))
        b = ((x - p[0, 0]) * (p[2, 1] - p[0, 1]) - (p[2, 0] - p[0, 0]) * (y - p[0, 1])) / d
        c = ((p[1, 0] - p[0, 0]) * (y - p[0, 1]) - (x - p[0, 0]) * (p[1, 1] - p[0, 1])) / d
        a = 1 - b - c
        hit = np.minimum(np.minimum(a, b), c) > -.02
        out[y[hit], x[hit]] = np.stack([a, b, c], -1)[hit] @ values[f]
        seen[y[hit], x[hit]] = True
    return out, seen


def spread(image, seen):
    """Extends colours past the edge of each texture island so seams don't show."""
    index = ndimage.distance_transform_edt(~seen, return_distances=False, return_indices=True)
    return image[tuple(index)]


def line_distance(points, line):
    best = np.full(points.shape[:-1], 1e9)
    for a, b in zip(line[:-1], line[1:]):
        t = np.clip(((points - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)[..., None]
        best = np.minimum(best, np.linalg.norm(points - a - t * (b - a), axis=-1))
    return best


def inside(points, polygon):
    x, y = points[..., 0], points[..., 1]
    hit = np.zeros(x.shape, bool)
    for a, b in zip(polygon, np.roll(polygon, -1, 0)):
        if a[1] != b[1]:
            hit ^= ((a[1] > y) != (b[1] > y)) & (x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0])
    return hit


def ankara(s, t):
    """A geometric diamond print. s and t are centimetres."""
    cream, black, rust = hexa("e4c791"), hexa("1c1411"), hexa("9c3b24")
    s, t = np.asarray(s, float), np.asarray(t, float)
    d = np.abs((s / 4.4) % 1 - .5) + np.abs((t / 5.6) % 1 - .5)
    out = np.empty(d.shape + (3,))
    out[:] = black
    for low, high, colour in ((0, .1, cream), (.1, .2, rust), (.3, .42, cream), (.52, .66, rust), (.66, .76, cream), (.88, 1.1, cream)):
        out[(d >= low) & (d < high)] = colour
    return out


def arm_place(points):
    """Distance along the arm (0 shoulder, 1 elbow, 2 wrist) and the nearest point on its axis."""
    mirror = np.where(points[:, :1] < 0, [[-1, 1, 1]], [[1, 1, 1]])
    p = points * mirror
    upper, lower = ELBOW - SHOULDER, WRIST - ELBOW
    t1, t2 = ((p - SHOULDER) @ upper) / (upper @ upper), ((p - ELBOW) @ lower) / (lower @ lower)
    mix = smooth(t1 - 1 + t2, -.15, .15)[:, None]
    axis = (SHOULDER + t1[:, None] * upper) * (1 - mix) + (ELBOW + t2[:, None] * lower) * mix
    return np.where(t2 > 0, 1 + t2, np.minimum(t1, 1)), axis * mirror


def ring(points, angles):
    """Outline of a slice of the body: radius at each angle (0 = front, 90 = viewer's right)."""
    hull = points[ConvexHull(points).vertices]
    out = np.zeros(len(angles))
    d = np.stack([np.sin(angles), np.cos(angles)], 1)
    for a, b in zip(hull, np.roll(hull, -1, 0)):
        e = b - a
        # Where the ray r*d meets the edge a + k*e.
        det = d[:, 0] * e[1] - d[:, 1] * e[0]
        det = np.where(np.abs(det) < 1e-9, 1e-9, det)
        r = (a[0] * e[1] - a[1] * e[0]) / det
        k = (a[0] * d[:, 1] - a[1] * d[:, 0]) / det
        out = np.where((k >= -1e-6) & (k <= 1 + 1e-6) & (r > 0), np.maximum(out, r), out)
    return out


def ray_lengths(centre, rays, points, faces, longest, default):
    """Furthest hit of each ray on the mesh."""
    a, b, c = (points[faces[:, i]] - centre for i in range(3))
    e1, e2 = b - a, c - a
    out = np.full(len(rays), float(default))
    q = np.cross(-a, e1)
    for i, ray in enumerate(rays):
        h = np.cross(ray, e2)
        det = (e1 * h).sum(1)
        det = np.where(np.abs(det) < 1e-9, 1e-9, det)
        u, v, r = (-a * h).sum(1) / det, (q @ ray) / det, (e2 * q).sum(1) / det
        hit = (u >= 0) & (v >= 0) & (u + v <= 1) & (r > 4) & (r < longest)
        if hit.any():
            out[i] = r[hit].max()
    return out


def grid_faces(rows, columns):
    i = np.arange(rows * columns).reshape(rows, columns)
    a, b, c, d = i[:-1, :-1].ravel(), i[:-1, 1:].ravel(), i[1:, :-1].ravel(), i[1:, 1:].ravel()
    return np.concatenate([np.c_[a, c, b], np.c_[b, c, d]])


def part(material, points, faces, uv, joint):
    """A piece of mesh. `joint` is one bone, or (joints, weights) per vertex."""
    if isinstance(joint, tuple):
        joints, weights = joint
    else:
        joints, weights = np.zeros((len(points), 4), int), np.zeros((len(points), 4))
        joints[:, 0], weights[:, 0] = joint, 1
    return dict(mat=material, P=points, N=normals(points, faces), U=uv, J=joints, W=weights, I=faces)


def outward(points, faces, centre):
    """Makes every face look away from `centre`."""
    a, b, c = (points[faces[:, i]] for i in range(3))
    if (np.cross(b - a, c - a) * ((a + b + c) / 3 - centre)).sum() < 0:
        return faces[:, ::-1]
    return faces


def tube(path, radius, sides=8, closed=False):
    path = np.asarray(path, float)
    ahead = np.roll(path, -1, 0) - np.roll(path, 1, 0)
    if not closed:
        ahead[0], ahead[-1] = path[1] - path[0], path[-1] - path[-2]
    ahead /= np.linalg.norm(ahead, axis=1, keepdims=True)
    # A fixed reference keeps the tube from twisting: the axis the path uses least.
    reference = np.eye(3)[np.abs(ahead).max(0).argmin()]
    u = np.cross(ahead, reference)
    u /= np.maximum(np.linalg.norm(u, axis=1, keepdims=True), 1e-6)
    v = np.cross(ahead, u)
    angle = np.linspace(0, 2 * np.pi, sides + 1)
    points = path[:, None] + radius * (np.cos(angle)[None, :, None] * u[:, None] + np.sin(angle)[None, :, None] * v[:, None])
    if closed:
        points = np.concatenate([points, points[:1]])
    rows = len(points)
    points = points.reshape(-1, 3)
    faces = grid_faces(rows, sides + 1)
    a, b, c = (points[faces[0, i]] for i in range(3))
    if np.cross(b - a, c - a) @ (a - path[0]) < 0:
        faces = faces[:, ::-1]
    return points, faces


def ball(centre, radius, squash=(1, 1, 1)):
    a, b = np.meshgrid(np.linspace(0, 2 * np.pi, 13), np.linspace(0, np.pi, 8))
    p = np.stack([np.cos(a) * np.sin(b), np.cos(b), np.sin(a) * np.sin(b)], -1).reshape(-1, 3) * radius * np.array(squash) + centre
    return p, outward(p, grid_faces(8, 13), np.asarray(centre))
