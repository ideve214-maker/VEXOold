# 增量 SQL 迁移（只在现有 SQLCipher DB）
不创建第二个业务库、不替换 DriftAppDatabase、不执行 clearAccount() 来实现迁移。
在实际分支的 schemaVersion 基础上 +1。onCreate 与跨该版本 onUpgrade 都执行：
- `db.customStatement(olmStateMigrationSql)` 和 `db.customStatement(olmReceiptMigrationSql)`
  （lib/features/chat/data/stage5/drift_olm_state_store.dart）
- `db.customStatement(ciphertextOutboxMigrationSql)`
  （lib/features/chat/data/stage5/drift_ciphertext_outbox.dart）
- `db.customStatement(pushDedupMigrationSql)`
  （lib/features/notifications/data/stage5/drift_push_dedup.dart）
现有库 onCreate/onUpgrade 真实完整代码未提供，不能安全生成替换文件；以上四条是完整新增 SQL，
随已有 migration 事务执行。不要通过升级失败后删库解决问题。
退出账号只销毁内存 session / stream / push 绑定，不删除 Olm 身份、
pickle、receipt 或安全号码确认记录。用户显式永久清除设备是另一条
有确认和服务器设备撤销的流程，不在本次范围。删除数据库时必须保持
现有 account isolation。receipt/出站密文需按历史保留与幂等窗口管理，
不能在仍可能重放 SSE 或仍需读历史时删除。
