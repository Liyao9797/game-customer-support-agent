# Game Customer Support Agent v3 线框图与关键状态

> **v3 实施状态（2026-07-30）**：玩家端、运营工作台、协同状态与处理结论已实现；报告通过命令行脚本发送，暂未在运营工作台增加报告按钮。

版本：v3.1
状态：评审修改稿
关联文档：[V3_PRD.md](V3_PRD.md) · [V3_INTERACTION_SPEC.md](V3_INTERACTION_SPEC.md)

## 1. 使用说明

本文使用低保真线框表达信息层级、控件位置和状态变化，不定义颜色、字体、圆角和品牌视觉。

- 玩家端按手机 WebView 设计，参考宽度 390px。
- 运营端按桌面工作台设计，参考宽度 1440px。
- 方框代表页面区域，不代表最终组件样式。
- 按钮状态和文案以 [V3_INTERACTION_SPEC.md](V3_INTERACTION_SPEC.md) 为准。

## 2. 玩家端线框图

### 2.1 初始页

```mermaid
flowchart TB
    subgraph SCREEN["玩家端 · 初始页 · 390 × 844"]
        direction TB
        HEADER["顶部栏<br/>返回　示例牌类游戏客服　AI"]
        STATUS["智能客服"]
        QUICK["快捷入口<br/>玩法规则　活动奖励<br/>充值支付　问题反馈"]
        WELCOME["Agent 欢迎语<br/>请描述问题，也可以选择快捷入口"]
        SPACE["聊天内容区<br/><br/><br/><br/>"]
        COMPOSER["＋　输入问题或反馈编号　[发送·禁用]"]
        HEADER --> STATUS --> QUICK --> WELCOME --> SPACE --> COMPOSER
    end
```

返回规则：WebView 交给容器关闭；普通浏览器有历史记录时返回上一页；没有历史记录时打开 `index.html`。

### 2.2 Agent 追问

```mermaid
flowchart TB
    subgraph SCREEN["玩家端 · 信息追问"]
        direction TB
        HEADER["顶部栏"]
        USER["玩家消息<br/>我充值了 30 元没到账"]
        AGENT["Agent 追问<br/>请补充玩家 UID、充值时间和支付渠道"]
        KNOWN["已识别<br/>金额：30 元<br/>问题：充值未到账"]
        ACTIONS["快捷回答<br/>微信支付　支付宝　App Store"]
        COMPOSER["＋　输入需要补充的信息　[发送]"]
        HEADER --> USER --> AGENT --> KNOWN --> ACTIONS --> COMPOSER
    end
```

### 2.3 反馈确认卡

```mermaid
flowchart LR
    subgraph COMPLETE["信息完整"]
        direction TB
        C1["反馈确认卡"]
        C2["问题类型：充值支付<br/>摘要：充值后道具未到账<br/>已补充：UID、30 元、微信支付"]
        C3["[确认提交·主要]　[继续补充·次要]"]
        C1 --> C2 --> C3
    end

    subgraph INCOMPLETE["信息不完整"]
        direction TB
        I1["反馈确认卡"]
        I2["问题类型：充值支付<br/>摘要：充值后道具未到账<br/>还缺少：订单号或支付截图"]
        I3["[仍要提交·主要]　[继续补充·次要]"]
        I1 --> I2 --> I3
    end
```

确认卡不展示优先级、风险标签、负责人和飞书状态。

### 2.4 幂等提交状态

> **v3 已实现（2026-07-30）**：提交按钮生成并复用幂等键，SQLite 成功后立即展示服务端工单 ID。

```mermaid
flowchart LR
    subgraph LOADING["提交中"]
        direction TB
        L1["保留反馈确认卡"]
        L2["生成并保存 client_request_id"]
        L3["[提交中…·禁用] [继续补充·禁用]"]
        L1 --> L2 --> L3
    end

    subgraph SUCCESS["SQLite 成功"]
        direction TB
        S1["提交成功"]
        S2["反馈编号<br/>FB202607200001"]
        S3["[复制编号] [查询进度]"]
        S4["[继续提问]"]
        S1 --> S2 --> S3 --> S4
    end

    subgraph ERROR["SQLite 失败或响应丢失"]
        direction TB
        E1["原确认卡和已填信息保留"]
        E2["提交没有成功，你填写的信息还在"]
        E3["[重新提交·复用幂等键] [继续补充]"]
        E1 --> E2 --> E3
    end

    LOADING -->|"数据库提交成功"| SUCCESS
    LOADING -->|"数据库失败"| ERROR
    ERROR -->|"重新提交"| LOADING
```

