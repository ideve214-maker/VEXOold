# JuggleIM + notifkit 联合部署说明

> 代码已完成、已测试，未部署、未推送。部署时和 notifkit 一起上服务器
> （用户 2026-11-29 19:43 决定）。部署前先读
> `~/workspace/vexo-integrations/JUGGLEIM-PLAN.md` 的方案全文。

## 内存（先看这个）

服务器 2 核 / 2GB，当前可用约 **944MB**。JuggleIM（MySQL 调小约
250–350MB + im-server 约 100–200MB）+ notifkit（PostgreSQL + Redis +
Node 约 300–500MB）合计约 **650–1000MB**：低端能装下，高端会超约
50MB。措施：两个数据库都调小、Redis 设 maxmemory、systemd 设
MemoryMax（MySQL 450MB、im-server 300MB）、部署时实测实际占用。
如果不够，停 AliYunDun 可腾约 102MB——用户说**暂不停**，只做最后手段。

## 部署前必须改的设置

| 设置 | 值 | 原因 |
| --- | --- | --- |
| JuggleIM `OpenSensitive` | `false`（默认就是关的，**保持关闭**） | 开了会改写消息内容，E2EE 密文会被破坏 |
| JuggleIM `HisMsgSaveDay` | `0` | 默认 180 天会删旧消息；0 = 不清理 |
| JuggleIM 管理后台密码 | 默认 `admin/123456`，**部署当天改掉** | 默认密码 |
| NOVA `.env` | 见下 | |

## 要装的东西

1. **Go 1.26.11**：`apt install golang` 的版本不够新，从官网下
   1.26.11 的 tarball 解到 `/usr/local/go`。
2. **MySQL 8.0**：`apt install mysql-server`（8.0.46）。调小配置
   （`/etc/mysql/conf.d/jim.cnf`）：
   `innodb_buffer_pool_size=128M`、`performance_schema=OFF`、
   `max_connections=30`。建库 `jim_db`，建用户并授权。
3. **im-server v1.8.17**：`git clone https://github.com/juggleim/im-server`，
   切到 `v1.8.17`，`go build`，二进制放 `/opt/juggleim/im-server`，
   配置放 `/opt/juggleim/config.yaml`（MySQL 连接、端口
   9001/9002/9003/8090、OpenSensitive=false、HisMsgSaveDay=0）。
   systemd 单元 `/etc/systemd/system/juggleim.service`，MemoryMax=300M。
4. **notifkit**：按 `server/NOTIFKIT-DEPLOY.md` 装（PostgreSQL 调小
   shared_buffers=64M、max_connections=30；Redis 设 maxmemory；
   `/opt/notifkit` Node 服务 127.0.0.1:3000）。
5. **nginx**：`nova-locations.conf` 加 `/im` 反代到 im-server 的
   WebSocket 口（9002），其余 `/apigateway` 只允许本机（NOVA 调），不对外。
6. **备份**：`mysqldump jim_db` 和 `pg_dump notifkit` 加进现有备份。

## NOVA 环境变量（`.env` 追加）

```sh
# 模式：off（老路）/ pilot（映射的会话双写）/ on（读切 JuggleIM）
# dual 是 pilot 的别名。部署时先 pilot，读切后再 on。
NOVA_JUGGLEIM=pilot
JIM_API_BASE=http://127.0.0.1:9001
JIM_APP_KEY=nova
JIM_APP_SECRET=<部署时生成，32 字符以上随机串>
JIM_WS_URL=wss://47.239.0.90/im
JIM_TIMEOUT_MS=5000
# notifkit（见 NOTIFKIT-DEPLOY.md）
NOTIFKIT_URL=http://127.0.0.1:3000
NOTIFKIT_API_KEY=<部署时生成>
```

`JIM_APP_SECRET` 只进 `.env`，不进仓库、不进日志、不进状态接口。

## 部署步骤

### Stage 0：装服务 + 烟测（不停 NOVA）

1. 装好 Go、MySQL、im-server、notifkit，按上表改好设置。
2. `curl http://127.0.0.1:9001/` 应返回 `ok-ok`。
3. `GET /api/admin/jim/status`（管理端）：`configured=true`、
   `reachable=true`、`mode=pilot`。
