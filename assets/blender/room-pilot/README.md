# 首页西北工作区样板

[可编辑工程](../room-pilot.blend) · [基线副本](baseline.blend) · [节点与相机清单](baseline.json) · [计划索引](../../../docs/plans/README.md)

## Blender Cycles 预览

预览图、试烘图和几何 GLB 属于评审中间产物，不入库，由下文的复现命令输出到本目录。彩色视角包括西北工作区、首页全景、三联屏和第六层抽屉拉出 20 厘米，灰模另有服务器、侧前方和托盘视角。

彩色图使用 1680 × 759、20 采样。全景、工作区和服务器按首页配置换算垂直 FOV 与相机坐标。侧前方和托盘视角仅用于检查模型。预览脚本读取首页原材质色表，补齐西墙，模拟灯光和屏幕亮度。城市窗景、屏幕内容、部署状态及页面界面由浏览器生成。木板与原地面分界位于房间中心线。

## 资产与绑定

基于 e403a68 和 Blender 5.1.2。原版与工作副本重新导出的 GLB 在节点、几何位置、法线、索引和材质上相同。4 个网格的基础 UV 最大差值为 5.96 × 10⁻⁸。清单使用 Three.js 米制坐标，矩阵按列存储。

| 指标 | 原版 | 样板 |
| --- | ---: | ---: |
| 文件字节 | 2,237,224 | 3,856,876 |
| 节点 | 305 | 333 |
| 网格 | 288 | 316 |
| 索引三角形 | 31,416 | 41,752 |
| 材质 | 25 | 37 |
| 内嵌底色贴图 | 0 | 4 |

- 样板回读覆盖 17 个分区根节点、4 块屏幕、35 本书、8 个抽屉和 16 个灯面。80 个名称均唯一，父级和世界矩阵与原版一致，矩阵容差为 10⁻⁶。五个脚轮最低点均为 0 米。
- 抽屉沿 Three.js 局部 +Z 移动 0.2 米，拉手、散热面和托盘是对应抽屉的子节点。双灯列固定在机柜右侧。第六层图使用独立副本模拟行程。
- 北墙由 nw_wall 开洞，两个竖向分隔位于 X = −1.83 和 −0.53 米，窗框与灯槽随模型导出。接入样板时由 RoomEnvelope 提供西墙和东墙，WindowScene 只绘制窗景。原版加载路径仍使用原墙与窗框。
- floor_base 顶面按中心线分区，西北面使用 Boards。Oak、Boards、Weave 和 Vent 均为脚本生成的 sRGB 贴图，已打包进工程并内嵌到 GLB，使用 TEXCOORD_0。
- `probe` 视角输出 512 × 512、32 采样的地面试烘 PNG 与线性 EXR，只含漫反射直接光与间接光，排除底色、抽屉、书本及状态灯。临时 UV 只覆盖西北地面，左下角对应 Blender (−3.6, 0)，右上角对应 (0, 3.65)。试烘仅用于确认窗格与桌脚投影方向，正式光照见双光照样板。

## 复现

用 [建模模块](../../../scripts/blender/room_pilot.py) 操作基线的独立副本。先保留当前工程，将 baseline.blend 复制为工程目录下的 room-pilot.blend，打开副本并通过 Blender MCP 核对文件与未保存状态。在 Blender Python 环境执行以下代码。

```python
import bpy
import runpy
from pathlib import Path

root = Path(bpy.data.filepath).parents[2]
pilot = runpy.run_path(str(root / "scripts/blender/room_pilot.py"))
pilot["build"]()
```

检查模型后保存副本，调用 `pilot["export"]()` 输出用于核对节点的 geometry.glb。已建模的工程可以单独调用导出函数。导出只包含可渲染的 Mesh 和 Empty，排除碰撞体、隐藏参考、相机和灯光。

[渲染脚本](../../../scripts/blender/render_room_pilot.py) 在独立进程中读取样板。以下命令从仓库根目录执行，渲染灯组、辅助西墙和试烘 UV 只存在于预览进程。

