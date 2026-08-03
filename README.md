# Game Customer Support Agent v3

一个面向游戏场景的 AI 客服与运营协同 MVP，展示玩家反馈从 Agent 理解、关键信息追问、结构化工单，到 SQLite 持久化、飞书多维表格同步、P0 群通知、运营处理和玩家查询结果的完整闭环。

本仓库是脱敏后的求职作品公开版本，使用匿名游戏、玩法和演示数据，不包含真实玩家数据或飞书密钥。

## 核心流程

```text
玩家提交问题
→ Agent 识别意图并追问缺失信息
→ 服务端幂等创建结构化工单
→ SQLite 保存后立即返回工单 ID
→ 后台同步飞书多维表格
→ P0 问题实时通知测试群
→ 运营受理、处理并填写处理结论
→ 飞书原记录更新
→ 玩家查询最新状态和处理结论
```

## v3 已实现

- 玩家端：规则咨询、反馈提交、工单编号和处理结果查询。
- Agent：意图识别、关键信息追问、分类、优先级判断和结构化摘要。
- 服务端：Node.js API、SQLite 持久化和 `client_request_id` 幂等创建。
- 运营端：共享工单列表、状态流转、处理结论和协同失败重试。
- 飞书：真实多维表格新增/更新，P0 群通知并 `@所有人`。
- 失败恢复：数据库是唯一事实来源；飞书失败不影响玩家获得工单 ID。
- 运营报告：日报、周报、月报生成与飞书发送脚本。
- 验证：63 项自动测试和一条精简版真实闭环 smoke。

范围刻意保持为个人作品级 MVP，不包含登录、权限、多租户、Redis、消息队列、复杂 RAG 或飞书回调。

## 系统边界

```text
玩家端 / 运营端
        ↓ HTTP API
Node.js 服务
        ↓
SQLite（唯一事实来源）
        ↓ 后台协同
飞书多维表格 + 测试群机器人
```

- SQLite 写入成功即代表玩家提交成功。
- 飞书表格是运营协作副本。
- 表格同步和群通知分别记录状态、分别重试。
- 仅 P0 实时通知；P1/P2/P3 不发送即时群消息。
- `resolved` 必须填写处理结论，玩家端可查询该结论。

## 产品截图

### 玩家反馈追问

![玩家端 BUG 反馈追问流程](docs/assets/player-feedback-flow.png)

### 结构化确认卡

![玩家端反馈确认卡](docs/assets/player-feedback-confirm.png)

### 提交成功与进度查询

![玩家端反馈提交成功与进度查询](docs/assets/player-submit-success.png)

### 运营工作台

![产品运营端反馈工作台](docs/assets/ops-workbench-feedback.png)

## 本地运行

要求：Node.js 22 或更高版本。

```bash
npm ci
cp .env.example .env
npm start
```

访问：

```text
玩家端：http://127.0.0.1:3000/app/player.html
运营端：http://127.0.0.1:3000/app/ops.html
健康检查：http://127.0.0.1:3000/api/health
```

未配置飞书时，玩家端、运营端和 SQLite 仍可运行；健康检查会将协同配置标记为未完成。

## 环境变量

```dotenv
NODE_ENV=development
PORT=3000
HOST=0.0.0.0
APP_BASE_URL=http://localhost:3000
TZ=Asia/Shanghai
DATABASE_PATH=./data/v3-feedbacks.sqlite
HOST_DATA_PATH=./runtime-data
DATABASE_URL=
FEISHU_APP_ID=
FEISHU_APP_SECRET=
FEISHU_BITABLE_APP_TOKEN=
FEISHU_BITABLE_TABLE_ID=
FEISHU_BOT_WEBHOOK=
FEISHU_BOT_SECRET=
CRON_SECRET=
```

`.env`、SQLite、日志和 `node_modules` 已被 Git 忽略。真实密钥应只保存在本地 `.env` 或部署平台的 Secret 中。

## 公网部署

仓库提供非 root Node 镜像、Docker Compose、SQLite 宿主机持久化、容器健康检查和 Nginx 反向代理配置。阿里云 Ubuntu ECS 的完整部署步骤见 [部署说明](docs/DEPLOY_ALIYUN_ECS.md)。

## 测试与 smoke

```bash
npm test
```

真实飞书 smoke 会创建一条 P0 工单、写入多维表格并发送测试群通知：

```bash
RUN_REAL_FEISHU=1 \
SMOKE_BASE_URL=http://127.0.0.1:3000 \
npm run smoke:v3
```

服务重启后验证 SQLite 持久化：

```bash
SMOKE_BASE_URL=http://127.0.0.1:3000 \
npm run smoke:v3 -- verify <工单ID>
```

公开发布前检查：

```bash
node scripts/check_public_release.js
```

## 运营报告

```bash
npm run feishu:daily-report
npm run feishu:weekly-report
npm run feishu:monthly-report
```

报告脚本使用 SQLite 工单数据生成精简运营摘要。线上定时调度将在部署环境中通过受保护的 HTTP 触发器或 GitHub Actions 配置。

## 关键文档

- [v3 PRD](docs/V3_PRD.md)
- [v3 交互规格](docs/V3_INTERACTION_SPEC.md)
- [v3 线框图](docs/V3_WIREFRAMES.md)
- [演示脚本](docs/DEMO_SCRIPT.md)
- [作品集 Case Study](docs/PORTFOLIO_CASE_STUDY.md)
- [公开数据与脱敏边界](docs/PUBLIC_DATA_NOTICE.md)
- [Agent 评测框架](docs/AGENT_EVALUATION_FRAMEWORK.md)
- [阿里云 ECS 部署说明](docs/DEPLOY_ALIYUN_ECS.md)

历史 v1 MVP 可通过 `v1-mvp` 分支和 `v1.0.0` Release 查看。
