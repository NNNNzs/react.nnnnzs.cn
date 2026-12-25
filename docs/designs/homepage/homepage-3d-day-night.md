# 首页 3D 昼夜双主题设计

> **最后更新**: 2026-12-25
> **上级设计**: [站点级昼夜风格语义系统](./day-night-style-system.md)
> **建模与渲染**: [房间美术与昼夜光照需求设计](./room-visual-quality.md)
> **双光照资产**: [西北工作区双光照与资源约定](../../../assets/blender/room-pilot/README.md) · [首页浏览器对照](../../../assets/blender/room-pilot/README.md#首页验证)
> **风格资料**: [赛博朋克风格元素资料库](../../reference/cyberpunk-style-elements.md)

## 当前首页实现（2026-12-25）

首页 `/` 与 `/preview/room` 复用同一场景。保留桌面和手机的原有室内默认机位、五个分区镜头以及首屏文案/热点布局。远景只出现在原视角本就看得到的窗外和房间开口，不为了展示全城拉远镜头。房外和真实窗洞看向同一片城市：日间是薄雾、浅色天际线和淡网格，夜间保留同一楼群和少量窗灯，没有常驻底座圆环。雨落在房屋四周，窗洞中看到的是同一个室外雨场，室内不落雨。白天和减少动态效果模式不渲染雨。分片出现时的短暂传送动画与天气无关。这里不叠加整幅背景图，也不需要新增图片资产。

首次进入时先呈现昼夜双主题建筑空间剪影与分片装载进度条，待核心围护与主体家具就绪后再平滑淡入 3D 场景，避免首屏出现空线框或未建模错觉。5 个分区热点浮标及悬浮详情卡片统一使用屏幕空间固定体量与 `day/night` 双主题样式，与左上角标题简介及文章终端屏保持零重叠；生产环境默认隐藏右上角 FPS 标签（仅开发环境或 `?debug=1` 可见）。全屋家具底部与墙地踢脚线交界挂载零额外渲染通道的接触阴影与 AO，夜间补齐三联屏冷光投射与右下角茶几/沙发/衣柜轮廓光；Canvas 采用 `dpr={[1, 2]}`、`multisampling={4}` 并在滚出首屏后自动暂停渲染循环。主题切换不应重拉房间几何。书架按真实文章的挂载情况逐层替换建模原书，未就绪的层保持可见。房间日间与夜间保持完全一致的四面墙、天花板与深炭金属踢脚线配置，天花板灯条贴紧顶面并在相机高于天花板时同步隐藏穿透；日间阴影开启时在四壁与顶底外侧启用隐形厚实体遮光壳与扩大的正交阴影视锥体，消除接缝漏光。

全部房间几何分片与烘焙光照就绪后，最后异步加载压缩版 MOSS 550W 模型（`public/models/moss/moss-550w.glb`，由 `scripts/blender/prepare_moss.py` 从原模型拆件、减面并转 WebP 压缩至约 `1.29 MB`），倒挂于东北角天花板，根据观察者相机位置驱动滑轨前滑、上悬臂偏航前探、竖杆折展伸缩与机身俯仰联动，配深邃锐利红眼呼吸双闪脉冲，并通过离屏 Render-to-Texture 将 MOSS 第一人称实时监控画面与北京时间 HUD 投射到工作区右侧显示器（`monitor_right_screen`）。资源清单、导出命令、冷启动与手机复核步骤见[资产与验收说明](../../../assets/blender/room-pilot/README.md#网站分片渐进搭建)。下文带日期的记录保留其历史语境。

## 背景

`NNNNzs` 的首页已经具备程序化 3D 房间雏形，但早期方案偏向单一夜间赛博朋克视觉。新的方向是让日间与夜间共享同一个空间布局：日间温馨、明亮、文艺，夜间霓虹、雨夜、赛博朋克。

2026-06-29 起，昼夜双主题不再只是首页 3D 的视觉设计，而是站点级风格语义系统的一部分。首页 3D 是它最强的首屏表达，文章列表、模块文案、按钮语气和 `/chat` 回答风格也要逐步接入同一套 `day/night` 语义。

品牌解释：

```txt
NNNNzs = Neon Nomad Navigating Night Zones
```

这个解释更适合成为夜间主题的精神内核，但不应该让日间模式也变成强霓虹风格。日间应该像一个真实、温暖、适合阅读和创作的房间；夜间则像同一房间进入了城市边缘的深夜状态。

## 设计目标

1. 首页日间和夜间都使用 3D 房间作为首屏。
2. 日间和夜间保持同一布局、同一空间物件和同一信息结构。
3. 视觉差异体现在灯光、材质、窗外、天气、后处理和覆盖层。
4. 文案差异体现在标题、副标题、按钮、空状态、模块名和日志命名。
5. 日间模式避免赛博朋克化，回归清爽、温暖、文艺、低干扰。
6. 夜间模式保留赛博朋克，但控制性能、滚动体验和信息可读性。
7. 3D 只是氛围入口，文章列表仍负责高效阅读、SEO 和可访问性。
8. 首屏与文章列表之间要有连续叙事：夜间列表像文章终端展开的日志流，日间列表像更轻的阅读档案流。

## 站点级继承规则

首页相关文案不应直接在组件里写死两份三元表达式。后续应接入 [站点级昼夜风格语义系统](./day-night-style-system.md) 中的文案工具：

```ts
const variant = useStyleVariant();
const title = selectStyleText(homeCopy.feedTitle, variant);
```

首页当前夜间文案方向继续保留：

- `Feed Overview`、`LOG 01`、`SYNC MORE LOGS` 这类终端日志语气可以继续打磨。
- 日间对应文案需要回到阅读档案、书页、笔记、阳光房间，不要使用夜间词的浅色版。
- 夜间词库、`Relic`、`Mikoshi`、神龛、记忆芯片等命名候选统一参考 [赛博朋克风格元素资料库](../../reference/cyberpunk-style-elements.md)。

## 体验叙事

```mermaid
flowchart LR
  A["NNNNzs 首页"] --> B["同一个 3D 房间"]
  B --> C["日间：温暖文艺创作空间"]
  B --> D["夜间：霓虹雨夜终端空间"]
  C --> E["清爽文章列表"]
  D --> F["暗色日志流文章列表"]
  E --> G["文章 / 合集 / 标签"]
  F --> G
```

日间不是夜间赛博朋克的浅色版，而是同一个人白天创作、阅读、整理资料的房间。

夜间不是单纯变暗，而是同一个空间进入 `Neon Nomad Navigating Night Zones` 的状态。

## 文章列表衔接

文章列表是 3D 首屏之后的主要阅读区，应继续承担 SEO、可访问性和高效浏览职责。视觉上不应再新增第二个 3D 场景，而是把现有列表包装成首屏“文章终端”的展开态。

当前夜间原型图：

![文章列表赛博日志流原型](../../plans/images/cyberpunk-homepage-prototypes/article-log-feed-prototype.png)

夜间列表方向：

- 使用暗色玻璃底、轻量扫描线、霓虹细边和切角角标，连接首屏赛博朋克房间氛围。
- 保留文章封面、标题、摘要、标签和阅读数据，避免牺牲可读性。
- 通过 `LOG 01` 编号、纵向时间线、终端指标和命令式加载按钮建立“日志流”感。
- 动效以 hover 发光、边框亮起和轻微位移为主，不引入重型 WebGL 或复杂滚动劫持。

日间列表方向：

- 不使用强霓虹日志流，可保留同一信息结构但降低 HUD 密度。
- 背景更接近纸张、档案、浅色玻璃或阅读笔记，和日间温暖房间统一。
- 同一组件应通过主题 class 切换强弱，而不是维护两套完全不同的列表结构。

## 视觉规范

### 日间主题

关键词：

```txt
温暖
明亮
文艺
安静
木质
纸张
阳光
植物
适合阅读
```

日间视觉要点：

- 光源以窗外自然光为主，辅以暖色台灯。
- 窗外是柔和天空、远处城市、轻薄窗帘。
- 地板和家具偏木质、布料、纸张、暖灰和白色。
- 屏幕发光要克制，不能成为主视觉。
- 覆盖层只保留站名、副标语和轻量状态，不使用强 HUD。
- 文章区保持常规博客卡片体验。

建议颜色：

| 用途 | 色值 |
|------|------|
| 背景 | `#f8fafc` |
| 北窗暖光 | `#fff2d8` |
| 暖光辅光 | `#ffd9a3` |
| 天空蓝 | `#bae6fd` |
| 木色（家具实际生效） | `#c89b6a` |
| 布料暖白 | `#f5ede0` |
| 文本 | `#1e293b` |
| 次文本 | `#64748b` |

### 夜间主题

关键词：

```txt
霓虹
雨夜
赛博朋克
终端
深色
城市边缘
孤独
锋利
```

夜间视觉要点：

- 光源以窗外城市霓虹、显示器、服务器和招牌为主。
- 窗外是雨夜城市，允许飞行器光轨和远处广告牌。
- 使用克制的 Bloom 和 Vignette，暗部必须保留家具层次；移动端不通过降低 DPR/MSAA 换性能。
- HUD 可以更明显，但不能遮挡房间主体和滚动入口。
- 文章区可以是暗色日志流，但布局与日间一致。

建议颜色：

| 用途 | 色值 |
|------|------|
| 背景 | `#050611` |
| 深蓝 | `#080b17` |
| 霓虹青 | `#00f0ff` |
| 霓虹粉 | `#ff0066` |
| 霓虹绿 | `#00ff88` |
| 文本 | `#f8fbff` |

## 技术设计

### 组件命名

当前组件在 `src/components/cyberpunk/` 下，后续建议逐步迁移到更中性的命名，避免日间主题被 `cyberpunk` 语义绑定。

| 当前组件 | 建议组件 | 说明 |
|---------|----------|------|
| `CyberpunkBanner` | `Homepage3DBanner` | 首页 3D 首屏容器 |
| `CyberpunkLights` | `SceneLights` | 根据主题切换灯光 |
| `Room` | `Room` | 房间结构，接收主题 preset |
| `Furniture` | `Furniture` | 家具与物件，接收主题 preset |
| `RainEffect` | `WeatherEffect` | 夜间雨，日间可改为空气尘埃 |
| `useSceneStore` | `useHomepageSceneStore` | 调试与主题参数 |

### 主题 preset

```ts
export type HomepageSceneVariant = 'day' | 'night';

export interface HomepageThemePreset {
  variant: HomepageSceneVariant;
  background: string;
  overlay: 'minimal' | 'hud';
  weather: 'clear' | 'rain';
  postProcessing: {
    bloomIntensity: number;
    vignetteDarkness: number;
  };
  lights: {
    ambientColor: string;
    ambientIntensity: number;
    windowColor: string;
    windowIntensity: number;
    monitorIntensity: number;
    accentColor: string;
  };
  materials: {
    wallColor: string;
    floorColor: string;
    fabricColor: string;
    emissiveScale: number;
    metalnessScale: number;
  };
}
```

日间 preset：

```ts
export const DAY_PRESET: HomepageThemePreset = {
  variant: 'day',
  background: '#f8fafc',
  overlay: 'minimal',
  weather: 'clear',
  postProcessing: {
    bloomIntensity: 0.15,
    vignetteDarkness: 0.18,
  },
  lights: {
    ambientColor: '#fff7ed',
    ambientIntensity: 0.65,
    windowColor: '#ffe8bf',
    windowIntensity: 2.2,
    monitorIntensity: 0.35,
    accentColor: '#38bdf8',
  },
  materials: {
    wallColor: '#e8edf3',
    floorColor: '#8b6f4e',
    fabricColor: '#d8dee8',
    emissiveScale: 0.15,
    metalnessScale: 0.45,
  },
};
```

夜间 preset：

```ts
export const NIGHT_PRESET: HomepageThemePreset = {
  variant: 'night',
  background: '#050611',
  overlay: 'hud',
  weather: 'rain',
  postProcessing: {
    bloomIntensity: 1.5,
    vignetteDarkness: 0.8,
  },
  lights: {
    ambientColor: '#ffffff',
    ambientIntensity: 0.08,
    windowColor: '#4466aa',
    windowIntensity: 3.5,
    monitorIntensity: 2.5,
    accentColor: '#00f0ff',
  },
  materials: {
    wallColor: '#0d0d1a',
    floorColor: '#121218',
    fabricColor: '#1a1a30',
    emissiveScale: 1,
    metalnessScale: 1,
  },
};
```

### 主题来源

首页主题应跟随站点现有 `.dark` class。

```ts
const variant = document.documentElement.classList.contains('dark')
  ? 'night'
  : 'day';
```

后续可以把这个判断封装为 `useThemeVariant()`，避免组件里重复监听 `documentElement.classList`。

### 性能约束

- 任何时刻只挂载一个 Canvas。
- 日夜切换只切换 preset，不同时渲染两套场景。
- 日间关闭雨滴粒子或替换为极少量空气尘埃。
- 日间 Bloom 保持很低，避免移动端过载和视觉违和。
- 首屏不使用 `snap-y snap-mandatory`，避免滚动卡顿和浏览器滚动冲突。
- DPR 与多重采样保持高质量；移动端优化先减少非核心粒子和动态效果，不关闭核心后处理、不切静态模型。
- `prefers-reduced-motion` 只控制雨滴、视差和镜头动画等运动表现，不降低静态画面清晰度。

## 信息结构

日间和夜间文章区保持同一 HTML 结构：

```txt
3D Banner
最近文章标题区
文章列表
加载更多
Footer
```

主题只改变表现：

| 区域 | 日间 | 夜间 |
|------|------|------|
| Banner | 温暖 3D 房间、轻文案 | 霓虹 3D 房间、HUD |
| 标题区 | 常规博客文案 | 数据日志文案 |
| 文章卡片 | 白色卡片、圆角、轻阴影 | 暗色边框、扫描质感、霓虹细节 |
| 加载更多 | 常规按钮 | 终端按钮 |

## 渐进实施步骤

1. 保留当前夜间 3D 场景，把容器重命名为 `Homepage3DBanner`。
2. 抽出 `HomepageSceneVariant` 和 `HomepageThemePreset`。
3. 让 `CyberpunkLights` 先支持日间/夜间两套灯光。
4. 让 `Room` 支持日间窗外纹理、墙面和地板材质。
5. 让 `Furniture` 支持日间低发光和温暖材质。
6. 日间先关闭 `RainEffect`，后续替换为空气尘埃。
7. Overlay 按主题拆成 `DayOverlay` 和 `NightOverlay`。
8. 文章区保持同一结构，使用 CSS `.dark` 切换视觉。
9. 使用 Playwright 或浏览器手工检查桌面/移动端首屏、滚动和切换。

## 验证清单

- [ ] 日间首页首屏是 3D 房间，而不是普通图片 Banner。
- [ ] 夜间首页首屏保留赛博朋克 3D 房间。
- [ ] 日间没有强霓虹、扫描线、HUD 堆叠和暗色数据日志感。
- [ ] 夜间不影响滚动，文章列表可顺畅浏览。
- [ ] 切换日夜不会同时挂载两个 Canvas。
- [x] 加载时显示 HTML 蓝图与分片进度；失败明确提示，不以静态整房截图伪装完成。
- [ ] 移动端首屏文字不遮挡主体空间。
- [ ] 文章标题、标签、摘要在日夜模式下都可读。

## 风险

1. **性能风险**：R3F + 后处理在移动端负担较高；优化顺序是减少非核心运动与粒子、检查模型/材质成本，不降低 DPR/MSAA，也不切静态模型。
2. **语义风险**：组件命名若继续绑定 cyberpunk，会让日间设计和代码语义冲突。
3. **视觉风险**：日间不能只是夜间调亮，否则会显得廉价和违和。
4. **维护风险**：如果日夜分成两套完全独立场景，后续内容映射会重复实现。
5. **SEO 风险**：Canvas 仍不可索引，站名、副标语和文章入口必须保留 HTML。
## 当前实现状态

当前 3D 首页已经按“装配层 + 子组件层 + 数据层”拆开，不再把整个场景堆在单个大文件里。

> 2026-07-11 状态修正：首页入口已切换为 `LoadedSceneBanner` 加载完整 Blender GLB。模型与 PBR 材质、三联屏/文章终端内容、五区热点、镜头导航、书架合集、服务器交互、夜间雨滴和滚动淡出已经迁移；静态场景降级按需求删除，只保留加载状态、错误边界和节点契约校验。GLB 开发调参工具按需求取消，不迁移 Leva、TransformControls 或 FPS 面板。迁移审计见 [昼夜双主题 3D 首页改造计划](../../plans/cyberpunk-homepage-3d.md#〇〇一blender-glb-接入回归审计2026-07-11)。

> 2026-07-11 视觉回归修正：`LoadedSceneBanner` 不再使用 Blender 检视相机和单一夜间材质。默认/五区相机、视差、日间 `SceneLights`、fog、后处理、首屏 HUD、探索模式 UI 与交互均按旧 `CyberpunkBanner` 参数恢复；GLB 上层额外补充北窗城市、房间围护和日间材质映射。夜间增加补光并收敛 Bloom/Vignette，动态屏幕改用完整 UV 运行时平面，Canvas DPR 保持 `[1, 3]`，后处理启用 `8×` multisampling。

### 组件拆分

- `CyberpunkBanner` 负责首页 3D 容器和整体挂载。
- `CyberpunkLights` 负责场景灯光、可见灯具和主题光照逻辑。
- `Room` 只负责房间结构装配。
- `Furniture` 只负责家具与物件装配。
- `room/` 目录下拆分了地板、墙面、管线、窗景、房间细节和纹理生成。
- `furniture/` 目录下拆分了显示器、工作区、储物墙、睡眠区、衣柜、霓虹牌和共享小组件。
- `sceneLayout.ts` 保留场景布局数据，统一管理灯带、家具和结构的空间坐标。
- 房间布局基准见 [赛博朋克首页房间布局规范](cyberpunk-homepage-room-layout.md)，后续移动家具、替换模型和调整相机时应优先保持该文档定义的空间关系。

### 内容物件命名

- 中央客厅的最近文章入口统一称为“文章终端”。
- “文章终端”属于 `LivingCoreZone` 的局部物件：桌面底座、投影面、光环、漂浮动画、文章轮播材质和点击跳转都在该组件内维护。
- 文章终端复用首页已有 `posts` 数据，最多展示最近 5 篇；封面、标题、日期、摘要和轮播状态绘制为 `CanvasTexture`，直接贴到投影面材质上。
- 封面图先经过 `/api/fs/proxy-image` 转成同源图片再绘入 Canvas，避免 WebGL 纹理被跨域图片污染。
- `CyberpunkBanner` 只负责把 `posts` 沿 `Scene` → `Furniture` → `LivingCoreZone` 传递下去，不直接绘制文章终端内部 UI。

### 代码约定

- 房间布局讨论统一使用东南西北和上下，不使用“前景”“左侧”“右侧”“右后”等依赖相机视角的描述：东为 `+X`，西为 `-X`，南为 `+Z`，北为 `-Z`，上为 `+Y`，下为 `-Y`。
- 服务器属于西北工作技术区，应靠近工作桌和显示器；床与衣柜属于东侧生活区；书柜是东北内容墙，不与服务器混放。
- 模型、材质、灯具和光源尽量封装成同一个组件或同一个子目录文件。
- 功能性灯具必须在单个组件中同时包含可见灯体、发光材质和实际光源，禁止把模型和光源拆到两个彼此无关的文件里。
- 显示器、服务器机柜、霓虹招牌、天花灯带等真实发光物体，应由各自组件直接维护 `pointLight` / `spotLight`；移动或删除物体时，光源必须随组件一起变化。
- `CyberpunkLights` 的职责是全局环境光、窗外/天空方向光、不可见 fill/bounce 补光和公共灯光基准，不为具体家具额外渲染可见灯体。
- 不可见补光必须显式标注为 fill/bounce/window light，或者使用 `visibleFixture={false}`，避免补光小球变成无法解释的场景物件。
- 灯条、吊灯、台灯、招牌灯这类“会照亮空间”的元素，默认采用 `Fixture` 封装模式；只有纯装饰 emissive 片、状态点、HUD 光点才允许只保留 mesh。
- 每个灯具组件应对外表现为一个完整单元，便于后续统一调位置、亮度、颜色和日夜主题参数。
- 装配层只负责编排，不承载大段几何实现。
- 共享尺寸、纹理生成和材质常量优先收敛到 `shared` 文件。
- 日夜主题差异优先通过 `variant`、`theme.ts` 和 `sceneLayout.ts` 统一驱动，避免在多个文件里重复分叉。

### 文档同步

- 当 3D 首页新增子目录或拆分结构时，需要同步更新 `docs/rules/directory-structure.md`。
- 当 3D 首页的组件职责发生变化时，需要同步更新本设计文档的实现状态说明。

### 设计感打磨（2026-06-29 P0）

背景：实机评审发现房间「信息量足、设计感不足」，根源是家具全是 `boxGeometry` 方块堆叠 + 到处贴 `NeonStrip` 霓虹灯条。布局本身没问题，本轮只动材质/灯光/圆角，不动布局。完整评审见 [赛博朋克 3D 首页改造计划 · 〇一](../../plans/cyberpunk-homepage-3d.md)。

已落地的 P0 调整（与本节「视觉规范」「主题 preset」相关的部分）：

- **日间新增北窗暖色平行光**：`CyberpunkLights` 在 day variant 下额外渲染一个 `directionalLight`，从北窗方向 `[1.2, 4.6, -5.5]` 斜射房间中央，色温 `#fff2d8`，强度 1.2，让白天真正有「阳光洒进来」的感觉，不再灰扑扑。这束光是日间主光，原有窗外 spotlight 降为辅光。
- **日间木色统一提暖**：桌面、床框、床头柜的 day 木色从冷棕 `#8b6845` 改为暖橡木 `#c89b6a`；床垫/被子布料从 `#e7dccf` 提亮到暖白 `#f5ede0`；沙发、茶几桌面、地毯新增 day 暖色（日间不再是夜间深色家具硬调亮）。下方日间「建议颜色」表的木色已同步更新为实际生效值。
- **霓虹收敛为「一主一副」光源纪律**：删除键盘灯带、地毯前后两条氛围灯带、文章终端上灯带；保留各区域单一主灯带并降低强度（桌前 1.1→0.5、床底 1.35→0.7、沙发底 1.2→0.85、终端下条 0.95→0.8）。光从「遍地开花」变为「有明暗节奏」。
- **关键大件圆角化**：桌面、床框/床垫/被子、沙发底座/靠背/坐垫、茶几桌面改用 drei `<RoundedBox>`（radius 0.02–0.08），消除积木感。
- **FPS 诊断 HUD**：FPS 面板显示在右上角，日间/夜间共用同一套统计逻辑。

### 朝南实时太阳光标准更新（2026-12-16）

- **窗户日光朝向切换为朝南（180°）**：GLB 几何节点与相机布局保持不变，运行时日光计算模块 [sunLab.ts](../../../src/components/cyberpunk/sunLab.ts) 按**南京 32.0°N**、**朝南窗**、**冬至（−23.44°）↔ 春分（0°）**的季节曲线与**东八区（UTC+8）**实时时钟（每 30 秒刷新）驱动太阳直射光与 2048 实时阴影，同时运行时闭合屋顶和南墙防漏光。
- **日夜边界与防漆黑回退**：博客日夜主题仍由站点头部的 `useDarkMode` 控制（无按时间自动切夜）。**夜间模式不渲染太阳光**；**日间模式下若当前时间太阳已落至地平线下**，自动回退为原有静态烘焙日间光，不会出现房间漆黑。
- **首页开关与 `/preview/room` 调试台**：首页日间模式默认开启实时日光，右上角 FPS 下方提供手动开关（夜间模式隐藏不可切）；独立路由 `/preview/room` 去除首屏文字遮罩，提供固定南京朝南参数的精简版东八区时间/季节调试面板。

> 后续 P1（生活杂物层、管道叙事化、墙面置物架/踢脚线、信息焦点统一）见计划文档，不在本设计文档展开。
