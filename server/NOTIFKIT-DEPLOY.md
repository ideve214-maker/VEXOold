# notifkit 阶段 1 — 部署指南（部署时照做，代码已在仓库里）

## 这轮做了什么

- `server/notifications.mjs` 的 `push()`：先写本站收件箱（行为不变），再异步调
  notifkit 发出。notifkit 不可用时只记数，不阻塞业务、不丢收件箱。
- 收件箱仍在 NOVA。notifkit 没有站内收件箱，这轮只接“发出”这一路。
- 总开关：`app_flags.notifkit`（管理端系统设置 → 外部通知），默认开；关掉就回到
  现在的纯收件箱行为。
- 管理端：系统设置里多一个“外部通知”开关；站内通知页（#/notify）下方多一块
  投递状态卡（只读：是否配置、已发/失败数、最近投递日志、刷新按钮）。
- 用户端不动。

## 1. 服务器上要装的东西

线上 ECS：2 核 / 1.7GB 内存（约 740MB 空闲）、40GB 磁盘（23GB 空闲）、**没有
Docker**，所以全部原生安装。

```bash
# PostgreSQL + Redis（notifkit 必须）
sudo apt update && sudo apt install -y postgresql redis-server
# PostgreSQL 内存调小（机器只有 1.7GB）：/etc/postgresql/*/main/postgresql.conf
#   shared_buffers = 64MB
#   work_mem = 4MB
#   max_connections = 30
# Redis 保持默认 maxmemory-policy noeviction（队列消息不能被静默丢弃）
sudo systemctl enable --now postgresql redis-server
sudo -u postgres psql -c "CREATE USER notifkit WITH PASSWORD '<随机密码>';"
sudo -u postgres psql -c "CREATE DATABASE notifkit OWNER notifkit;"
```

```bash
# notifkit 服务本身：一个 Node 应用，不用 Docker
sudo mkdir -p /opt/notifkit && cd /opt/notifkit
npm init -y
npm i notifkit @notifkit/provider-console
# FCM 接好后再加：npm i @notifkit/provider-fcm
```

`/opt/notifkit/server.ts`（影子模式：push 先走 console transport，只打印不真发，
等 FCM 接好再换）：

```ts
import { NotifkitServer } from "notifkit";
import { ConsoleTransport } from "@notifkit/provider-console";

const server = new NotifkitServer({
  services: ["all"],            // API + 队列 + 投递 + 工作流，一个进程
  port: 3000,
  nodeEnv: "production",
  databaseUrl: process.env.DATABASE_URL!,
  redisUrl: process.env.REDIS_URL!,
  providers: [
    // 临时：只打印，不真发。FCM 接好后换成 FCM transport。
    new ConsoleTransport({ channel: "push" }),
  ],
});
await server.start();
```

`/opt/notifkit/.env`（密钥不进仓库，只放服务器上）：

```bash
DATABASE_URL=postgres://notifkit:<密码>@127.0.0.1:5432/notifkit
REDIS_URL=redis://127.0.0.1:6379
ADMIN_API_KEY=<随机长串，建项目用>
UNSUBSCRIBE_SECRET=<16 位以上随机串，建好后绝不轮换>
```

`/etc/systemd/system/notifkit.service`：

```ini
[Unit]
Description=Notifkit notification service
After=network.target postgresql.service redis-server.service
[Service]
Type=simple
WorkingDirectory=/opt/notifkit
EnvironmentFile=/opt/notifkit/.env
ExecStart=/usr/bin/node --experimental-strip-types server.ts
Restart=always
RestartSec=5
TimeoutStopSec=45
[Install]
WantedBy=multi-user.target
```

**3000 端口只绑 127.0.0.1，不对外暴露**（notifkit API 接受任意浏览器来源，
直接暴露等于把发通知的口子交给全网）。

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now notifkit
curl http://127.0.0.1:3000/live   # 进程起来了
curl http://127.0.0.1:3000/ready  # Redis + Postgres 都通了
```

## 2. 建项目 + 注册模板

```bash
# 建项目（ADMIN_API_KEY 是上面 .env 里的）
curl -X POST http://127.0.0.1:3000/v1/projects \
  -H "Authorization: Bearer <ADMIN_API_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"name": "nova"}'
# 记下返回的项目 id 和项目密钥（admin 角色）

