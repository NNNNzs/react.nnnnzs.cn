"""在打开的基线副本上创建西北样板。通过 Blender MCP 调用 build()，不加载或保存文件。"""
from math import cos, radians, sin, tau, pi
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

scene = bpy.context.scene
objects = scene.objects
ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'assets/blender/room-pilot'
PILOT = ROOT / 'assets/blender/room-pilot.blend'


def archive(obj):
    """保留旧对象，排除出渲染、视口与导出。"""
    obj.hide_render = obj.hide_viewport = True
    obj['pilot_reference'] = True


def finish(obj, material, radius):
    obj.data.materials.clear()
    obj.data.materials.append(bpy.data.materials[material])
    if radius:
        bevel = obj.modifiers.new('边缘倒角', 'BEVEL')
        bevel.width = radius
        bevel.segments = 2
        bevel.harden_normals = True
        obj.modifiers.new('平面法线', 'WEIGHTED_NORMAL')
    return obj


def part(name, parent, material, radius, pieces, *, rotation=(0, 0, 0), cylinder=False):
    """用世界坐标装配同一零件。沿用已有对象的局部原点和朝向。"""
    obj = objects.get(name)
    mesh = bpy.data.meshes.new(name)
    if obj:
        assert obj.parent == objects[parent], name
        obj.modifiers.clear()
        obj.data = mesh
    else:
        obj = bpy.data.objects.new(name, mesh)
        bpy.data.collections['PILOT_NW'].objects.link(obj)
        obj.parent = objects[parent]
        obj.matrix_world = Matrix.Translation(pieces[0][0]) @ Euler(rotation).to_matrix().to_4x4()
    # 父变换由当前阶段显式刷新，避免每个零件都重算场景。
    inv = (obj.parent.matrix_world @ obj.matrix_parent_inverse @ obj.matrix_basis).inverted()
    bm = bmesh.new()
    for position, size in pieces:
        matrix = inv @ Matrix.Translation(position) @ Euler(rotation).to_matrix().to_4x4()
        matrix = matrix @ Matrix.Diagonal((*size, 1))
        if cylinder:
            bmesh.ops.create_cone(bm, cap_ends=True, segments=16, radius1=.5, radius2=.5,
                                  depth=1, matrix=matrix)
        else:
            bmesh.ops.create_cube(bm, size=1, matrix=matrix)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    # 按面投影，木纹与地板都按米采样，UV1 留给烘焙。
    uv = mesh.uv_layers.new(name='UVMap')
    for face in mesh.polygons:
        axis = max(range(3), key=lambda i: abs(face.normal[i]))
        for loop in face.loop_indices:
            x, y, z = mesh.vertices[mesh.loops[loop].vertex_index].co
            uv.data[loop].uv = ((y if axis == 0 else x) / 1.8, (y if axis == 2 else z) / .9)
    return finish(obj, material, radius)


def box(name, parent, mat, position, size, radius=.004, **kwargs):
    return part(name, parent, mat, radius, [(position, size)], **kwargs)


