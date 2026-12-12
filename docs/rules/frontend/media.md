# 媒体上传与人脸组件

[返回规范索引](../frontend.md)

## 媒体上传规范

### 通用媒体上传组件 ⚠️ IMPORTANT

**重要**：项目中所有媒体上传功能（头像、封面图、背景图、视频等）**必须**使用 `MediaUpload` 组件。

#### 组件位置
```typescript
import MediaUpload from '@/components/MediaUpload'
```

#### 功能特性
- ✅ **支持图片和视频上传**（原 ImageUpload 仅支持图片）
- ✅ 支持 URL 输入
- ✅ 支持外链下载和裁剪（通过 `/api/fs/proxy-image` API）
- ✅ 支持文件上传（调用 `/api/fs/upload` API）
- ✅ 支持图片裁剪（基于 `ImageCropper` 内部组件）
- ✅ 裁剪弹窗点击外部不关闭，防止误操作
- ✅ 实时显示裁剪后的图片分辨率
- ✅ **支持自由裁剪和固定比例裁剪，可切换锁定/解锁**
- ✅ 裁剪功能完全内聚，业务组件无需关心裁剪逻辑
- ✅ 完全兼容 Ant Design `Form.Item`
- ✅ 自动媒体预览
- ✅ 文件大小和类型验证

#### 基础用法
```tsx
import MediaUpload from '@/components/MediaUpload'

// 1. 头像上传（1:1 正方形裁剪，作为默认值）
<Form.Item name="avatar" label="头像">
  <MediaUpload
    placeholder="请输入头像 URL"
    defaultAspectRatio={1}
  />
</Form.Item>

// 2. 封面/背景图上传（16:9 裁剪，作为默认值）
<Form.Item name="cover" label="封面图">
  <MediaUpload
    placeholder="请输入封面图 URL"
    defaultAspectRatio={16 / 9}
  />
</Form.Item>

// 3. 自由裁剪（不锁定比例）
<Form.Item name="banner" label="横幅">
  <MediaUpload
    placeholder="请输入横幅 URL"
    defaultAspectRatio={0}
  />
</Form.Item>

// 4. 直接上传，不支持裁剪
<Form.Item name="logo" label="Logo">
  <MediaUpload
    placeholder="请输入 Logo URL"
    enableCrop={false}
  />
</Form.Item>

// 5. 视频上传（新增功能）
<Form.Item name="video" label="视频">
  <MediaUpload
    placeholder="请输入视频 URL"
    accept="video/*"
    enableCrop={false}
  />
</Form.Item>
```

#### 裁剪功能说明

**比例控制面板：**
- 裁剪弹窗顶部显示比例控制面板
- **锁定横纵比**：勾选后按固定比例裁剪
- **快速比例按钮**：自由、1:1、4:3、16:9、21:9
- 用户可以随时切换不同的预设比例

**使用场景：**
- `defaultAspectRatio={1}` - 头像（1:1 正方形），但用户可修改
- `defaultAspectRatio={16 / 9}` - 封面图/背景图（16:9 横向），但用户可修改
- `defaultAspectRatio={0}` - 完全自由裁剪
- 设置 `allowChangeAspectRatio={false}` - 禁止修改比例（严格固定）

#### 使用说明

**三种图片来源方式：**

1. **输入外链 URL + 裁剪**：
   - 在输入框粘贴图片 URL
   - 点击「裁剪」按钮
   - 系统会自动下载图片，打开裁剪弹窗
   - 裁剪后上传到配置的后台服务

2. **上传本地文件**：
   - 点击「上传」按钮选择本地图片
   - 自动打开裁剪弹窗
   - 裁剪后上传到配置的后台服务

3. **直接输入 URL**（不裁剪）：
   - 设置 `enableCrop={false}`
   - 直接输入 URL，点击「上传」按钮
   - 图片直接上传到后台服务

**裁剪功能特性：**
- 点击裁剪弹窗外部**不会关闭**（防止误操作）
- 实时显示裁剪后的图片分辨率
- 支持自由裁剪和固定比例裁剪
- 可以快速切换预设比例（1:1、4:3、16:9、21:9）
- `defaultAspectRatio` 只是默认值，用户可以在裁剪时修改

#### 组件 Props
```typescript
interface ImageUploadProps {
  /** 当前图片 URL */
  value?: string
  /** 值变化回调 */
  onChange?: (value: string) => void
  /** 占位符文本 */
  placeholder?: string
  /** 是否显示预览图，默认 true */
  showPreview?: boolean
  /** 是否启用裁剪功能，默认 true */
  enableCrop?: boolean
  /** 默认裁剪框宽高比（当启用裁剪时作为默认值），0 表示自由比例 */
  defaultAspectRatio?: number
  /** 裁剪框最小宽度 */
  minCropBoxWidth?: number
  /** 裁剪框最小高度 */
  minCropBoxHeight?: number
  /** 最大文件大小（MB），默认 5 */
  maxSize?: number
  /** 是否禁用 */
  disabled?: boolean
  /** 裁剪弹窗标题 */
  cropperTitle?: string
  /** 是否允许修改横纵比，默认 true */
  allowChangeAspectRatio?: boolean
}
```

