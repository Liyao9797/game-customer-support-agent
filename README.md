# Game Customer Support Agent v3

面向游戏运营场景的 AI 客服与玩家反馈协同产品。项目以“途游斗地主”为演示业务，已经从静态原型升级为可公网运行的 Online MVP：玩家通过 Agent 咨询和提交问题，运营在统一工作台处理工单，系统将结构化数据同步至飞书多维表格，并通过 P0 实时通知和定时运营报告形成闭环。

## 项目定位

本项目不是通用聊天机器人，也不尝试复刻完整客服 SaaS。它重点验证 AI Agent 能否进入真实游戏运营工作流，并完成从玩家表达、信息追问、工单生成到运营处理和结果回查的完整链路。

当前已实现：

- 玩家端：规则咨询、活动答疑、充值/BUG/举报/建议反馈提交和工单结果查询。
- Agent：意图识别、关键信息追问、知识库回答、结构化摘要、分类和 P0-P3 优先级判断。
- Node.js 服务：玩家端、运营端和飞书共享同一套 API 与 SQLite 数据。
- 运营工作台：工单列表、固定排序、状态流转、处理结论和外部协同失败重试。
- 飞书协同：工单写入多维表格；P0 实时群通知；P1-P3 汇总进入运营报告。
- 定时报告：日报、周报、月报共用一个调度入口，按“月报 > 周报 > 日报”选择当期唯一报告。
- 可靠性：`client_request_id` 幂等创建、SQLite 持久化、表格与通知独立状态、失败恢复、备份与线上 smoke test。
- 线上部署：阿里云香港 ECS、Docker Compose、Nginx、持久化磁盘和宿主机 Cron。

## v3 核心闭环

```mermaid
flowchart LR
    Player["玩家提交问题"] --> Agent["Agent 理解与追问"]
    Agent --> API["Node.js API"]
    API --> DB[("SQLite\n唯一事实来源")]
    DB --> PlayerQuery["玩家查询进度与处理结论"]
    DB --> Ops["运营工作台"]
    DB --> FeishuTable["飞书多维表格\n协作副本"]
    FeishuTable --> P0["P0 群实时通知"]
    Ops --> DB
    DB --> Report["日报 / 周报 / 月报"]
    Report --> Group["飞书运营群"]
```

关键数据原则：

- SQLite 是唯一事实来源，飞书表格是运营协作副本。
- 数据库创建成功后立即向玩家返回工单 ID，不等待飞书完成。
- 表格同步和群通知分别记录结果、分别重试。
- P0 实时通知并 @所有人；P1-P3 不发送实时消息，统一进入运营报告。
- `resolved` 必须填写处理结论，玩家可以查询最终结果。
- 定时报告使用持久化开关控制，成功记录写入 SQLite，避免重复发送。

## 项目边界

本期不实现：

1. 多用户登录、权限系统和多租户。
2. 多客服分配、通讯录同步和复杂审批。
3. Redis、消息队列、分布式任务和多数据库。
4. 飞书卡片交互、飞书回调和复杂 RAG。
5. 真实订单系统、完整人工客服平台和商业客服 SaaS。
6. 复杂数据看板、LLM 报告总结和多游戏管理。

## 在线演示与完整闭环

当前 v3 部署在阿里云香港 ECS。域名和 HTTPS 尚未配置，演示环境暂时使用公网 IP：

- 玩家端：`http://47.76.161.54/app/player.html`
- 运营端：`http://47.76.161.54/app/ops.html`
- 健康检查：`http://47.76.161.54/api/health`

推荐使用一条 P0 充值异常展示主闭环：

1. 玩家输入“充值 30 元后道具没到账”。
2. Agent 识别为支付充值问题，追问玩家 ID、时间、金额和订单信息。
3. 玩家确认后，服务端通过 `client_request_id` 幂等创建工单并立即返回工单 ID。
4. 服务端异步写入飞书多维表格；P0 工单向测试群发送实时通知并 @所有人。
5. 运营在工作台将工单依次更新为“已受理”“处理中”。
6. 运营填写处理结论并标记“已处理”，数据库成功后更新飞书原记录。
7. 玩家使用工单 ID 查询最新状态和最终处理结论。
8. 当天反馈在 19:30 进入日报；周五或月末按优先级改为发送周报或月报，单次只发送一种报告。

