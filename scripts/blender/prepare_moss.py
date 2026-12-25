"""
将原始 MOSS 550W GLB 拆分为可动机械臂层级、优化面数与 WebP 贴图并导出：
- Blender 工程：assets/blender/moss-550w.blend
- 压缩版 GLB：public/models/moss/moss-550w.glb

运行方式：
  /Applications/Blender.app/Contents/MacOS/Blender --background --python-exit-code 1 --python scripts/blender/prepare_moss.py
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

REPO_ROOT = Path(__file__).resolve().parents[2]
SOURCE_GLB = Path("/Users/nnnnzs/Downloads/the_wandering_earth_-_moss_550w.glb")
OUT_BLEND = REPO_ROOT / "assets/blender/moss-550w.blend"
OUT_GLB = REPO_ROOT / "public/models/moss/moss-550w.glb"
SCRATCH_DIR = Path("/Users/nnnnzs/.gemini/antigravity/brain/12f0f12e-255b-482c-bd66-8e546db44265/scratch")

# 实测原模型（Blender Z-up 世界坐标）中的关键机械轴心：
# 顶部底座最上表面 Z ≈ 1.1688，整体平移使顶部安装面贴合 Z = 0，且顶轴位于 X=0, Y=0
TOP_BEARING_WORLD = Vector((-0.0045, -0.2258, 0.9995))
CEILING_Z = 1.1688
ROOT_OFFSET = Vector((-TOP_BEARING_WORLD.x, -TOP_BEARING_WORLD.y, -CEILING_Z))

# 平移后的各关节局部坐标（相对于 MOSS_Root 原点）：
YAW_JOINT_POS = TOP_BEARING_WORLD + ROOT_OFFSET  # (0, 0, -0.1693)
COLUMN_JOINT_POS = Vector((0.4121, -0.2258, 0.6620)) + ROOT_OFFSET  # 竖杆波纹管上端接口
HEAD_PITCH_POS = Vector((0.1941, -0.2258, 0.1698)) + ROOT_OFFSET  # 机身侧面俯仰轴

# 按 Z 高度切分 Moss_arm 的阈值（原模型世界坐标）
Z_SPLIT_MOUNT = 0.996   # Z >= 0.996 -> 顶部固定底座
Z_SPLIT_COLUMN = 0.662  # 0.662 <= Z < 0.996 -> 第一级水平悬臂+上圆柱；Z < 0.662 -> 竖杆+波纹管+肘部支架


def bake_world_and_shift(obj: bpy.types.Object, shift: Vector) -> None:
    """将对象世界变换固化到网格顶点，并叠加整体平移，重置对象变换为单位矩阵。"""
    mat = Matrix.Translation(shift) @ obj.matrix_world
    obj.data.transform(mat)
    obj.parent = None
    obj.matrix_world = Matrix.Identity(4)


def split_arm_by_z(arm_obj: bpy.types.Object) -> tuple[bpy.types.Object, bpy.types.Object, bpy.types.Object]:
    """按机械结构高度将 Moss_arm 拆分为底座、悬臂、下竖杆三个独立网格，保留全部材质与 UV。"""
    src_mesh = arm_obj.data
    z_mount = Z_SPLIT_MOUNT + ROOT_OFFSET.z
    z_col = Z_SPLIT_COLUMN + ROOT_OFFSET.z

    def build_part(name: str, predicate) -> bpy.types.Object:
        bm = bmesh.new()
        bm.from_mesh(src_mesh)
        bm.faces.ensure_lookup_table()
        to_delete = [f for f in bm.faces if not predicate(f.calc_center_median())]
        bmesh.ops.delete(bm, geom=to_delete, context='FACES')
        # 清理孤立顶点
        loose_verts = [v for v in bm.verts if not v.link_faces]
        if loose_verts:
            bmesh.ops.delete(bm, geom=loose_verts, context='VERTS')
        new_mesh = bpy.data.meshes.new(name)
        bm.to_mesh(new_mesh)
        bm.free()
        for mat in src_mesh.materials:
            new_mesh.materials.append(mat)
        new_mesh.update()
        new_obj = bpy.data.objects.new(name, new_mesh)
        bpy.context.collection.objects.link(new_obj)
        return new_obj

    mount_obj = build_part("MOSS_CeilingMount_Mesh", lambda c: c.z >= z_mount)
    upper_obj = build_part("MOSS_UpperArm_Mesh", lambda c: z_col <= c.z < z_mount)
    fore_obj = build_part("MOSS_ForeArm_Mesh", lambda c: c.z < z_col)

    # 在竖杆波纹管上端增加一根内插金属伸缩活塞柱，确保竖杆下探伸缩时不会露出缝隙
    piston_bm = bmesh.new()
    piston_bm.from_mesh(fore_obj.data)
    piston_center = Vector((COLUMN_JOINT_POS.x, COLUMN_JOINT_POS.y, z_col + 0.045))
    bmesh.ops.create_cone(
        piston_bm,
        cap_ends=True,
        cap_tris=False,
        segments=20,
        radius1=0.056,
        radius2=0.056,
        depth=0.13,
        matrix=Matrix.Translation(piston_center),
    )
    piston_bm.to_mesh(fore_obj.data)
    piston_bm.free()
    fore_obj.data.update()

    bpy.data.objects.remove(arm_obj, do_unlink=True)
    return mount_obj, upper_obj, fore_obj


def reorigin_mesh_to_point(obj: bpy.types.Object, origin_world: Vector) -> None:
    """将网格顶点平移，使对象的局部原点精确位于 origin_world，同时保持世界几何位置不变。"""
    obj.data.transform(Matrix.Translation(-origin_world))
    obj.location = origin_world


def apply_decimate(obj: bpy.types.Object, ratio: float) -> None:
    """保守减面，锁定 UV 和材质边界，不破坏贴图外观。"""
    if ratio >= 0.99:
        return
    mod = obj.modifiers.new(name="OptimizeMesh", type='DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.ratio = ratio
    mod.use_collapse_triangulate = False
    mod.delimit = {'UV', 'MATERIAL', 'SHARP'}
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def optimize_textures() -> dict[str, dict]:
    """
    识别各材质使用的贴图槽位：
    - Moss_Main / Moss_Annexes 的 baseColor & emissive 保留 1024（保证 H50 标识与红眼清晰）
    - 其余 Non-Color 贴图（normal / metallicRoughness / occlusion）与 Moss_Glass 贴图降采样到 512
    导出时统一使用 WebP（quality=82），在几乎无视觉差异下把 7.4MB PNG 压到 < 1MB。
    """
    keep_1024: set[str] = set()
    img_roles: dict[str, list[str]] = {}

    for mat in bpy.data.materials:
        if not mat.use_nodes or not mat.node_tree:
            continue
        for node in mat.node_tree.nodes:
            if node.type != 'TEX_IMAGE' or not node.image:
                continue
            img_name = node.image.name
            links = [l.to_socket.name for out in node.outputs for l in out.links]
            role = f"{mat.name}:{','.join(links) or 'unlinked'}"
            img_roles.setdefault(img_name, []).append(role)
            if mat.name in ("Moss_Main", "Moss_Annexes") and any(
                k in s for s in links for k in ("Base Color", "Emission")
            ):
                keep_1024.add(img_name)

    stats = {}
    for img in bpy.data.images:
        if img.size[0] == 0 or img.size[1] == 0:
            continue
        orig_size = list(img.size)
        if img.name not in keep_1024 and max(img.size) > 512:
            img.scale(512, 512)
        img.pack()
        stats[img.name] = {
            "orig": orig_size,
            "final": list(img.size),
            "roles": img_roles.get(img.name, []),
            "kept_1024": img.name in keep_1024,
        }
    return stats


def make_empty(name: str, location: Vector, parent: bpy.types.Object | None = None) -> bpy.types.Object:
    empty = bpy.data.objects.new(name, None)
    empty.empty_display_type = 'ARROWS'
    empty.empty_display_size = 0.08
    bpy.context.collection.objects.link(empty)
    if parent is not None:
        empty.parent = parent
        empty.location = location - parent.matrix_world.translation
    else:
        empty.location = location
    bpy.context.view_layer.update()
    return empty


def attach_mesh_to_parent(mesh_obj: bpy.types.Object, parent: bpy.types.Object) -> None:
    """将网格挂到父节点下，同时保持其世界几何位置不变。"""
    bpy.context.view_layer.update()
    world_pos = mesh_obj.matrix_world.translation.copy()
    mesh_obj.parent = parent
    mesh_obj.location = world_pos - parent.matrix_world.translation


def main() -> None:
    OUT_BLEND.parent.mkdir(parents=True, exist_ok=True)
    OUT_GLB.parent.mkdir(parents=True, exist_ok=True)
    SCRATCH_DIR.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SOURCE_GLB))

    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    by_key = {}
    for o in meshes:
        lname = o.name.lower()
        if "arm" in lname:
            by_key["arm"] = o
        elif "main" in lname:
            by_key["main"] = o
        elif "glass" in lname:
            by_key["glass"] = o
        elif "annex" in lname:
            by_key["annexes"] = o

    # 1. 固化世界变换并整体平移到标准安装原点（顶面 Z=0，顶轴 X=0, Y=0）
    for obj in by_key.values():
        bake_world_and_shift(obj, ROOT_OFFSET)

    # 删除导入时的旧空层级节点
    for obj in list(bpy.context.scene.objects):
        if obj.type != 'MESH':
            bpy.data.objects.remove(obj, do_unlink=True)

    # 2. 拆分机械臂为三段
    mount_obj, upper_obj, fore_obj = split_arm_by_z(by_key["arm"])
    main_obj = by_key["main"]
    glass_obj = by_key["glass"]
    annexes_obj = by_key["annexes"]
    main_obj.name = "MOSS_Main_Mesh"
    glass_obj.name = "MOSS_Glass_Mesh"
    annexes_obj.name = "MOSS_Annexes_Mesh"

    # 3. 温和减面（高挂墙角不可见的底座螺丝多减，核心机身和玻璃基本保留）
    apply_decimate(mount_obj, 0.35)
    apply_decimate(upper_obj, 0.65)
    apply_decimate(fore_obj, 0.65)
    apply_decimate(main_obj, 0.78)
    apply_decimate(annexes_obj, 0.80)
    # glass_obj 只有 ~1020 面，保持原样避免折射/高光变形

    # 4. 重设每个网格的局部原点到对应关节中心
    reorigin_mesh_to_point(mount_obj, Vector((0.0, 0.0, 0.0)))
    reorigin_mesh_to_point(upper_obj, YAW_JOINT_POS)
    reorigin_mesh_to_point(fore_obj, COLUMN_JOINT_POS)
    reorigin_mesh_to_point(main_obj, HEAD_PITCH_POS)
    reorigin_mesh_to_point(glass_obj, HEAD_PITCH_POS)
    reorigin_mesh_to_point(annexes_obj, HEAD_PITCH_POS)

    # 5. 建立清晰可动画的机械父子层级
    # MOSS_Root (0,0,0 = 顶部底座上表面中心)
    # ├── MOSS_CeilingMount_Mesh (固定在天花板/墙角)
    # └── MOSS_YawJoint (顶轴，绕 Z 水平旋转)
    #     ├── MOSS_UpperArm_Mesh
    #     └── MOSS_ColumnJoint (竖杆波纹管轴，可绕 Z 二级偏航 + 沿 Z 上下伸缩)
    #         ├── MOSS_ForeArm_Mesh
    #         └── MOSS_HeadPitchJoint (机身侧轴，绕 X 俯仰抬头/低头)
    #             ├── MOSS_Main_Mesh
    #             ├── MOSS_Glass_Mesh
    #             └── MOSS_Annexes_Mesh
    root_empty = make_empty("MOSS_Root", Vector((0.0, 0.0, 0.0)))
    yaw_joint = make_empty("MOSS_YawJoint", YAW_JOINT_POS, root_empty)
    col_joint = make_empty("MOSS_ColumnJoint", COLUMN_JOINT_POS, yaw_joint)
    head_joint = make_empty("MOSS_HeadPitchJoint", HEAD_PITCH_POS, col_joint)

    attach_mesh_to_parent(mount_obj, root_empty)
    attach_mesh_to_parent(upper_obj, yaw_joint)
    attach_mesh_to_parent(fore_obj, col_joint)
    attach_mesh_to_parent(main_obj, head_joint)
    attach_mesh_to_parent(glass_obj, head_joint)
    attach_mesh_to_parent(annexes_obj, head_joint)

    # 6. 优化贴图分辨率并打包
    tex_stats = optimize_textures()

    # 7. 保存 Blender 工程文件
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT_BLEND))

    # 8. 导出 WebP 压缩版 GLB（无需 Draco，Three.js 原生 GLTFLoader 直接支持）
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
        export_format='GLB',
        export_image_format='WEBP',
        export_image_quality=82,
        export_apply=True,
        export_yup=True,
        export_normals=True,
        export_texcoords=True,
        export_materials='EXPORT',
    )

    # 9. 输出统计摘要
    mesh_stats = {}
    total_tris = 0
    for obj in [mount_obj, upper_obj, fore_obj, main_obj, glass_obj, annexes_obj]:
        tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
        total_tris += tris
        mesh_stats[obj.name] = {"verts": len(obj.data.vertices), "tris": tris}

    summary = {
        "source_bytes": SOURCE_GLB.stat().st_size,
        "output_glb_bytes": OUT_GLB.stat().st_size,
        "output_glb_mb": round(OUT_GLB.stat().st_size / 1024 / 1024, 3),
        "reduction_pct": round((1 - OUT_GLB.stat().st_size / SOURCE_GLB.stat().st_size) * 100, 1),
        "total_tris": total_tris,
        "meshes": mesh_stats,
        "joints_blender_zup": {
            "MOSS_Root": [0, 0, 0],
            "MOSS_YawJoint": [round(v, 4) for v in YAW_JOINT_POS],
            "MOSS_ColumnJoint": [round(v, 4) for v in COLUMN_JOINT_POS],
            "MOSS_HeadPitchJoint": [round(v, 4) for v in HEAD_PITCH_POS],
        },
        "textures": tex_stats,
    }
    (SCRATCH_DIR / "moss_optimized_summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False))
    print(json.dumps(summary, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