# 注册模板 nova-notification（push 渠道）
# content 是自由格式，transport 读 subject / text（或 body）；
# 这里三个键都写上，哪个 transport 读哪个都不会空。
# 部署烟测时看 console transport 的打印，确认标题/正文渲染出来了。
curl -X PUT http://127.0.0.1:3000/v1/templates \
  -H "Authorization: Bearer <项目密钥>" \
  -H "Content-Type: application/json" \
  -d '{"templates": [{"id": "nova-notification", "channel": "push",
    "content": {"subject": "{{title}}", "text": "{{body}}", "body": "{{body}}"}}]}'
```

## 3. NOVA 侧配置（/opt/nova/app 的 .env，热更新时一起带上）

```bash
NOTIFKIT_URL=http://127.0.0.1:3000
NOTIFKIT_API_KEY=<上面建项目拿到的项目密钥>
# 只有用管理员密钥调接口时才需要下面这行：
# NOTIFKIT_PROJECT_ID=<项目 id>
# 以下都有默认值，不写也行：
# NOTIFKIT_TEMPLATE=nova-notification
# NOTIFKIT_CHANNELS=push
# NOTIFKIT_TIMEOUT_MS=5000
# NOTIFKIT_ENABLED=1
```

然后按常规流程热更新（同步代码 → `node scripts/build.mjs --api-base=https://47.239.0.90
--disable-demo` → `systemctl restart nova` → `GET /api/health`）。配置缺失时
NOVA 照常启动、只写收件箱，不会崩。

## 4. 烟测（部署当天做）

1. 管理端 → 站内通知（#/notify）下方投递状态卡：应显示“正常”，health 为 ok。
2. 发一条测试通知（管理端群发或任意互动触发），看：
   - 收件箱里有这条（用户端能看到）；
   - `journalctl -u notifkit` 里 console transport 打印了这条（标题/正文都对）；
   - 管理端状态卡“已发”+1，点刷新能看到最近投递日志。
3. 停掉 notifkit（`systemctl stop notifkit`）再发一条通知：收件箱照常写，
   状态卡显示失败 +1、lastError 有原因；再启动 notifkit 恢复。

**未验证的点（烟测时确认）**：用户在 notifkit 里没有任何 push token 时，
投递会不会被跳过（`no_active_contacts`）。如果日志里出现这个状态，说明
console transport 阶段验证不了投递链路——改法是把 `NOTIFKIT_CHANNELS` 改成
`push,email`（再注册一个 email 渠道的 console transport，收件人用用户邮箱），
等 FCM 接好、用户有了真 token 再改回 `push`。不要为此改 NOVA 代码，渠道
列表是环境变量。

## 5. 资源影响

- PostgreSQL（调小后）+ Redis + notifkit Node 进程，合计约 300–500MB 内存。
  机器当前空闲约 740MB，放得下，但余量不大。
- **和 JuggleIM 冲突**：JuggleIM 计划要 MySQL（调小后约 250–350MB）+ Go
  服务（约 100–200MB），合计约 350–550MB。**两个一起上约 650–1000MB，
  超过 740MB 空闲——必须错开，先上一个、稳定了再上另一个**。部署顺序
  等用户定（JuggleIM 先还是 notifkit 先）。
- 备份：把 `pg_dump notifkit` 加进现有备份流程（和 nova.db 一起备）。

## 6. 回滚

- 只关 NOVA 侧：管理端系统设置 → 关闭“外部通知”（或 `NOTIFKIT_ENABLED=0`
  后重启 nova），立刻回到纯收件箱行为；notifkit 服务可以继续跑着，也可以停。
- 彻底回退：`systemctl stop notifkit` + 删掉 NOVA 的 `NOTIFKIT_*` 配置，
  再热更新一次即可。收件箱数据不受影响（notifkit 不存收件箱）。

## 7. FCM / APNs 后续要什么（这轮没做）

手机关掉 App 也能收到推送，需要另外接 Firebase Cloud Messaging（Android）
和 APNs（iOS，经 FCM 走）：

- Firebase 账号 + 一个 Firebase 项目（开 FCM），`@notifkit/provider-fcm`
  注册进 `/opt/notifkit/server.ts`，服务账号凭证放服务器上；
- 用户端：Capacitor `@capacitor/push-notifications` 插件 + Android
  `google-services.json` + iOS APNs 证书（.p8）+ 打包配置；
- 用户的设备 token 要同步到 notifkit 做 push 联系人（新增一个 token 注册
  接口 + adapter 里调 `addContact`）；
- 没有 FCM 之前，notifkit 的价值只有重试 + 投递日志，手机不会震动。

短信/邮件渠道这轮也没接（Twilio/Resend/SES 要另外开账号，有的要绑卡，
用户要求不绑卡，暂缓）。
