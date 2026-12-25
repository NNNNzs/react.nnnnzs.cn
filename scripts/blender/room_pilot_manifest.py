"""从候选 GLB 的实际属性生成首页绑定清单。依赖 Python 3 与 NumPy。"""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import struct

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--directory', type=Path, default=ROOT / 'public/models/room-pilot/v1')
parser.add_argument('--blend', type=Path, default=ROOT / 'assets/blender/room-pilot-lighting.blend')
args = parser.parse_args()


def glb(path):
    raw = path.read_bytes()
    size = struct.unpack_from('<I', raw, 12)[0]
    return json.loads(raw[20:20+size]), raw[28+size:]


def read(index):
    a = model['accessors'][index]
    view = model['bufferViews'][a['bufferView']]
    offset = view.get('byteOffset', 0) + a.get('byteOffset', 0)
    dtype = {5126: '<f4', 5125: '<u4', 5123: '<u2', 5121: 'u1'}[a['componentType']]
    return np.ndarray((a['count'], {'VEC2': 2, 'SCALAR': 1}[a['type']]), dtype=dtype,
                      buffer=binary, offset=offset)


def asset(name):
    data = (args.directory / name).read_bytes()
    digest = base64.b64encode(hashlib.sha256(data).digest()).decode()
    info = dict(file=name, bytes=len(data), integrity='sha256-' + digest)
    if name.endswith('.png'):
        info['size'] = struct.unpack_from('>II', data, 16)
    return info


def hierarchy(document):
    nodes = document['nodes']
    parents = {index: n['name'] for n in nodes for index in n.get('children', [])}
    states = {}
    for i, node in enumerate(nodes):
        name = node['name']
        if name in states:
            raise ValueError(f'重复节点 {name}')
        states[name] = (parents.get(i), node.get('translation'), node.get('rotation'), node.get('scale'))
    return states


def coverage(triangles):
    # 光照图像素中心的覆盖次数，边上的点不计入重复。
    pixels = np.zeros((2048, 2048), dtype=np.uint16)
    for tri in triangles.astype(np.float64) * 2048:
        (x0, y0), (x1, y1), (x2, y2) = tri
        left, top = np.floor(tri.min(axis=0)).astype(int)
        right, bottom = np.ceil(tri.max(axis=0)).astype(int)
        x = np.arange(left, right)[None, :] + .5
        y = np.arange(top, bottom)[:, None] + .5
        a = (x-x0)*(y1-y0)-(y-y0)*(x1-x0)
        b = (x-x1)*(y2-y1)-(y-y1)*(x2-x1)
        c = (x-x2)*(y0-y2)-(y-y2)*(x0-x2)
        pixels[top:bottom, left:right] += ((a > 0) & (b > 0) & (c > 0)) | ((a < 0) & (b < 0) & (c < 0))
    return dict(coveredPixels=int(np.count_nonzero(pixels)), overlappingPixels=int((pixels > 1).sum()))


model, binary = glb(args.directory / 'room.glb')
original, _ = glb(ROOT / 'public/models/cyberpunk-homepage-room.glb')
before, after = hierarchy(original), hierarchy(model)
protected = [n for n in before if n.endswith(('_screen', '_root')) or
             n.startswith(('book_unit_', 'server_drawer_', 'server_led_'))]
# 三联屏已调整为向椅子环抱的 22° 曲面弧形，仅锁定父节点与缩放，允许位移和偏航角更新。
curved_screens = {'monitor_left_screen', 'monitor_center_screen', 'monitor_right_screen'}
for name in protected:
    if name in curved_screens:
        cur = after.get(name)
        if not cur or before[name][0] != cur[0] or before[name][3] != cur[3]:
            raise ValueError(f'交互节点层级或缩放变更 {name}')
        continue
    if before[name] != after.get(name):
        raise ValueError(f'交互节点变更 {name}')
receivers, triangles = {}, []
count = 0
for node in model['nodes']:
    if 'mesh' not in node:
        continue
    name = node['name']
    for p in model['meshes'][node['mesh']]['primitives']:
        count += model['accessors'][p['indices']]['count'] // 3
        if 'TEXCOORD_1' not in p['attributes']:
            continue
        if name in protected or name.startswith(('pull_', 'tray_', 'server_vent_')):
            raise ValueError(f'动态对象进入图集 {name}')
        uv = read(p['attributes']['TEXCOORD_1'])
        if not np.isfinite(uv).all() or uv.min() < 0 or uv.max() > 1:
            raise ValueError(name)
        triangles.append(uv[read(p['indices']).reshape(-1, 3)])
        receivers[name] = model['materials'][p['material']]['name']
stats = coverage(np.concatenate(triangles))
print(len(receivers), stats)
if stats['overlappingPixels'] or len(receivers) < 125:
    raise ValueError('光照图集覆盖异常')
source = 'Project Blender geometry and procedural textures'
if any(image['name'].startswith('upholstery-') for image in model.get('images', [])):
    source += '; upholstery maps adapted from Poly Haven Denim Fabric 05 (CC0)'
manifest = dict(version='v1', model=asset('room.glb'), receivers=receivers,
                uvChannel=1, flipY=False, encoding='sRGB', environmentScale=8,
                source=source,
                sourceSha256=hashlib.sha256(args.blend.read_bytes()).hexdigest(),
                stats=dict(nodes=len(after), protected=len(protected), triangles=count, **stats))
for mode, scale in [('day', 4), ('night', 20)]:
    manifest[mode] = dict(light=asset(mode+'-light.png'), environment=asset(mode+'-env.png'),
                          lightScale=scale)
(args.directory / 'manifest.json').write_text(json.dumps(manifest, indent=2, sort_keys=True)+'\n')