#### 使用场景规范
| 场景 | defaultAspectRatio | 说明 |
|------|-------------------|------|
| 用户头像 | `1` | 正方形，用户可修改 |
| 文章封面图 | `16 / 9` | 横向矩形，用户可修改 |
| 合集封面图 | `16 / 9` | 横向矩形，用户可修改 |
| 合集背景图 | `16 / 9` | 横向矩形，用户可修改 |
| 其他横幅 | `16 / 9` | 横向矩形，用户可修改 |
| 自由裁剪 | `0` | 完全自由，不锁定比例 |
| 视频上传 | N/A | 视频不支持裁剪，设置 `enableCrop={false}` |

#### 依赖组件
- `ImageCropper` - 图片裁剪弹窗（内部组件，`MediaUpload` 自动使用）
- `/api/fs/upload` - 文件上传 API（支持图片和视频）
- `/api/fs/proxy-image` - 图片代理 API（用于下载外链图片）

#### 已实现的页面
以下页面已使用 `MediaUpload` 组件：
1. **用户信息页** (`src/app/c/user/info/page.tsx`) - 头像上传（`defaultAspectRatio={1}`）
2. **编辑文章页** (`src/app/c/edit/[id]/page.tsx`) - 背景图上传（`defaultAspectRatio={16 / 9}`）
3. **合集编辑页** (`src/app/c/collections/[id]/page.tsx`) - 封面图和背景图上传（`defaultAspectRatio={16 / 9}`）

#### 架构说明

**组件层级：**
```
MediaUpload（对外组件，业务层使用）
  └── ImageCropper（内部组件，裁剪弹窗）
```

**职责划分：**
- `MediaUpload`：处理 URL 输入、文件选择、外链下载、上传到服务器（支持图片和视频）
- `ImageCropper`：纯裁剪功能组件，可独立使用（如用户信息页的头像快速编辑）

**业务层简化：**
- 业务组件只需使用 `MediaUpload`，无需关心裁剪逻辑
- 所有裁剪、上传、回调都在 `MediaUpload` 内部处理
- 业务组件通过 `Form.Item` 的 `value` 和 `onChange` 获取最终 URL

**重构说明（重要）：**
- 原 `ImageUpload` 组件已重构为 `MediaUpload`
- 新增视频上传支持
- 所有旧代码中的 `ImageUpload` 引用需要更新为 `MediaUpload`

## 人脸识别组件

### FaceCamera 摄像头拍照组件

**位置**：`src/components/FaceCamera/index.tsx`

通用摄像头拍照组件，用于人脸识别场景。开启前置摄像头，提供拍照功能，返回 base64 图片。

#### 功能特性
- 自动开启前置摄像头
- 支持前后摄像头切换
- 前置摄像头自动镜像翻转
- 人脸引导框（圆形边框）
- 错误处理（权限拒绝等）

#### 使用示例
```tsx
import FaceCamera from '@/components/FaceCamera';

<FaceCamera
  onCapture={(base64) => {
    // base64: data:image/jpeg;base64,...
    console.log('拍照结果', base64);
  }}
  width={300}
  height={300}
/>
```

#### Props
```typescript
interface FaceCameraProps {
  /** 拍照回调，返回 base64 图片 */
  onCapture: (base64: string) => void;
  /** 摄像头预览宽度，默认 320 */
  width?: number;
  /** 摄像头预览高度，默认 240 */
  height?: number;
}
```

### FaceRegistrationCard 人脸注册卡片组件

**位置**：`src/components/FaceRegistrationCard/index.tsx`

用户个人信息页面的人脸注册管理卡片。自行管理注册状态，通过 `/api/face/status` 获取真实状态。

#### 功能特性
- 自动查询并显示当前人脸注册状态
- 已注册：显示状态信息、支持更新照片和关闭人脸登录
- 未注册：显示功能说明和开启按钮
- 内嵌 FaceCamera 组件的注册弹窗

#### 使用示例
```tsx
import FaceRegistrationCard from '@/components/FaceRegistrationCard';

// 在用户信息页中使用
<FaceRegistrationCard
  onStatusChange={() => {
    // 注册状态变更回调（可选）
  }}
/>
```

#### 依赖
- `FaceCamera` - 摄像头拍照组件
- `/api/face/status` - 注册状态查询
- `/api/face/register` - 注册/删除操作

#### 已使用页面
- **用户信息页** (`src/app/c/user/info/page.tsx`)