4. **5 项字节级往返校验**（真实服务器上跑一遍，缺一不可）：
   1. 明文 `你好，世界！{"a":1}` 发一遍，JuggleIM 里读回来的内容逐字节相同。
   2. 一条真实 E2EE 密文发一遍，读回来的密文逐字节相同，且 JuggleIM
      的管理后台看不到明文。
   3. 含 emoji、换行、JSON 形文本的消息发一遍，逐字节相同。
   4. 32KB 密文（上限）发一遍，逐字节相同；32KB+1 被服务端拒绝（400）。
   5. 确认 `OpenSensitive=false`：发一条含敏感词的密文，JuggleIM 不改
      写、不拦截，读回来逐字节相同。
  6. 确认发消息时 JuggleIM 接受客户端给的 `msg_id`（SendMsgReq.msg_id）：
     发一条消息，返回的 `msg_id` 应与请求里传的派生 id 一致。如果不
     一致也不影响使用（服务端会用返回的 id 更新映射），但客户端去重
     依赖响应里的 jimMsgId，部署时知道这个行为即可。
5. 建 NOVA 应用：在 JuggleIM 管理后台建应用（appkey `nova`），把
   app_secret 填进 `.env` 的 `JIM_APP_SECRET`。

### Stage 1：试点（pilot，双写）

1. 同步代码到 `/opt/nova/app`（保持 `.env` 和 `data/`），按
   `docs/DEPLOY.md` 构建并重启（迁移 073 自动建 `jim_conv_map` /
   `jim_msg_map`；构建前先按 ROLLBACK.md 备好回滚）。
2. 跑迁移脚本（先 dry-run，再真跑）：
   ```sh
   node server/scripts/migrate-chat-to-jim.mjs migrate --dry-run
   node server/scripts/migrate-chat-to-jim.mjs migrate
   ```
   迁移量很小（6 个会话、52 条消息，19 条加密）。脚本会输出
   imported / mapped / unmapped；unmapped 必须为 0 才能继续。
3. 管理端 → 系统 → JuggleIM 状态卡：确认会话都已映射。
4. 用两个真号互发消息：SQLite 和 JuggleIM 都有；撤回、已读、加人
   都同步。客户端 SDK 收消息正常（同一条消息 SSE 和 SDK 各到一次，
   客户端按 `jimMsgId` 去重，不会显示两条）。

### Stage 2：双写观察（2 周）

- 每天看管理端 JuggleIM 状态卡的 sent/failed；failed 持续大于 0
  就查 im-server 日志。
- 每周跑一次对账：`node server/scripts/migrate-chat-to-jim.mjs reconcile`，
  补齐漏掉的映射。

### Stage 3：读切（mode=on）

1. `.env` 改 `NOVA_JUGGLEIM=on`，重启 NOVA。
2. 历史从 JuggleIM 读；写仍然先落 SQLite（回执、反应、置顶、引用
   都还在 SQLite 上），再扇出到 JuggleIM。
3. 手机上逐个会话翻历史，确认内容、顺序、引用都正常。

### Stage 4：退役老路（以后再定）

- SQLite 的 messages 表仍在写，只作兜底；彻底停写是另外一次改动，
  不在本轮做。

## 回退

- 任何时候：`.env` 改 `NOVA_JUGGLEIM=off` 并重启，聊天立刻走回
  SQLite。JuggleIM 里的数据不动。
- 如果 JuggleIM 里有、SQLite 里没有的消息（正常情况下没有，因为
  SQLite 永远先写）：
  ```sh
  node server/scripts/migrate-chat-to-jim.mjs rollback
  ```
  回导的消息按 msg_time + 发送者 + 内容去重，密文原串写回，不解密。

## 已知限制（部署期注意）

- `/hismsgs/query` 的 `start` / `order` 语义是按 im-server 源码的
  常规约定写的（start = 时间戳边界，order=0 为最新在前）。如果真实
  服务的行为不同，改 `server/juggleim.mjs` 的 `queryHistory` 一处即可。
- 引用回复：JuggleIM 原生的 `refer_msg` 字段本轮没接（字段形状未在
  源码里核实），引用关系放在消息 `extra.replyToId` 里，客户端据此渲染
  引用；不影响收发。
- `/hismsgs/import` 的 `msg_id` 字段本轮会传（由 NOVA 消息 id 派生的
  18 字符短 id），如果服务端不认，迁移脚本会在导入后用历史查询对出
  真实 msg_id 再写映射，不依赖它。
- 群上限仍是 NOVA 的 50 人（JuggleIM 支持 10000，产品上是否放开由
  用户以后决定，不阻塞本轮）。
- 客户端 SDK 只负责收消息；发送仍走 NOVA 的 POST（服务端校验 + 扇出），
  客户端直发 SDK 会绕过服务端校验，所以不走那条路。
- 状态接口不返回密钥：`/api/admin/jim/status` 只返回 appKey、模式、
  计数和映射列表。
