"""无损裁剪 Blender 导出的静态 GLB；不改原始 .blend/GLB，不需要重新烘焙。"""
import argparse
import base64
import copy
import hashlib
import json
from pathlib import Path
import struct

BASE = Path(__file__).resolve().parents[2] / "public/models/room-pilot/v1"
OUT = BASE / "assembly"
GROUPS = {
    "floor": (), "walls": ("room_root", "work_area_cyan_fixture", "east_wall_magenta_fixture"),
    "living": ("rug_root", "sofa_root", "coffee_table_root", "article_terminal_root"),
    "desk": ("desk_root", "monitor_group_root"),
    "server": ("server_rack_root",), "library": ("bookshelf_root", "bookshelf_cyan_fixture"),
    "sleep": ("bed_root", "nightstand_root", "wardrobe_root"),
    "details": ("chair_root", "keyboard_root", "desk_mug_root", "bookshelf_plant_root", "wall_art_root"),
}


def read_glb(raw):
    magic, version, size, n, kind = struct.unpack_from("<4s4I", raw)
    assert (magic, version, size, kind) == (b"glTF", 2, len(raw), 0x4E4F534A)
    j = json.loads(raw[20:20+n])
    length, kind = struct.unpack_from("<II", raw, 20+n)
    assert kind == 0x004E4942 and len(raw) == 28+n+length
    return j, raw[28+n:]


def pad(b, ch=b"\x00"):
    return b + ch * (-len(b) % 4)


def encode_glb(g, data):
    doc = pad(json.dumps(g, ensure_ascii=False, separators=(",", ":")).encode(), b" ")
    data = pad(data)
    return (struct.pack("<4s4I", b"glTF", 2, 28+len(doc)+len(data), len(doc), 0x4E4F534A)
            + doc + struct.pack("<II", len(data), 0x004E4942) + data)


def digest(data):
    return "sha256-" + base64.b64encode(hashlib.sha256(data).digest()).decode()


def generate(base=BASE, out=OUT):
    out.mkdir(parents=True, exist_ok=True)
    raw = (base / "room.glb").read_bytes()
    v1 = json.loads((base / "manifest.json").read_text())
    assert v1["model"]["integrity"] == digest(raw), "请先重新生成原版光照清单"
    g, binary = read_glb(raw)
    assert len(g["scenes"]) == len(g["buffers"]) == 1
    assert set(g) <= set("asset extensionsUsed scene scenes nodes materials meshes textures images accessors bufferViews samplers buffers".split())
    assert set(g.get("extensionsUsed", [])) <= {"KHR_materials_emissive_strength"}
    nodes = g["nodes"]
    roots = g["scenes"][0]["nodes"]
    ids = {nodes[i]["name"]: i for i in roots}
    assert set(ids) == {name for names in GROUPS.values() for name in names}, "未分配的新根节点"
    room_id = ids["room_root"]
    floor_children = [i for i in nodes[room_id]["children"] if nodes[i]["name"].startswith("floor_")]
    assert floor_children
    assets, image_files = {}, {}
    def emit(filename, data):
        (out / filename).write_bytes(data)
        return dict(file=filename, bytes=len(data), integrity=digest(data))
    for i, img in enumerate(g["images"]):
        view = g["bufferViews"][img["bufferView"]]
        data = binary[view.get("byteOffset", 0):][:view["byteLength"]]
        ext = {"image/png": "png", "image/jpeg": "jpg"}[img["mimeType"]]
        filename = f'{img["name"]}-{hashlib.sha256(data).hexdigest()[:10]}.{ext}'
        assets[filename] = emit(filename, data)
        image_files[i] = filename
    parts = []
    for name, names in GROUPS.items():
        doc = {"asset": g["asset"], "scene": 0, "extensionsUsed": g["extensionsUsed"]}
        by_kind, chunk, image_refs = {}, bytearray(), []
        def take(kind, i):
            mapping = by_kind.setdefault(kind, {})
            if i in mapping:
                return mapping[i]
            dest = doc.setdefault(kind, [])
            index = mapping[i] = len(dest)
            value = copy.deepcopy(g[kind][i])
            dest.append(value)
            if kind == "nodes":
                children = value.get("children", [])
                if i == room_id:
                    if name == "floor":
                        children = floor_children
                    else:
                        children = [c for c in children if c not in floor_children]
                        value["name"] = "assembly_shell_anchor"  # 保留原父变换，不重复逻辑 room_root
                if children:
                    value["children"] = [take("nodes", c) for c in children]
                if "mesh" in value:
                    value["mesh"] = take("meshes", value["mesh"])
            elif kind == "meshes":
                for p in value["primitives"]:
                    assert set(p) <= {"attributes", "indices", "material", "mode"}
                    p["attributes"] = {k: take("accessors", a) for k, a in p["attributes"].items()}
                    for k, child in [("indices", "accessors"), ("material", "materials")]:
                        if k in p:
                            p[k] = take(child, p[k])
            elif kind == "accessors":
                assert "sparse" not in value
                value["bufferView"] = take("bufferViews", value["bufferView"])
            elif kind == "bufferViews":
                assert value["buffer"] == 0 and "extensions" not in value
                start = value.get("byteOffset", 0)
                value["byteOffset"] = len(chunk)
                chunk.extend(pad(binary[start:start+value["byteLength"]]))
            elif kind == "materials":
                def walk(v):
                    if isinstance(v, dict):
                        for k, part in v.items():
                            if k.endswith("Texture") and isinstance(part, dict) and "index" in part:
                                part["index"] = take("textures", part["index"])
                            else:
                                walk(part)
                    elif isinstance(v, list):
                        for x in v:
                            walk(x)
                walk(value)
            elif kind == "textures":
                value["source"] = take("images", value["source"])
                if "sampler" in value:
                    value["sampler"] = take("samplers", value["sampler"])
            elif kind == "images":
                value.pop("bufferView")
                value["uri"] = image_files[i]
                image_refs.append(value["uri"])
            return index
        group_roots = [room_id] if name == "floor" else [ids[n] for n in names]
        doc["scenes"] = [{"name": "assembly_"+name, "nodes": [take("nodes", n) for n in group_roots]}]
        doc["buffers"] = [{"byteLength": len(chunk)}]
        data = encode_glb(doc, bytes(chunk))
        parts.append(dict(id=name, **emit(name+".glb", data), images=image_refs))
    manifest = dict(sourceIntegrity=digest(raw), parts=parts, images=assets)
    (out/"manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False)+"\n")
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory', type=Path, default=BASE)
    args = parser.parse_args()
    result = generate(args.directory, args.directory / 'assembly')
    for p in result["parts"]:
        print(p["id"], p["bytes"], "+", ", ".join(p["images"]))