def architecture():
    for obj in list(objects):
        if obj.name == 'north_wall' or obj.name.startswith('north_wall_panel_trim_'):
            archive(obj)
    room = 'room_root'
    # 与 room/shared.ts 一致，开口 x=-3.13..0.77，z=0.34..3.69。
    part('nw_wall', room, 'Plaster', 0, [
        ((-3.365, 3.65, 2.425), (.47, .14, 4.85)),
        ((2.185, 3.65, 2.425), (2.83, .14, 4.85)),
        ((-1.18, 3.65, .17), (3.9, .14, .34)),
        ((-1.18, 3.65, 4.27), (3.9, .14, 1.16))])
    part('nw_window_jambs', room, 'Alloy', .006, [
        ((x, 3.61, 2.015), (.08 if i in (0, 3) else .04, .156, 3.27))
        for i, x in enumerate((-3.13, -1.83, -.53, .77))])
    part('nw_window_rails', room, 'Alloy', .008, [
        ((-1.18, 3.61, z), (4, .16, .08)) for z in (.34, 3.69)])
    box('nw_sill', room, 'Oak', (-1.18, 3.55, .281), (4.06, .3, .038), .007)
    box('nw_cove', room, 'Ink', (-2.1, 3.515, 3.774), (1.36, .14, .088), .009)
    fixture = objects['work_area_cyan_fixture']
    fixture.location = (-2.1, 3.475, 3.724)
    fixture.dimensions = (1.25, .052, .012)
    fixture.active_material = bpy.data.materials['Diffuser']
    objects['north_baseboard'].active_material = bpy.data.materials['Alloy']
    # 只替换西北象限的顶面，保留其他区域的原材质与分格。
    floor = objects['floor_base']
    floor.modifiers.clear()
    bm = bmesh.new()
    bm.from_mesh(floor.data)
    for axis in [(1, 0, 0), (0, 1, 0)]:
        bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces],
                               plane_co=(0, 0, 0), plane_no=axis, dist=1e-6)
    floor.data.materials.append(bpy.data.materials['Boards'])
    uv = bm.loops.layers.uv.verify()
    for face in bm.faces:
        p = face.calc_center_median()
        if face.normal.z > .99 and p.x < 0 < p.y:
            face.material_index = 1
            for loop in face.loops:
                v = loop.vert.co
                loop[uv].uv = (v.x / 1.8, v.y / .9)
    bm.to_mesh(floor.data)
    bm.free()
    for obj in objects:
        if obj.name.startswith('floor_groove_x_') and obj.location.x < 0:
            obj.dimensions.y = 3.61
            obj.location.y = -1.805
        if obj.name.startswith('floor_groove_y_') and obj.location.y > 0:
            obj.dimensions.x = 3.56
            obj.location.x = 1.78

def rack():
    parent = 'server_rack_root'
    archive(objects['server_rack_front_recess'])
    part('server_rack_shell', parent, 'Graphite', .008, [
        ((x, 2.04, .93), (.032, .5, 1.86)) for x in (-.704, -.136)] + [
        ((-.42, 2.04, z), (.536, .5, h)) for z, h in ((.045, .09), (1.778, .164))] + [
        ((-.42, 2.27, .893), (.536, .04, 1.606))])
    # 固定灯列与活动托盘分开，拉出时不会穿过灯面。
    box('rack_status_rail', parent, 'Ink', (-.205, 1.98, .893), (.102, .538, 1.606))
    box('rack_left_rail', parent, 'Alloy', (-.675, 1.76, .893), (.026, .06, 1.606))
    part('rack_guides', parent, 'Ink', .002, [
        ((-.46, 2, .29 + .2*i), (.408, .46, .016)) for i in range(7)])
    part('rack_crown_slots', parent, 'Ink', .001, [
        ((-.42, 1.788, 1.75+i*.022), (.415, .005, .009)) for i in range(4)])
    for i in range(1, 9):
        row, z = f'{i:02}', .19 + .2*(i-1)
        drawer = 'server_drawer_' + row
        box(drawer, parent, 'Graphite', (-.46, 1.744, z), (.392, .055, .17), .009)
        part('tray_' + row, drawer, 'Alloy', .003, [
            ((-.46, 2.003, z-.066), (.38, .463, .012)),
            ((-.46, 2.227, z+.004), (.38, .015, .128)),
            *(( (x, 1.995, z+.004), (.013, .447, .128)) for x in (-.6435, -.2765))])
        vent = objects['server_vent_' + row]
        world = vent.matrix_world.copy()
        vent.parent = objects[drawer]
        vent.matrix_world = world
        box(vent.name, drawer, 'Vent', (-.46, 1.7135, z+.026), (.32, .006, .064), .002)
        part('pull_' + row, drawer, 'Satin', .004, [
            ((-.46, 1.676, z-.04), (.205, .019, .023)),
            *(( (x, 1.701, z-.04), (.019, .031, .023)) for x in (-.55, -.37))])


