# WeChatDataAnalysis 联系人头像提取与展示调研

调研对象：`LifeArchiveProject/WeChatDataAnalysis`，源码快照 commit `dc62bf4193b0423cea58e8083d843ab0e7cec967`。本文只描述机制，不包含任何真实联系人、头像内容、密钥或私人路径明文。

## 结论

WeChatDataAnalysis 的头像链路不是单一来源。它优先从已解密输出账号目录的 `head_image.db` 读取本地头像 blob；没有本地 blob 时，再从 `contact.db` 的 `big_head_url` / `small_head_url` 或实时 WCDB API 返回的头像 URL 下载；下载或本地 blob 都会写入应用自己的 `output/avatar_cache/<account>/` 缓存，再由 `/api/chat/avatar?account=...&username=...` 给前端展示。

这条链路可以迁移到 EchoPersona，但不建议直接照搬整个 WeChatDataAnalysis 解密和 WCDB 实时层。更合适的接入方式是新增一个 WeChat 头像能力边界：把头像 URL/本地缓存文件作为 `wechat_contacts` 的附属资料或独立 `wechat_contact_avatars` 表管理，头像二进制放文件系统，UI 通过本地应用协议或 IPC URL 读取。现有 wx-cli 路径仍然保持默认，WeChatDataAnalysis/解密快照作为新增 connector 或 manual import source。

## 1. 头像数据来源、文件或数据库路径

### 应用输出根目录

WeChatDataAnalysis 的可写根目录来自 `WECHAT_TOOL_DATA_DIR`，输出目录默认是 `<data-dir>/output`；解密后的数据库目录默认是 `<data-dir>/output/databases`。见 `src/wechat_decrypt_tool/app_paths.py` 的 `get_data_dir()`、`get_output_dir()`、`get_output_databases_dir()`：

- GitHub: https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/app_paths.py#L8-L25

因此账号级解密快照路径形态是：

```text
<WECHAT_TOOL_OUTPUT_DIR or WECHAT_TOOL_DATA_DIR/output>/databases/<account>/
```

### 本地头像 blob：`head_image.db`

头像 API 首先查账号目录下的 `head_image.db`，查询 `head_image` 表：

```sql
SELECT md5, update_time FROM head_image WHERE username = ? ORDER BY update_time DESC LIMIT 1
SELECT image_buffer FROM head_image WHERE username = ? ORDER BY update_time DESC LIMIT 1
```

源码位置：

- `src/wechat_decrypt_tool/routers/chat_media.py#get_chat_avatar`
- GitHub: https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/routers/chat_media.py#L704-L832

测试文件也直接构造了 `head_image(username TEXT PRIMARY KEY, md5 TEXT, image_buffer BLOB, update_time INTEGER)`，确认该表是头像 blob 的本地读取面：

- `tests/test_avatar_cache_chat_media.py#_seed_head_image_db`
- GitHub: https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/tests/test_avatar_cache_chat_media.py#L59-L78

### 头像 URL：`contact.db`

联系人列表和头像 fallback 会读取账号目录下的 `contact.db`。联系人字段兼容多种列名，最终归一到：

- `big_head_url`
- `small_head_url`

关键源码：

- `src/wechat_decrypt_tool/routers/chat_contacts.py#_build_contact_select_sql` 兼容 `big_head_url`、`bigHeadUrl`、`big_head_img_url`、`bigHeadImgUrl`、`avatarUrl`，以及 `small_head_url` 等字段。
- GitHub: https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/routers/chat_contacts.py#L547-L580
- `src/wechat_decrypt_tool/chat_helpers.py#_pick_avatar_url` 按 `big_head_url`、`small_head_url` 顺序选择可用 URL。
- GitHub: https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/chat_helpers.py#L2085-L2118
- `src/wechat_decrypt_tool/routers/chat_media.py#_resolve_avatar_remote_url` 先读 `contact.db`，失败或缺失时再走 WCDB。
- GitHub: https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/routers/chat_media.py#L452-L478

