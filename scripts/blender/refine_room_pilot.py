"""在 room-pilot 光照工程的独立副本中细化层板与软包。"""

import argparse
import math
from pathlib import Path
import runpy
import sys

import bpy


TEXTURES = Path(__file__).resolve().parents[2] / 'assets/blender/room-pilot/textures'
FABRIC = ('M_Bedding_Light', 'M_Bedding_Navy', 'M_Fabric_Charcoal', 'M_Fabric_Secondary')
FABRIC_TILE_METRES = .30
SOFT_EDGE_SEGMENTS = 24


def project_uv(mesh, metres, shelf=False):
    """层板顺长边走纹，织物按面法线选择投影面。"""
    uv = mesh.uv_layers.active or mesh.uv_layers.new(name='UVMap')
    for face in mesh.polygons:
        dominant = max(range(3), key=lambda axis: abs(face.normal[axis]))
        axes = ((1, 2), (0, 2), (0, 1))[dominant]
        if shelf and dominant == 2:
            axes = (1, 0)
        for index in face.loop_indices:
            point = mesh.vertices[mesh.loops[index].vertex_index].co
            uv.data[index].uv = tuple(point[axis] / metres for axis in axes)


def add_pad(vertices, faces, slots, bounds, material_slot, thickness_axis=2, seam_offset=0):
    """用逐级收拢的圆角截面做软边与鼓面，保持原有外廓。"""
    planar = [axis for axis in range(3) if axis != thickness_axis]
    if thickness_axis == 1:
        planar.reverse()

    def point(x, y, t):
        coordinates = [0.0, 0.0, 0.0]
        for axis, value in zip((*planar, thickness_axis), ((x + 1) / 2, (y + 1) / 2, t)):
            low, high = bounds[axis]
            coordinates[axis] = low + (high - low) * value
        return coordinates

    def add_face(indices):
        faces.append(indices)
        slots.append(material_slot)

    def rounded_corner(value):
        return math.copysign(abs(value) ** .40, value)

    first = len(vertices)
    rings = ((.03, .83), (.16, .94), (.41, 1.0), (.66, .96), (.84, .77), (.95, .48))
    for height, radius in rings:
        for i in range(SOFT_EDGE_SEGMENTS):
            angle = math.tau * i / SOFT_EDGE_SEGMENTS
            x = rounded_corner(math.cos(angle)) * radius
            y = rounded_corner(math.sin(angle)) * radius
            vertices.append(point(x + seam_offset * (1 - radius), y, height))
    bottom = len(vertices)
    vertices.extend((point(0, 0, 0), point(seam_offset, 0, 1)))
    for i in range(SOFT_EDGE_SEGMENTS):
        following = (i + 1) % SOFT_EDGE_SEGMENTS
        for ring in range(len(rings) - 1):
            edge = first + ring * SOFT_EDGE_SEGMENTS
            add_face((edge + i, edge + following, edge + following + SOFT_EDGE_SEGMENTS,
                      edge + i + SOFT_EDGE_SEGMENTS))
        top = first + (len(rings) - 1) * SOFT_EDGE_SEGMENTS
        add_face((bottom, first + following, first + i))
        add_face((bottom + 1, top + i, top + following))


def replace_upholstery(obj, vertices, faces, slots):
    original = obj.data
    assert len(original.uv_layers) == 1, f'{obj.name} 使用烘焙光照 UV'
    mesh = bpy.data.meshes.new(f'{obj.name}_upholstery')
    mesh.from_pydata(vertices, [], faces)
    for material in original.materials:
        mesh.materials.append(material)
    mesh.update()
    for face, slot in zip(mesh.polygons, slots):
        face.material_index = slot
        face.use_smooth = True
    obj.data = mesh
    # 软包的边缘已由截面构成，去掉原硬盒倒角。
    obj.modifiers.remove(obj.modifiers['Bevel'])
    if original.users == 0:
        bpy.data.meshes.remove(original)


def replace_pads(obj, pads):
    vertices, faces, slots = [], [], []
    for bounds, slot, axis, offset in pads:
        add_pad(vertices, faces, slots, bounds, slot, axis, offset)
    replace_upholstery(obj, vertices, faces, slots)


