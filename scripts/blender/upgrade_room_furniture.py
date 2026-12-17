"""以《创：战纪》与赛博极客工业科技风格重建 room-pilot 的床、沙发、衣柜，并让单本精装书贴合层板。"""
from __future__ import annotations

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / 'assets/blender'
BASELINE_BLEND = ASSETS / 'room-pilot/baseline.blend'
LIGHTING_BLEND = ASSETS / 'room-pilot-lighting.blend'
OUTPUT_GLB = ROOT / 'public/models/room-pilot/v1/room.glb'

SHELF_TOP_Z = [0.125, 0.605, 1.085, 1.565, 2.045]


def get_mat(name: str, fallback_color=(0.2, 0.24, 0.3, 1.0), roughness=0.45, metallic=0.2) -> bpy.types.Material:
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name=name)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get('Principled BSDF')
        if bsdf is not None:
            bsdf.inputs['Base Color'].default_value = fallback_color
            bsdf.inputs['Roughness'].default_value = roughness
            if 'Metallic' in bsdf.inputs:
                bsdf.inputs['Metallic'].default_value = metallic
    return mat


def add_tech_box(
    bm: bmesh.types.BMesh,
    center: tuple[float, float, float],
    size: tuple[float, float, float],
    mat_idx: int = 0,
    chamfer: float = 0.0,
    segments: int = 1,
    rot_euler: tuple[float, float, float] | None = None,
    taper_top_x: float = 1.0,
    taper_top_y: float = 1.0,
) -> None:
    """生成硬朗建筑感/科幻机械感几何体：segments=1 为 45° 精密机械倒角，segments=2 为机能软垫利落微圆角。"""
    cx, cy, cz = center
    sx, sy, sz = size
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    for v in tmp.verts:
        tx = taper_top_x if v.co.z > 0 else 1.0
        ty = taper_top_y if v.co.z > 0 else 1.0
        v.co.x *= sx * tx
        v.co.y *= sy * ty
        v.co.z *= sz

    if chamfer > 0.0:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=chamfer,
            segments=segments,
            affect='EDGES',
            clamp_overlap=True,
        )

    rot = Euler(rot_euler).to_matrix() if rot_euler else Matrix.Identity(3)
    offset = Vector((cx, cy, cz))
    smooth_flag = segments >= 2

    v_map = {}
    for v in tmp.verts:
        v_map[v.index] = bm.verts.new(rot @ v.co + offset)
    for f in tmp.faces:
        nf = bm.faces.new([v_map[v.index] for v in f.verts])
        nf.material_index = mat_idx
        nf.smooth = smooth_flag
    tmp.free()


def finalize_object_mesh(obj: bpy.types.Object, bm: bmesh.types.BMesh, materials: list[bpy.types.Material]) -> None:
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for loop in f.loops:
            co = loop.vert.co
            loop[uv_layer].uv = (co.x + co.y, co.z + co.y * 0.5)

    new_mesh = bpy.data.meshes.new(name=f'{obj.name}_scifi_mesh')
    for m in materials:
        new_mesh.materials.append(m)
    bm.to_mesh(new_mesh)
    bm.free()
    new_mesh.update()

    old_mesh = obj.data
    obj.data = new_mesh
    if old_mesh and old_mesh.users == 0:
        bpy.data.meshes.remove(old_mesh)