def desk():
    parent = 'desk_root'
    box('desk_top', parent, 'Oak', (-2.16, 2.08, .801), (2.78, .86, .068), .013)
    box('desk_edge', parent, 'Honey', (-2.16, 2.08, .756), (2.754, .84, .022), .006)
    for side, x in [('left', -3.22), ('right', -1.1)]:
        box('desk_spacer_' + side, parent, 'Ink', (x, 2.1, .7325), (.44, .62, .025))
        objects['desk_drawer_cabinet_' + side].active_material = bpy.data.materials['Graphite']
        for i in range(1, 4):
            suffix = f'{side}_{i:02}'
            objects['desk_drawer_' + suffix].active_material = bpy.data.materials['Alloy']
            objects['desk_handle_' + suffix].active_material = bpy.data.materials['Satin']
    for o in list(objects):
        if o.name.startswith('monitor_') and '_ui_line_' in o.name:
            archive(o)
    parent = 'monitor_group_root'
    # 三联屏向椅子方向（-Y）呈 22° 内凹曲面弧形排布，统一高度并紧密衔接。
    arc_angle = radians(22)
    center_x, center_y, screen_z = -2.16, 2.273, 1.26
    frame_half = .382
    seam_gap = .018
    side_x_offset = frame_half + seam_gap + frame_half * cos(arc_angle)
    side_y_offset = frame_half * sin(arc_angle)
    monitor_arc = {
        'left': (center_x - side_x_offset, center_y - side_y_offset, screen_z, arc_angle),
        'center': (center_x, center_y, screen_z, 0.0),
        'right': (center_x + side_x_offset, center_y - side_y_offset, screen_z, -arc_angle),
    }
    group_inv = objects[parent].matrix_world.inverted()
    for label in ('left', 'center', 'right'):
        prefix = 'monitor_' + label + '_'
        screen = objects[prefix + 'screen']
        wx, wy, wz, yaw = monitor_arc[label]
        screen.location = group_inv @ Vector((wx, wy, wz))
        screen.rotation_euler = (0.0, 0.0, yaw)
        bpy.context.view_layer.update()
        def device(key, mat, offset, size, radius):
            pos = screen.matrix_world @ Vector(offset)
            box(prefix + key, parent, mat, pos, size, radius, rotation=(0, 0, yaw))
        height = screen.matrix_world.translation.z - .835
        device('frame', 'Ink', (0, .038, 0), (.764, .058, .531), .014)
        device('rear', 'Graphite', (0, .084, 0), (.56, .034, .36), .012)
        device('badge', 'Satin', (0, .006, -.247), (.053, .006, .004), .001)
        device('pivot', 'Alloy', (0, .12, -.086), (.137, .038, .124), .009)
        device('stand', 'Graphite', (0, .123, -(height+.08)/2), (.062, .032, height-.16), .008)
        device('foot', 'Alloy', (0, .045, -height+.02), (.32, .208, .04), .009)
    parent = 'keyboard_root'
    box('keyboard_body', parent, 'Ink', (-2.16, 1.785, .851), (.665, .234, .032), .009)
    for row in range(4):
        for col in range(11):
            key = objects[f'key_{row+1:02}_{col+1:02}']
            key.location.z = .054
            key.location.y = -.057 + row*.052
            key.active_material = bpy.data.materials['Teal' if col == 0 or col == 10 else 'Alloy']
    box('mouse_mat', parent, 'Weave', (-1.57, 1.789, .837), (.31, .257, .004), .001)
    box('mouse', parent, 'Graphite', (-1.57, 1.76, .865), (.092, .144, .052), .023)
    box('mouse_scroll', parent, 'Satin', (-1.57, 1.792, .891), (.011, .029, .008), .003)
    objects['desk_mug'].location.z = .885
    objects['desk_mug_rim'].location.z = .94
    objects['desk_mug_rim'].active_material = bpy.data.materials['Honey']
    part('mug_handle', 'desk_mug_root', 'M_Ceramic', .005, [
        ((-1.085, 1.96, .883), (.014, .018, .059)),
        ((-1.11, 1.96, .917), (.062, .018, .012)),
        ((-1.11, 1.96, .849), (.062, .018, .012))])
    for col in (4, 5, 7, 8):
        archive(objects[f'key_01_{col:02}'])
    box('key_01_06', parent, 'Alloy', (-2.17, 1.703, .874), (.253, .04, .014), .004)