def drape_blanket(obj):
    """一块盖毯连续跨过床面与三条垂边，保留原来的床尾压毯带。"""
    length = (-.59, -.582, -.568, -.55, -.52, -.49, -.40, -.3, -.19, -.08, .05, .18, .34, .42, .53)
    width = (-.62, -.612, -.599, -.578, -.49, -.36, -.19, 0, .18, .36, .49, .578, .599, .612, .62)
    vertices, faces, slots = [], [], []
    for x in length:
        for y in width:
            foot_bend = max(0, min(1, (-x - .55) / .04))
            side_bend = max(0, min(1, (abs(y) - .578) / .042))
            drape = max(foot_bend, side_bend) ** 1.35
            waves = math.sin(18 * x + 13 * y) * .007 + math.sin(11 * y - 2 * x) * .008
            z = -.058 + waves * (.55 + drape) - drape * .14
            vertices.append((x, y, z))
    row = len(width)
    for i, x in enumerate(length[:-1]):
        for j in range(row - 1):
            start = i * row + j
            faces.append((start, start + row, start + row + 1, start + 1))
            slots.append(1 if x >= .34 else 2 if -.49 <= x < -.19 else 0)
    replace_upholstery(obj, vertices, faces, slots)
    hem = obj.modifiers.new(name='Blanket hem', type='SOLIDIFY')
    hem.thickness = .012


def apply_fabric(scene):
    maps = {}
    for role in ('color', 'normal', 'roughness'):
        image = bpy.data.images.load(str(TEXTURES / f'upholstery-{role}.jpg'), check_existing=True)
        image.colorspace_settings.name = 'sRGB' if role == 'color' else 'Non-Color'
        image.pack()
        maps[role] = image

    for name in FABRIC:
        tree = bpy.data.materials[name].node_tree
        shader = next(node for node in tree.nodes if node.type == 'BSDF_PRINCIPLED')
        textures = {}
        for i, (role, image) in enumerate(maps.items()):
            node = tree.nodes.new('ShaderNodeTexImage')
            node.label = f'Upholstery {role}'
            node.image = image
            node.location = (-560, 360 - i * 300)
            textures[role] = node.outputs['Color']

        tint = tree.nodes.new('ShaderNodeMix')
        tint.name = 'Upholstery tint'
        tint.data_type = 'RGBA'
        tint.blend_type = 'MULTIPLY'
        tint.inputs[0].default_value = 1
        tint.inputs[7].default_value = shader.inputs['Base Color'].default_value
        tint.location = (-260, 360)
        tree.links.new(textures['color'], tint.inputs[6])
        tree.links.new(tint.outputs[2], shader.inputs['Base Color'])
        normal = tree.nodes.new('ShaderNodeNormalMap')
        normal.inputs['Strength'].default_value = .34
        normal.location = (-250, 0)
        tree.links.new(textures['normal'], normal.inputs['Color'])
        tree.links.new(normal.outputs['Normal'], shader.inputs['Normal'])
        tree.links.new(textures['roughness'], shader.inputs['Roughness'])
        shader.inputs['Metallic'].default_value = 0

    for obj in scene.objects:
        if obj.type == 'MESH' and any(mat and mat.name in FABRIC for mat in obj.data.materials):
            assert len(obj.data.uv_layers) <= 1, f'{obj.name} 使用烘焙光照 UV'
            project_uv(obj.data, FABRIC_TILE_METRES)


def refine(scene):
    drape_blanket(scene.objects['bed_blanket'])
    for side, offset in (('north', -.17), ('south', .13)):
        replace_pads(scene.objects[f'bed_pillow_{side}'], (
            (((-.07, .199), (-.24, .24), (-.17, -.024)), 0, 2, offset),
            (((-.192, -.015), (-.20, .20), (-.166, -.081)), 1, 2, -offset),
        ))
    for side, direction in (('left', -1), ('right', 1)):
        x1, x2 = sorted((direction * .4825, -direction * .4525))
        x3, x4 = sorted((direction * .402, direction * .278))
        replace_pads(scene.objects[f'sofa_cushion_{side}'], (
            (((x1, x2), (-.31, .33), (-.1325, .005)), 0, 2, direction * .08),
            (((x3, x4), (-.22, .14), (-.022, .22)), 1, 0, direction * .12),
        ))
    apply_fabric(scene)

    for number in range(1, 7):
        shelf = scene.objects[f'bookshelf_shelf_{number:02d}']
        assert len(shelf.data.uv_layers) == 1
        shelf.data.materials[0] = bpy.data.materials['Oak']
        shelf.modifiers['Bevel'].width = .010
        project_uv(shelf.data, 1.25, shelf=True)
    bpy.context.view_layer.update()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--blend', type=Path, required=True)
    parser.add_argument('--glb', type=Path, required=True)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
    if args.blend.exists() or args.glb.exists():
        parser.error('请使用新输出路径，保留原始工程与导出文件')
    scene = bpy.context.scene
    if scene.get('pilot_stage') != 'P2' or not scene.objects.get('bed_pillow_north'):
        parser.error('需从 room-pilot 光照工程打开')
    if bpy.data.materials[FABRIC[0]].node_tree.nodes.get('Upholstery tint'):
        parser.error('当前工程已细化，请直接导出')
    refine(scene)
    args.blend.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(args.blend.resolve()), compress=True, relative_remap=False)
    export = runpy.run_path(str(Path(__file__).with_name('prepare_room_lighting.py')))['export']
    export(scene, args.glb.resolve())
