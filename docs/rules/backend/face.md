# 人脸服务

[返回规范索引](../backend.md)

## 人脸识别服务

### 概述
项目集成腾讯云人脸识别（IAI）服务，支持用户通过摄像头拍照进行注册和登录。采用腾讯云人员库 1:N 人脸搜索方案。

### 前端人脸检测

**组件**：`src/components/FaceCamera/index.tsx`

**技术方案**：
- **前端检测**：使用 `@vladmandic/face-api`（TinyFaceDetector）在浏览器端实时检测人脸
- **模型加载**：模型文件存储在 `public/models/` 目录，本地加载避免网络问题
- **自动捕获**：检测到人脸稳定 3 帧后自动截取，提升用户体验

**依赖**：
```json
{
  "@vladmandic/face-api": "^1.7.15"
}
```

**模型文件**：
```
public/models/
├── tiny_face_detector_model-weights_manifest.json
└── tiny_face_detector_model.bin
```

**组件特性**：
- 实时人脸检测（200ms 间隔）
- 绿色检测框可视化
- 连续 3 帧稳定后自动捕获
- 手动拍照/切换摄像头备选
- 检测失败降级为手动模式
- Dynamic import 禁用 SSR，避免 `TextEncoder` 服务端报错

### 服务层
**位置**：`src/services/face.ts`

SDK：`tencentcloud-sdk-nodejs-iai`

```typescript
import { createPerson, searchFaces, deletePerson, toPersonId, fromPersonId } from '@/services/face';

// 注册人脸
await createPerson(personId, nickname, imageBase64);

// 搜索人脸（1:N 匹配）
const result = await searchFaces(imageBase64);
// result: { personId: string, score: number } | null

// 删除人员
await deletePerson(personId);

// PersonId 与 userId 转换
const personId = toPersonId(userId);   // user_123
const userId = fromPersonId(personId);  // 123
```

**关键参数**：
- `MATCH_THRESHOLD = 80`：人脸搜索匹配阈值，低于此分数视为不匹配
- PersonId 格式：`user_${userId}`
- 认证凭据复用 COS 的 `SecretId` / `SecretKey` 环境变量
- 区域配置：`TENCENT_IAI_REGION`，默认 `ap-shanghai`
- 人员库：`FACE_GROUP_ID` 环境变量

### API 路由

| 端点 | 方法 | 说明 | 认证 |
|------|------|------|------|
| `/api/face/register` | POST | 注册/更新人脸 | Token 认证 |
| `/api/face/register` | DELETE | 删除人脸注册 | Token 认证 |
| `/api/face/login` | POST | 人脸登录 | 无需认证 |
| `/api/face/status` | GET | 查询人脸注册状态 | Token 认证 |

#### 注册流程（POST /api/face/register）
1. 验证用户 Token
2. 接收 base64 人脸图片
3. 先尝试删除已有人员（处理历史脏数据）
4. 调用 `CreatePerson` 创建新人员
5. 更新 `tbUser.face_person_id` 字段

#### 登录流程（POST /api/face/login）
1. 接收 base64 人脸图片
2. 调用 `SearchFaces` 在人员库中搜索匹配
3. 从匹配的 PersonId 解析用户 ID
4. 验证用户状态（存在且未禁用）
5. 生成 Token 并写入 Cookie

### 数据库变更
`TbUser` 模型新增 `face_person_id` 字段（String?），存储腾讯云人员 PersonId。

### 安全注意事项
- 人脸登录 API 无需认证（公开端点），但匹配阈值确保安全性
- 注册/删除操作需要 Token 认证
- 用户状态检查（`status !== 1`）防止禁用用户登录

### 技术架构说明
- **前端**：浏览器端人脸检测（`@vladmandic/face-api`）→ 自动捕获人脸照片
- **后端**：腾讯云 IAI 服务 → 人员库管理、1:N 人脸搜索
- **优势**：
  - 前端本地检测提升用户体验（自动捕获）
  - 后端云端识别保证准确性（1:N 搜索）
  - 模型本地加载避免跨防火墙问题