def chair():
    parent = 'chair_root'
    for name, mat in [('chair_seat', 'Weave'), ('chair_back', 'Weave'), ('chair_headrest', 'Teal')]:
        objects[name].active_material = bpy.data.materials[mat]
    box('seat_pan', parent, 'Graphite', (-2.1, .955, .539), (.48, .465, .046), .014)
    box('chair_spine', parent, 'Graphite', (-2.1, .552, 1.018), (.102, .052, .89),
        .012, rotation=(-.14, 0, 0))
    box('spine_base', parent, 'Graphite', (-2.1, .659, .552), (.103, .37, .071), .015)
    part('chair_braces', parent, 'Alloy', .009, [
        ((-2.1, .546, .797), (.378, .065, .052)),
        ((-2.1, .594, 1.19), (.378, .055, .052))], rotation=(-.14, 0, 0))
    for side, x in [('left', -2.43), ('right', -1.77)]:
        part('armature_' + side, parent, 'Alloy', .009, [
            ((x, .958, .684), (.045, .078, .272)),
            (((x-2.1)/2, .958, .524), (.375, .078, .048))])
        objects['chair_arm_' + side].active_material = bpy.data.materials['Ink']
    for i in range(5):
        angle = tau*i/5
        x, y = cos(angle), sin(angle)
        suffix = f'{i+1:02}'
        box('chair_star_leg_' + suffix, parent, 'Alloy', (-2.1+.164*x, .96+.164*y, .104),
            (.33, .049, .036), .008, rotation=(0, 0, angle))
        center = (-2.1+.31*x, .96+.31*y, .043)
        box('chair_caster_' + suffix, parent, 'Ink', center, (.086, .086, .054), .005,
            rotation=(pi/2, 0, angle), cylinder=True)
        box('wheel_cap_' + suffix, parent, 'Satin', center, (.039, .039, .056), .002,
            rotation=(pi/2, 0, angle), cylinder=True)
    # 椅轮与底盘之间的转向轴。
    part('caster_stems', parent, 'Graphite', .002, [
        ((-2.1+.31*cos(tau*i/5), .96+.31*sin(tau*i/5), .08), (.024, .024, .03))
        for i in range(5)], cylinder=True)


def materials():
    for name, color, metal, roughness in [
        ('Ink', '1d2732', .24, .43), ('Graphite', '374351', .44, .38),
        ('Alloy', '546371', .5, .35), ('Satin', 'a4b3b9', .68, .29),
        ('Plaster', 'e9e3d7', 0, .9), ('Oak', 'd3a779', 0, .51),
        ('Honey', 'a56e41', 0, .48), ('Teal', '588689', 0, .72),
        ('Weave', '436369', 0, .82), ('Vent', '18202a', .34, .55),
        ('Boards', 'cba47e', 0, .6), ('Diffuser', 'c1dddf', 0, .42)
    ]:
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        mat.diffuse_color = tuple((v / 255)**2.2 for v in bytes.fromhex(color)) + (1,)
        shader = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        shader.inputs['Base Color'].default_value = mat.diffuse_color
        shader.inputs['Metallic'].default_value = metal
        shader.inputs['Roughness'].default_value = roughness


def build():
    if (Path(bpy.data.filepath) != PILOT or scene.name != 'CyberpunkHomepageRoom'
            or bpy.context.mode != 'OBJECT' or len(objects) != 320
            or bpy.data.collections.get('PILOT_NW') or bpy.data.is_dirty):
        raise RuntimeError('仅在未修改的 room-pilot.blend 基线副本上执行')
    scene.collection.children.link(bpy.data.collections.new('PILOT_NW'))
    for obj in objects:
        if obj.name.endswith('_root'):
            obj.lock_location = obj.lock_rotation = obj.lock_scale = (True,) * 3
    materials()
    architecture()
    rack()
    desk()
    import runpy
    runpy.run_path(str(ROOT / 'scripts/blender/room_pilot_props.py'))['build_desk_props']()
    chair()
    textures()
    bpy.context.view_layer.update()


