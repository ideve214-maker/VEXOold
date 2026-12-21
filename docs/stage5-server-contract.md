# 私聊密文与推送服务端契约核对稿

本批只写规格，未调用或修改线上服务。下文“原生”取自本分支 lib/features/chat/data 下的 e2ee_engine.dart、stage5 及 ChatController，以及 notifications/data/stage5。“历史”指同仓库 [aa7a9a2 的 server 源码](https://github.com/ideve214-maker/VEXOold/tree/aa7a9a2/server) 中的 index.mjs、chats.mjs、e2ee.mjs、message_requests.mjs，不能证明当前部署。标为“待确认”的字段、错误及路径仅为验收要求。不得据此创建新路由或开启开关。

## 通用约束

- 固定 HTTPS 源 `https://47.239.0.90`。认证只用 `Authorization: Bearer <access-token>`，POST 使用 application/json。禁止跳转、关闭证书校验、把凭据放入 URL 或记录完整头/正文。私聊写入、重试、通知、索引、引用、转发均不得携带可读预览。路径中的消息和会话 ID 限 `[A-Za-z0-9_-]+`。
- 设备仓储要求 HTTP 200，错误读取 `error.code`，缺失时为本地 `HTTP_<status>`。专用密文传输要求 2xx 且正文为 JSON 对象，204 空响应不合约。非成功及网络异常统一映射到本地 `CIPHERTEXT_REQUEST_FAILED`，不透传 Dio 异常。禁止 200 包装业务错误。下列历史错误码是服务端对接依据，不保证 Dart 已逐码区分。
- 通用验收要求（实际错误体待样本）为 401 会话无效，403 无权，404 不可见，409 状态冲突，413 超限，429 限流，5xx 服务异常。鉴权或身份变化后停止发送。超时结果未知，只能在相同账号、设备、目标且幂等条件成立时退避重试。不得为重试创建新消息或改走明文。
- Stage5Flags 各项、PrivateFeatureFlags 各项和推送 serverContractVerified 保持 false。脱敏样本、回放、真机和安全验收未齐前不得放行。

## 1. 密文信封与文本回执

原生 `POST /api/conversations/{conversationId}/messages`。以下为外层字段白名单，后续各节用 E 表示该对象的字段，按同层展开。

| 字段 | 约束 |
|---|---|
| encrypted | 布尔 true |
| senderDeviceId | 当前账号已绑定的非空设备 ID |
| clientId | 本次发送的稳定非空字符串，历史上限 80 字符，不使用前后空白 |
| ciphertext | JSON **字符串**，不得提交解码对象、明文或其他业务字段 |
| replyToId | 可选非空字符串，仅同一会话的引用。请求和转发不用 |

字符串解码后仅允许 `{v:1,envelopes:[{deviceId,type,body,sessionId}]}`。每台有效接收设备恰有一项，数组非空，外发 type 为数字 0（预密钥）或 1（会话）。body 为 Olm Base64，解码至少 16 字节。sessionId 为 32 字节的 Base64。结构检查不代表解密认证成功。原生结构检查上限 2 Mi 字符，历史服务端仅接受总长 32768 字符、最多 20 项、每项 body 最多 16384 字符、deviceId 匹配 `[A-Za-z0-9_-]{8,64}`。以双方可接受的较小上限验收，禁止截断或删减设备。

**成功回执** 为 `{message:{id,encrypted,clientId,ciphertext,conversationId,senderDeviceId,text?},idempotent?}`。id 为非空字符串或整数，encrypted 必须为 true，clientId 和 ciphertext 必须与请求逐字一致。会话和设备必须回显并匹配，text 只允许缺省、null 或空串。历史另有 author、kind、createdAt、e2eeType 等展示字段。这里只确认服务端接收，不代表对端已解密或已读。

**幂等与安全**。会话状态推进和待发记录在同一账号 SQLCipher 事务提交后才发网。超时或无效回执保留原包，重试重新核对有效设备集合、会话及身份，仅经校验的匹配回执清除文本记录。历史按会话、作者、clientId 查重，重复返回同一 message 和 idempotent=true。验收要求相同键不同密文、引用或目标不可被当成一次成功，需拒绝冲突。历史 parseCiphertext 后按 deviceId、type、body、sessionId 顺序 JSON.stringify。原生仅对新信封在首次持久化前按上述键序生成，避免 Rust Map 顺序的影响。若旧待发包或回执的键序、转义或空白不同，字符串变化仍触发 INVALID_ENCRYPTED_RESPONSE。不得重排旧包或用解析后对象相等绕过。

**历史错误**。400 BAD_CIPHERTEXT、BAD_E2EE_TYPE、PLAINTEXT_IN_CIPHERTEXT、PLAINTEXT_WITH_CIPHERTEXT、BAD_CLIENT_ID、BAD_REPLY、E2EE_STICKER、E2EE_GROUP；403 BLOCKED、NOT_FRIENDS；409 GONE；503 NO_E2EE、NO_REPLY。

**需样本**。单设备和多设备首发、引用、回执丢失后重发、同 ID 异包、删除后重发、目录变化。保留字段顺序和转义方式，附原请求及回执 ciphertext 的本地相等性结论。

## 2. 设备目录与预密钥

历史设备对象 D 含 deviceId 字符串、userId 数字、identityKey 对象（curve25519 和 ed25519 两个 Base64 公钥）、fingerprint、createdAt、revoked、revokedAt，可含 oneTimeKeyCount。指纹不能代替用户确认。K 表示 `{keyId,key}` 两个非空字符串，key 为公钥。历史 claim 返回 keyId，原生领取时只读取 key。

| 请求 | 200 响应与幂等规则 | 历史错误 |
|---|---|---|
| GET /api/e2ee/keys，无正文 | 本人 `{devices:D[]}`，可能包含被撤销设备。只读，不领预密钥 | 需确认 401 和错误体 |
| GET /api/e2ee/keys/{userId}，无正文 | `{userId,devices:D[]}`，对端只返回有效设备。原生列表兼容 keys。重复读取无副作用 | 400 BAD_USER，403 FORBIDDEN |
| POST /api/e2ee/keys，`{deviceId,identityKey,oneTimeKeys:{curve25519:{<keyId>:<key>}},fallbackKey?:K}` | `{device:D,added:int}`。同设备同公钥及 keyId 重放不得重复入池或复活已用键。新增数可为零 | 400 PRIVATE_KEY_REJECTED、BAD_DEVICE、BAD_IDENTITY、BAD_OTK、BAD_FALLBACK、TOO_MANY_KEYS、TOO_MANY_DEVICES，409 DEVICE_TAKEN、DEVICE_REVOKED、IDENTITY_CHANGED |
| POST /api/e2ee/keys/claim，`{userId,myDeviceId}` | `{userId,keys:[{deviceId,identityKey,oneTimeKey:K或null,fallbackKey:K或null,remaining:int}]}`。领取会消耗预密钥，非幂等，禁止自动重放 | 400 BAD_USER、SELF_CLAIM，403 FORBIDDEN，404 NO_KEYS、NO_DEVICE，409 KEYS_EXHAUSTED |
| POST /api/e2ee/devices/{deviceId}/revoke，`{}` | `{device:D,already?:true}`，仅本人，重复撤销成功，不再向该设备发信 | 404 NOT_FOUND |

- 原生 claim 将纯数字 userId 转整数，历史要求正整数。登录后仅缓存当前会话的公开身份，登出清缓存。发送及重试重新查目录。身份键变化先阻断并让用户独立核对后显式确认，不自动信任，不清旧库、不重置密钥。上传不得包含私钥、pickle 或会话状态。
- 服务端必须原子分配 oneTimeKey，不得重复分配。仅确实缺失时可给 fallbackKey。新会话两者皆无应拒绝。历史实现可能跳过缺键设备，原生不得只加密给剩余子集。需专项回放错误类型，当前 ClaimedDeviceKey.fromJson 会将非 Map 预密钥归为 null，不能用此行为证明畸形 oneTimeKey 已被拒绝。含非法 key 的 Map 应报 INVALID_PREKEY。
- **需样本**。本人及好友目录、撤销前后、非好友、重复发布、并发领取、预密钥耗尽、fallback、空值与缺字段、错误类型、部分设备无键、身份变化。确认字段类型、权限、耗尽策略和撤销生效时点。

## 3. 消息请求

原生预留 `POST /api/message-requests`，正文为 E 加 userId 字符串，不含 replyToId。只接收在本地加密的文本。历史实现要求明文 text，返回 `{request:{id,senderId,receiverId,status,firstMessage,lastMessage,previews,...}}`，并在预览中存明文。**该实现不兼容，禁止调用明文路径**。历史对端查钥仅限本人或好友，陌生人能否合法获得完整设备公钥也未解决。

- 待确认的成功要求为 request 的 id、接收方、状态及与发送匹配的 clientId、encrypted、ciphertext、senderDeviceId，列表和详情不得回传明文预览。原生要求 request 包含非空 id、匹配的 receiverId、clientId、senderDeviceId、encrypted=true 和逐字一致的 ciphertext。状态枚举待确认，不依赖 status 作为成功凭据。历史错误有 400 BAD_USER、BAD_TEXT，403 INTERNAL_ACCOUNT、BLOCKED，404 NOT_FOUND，409 DIRECT_OK、ALREADY_INCOMING，429 TOO_MANY、RATE_LIMIT。密文专用错误待确认。
- 以发送账号、收件人、clientId 去重，同包重放返回同一请求，不新增预览或重复扣额度。不同包冲突须拒绝。需脱敏样本覆盖陌生人领钥、创建、重放、对向已有请求、接收方列表与接受后的历史迁移、拒绝和拉黑。

## 4. 加密附件和缩略图

专用存储路由未证实，ProposedOpaqueAttachmentPort 仅允许显式注入两个已确认的 POST 路径。不得替换为普通媒体、公开 URL 或签名查询串。

| 操作 | 请求体 | 成功 JSON | 待确认错误及重试 |
|---|---|---|---|
| 上传 | `{ciphertextBase64:string}` | `{opaqueId:非空字符串}` | 400 格式，413 大小，429 配额。未携带上传幂等键，须约定同账号同密文重放、孤儿对象回收及 TTL |
| 下载 | `{opaqueId:string}` | `{ciphertextBase64:string}` | 403 无权，404 不存在，410 过期。重复读取同一不可变密文，每次校验访问权 |
| 发消息 | 同第 1 节 E，media 仅在密文内 | 同第 1 节 message | 同文本错误及幂等键，另需明确对象失效处理 |

原文件 1 字节至 16 MiB，密文比原文件多 16 字节，下载 Base64 长度上限 24 Mi 字符。原图与缩略图分别加密。opaqueId、key、nonce、aad、fileName、mime、size 组成的描述符仅进入 Olm 内层，不能作为消息外层、日志或推送内容。存储端下载只用 opaqueId 加鉴权。需明确服务端如何在看不到加密描述符时授权接收者。下载仅在内存验长、认证、解密，失败不展示。需样本覆盖上下限、缩略图、断线重复上传、跨账号越权、损坏密文与过期对象，明确网关 JSON 上限。

## 5. 私聊转发

`POST /api/messages/{originalMessageId}/forward`，正文为 E 加目标 conversationId 字符串，不含 replyToId。成功返回 `{message:目标会话密文消息}`，验收要求同第 1 节。历史错误为 400 BAD_DEST、E2EE_REENCRYPT，403 BLOCKED、NOT_FRIENDS，404 NOT_FOUND，503 NO_FORWARD，另有文本发送错误。

校验源与目标成员资格，按目标设备重新加密。附件及缩略图都必须用新密钥、nonce 和新 opaqueId，不能复用源描述符或转明文。幂等键绑定发送人、目标、源消息和 clientId，重复不得修改来源、重复通知或生成新消息。历史复用普通 send 的查重，须确认不同来源同 ID 冲突。需样本覆盖文本、附件、跨会话、重试、已撤回源、目标设备变动和转发来源元数据的可见范围。

**统一确认顺序**。文本、消息请求、附件和转发统一先校验回执，再清除文本行或标记其他行已确认。空对象、业务错误、错误目标、明文或预览混入、密文改写均拒绝确认，保留原包。控制器只在校验通过后合并消息。旧仓储的加密发送也执行同样的回执检查。

## 6. 推送注册与解绑

HttpsPushRegistration 的两个路径都待确认。仅接受注入的同源 POST 路径。以下 HTTP 状态为验收建议，业务错误码和 TTL 尚无生产证据。

| 操作 | 原生请求字段 | 响应、错误及幂等要求 |
|---|---|---|
| 注册或轮换 | `{installationId:string,platform:androidFcm或iosFcmApns或windowsWns,credential:string}` | 原生仅接收 2xx JSON 对象。需确认成功标志、安装标识、账号绑定来源和有效期。400 无效平台或凭据，403 越权，409 绑定冲突，429 限流。按认证账号和安装实例更新，重复不增订阅，轮换使旧凭据失效 |
| 退出解绑 | `{installationId:string}` | 2xx JSON 对象，需确认解绑及已解绑的响应。重复解绑应成功。401 会话失效，403 非所属实例，409 绑定已转移。旧请求不得解除新账号绑定 |

凭据为 FCM token 或 WNS 通道 URI，只在受保护的 JSON 正文内传输，禁入 URL、日志、埋点和回执。应在会话失效前解绑，离线失败依靠服务端 TTL 与会话吊销清理。账号切换停止旧监听并清本地通知。推送数据仅允许 `{kind:"private_message",eventId,accountBinding}`，后两者限 1–128 位字母、数字、下划线、连字符。按绑定过滤，按绑定、事件和 display/open 用途分别去重。不得附发送者、正文、附件、密文或系统通知预览。

需样本覆盖各平台注册、重复、轮换、过期、离线退出、重复解绑、跨账号重绑及延迟事件，明确 binding 如何取得与失效。确认系统通知不会绕过客户端过滤。

## 脱敏样本交付

每组记录环境与版本、方法、相对路径、HTTP 状态、最小 JSON 结构和错误码。保留类型、null 与缺失差别、对象字段顺序、数组基数及跨请求相等关系。ID 做一致替换，密文和公钥用测试向量，禁止提供真实消息、令牌、签名材料、推送通道、私钥、会话 pickle 或数据库。每个接口至少一组成功、失败和重放，再加上述专项用例。只在离线回放通过并完成人工契约确认后另行评审开关。

## 第四批服务端变更申请（待批准，尚未部署）

| 阻断点 | 待批准的服务端变更 | 放行证据 |
|---|---|---|
| 请求依赖明文 | 在现有 POST /api/message-requests 接受第 3 节密文体。禁止要求 text、填充占位正文、存储预览或把正文送给通知和审核日志。校验发送设备、收件权限及完整设备集，明确非好友领钥的最小授权范围。接受、列表和详情只返回密文或无正文元数据，不能把历史预览转为新私聊正文 | 请求与同 ID 重发返回相同 request.id 和相同密文，拒绝同 ID 异包。提供非好友拒绝、BAD_TEXT、错误和空回执、拉黑、接受后历史与通知的脱敏样本 |
| 回执改写 | 对输入字符串做只读结构验证，存储并回显原始 ciphertext 字符串。不得对解析对象再 stringify、排序、截断、变更 Base64 或调整空白。对已存储且已改写的历史记录，无法证明一致时返回冲突并交人工核对。不得按重试正文覆盖旧值 | 首发、同 ID 重放、附件与转发均符合第 1 节完整回执。保留两种键序、带空白、多设备和回执丢失的向量。不同内容或目标必须冲突，禁止重复投递 |

服务端错误码及实施方案需单独批准，不修改现有服务或自动探测能力。原生默认同时关闭 olm、send、privateContractVerified、messageRequests 和新增的 messageRequestContractVerified。最后一项需单独核验上述请求契约，缺任一前提时生产调用在领钥前终止。即便误开启后收到 BAD_TEXT，也只报错并保留密文，绝不尝试带 text 的二次请求。无效回执只说明无法确认，不代表服务端未投递，不能换 clientId 自动重发。
