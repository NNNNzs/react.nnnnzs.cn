# 后端开发规范

> **本文档定位**: 开发者操作手册 - 说明如何正确实现后端 API 和服务层
>
> 本规范定义了 Next.js API 路由、服务层、认证授权等开发标准。
>
> **相关功能设计文档**:
> - [配置化 RBAC](../designs/infra/rbac-config-design.md) - 多层权限防护与角色配置
> - [MCP OAuth 2.0 设计](../designs/infra/mcp-oauth-design.md) - OAuth 认证集成
> - [评论系统设计](../designs/features/comment-system-design.md) - 评论功能实现
> - [实体变更日志设计](../designs/features/entity-change-design.md) - 数据追踪系统

## 按任务阅读

- [路由、响应与校验](backend/http.md)
- [服务与数据库](backend/services.md)
- [认证、权限与请求来源](backend/auth.md)
- [缓存策略](backend/cache.md)
- [AI 与流式响应](backend/streaming.md)
- [MCP 服务](backend/mcp.md)
- [人脸服务](backend/face.md)