服务端返回工单 ID 后，玩家立即进入成功态。表格与通知继续在服务端执行，不改变此页面。

### 2.5 复制编号

```mermaid
flowchart LR
    A["[复制编号]"] --> B["[复制中…·禁用]"]
    B -->|"成功"| C["[已复制·禁用]"]
    B -->|"失败"| D["复制失败，请手动复制<br/>编号文本自动选中"]
```

### 2.6 进度查询

> **v3 已实现（2026-07-30）**：玩家可查询服务端最新状态，已处理/已关闭工单展示处理结论。

```mermaid
flowchart LR
    subgraph QUERYING["查询中"]
        direction TB
        Q1["工单 ID：FB202607200001"]
        Q2["正在查询反馈进度…"]
        Q3["输入区和查询按钮禁用"]
        Q1 --> Q2 --> Q3
    end

    subgraph FOUND["查询成功 · 已处理"]
        direction TB
        F1["FB202607200001"]
        F2["状态：已处理"]
        F3["问题：充值后道具未到账"]
        F4["处理结论：订单已核查，道具已补发"]
        F5["7月20日 14:30 更新"]
        F6["[继续提问]"]
        F1 --> F2 --> F3 --> F4 --> F5 --> F6
    end

    subgraph NOTFOUND["工单不存在"]
        direction TB
        N1["暂未找到这个反馈编号"]
        N2["请检查编号后重试"]
        N3["[重新查询]"]
        N1 --> N2 --> N3
    end

    subgraph NETWORK["网络失败"]
        direction TB
        X1["查询失败，反馈编号已保留"]
        X2["[重试查询]"]
        X1 --> X2
    end

    QUERYING -->|"找到"| FOUND
    QUERYING -->|"404"| NOTFOUND
    QUERYING -->|"网络或服务错误"| NETWORK
```

### 2.7 waiting_player

```mermaid
flowchart TB
    A["FB202607200002"] --> B["状态：需要补充信息"]
    B --> C["v3 暂不支持在原工单中继续补充"]
    C --> D["联系人工客服，或重新提交一条完整反馈"]
    D --> E["[继续提问]"]
```

页面不显示“补充信息”或“玩家已补充”。

## 3. 运营端线框图

### 3.1 工作台默认状态

```mermaid
flowchart TB
    subgraph SCREEN["运营工作台 · 1440 × 1024"]
        direction TB
        HEADER["玩家反馈工作台　　　　　　　　　玩家端　Debug"]
        TOOLBAR["搜索反馈 ID / UID / 摘要　优先级▼　状态▼　分类▼　[刷新]"]
        SORT["固定排序：P0→P3；待处理优先；同级按创建时间倒序"]
        subgraph BODY["主内容区"]
            direction LR
            subgraph LIST["工单列表 · 40%"]
                direction TB
                COUNT["反馈列表　12 条"]
                ROW1["P0　FB...001　已提交<br/>充值后道具未到账 · 14:10"]
                ROW2["P1　FB...002　处理中<br/>活动奖励未到账 · 13:42"]
                ROW3["P2　FB...003　已处理<br/>对局中卡死 · 12:30"]
                COUNT --> ROW1 --> ROW2 --> ROW3
            end
            subgraph DETAIL["工单详情 · 60%"]
                direction TB
                EMPTY["请选择左侧反馈查看详情"]
            end
        end
        HEADER --> TOOLBAR --> SORT --> BODY
    end
```

搜索输入固定使用 300ms 防抖。

### 3.2 详情加载状态

```mermaid
flowchart LR
    A["点击工单行"] --> B["详情加载中<br/>正在加载工单详情…"]
    B -->|"成功"| C["显示完整详情与操作"]
    B -->|"失败"| D["详情加载失败<br/>[重新加载详情]"]
    D -->|"重试"| B
```

### 3.3 工单详情

> **v3 已实现（2026-07-30）**：运营详情使用服务端共享数据，展示业务状态、处理结论和飞书协同结果。

```mermaid
flowchart TB
    subgraph DETAIL["工单详情"]
        direction TB
        HEAD["FB202607200001　P1<br/>状态：处理中　创建：14:10"]
        SUMMARY["AI 摘要<br/>玩家充值后道具未到账"]
        RAW["玩家原始问题<br/>我充值了 30 元没到账"]
        FIELDS["结构化字段<br/>UID / 金额 / 渠道 / 时间"]
        RESOLUTION["处理结论<br/>尚未填写"]
        TIMELINE["状态时间线<br/>14:10 已提交　14:20 已受理　14:25 处理中"]
        TABLE["飞书表格<br/>状态：已同步　成功时间：14:21"]
        NOTICE["群通知<br/>状态：已通知测试群　成功时间：14:22"]
        ACTIONS["[标记已处理·主要]　[要求玩家补充·次要]"]
        HEAD --> SUMMARY --> RAW --> FIELDS --> RESOLUTION --> TIMELINE --> TABLE --> NOTICE --> ACTIONS
    end
```

