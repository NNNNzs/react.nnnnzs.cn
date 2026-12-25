"""用独立 Blender 进程渲染样板副本，不写回工程。"""
import argparse
from math import radians
from pathlib import Path
import sys
import re
import runpy

import bpy
from mathutils import Vector

scene = bpy.context.scene
out = Path(__file__).resolve().parents[2] / 'assets/blender/room-pilot'
if not bpy.app.background or not scene.objects.get('nw_wall'):
    raise RuntimeError('预览仅适用于独立打开的样板副本')

parser = argparse.ArgumentParser()
parser.add_argument('mode', choices=('day', 'night', 'clay'))
parser.add_argument('views', nargs='*')
parser.add_argument('--output', type=Path, default=out)
parser.add_argument('--size', nargs=2, type=int)
parser.add_argument('--samples', type=int)
args = parser.parse_intermixed_args(sys.argv[sys.argv.index('--') + 1:])
mode = args.mode
out = args.output
out.mkdir(parents=True, exist_ok=True)
views = {
    'overview': ((-2.85, -2.9, 2.2), (.25, 1.35, 1.02), 68),
    'desk': ((-2.16, .1, 2.08), (-2.16, 2.38, 1.24), 40),
    'server': ((-.42, -.22, 1.48), (-.42, 1.78, 1.02), 44),
    'northwest': ((-3.25, -1.21, 1.54), (-1.5, 2.1, 1.02), 58),
    'drawer': ((-1.04, .87, 1.51), (-.42, 1.7, 1.13), 45),
}
detail_views = {
    'bookshelf': ((.82, 2.05, 1.56), (3.08, 2.05, 1.36), 46),
    'sleep': ((-.55, -2.65, 1.75), (2.56, -.66, .72), 44),
    'sofa': ((-.85, -.62, 1.57), (.7, -2.46, .52), 52),
}
scene.render.engine = 'CYCLES'
scene.cycles.samples = args.samples or (8 if mode == 'clay' else 20)
scene.cycles.max_bounces = 4
scene.cycles.use_denoising = True
scene.render.resolution_percentage = 100
scene.render.resolution_x, scene.render.resolution_y = args.size or ((1120, 506) if mode == 'clay' else (1680, 759))
scene.render.image_settings.file_format = 'PNG'
scene.render.film_transparent = False
scene.use_nodes = False
scene.world = bpy.data.worlds.new('Preview')
scene.world.use_nodes = True
sky = next(n for n in scene.world.node_tree.nodes if n.type == 'BACKGROUND')
night = mode == 'night'
sky.inputs[0].default_value = (.055, .098, .21, 1) if night else (.73, .84, 1, 1)
sky.inputs[1].default_value = .42 if night else .6
for obj in scene.objects:
    if obj.type == 'LIGHT':
        obj.hide_render = True
    if obj.name.startswith('article_terminal_ui_'):
        obj.hide_render = True


def light(kind, position, target, power, color, size):
    data = bpy.data.lights.new('Preview', kind)
    data.energy = power
    data.color = color
    if kind == 'SUN':
        data.angle = size
    else:
        data.size = size
    lamp = bpy.data.objects.new('Preview', data)
    scene.collection.objects.link(lamp)
    lamp.location = position
    lamp.rotation_euler = (Vector(target)-Vector(position)).to_track_quat('-Z', 'Y').to_euler()


if mode == 'clay':
    mat = bpy.data.materials.new('Clay')
    mat.diffuse_color = (.52, .52, .52, 1)
    bpy.context.view_layer.material_override = mat
# 首页 RoomEnvelope 补齐的西墙，仅在预览进程中存在。
bpy.ops.mesh.primitive_cube_add(location=(-3.65, 0, 2.425))
west = bpy.context.object
west.dimensions = (.1, 7.3, 4.85)
west.data.materials.append(bpy.data.materials['Plaster'])
for obj in scene.objects:
    if obj.name.startswith('east_wall_panel_trim_'):
        obj.hide_render = True
if night:
    light('AREA', (-1, 4.3, 2.9), (-2, 1, .5), 170, (.14, .42, 1), 3)
    light('AREA', (-2.1, 3.43, 3.68), (-2.1, 1.6, .5), 65, (.015, .79, 1), 1.1)
    light('AREA', (-2.16, 2.12, 1.21), (-2.16, .96, .9), 12, (.05, .74, 1), 1.8)
    light('AREA', (1.9, .5, 2.45), (-.42, 1.7, .97), 55, (1, .06, .3), 1.4)
    light('AREA', (-2.7, -.75, 3), (-1, 2, 1), 85, (.38, .63, 1), 3)
    scene.objects['Light_Bedside_Warm'].hide_render = False