# ==============================================================================
# 1. 创战纪磁悬浮科技舱床（bed_root）
# ==============================================================================
def upgrade_scifi_bed() -> None:
    m_black = get_mat('M_BlackMetal')
    m_graphite = get_mat('M_GraphiteMetal')
    m_obsidian = get_mat('M_Screen_Dark')
    m_cyan = get_mat('M_Emit_Cyan')
    m_charcoal = get_mat('M_Fabric_Charcoal')
    m_navy = get_mat('M_Bedding_Navy')
    m_light = get_mat('M_Bedding_Light')
    m_sec = get_mat('M_Fabric_Secondary')

    # bed_frame (loc: [-0.06, 0.0, 0.21], orig dim: [1.90, 1.28, 0.24])
    obj = bpy.data.objects.get('bed_frame')
    if obj:
        bm = bmesh.new()
        # 1) 内缩反重力哑光黑承重核心基座（制造强烈悬浮悬挑感）
        add_tech_box(bm, (0.04, 0.0, -0.065), (1.56, 0.94, 0.11), mat_idx=0, chamfer=0.018, segments=1)
        # 2) 主悬浮装甲底盘（45° 硬朗切角石墨钛灰裙边）
        add_tech_box(
            bm,
            (0.0, 0.0, 0.03),
            (1.94, 1.32, 0.125),
            mat_idx=1,
            chamfer=0.024,
            segments=1,
            taper_top_x=1.015,
            taper_top_y=1.015,
        )
        # 3) 上层哑光黑精密卡槽内框
        add_tech_box(bm, (0.0, 0.0, 0.088), (1.88, 1.26, 0.028), mat_idx=0, chamfer=0.008, segments=1)
        # 4) 床底悬浮凹槽一圈 TRON 冰青色极细激光导光带（1.6cm 内缩，夜间科技氛围拉满，白天温和不刺眼）
        add_tech_box(bm, (-0.952, 0.0, -0.018), (0.008, 1.18, 0.009), mat_idx=2)
        for sign in (-1.0, 1.0):
            add_tech_box(bm, (-0.02, sign * 0.642, -0.018), (1.78, 0.008, 0.009), mat_idx=2)
        # 5) 床尾中央黑曜石传感器铭牌 + 双段青色状态灯点
        add_tech_box(bm, (-0.971, 0.0, 0.032), (0.012, 0.36, 0.044), mat_idx=3, chamfer=0.005, segments=1)
        for sign in (-1.0, 1.0):
            add_tech_box(bm, (-0.976, sign * 0.11, 0.032), (0.006, 0.075, 0.007), mat_idx=2)
        finalize_object_mesh(obj, bm, [m_black, m_graphite, m_cyan, m_obsidian])

    # bed_foot_*：内收隐形斜切机械支脚（避免笨重桌腿感）
    for foot_name in ('bed_foot_01_01', 'bed_foot_01_02', 'bed_foot_02_01', 'bed_foot_02_02'):
        foot = bpy.data.objects.get(foot_name)
        if foot:
            bm = bmesh.new()
            sx = 1.0 if '01_' in foot_name else -1.0
            add_tech_box(
                bm,
                (sx * 0.14, 0.0, -0.01),
                (0.09, 0.045, 0.16),
                mat_idx=0,
                chamfer=0.008,
                segments=1,
                rot_euler=(0.0, math.radians(sx * 14.0), 0.0),
            )
            add_tech_box(bm, (sx * 0.16, 0.0, -0.092), (0.11, 0.06, 0.014), mat_idx=1, chamfer=0.003, segments=1)
            finalize_object_mesh(foot, bm, [m_black, m_graphite])

    # bed_headboard (loc: [0.87, 0.0, 0.61], orig dim: [0.14, 1.35, 0.92]) -> -X 面向床内
    obj = bpy.data.objects.get('bed_headboard')
    if obj:
        bm = bmesh.new()
        # 1) 重工斜切钛灰装甲背舱外框
        add_tech_box(bm, (0.022, 0.0, 0.01), (0.068, 1.40, 0.94), mat_idx=1, chamfer=0.024, segments=1)
        # 2) 内层哑光黑凹槽底板
        add_tech_box(bm, (-0.008, 0.0, 0.01), (0.032, 1.31, 0.85), mat_idx=0, chamfer=0.010, segments=1)
        # 3) U 型内嵌极细青色光纤轮廓线（顶部 + 左右立柱内沿）
        add_tech_box(bm, (-0.022, 0.0, 0.422), (0.006, 1.24, 0.007), mat_idx=2)
        for sign in (-1.0, 1.0):
            add_tech_box(bm, (-0.022, sign * 0.625, 0.02), (0.006, 0.007, 0.79), mat_idx=2)
        # 4) 上下两排硬朗几何折面声学靠板（深炭灰机能布，利落 45° 窄倒角，告别圆面包）
        for col in (-1.0, 0.0, 1.0):
            cy = col * 0.395
            add_tech_box(bm, (-0.030, cy, 0.215), (0.034, 0.375, 0.32), mat_idx=4, chamfer=0.009, segments=1)
            add_tech_box(bm, (-0.030, cy, -0.175), (0.034, 0.375, 0.34), mat_idx=4, chamfer=0.009, segments=1)
        # 5) 中央横贯黑曜石智能睡眠监测灯带面板
        add_tech_box(bm, (-0.033, 0.0, 0.025), (0.036, 1.22, 0.044), mat_idx=3, chamfer=0.005, segments=1)
        for sign in (-1.0, 1.0):
            add_tech_box(bm, (-0.052, sign * 0.48, 0.025), (0.004, 0.14, 0.006), mat_idx=2)
        finalize_object_mesh(obj, bm, [m_black, m_graphite, m_cyan, m_obsidian, m_charcoal])

    # bed_mattress (loc: [-0.14, 0.0, 0.43], orig dim: [1.72, 1.16, 0.25])
    obj = bpy.data.objects.get('bed_mattress')
    if obj:
        bm = bmesh.new()
        # 低剖面挺括几何高密度太空床垫 + 侧面石墨机能边带
        add_tech_box(bm, (0.0, 0.0, -0.02), (1.74, 1.18, 0.175), mat_idx=0, chamfer=0.022, segments=2)
        add_tech_box(bm, (0.0, 0.0, -0.055), (1.746, 1.186, 0.038), mat_idx=1, chamfer=0.006, segments=1)
        finalize_object_mesh(obj, bm, [m_light, m_charcoal])

    # bed_blanket (loc: [-0.44, 0.0, 0.62], orig dim: [1.05, 1.12, 0.18])
    obj = bpy.data.objects.get('bed_blanket')
    if obj:
        bm = bmesh.new()
        # 平整利落的建筑感折角机能被面（紧贴床垫，无臃肿鼓包）
        add_tech_box(bm, (-0.02, 0.0, -0.092), (1.10, 1.21, 0.064), mat_idx=0, chamfer=0.018, segments=2)
        # 两侧与床尾平整利落 90° 折角下垂侧裙
        for sign in (-1.0, 1.0):
            add_tech_box(bm, (-0.02, sign * 0.596, -0.158), (1.09, 0.028, 0.135), mat_idx=0, chamfer=0.008, segments=2)
        add_tech_box(bm, (-0.558, 0.0, -0.158), (0.028, 1.21, 0.135), mat_idx=0, chamfer=0.008, segments=2)
        # 靠近枕头侧挺括平直的反折冰白折边
        add_tech_box(bm, (0.43, 0.0, -0.054), (0.18, 1.216, 0.018), mat_idx=1, chamfer=0.006, segments=2)
        # 床尾几何折面炭灰机能压毯带（Tech runner）
        add_tech_box(bm, (-0.34, 0.0, -0.053), (0.30, 1.224, 0.018), mat_idx=2, chamfer=0.006, segments=1)
        for sign in (-1.0, 1.0):
            add_tech_box(bm, (-0.34, sign * 0.606, -0.150), (0.30, 0.018, 0.145), mat_idx=2, chamfer=0.005, segments=1)
        finalize_object_mesh(obj, bm, [m_navy, m_light, m_charcoal, m_sec])

    # bed_pillow_north / south (loc: [0.49, ±0.26, 0.69])
    for p_name in ('bed_pillow_north', 'bed_pillow_south'):
        pillow = bpy.data.objects.get(p_name)
        if pillow:
            bm = bmesh.new()
            # 利落楔形人体工学记忆棉科技主枕（低矮修长、棱线干净）
            add_tech_box(
                bm,
                (0.06, 0.0, -0.095),
                (0.28, 0.48, 0.095),
                mat_idx=0,
                chamfer=0.020,
                segments=2,
                rot_euler=(0.0, math.radians(-14.0), 0.0),
                taper_top_x=0.88,
            )
            # 前排扁平几何条形机能腰枕
            add_tech_box(
                bm,
                (-0.11, 0.0, -0.125),
                (0.16, 0.40, 0.065),
                mat_idx=1,
                chamfer=0.014,
                segments=2,
                rot_euler=(0.0, math.radians(-8.0), 0.0),
            )
            finalize_object_mesh(pillow, bm, [m_light, m_charcoal])