### 实时 WCDB 头像 URL

实时路径通过 `WCDB_REALTIME.ensure_connected(account_dir)` 打开 live `db_storage`，再调用 native/sidecar API `wcdb_get_avatar_urls`。Python 包装函数是 `src/wechat_decrypt_tool/wcdb_realtime.py#get_avatar_urls`。

- GitHub: https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/wcdb_realtime.py#L606-L610
- GitHub: https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/wcdb_realtime.py#L1125-L1148

联系人接口的实时路径也会批量获取 `avatar_links`，并把展示头像 URL 填入 `avatarLink`：

- `src/wechat_decrypt_tool/routers/chat_contacts.py#_collect_contacts_for_account_realtime`
- GitHub: https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/routers/chat_contacts.py#L1112-L1225

### 应用头像缓存：`output/avatar_cache`

WeChatDataAnalysis 不直接把远程头像 URL 暴露为最终展示图片，而是通过 `avatar_cache.py` 管理文件和索引库：

```text
<output>/avatar_cache/<account>/avatar_cache.db
<output>/avatar_cache/<account>/files/<sha1-prefix>/<sha1>.<ext>
<output>/avatar_cache/<account>/tmp/
```

缓存表为 `avatar_cache_entries`，包含 `source_kind`、`username`、`source_url`、`source_md5`、`source_update_time`、`rel_path`、`media_type`、`etag`、`last_modified`、`fetched_at`、`checked_at`、`expires_at` 等字段。

- `src/wechat_decrypt_tool/avatar_cache.py#get_avatar_cache_root_dir`
- `src/wechat_decrypt_tool/avatar_cache.py#_account_layout`
- `src/wechat_decrypt_tool/avatar_cache.py#_ensure_schema`
- `src/wechat_decrypt_tool/avatar_cache.py#write_avatar_cache_payload`
- GitHub: https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/avatar_cache.py#L18-L78
- GitHub: https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/avatar_cache.py#L290-L369

缓存可通过 `WECHAT_TOOL_AVATAR_CACHE_ENABLED=0/false/off/no` 关闭，默认开启：

- GitHub: https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/avatar_cache.py#L18-L25

## 2. 关键源码文件和函数/类

| 机制 | 文件 | 关键函数/类 |
| --- | --- | --- |
| 头像 HTTP API | `src/wechat_decrypt_tool/routers/chat_media.py` | `get_chat_avatar()`、`_resolve_avatar_remote_url()` |
| 头像缓存 | `src/wechat_decrypt_tool/avatar_cache.py` | `get_avatar_cache_root_dir()`、`_account_layout()`、`_ensure_schema()`、`write_avatar_cache_payload()`、`get_avatar_cache_user_entry()`、`get_avatar_cache_url_entry()` |
| 联系人头像 URL 归一 | `src/wechat_decrypt_tool/chat_helpers.py` | `_pick_avatar_url()`、`_load_contact_rows()`、`_build_avatar_url()` |
| 联系人列表/Profile API | `src/wechat_decrypt_tool/routers/chat_contacts.py` | `_build_contact_select_sql()`、`_load_contact_rows_map()`、`_collect_contacts_for_account()`、`_collect_contacts_for_account_realtime()`、`_contact_item_from_profile_row()` |
| 实时 WCDB | `src/wechat_decrypt_tool/wcdb_realtime.py` | `WCDBRealtimeManager.ensure_connected()`、`get_avatar_urls()`、`open_account()` |
| 解密输出 | `src/wechat_decrypt_tool/wechat_decrypt.py` | `WeChatDatabaseDecryptor.decrypt_database()`、`decrypt_wechat_databases()` |
| 前端联系人展示 | `frontend/pages/contacts.vue` | `<img :src="contact.avatar">`，联系人导出可包含 `avatarLink` |
| 前端聊天展示 | `frontend/components/chat/SessionListPanel.vue`、`frontend/components/chat/MessageItem.vue` | 会话列表和消息头像 `<img>` |

前端调用链：

