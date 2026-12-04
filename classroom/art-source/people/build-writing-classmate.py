"""Build the static classroom GLB from the CC0 VRM listed in ASSETS.md.

Usage: python art-source/people/build-writing-classmate.py path/to/anime_girl.vrm
Requires NumPy and Pillow. Coordinates in metres, floor origin, facing -Z.
"""
import hashlib
import io
import json
import math
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

source = Path(sys.argv[1]).read_bytes()
if hashlib.sha256(source).hexdigest() != "6f7bd88c229e5eb5b4a789fb79bc8072d701cbe7a113f8cdc64c28e8032d7868":
    raise ValueError("Expected the CC0 VRoid base model identified in ASSETS.md")
json_end = 20 + struct.unpack_from("<I", source, 12)[0]
vrm = json.loads(source[20:json_end])
binary = memoryview(source)[json_end + 8:]


def view(i):
    item = vrm["bufferViews"][i]
    start = item.get("byteOffset", 0)
    return binary[start:start + item["byteLength"]]


def read(i):
    acc = vrm["accessors"][i]
    dtype = {5126: "<f4", 5123: "<u2", 5125: "<u4"}[acc["componentType"]]
    dims = {"VEC3": 3, "VEC2": 2, "SCALAR": 1}[acc["type"]]
    return np.frombuffer(view(acc["bufferView"]), dtype, acc["count"] * dims,
                         acc.get("byteOffset", 0)).reshape(-1, dims)


blob = bytearray()
doc = {"asset": {"version": "2.0", "generator": "Classroom writing classmate"},
       "buffers": [{}], "bufferViews": [], "accessors": [], "materials": [],
       "textures": [], "images": [], "meshes": [{"primitives": []}],
       "nodes": [{"mesh": 0, "name": "WritingClassmate"}], "scenes": [{"nodes": [0]}], "scene": 0}


def append(key, obj):
    doc[key].append(obj)
    return len(doc[key]) - 1


def block(data):
    at = len(blob)
    blob.extend(data)
    blob.extend(bytes(-len(blob) % 4))
    return append("bufferViews", {"buffer": 0, "byteOffset": at, "byteLength": len(data)})


def accessor(values, kind, component=5126, bounds=False):
    values = np.asarray(values, dtype="<f4" if component == 5126 else "<u2")
    item = {"bufferView": block(values.tobytes()), "type": kind, "count": len(values),
            "componentType": component}
    if bounds:
        item.update(min=values.min(axis=0).tolist(), max=values.max(axis=0).tolist())
    return append("accessors", item)


def primitive(points, normals, indices, material, uv=None):
    attrs = {"POSITION": accessor(points, "VEC3", bounds=True), "NORMAL": accessor(normals, "VEC3")}
    if uv is not None:
        attrs["TEXCOORD_0"] = accessor(uv, "VEC2")
    doc["meshes"][0]["primitives"].append({"attributes": attrs, "material": material,
                                           "indices": accessor(indices.ravel(), "SCALAR", 5123)})


def unit(v):
    return v / np.maximum(1e-10, np.linalg.norm(v, axis=-1, keepdims=True))


def smooth(points, faces):
    a, b, c = points[faces].transpose(1, 0, 2)
    cross = np.cross(b - a, c - a)
    normals = np.zeros_like(points)
    for col in faces.T:
        np.add.at(normals, col, cross)
    return unit(normals)