### 3.4 填写处理结论

```mermaid
flowchart LR
    subgraph EMPTY["结论为空"]
        direction TB
        E1["处理结论输入框"]
        E2["请填写处理结论"]
        E3["[确认已处理·禁用] [取消·次要]"]
        E1 --> E2 --> E3
    end

    subgraph READY["已填写"]
        direction TB
        R1["订单已核查，道具已补发"]
        R2["[确认已处理·主要] [取消·次要]"]
        R1 --> R2
    end

    subgraph SAVING["保存中"]
        direction TB
        S1["输入框只读，内容保留"]
        S2["[保存中…·禁用]"]
        S1 --> S2
    end

    subgraph ERROR["保存失败"]
        direction TB
        X1["原业务状态保持处理中"]
        X2["处理结论仍在输入框"]
        X3["[重新保存·主要] [取消·次要]"]
        X1 --> X2 --> X3
    end

    EMPTY -->|"输入内容"| READY
    READY -->|"确认"| SAVING
    SAVING -->|"数据库失败"| ERROR
```

### 3.5 waiting_player 操作

```mermaid
flowchart TB
    A["状态：待玩家补充"] --> B["v3 没有提交后补充入口"]
    B --> C["[关闭工单·危险]"]
```

不显示“玩家已补充”，不能流转回 `processing`。

### 3.6 表格与通知独立状态

> **v3 已实现（2026-07-30）**：表格和 P0 通知分别保存结果与错误，并提供互不串联的人工重试。

```mermaid
flowchart TB
    subgraph TABLE["飞书表格"]
        direction TB
        T1["状态：同步失败"]
        T2["原因：没有表格编辑权限"]
        T3["最近成功：暂无"]
        T4["[重新同步表格·次要]"]
        T1 --> T2 --> T3 --> T4
    end

    subgraph NOTICE["群通知"]
        direction TB
        N1["状态：通知失败"]
        N2["原因：机器人地址无效"]
        N3["最近成功：暂无"]
        N4["[重新发送通知·次要]"]
        N1 --> N2 --> N3 --> N4
    end

    T4 -->|"表格重试成功且通知 pending"| PENDING["通知状态：pending"]
    PENDING --> SENDING["执行首次群通知<br/>按钮显示发送中"]
```

表格重试成功时，只有 `pending` 通知进入首次发送。`success` 不重复发送，`failed` 仍通过“重新发送通知”人工重试，`not_required` 保持“无需通知”。

### 3.7 状态更新成功、表格失败

```mermaid
flowchart LR
    subgraph SAVING["数据库保存中"]
        direction TB
        A1["当前状态：处理中"]
        A2["处理结论已填写"]
        A3["[保存中…·禁用]"]
        A1 --> A2 --> A3
    end

    subgraph SYNCING["数据库成功"]
        direction TB
        B1["当前状态：已处理"]
        B2["处理结论只读展示"]
        B3["表格同步中…"]
        B1 --> B2 --> B3
    end

    subgraph FAILED["表格更新失败"]
        direction TB
        C1["业务状态仍为已处理"]
        C2["状态已保存，但表格同步失败"]
        C3["[重新同步表格]"]
        C1 --> C2 --> C3
    end

    SAVING -->|"数据库成功"| SYNCING
    SYNCING -->|"表格失败"| FAILED
```

此流程不重复发送群通知。

### 3.8 列表关键状态

```mermaid
flowchart LR
    subgraph LOADING["首次加载"]
        direction TB
        L1["正在加载工单…"]
        L2["搜索 / 筛选 / 刷新禁用"]
        L1 --> L2
    end
    subgraph EMPTY["真实空列表"]
        direction TB
        E1["还没有玩家反馈"]
        E2["[刷新]"]
        E1 --> E2
    end
    subgraph NORESULT["筛选无结果"]
        direction TB
        N1["没有符合当前条件的工单"]
        N2["[清空筛选]"]
        N1 --> N2
    end
    subgraph ERROR["加载失败"]
        direction TB
        R1["工单加载失败"]
        R2["[重新加载]"]
        R1 --> R2
    end
```