- `frontend/composables/useApi.js#listChatContacts` 请求 `/chat/contacts`。
- `frontend/pages/contacts.vue` 使用返回的 `contact.avatar` 作为 `<img>` 的 `src`，失败后显示首字 fallback。
- `frontend/components/chat/SessionListPanel.vue` 和 `frontend/components/chat/MessageItem.vue` 同样使用 `contact.avatar` / `message.avatar` 展示头像。

源码 URL：

- https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/frontend/composables/useApi.js#L516-L564
- https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/frontend/pages/contacts.vue#L58-L76
- https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/frontend/components/chat/SessionListPanel.vue#L78-L92
- https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/frontend/components/chat/MessageItem.vue#L28-L50

## 3. 依赖的解密/缓存前提

### 解密快照前提

`head_image.db` 和 `contact.db` 的解密快照依赖 WeChat 4.x SQLCipher/WCDB 解密。`wechat_decrypt.py` 要求调用者传入 64 位十六进制数据库密钥和具体 `db_storage_path`；它不再支持自动多账户检测。

- README 说明项目目标是微信 4.x 数据解密与分析，并提示密钥与隐私风险。
- GitHub: https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/README.md#L5-L18
- GitHub: https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/README.md#L185-L198
- `src/wechat_decrypt_tool/wechat_decrypt.py` 注释说明基于 SQLCipher 4.0，密钥必须由参数传入。
- GitHub: https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/wechat_decrypt.py#L1-L29
- `decrypt_wechat_databases()` 创建 `<output>/databases/<account>`，扫描指定 `db_storage_path` 后逐库解密。
- GitHub: https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/wechat_decrypt.py#L970-L1102

### 实时 WCDB 前提

实时路径依赖 Windows、项目内 `wcdb_api.dll`、可解析的账号 `db_storage`、64 位数据库密钥，以及 native/sidecar 成功打开账号：

- `wcdb_realtime.py` 在非 Windows 直接报错。
- 它只接受项目内允许位置的 `wcdb_api.dll`，外部 DLL override 会被忽略。
- `WCDBRealtimeManager.ensure_connected()` 如果没有有效 `db_key`，会报 “Missing db key for this account (call /api/keys or decrypt first).”
- 它通过 `_resolve_account_db_storage_dir(account_dir)` 解析 live `db_storage`，再以 `open_account(session_db_path, key)` 打开。

源码 URL：

- https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/wcdb_realtime.py#L130-L166
- https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/wcdb_realtime.py#L551-L626
- https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/wcdb_realtime.py#L931-L956
- https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/wcdb_realtime.py#L1763-L1919

### 头像缓存前提

头像缓存默认开启，TTL 是 7 天。头像 API 的顺序是：

1. 读 `avatar_cache` 用户缓存。
2. 读 `head_image.db` 的 `image_buffer`，按 `md5/update_time` 判断缓存是否仍匹配。
3. 如果本地 blob 缺失，读 `contact.db` 或 WCDB 返回的远程头像 URL。
4. 下载远程头像，限制最大 10MB，并写入 `avatar_cache`。
5. 下载失败时，如果有旧缓存，返回 stale 缓存；否则返回 404。

对应源码：

- https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/routers/chat_media.py#L704-L832
- https://github.com/LifeArchiveProject/WeChatDataAnalysis/blob/dc62bf4193b0423cea58e8083d843ab0e7cec967/src/wechat_decrypt_tool/routers/chat_media.py#L832-L1055

## 4. 能否迁移到 EchoPersona，以及建议接入方式

可以迁移机制，但应拆成 EchoPersona 自己的 connector/cache 能力，而不是把 WeChatDataAnalysis 后端整体嵌入。

EchoPersona 当前状态：