def export():
    if not objects.get('nw_wall') or Path(bpy.data.filepath) != PILOT:
        raise RuntimeError('需要西北工作区样板')
    selected = bpy.context.selected_objects
    active = bpy.context.object
    try:
        for obj in objects:
            if not obj.hide_viewport:
                obj.select_set(obj.type in {'MESH', 'EMPTY'} and not obj.get('collider')
                               and not obj.name.startswith('collider_') and not obj.hide_render)
        bpy.ops.export_scene.gltf(filepath=str(OUT / 'geometry.glb'), use_selection=True,
                                  export_format='GLB', export_apply=True, export_yup=True,
                                  export_cameras=False, export_lights=False, export_materials='EXPORT')
    finally:
        for obj in bpy.context.selected_objects:
            obj.select_set(False)
        for obj in selected:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = active


def textures():
    """以固定种子生成可重复的 sRGB 底色贴图，直接打包进样板。"""
    import numpy as np

    def bind(name, values, color):
        h, w = values.shape
        pixels = np.ones((h, w, 4), dtype=np.float32)
        rgb = np.array(list(bytes.fromhex(color))) / 255
        pixels[:, :, :3] = np.clip(values[:, :, None] * rgb, 0, 1)
        image = bpy.data.images.get('NW_' + name)
        if image is None:
            image = bpy.data.images.new('NW_' + name, width=w, height=h, alpha=False)
        image.colorspace_settings.name = 'sRGB'
        image.pixels.foreach_set(pixels.ravel())
        image.update()
        image.pack()
        nodes = bpy.data.materials[name].node_tree
        shader = next(n for n in nodes.nodes if n.type == 'BSDF_PRINCIPLED')
        tex = next((n for n in nodes.nodes if n.type == 'TEX_IMAGE'), None) or nodes.nodes.new('ShaderNodeTexImage')
        tex.image = image
        tex.location = (-410, 220)
        nodes.links.new(tex.outputs['Color'], shader.inputs['Base Color'])

    rng = np.random.default_rng(285)
    v, u = np.mgrid[0:512, 0:1024] / np.array([512, 1024])[:, None, None]
    warp = v + .009*np.sin(tau*(2*u + v)) + .003*np.cos(tau*(u - 8*v))
    grain = (1 + .019*np.sin(tau*warp*47) + .015*np.sin(tau*(warp*97 + u))
             + .011*np.sin(tau*(warp*173 - 2*u)) + rng.normal(0, .008, u.shape))
    bind('Oak', grain, 'dbb381')
    row = (v*5).astype(int)
    join = (u + row*.383) % 1
    seam = np.minimum(np.minimum(join, 1-join)*2, abs((v*5+.5) % 1-.5)/5)
    boards = grain * np.array([.99, .95, 1.02, .98, 1.04])[row]
    bind('Boards', boards * (1-.19*np.maximum(0, 1-seam/.003)), 'cca780')
    y, x = np.mgrid[0:128, 0:128]
    bind('Weave', 1+.058*np.cos((x+y)*pi/2)+rng.normal(0, .03, x.shape), '50757a')
    # 散热面为 320 × 64 毫米，使用单张重复网孔图。
    dist = ((x % 16)-8)**2 + ((y % 16)-8)**2
    bind('Vent', np.clip((dist-19)/10, .17, 1), '45515d')
    for obj in objects:
        if obj.name in ('chair_back', 'chair_seat', 'mouse_mat'):
            mesh = obj.data
            for face in mesh.polygons:
                axis = max(range(3), key=lambda i: abs(face.normal[i]))
                for index in face.loop_indices:
                    x, y, z = mesh.vertices[mesh.loops[index].vertex_index].co
                    mesh.uv_layers.active.data[index].uv = ((y if axis == 0 else x)/.19, (y if axis == 2 else z)/.19)
        if obj.name.startswith('server_vent_'):
            mesh = obj.data
            for loop in mesh.loops:
                point = mesh.vertices[loop.vertex_index].co
                mesh.uv_layers.active.data[loop.index].uv = (point.x/.064, point.z/.064)