def import_head():
    # Angle around the nape rather than the head centre so the chin meets the collar.
    angle = math.radians(-24)
    tilt = np.array([[1, 0, 0], [0, math.cos(angle), -math.sin(angle)],
                     [0, math.sin(angle), math.cos(angle)]])
    for mesh_i in (0, 2):
        hair = mesh_i == 2
        by_material = {}
        for part in vrm["meshes"][mesh_i]["primitives"]:
            by_material.setdefault(part["material"], []).append(read(part["indices"]).ravel())
        attrs = part["attributes"]
        for mat_i, batches in by_material.items():
            used, local = np.unique(np.concatenate(batches), return_inverse=True)
            faces = local.reshape(-1, 3)
            points = read(attrs["POSITION"])[used].copy()
            if hair:
                # Shorten the long sections behind the ears into a layered bob.
                below = np.maximum(1.086 - points[:, 1], 0)
                points[:, 1] += .64 * below
                points[:, 0] *= 1 - np.minimum(.30, below * 1.5)
                points[:, 2] += .12 * below
            points = ((points - [0, 1.075, 0]) * 1.06) @ tilt.T + [0, 1.026, -.138]
            normals = unit(read(attrs["NORMAL"])[used] @ tilt.T)
            original = vrm["materials"][mat_i]
            pbr = original["pbrMetallicRoughness"]
            tex = vrm["textures"][pbr["baseColorTexture"]["index"]]
            img = Image.open(io.BytesIO(view(vrm["images"][tex["source"]]["bufferView"]))).convert("RGBA")
            img.thumbnail((256, 256) if hair else (512, 512), Image.Resampling.LANCZOS)
            if hair:
                shade = ImageOps.colorize(ImageOps.grayscale(img), "#302c32", "#665952")
                shade.putalpha(img.getchannel("A"))
                img = shade
            stream = io.BytesIO()
            img.save(stream, "PNG", optimize=True)
            image = append("images", {"mimeType": "image/png", "bufferView": block(stream.getvalue())})
            texture = append("textures", {"source": image})
            material = append("materials", {"name": original["name"], "doubleSided": original["doubleSided"],
                "alphaMode": "MASK" if original["alphaMode"] != "OPAQUE" else "OPAQUE", "alphaCutoff": .32,
                "emissiveTexture": {"index": texture}, "emissiveFactor": [.20,.17,.16],
                "pbrMetallicRoughness": {"baseColorTexture": {"index": texture},
                    "baseColorFactor": [1, 1, 1, 1] if hair else pbr["baseColorFactor"],
                    "metallicFactor": 0, "roughnessFactor": .85}})
            primitive(points, normals, faces, material, read(attrs["TEXCOORD_0"])[used])


# Smooth closed cross sections through each joint. Adjacent colour panels share normals.
pieces = {}


def tube(stations, paint, segments=36):
    rows = np.array(stations, dtype=float)
    centres = rows[:, :3]
    tangent = unit(np.gradient(centres, axis=0))
    axis_x = unit(np.array([1., 0, 0]) - tangent * tangent[:, [0]])
    axis_z = np.cross(axis_x, tangent)
    theta = np.arange(segments) * (2 * np.pi / segments)
    rings = (centres[:, None] + (rows[:, 3, None] * np.cos(theta))[:, :, None] * axis_x[:, None]
             + (rows[:, 4, None] * np.sin(theta))[:, :, None] * axis_z[:, None])
    points = np.vstack([rings.reshape(-1, 3), centres[[0, -1]]])
    faces, labels = [], []
    for j in range(len(rows)-1):
        for k in range(segments):
            a = j * segments + k
            b = j * segments + (k+1) % segments
            faces.extend([(a, a+segments, b), (b, a+segments, b+segments)])
            color = paint(j, theta[k]+np.pi/segments) if callable(paint) else paint
            labels.extend([color, color])
    for k in range(segments):
        end = (len(rows)-1)*segments
        b = (k+1) % segments
        faces.extend([(len(points)-2, k, b), (len(points)-1, end+b, end+k)])
        labels.extend([labels[k*2],labels[(len(rows)-2)*segments*2+k*2]])
    faces = np.array(faces)
    normals = smooth(points, faces)
    for label in set(labels):
        selected = faces[np.asarray(labels) == label]
        used, local = np.unique(selected, return_inverse=True)
        pieces.setdefault(label, []).append((points[used], normals[used], local.reshape(-1,3)))