- `src/shared/types.ts#WeChatContactSummary` 没有头像字段。
- `src/main/cacheStore.ts` 的 `wechat_contacts` 表只有 `username`、`display_name`、`normalized_search`、`is_group`、`source`、`raw_json`、`last_seen_at`、`updated_at`。
- 当前 `WxCliWeChatConnectorAdapter` 只归一 `username`、`displayName`、`isGroup`、`raw`，没有头像 URL/blob。
- 人工头像只存在生成 persona 的 `FriendProfile.avatarDataUrl`，不适合作为原始微信联系人头像缓存。

本 repo 证据：

- `src/shared/types.ts#WeChatContactSummary`
- `src/main/cacheStore.ts#upsertWeChatContacts`
- `src/main/cacheStore.ts` schema `wechat_contacts`
- `src/main/wxCliConnector.ts#normalizeWxCliContact`
- `src/renderer/main.ts#renderAvatar`

建议接入方式：

1. 新增 `WeChatContactAvatar` 概念，和 `FriendProfile.avatarDataUrl` 分离。前者是“从微信数据源来的联系人头像”，后者是“用户为生成 persona 手工设置/覆盖的头像”。
2. SQLite 只存结构化元数据：`contact_username`、`source`、`source_kind`、`source_url`、`source_md5`、`source_update_time`、`cache_rel_path`、`media_type`、`fetched_at`、`updated_at`、`error_message`。二进制头像放文件系统，符合 ADR-0021。
3. 给 `WeChatContactSummary` 增加 `avatarUrl` 或 `avatarCacheUrl`，由主进程生成本地安全 URL/IPC route，而不是让 renderer 直接读文件。
4. 在 connector 层新增可选能力，例如 `readContactAvatars(usernames)`。wx-cli 现有输出没有头像时保持缺省；WeChatDataAnalysis 解密快照 connector 可读取 `<account>/head_image.db` 和 `<account>/contact.db`。
5. 接入顺序建议先做 manual import/source adapter：让用户选择 WeChatDataAnalysis 的解密输出账号目录，只读取 `contact.db` 和 `head_image.db`。等本地体验稳定后，再评估是否接入实时 WCDB。
6. 远程 URL 下载应通过主进程受控下载，带大小限制、content-type 检查、缓存 TTL、错误日志和可观测状态；不要把 qlogo/mp 远程 URL 当成长期稳定资产。
7. UI fallback 继续保留首字头像。联系人头像缺失不应阻塞联系人同步、消息读取、蒸馏或聊天。

## 5. 风险与限制

- 隐私风险：头像与 `contact.db`、`head_image.db` 一样属于个人微信数据。EchoPersona 当前 ADR-0010 已接受本地明文缓存风险，但新增头像缓存仍需在 UI/文档里明确缓存位置和删除策略。
- 密钥风险：实时 WCDB 路径需要数据库密钥。EchoPersona 不应在日志、文档或错误里输出密钥、联系人明文路径或头像 URL 全量。
- 兼容性风险：WeChatDataAnalysis 对列名做了多版本兼容，但微信 4.x 数据库结构仍可能变化。接入时必须把缺表、缺列、空 blob、坏图片、远程下载失败作为可观测失败状态。
- 平台风险：WeChatDataAnalysis 的实时 WCDB 明确偏 Windows/native DLL。EchoPersona 如果保持跨平台或不想绑定 native DLL，应先只支持解密快照目录导入。
- 网络风险：远程头像 URL 可能过期、需要特定 header、返回非图片、被限流或不可访问。WeChatDataAnalysis 用多个 header variant 尝试下载，但 EchoPersona 应避免无限重试。
- 数据膨胀风险：头像 blob 不应进入主 SQLite 聊天缓存或 `FriendProfile.avatarDataUrl`，否则会放大数据库和 IPC payload。应采用文件系统缓存。
- 产品边界风险：联系人头像是展示增强，不应成为 Persona Skill distillation 输入，也不应写入 source material package，除非用户明确导出视觉资料。
- 维护风险：直接嵌入 WeChatDataAnalysis 的 Python/FastAPI/WCDB 后端会引入大量不属于 EchoPersona 当前 Electron/TypeScript 架构的依赖。更稳妥的是复刻小而清晰的读取/cache contract。
