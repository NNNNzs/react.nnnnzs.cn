"""工作台个性化桌面摆件与咖啡杯 Java Logo：
1. 咖啡杯外侧弧面 Java 经典咖啡杯 Logo 贴纸
2. 键盘左侧三枚统一圆角白盒贴图摆件：
   - Codex（蓝紫云朵 >_ 图标）
   - DeepSeek（蓝色大肥鲸鱼图标）
   - Hermes（黑白漫画少女头像）
"""
from math import cos, pi, radians, sin
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

ROOT = Path(__file__).resolve().parents[2]
TEX_DIR = ROOT / 'assets/blender/room-pilot/textures'


def _ensure_mat(name, hex_color, metallic=0.0, roughness=0.45, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    rgb = tuple((v / 255.0) ** 2.2 for v in bytes.fromhex(hex_color)) + (1.0,)
    mat.diffuse_color = rgb
    shader = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    shader.inputs['Base Color'].default_value = rgb
    shader.inputs['Metallic'].default_value = metallic
    shader.inputs['Roughness'].default_value = roughness
    if emission is not None:
        em_rgb = tuple((v / 255.0) ** 2.2 for v in bytes.fromhex(emission)) + (1.0,)
        shader.inputs['Emission Color'].default_value = em_rgb
        shader.inputs['Emission Strength'].default_value = emission_strength
    return mat


def _pack_rgba_texture(mat_name, image_name, rgba_srgb, roughness=0.34, metallic=0.0):
    h, w, _ = rgba_srgb.shape
    img = bpy.data.images.get(image_name)
    if img is None:
        img = bpy.data.images.new(image_name, width=w, height=h, alpha=False)
    img.colorspace_settings.name = 'sRGB'
    img.pixels.foreach_set(np.clip(rgba_srgb, 0.0, 1.0).ravel())
    img.update()
    img.pack()

    mat = _ensure_mat(mat_name, 'ffffff', metallic=metallic, roughness=roughness)
    nodes = mat.node_tree
    shader = next(n for n in nodes.nodes if n.type == 'BSDF_PRINCIPLED')
    tex = next((n for n in nodes.nodes if n.type == 'TEX_IMAGE'), None) or nodes.nodes.new('ShaderNodeTexImage')
    tex.image = img
    tex.extension = 'CLIP'
    tex.location = (-410, 220)
    nodes.links.new(tex.outputs['Color'], shader.inputs['Base Color'])
    return mat


def _load_packed_texture_mat(mat_name, image_name, filepath, roughness=0.32):
    img = bpy.data.images.get(image_name)
    if img is not None:
        bpy.data.images.remove(img)
    img = bpy.data.images.load(str(filepath))
    img.name = image_name
    img.colorspace_settings.name = 'sRGB'
    img.pack()

    mat = _ensure_mat(mat_name, 'ffffff', metallic=0.0, roughness=roughness)
    nodes = mat.node_tree
    shader = next(n for n in nodes.nodes if n.type == 'BSDF_PRINCIPLED')
    tex = next((n for n in nodes.nodes if n.type == 'TEX_IMAGE'), None) or nodes.nodes.new('ShaderNodeTexImage')
    tex.image = img
    tex.extension = 'CLIP'
    tex.location = (-410, 220)
    nodes.links.new(tex.outputs['Color'], shader.inputs['Base Color'])
    return mat


def _sd_segment(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    wx, wy = px - ax, py - ay
    denom = vx * vx + vy * vy + 1e-12
    t = np.clip((wx * vx + wy * vy) / denom, 0.0, 1.0)
    dx = wx - vx * t
    dy = wy - vy * t
    return np.sqrt(dx * dx + dy * dy)


def _blend(canvas, mask, hex_color):
    rgb = np.array([int(hex_color[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], dtype=np.float32)
    m = np.clip(mask, 0.0, 1.0)[:, :, None]
    canvas[:, :, :3] = canvas[:, :, :3] * (1.0 - m) + rgb[None, None, :] * m


def _draw_polyline(canvas, px, py, pts, radius, hex_color, aa=0.004):
    d = np.full_like(px, 1e9)
    for (ax, ay), (bx, by) in zip(pts[:-1], pts[1:]):
        d = np.minimum(d, _sd_segment(px, py, ax, ay, bx, by))
    _blend(canvas, np.clip((radius - d) / aa + 0.5, 0.0, 1.0), hex_color)


_GLYPHS = {
    'J': [[(0.75, 1.0), (0.75, 0.25), (0.62, 0.04), (0.35, 0.0), (0.14, 0.14), (0.08, 0.30)]],
    'A': [[(0.08, 0.0), (0.50, 1.0), (0.92, 0.0)], [(0.24, 0.34), (0.76, 0.34)]],
    'V': [[(0.08, 1.0), (0.50, 0.0), (0.92, 1.0)]],
}


def _draw_text(canvas, px, py, text, x0, y0, char_w, char_h, gap, stroke, hex_color):
    x = x0
    for ch in text:
        for poly in _GLYPHS[ch]:
            pts = [(x + u * char_w, y0 + v * char_h) for u, v in poly]
            _draw_polyline(canvas, px, py, pts, stroke, hex_color, aa=0.004)
        x += char_w + gap


def _make_java_logo_material():
    size = 512
    v, u = np.mgrid[0:size, 0:size] / float(size - 1)
    canvas = np.ones((size, size, 4), dtype=np.float32)
    _blend(canvas, np.ones_like(u), 'e7e3da')

    t_s = np.linspace(0.0, 1.0, 28)
    steam_main = [
        (float(0.49 - 0.055 * np.sin(t * 2.15 * np.pi) + 0.03 * t), float(0.53 + 0.39 * t))
        for t in t_s
    ]
    steam_sub = [
        (float(0.58 - 0.038 * np.sin(t * 1.95 * np.pi + 0.5) + 0.02 * t), float(0.54 + 0.28 * t))
        for t in t_s
    ]
    _draw_polyline(canvas, u, v, steam_main, 0.020, 'ea2d2e')
    _draw_polyline(canvas, u, v, steam_sub, 0.014, 'e76f00')

    cup_top = [(0.31, 0.47), (0.42, 0.44), (0.55, 0.44), (0.66, 0.47)]
    cup_mid = [(0.34, 0.40), (0.44, 0.375), (0.55, 0.375), (0.64, 0.40)]
    cup_handle = [(0.64, 0.475), (0.72, 0.46), (0.73, 0.40), (0.63, 0.375)]
    _draw_polyline(canvas, u, v, cup_top, 0.016, '3a75b0')
    _draw_polyline(canvas, u, v, cup_mid, 0.015, '3a75b0')
    _draw_polyline(canvas, u, v, cup_handle, 0.014, '3a75b0')

    saucer_1 = [(0.23, 0.335), (0.38, 0.305), (0.56, 0.305), (0.73, 0.335)]
    saucer_2 = [(0.29, 0.275), (0.44, 0.255), (0.62, 0.265), (0.76, 0.295)]
    _draw_polyline(canvas, u, v, saucer_1, 0.016, '3a75b0')
    _draw_polyline(canvas, u, v, saucer_2, 0.013, '5382a1')

    _draw_text(canvas, u, v, 'JAVA', x0=0.22, y0=0.08, char_w=0.115, char_h=0.125, gap=0.032, stroke=0.013, hex_color='d93829')
    return _pack_rgba_texture('JavaLogo', 'NW_JavaLogo', canvas, roughness=0.28)


def _link_obj(name, mesh, parent_name, mat, location=(0, 0, 0), rotation=(0, 0, 0), bevel=0.0):
    scene = bpy.context.scene
    obj = bpy.data.objects.new(name, mesh)
    bpy.data.collections['PILOT_NW'].objects.link(obj)
    obj.parent = scene.objects[parent_name]
    obj.matrix_world = Matrix.Translation(Vector(location)) @ Euler(rotation).to_matrix().to_4x4()
    obj.data.materials.append(mat)
    if bevel > 0:
        mod = obj.modifiers.new('Bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = 3
    return obj


def _make_uv_box(name, parent_name, mat, location, size, rotation=(0, 0, 0), bevel=0.0):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    uv = bm.loops.layers.uv.new('UVMap')
    for f in bm.faces:
        for loop in f.loops:
            co = loop.vert.co
            loop[uv].uv = (co.x / max(size[0], 1e-4) + 0.5, co.z / max(size[2], 1e-4) + 0.5)
    bm.to_mesh(mesh)
    bm.free()
    return _link_obj(name, mesh, parent_name, mat, location, rotation, bevel=bevel)


def build_java_mug_logo():
    """在咖啡杯朝向椅子/镜头的外弧面上贴一块清晰的 Java Logo 曲面。"""
    mat = _make_java_logo_material()
    mesh = bpy.data.meshes.new('mug_java_logo')
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')

    radius = 0.0558
    arc_half = radians(38)
    center_angle = -pi / 2 - radians(14)
    z_bot, z_top = -0.034, 0.036
    segs = 20

    grid = []
    for i in range(segs + 1):
        t = i / segs
        ang = center_angle - arc_half + t * (2 * arc_half)
        x = radius * cos(ang)
        y = radius * sin(ang)
        v_bot = bm.verts.new((x, y, z_bot))
        v_top = bm.verts.new((x, y, z_top))
        grid.append((v_bot, v_top, t))

    for i in range(segs):
        b0, t0, u0 = grid[i]
        b1, t1, u1 = grid[i + 1]
        face = bm.faces.new((b0, b1, t1, t0))
        face.smooth = True
        for loop, uv_co in zip(face.loops, [(u0, 0.0), (u1, 0.0), (u1, 1.0), (u0, 1.0)]):
            loop[uv].uv = uv_co

    bm.to_mesh(mesh)
    bm.free()
    _link_obj('mug_java_logo', mesh, 'desk_mug_root', mat, location=(-1.18, 1.96, 0.885))


def build_icon_box(slug, tex_filename, desk_z, x, y, yaw_deg):
    """创建统一的圆角白盒摆件并在正面贴上 512x512 图标贴图。"""
    mat_box = _ensure_mat('IconBoxWhite', 'f4f6f9', metallic=0.04, roughness=0.34)
    mat_face = _load_packed_texture_mat(
        f'IconFace_{slug}',
        f'NW_IconFace_{slug}',
        TEX_DIR / tex_filename,
        roughness=0.30,
    )

    w, d, h = 0.092, 0.062, 0.092
    loc = (x, y, desk_z + h / 2)
    rot = (0.0, 0.0, radians(yaw_deg))
    _make_uv_box(f'desk_figurine_{slug}', 'desk_root', mat_box, loc, (w, d, h), rot, bevel=0.009)

    # 正面贴图板（紧贴局部 -Y 外侧，避开倒角边缘）
    face_size = 0.074
    face_mesh = bpy.data.meshes.new(f'desk_figurine_{slug}_face')
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    y_off = -(d / 2 + 0.0008)
    half = face_size / 2
    v0 = bm.verts.new((-half, y_off, -half))
    v1 = bm.verts.new((half, y_off, -half))
    v2 = bm.verts.new((half, y_off, half))
    v3 = bm.verts.new((-half, y_off, half))
    face = bm.faces.new((v0, v1, v2, v3))
    for loop, uv_co in zip(face.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        loop[uv].uv = uv_co
    bm.to_mesh(face_mesh)
    bm.free()
    _link_obj(f'desk_figurine_{slug}_face', face_mesh, 'desk_root', mat_face, loc, rot)


def _bm_add_box(bm, loc, size, rot=(0, 0, 0), bevel=0.0):
    res = bmesh.ops.create_cube(bm, size=1.0)
    verts = res['verts']
    mat = Matrix.Translation(Vector(loc)) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1.0))
    bmesh.ops.transform(bm, matrix=mat, verts=verts)
    if bevel > 0:
        edges = list({e for v in verts for e in v.link_edges})
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=2, affect='EDGES', clamp_overlap=True)


def _bm_add_cyl(bm, loc, radius, depth, rot=(0, 0, 0), segs=24):
    res = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=segs, radius1=radius, radius2=radius, depth=depth
    )
    verts = res['verts']
    mat = Matrix.Translation(Vector(loc)) @ Euler(rot).to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=mat, verts=verts)
    for f in {f for v in verts for f in v.link_faces}:
        f.smooth = True


def _bm_add_rod(bm, p1, p2, radius, segs=18):
    v1, v2 = Vector(p1), Vector(p2)
    diff = v2 - v1
    mid = (v1 + v2) / 2
    rot = diff.to_track_quat('Z', 'Y').to_euler()
    _bm_add_cyl(bm, mid, radius, diff.length, rot=rot, segs=segs)


def _finalize_world_bm(name, bm, parent_name, mat):
    """将世界坐标构建的 bmesh 挂到父节点下，保留干净单层 UVMap 供光照图集打包。"""
    uv = bm.loops.layers.uv.new('UVMap')
    for f in bm.faces:
        for loop in f.loops:
            co = loop.vert.co
            loop[uv].uv = (co.x * 2.0 + 0.5, co.z * 2.0 + 0.5)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    scene = bpy.context.scene
    obj = bpy.data.objects.new(name, mesh)
    bpy.data.collections['PILOT_NW'].objects.link(obj)
    obj.parent = scene.objects[parent_name]
    obj.matrix_world = Matrix.Identity(4)
    obj.data.materials.append(mat)
    return obj


def build_moss_terminal():
    """方案 6：将原实心块状文章终端改造为精密双平行机械悬臂 + MOSS 红眼传感器终端。"""
    scene = bpy.context.scene
    for old_name in (
        'article_terminal_base',
        'article_terminal_neck',
        'article_terminal_frame',
        'article_terminal_status',
    ):
        old = scene.objects.get(old_name)
        if old:
            old.hide_render = old.hide_viewport = True
            old['pilot_reference'] = True

    mat_obsidian = _ensure_mat('TerminalObsidian', '191e26', metallic=0.48, roughness=0.30)
    mat_gunmetal = _ensure_mat('TerminalGunmetal', '2c3440', metallic=0.72, roughness=0.34)
    mat_titan = _ensure_mat('TerminalTitan', '8d98a6', metallic=0.82, roughness=0.28)
    mat_cyan = _ensure_mat('TerminalCyan', '22e6ff', metallic=0.0, roughness=0.18, emission='22e6ff', emission_strength=0.65)
    mat_red = _ensure_mat('TerminalRedLens', 'ff3344', metallic=0.1, roughness=0.15, emission='ff2a3a', emission_strength=0.85)

    cx = -0.28
    scr_loc = Vector((-0.28, -0.311, 1.06))
    scr_rot = Euler((radians(-12), 0, 0))
    scr_mat = Matrix.Translation(scr_loc) @ scr_rot.to_matrix().to_4x4()

    j0 = Vector((cx, -0.10, 0.10))
    j1 = Vector((cx, 0.14, 0.56))
    j2 = scr_mat @ Vector((0, 0.088, -0.02))

    # 1. 深空黑装甲件（切角底座下层 + 背部装甲壳 + 顶部 MOSS 传感器荚）
    bm_obs = bmesh.new()
    _bm_add_box(bm_obs, (cx, -0.18, 0.032), (0.42, 0.46, 0.064), bevel=0.012)
    _bm_add_box(bm_obs, scr_mat @ Vector((0, 0.045, 0)), (0.48, 0.024, 0.50), rot=scr_rot, bevel=0.006)
    _bm_add_box(bm_obs, scr_mat @ Vector((0, 0.014, 0.398)), (0.14, 0.042, 0.048), rot=scr_rot, bevel=0.006)
    _finalize_world_bm('terminal_arm_obsidian', bm_obs, 'article_terminal_root', mat_obsidian)

    # 2. 枪灰金属结构（底座上层 + 双平行机械悬臂连杆 + 切角屏幕窄框）
    bm_gun = bmesh.new()
    _bm_add_box(bm_gun, (cx, -0.18, 0.072), (0.28, 0.32, 0.026), bevel=0.006)
    for sx in (-0.032, 0.032):
        _bm_add_rod(bm_gun, j0 + Vector((sx, 0, 0)), j1 + Vector((sx, 0, 0)), 0.018)
        _bm_add_rod(bm_gun, j1 + Vector((sx, 0, 0)), j2 + Vector((sx, 0, 0)), 0.016)
    _bm_add_box(bm_gun, scr_mat @ Vector((0, 0.018, 0)), (0.655, 0.034, 0.745), rot=scr_rot, bevel=0.010)
    _finalize_world_bm('terminal_arm_gunmetal', bm_gun, 'article_terminal_root', mat_gunmetal)

    # 3. 钛银精密关节与液压副连杆 + 背部云台
    bm_ti = bmesh.new()
    _bm_add_cyl(bm_ti, j0, 0.055, 0.09, rot=(0, pi / 2, 0))
    _bm_add_cyl(bm_ti, j1, 0.062, 0.11, rot=(0, pi / 2, 0))
    _bm_add_cyl(bm_ti, j2, 0.046, 0.08, rot=(0, pi / 2, 0))
    _bm_add_rod(bm_ti, j0 + Vector((0, -0.05, 0.02)), j1 + Vector((0, -0.05, -0.04)), 0.009)
    _finalize_world_bm('terminal_arm_titan', bm_ti, 'article_terminal_root', mat_titan)

    # 4. 青色光学状态灯（底座前缘光条 + 中肘圆盘青环）
    bm_cy = bmesh.new()
    _bm_add_box(bm_cy, (cx, -0.405, 0.035), (0.24, 0.008, 0.012), bevel=0.002)
    _bm_add_cyl(bm_cy, j1, 0.032, 0.122, rot=(0, pi / 2, 0))
    _finalize_world_bm('terminal_arm_cyan', bm_cy, 'article_terminal_root', mat_cyan)

    # 5. 顶部 MOSS 红眼光学镜头
    bm_red = bmesh.new()
    _bm_add_cyl(bm_red, scr_mat @ Vector((0, -0.008, 0.398)), 0.013, 0.012, rot=(radians(78), 0, 0), segs=20)
    _finalize_world_bm('terminal_arm_red_lens', bm_red, 'article_terminal_root', mat_red)


def build_desk_props():
    desk_z = 0.835
    build_java_mug_logo()
    # 键盘左侧一字弧形排布：Codex · DeepSeek · Hermes
    build_icon_box('codex', 'codex.png', desk_z, x=-3.18, y=1.84, yaw_deg=18)
    build_icon_box('deepseek', 'deepseek.png', desk_z, x=-2.93, y=1.80, yaw_deg=11)
    build_icon_box('hermes', 'hermes.png', desk_z, x=-2.68, y=1.82, yaw_deg=4)
    build_moss_terminal()