def body():
    # Cinched waistband, bloused lower back, shoulder yoke and a fitted collar.
    tube([(0,.493,.034,.134,.095),(0,.527,.035,.147,.107),(0,.553,.031,.147,.106),
          (0,.577,.036,.166,.124),(0,.608,.021,.166,.123),(0,.650,.010,.156,.117),
          (0,.714,-.010,.157,.121),(0,.794,-.038,.175,.126),(0,.851,-.055,.186,.123),
          (0,.882,-.066,.191,.116),(0,.918,-.079,.176,.106),(0,.947,-.092,.123,.075),
          (0,.960,-.102,.055,.054)],
         lambda j,a: "rib" if j<2 else ("piping" if j==8 else "navy") if j>=8 or abs(math.cos(a))>.92 else "ivory")
    tube([(0,.938,-.10,.070,.062),(0,.959,-.103,.070,.061),(0,.983,-.11,.061,.055)],"rib")
    tube([(0,.95,-.103,.046,.046),(0,1.018,-.122,.047,.049),(0,1.065,-.143,.054,.05)],"skin")
    # Actual zipper on front centre.
    tube([(0,.542,-.075,.002,.002),(0,.651,-.11,.002,.002),(0,.795,-.169,.002,.002),
          (0,.881,-.188,.002,.002),(0,.943,-.173,.002,.002)],"zip",10)
    for s in (-1,1):
        def sleeve(j,a):
            stripe_angle = abs(math.cos(a) - .95*s)
            if j >= 8: return "rib"
            if stripe_angle < .038: return "piping"
            return "navy"
        # Left palm holds the page; right forearm points diagonally toward the pen.
        wx, wz = (-.135,-.387) if s==-1 else (.008,-.310)
        tube([(s*.148,.903,-.073,.060,.068),(s*.175,.882,-.080,.067,.074),
              (s*.200,.853,-.103,.065,.069),(s*.217,.820,-.141,.060,.063),
              (s*.230,.795,-.185,.055,.053),(s*.228,.793,-.208,.057,.049),
              (s*.190,.796,-.249,.052,.047),((wx+s*.20)*.5,.795,-.281,.046,.041),
              (wx+s*.026,.794,wz+.025,.041,.035),(wx,.79,wz,.034,.030)], sleeve,64)
        tube([(wx,.789,wz,.028,.021),(wx-s*.008,.781,wz-.029,.030,.018),
              (wx-s*.019,.778,wz-.058,.025,.013)],"skin")
        for f in range(4):
            fx=wx-s*.017+(f-1.5)*.011
            bend=.011 if s==1 else 0
            tube([(fx,.780+bend,wz-.049,.007,.009),(fx-s*.009,.775+bend,wz-.066,.006,.007),
                  (fx-s*.015,.770,wz-.081+bend+.002*abs(f-1),.004,.004)],"skin",12)
        tube([(wx-s*.023,.789,wz-.024,.009,.01),(wx-s*.037,.781,wz-.040,.008,.008),
              (wx-s*.039,.776,wz-.057,.005,.005)],"skin",14)
        # Relaxed knee below the metal book box, feet slightly staggered on the floor.
        foot_z=-.27 if s==1 else -.19
        tube([(s*.078,.538,.102,.073,.079),(s*.086,.527,.044,.086,.076),
              (s*.090,.514,-.039,.080,.065),(s*.095,.508,-.140,.074,.059),
              (s*.108,.502,-.235,.068,.059),(s*.115,.486,-.273,.065,.057),
              (s*.117,.439,-.282,.063,.059),(s*.115,.347,-.276,.060,.053),
              (s*.114,.203,foot_z,.048,.045),(s*.113,.136,foot_z,.047,.044),
              (s*.113,.108,foot_z,.039,.038)],
             lambda j,a: "piping" if abs(math.cos(a)-s*.98)<.018 else "pants")
        for sole in (True,False):
            h=.020 if sole else .055
            tube([(s*.113,h,foot_z+.042,.037,.014 if sole else .040),
                  (s*.113,h+.004,foot_z+.006,.046,.018 if sole else .052),
                  (s*.113,h,foot_z-.068,.049,.015 if sole else .040),
                  (s*.113,h,foot_z-.131,.042,.014 if sole else .028),
                  (s*.113,h,foot_z-.151,.023,.011 if sole else .019)],"sole" if sole else "shoe",24)
    tube([(-.052,.763,-.393,.001,.001),(-.026,.785,-.373,.0035,.0035),
          (.035,.862,-.327,.0035,.0035)],"ink",12)


import_head()
body()
palette = {"navy":"435775","ivory":"e4e2d8","piping":"d6d6cd","rib":"3b495d",
           "zip":"a5a6a1","skin":"eec0a7","pants":"384559","shoe":"bdbbb3",
           "sole":"e0dcca","ink":"383944"}
for label, parts in sorted(pieces.items()):
    rgb = np.frombuffer(bytes.fromhex(palette[label]), dtype=np.uint8) / 255
    linear = np.where(rgb<=.04045,rgb/12.92,((rgb+.055)/1.055)**2.4)
    mat = append("materials", {"name": label, "emissiveFactor": (.073*linear).tolist(), "pbrMetallicRoughness": {
        "baseColorFactor": [*linear.tolist(),1], "roughnessFactor": .90, "metallicFactor": 0}})
    offset, faces = 0, []
    for pts, normals, indices in parts:
        faces.append(indices+offset)
        offset += len(pts)
    primitive(np.vstack([p[0] for p in parts]), np.vstack([p[1] for p in parts]), np.vstack(faces), mat)

doc["buffers"][0]["byteLength"] = len(blob)
header = json.dumps(doc, separators=(",", ":")).encode()
header += b" " * (-len(header) % 4)
glb = struct.pack("<4sII", b"glTF", 2, len(header)+len(blob)+28)
glb += struct.pack("<I4s",len(header),b"JSON") + header + struct.pack("<I4s",len(blob),b"BIN\0") + blob
destination = Path(__file__).resolve().parents[2]/"src/assets/people/writing-classmate.glb"
destination.write_bytes(glb)
print(destination.name, len(glb), "bytes")