# ==============================================================================
# 2. 创战纪悬臂外骨骼模块化科技沙发（sofa_root）
# ==============================================================================
def upgrade_scifi_sofa() -> None:
    m_black = get_mat('M_BlackMetal')
    m_graphite = get_mat('M_GraphiteMetal')
    m_cyan = get_mat('M_Emit_Cyan')
    m_charcoal = get_mat('M_Fabric_Charcoal')
    m_sec = get_mat('M_Fabric_Secondary')
    m_navy = get_mat('M_Bedding_Navy')

    # sofa_base (loc: [0.0, 0.0, 0.27], orig dim: [2.30, 0.76, 0.34])
    obj = bpy.data.objects.get('sofa_base')
    if obj:
        bm = bmesh.new()
        # 1) 哑光黑内缩机械承重横梁
        add_tech_box(bm, (0.0, -0.02, -0.095), (2.06, 0.62, 0.075), mat_idx=0, chamfer=0.012, segments=1)
        # 2) 45° 斜切阳极氧化钛灰悬浮装甲下底盘
        add_tech_box(bm, (0.0, 0.01, -0.015), (2.30, 0.78, 0.11), mat_idx=1, chamfer=0.020, segments=1)
        # 3) 上层深炭灰几何承托座面
        add_tech_box(bm, (0.0, 0.01, 0.065), (2.22, 0.75, 0.07), mat_idx=2, chamfer=0.012, segments=1)
        # 4) 前沿贯穿式 TRON 冰青色极细激光导光线
        add_tech_box(bm, (0.0, 0.402, -0.015), (2.12, 0.006, 0.008), mat_idx=3)
        finalize_object_mesh(obj, bm, [m_black, m_graphite, m_charcoal, m_cyan])

    # sofa_foot_*：斜掠式机甲刀锋金属支脚（Blade skid legs）
    for foot_name in ('sofa_foot_01_01', 'sofa_foot_01_02', 'sofa_foot_02_01', 'sofa_foot_02_02'):
        foot = bpy.data.objects.get(foot_name)
        if foot:
            bm = bmesh.new()
            sx = -1.0 if '01_' in foot_name else 1.0
            add_tech_box(
                bm,
                (0.0, 0.0, -0.005),
                (0.032, 0.12, 0.165),
                mat_idx=0,
                chamfer=0.006,
                segments=1,
                rot_euler=(0.0, math.radians(sx * 12.0), 0.0),
            )
            add_tech_box(bm, (sx * 0.015, 0.0, -0.084), (0.055, 0.14, 0.012), mat_idx=1, chamfer=0.003, segments=1)
            finalize_object_mesh(foot, bm, [m_graphite, m_black])

    # sofa_armrest_left / right (loc: [±1.05, 0.0, 0.48], orig dim: [0.22, 0.76, 0.50])
    for sign, a_name in ((-1.0, 'sofa_armrest_left'), (1.0, 'sofa_armrest_right')):
        arm = bpy.data.objects.get(a_name)
        if arm:
            bm = bmesh.new()
            # 外侧硬朗 45° 斜切钛灰装甲护翼板（外硬内软的科幻工业对比）
            add_tech_box(bm, (sign * 0.072, 0.01, -0.015), (0.062, 0.80, 0.43), mat_idx=1, chamfer=0.016, segments=1)
            # 外侧护甲黑色凹槽饰板 + 青色微型状态灯条
            add_tech_box(bm, (sign * 0.102, 0.02, 0.01), (0.008, 0.56, 0.16), mat_idx=0, chamfer=0.003, segments=1)
            add_tech_box(bm, (sign * 0.106, 0.16, 0.01), (0.004, 0.14, 0.007), mat_idx=3)
            # 内侧与顶面挺括几何微倒角软垫扶手
            add_tech_box(bm, (-sign * 0.022, 0.01, 0.01), (0.14, 0.77, 0.44), mat_idx=2, chamfer=0.018, segments=2)
            finalize_object_mesh(arm, bm, [m_black, m_graphite, m_charcoal, m_cyan])

    # sofa_cushion_left / right (loc: [±0.51, 0.07, 0.52], orig dim: [0.92, 0.58, 0.20])
    for sign, c_name in ((-1.0, 'sofa_cushion_left'), (1.0, 'sofa_cushion_right')):
        cush = bpy.data.objects.get(c_name)
        if cush:
            bm = bmesh.new()
            # 低剖面平整挺括几何方坐垫（告别圆墩子）
            add_tech_box(bm, (sign * 0.015, 0.01, -0.065), (0.935, 0.64, 0.135), mat_idx=0, chamfer=0.018, segments=2)
            # 侧边利落折角薄靠枕（紧贴扶手内侧）
            add_tech_box(
                bm,
                (sign * 0.34, -0.04, 0.10),
                (0.075, 0.36, 0.24),
                mat_idx=1,
                chamfer=0.014,
                segments=2,
                rot_euler=(0.0, math.radians(-sign * 14.0), 0.0),
            )
            finalize_object_mesh(cush, bm, [m_sec, m_navy])

    # sofa_backrest (loc: [0.0, -0.30, 0.70], orig dim: [2.18, 0.24, 0.64]) -> +Y 朝客厅内
    obj = bpy.data.objects.get('sofa_backrest')
    if obj:
        bm = bmesh.new()
        # 后部钛灰硬壳外骨骼背甲 + 黑色顶压条
        add_tech_box(bm, (0.0, -0.065, -0.055), (2.24, 0.095, 0.48), mat_idx=1, chamfer=0.018, segments=1)
        add_tech_box(bm, (0.0, -0.065, 0.19), (2.20, 0.105, 0.028), mat_idx=0, chamfer=0.006, segments=1)
        # 左右两块挺括平整 10° 微倾梯形几何靠背垫
        for sign in (-1.0, 1.0):
            add_tech_box(
                bm,
                (sign * 0.48, 0.045, -0.01),
                (0.92, 0.135, 0.42),
                mat_idx=2,
                chamfer=0.018,
                segments=2,
                rot_euler=(math.radians(-10.0), 0.0, 0.0),
                taper_top_y=0.82,
            )
        finalize_object_mesh(obj, bm, [m_black, m_graphite, m_charcoal])