### 3.9 运营日报、周报和月报

```mermaid
flowchart TB
    subgraph DAILY["日报：保留当日明细"]
        direction TB
        D1["今日 12 条反馈"]
        D2["已处理 8 条，待处理 P0 1 条、P2 3 条"]
        D3["玩家今日反馈如下：逐条列出"]
        D1 --> D2 --> D3
    end
    subgraph PERIOD["周报/月报：进度总结"]
        direction TB
        P1["本期问题分布与处理进度"]
        P2["P0 当日处理达成率"]
        P3["其他问题平均处理时间<br/>与上一周期对比"]
        P4["不逐条罗列工单"]
        P1 --> P2 --> P3 --> P4
    end
```

> **v3 已实现（2026-07-30）**：报告使用 SQLite 统计并由统一脚本发送到飞书群，不包含 LLM 总结。工作台报告按钮仍为后续可选项。

## 4. 关键状态机

### 4.1 玩家端

```mermaid
stateDiagram-v2
    [*] --> Loading
    Loading --> Ready: 加载成功
    Loading --> LoadError: 加载失败
    LoadError --> Loading: 重新加载
    Ready --> Analyzing: 发送问题
    Analyzing --> Ready: 返回知识答案
    Analyzing --> Clarifying: 需要补充信息
    Clarifying --> Clarifying: 继续补充
    Clarifying --> Confirming: 信息完整或仍要提交
    Confirming --> Clarifying: 继续补充
    Confirming --> Submitting: 确认
    Submitting --> Submitted: SQLite 成功
    Submitting --> SubmitError: SQLite 失败或响应丢失
    SubmitError --> Submitting: 复用幂等键重试
    Submitted --> Querying: 查询进度
    Ready --> Querying: 输入工单 ID
    Querying --> QueryFound: 查询成功
    Querying --> QueryNotFound: 工单不存在
    Querying --> QueryNetworkError: 网络失败
    QueryNotFound --> Querying: 修改后重查
    QueryNetworkError --> Querying: 重试
    QueryFound --> Ready: 继续提问
```

### 4.2 运营端

```mermaid
stateDiagram-v2
    [*] --> ListLoading
    ListLoading --> ListReady: 有工单
    ListLoading --> ListEmpty: 无工单
    ListLoading --> ListError: 加载失败
    ListError --> ListLoading: 重新加载
    ListReady --> DetailLoading: 选择工单
    DetailLoading --> DetailReady: 加载成功
    DetailLoading --> DetailError: 加载失败
    DetailError --> DetailLoading: 重新加载详情
    DetailReady --> ResolutionEditing: 标记已处理
    ResolutionEditing --> StatusSaving: 结论非空并确认
    DetailReady --> StatusSaving: 更新其他状态
    StatusSaving --> DetailReady: 数据库失败并恢复原状态
    StatusSaving --> TableSyncing: 数据库成功
    TableSyncing --> NotificationSending: 表格成功且 P0 通知 pending
    TableSyncing --> DetailReady: 通知为 not_required / success / failed
    TableSyncing --> TableFailed: 表格失败
    TableFailed --> TableSyncing: 重新同步表格
    DetailReady --> NotificationSending: failed 通知人工重试
    NotificationSending --> DetailReady: 通知成功
    NotificationSending --> NotificationFailed: 通知失败
    NotificationFailed --> NotificationSending: 再试一次
```

`waiting_player` 没有返回 `processing` 的路径。表格同步与通知分别维护状态和重试操作；表格首次同步或重试成功时，仅触发 `pending` 通知的首次发送，不处理 `failed`、`success` 或 `not_required` 通知。

## 5. 评审检查点

- [ ] 玩家初始页顶部副标题使用“智能客服”。
- [ ] 信息不完整时提交按钮只使用“仍要提交”。
- [ ] 提交成功卡保留复制编号、查询进度和继续提问。
- [ ] 复制失败状态能够手动复制编号。
- [ ] 查询未找到与网络失败是两个独立画面。
- [x] `waiting_player` 没有补充入口和返回处理中操作。
- [x] 标记已处理前必须填写处理结论。
- [ ] 保存失败时保留处理结论。
- [ ] 详情加载失败有独立重试状态。
- [x] 表格和通知有独立状态与独立重试按钮。
- [x] 表格重试成功后，只有 P0 `pending` 通知进入首次发送。
- [x] 通知成功后不显示重复发送入口。
- [x] 日报、周报和月报不包含 LLM 区域。
