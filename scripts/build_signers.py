"""Dresses the base 3D signer in four outfits.

The base is Business_Female_01 from the Microsoft Rocketbox library (MIT), already
shrunk for the web, in assets/signer-base. Run: python scripts/build_signers.py
Needs numpy, scipy and Pillow. Units are centimetres: x to the viewer's right, y up,
z towards the viewer. Her hair is made in the browser: see src/lib/signer-hair.ts.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.interpolate import RBFInterpolator
from scipy.spatial import cKDTree

sys.path.insert(0, str(Path(__file__).parent))
import glb  # noqa: E402
from signer_shapes import (  # noqa: E402
    ELBOW, WRIST, ankara, arm_place, ball, grid_faces, hexa, inside, line_distance, normals, outward, part, rasterise,
    ray_lengths, ring, smooth, spread, subdivide, to_mesh, to_world, tube)

ROOT = Path(__file__).parent.parent
BASE, OUT = ROOT / "assets/signer-base", ROOT / "public/avatar"
MATERIALS = ["body", "head", "lashes", "extra", "gold", "wrap"]
BODY, HEAD, LASHES, EXTRA, GOLD, WRAP = range(6)
JACKET, LEGS, CUFF, HAND = 1, 2, 3, 4
SIZE = 2048
ANGLES = np.linspace(-np.pi, np.pi, 97)  # around the waist; 0 is the front
WAIST, BELT = 106.0, 107.6
# Lapel edges on the viewer's left, traced from the front (mirror x for the right).
LAPEL_OUTER = np.array([[-8.2, 147.5], [-10.8, 142.6], [-10.8, 140.6], [-9.2, 133.6], [-7, 126.2], [-4.6, 119.8], [-2.4, 115], [0, 112.4]])
LAPEL_INNER = np.array([[-6.1, 150], [-6.1, 145], [-5.2, 137], [-3.3, 126], [-1.6, 119], [0, 113]])

# sleeve: (place along the arm, width). 0 shoulder, 1 elbow, 2 wrist.
# wrap: back edge, front edge and side reach in degrees, then thickness.
LOOKS = {
    "emerald": dict(top="0f403b", legs="0f403b", inner="14110f", neck=("scoop", 133), tone=(.83, .72, .64), shape="jumpsuit",
                    cuff="button", rough=.72, belt="0f403b", buckle=True, piping="d9a441", wrap=(-72, 60, 100, .7), lip="3f1a26",
                    sleeve=[(.04, 1), (.22, 1.2), (.5, 1.05), (1, 1), (1.5, 1.1), (1.8, 1.14), (1.9, .92), (2.2, .9)]),
    "blue": dict(top="141f80", legs="b9ad94", inner="141f80", neck=("vee", 121), tone=(.80, .70, .64), shape="blouse",
                 cuff="button", rough=.56, belt="b0a388", buckle=True, wrap=(20, 55, 98, .55), lip="3f1a26",
                 sleeve=[(0, 1), (.3, 1.04), (1, 1.14), (1.45, 1.36), (1.75, 1.4), (1.88, .95), (2.2, .86)]),
    "coral": dict(top="b03a2a", legs="b03a2a", inner="b03a2a", neck=("vee", 120), tone=(.68, .60, .56), shape="dress",
                  cuff="skin", rough=.75, belt="b03a2a", buckle=False, wrap=(24, 33, 96, .5), lip="4a1520",
                  sleeve=[(.04, 1), (.22, 1.16), (.6, 1.16), (1, 1.22), (1.2, 1.3), (1.32, 1.02), (1.46, .98), (1.48, .64), (1.8, .6), (2.02, .62), (2.2, .8)]),
    "mustard": dict(top="a8700f", legs="2f3035", inner="dcdad8", neck=("scoop", 134), tone=(.76, .65, .58), shape="blazer",
                    cuff="cloth", rough=.8, belt=None, buckle=False, wrap=(24, 31, 96, .45), lip="2e1418",
                    sleeve=[(0, 1), (2.2, 1)]),
}


def picture(name, size=None, mode="RGB"):
    image = Image.open(BASE / name).convert(mode)
    return np.asarray(image.resize((size, size)) if size else image).astype(float)


def save(array, path, size=None, quality=82):
    image = Image.fromarray(np.clip(array, 0, 255).astype("u1")).convert("RGB")
    (image.resize((size, size)) if size else image).save(path, quality=quality, method=6)


def sample(image, uv):
    s = image.shape[0]
    return image[np.clip(((1 - uv[:, 1]) * s).astype(int), 0, s - 1), np.clip((uv[:, 0] * s).astype(int), 0, s - 1)]


class Base:
    def __init__(self):
        self.doc, self.accessor = glb.read(BASE / "signer.glb")
        primitives = self.doc["meshes"][0]["primitives"]
        where = primitives[0]["attributes"]
        get = lambda k: self.accessor(where[k])
        self.mesh = dict(P=to_world(get("POSITION")).astype(float), N=to_world(get("NORMAL")).astype(float),
                         U=get("TEXCOORD_0").astype(float), J=get("JOINTS_0").astype(int), W=get("WEIGHTS_0").astype(float))
        faces = {m: [] for m in range(3)}
        for p in primitives:
            faces[p["material"]].append(self.accessor(p["indices"]).reshape(-1, 3).astype(int))
        self.faces = {m: np.concatenate(f) for m, f in faces.items()}
        self.joint = {self.doc["nodes"][i]["name"]: k for k, i in enumerate(self.doc["skins"][0]["joints"])}
        self.body, self.head = picture("body-color.webp"), picture("head-color.webp")
        self.bumps = picture("body-normal.webp", SIZE)
        self.rough = picture("body-roughness.webp", SIZE, "L")

        # Sort the body's triangles into garments, by texture area and place.
        uv, at = self.mesh["U"][self.faces[BODY]].mean(1), self.mesh["P"][self.faces[BODY]].mean(1)
        side, height = np.abs(at[:, 0]), at[:, 1]
        white = sample(self.body, uv).min(1) > 110
        edge = (uv[:, 0] < .31) | (uv[:, 0] > .69)
        self.shirt, self.cuff = white & (side < 20), white & (side > 35) & (uv[:, 1] < .74)
        self.hand = (uv[:, 1] > .72) & edge & (side > 40)
        self.legs = edge & (uv[:, 1] < .49) & (side < 22) & (height < 112) & ~white
        arms = (uv[:, 1] > .5) & (uv[:, 1] < .73) & ((uv[:, 0] < .39) | (uv[:, 0] > .61)) & (side > 13)
        self.sleeve = (arms & ~self.hand) | self.cuff
        self.skirt = ~(self.legs | self.shirt | self.sleeve | self.hand) & (height < WAIST) & (side < 24)

        torso = self.mesh["P"][np.unique(self.faces[BODY][~self.sleeve & ~self.hand])]
        self.torso = torso[np.abs(torso[:, 0]) < 21]
        self.middle = self.outline(self.torso, 110, 118, 1.5) + .3
        self.trousers = self.mesh["P"][np.unique(self.faces[BODY][self.legs])]

        # For every texture pixel: where it sits on her body, and which garment it is.
        kinds = np.full(len(uv), JACKET)
        kinds[self.legs], kinds[self.cuff], kinds[self.hand], kinds[self.shirt] = LEGS, CUFF, HAND, 0
        self.place, self.label = np.zeros((SIZE, SIZE, 3), "f4"), np.zeros((SIZE, SIZE), int)
        for k in (JACKET, LEGS, CUFF, HAND):
            image, seen = rasterise(self.mesh["U"], self.mesh["P"], self.faces[BODY][kinds == k], SIZE)
            self.place[seen], self.label[seen] = image[seen], k

    def outline(self, points, low, high, blur):
        """Her outline between two heights, as a radius for each of ANGLES."""
        slab = points[(points[:, 1] > low) & (points[:, 1] < high) & (np.abs(points[:, 0]) < 21)]
        r = ndimage.gaussian_filter1d(ring(slab[:, [0, 2]], ANGLES)[:-1], blur, mode="wrap")
        return np.r_[r, r[0]]


def skin_colour(look, base):
    """The skin at the base of her neck, so the chest matches it."""
    at, uv = (base.mesh[k][base.faces[HEAD]].mean(1) for k in "PU")
    low = (at[:, 1] < 143) & (at[:, 2] > -3)
    return np.median(sample(base.head, uv[low]), axis=0) * np.array(look["tone"])


def clothes(look, base):
    keep = ~base.shirt
    if look["shape"] != "blazer":
        keep &= ~base.skirt
    at = base.mesh["P"][base.faces[BODY]].mean(1)
    if look["shape"] != "blazer":  # a smooth waistband or a skirt replaces these
        keep &= ~(base.legs & (at[:, 1] > (0 if look["shape"] == "dress" else 96)))
    fine = base.sleeve | ((at[:, 1] > 118) & (np.abs(at[:, 0]) > 9) & ~base.hand & ~base.legs)
    mesh, faces = subdivide(base.mesh, base.faces[BODY][keep], fine[keep])
    t, axis = arm_place(mesh["P"])
    arms = [base.joint[f"Bip01_{s}_{b}"] for s in "LR" for b in ("UpperArm", "Forearm")]
    strength = np.clip((np.isin(mesh["J"], arms) * mesh["W"]).sum(1) * 1.2, 0, 1) * smooth(np.abs(mesh["P"][:, 0]), 14, 19)
    width = np.interp(t, *np.array(look["sleeve"]).T)
    points = axis + (mesh["P"] - axis) * (1 + (width - 1) * strength)[:, None]
    if look["belt"]:  # tuck the bottom of the top into the belt
        torso = np.zeros(len(points), bool)
        torso[faces[(points[faces][:, :, 1].max(1) > WAIST)].ravel()] = True
        torso &= (np.abs(points[:, 0]) < 24) & (points[:, 1] < WAIST + 3) & ~np.isin(mesh["J"][:, 0], arms)
        snug = np.interp(np.arctan2(points[:, 0], points[:, 2]), ANGLES, base.middle) - .35
        wide = np.hypot(points[:, 0], points[:, 2])
        shrink = np.where(torso, np.minimum(1, snug / np.maximum(wide, 1e-6)), 1)
        points[:, [0, 2]] *= shrink[:, None]
        points[torso, 1] = np.maximum(points[torso, 1], WAIST - 1)
    moved = np.linalg.norm(points - mesh["P"], axis=1) > .02
    mesh["P"] = points
    mesh["N"] = np.where(moved[:, None], normals(points, faces), mesh["N"])
    return dict(mat=BODY, I=faces, **mesh)


def head(base):
    """Her head, with the old bob tucked in so the new hair can sit over it."""
    mesh = {k: v.copy() for k, v in base.mesh.items()}
    p = mesh["P"]
    dark = sample(base.head, mesh["U"]).max(1) < 75
    hair = dark & (p[:, 1] < 164) & (p[:, 1] > 147) & ((p[:, 2] < -1) | (np.abs(p[:, 0]) > 7.6))
    tuck = 1 - .34 * smooth(164 - p[:, 1], 0, 10)[hair]
    p[hair, 0] *= tuck
    p[hair, 2] = -5 + (p[hair, 2] + 5) * tuck
    cards = base.faces[LASHES]
    middle = p[cards].mean(1)
    lashes = cards[(middle[:, 1] < 162.6) & (middle[:, 2] > 2.5) & (np.abs(middle[:, 0]) < 5.3)]
    return [dict(mat=HEAD, I=base.faces[HEAD], **mesh), dict(mat=LASHES, I=lashes, **mesh)]


def chest(look, base, extra):
    """The neck, chest and top that show inside the neckline."""
    p, f = base.mesh["P"], base.faces
    under = p[np.unique(f[BODY][base.shirt])]
    under = under[(under[:, 1] < 139) & (under[:, 1] > 104) & (under[:, 2] > -4)]
    neck = p[np.unique(f[HEAD])]
    neck = neck[(neck[:, 1] < 148.5) & (neck[:, 1] > 135) & (neck[:, 2] > -6)]
    coat = p[np.unique(f[BODY][~(base.shirt | base.sleeve | base.legs | base.hand)])]
    coat = coat[(np.abs(coat[:, 0]) < 14) & (coat[:, 1] > 106) & (coat[:, 1] < 147) & (coat[:, 2] > -2)] - [0, 0, 1.3]
    known = np.concatenate([under - [0, 0, .25], neck - [0, 0, .12], coat])
    fit = RBFInterpolator(known[:, :2], known[:, 2], smoothing=6, neighbors=60)
    x, y = (g.ravel() for g in np.meshgrid(np.linspace(-9.5, 9.5, 27), np.linspace(149, 108, 40)))
    # Her own neck comes down to a point here: sit just behind it.
    behind = .45 * smooth((y - 134.5) * .5 + .6 - np.abs(x), -.3, 1.2) * smooth(y, 134, 136)
    points = np.c_[x, y, fit(np.c_[x, y]) - behind]
    faces = outward(points, grid_faces(40, 27), np.array([0, 128, -20.]))
    # Stay under the jacket.
    middle = points[faces].mean(1)
    wide = np.interp(middle[:, 1], LAPEL_INNER[::-1, 1], -LAPEL_INNER[::-1, 0]) + np.interp(middle[:, 1], [138, 146], [2.2, .3])
    faces = faces[np.abs(middle[:, 0]) < wide]
    uv = np.c_[(x + 9.5) / 19 * .24 + .005, 1 - (.1 + (149 - y) / 41 * .89)]
    worn = np.concatenate([under, coat])
    source = cKDTree(p).query(worn[cKDTree(worn).query(points)[1]])[1]

    px, py = np.meshgrid((np.arange(512) / 2048 - .005) / .24 * 19 - 9.5, 149 - (np.arange(1024) / 1024 - .1) / .89 * 41)
    kind, height = look["neck"]
    edge = height + (.03 * px ** 2 if kind == "scoop" else 1.5 * np.abs(px - .4))
    cloth = smooth(edge - py, -.08, .08)[..., None]
    fabric = hexa(look["inner"]) * (1 - .18 * np.exp(-((py - edge + .5) / .12) ** 2))[..., None]
    skin = skin_colour(look, base) * (1 - .22 * np.exp(-np.maximum(py - edge, 0) / .5))[..., None]
    low = np.arange(1024) > 94  # the belt is painted above this row
    extra[low, :512] = (skin * (1 - cloth) + fabric * cloth)[low]
    return [part(EXTRA, points, faces, uv, (base.mesh["J"][source], base.mesh["W"][source]))]


def waist(look, base, extra):
    if not look["belt"]:
        return []
    parts, spine = [], base.joint["Bip01_Spine"]
    angles, middle = ANGLES, base.middle

    def around(radius, y):
        return np.stack([np.sin(angles) * radius, np.full(len(angles), y), np.cos(angles) * radius], 1)

    def lathe(rings, v, u0, u1):
        points = np.concatenate(rings)
        size = np.abs(angles)  # the front gets most of the texture
        u = np.where(size < 1.75, size / 1.75 * .43, .43 + (size - 1.75) / (np.pi - 1.75) * .07) * np.sign(angles) + .5
        faces = outward(points, grid_faces(len(rings), len(angles)), np.array([0, points[:, 1].mean(), 0]))
        uv = np.c_[np.tile(u0 + u * (u1 - u0), len(rings)), np.repeat(v, len(angles))]
        parts.append(part(EXTRA, points, faces, uv, spine))

    def gold(points, faces):
        parts.append(part(GOLD, points, faces, np.zeros((len(points), 2)), spine))

    dress = look["shape"] == "dress"
    tall = 3.3 if dress else 2.9
    profile = [(-tall, -.5), (-tall, .32), (.25 - tall, .5), (tall - .25, .5), (tall, .32), (tall, -.5)]
    lathe([around(middle + r, BELT + y) for y, r in profile], 1 - np.interp([y for y, _ in profile], [-tall, tall], [.085, .01]), .01, .24)
    rows, columns = np.arange(94)[:, None], np.arange(512)[None]
    stitch = 1 - .28 * ((np.abs(rows / 1024 - .02) < .0012) | (np.abs(rows / 1024 - .075) < .0012))
    folds = 1 + .16 * np.sin(rows / 5.5 + columns / 120)  # a wrapped sash, not a belt
    extra[:94, :512] = hexa(look["belt"]) * np.broadcast_to(folds if dress else stitch, (94, 512))[..., None]
    if look["buckle"]:
        z, w, h = middle[48] + .65, 2.0, 2.5
        frame = np.array([[-w, -h], [0, -h], [w, -h], [w, 0], [w, h], [0, h], [-w, h], [-w, 0]])
        gold(*tube(np.c_[frame, np.full(8, z)] + [0, BELT, 0], .28, 6, closed=True))
        gold(*tube([[-w, BELT, z + .15], [w * .9, BELT, z + .15]], .18, 6))
    if not dress:  # the top of the trousers, from the belt down to the hips
        hips = base.outline(base.trousers, 89, 97, 1.5)
        levels = np.linspace(WAIST, 91, 12)
        lathe([around((middle - .1) * (1 - k) + (hips + .1 - .7 * smooth(94.5 - y, 0, 3)) * k, y) for y in levels for k in [smooth(WAIST - y, -1, 11)]],
              1 - np.linspace(.2, .9, 12), .3, .95)
        extra[:, 600:] = hexa(look["legs"])
        seam = np.abs(np.arange(2048) / 2048 - .625) < .0012
        extra[:, seam] *= .8
        return parts

    # A wrap skirt: folds fan out from the knot, and the printed edge sweeps down.
    knot, floor = .5, 44
    hips = base.outline(base.trousers, 84, 97, 2.5) + .2
    levels = np.linspace(WAIST, floor, 34)
    rings = []
    for y in levels:
        mix = smooth(WAIST - y, 0, 15)
        r = middle * (1 - mix) + hips * (mix - .07 * smooth(WAIST - y, 15, 60))
        sideways = (angles - knot) * 16
        away = np.hypot(sideways, y - WAIST)
        fold = np.sin(np.arctan2(y - WAIST, sideways) * 15) * .42 * smooth(away, 2, 10) * (1 - smooth(away, 14, 44))
        rings.append(around(r + fold * (np.abs(angles) < 1.9), y))
    lathe(rings, 1 - np.linspace(.01, .99, len(levels)), .26, .995)
    u = (np.arange(520, 2048) / 2048 - .26) / .735 - .5
    size = np.abs(u)
    angle = np.where(size < .43, size / .43 * 1.75, 1.75 + (size - .43) / .07 * (np.pi - 1.75)) * np.sign(u)
    a, y = np.meshgrid(angle, WAIST - (np.arange(1024) / 1024 - .01) / .98 * (WAIST - floor))
    edge = .48 - .42 * smooth(WAIST - y, 0, 62)
    width = .09 + .14 * smooth(WAIST - y, 0, 50)
    on = smooth(width - np.abs(a - edge + width), -.006, .006)[..., None]
    extra[:, 520:] = hexa(look["legs"]) * (1 - on) + ankara((a - edge + width) * 18 + 2.2, y) * on

    r = np.interp(knot, angles, middle) + 1
    tie = np.array([np.sin(knot) * r, BELT, np.cos(knot) * r])
    points, faces = ball(tie, 1.9, (1, 1.15, .75))
    parts.append(part(EXTRA, points, faces, np.full((len(points), 2), [.12, .955]), spine))
    for lean, length, turn in ((-1, 20, .1), (2.4, 25, .35)):
        s = np.linspace(0, 1, 12)
        drop = tie + np.c_[lean * s * 1.6, -s * length, .5 + 1.1 * np.sin(s * 2) + 1.3 * s]
        across = np.array([np.cos(turn), 0, -np.sin(turn)]) * (.9 + 1.4 * s)[:, None]
        strip = np.stack([drop - across, drop + [0, 0, .5], drop + across], 1).reshape(-1, 3)
        faces = outward(strip, grid_faces(12, 3), tie + [0, -10, -20.])
        uv = np.c_[np.tile([.05, .1, .2], 12), np.full(36, .955)]
        parts += [part(EXTRA, strip, faces, uv, spine), part(EXTRA, strip, faces[:, ::-1], uv, spine)]
    return parts


def wrap(look, base):
    """A headband or headwrap shaped to her head."""
    back, front, reach, lift = look["wrap"]
    centre = np.array([0, 163.5, -4.5])
    rows, columns = max(8, abs(front - back) // 4), 45
    tilt, side = np.meshgrid(np.radians(np.linspace(back, front, rows)), np.radians(np.linspace(-reach, reach, columns)), indexing="ij")
    tilt = tilt * np.where(tilt > 0, 1 - .45 * smooth(np.abs(side), .7, 1.75), 1 - .75 * smooth(np.abs(side), .9, 1.75))
    rays = np.stack([np.cos(tilt) * np.sin(side), np.cos(tilt) * np.cos(side), np.sin(tilt)], -1).reshape(-1, 3)
    radius = ray_lengths(centre, rays, base.mesh["P"], base.faces[HEAD], 18, 10).reshape(rows, columns)
    radius = ndimage.gaussian_filter(ndimage.maximum_filter(radius, 3), 1) + lift
    if rows > 14:  # the folds of a wrapped scarf
        radius += .16 * np.sin(tilt * 13 + np.abs(side) * 2.2) + .06 * np.sin(tilt * 29 - side * 2)
    radius[[0, -1]] -= lift + .5  # turn the edges in
    points = centre + rays * radius.reshape(-1, 1)
    return [part(WRAP, points, outward(points, grid_faces(rows, columns), centre), np.zeros((len(points), 2)), base.joint["Bip01_Head"])]


def jewellery(look, base):
    parts = []
    skin = base.mesh["P"][np.unique(base.faces[HEAD])]
    neck, ear = base.joint["Bip01_Neck"], base.joint["Bip01_Head"]

    def add(material, shape, joint):
        parts.append(part(material, *shape, np.zeros((len(shape[0]), 2)), joint))

    s = np.linspace(-1, 1, 41)
    chain = np.c_[s * 6.6, 137.6 + 8.6 * np.abs(s) ** 1.9]
    near = cKDTree(skin[:, :2]).query(chain, k=6)[1]
    z = ndimage.gaussian_filter1d(skin[near][..., 2].max(1), 3) + .28
    add(GOLD, tube(np.c_[chain, z], .085, 5), neck)
    angle = np.radians(np.linspace(-42, 42, 9))
    top = np.array([0, 137.5, z[20] + .12])
    for size, depth, material in ((1.75, 0, GOLD), (1.45, .07, WRAP)):  # a black fan pendant with a gold edge
        fan = np.vstack([top + [0, -.08, depth], top + np.c_[np.sin(angle) * size, -np.cos(angle) * size, np.full(9, depth)]])
        faces = np.array([[0, i, i + 1] for i in range(1, 9)])
        add(material, (fan, outward(fan, faces, top - [0, .5, 5])), neck)
    for side in (-1, 1):
        lobe = skin[(skin[:, 0] * side > 6.6) & (np.abs(skin[:, 1] - 157) < 1.2) & (skin[:, 2] > -4)]
        spot = lobe[np.argmin(lobe[:, 1])] if len(lobe) else np.array([7.4 * side, 156.6, -2])
        add(GOLD, ball(spot + [.25 * side, -.1, .25], .42), ear)
    along = (WRIST - ELBOW) / np.linalg.norm(WRIST - ELBOW)
    u = np.cross(along, [0, 0, 1.])
    u /= np.linalg.norm(u)
    v, turn = np.cross(along, u), np.linspace(0, 2 * np.pi, 25)[:-1, None]
    bare = look["cuff"] == "skin"
    joint = base.joint["Bip01_L_Forearm" if bare else "Bip01_L_Hand"]
    for shift in (-.25, .25):
        centre = WRIST + along * ((-2.0 if bare else 1.2) + shift)
        add(GOLD, tube(centre + 3 * (np.cos(turn) * u + np.sin(turn) * v), .24, 6, closed=True), joint)
    return parts


def paint_body(look, base, folder):
    """Recolours the clothes and skin, keeping the fabric's folds."""
    place, label = base.place, base.label
    grey = base.body.mean(2)
    fold = np.ones((SIZE, SIZE))
    for k in (JACKET, LEGS):
        # Compare each thread with its surroundings: keeps creases, drops old shadows.
        here = (label == k).astype(float)
        around = ndimage.gaussian_filter(grey * here, 45) / np.maximum(ndimage.gaussian_filter(here, 45), 1e-3)
        crease = ndimage.gaussian_filter(grey, 1.2) / np.maximum(around, 1)
        fold[label == k] = (np.clip(crease, .7, 1.3) ** .4)[label == k]
    button = np.hypot(place[..., 0], place[..., 1] - 112)
    fold[(button < 2.2) & (label == JACKET)] = 1
    top, skin = hexa(look["top"]), skin_colour(look, base)
    colour, rough = base.body * look["tone"], base.rough.copy()
    jacket, cuff = label == JACKET, label == CUFF
    colour[jacket] = (top * fold[..., None])[jacket]
    colour[label == LEGS] = (hexa(look["legs"]) * fold[..., None])[label == LEGS]
    rough[jacket], rough[label == LEGS] = look["rough"] * 255, 205
    flat = place[..., :2]
    front = jacket & (place[..., 2] > -6) & (np.abs(place[..., 0]) < 12)
    t = arm_place(place.reshape(-1, 3))[0].reshape(SIZE, SIZE)
    arm = jacket & (np.abs(place[..., 0]) > 30)
    if look["cuff"] == "skin":
        bare = (arm & (t > 1.46)) | cuff
        colour[bare], rough[bare] = skin * .92, 150
        band = arm & (t > 1.3) & (t <= 1.46)
        colour[band] = ankara(t * 24, np.arctan2(place[..., 2], place[..., 1] - 115) * 5)[band]
    else:
        colour[cuff], rough[cuff] = top * .94, look["rough"] * 255
    if look["cuff"] == "button":
        for side in (-1, 1):
            for spot in ([51.2 * side, 110.2, 5.6], [49.7 * side, 111.6, 4.7]):
                d = np.where(cuff, np.linalg.norm(place - spot, axis=-1), 99)
                colour[d < d.min() + .5] = hexa("d9a441")
    if look.get("piping"):
        for mirror in (1, -1):
            colour[front & (line_distance(flat, LAPEL_OUTER * [mirror, 1]) < .2)] = hexa(look["piping"])
    if look["shape"] == "dress":
        collar = jacket & (place[..., 1] > 142.4) & (place[..., 0] < 0) & (place[..., 0] > -10.8)
        on = (front & inside(flat, np.concatenate([LAPEL_OUTER, LAPEL_INNER[::-1]]))) | collar
        colour[on] = ankara(flat @ np.array([.89, .45]), flat @ np.array([.45, -.89]))[on]
    if look["shape"] == "blazer":
        colour[front & (button < .85)] = hexa("2a1c14")
    save(spread(colour, label > 0), folder / "body-color.webp")
    # Smooth away the old shirt button, and the lapels where there shouldn't be any.
    soft = (jacket & (button < 1.6) & (place[..., 2] > 0)).astype(float)
    if look["shape"] in ("blouse", "dress"):
        for mirror in (1, -1) if look["shape"] == "blouse" else (-1,):
            near = front & (line_distance(flat, LAPEL_OUTER * [mirror, 1]) < 1.3)
            soft[near] = 1
    soft = ndimage.gaussian_filter(soft, 3)[..., None]
    save(base.bumps * (1 - soft) + np.array([128, 128, 255]) * soft, folder / "body-normal.webp", 1024, 86)
    save(spread(rough, label > 0), folder / "body-roughness.webp", 1024, 75)