# ==============================================================================
# 3. 赛博机甲智能装备舱高柜（wardrobe_root —— Smart Cyber Locker）
# ==============================================================================
def upgrade_scifi_wardrobe() -> None:
    m_black = get_mat('M_BlackMetal')
    m_graphite = get_mat('M_GraphiteMetal')
    m_panel = get_mat('M_Wall_Panel')
    m_obsidian = get_mat('M_Screen_Dark')
    m_cyan = get_mat('M_Emit_Cyan')

    # wardrobe_shell (loc: [-0.01, 0.0, 1.14], orig dim: [0.50, 1.18, 2.28]) -> -X 面向室内
    obj = bpy.data.objects.get('wardrobe_shell')
    if obj:
        bm = bmesh.new()
        # 1) 底部内缩哑光黑机械底座 + 接地青色极细光条
        add_tech_box(bm, (0.02, 0.0, -1.08), (0.46, 1.12, 0.12), mat_idx=0, chamfer=0.010, segments=1)
        add_tech_box(bm, (-0.212, 0.0, -1.125), (0.006, 1.02, 0.007), mat_idx=3)
        # 2) 45° 斜切重工石墨钛灰主装甲舱体
        add_tech_box(bm, (0.01, 0.0, 0.03), (0.50, 1.18, 2.12), mat_idx=1, chamfer=0.018, segments=1)
        # 3) 左右两侧前掠式机械护翼立柱 + 顶部斜切传感器冠顶舱眉
        for sign in (-1.0, 1.0):
            add_tech_box(bm, (-0.025, sign * 0.585, 0.03), (0.55, 0.036, 2.14), mat_idx=1, chamfer=0.008, segments=1)
            # 侧护翼竖向极细青色导光刻槽
            add_tech_box(bm, (-0.301, sign * 0.585, 0.02), (0.005, 0.006, 1.68), mat_idx=3)
        add_tech_box(bm, (-0.030, 0.0, 1.105), (0.56, 1.206, 0.065), mat_idx=0, chamfer=0.012, segments=1)
        # 4) 8mm 中缝背后的哑光黑内衬深槽
        add_tech_box(bm, (-0.235, 0.0, -0.04), (0.02, 0.06, 1.94), mat_idx=0)
        finalize_object_mesh(obj, bm, [m_black, m_graphite, m_panel, m_cyan])

    # wardrobe_door_north (+0.29) / south (-0.29) (loc: [-0.285, ±0.29, 1.08], orig dim: [0.045, 0.53, 1.92])
    for sign, d_name in ((1.0, 'wardrobe_door_north'), (-1.0, 'wardrobe_door_south')):
        door = bpy.data.objects.get(d_name)
        if door:
            bm = bmesh.new()
            cy = -sign * 0.006
            # 1) 45° 精密斜切装甲舱门基板（中缝留 8mm 深黑机械缝隙）
            add_tech_box(bm, (0.005, cy, 0.0), (0.030, 0.554, 1.92), mat_idx=2, chamfer=0.007, segments=1)
            # 2) 上半部嵌入式黑曜石智能视窗/状态触控面板 + 哑光黑铝合金精密压框
            add_tech_box(bm, (-0.011, cy, 0.34), (0.010, 0.46, 0.96), mat_idx=0, chamfer=0.004, segments=1)
            add_tech_box(bm, (-0.015, cy, 0.34), (0.006, 0.43, 0.93), mat_idx=3, chamfer=0.002, segments=1)
            # 3) 中部水平机甲装甲分割槽横梁
            add_tech_box(bm, (-0.012, cy, -0.21), (0.012, 0.554, 0.028), mat_idx=0, chamfer=0.004, segments=1)
            # 4) 下半部精密战术散热百叶风道阵列（Horizontal Tech Louvers，彻底取代老式竖木条！）
            add_tech_box(bm, (-0.010, cy, -0.58), (0.008, 0.46, 0.54), mat_idx=0, chamfer=0.003, segments=1)
            for lv in range(7):
                lz = -0.37 - lv * 0.068
                add_tech_box(
                    bm,
                    (-0.015, cy, lz),
                    (0.008, 0.42, 0.022),
                    mat_idx=1,
                    rot_euler=(0.0, math.radians(18.0), 0.0),
                )
            finalize_object_mesh(door, bm, [m_black, m_graphite, m_panel, m_obsidian])

    # wardrobe_handle_north / south (loc: [-0.318, ±0.10, 1.08])
    for sign, h_name in ((1.0, 'wardrobe_handle_north'), (-1.0, 'wardrobe_handle_south')):
        handle = bpy.data.objects.get(h_name)
        if handle:
            bm = bmesh.new()
            # 嵌入式电子战术扣手：黑色凹槽背盒 + 45° 斜切钛灰拨杆 + 内嵌青色指纹识别导光线
            add_tech_box(bm, (0.010, 0.0, 0.0), (0.014, 0.036, 0.42), mat_idx=0, chamfer=0.003, segments=1)
            add_tech_box(bm, (-0.004, -sign * 0.005, 0.0), (0.014, 0.016, 0.38), mat_idx=1, chamfer=0.003, segments=1)
            add_tech_box(bm, (0.002, sign * 0.010, 0.0), (0.004, 0.004, 0.32), mat_idx=2)
            finalize_object_mesh(handle, bm, [m_black, m_graphite, m_cyan])

    # wardrobe_status_light (loc: [-0.32, 0.0, 2.10])
    obj = bpy.data.objects.get('wardrobe_status_light')
    if obj:
        bm = bmesh.new()
        # 舱眉精密三段式光学阵列指示条
        add_tech_box(bm, (0.006, 0.0, 0.0), (0.022, 1.02, 0.024), mat_idx=0, chamfer=0.004, segments=1)
        add_tech_box(bm, (-0.006, 0.0, 0.0), (0.005, 0.64, 0.007), mat_idx=1)
        for sign in (-1.0, 1.0):
            add_tech_box(bm, (-0.006, sign * 0.41, 0.0), (0.005, 0.11, 0.007), mat_idx=1)
        finalize_object_mesh(obj, bm, [m_black, m_cyan])