外部服务失败不会推翻玩家提交结果。飞书表格或通知失败时，运营端分别展示失败状态并提供独立重试；已经成功的通知不会重复发送。

### README 截图清单

当前仓库尚未提交 v3 截图。完成线上调度验收后，按以下顺序采集并放入 `docs/assets/readme/`：

| 顺序 | 建议文件名 | 必须展示的画面 | 说明重点 |
| --- | --- | --- | --- |
| 1 | `01-player-agent-clarification.png` | 玩家描述充值异常，Agent 追问关键信息 | Agent 理解与多轮追问 |
| 2 | `02-player-ticket-created.png` | 提交成功和工单 ID | SQLite 成功即返回、幂等创建 |
| 3 | `03-feishu-table-ticket.png` | 飞书多维表格中的结构化工单 | 真实飞书协作副本、字段可筛选 |
| 4 | `04-feishu-p0-alert.png` | P0 群通知和 @所有人 | 高优问题实时触达 |
| 5 | `05-ops-resolution.png` | 运营工作台状态流转和处理结论 | 人机协同处理流程 |
| 6 | `06-player-resolution-query.png` | 玩家查询到已处理状态和结论 | 玩家—运营数据闭环 |
| 7 | `07-feishu-operations-report.png` | 日报、周报或月报群消息 | 运营统计、调度优先级和去重 |

截图前需要隐藏浏览器账号、飞书个人信息、Webhook、App Secret、服务器终端和其他无关群聊内容。测试数据使用虚构玩家 ID，不展示真实订单或个人信息。

## 文档目录

v3 实现依据：

- [V3_PRD.md](docs/V3_PRD.md)：产品范围、业务规则和验收标准。
- [V3_INTERACTION_SPEC.md](docs/V3_INTERACTION_SPEC.md)：玩家端与运营端交互、按钮和异常状态。
- [V3_WIREFRAMES.md](docs/V3_WIREFRAMES.md)：关键页面线框图和状态示意。
- [DEPLOY_ALIYUN_ECS.md](docs/DEPLOY_ALIYUN_ECS.md)：阿里云 ECS、Docker、Nginx、SQLite 和 Cron 部署说明。
- [V3_NEXT_ITERATION_BACKLOG.md](docs/V3_NEXT_ITERATION_BACKLOG.md)：已登记但不阻塞当前版本的优化项。

Agent 与业务规则：

- [INTENT_AND_ROUTING_RULES.md](docs/INTENT_AND_ROUTING_RULES.md)：意图、分类和路由规则。
- [PRIORITY_RULES.md](docs/PRIORITY_RULES.md)：P0-P3 优先级规则。
- [AGENT_EVALUATION_FRAMEWORK.md](docs/AGENT_EVALUATION_FRAMEWORK.md)：Agent 评测框架。
- [AGENT_EVALUATION_CASES.md](docs/AGENT_EVALUATION_CASES.md)：Agent 人工评测用例。
- [knowledge_base/](docs/knowledge_base/)：可检索游戏知识条目和验收问题。

`PLAYER_WEBVIEW_SPEC.md` 和 `OPS_WORKBENCH_SPEC.md` 保留为 v1/v2 历史设计记录，不作为 v3 实现依据。其余阶段文档可在 [docs/](docs/) 中查阅。

## 本地运行

环境要求：Node.js 22 或更高版本。

```bash
npm install
cp .env.example .env
npm start
```

默认使用 `./data/v3-feedbacks.sqlite`。未填写飞书变量时，玩家端、运营端和 SQLite API 仍可本地运行，飞书协同状态会显示为未配置。

浏览器访问：

- 玩家端：`http://127.0.0.1:3000/app/player.html`
- 运营端：`http://127.0.0.1:3000/app/ops.html`
- 健康检查：`http://127.0.0.1:3000/api/health`

开发模式使用：

```bash
npm run dev
```

## 测试与线上 smoke

运行完整自动测试：

```bash
npm test
```

真实闭环 smoke 会创建一条 P0 工单、写入飞书多维表格、发送群通知、推进运营状态并验证玩家查询，因此必须显式授权：

