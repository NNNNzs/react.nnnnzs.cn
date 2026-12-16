"""在独立的 Blender 进程内生成西北样板的双主题光照与反射。"""
from math import pi
from pathlib import Path
import runpy

import bpy
import numpy as np

COMMON = runpy.run_path(str(Path(__file__).with_name('prepare_room_lighting.py')))
OUT = COMMON['OUTPUT']
SIZE = 2048
SAMPLES = 256


def encode(image, path, scale):
    """线性 RGB 先缩放，再按标准 sRGB 编码为 PNG，避免烘入显示变换。"""
    w, h = image.size
    pixels = np.empty(w*h*4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    rgba = pixels.reshape(h, w, 4)
    rgb = rgba[:, :, :3]
    print(path.name, 'linear percentiles', np.percentile(rgb, [50, 90, 99, 99.9, 100]), flush=True)
    if not np.isfinite(rgb).all() or rgb.max() <= 0:
        raise ValueError('光照图没有有效数据')
    # 只平滑相近色值，保留窗格边界。3 像素扩边覆盖两次滤波。
    if w == SIZE:
        for _ in range(2):
            total = rgb.copy()
            weight = np.ones((h, w, 1), dtype=np.float32)
            for dx, dy in [(1, 0), (-1, 0), (0, 1), (0, -1)]:
                other = np.roll(rgb, (dx, dy), axis=(0, 1))
                diff = (rgb-other) / (.025 + .4*np.maximum(rgb, other))
                factor = np.exp(-np.mean(diff*diff, axis=2, keepdims=True))
                total += other * factor
                weight += factor
            rgb[:] = total / weight
    if rgb.max() > scale:
        raise ValueError(f'{path.name} 高光超出编码范围 {scale}')
    rgb[:] = np.clip(rgb / scale, 0, 1)
    rgb[:] = np.where(rgb <= .0031308, 12.92*rgb, 1.055*rgb**(1/2.4)-.055)
    rgba[:, :, 3] = 1
    encoded = bpy.data.images.new(path.stem, width=w, height=h, alpha=False)
    encoded.colorspace_settings.name = 'sRGB'
    encoded.pixels.foreach_set(pixels)
    encoded.file_format = 'PNG'
    encoded.filepath_raw = str(path)
    encoded.save()


def bake(scene, mode):
    if not bpy.app.background or scene.get('pilot_stage') != 'P2' or mode not in ('day', 'night'):
        raise RuntimeError('仅允许使用独立的 P2 工程和昼夜灯组')
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.refresh_devices()
    if any(d.type == 'METAL' and d.use for d in prefs.devices):
        scene.cycles.device = 'GPU'
    for obj in scene.objects:
        if obj.name.startswith(COMMON['MOVING']):
            obj.hide_render = True

    # 全景相机朝东，Three.js 等距柱状图中心对应 +X。
    camera = scene.camera
    camera.location = (-1.42, 1.35, 1.28)
    camera.rotation_euler = (pi/2, 0, -pi/2)
    camera.data.type = 'PANO'
    camera.data.panorama_type = 'EQUIRECTANGULAR'
    scene.render.resolution_x, scene.render.resolution_y = 512, 256
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '16'
    scene.render.filepath = str(Path(bpy.app.tempdir) / f'pilot-env-{mode}.exr')
    bpy.ops.render.render(write_still=True)
    encode(bpy.data.images.load(scene.render.filepath), OUT / f'{mode}-env.png', 8)

    targets = [o for o in scene.objects if o.get('pilot_lightmap')]
    bpy.ops.object.select_all(action='DESELECT')
    for obj in targets:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = scene.objects['nw_floor']
    # 临时合并仅用于一次性烘焙，导出文件保留全部独立节点。
    bpy.ops.object.join()
    mesh = bpy.context.object.data
    assert len(mesh.uv_layers) == 2 and mesh.uv_layers[1].name == COMMON['UV']
    mesh.uv_layers.active_index = 1
    mesh.uv_layers[0].active_render = True
    image = bpy.data.images.new('Irradiance', width=SIZE, height=SIZE, float_buffer=True)
    image.colorspace_settings.name = 'Non-Color'
    for mat in mesh.materials:
        nodes = mat.node_tree.nodes
        target = nodes.new('ShaderNodeTexImage')
        target.image = image
        nodes.active = target
    scene.cycles.samples = SAMPLES
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=3,
                        margin_type='EXTEND', uv_layer=COMMON['UV'], use_clear=True)
    encode(image, OUT / f'{mode}-light.png', 4 if mode == 'day' else 20)