# ==============================================================================
# 4. Blender 静态书本（book_unit_01..35）：严格落底贴合层板，科技档案册风格
# ==============================================================================
def restore_book_baseline() -> dict[str, Vector]:
    dims_map: dict[str, Vector] = {}
    if not BASELINE_BLEND.exists():
        return dims_map
    with bpy.data.libraries.load(str(BASELINE_BLEND), link=False) as (data_from, data_to):
        data_to.objects = [n for n in data_from.objects if n.startswith('book_unit_')]
    for ref_obj in data_to.objects:
        if ref_obj is None:
            continue
        base_name = ref_obj.name.split('.')[0]
        dims_map[base_name] = ref_obj.dimensions.copy()
        target = bpy.data.objects.get(base_name)
        if target is not None and target is not ref_obj:
            target.rotation_mode = ref_obj.rotation_mode
            target.rotation_euler = ref_obj.rotation_euler.copy()
            target.rotation_quaternion = ref_obj.rotation_quaternion.copy()
        bpy.data.objects.remove(ref_obj, do_unlink=True)
    return dims_map


def upgrade_grounded_single_books() -> int:
    dims_map = restore_book_baseline()
    page_mat = get_mat('M_Book_Pages', (0.82, 0.85, 0.89, 1.0), roughness=0.78, metallic=0.05)
    cyan_mat = get_mat('M_Emit_Cyan')

    books = [o for o in bpy.data.objects if o.type == 'MESH' and o.name.startswith('book_unit_')]
    books.sort(key=lambda o: o.name)

    for idx, obj in enumerate(books):
        shelf_idx = min(4, idx // 7)
        shelf_top_z = SHELF_TOP_Z[shelf_idx]

        orig_dims = dims_map.get(obj.name, obj.dimensions)
        depth = max(float(orig_dims.x), 0.22) * 0.94
        thickness = min(0.056, max(0.038, float(orig_dims.y) * 0.42))
        orig_top_z = float(obj.location.z) + float(orig_dims.z) * 0.5
        local_bottom_z = shelf_top_z - float(obj.location.z)
        local_top_z = orig_top_z - float(obj.location.z)
        height = max(0.22, local_top_z - local_bottom_z)
        cz = (local_bottom_z + local_top_z) * 0.5

        cover_mat = obj.data.materials[0] if obj.data.materials else get_mat('M_Book_Blue')
        bm = bmesh.new()

        cover_t = 0.0038
        spine_t = 0.0055
        overhang_z = 0.0042
        overhang_x = 0.0040

        add_tech_box(bm, (-depth / 2 + spine_t / 2, 0.0, cz), (spine_t, thickness, height), mat_idx=0, chamfer=0.0016, segments=1)
        board_depth = depth - spine_t * 0.8
        board_cx = spine_t * 0.4 + 0.001
        side_y = thickness / 2.0 - cover_t / 2.0
        for sign in (-1.0, 1.0):
            add_tech_box(bm, (board_cx, sign * side_y, cz), (board_depth - 0.002, cover_t, height), mat_idx=0)

        page_t = max(0.016, thickness - cover_t * 2.15)
        page_d = max(0.10, depth - spine_t - overhang_x)
        page_h = max(0.16, height - overhang_z * 2.0)
        page_cx = (-depth / 2.0 + spine_t) + page_d / 2.0
        add_tech_box(bm, (page_cx, 0.0, cz), (page_d, page_t, page_h), mat_idx=1)

        spine_front_x = -depth / 2.0 - 0.0004
        for z_ratio in (-0.36, 0.36):
            add_tech_box(bm, (spine_front_x, 0.0, cz + height * z_ratio), (0.0014, thickness * 0.70, 0.0020), mat_idx=2)

        finalize_object_mesh(obj, bm, [cover_mat, page_mat, cyan_mat])

    return len(books)


def export_lighting_glb() -> int:
    OUTPUT_GLB.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    for obj in bpy.context.scene.objects:
        if (
            not obj.hide_viewport
            and not obj.hide_render
            and not obj.get('collider')
            and not obj.name.startswith('collider_')
            and obj.type in {'MESH', 'EMPTY'}
        ):
            obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUTPUT_GLB),
        use_selection=True,
        export_format='GLB',
        export_apply=True,
        export_yup=True,
        export_cameras=False,
        export_lights=False,
        export_materials='EXPORT',
    )
    bpy.ops.object.select_all(action='DESELECT')
    return OUTPUT_GLB.stat().st_size


if __name__ == '__main__':
    filepath = Path(bpy.data.filepath)
    upgrade_scifi_bed()
    upgrade_scifi_sofa()
    upgrade_scifi_wardrobe()
    book_count = upgrade_grounded_single_books()
    bpy.context.view_layer.update()
    bpy.ops.wm.save_as_mainfile(filepath=str(filepath), compress=True)
    exported_bytes = export_lighting_glb() if filepath == LIGHTING_BLEND else 0
    print(f'UPGRADED_SCIFI_FURNITURE_OK BOOKS={book_count} FILE={filepath.name} GLB_BYTES={exported_bytes}')