def paint_head(look, base, folder):
    face = base.head
    white = np.array([.82, .80, .80])  # eyes look natural, not glowing
    v, u = np.mgrid[0:SIZE, 0:SIZE] / SIZE
    inner = (v > .65) & (u < .34)  # eyeballs and mouth are painted in this corner
    lips = smooth(face[..., 0] / np.maximum(face[..., 1], 1), 1.52, 1.78) * (np.abs(u - .5) < .062) * (np.abs(v - .405) < .03)
    lips = ndimage.gaussian_filter(lips, 2)[..., None] * .85
    shade = np.clip(face.mean(2, keepdims=True) / 130, .6, 1.8)
    toned = face * look["tone"] * (1 - lips) + hexa(look["lip"]) * shade * lips
    save(np.where(inner[..., None], face * white, toned), folder / "head-color.webp")


def build(name, look, base):
    folder = OUT / name
    folder.mkdir(parents=True, exist_ok=True)
    extra = np.zeros((1024, 2048, 3)) + hexa(look["top"])
    parts = [clothes(look, base), *head(base), *chest(look, base, extra), *waist(look, base, extra), *wrap(look, base), *jewellery(look, base)]
    for p in parts:  # drop vertices that no triangle uses
        used, index = np.unique(p["I"], return_inverse=True)
        p.update({k: p[k][used] for k in "PNUJW"}, I=index.reshape(-1, 3))
        p["P"], p["N"] = to_mesh(p["P"]), to_mesh(p["N"])
    glb.write(folder / "signer.glb", base.doc, base.accessor, parts, MATERIALS)
    paint_body(look, base, folder)
    paint_head(look, base, folder)
    save(extra, folder / "extra-color.webp", quality=84)
    print(name, sum(len(p["I"]) for p in parts), "triangles", sum(f.stat().st_size for f in folder.iterdir()) // 1024, "KB")


if __name__ == "__main__":
    signer = Base()
    for chosen in sys.argv[1:] or LOOKS:
        build(chosen, LOOKS[chosen], signer)
    # Shared by every look.
    for shared in ("head-normal.webp", "head-roughness.webp"):
        (OUT / shared).write_bytes((BASE / shared).read_bytes())
    lashes = Image.open(BASE / "hair.webp").resize((512, 512), Image.LANCZOS)
    lashes.save(OUT / "lashes.webp", quality=80, method=6, exact=True)
