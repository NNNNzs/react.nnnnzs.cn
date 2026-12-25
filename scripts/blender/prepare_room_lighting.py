"""从已保存的 P1 生成烘焙工程，或从已有光照工程重新导出 GLB。"""
import argparse
from math import radians
from pathlib import Path
import sys

import bmesh
import bpy

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / 'assets/blender'
LIGHTING = ASSETS / 'room-pilot-lighting.blend'
OUTPUT = ROOT / 'public/models/room-pilot/v1'
UV = 'Lightmap'
MOVING = ('server_drawer_', 'tray_', 'pull_', 'server_vent_', 'server_led_', 'book_unit_')


def split_floor(scene):
    """仅取原地板西北象限，不复制共面表面。"""
    base = scene.objects['floor_base']
    patch = base.copy()
    patch.data = base.data.copy()
    patch.name = 'nw_floor'
    bpy.data.collections['PILOT_NW'].objects.link(patch)
    for obj, keep in [(base, 0), (patch, 1)]:
        mesh = obj.data
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index != keep], context='FACES')
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.pop(index=1-keep)
        mesh.update()


def receivers(scene):
    for obj in scene.objects:
        if (obj.type != 'MESH' or obj.hide_render or obj.hide_viewport or obj.get('collider')
                or obj.name.startswith(MOVING) or obj.name.endswith('_screen')):
            continue
        if obj.name == 'north_baseboard' or any(
                c.name in {'PILOT_NW', 'WORKSTATION'} for c in obj.users_collection):
            yield obj


def unwrap(scene):
    targets = list(receivers(scene))
    deps = bpy.context.evaluated_depsgraph_get()
    # 倒角也需要独立光照坐标，先在副本上固化修改器。
    meshes = [(obj, bpy.data.meshes.new_from_object(obj.evaluated_get(deps),
               preserve_all_data_layers=True, depsgraph=deps)) for obj in targets]
    for obj, mesh in meshes:
        obj.modifiers.clear()
        obj.data = mesh
    return pack(targets)


def pack(targets):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in targets:
        mesh = obj.data
        if UV in mesh.uv_layers:
            mesh.uv_layers.remove(mesh.uv_layers[UV])
        assert len(mesh.uv_layers) == 1, obj.name
        mesh.uv_layers[0].name = 'UVMap'
        mesh.uv_layers.new(name=UV, do_init=False)
        mesh.uv_layers.active_index = 1
        mesh.uv_layers[0].active_render = True
        obj.select_set(True)
    bpy.context.view_layer.objects.active = targets[0]
    # 隔离底色图的长宽比，避免打包时将 2:1 木纹图的比例应用到光照 UV。
    original = [o.active_material for o in targets]
    for obj in targets:
        obj.active_material = bpy.data.materials['Plaster']
    bpy.ops.object.mode_set(mode='EDIT')
    try:
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=radians(65), margin_method='ADD',
                                 island_margin=.004, correct_aspect=False)
        bpy.ops.uv.select_all(action='SELECT')
        bpy.ops.uv.average_islands_scale(scale_uv=True, shear=True)
        bpy.ops.uv.pack_islands(rotate=True, shape_method='AABB', margin_method='FRACTION',
                                margin=4/2048)
    finally:
        bpy.ops.object.mode_set(mode='OBJECT')
        for obj, material in zip(targets, original):
            obj.active_material = material
    for obj in targets:
        obj.data.uv_layers.active_index = 0
        obj.data.uv_layers[0].active_render = True
        obj['pilot_lightmap'] = UV
    bpy.context.view_layer.update()
    return targets


def export(scene, path=OUTPUT / 'room.glb'):
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    for obj in scene.objects:
        if (not obj.hide_viewport and not obj.hide_render and not obj.get('collider')
                and not obj.name.startswith('collider_') and obj.type in {'MESH', 'EMPTY'}):
            obj.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(path), use_selection=True,
                              export_format='GLB', export_apply=True, export_yup=True,
                              export_cameras=False, export_lights=False, export_materials='EXPORT')
    bpy.ops.object.select_all(action='DESELECT')


def prepare():
    scene = bpy.context.scene
    if (Path(bpy.data.filepath) != ASSETS / 'room-pilot.blend' or bpy.data.is_dirty
            or scene.get('pilot_stage') != 'P1' or bpy.context.mode != 'OBJECT' or LIGHTING.exists()):
        raise RuntimeError('需要当前未修改的 P1 和独立的新输出路径')
    bpy.ops.wm.save_as_mainfile(filepath=str(LIGHTING), compress=True)
    split_floor(scene)
    bpy.context.view_layer.update()
    targets = unwrap(scene)
    scene['pilot_stage'] = 'P2'
    export(scene)
    bpy.context.view_layer.objects.active = scene.objects['nw_floor']
    bpy.ops.wm.save_as_mainfile(filepath=str(LIGHTING), compress=True)
    return dict(count=len(targets), file=str(LIGHTING), bytes=(OUTPUT / 'room.glb').stat().st_size)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--export-glb', type=Path, required=True)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
    scene = bpy.context.scene
    if scene.get('pilot_stage') != 'P2':
        parser.error('请打开 room-pilot 光照工程')
    export(scene, args.export_glb.resolve())
