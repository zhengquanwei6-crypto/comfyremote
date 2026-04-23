# ComfyRemote 商业级项目审计报告

> 审计范围: API (NestJS) · Mobile (React Native/Expo) · Web (Next.js) · Shared Package
> 审计维度: 代码细节 · 功能完整性 · 产品设计与用户旅程

---

## 目录

- [A. 代码级深度审计](#a-代码级深度审计)
  - [A1. 安全漏洞](#a1-安全漏洞)
  - [A2. 错误处理与边界条件](#a2-错误处理与边界条件)
  - [A3. 内存泄漏与资源管理](#a3-内存泄漏与资源管理)
  - [A4. 竞态条件与并发](#a4-竞态条件与并发)
  - [A5. 类型安全与数据验证](#a5-类型安全与数据验证)
  - [A6. 性能问题](#a6-性能问题)
- [B. 功能完整性对标商业 SaaS](#b-功能完整性对标商业-saas)
  - [B1. 缺失的核心商业功能](#b1-缺失的核心商业功能)
  - [B2. 现有功能的不足](#b2-现有功能的不足)
- [C. 产品设计与用户旅程](#c-产品设计与用户旅程)
  - [C1. 用户注册与引导](#c1-用户注册与引导)
  - [C2. 日常使用体验](#c2-日常使用体验)
  - [C3. 管理员体验](#c3-管理员体验)
  - [C4. UI/UX 细节打磨](#c4-uiux-细节打磨)
  - [C5. 可访问性(Accessibility)](#c5-可访问性accessibility)
- [D. 基础设施与运维](#d-基础设施与运维)
- [E. 优先级矩阵](#e-优先级矩阵)

---

## A. 代码级深度审计

### A1. 安全漏洞

#### ✅ ~~P0 — JWT Refresh Token 未实现~~ — 已完成

**文件**: `apps/api/src/auth/auth.service.ts`、`apps/api/src/config/env.schema.ts`

环境变量 `JWT_REFRESH_SECRET` 和 `JWT_REFRESH_TTL_SEC` 已在 schema 中定义并要求配置，但 `AuthService` 中只实现了 Access Token 的签发/验证。**没有 Refresh Token 端点**。

- 用户登录后获得的 Access Token 默认 15 分钟过期（`JWT_ACCESS_TTL_SEC=900`）。
- Token 过期后用户被迫重新登录，无法静默续期。
- 移动端 `api-client.ts` 在收到 401 时直接清空 session 跳转登录页，没有任何自动 refresh 逻辑。

**影响**: 生产环境用户每 15 分钟被踢出登录，体验极差。

**建议**:
1. 实现 `POST /auth/refresh` 端点，签发 refresh token（httpOnly cookie 或 body），并在 access token 过期时自动 refresh。
2. 移动端和 Web 端的 API client 加入 token refresh 拦截器（类似 axios interceptor 模式）。
3. 实现 refresh token 轮换（rotation）防止被盗用。

---

#### ✅ ~~P0 — WebSocket 认证 Token 通过 URL Query Param 传输~~ — 已完成

**文件**: `apps/api/src/ws/events.gateway.ts:29-41`、`apps/mobile/src/lib/ws-client.ts`、`apps/web/src/lib/ws-client.ts:67`

```typescript
// Web WS client
const url = `${getWsUrl()}?token=${encodeURIComponent(this.token)}`;
```

JWT token 以 `?token=xxx` 的方式附在 WebSocket URL 中。这会导致：
- Token 出现在服务器访问日志、CDN 日志、Caddy 反向代理日志中。
- 在浏览器中出现在 `document.referrer`、History API 中。
- 如果用户复制/分享 URL，会泄漏凭证。

**建议**: 改用基于首条消息的认证协议，或通过短时效一次性 ticket 机制换取 WS 连接授权。

---

#### 🟡 P1 — 登录接口密码以明文 Body 传输（无 HTTPS 内网段风险）

**文件**: `apps/api/src/auth/auth.controller.ts`

虽然生产环境通过 Caddy 提供 HTTPS，但 Docker 内网中 API 容器监听的是 HTTP 4000 端口。如果 Caddy 到 API 容器之间的流量被截获（容器网络嗅探），密码可泄露。

**建议**: 在 Docker 网络层确认使用 `internal` 网络标签，或升级到 mTLS。

---

#### ✅ ~~P1 — 客户端存储明文密码（"记住我"）~~ — ✅ 已完成

**文件**: `apps/mobile/src/screens/LoginScreen.tsx`（AsyncStorage）、`apps/web/src/app/(auth)/login/page.tsx`（localStorage）

"记住我" 功能将用户 email 和 **原始密码** 存入 AsyncStorage/localStorage：

```typescript
// Mobile LoginScreen
await AsyncStorage.setItem(KEY_SAVED_EMAIL, email);
await AsyncStorage.setItem(KEY_SAVED_PASSWORD, password);
```

- AsyncStorage 在 Android 上是明文 SQLite 文件，root 设备可直接读取。
- localStorage 任何同源 XSS 即可窃取。

**建议**: 删除密码存储。"记住我" 应依赖 refresh token 持久化（Keychain/SecureStore on mobile, httpOnly cookie on web）。

---

#### ✅ ~~P1 — 无请求体大小限制（除 Caddy 对 /upload 的限制）~~ — 已完成

**文件**: `apps/api/src/main.ts`

NestJS 服务端未设置全局 body size 限制。Caddy 对上传路径设了 `request_body { max_size 100MB }`，但其他路径（如 `POST /workflows` 提交的巨大 graph JSON）没有限制。

**建议**: 在 `main.ts` 中设置 `app.useBodyParser('json', { limit: '2mb' })` 等合理上限。

---

#### 🟡 P1 — CORS 配置过于宽松

**文件**: `apps/api/src/main.ts`

```typescript
app.enableCors({ origin: config.get('CORS_ORIGIN'), credentials: true });
```

`CORS_ORIGIN` 默认为 `http://localhost:3000`，生产环境由 docker-compose 环境变量覆盖。但如果配置错误设为 `*`，则任何站点都能携带 cookie 访问 API。

**建议**: 
- 验证生产 CORS_ORIGIN 是否为精确域名列表而非通配符。
- 增加 `allowedHeaders` 和 `methods` 白名单。

---

#### ✅ ~~P1 — 缺少 Helmet / 安全响应头~~ — 已完成

**文件**: `apps/api/src/main.ts`

未使用 `helmet` 或等效中间件设置安全响应头（`X-Content-Type-Options`, `X-Frame-Options`, `Strict-Transport-Security`, `Content-Security-Policy` 等）。

**建议**: 安装并配置 `@nestjs/helmet` 或在 Caddy 层统一添加。

---

#### 🟡 P1 — 审计日志静默吞错

**文件**: `apps/api/src/audit/audit.service.ts:40-44`

```typescript
} catch (err) {
  this.logger.error(`audit write failed ...`);
}
```

审计记录写入失败时只打日志不抛异常。如果数据库连接出问题，所有审计都会丢失，安全团队无法追溯。

**建议**: 加入备用写入机制（如写文件或消息队列），并对连续审计失败触发告警。

---

### A2. 错误处理与边界条件

#### ✅ ~~P0 — Job Processor 无最大重试/超时保护~~ — 已完成

**文件**: `apps/api/src/jobs/job.processor.ts`

Job processor 使用轮询模式等待 ComfyUI 完成，但：
- 轮询间隔和最大轮询次数未见上限。
- `COMFYUI_TIMEOUT_MS` 仅应用于单次 HTTP 请求的 `AbortController`，不是整个 job 的总时长。
- 如果 ComfyUI 挂起不返回 history，worker 会无限轮询。

**建议**: 
1. 设置 `JOB_MAX_EXECUTION_TIME_MS` 环境变量（例如 30 分钟）。
2. Worker 在超时后主动 `markFailed(jobId, 'Execution timeout')`。

---

#### ✅ ~~P1 — Asset 上传无清理机制~~ — 已完成

**文件**: `apps/api/src/assets/asset.service.ts`

用户请求 presigned URL 后如果从不上传（abandon），Asset 数据库行停留在 `status=PENDING`，S3 上不会有对象但数据库有孤儿记录。长期积累会导致数据污染。

**建议**: 创建定期清理任务（BullMQ repeatable job），删除超过 1 小时仍为 PENDING 状态的 Asset 行。

---

#### ✅ ~~P1 — 批量操作无分页/数量限制~~ — 已确认已有 max(100)

**文件**: `apps/api/src/jobs/job.controller.ts`

`POST /jobs/bulk/cancel` 和 `POST /jobs/bulk/delete` 接受的 `ids` 数组没有长度限制。用户可以传入上千个 ID，每个都会执行独立数据库查询。

```typescript
// job.service.ts — bulkCancel
for (const id of ids) {
  try {
    await this.cancel(userId, id);
  } catch { ... }
}
```

**建议**: 限制单次批量操作的 `ids.length <= 100`，在 DTO schema 中加 `.max(100)`。

---

#### 🟡 P1 — Number 输入允许 `NaN` / `Infinity` 到达后端

**文件**: `apps/api/src/jobs/job.service.ts:456-460`

```typescript
case 'number': {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) throw this.invalid(field.key, 'must be a number');
```

`Number.isFinite` 排除了 `NaN` 和 `Infinity`，但前端 Mobile 的 `WorkflowForm` 在 `onChangeText` 中只检查了 `!Number.isNaN(n)`，允许用户输入 `Infinity`（虽然极端）。Web 端 `<input type="number">` 不会产生 `Infinity` 但可以产生空字符串。

**影响**: 低风险，后端有兜底，但前端应保持一致。

---

#### 🟡 P1 — formatRelativeTime 不处理未来时间

**文件**: `apps/mobile/src/lib/format.ts:25-27`

```typescript
if (abs < 60 * 60) return `${Math.round(diffSec / 60)} min ago`;
if (abs < 60 * 60 * 24) return `${Math.round(diffSec / 3600)} h ago`;
return `${Math.round(diffSec / 86400)} d ago`;
```

当 `diffSec < 0`（未来时间，例如服务器时间比客户端快），大于 90 秒后会显示负数如 `-3 min ago`。

**建议**: 对 `diffSec < 0` 的大值显示 `in X min` 或 `just now`。

---

#### 🟡 P2 — Toast Store 无上限保护

**文件**: `apps/mobile/src/lib/stores/toast-store.ts:36`

```typescript
set((s) => ({ toasts: [...s.toasts, item] }));
```

如果短时间内触发大量 toast（如批量操作错误回调），数组会无限增长。虽然每条有 auto-dismiss timeout，但并发峰值时内存和渲染压力大。

**建议**: 限制最大显示数量（如 5 条），超出时 FIFO 淘汰最旧的。

---

### A3. 内存泄漏与资源管理

#### ✅ ~~P1 — WebSocket 客户端无心跳/ping-pong~~ — 已完成

**文件**: `apps/web/src/lib/ws-client.ts`、`apps/mobile/src/lib/ws-client.ts`

Web 和 Mobile 的 WS 客户端都没有实现心跳机制。在 NAT 环境、移动网络切换时，TCP 连接可能已经 dead 但 `onclose` 不会触发（半开连接），导致：
- 客户端以为连接正常，但实际消息丢失。
- 服务端累积 dead socket 占用内存。

**建议**: 
1. 客户端每 30 秒发一条 `ping` 消息，服务端回 `pong`。
2. 超过 3 次未收到 `pong` 则主动断开重连。

---

#### ✅ ~~P1 — Mobile WS 客户端只重试一次~~ — 已完成（指数退避重连）

**文件**: `apps/mobile/src/lib/ws-client.ts`

Mobile 端 WS 在 `onclose` 后只尝试一次重连。如果重连也失败，就永远断开了。

**建议**: 实现指数退避重连（backoff: 2s, 4s, 8s, 16s, max 60s），并在网络恢复时立即重连。

---

#### 🟡 P2 — OutputViewer 每次 modal 打开都创建新的 Gesture 实例

**文件**: `apps/mobile/src/components/OutputViewer.tsx:257-334`

`ViewerPage` 内的 `Gesture.Pinch()`, `Gesture.Tap()`, `Gesture.Pan()` 在每次渲染时重新创建。对于 FlatList 的 `renderItem`，这意味着每次页面滚动可能触发重建。

**建议**: 将 gesture 定义提升到 `useMemo` 中或使用 `Gesture.Exclusive()` 的缓存模式。

---

### A4. 竞态条件与并发

#### ✅ ~~P1 — Job 创建后入队失败未回滚~~ — 已完成

**文件**: `apps/api/src/jobs/job.service.ts:71-86`

```typescript
const created = await this.prisma.job.create({ ... });
await this.queue.enqueue(created.id); // 如果这行失败？
```

如果数据库 create 成功但 BullMQ enqueue 失败（Redis 宕机），数据库中会留下 `status=QUEUED` 但永远不会被执行的 job。

**建议**: 用事务 + 补偿：
1. 将数据库创建和 Redis 入队包在 try/catch 中。
2. 如果入队失败，立即将 job 标记为 FAILED 并通知用户。
3. 或使用 Transactional Outbox 模式。

---

#### 🟡 P1 — ComfyUI interrupt 是全局的，不是针对特定 prompt

**文件**: `apps/api/src/comfy/comfy.gateway.ts:111-128`

```typescript
async interruptRunning(baseUrl: string): Promise<boolean> {
  // ComfyUI does not distinguish "interrupt prompt X" from "interrupt current"
```

如果多个用户共享同一个 ComfyUI 实例，取消用户 A 的 job 会 interrupt 用户 B 正在执行的 prompt。

**建议**: 
1. 在取消前检查 ComfyUI 当前执行的 prompt_id 是否匹配目标 job。
2. 如果不匹配，只在数据库中标记 CANCELLED，不发 interrupt。

---

### A5. 类型安全与数据验证

#### 🟡 P1 — Prisma JSON 字段缺乏运行时验证

**文件**: `apps/api/src/workflows/workflow.service.ts:176-178`、`apps/api/src/jobs/job.service.ts:58-59`

```typescript
graph: row.graph as unknown as WorkflowGraph,
paramSchema: row.paramSchema as unknown as ParamSchema,
paramBindings: row.paramBindings as unknown as ParamBindings,
```

从数据库读取的 JSON 字段直接 `as unknown as T` 强转，没有运行时 zod parse。如果数据库中数据被手动修改或迁移出错，应用会以不可预测的方式崩溃。

**建议**: 对从数据库读取的 JSON 字段加 zod `.safeParse()`，至少在 debug/staging 模式下启用校验。

---

#### 🟡 P2 — Shared 类型定义和 API 响应缺乏统一的 Response Envelope

虽然 `api-client.ts` 中对 `{ success, data, error }` 格式做了解包，但类型系统没有泛型 `ApiResponse<T>` 强制所有端点返回统一结构。

**建议**: 定义 `ApiResponse<T> = { success: true; data: T } | { success: false; error: { code: string; message: string } }` 并在 shared 包中导出。

---

### A6. 性能问题

#### ✅ ~~P1 — 工作流列表无索引优化~~ — 已完成（DB 索引已添加）

**文件**: `apps/api/src/workflows/workflow.service.ts:64-88`

```typescript
where.OR = [
  { createdById: user.id },
  { isShared: true },
];
```

`OR` 查询在数据量大时性能差。Prisma schema 中未见对 `(createdById, isActive)` 或 `(isShared, isActive)` 的复合索引。

**建议**: 在 `schema.prisma` 中添加：
```prisma
@@index([createdById, isActive])
@@index([isShared, isActive])
```

---

#### 🟡 P1 — Job 列表 limit=50 硬编码且无分页 UI

**文件**: `apps/mobile/src/screens/JobListScreen.tsx:103`

```typescript
query: { limit: 50 }
```

Mobile 端固定拉 50 条不翻页。API 支持 cursor 分页但客户端未实现 infinite scroll。用户如果有 >50 个 job 就看不到旧的了。

**建议**: 实现 `onEndReached` 触发加载下一页（使用 `nextCursor`）。

---

#### 🟡 P2 — AssetThumb 每个缩略图都发独立 API 请求

**文件**: `apps/mobile/src/components/AssetThumb.tsx:31-34`

```typescript
const q = useQuery({
  queryKey: ['asset', assetId],
  queryFn: () => apiFetch<Asset>(`/assets/${assetId}`),
});
```

在 Job 详情页中，如果有 10 个 output，就会并发 10 个 `/assets/:id` 请求来获取 presigned download URL。

**建议**: 
1. API 增加 `GET /assets?ids=id1,id2,...` 批量查询端点。
2. 或在 Job Detail 响应中直接嵌入 output asset 的 downloadUrl。

---

## B. 功能完整性对标商业 SaaS

以 Midjourney、Runway、ComfyDeploy 等商业产品为基准：

### B1. 缺失的核心商业功能

| # | 功能 | 重要度 | 说明 |
|---|------|--------|------|
| 1 | **支付系统 / Credits 额度** | 🔴 P0 | 无付费机制。商业产品必须有计费模型：包月/按次/Credits。需集成 Stripe/支付宝等。 |
| 2 | **用户配额与限流** | 🔴 P0 | 无并发 job 数量限制、每日/每月使用量限制。任何注册用户可无限提交 job。 |
| 3 | **Token Refresh / 长期会话** | 🔴 P0 | 见 A1 节。15 分钟后用户被踢。 |
| 4 | **注册邮箱验证** | 🟡 P1 | 任何邮箱格式即可注册，无验证邮件。攻击者可用假邮箱注册大量账号。 |
| 5 | **忘记密码 / 重置密码** | 🟡 P1 | 无密码重置流程。用户忘记密码则完全无法恢复账号。 |
| 6 | **用户协议 / 隐私政策** | 🟡 P1 | 注册时无用户服务协议和隐私政策确认。商业产品法律合规必需。 |
| 7 | **GDPR / 数据导出与删除** | 🟡 P1 | 无 "导出我的数据" 或 "删除我的账号" 功能。欧洲用户法规要求。 |
| 8 | **操作通知系统** | 🟡 P1 | Job 完成后无推送通知（App Push / Email / In-App 通知中心）。用户需手动轮询查看。 |
| 9 | **用户 Profile 编辑** | 🟡 P2 | 无法修改头像、显示名称、密码。Profile 页仅展示只读信息和退出按钮。 |
| 10 | **输出图片画廊 / 收藏** | 🟡 P2 | 输出图片绑在 Job 上，无独立的 "我的作品集" / 收藏夹功能。 |
| 11 | **使用量统计仪表板** | 🟡 P2 | 管理员和用户都无法查看使用量统计（总 job 数、成功率、平均耗时等）。 |
| 12 | **多语言/国际化 (i18n)** | 🟡 P2 | 中英混杂：Mobile 全中文 UI、Web 全英文 UI、API 错误消息英文。商业产品需统一。 |
| 13 | **Team/Organization 协作** | 🟢 P3 | 无团队概念。商业产品通常支持 workspace/team 级别的 workflow 共享和权限管理。 |
| 14 | **Webhook / API Key 集成** | 🟢 P3 | 无对外 API Key 机制。用户无法通过外部脚本/自动化调用 job 提交。 |
| 15 | **版本化 Workflow 回滚** | 🟢 P3 | Workflow 有 version 计数但无法查看/回滚到历史版本。 |

---

### B2. 现有功能的不足

#### 🔴 管理员后台功能简陋

**文件**: `apps/mobile/src/screens/AdminScreen.tsx`、`apps/web/src/app/(app)/admin/users/page.tsx`

当前管理后台仅有：
- 版本管理（Mobile 端）
- 用户列表 + 启用/禁用（两端）

缺少：
- **Job 管理**: 管理员无法查看/取消其他用户的 job（Mobile 端 admin view 只能看不能操作他人 job）。
- **Workflow 管理**: 无 workflow 审核/全局管理界面。
- **系统监控**: 无 Redis 队列深度、ComfyUI 健康状态、活跃连接数等信息。
- **审计日志查看**: 审计日志只写不读，管理员无法在 UI 中查看。
- **公告/维护模式**: 无法发布系统公告或切换到维护模式。

---

#### 🟡 Workflow 上传仅支持 JSON 粘贴/文件

**文件**: `apps/mobile/src/screens/UploadWorkflowScreen.tsx`

没有：
- 从 URL 导入 workflow
- 从 ComfyUI 实例直接拉取当前 workflow
- Workflow 模板市场/Gallery（其他用户共享的公开 workflow 浏览）

---

#### 🟡 Job 输出无水印/元数据

商业产品通常对免费用户的输出加水印，或在图片 EXIF 中嵌入生成参数（prompt、seed 等）方便复现。

---

## C. 产品设计与用户旅程

### C1. 用户注册与引导

#### 🔴 无新用户引导 (Onboarding)

注册完成后直接进入空白 Workflow 列表。新用户面对的是：
- 空的工作流列表 + EmptyState "还没有工作流"
- 没有教程、示例 workflow、或引导步骤
- 不知道如何上传 ComfyUI 的 API Format JSON

**商业对标**: 
- Midjourney: 注册后直接进入 Discord 频道，有 `/imagine` 示例引导。
- ComfyDeploy: 有预置模板和一键 Fork 功能。

**建议**:
1. 预置 2-3 个示例 Workflow 模板（标记为 `isShared: true`）。
2. 首次使用时显示引导 Modal/教程 overlay（3-4 步走完核心流程）。
3. 空状态页面加上 "创建你的第一个工作流" 的引导按钮和图文说明。

---

#### 🟡 注册页面缺少字段验证反馈

**文件**: `apps/web/src/app/(auth)/register/page.tsx`、`apps/mobile/src/screens/LoginScreen.tsx`

- Web 注册页：密码没有强度指示器、无 "确认密码" 字段。
- Mobile 端：没有注册页（只有登录页）。新用户只能通过 Web 注册，这对纯 Mobile 用户是断点。

**建议**: Mobile 端增加注册入口；Web 端增加密码强度指示、确认密码字段。

---

### C2. 日常使用体验

#### 🟡 P1 — 工作流参数表单缺少实时预览

**文件**: `apps/mobile/src/components/WorkflowForm.tsx`、`apps/web/src/components/workflow-form.tsx`

- 数值参数无 Slider 控件，只有纯文本输入。对于 `steps`, `cfg_scale`, `denoise_strength` 等常见参数，slider 更直观。
- Enum 参数在 Web 端是 `<select>` 下拉框，在 Mobile 端是 chip 组，视觉差异大。
- 缺少 "参数预设" 功能：用户无法保存常用参数组合并一键应用。

---

#### 🟡 P1 — Job 状态变化无实时推送到列表页

**文件**: `apps/mobile/src/screens/JobListScreen.tsx:101`

```typescript
refetchInterval: selectionMode ? false : 5_000,
```

列表页使用 5 秒轮询而非 WebSocket 推送。这意味着：
- 用户提交 job 后需等最多 5 秒才看到状态变化。
- 大量用户同时在线时对 API 产生不必要的轮询压力。

**建议**: 利用已有的 WebSocket 基础设施，在列表页也订阅 `job.status` 事件，实时更新对应行。

---

#### 🟡 P1 — 上传 Workflow 失败后状态不可恢复

**文件**: `apps/mobile/src/screens/UploadWorkflowScreen.tsx`

如果在 "解析工作流" 或 "保存工作流" 步骤 API 报错（如网络中断），用户看到一个 toast 错误消息后，按钮恢复可用状态。但如果用户是在 review 阶段，已编辑的参数 label/key 都丢失了，因为整个 phase state 被 reset 了。

**建议**: 保留 review 阶段的编辑状态，错误后允许用户重新提交而非回到 phase 1。

---

#### 🟡 P2 — Job 详情页无法查看完整参数

Job Detail 响应包含 `params` 对象但 UI 未展示所有参数。用户无法复查 "我上次用了什么 cfg_scale 值？" 除了点击 "重新提交" 去看预填的表单。

**建议**: 在 Job Detail 页增加 "参数" 展开面板，以 key-value 列表展示所有提交的参数。

---

### C3. 管理员体验

#### 🟡 P1 — Admin 页面无权限保护路由（Web 端）

**文件**: `apps/web/src/app/(app)/admin/users/page.tsx`

Web 端 admin 页面没有前端路由守卫。虽然 API 有 `@Roles(ROLES.ADMIN)` 保护，但非 admin 用户手动访问 `/admin/users` 会看到一个空白/错误页面而非友好提示。

**建议**: 在 admin layout 中检查 `me.role`，非 admin 重定向或显示 403 页面。

---

#### 🟡 P2 — 用户管理无搜索/分页

**文件**: `apps/mobile/src/screens/AdminScreen.tsx:222`

```typescript
query: { limit: 100 }
```

硬编码拉 100 个用户，无搜索框、无分页。当用户数超过 100 时，无法看到更多用户。

**建议**: 增加搜索（按 email/name）、分页、排序功能。

---

### C4. UI/UX 细节打磨

#### 🟡 P1 — 中英文混杂不一致

| 位置 | 语言 | 示例 |
|------|------|------|
| Mobile UI 文案 | 中文 | "提交任务"、"已保存到相册" |
| Web UI 文案 | 英文 | "Submit job"、"Downloaded" |
| API 错误消息 | 英文 | "Missing required param" |
| Shared DTO 字段描述 | 英文 | `email`, `password` |

**建议**: 确定一种主要语言，使用 i18n 框架（`react-i18next` for Web, `expo-localization` + `i18next` for Mobile）统一管理。

---

#### 🟡 P1 — Web 端无 loading skeleton

**文件**: `apps/web/src/app/(app)/workflows/page.tsx`、`apps/web/src/app/(app)/jobs/page.tsx`

Web 端的加载状态仅显示一个 spinner 文字 "Loading..."，无 skeleton 占位。Mobile 端已实现精细的 Skeleton 组件。

**建议**: 在 Web 端也实现 skeleton 加载占位，保持两端体验一致。

---

#### 🟡 P2 — Mobile 端无暗色/亮色主题切换

**文件**: `apps/mobile/src/theme.ts`

Mobile 端硬编码暗色主题，无切换选项。部分用户偏好亮色模式。

---

#### 🟡 P2 — Web 端缺少 Mobile 端已有的功能

| 功能 | Mobile | Web |
|------|--------|-----|
| 强制更新弹窗 | ✅ ForceUpdateModal | N/A（浏览器无需） |
| 上传工作流 | ✅ UploadWorkflowScreen | ❌ 完全缺失 |
| 管理员版本管理 | ✅ AdminScreen | ❌ 只有用户管理 |
| Job 批量操作 | ✅ BulkActionBar | ❌ 无批量选择 |
| Job 清空队列 | ✅ 清空队列按钮 | ❌ 缺失 |
| 输出图片手势缩放 | ✅ Pinch/Pan/DoubleTap | ❌ 无缩放 |
| 上传进度条 | ✅ Progress bar | ❌ 只有文字 "Uploading..." |

Web 端相对 Mobile 端功能缺失较多，对于优先使用 PC 的用户体验打折。

---

### C5. 可访问性 (Accessibility)

#### 🟡 P2 — 缺少 ARIA 标签和语义化

- Mobile: 大部分 `Pressable` 缺少 `accessibilityLabel`/`accessibilityRole`。
- Web: 按钮和交互元素基本有 `aria-label`，但 form 验证错误未关联到 `aria-describedby`。
- 对比度: 暗色主题下 `muted` 色 `#a1a1aa` 在 `#0b0b0e` 背景上的对比度约 7:1（满足 AAA），但 `border` 色 `#26262f` 可能不够。

---

## D. 基础设施与运维

#### 🔴 P0 — 无数据库备份策略

**文件**: `deploy/docker-compose.prod.yml`

PostgreSQL 数据卷挂载到 `postgres_data`，但无自动备份 cron、无远程备份、无 point-in-time recovery 配置。

**建议**: 增加 `pg_dump` 定时备份到 S3 的 sidecar 容器或 cron job。

---

#### ✅ ~~P0 — 无健康检查 / 监控 / 告警~~ — 健康检查已完成

- Docker Compose 中有基础 `healthcheck`，但无外部监控（Prometheus/Grafana/UptimeRobot）。
- 无 APM（Application Performance Monitoring）。
- 无异常告警通知（Slack/Email/PagerDuty）。

**建议**: 
1. 添加 `/health` 端点（检查 DB、Redis、S3 连通性）。
2. 集成 Sentry（错误追踪）、Prometheus（指标）、Grafana（可视化）。

---

#### 🟡 P1 — 无 CI/CD 流水线

未见 GitHub Actions、GitLab CI 或其他 CI/CD 配置文件。

**建议**: 至少实现：
1. PR 级别: lint + type-check + unit test
2. Main 分支: 自动构建 Docker 镜像并推送 registry
3. 部署: SSH 到服务器 `docker compose pull && up -d`

---

#### 🟡 P1 — 无日志聚合

- API 使用 NestJS Logger 输出到 stdout。
- Docker Compose 未配置日志驱动（默认 json-file，可能磁盘爆满）。

**建议**: 配置 `logging: { driver: "json-file", options: { max-size: "10m", max-file: "3" } }`，并考虑 ELK/Loki 集中日志。

---

#### 🟡 P1 — S3 (MinIO) 无备份

MinIO 数据（用户上传和生成的图片）无备份策略。磁盘损坏即丢失。

---

#### 🟡 P2 — 缺少 staging / preview 环境

只有 production docker-compose。无法安全测试新功能。

---

## E. 优先级矩阵

### 🔴 P0 — 必须在上线前修复（阻塞商业化）

| # | 项目 | 工作量估算 | 状态 |
|---|------|-----------|------|
| 1 | Refresh Token 实现 + 客户端自动续期 | 3-5 天 | ✅ 已完成 |
| 2 | 支付系统 / Credits 额度模型 | 10-15 天 | ⬚ 待做 |
| 3 | 用户并发/配额限制 | 3-5 天 | ⬚ 待做 |
| 4 | WebSocket Token 传输安全化 | 1-2 天 | ✅ 已完成 |
| 5 | 数据库自动备份 | 0.5 天 | ⬚ 待做 |
| 6 | Job 执行超时保护 | 1 天 | ✅ 已完成 |
| 7 | 健康检查 + 基础监控 | 1-2 天 | ✅ 已完成 |

### 🟡 P1 — 上线后优先迭代

| # | 项目 | 工作量估算 | 状态 |
|---|------|-----------|------|
| 8 | 邮箱验证 + 忘记密码 | 3-5 天 | ⬚ 待做 |
| 9 | 用户协议 / 隐私政策页面 | 1 天 | ⬚ 待做 |
| 10 | 新用户引导流程 | 2-3 天 | ⬚ 待做 |
| 11 | 推送通知（Job 完成）| 3-5 天 | ⬚ 待做 |
| 12 | 安全响应头 (Helmet) | 0.5 天 | ✅ 已完成 |
| 13 | 中英文统一 / i18n | 5-8 天 | ⬚ 待做 |
| 14 | Web 端功能补齐（上传 workflow、批量操作等）| 5-8 天 | ⬚ 待做 |
| 15 | 孤儿 Asset 清理任务 | 1 天 | ✅ 已完成 |
| 16 | WS 心跳机制 | 1 天 | ✅ 已完成 |
| 17 | 去除客户端明文密码存储 | 0.5 天 | ✅ 已完成 |
| 18 | Admin 路由守卫 + 管理功能增强 | 2-3 天 | ⬚ 待做 |
| 19 | Job 列表分页 / 无限滚动 | 1-2 天 | ⬚ 待做 |
| 20 | CI/CD 流水线 | 1-2 天 | ⬚ 待做 |
| 21 | DB 索引优化 | 0.5 天 | ✅ 已完成 |
| 22 | Body size 限制 | 0.5 天 | ✅ 已完成 |
| 23 | 批量操作 ID 数量限制 | 0.5 天 | ✅ 已确认 |
| 24 | InterruptRunning 匹配 prompt_id | 1 天 | ⬚ 待做 |
| 25 | Job 入队失败回滚 | 1 天 | ✅ 已完成 |

### 🟢 P2/P3 — 中长期规划

| # | 项目 | 工作量估算 |
|---|------|-----------|
| 26 | GDPR 数据导出/删除 | 3-5 天 |
| 27 | 用户 Profile 编辑 | 2-3 天 |
| 28 | 输出画廊 / 收藏夹 | 5-8 天 |
| 29 | 使用量统计仪表板 | 3-5 天 |
| 30 | 参数预设功能 | 2-3 天 |
| 31 | Team / Organization | 10-15 天 |
| 32 | Webhook / API Key | 3-5 天 |
| 33 | Workflow 版本回滚 | 3-5 天 |
| 34 | 暗/亮主题切换 | 2-3 天 |
| 35 | Accessibility 完善 | 3-5 天 |

---

> **总结**: 当前项目在技术架构上已具备良好骨架（NestJS + Prisma + BullMQ + React Native + Next.js），核心的 Workflow 上传 → 参数化 → Job 提交 → ComfyUI 执行 → 输出查看的 end-to-end 流程已跑通。但距离商业上线标准，主要差距集中在 **认证续期（Refresh Token）**、**计费系统**、**用户配额**、**安全加固** 四个基础设施层面，以及 **用户引导**、**i18n**、**功能对齐** 三个产品体验层面。建议按优先级矩阵逐步推进，P0 项必须在任何面向用户的发布前完成。