```bash
RUN_REAL_FEISHU=1 \
SMOKE_BASE_URL=http://47.76.161.54 \
npm run smoke:v3
```

服务或容器重启后，使用 smoke 输出的工单 ID 验证 SQLite 持久化：

```bash
SMOKE_BASE_URL=http://47.76.161.54 \
npm run smoke:v3 -- verify FB2026XXXXXXXX
```

## 线上部署

当前环境使用阿里云香港 ECS（Ubuntu 22.04）承载单机 Online MVP：

```text
公网请求 → Nginx :80 → Node.js :3000 → SQLite 持久化目录
                                      ↘ 飞书开放平台 / 群机器人
宿主机 Cron 19:30 → 容器内统一报告调度器
```

容器只把 Node 端口绑定到 `127.0.0.1:3000`，公网统一经过 Nginx。SQLite 宿主机目录为 `/opt/game-customer-support-agent/data`，重建容器不会删除工单和报告历史。完整安装、更新和故障处理命令见 [阿里云 ECS 部署说明](docs/DEPLOY_ALIYUN_ECS.md)。

### 环境变量与密钥

仓库只保留 [.env.example](.env.example)。真实 `.env`、飞书密钥和数据库文件不得提交到 Git，也不得出现在截图或日志中。

| 变量 | 当前用途 |
| --- | --- |
| `NODE_ENV` | 线上设置为 `production` |
| `PORT` / `HOST` | Node 服务监听端口和地址 |
| `APP_BASE_URL` | 公网根地址；配置域名后替换为 HTTPS 地址 |
| `TZ` | 固定为 `Asia/Shanghai` |
| `DATABASE_PATH` | SQLite 文件路径；线上指向容器持久化目录 |
| `HOST_DATA_PATH` | Docker Compose 挂载的宿主机持久化目录 |
| `DATABASE_URL` | PostgreSQL 迁移预留，当前留空 |
| `FEISHU_APP_ID` / `FEISHU_APP_SECRET` | 飞书应用鉴权 |
| `FEISHU_BITABLE_APP_TOKEN` / `FEISHU_BITABLE_TABLE_ID` | 飞书多维表格同步目标 |
| `FEISHU_BOT_WEBHOOK` / `FEISHU_BOT_SECRET` | 飞书群机器人通知和签名 |
| `CRON_SECRET` | 外部调度接口预留；当前 ECS 宿主机 Cron 不使用 |

`/api/health` 只返回服务、数据库和协同配置状态，不返回路径、Webhook、Token 或 Secret。玩家端和运营端使用同源 `/api`，更换公网域名不需要修改前端请求地址。

### SQLite 持久化与备份

服务启动时会创建数据库父目录并检查可写性，失败时直接停止，不会退回临时数据库。使用项目脚本创建一致性备份：

```bash
npm run db:backup
npm run db:backup -- /指定目录/manual.sqlite
```

Docker 环境示例：

```bash
docker compose exec support-agent npm run db:backup -- \
  /app/runtime-data/backups/manual.sqlite
```

恢复前先停止服务并保留当前数据库副本，再将通过 `integrity_check` 的备份恢复到 `DATABASE_PATH`。不要直接复制正在运行的 `.sqlite`、`-wal` 和 `-shm` 文件作为备份。

### 定时运营报告

ECS Cron 每天北京时间 19:30 调用一次统一调度器。应用内部按以下优先级只发送一种报告：

```text
每月最后一个工作日：月报
其他周五：周报
其他日期：日报
```

报告默认关闭。开启和关闭使用 SQLite 同目录下的持久化开关文件：

```bash
# 开启
install -m 644 -o 1000 -g 1000 /dev/null \
  /opt/game-customer-support-agent/data/report-scheduler.enabled

# 关闭
rm -f /opt/game-customer-support-agent/data/report-scheduler.enabled
```

检查开关和 Cron 日志：

```bash
test -f /opt/game-customer-support-agent/data/report-scheduler.enabled \
  && echo enabled || echo disabled

tail -n 100 /var/log/game-customer-support-agent-reports.log
```

每类报告分别记录上次成功截止时间；发送成功后不会重复发送，失败时保留错误并允许下一次重试。测试时不要在 19:30 前手动执行真实报告，否则会提前占用当天统计窗口。