```sh
blender --background assets/blender/room-pilot.blend --python-exit-code 1 --python scripts/blender/render_room_pilot.py -- clay
blender --background assets/blender/room-pilot.blend --python-exit-code 1 --python scripts/blender/render_room_pilot.py -- day northwest desk drawer overview probe
blender --background assets/blender/room-pilot.blend --python-exit-code 1 --python scripts/blender/render_room_pilot.py -- night northwest desk drawer overview probe
```

## 双光照样板

[光照工程](../room-pilot-lighting.blend) · [分片源 GLB](../../../public/models/room-pilot/v1/room.glb) · [绑定清单](../../../public/models/room-pilot/v1/manifest.json) · [首页验证](#首页验证)

首页 `/`（[Homepage3DBanner](../../../src/components/cyberpunk/Homepage3DBanner.tsx)）与独立调试路由 `/preview/room`（[RoomScenePreview](../../../src/components/cyberpunk/RoomScenePreview.tsx)）统一通过 [LoadedSceneBanner](../../../src/components/cyberpunk/LoadedSceneBanner.tsx) 加载双光照 `v1` 场景，运行时不再加载旧版 `cyberpunk-homepage-room.glb`（仓库保留旧版 `.blend` 与 `.glb` 供建模基线与节点契约核对）。当前网页不请求整包 `room.glb`。几何和共享贴图走[分片清单](../../../public/models/room-pilot/v1/assembly/manifest.json)，烘焙光照仍来自原清单。分片失败不撤下已经显示的房间，可重试缺失部分；详见[网站分片](#网站分片渐进搭建)。

| 数据 | 日间 | 夜间 |
| --- | --- | --- |
| 2048 × 2048 漫反射光照 | [日间光照](../../../public/models/room-pilot/v1/day-light.png) | [夜间光照](../../../public/models/room-pilot/v1/night-light.png) |
| 512 × 256 环境反射 | [日间环境](../../../public/models/room-pilot/v1/day-env.png) | [夜间环境](../../../public/models/room-pilot/v1/night-env.png) |
| 线性光照还原倍率 | 4 | 20 |
| 线性环境还原倍率 | 8 | 8 |

光照工程将西北地面从 floor_base 拆为 nw_floor，保留其余地面，固化静态网格倒角。125 个静态网格的第二套 UV 共用一个图集。两个主题均为 Cycles 256 采样，4 次反弹，3 像素扩边。PNG 为 sRGB，Three.js 在解码后还原线性强度。光照纹理使用 TEXCOORD_1 和 flipY=false，关闭 mipmap 以限制跨岛采样。白色漫反射出射亮度转为辐照度时乘 π，静态模式下替换实时漫反射，保留随视角变化的高光和环境反射。活动件沿用实时光照。

### 实时朝南日光叠加（2026-12-16 朝向标准更新）

- **几何坐标 vs. 日光逻辑朝向**：GLB 模型仍沿用原有节点契约（开三格窗的 `nw_wall` 位于 Three.js `−Z` 侧），不修改已验证的节点名称与相机坐标；运行时日光计算模块 [sunLab.ts](../../../src/components/cyberpunk/sunLab.ts) 已将窗户逻辑朝向统一切换为**朝南（180°）**，避免低纬度或北窗在高角度/冬季难以形成自然穿窗光斑。
- **固定天文参数与实时定时器**：固定纬度 **南京 32.0°N**，按**东八区（UTC+8）**时间每 30 秒刷新太阳位置；全年季节赤纬平滑钳制在 **冬至（−23.44°）↔ 春分（0°）** 之间（不进入夏至正赤纬），保证全年均有清晰的斜射窗格光斑。
- **渲染叠加与自动回退**：日间且太阳位于地平线上方时，[roomPilot.ts](../../../src/components/cyberpunk/roomPilot.ts) 通过 `uDirectDiffuseMix` 将实时太阳直射光与 2048 × 2048 实时阴影叠加在 35% 强度的烘焙环境底光之上，并由 `RoomEnvelope` 临时闭合屋顶与南墙防漏光；当切换为**夜间模式**、用户手动关闭实时光、或**日间模式下太阳已落至地平线下**时，自动回退为原有静态烘焙光，防止室内漆黑。
- **入口交互**：首页 `/` 在日间模式默认开启实时日光并在右上角提供 `☀ 实时日光` 开关（夜间模式隐藏且不可切换）；`/preview/room` 去掉首屏文字遮罩并提供精简版日光调试台（支持拖动东八区时间、自动播放一天和切换冬至↔春分季节）。

从 P1 独立副本重建时，在没有同名 P2 文件的工作目录中使用 Blender MCP 调用 [prepare_room_lighting.py](../../../scripts/blender/prepare_room_lighting.py) 的 `prepare()`。该函数在新工程中展开 UV 并导出房间。随后运行以下命令，[烘焙模块](../../../scripts/blender/bake_room_lighting.py) 复用预览灯组，[清单脚本](../../../scripts/blender/room_pilot_manifest.py) 依赖 NumPy。发布新样板时整体更新版本目录和加载入口。

```sh
blender --background assets/blender/room-pilot-lighting.blend --python-exit-code 1 --python scripts/blender/render_room_pilot.py -- day atlas
blender --background assets/blender/room-pilot-lighting.blend --python-exit-code 1 --python scripts/blender/render_room_pilot.py -- night atlas
python3 scripts/blender/room_pilot_manifest.py
```

## 首页验证

以下为 **2026-12-16 整包 GLB 版本的历史基线**，不是新版分片、远景或书架的验收成绩。当天在用户手动启动的 `next dev`（3000 端口）上执行。桌面 Chrome 159，Apple M5（ANGLE Metal），CSS 视口 1680 × 759，DPR 1，刷新率 120 Hz。原始帧记录和截图不入库，结论以本节为准。

### 性能对照

日间冷缓存加载各 3 次。传输量为开发服务器压缩后的实际字节。

| 版本 | 就绪耗时（ms） | 中位数 | 传输量 |
| --- | --- | ---: | ---: |
| 原版 | 3266 / 2058 / 1883 | 2058 | 134,971 B |
| 样板 | 3125 / 2804 / 2373 | 2804 | 3,910,650 B |

预热后每段约 30 秒，静置与自由移动各 3 段。表中为帧间隔中位数 / 各段 P95，单位毫秒。

| 主题 | 动作 | 原版 | 样板 |
| --- | --- | --- | --- |
| 日间 | 静置 | 8.3 / 9.0、9.0、8.9 | 8.3 / 9.2、9.1、8.9 |
| 日间 | 移动 | 8.3 / 9.0、8.9、9.1 | 8.3 / 9.1、9.1、24.6 |
| 夜间 | 静置 | 16.7 / 25.1、25.1、25.0 | 16.7 / 25.0、25.1、25.0 |
| 夜间 | 移动 | 8.3 / 9.0、8.9、8.9 | 8.3 / 9.1、9.0、9.0 |

- 样板日间就绪中位数多约 746 ms，传输量多约 3.8 MB，主要来自 2048 × 2048 光照 PNG 与带底色贴图的 GLB。
- 日间移动第三段 P95 为 24.6 ms，其余两段为 9.1 ms，单次波动未复现。夜间静置两个版本的帧间隔相同。
- 未记录绘制调用、显存峰值和生产构建数据。

### 交互与资源

| 检查项 | 结果 |
| --- | --- |
| 三联屏数据 | 通过，提交、部署和文章数据正常显示 |
| 第六层抽屉 | 通过，拉出后切换昼夜，选中状态和部署卡片保留 |
| 昼夜往返 10 轮 | 通过，始终一个 Canvas，无上下文丢失，每轮 WebGL 纹理净增量回到 0 |
| 服务器聚焦与退出 | 通过，镜头飞至机柜，Esc 或「返回全景」回到全景，5 个热点恢复 |
| 390 × 844 移动端 | 通过，竖屏自动启用底部紧凑热点栏与响应式机位，5 个热点全部位于视口内且不遮挡文案，工作区三联屏完整入画并支持一键返回全景 |

### 异常与回退

通过暂时移走 `public/models/room-pilot/v1/` 中的光照 PNG 返回 404 模拟加载失败，测试后已恢复并按 SHA-256 核对原文件。

| 场景 | 结果 |
| --- | --- |
| 首次加载缺失光照 | 通过，SRI 校验拦截异常资源并记录错误，不伪装成加载成功、不混用旧版模型 |
| 切换时缺失夜间光照 | 通过，站点界面进入夜间，3D 保留完整日间场景，未出现混搭 |
| 恢复资源后重试 | 通过，再次切到夜间时重新请求光照并完整切换 |
| 独立预览路由 | 通过，`/preview/room` 内置顶部昼夜切换栏与精简版朝南实时日光调试台（已去文字遮罩），与首页 `/` 共享同一套场景组件 |

### 未验证

- 真实手机、生产构建和 CDN 下的加载与帧率。
- 绘制调用、显存峰值及后续其余分区细化后的全屋性能预算。

## 网站分片（渐进搭建）

编辑和烘焙仍以既有 .blend 与 v1/room.glb 为源；不要在 Blender 主文件里为传输拆网格。重新导出 GLB 并更新原 manifest 后运行：

```sh
python3 scripts/blender/split_room_pilot.py
node --test scripts/blender/room-assembly.test.cjs
```

提交生成的 `public/models/room-pilot/v1/assembly/`。初次访问只请求无外部贴图的 floor.glb；其余按墙体、起居、工作台、服务器、书架、睡眠区、细节加载，至多预取两个几何分片。共享图片按内容寻址并做完整性校验，日/夜烘焙光照稍后单独应用，不阻挡首个可见几何。首屏使用的不是旧 room.glb。若修改场景根层级，请同步调整脚本分组；切勿在导出时丢失 UV1 或重命名交互节点。

在首页或 `/preview/room` 关闭浏览器缓存并限制网络速度，检查标题与城景在 0/8 时可见，地板从北侧向前铺开、墙体从墙脚向上展开，SVG 线稿随真实边缘移动。地板和墙体完成后，家具由底部开始激光显影。书架与服务器在对应分片显影后启用物件点击，MOSS 在房间搭建完毕后吊装，锁扣合拢并通电后右屏接入监控。可单独阻断一个分片再重试，核对已显影部分持续可用。开启减少动态效果偏好时，房间分片和 MOSS 直接显示在最终位置。

### 木质层板与织物软包

`room-pilot-lighting.blend` 是当前首页分片的可编辑源。六层书架使用沿长边展开的橡木纹，复用桌板贴图，并用 10 毫米倒角区分木层板与金属侧框。床枕与沙发坐垫由逐级收拢的截面形成鼓面，盖毯沿床尾和两侧垂下，保留压毯带。织物底色、OpenGL 法线和粗糙度来自 [Poly Haven Denim Fabric 05](https://polyhaven.com/a/denim_fabric_05)（CC0），分别以 512 × 512、512 × 512 和 256 × 256 随资产分发。织物平铺尺度为 0.3 米，底色保留昼夜调色，法线强度为 0.34。起居与睡眠区共用三张贴图。

| 首页分片指标 | 基线 `21ce027` | 木质层板与织物软包 |
| --- | ---: | ---: |
| GLB 几何分片合计 | 7,157,736 B | 7,059,188 B |
| 共享贴图合计 | 1,538,534 B | 1,592,777 B |
| 索引三角形 | 109,806 | 104,702 |
| glTF 绘制图元 | 441 | 441 |
| 光照图接收网格 | 137 | 137 |

从当前 `.blend` 导出候选，在临时目录验证后将整包 GLB、两份清单及分片同步进 `public/models/room-pilot/v1/`。光照接收网格、索引与 UV1 均保持一致，继续使用四张光照和环境图。Blender 5.1.2 重复导出时，基础 UV 存在约 2.4 × 10⁻⁷ 的浮点波动，因此每次都以当次 GLB 生成新清单与分片。分片 URL 根据内容哈希更新，初始地板请求保持 27,772 B，素材随应用镜像发布。

```sh
room_candidate=$(mktemp -d)
room_source=assets/blender/room-pilot-lighting.blend
blender --background "$room_source" --python-exit-code 1 \
  --python scripts/blender/prepare_room_lighting.py -- --export-glb "$room_candidate/room.glb"
cp public/models/room-pilot/v1/{day-light,night-light,day-env,night-env}.png "$room_candidate/"
python3 scripts/blender/room_pilot_manifest.py --directory "$room_candidate" --blend "$room_source"
python3 scripts/blender/split_room_pilot.py --directory "$room_candidate"
```

[软包建模脚本](../../../scripts/blender/refine_room_pilot.py)可以从 `21ce027` 的 `room-pilot-lighting.blend` 在独立目录重新生成工程与整包 GLB。分别用 `room_source` 指向旧工程和新工程，以固定分辨率、曝光和镜头比较日夜画面。

```sh
blender --background "$room_source" --python-exit-code 1 \
  --python scripts/blender/render_room_pilot.py -- day overview bookshelf sleep sofa \
  --size 1440 900 --samples 12 --output "$room_candidate/day"
blender --background "$room_source" --python-exit-code 1 \
  --python scripts/blender/render_room_pilot.py -- night overview bookshelf sleep sofa \
  --size 1440 900 --samples 12 --output "$room_candidate/night"
```

### 房外远景与原有室内机位

[ExteriorEnvironment](../../../src/components/cyberpunk/ExteriorEnvironment.tsx) 在 WebGL 准备后绘制 360° 城市、薄雾和透视网格。昼夜共享确定性楼群轮廓，夜间增加少量窗灯，窗洞直接看向这座城市。远景用一次背景绘制和运行时画布纹理。房间显影使用分片裁剪面和临时激光网格，与室外天气独立；光照和共享材质图片按需请求。

桌面、手机默认都使用[室内相机](../../../src/components/cyberpunk/roomCamera.ts)，透过真实窗洞及房间开口可以看到远景。城景随 WebGL 就绪显示，房间几何按分片显影，烘焙光照独立加载。五个分区镜头通过桌面热点或移动端导航进入。

夜间的[雨场](../../../src/components/cyberpunk/OutdoorRain.tsx)分布在房屋四周与屋顶上方的三维空间，不是贴在窗玻璃上的平面。房间内部连同墙边余量始终排除；雨线参与深度测试，家具和实墙能自然挡住窗外的雨。探索时远处粒子循环补位。最多 1280 条短线共用一个缓冲区、一次绘制，无雨图下载；白天、减少动态效果时不创建雨场，首屏移出视口后停止更新。

### 书架与回归

`library.glb` 到达前不要依赖已缓存的书架节点。没有真实文章列表、书架层位置未就绪，或对应层的动态书籍还没挂载时，保留 Blender 原书。只有已挂载真实文章书的对应层才替换静态书；移除后恢复。不根据合集的文章总数伪造书，不要求读者刷新。

- 资产一致性：`node --test scripts/blender/room-assembly.test.cjs`；队列、相机、书架分别见 `src/components/cyberpunk/{roomAssemblyQueue,roomCamera,bookshelfVisibility}.test.ts`，安装项目依赖后可用 `pnpm exec tsx --test src/components/cyberpunk/roomCamera.test.ts src/components/cyberpunk/bookshelfVisibility.test.ts` 检查后两项。
- 2026-12-23 分支验证：相机沿用室内机位回归，书架的 4 个用例通过，包括用真实拆分的 `library.glb` 验证挂载与恢复。在隔离 Chromium 阻断全部模型时，0/8 已能看到文字与城景。以上不能替代真机首次加载、生产 CDN 缓存/性能、或线上文章点击验收。
- 手工复核：新窗口禁用缓存，延迟地板和书架请求，分别确认“0/8 有城景”“地板先出现”“无需刷新即有书”；切换昼夜时观察窗洞与远景是否连续、Network 是否重复下载几何；手机点书架并返回总览，最后滚动到文章列表。