else:
    light('SUN', (-2.4, 4, 3.1), (-.45, .3, 0), 3.5, (1, .795, .54), .044)
    light('AREA', (-2.6, -1.1, 3.7), (-1, 1.9, 1.2), 180, (1, .93, .83), 4)
source = (Path(__file__).resolve().parents[2] / 'src/components/cyberpunk/LoadedSceneBanner.tsx').read_text()
palette = source.split('const ' + ('NIGHT' if night else 'DAY') + '_MATERIAL_COLORS:')[1].split('};')[0]
colors = dict(re.findall(r"(M_\w+): '#([0-9a-f]{6})'", palette))
for mat in bpy.data.materials:
    if not mat.node_tree:
        continue
    shader = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not shader:
        continue
    if mat.name in colors:
        color = tuple((v/255)**2.2 for v in bytes.fromhex(colors[mat.name])) + (1,)
        tint = mat.node_tree.nodes.get('Upholstery tint')
        if tint:
            tint.inputs[7].default_value = color
        else:
            shader.inputs['Base Color'].default_value = color
        if not night:
            shader.inputs['Metallic'].default_value *= .48
    if mat.name.startswith('M_Emit_'):
        shader.inputs['Emission Strength'].default_value = 1.8 if night else .08
    if mat.name in ('M_Screen_Dark', 'Diffuser'):
        shader.inputs['Emission Color'].default_value = (.025, .56, .8, 1)
        shader.inputs['Emission Strength'].default_value = (3 if mat.name == 'Diffuser' else .42) if night else .035
for obj in scene.objects:
    if obj.name.startswith('server_led_'):
        obj.active_material = obj.active_material.copy()
        shader = next(n for n in obj.active_material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        shader.inputs['Emission Strength'].default_value = 1.6
def floor_probe():
    """在独立副本里试烘西北地板。保留完整地面作为间接光接收面。"""
    for obj in scene.objects:
        if obj.name.startswith(('server_drawer_', 'tray_', 'pull_', 'server_vent_', 'server_led_', 'book_unit_')):
            obj.hide_render = True
    floor = scene.objects['floor_base']
    mesh = floor.data
    probe = mesh.uv_layers.new(name='ProbeUV')
    mesh.uv_layers.active = probe
    for face in mesh.polygons:
        for i in face.loop_indices:
            v = mesh.vertices[mesh.loops[i].vertex_index].co
            if face.material_index == 1:
                probe.data[i].uv = ((v.x+3.6)/3.6, v.y/3.65)
            else:
                probe.data[i].uv = (-2, -2)
    image = bpy.data.images.new('Probe', width=512, height=512, float_buffer=True)
    image.colorspace_settings.name = 'Non-Color'
    for mat in mesh.materials:
        nodes = mat.node_tree.nodes
        dest = nodes.new('ShaderNodeTexImage')
        dest.image = image
        nodes.active = dest
    bpy.ops.object.select_all(action='DESELECT')
    floor.select_set(True)
    bpy.context.view_layer.objects.active = floor
    scene.cycles.samples = 32
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=0,
                        uv_layer=probe.name, use_clear=True)
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '16'
    image.save_render(str(out / f'probe-{mode}.exr'), scene=scene)
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_depth = '8'
    image.save_render(str(out / f'probe-{mode}.png'), scene=scene)


camera = scene.camera
camera.data.sensor_fit = 'VERTICAL'
for name in args.views or views:
    if name == 'atlas':
        runpy.run_path(str(Path(__file__).with_name('bake_room_lighting.py')))['bake'](scene, mode)
        continue
    if name == 'probe':
        floor_probe()
        continue
    position, target, fov = (views | detail_views)[name]
    camera.location = position
    camera.rotation_euler = (Vector(target)-Vector(position)).to_track_quat('-Z', 'Y').to_euler()
    camera.data.angle_y = radians(fov)
    scene.objects['server_drawer_06'].location.y = -.496 if name == 'drawer' else -.296
    scene.render.filepath = str(out / f'{mode}-{name}.png')
    bpy.ops.render.render(write_still=True)
