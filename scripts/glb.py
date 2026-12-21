"""Just enough glTF binary reading and writing for build_signers.py."""
import json
import struct

import numpy as np

TYPES = {5121: "u1", 5123: "u2", 5125: "u4", 5126: "f4"}
CODES = {v: k for k, v in TYPES.items()}
SIZES = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
NAMES = {v: k for k, v in SIZES.items()}


def read(path):
    data = open(path, "rb").read()
    length = struct.unpack("<I", data[12:16])[0]
    doc, body = json.loads(data[20:20 + length]), data[28 + length:]

    def accessor(i):
        a = doc["accessors"][i]
        view = doc["bufferViews"][a["bufferView"]]
        size = SIZES[a["type"]]
        start = view.get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.frombuffer(body, TYPES[a["componentType"]], a["count"] * size, start).reshape(-1, size).copy()

    return doc, accessor


def write(path, doc, accessor, parts, materials):
    """Writes `parts` (dicts of mat, P, N, U, J, W, I) on the skeleton of `doc`."""
    doc = json.loads(json.dumps(doc))
    bind = accessor(doc["skins"][0]["inverseBindMatrices"])
    chunks, views, accessors, offset = [], [], [], 0

    def add(array, target=None, bounds=False, normalized=False):
        nonlocal offset
        raw = np.ascontiguousarray(array).tobytes()
        raw += b"\0" * (-len(raw) % 4)
        view = {"buffer": 0, "byteOffset": offset, "byteLength": len(raw)}
        if target:
            view["target"] = target
        views.append(view)
        chunks.append(raw)
        offset += len(raw)
        entry = {"bufferView": len(views) - 1, "componentType": CODES[array.dtype.str[1:]], "count": len(array),
                 "type": NAMES[1 if array.ndim == 1 else array.shape[1]]}
        if bounds:
            entry["min"], entry["max"] = array.min(0).tolist(), array.max(0).tolist()
        if normalized:
            entry["normalized"] = True
        accessors.append(entry)
        return len(accessors) - 1

    primitives = []
    for p in parts:
        weights = np.round(p["W"] * 255).astype(int)
        weights[np.arange(len(weights)), weights.argmax(1)] += 255 - weights.sum(1)
        primitives.append({
            "attributes": {
                "POSITION": add(p["P"].astype("f4"), 34962, bounds=True),
                "NORMAL": add(p["N"].astype("f4"), 34962),
                "TEXCOORD_0": add(p["U"].astype("f4"), 34962),
                "JOINTS_0": add(p["J"].astype("u1"), 34962),
                "WEIGHTS_0": add(weights.astype("u1"), 34962, normalized=True),
            },
            "indices": add(p["I"].ravel().astype("u2" if len(p["P"]) < 65535 else "u4"), 34963),
            "material": p["mat"], "mode": 4,
        })
    doc["skins"][0]["inverseBindMatrices"] = add(bind)
    doc.update(meshes=[{"primitives": primitives}], accessors=accessors, bufferViews=views,
               materials=[{"name": m, "pbrMetallicRoughness": {}} for m in materials], buffers=[{"byteLength": offset}])
    for key in ("textures", "images", "samplers"):
        doc.pop(key, None)
    head = json.dumps(doc, separators=(",", ":")).encode()
    head += b" " * (-len(head) % 4)
    body = b"".join(chunks)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(head) + len(body)))
        f.write(struct.pack("<I4s", len(head), b"JSON") + head + struct.pack("<I4s", len(body), b"BIN\0") + body)
