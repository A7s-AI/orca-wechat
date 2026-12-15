# Data flow and review guide

[中文使用说明](../README.zh-CN.md) · [English guide](../README.md)

## Trust boundaries

```text
Your WeChat private chat
    ↕ Tencent iLink                         ↔ Tencent media CDN
One enabled Orca worker                    ↔ encrypted Orca secrets
    ↕ plugin requests and refresh signals
Native task panel       Isolated QR and file frame
    ↓ desktop confirmation
Local Orca CLI → one explicitly selected Bot chat → its configured tools and model
```

The manifest uses a v2 trusted worker and only the host grant `secrets:own`. This is high-trust Node code with the OS user's privileges. The host grant describes bridge calls, not a process sandbox. Review the worker and its Node imports before enabling. No terminal keystrokes, desktop WeChat files, private Orca databases, login impersonation, external QR rendering or separate daemon are used.

**本机权限。** 启用后，Worker 以你的系统用户权限运行。它直接连接腾讯 iLink 和媒体 CDN，用 Orca 的加密存储保存绑定与任务，仅通过固定的本机 Orca CLI 操作选定聊天。微信消息没有工具审批权。电脑确认一次转交后，Bot 仍可能按原有权限调用工具。请使用专用、受限的 Bot。不要在消息中放入凭证。

| Path | What travels | When |
| --- | --- | --- |
| Worker → iLink | Self-pairing requests, optional PIN, token, cursor, reply context, message items, protocol version and client name | Pair, receive or send |
| Worker ↔ Tencent CDN | Media bytes and protocol upload or download parameters | Explicit file selection or download |
| Panel ↔ worker | Bot picker, authorized task data, action IDs and confirmations | Local UI interactions |
| Frame ↔ worker | Ephemeral QR content, optional PIN, selected bytes, file metadata | Pair & Files only |
| Worker ↔ local CLI | Roster, selected Bot's chat index, approved text, send receipt, wait status, targeted read, open chat | Selection, approved turn or explicit navigation |
| Worker → Orca secrets | Credentials, identifiers, cursors, routes, request data, responses, media references, outbox | State transitions |

The Bot index command returns extra previews. Only IDs and titles enter the picker. Selecting a chat authorizes reading its recent entries for reply correlation. Recent entries may include unrelated content **within that chat**. Use a dedicated chat. Only the correlated reply is eligible to be returned. The CLI needs text as an argument, which can be visible to local process observers. The plugin adds no own logs, analytics, account service, upload proxy or paywall. External products and operating systems may maintain their own records.

## Implementation map

- [Transport](../src/ilink.ts) follows Tencent's [public protocol](https://github.com/Tencent/openclaw-weixin/blob/main/docs/protocol_zh_CN.md) and [reference message description](https://github.com/Tencent/openclaw-weixin/blob/main/docs/quote-cache_zh_CN.md). It requests a self-scan, displays the returned content locally and polls using the separate opaque code. Only local confirmation commits a binding. The pairing attempt has a five-minute lifetime. Rejected endpoints and HTTP redirects fail closed. The compatibility string identifies this client with a suffix. It is independent of the plugin's release number.
- [Routing](../src/router.ts) accepts personal user messages for the bound owner, rejects groups and mismatched recipient IDs, and treats quoted content as untrusted. Message IDs retain integer precision. A quoted server ID must map uniquely in the current binding. Incoming IDs and available server IDs on successful sends populate this mapping. A client-generated ID alone cannot prove an outbound quote. If the server omits the ID, send a fresh message with the task number.
- [State machine](../src/engine.ts) serializes writes and stages incoming work, deduplication records, pending replies and the next cursor together. It bounds deduplication to 4,096 IDs and reference lookup to 2,048 entries. Bindings have separate epochs. Late callbacks from aborted jobs cannot update the next binding. A chat has at most one local task. A busy task asks the sender to resend later. Independent chats may complete out of order.
- [Encrypted state](../src/vault.ts) uses two banks of compressed chunks below Orca's per-secret limit. A small committed pointer selects the last complete snapshot. The digest checks assembly. Orca supplies encryption. The prior bank and unused chunks may remain until overwritten or unlinked. There is no plaintext recovery file. Storage failure stops the worker's jobs. Restart after restoring keyring access. Local unlink deletes both banks and their pointer.
- [Bot adapter](../src/bots.ts) invokes the installed macOS Orca launcher with argument arrays, local environment selection and no shell evaluation. It accepts only IDs selected through the Bot index, with no guessed session lookup. The available commands are `bot list`, `bot chats`, `bot chats open`, `agent send`, `agent wait` and `agent read`. The worker never uses a forged caller ID or a terminal. Bot access can still be refused by the host.
- [Desktop](../src/panel.tsx) uses Orca components, host-owned keyboard actions, focus, theme and relative time. The manifest has a static bilingual tab title because the installed manifest schema accepts one title. The panel heading follows the locale. A [separate isolated frame](../src/frame.ts) draws the code with a bundled [QR encoder](../THIRD_PARTY.md) and uses the browser file picker and host save dialog. No message can provide a local path.

## Evidence for a turn

1. The worker stores a desktop-approved submission **before** invoking the CLI. An interrupted submission without a receipt is uncertain. It is never automatically submitted again.
2. A matching chat receipt proves acceptance. Only that request ID is waited on. A blocked turn asks the user to act in Orca. Known receipts can be checked after restart.
3. Only a successful, unshared turn for the same session can lead to a read. A unique marked prompt in the last 100 entries and exactly one intact assistant message after it are required. Shared, fenced, missing or ambiguous results require desktop inspection. CLI entries do not expose a stable per-message request ID. This conservative match is a preview limitation. Leave automatic return off for sensitive chats.
4. The user can authorize that turn's reply, edit a summary or explicitly confirm completion on the computer. No public event proves completion of later delegated work. Existing desktop chats use user-supplied summaries. There is no ambient history or worker monitoring.
5. Each message is staged before sending. An explicit rejection, an ambiguous interruption and a positive business response are different outcomes. An in-flight send at restart becomes unknown. Check the phone before requesting a result. Only the latest authorized text for a task is available until the next turn. Prior context may expire.

## Operational limits

The [Orca plugin reference](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-host-api.md) and the installed `orca skills get orca-plugin-authoring --reference references/host-api.md` document the lifetime of a worker contributing a status bar item. The item reflects connection state and pending actions. Reception runs in the worker independently of the panel. No keepalive hack, system startup service or scheduled task is installed. Sleeping computers, disabled plugins, host shutdown and offline intervals prevent live delivery.

Pause stops jobs and retains encrypted pending work. Resume restarts polling with backoff up to 60 seconds. Expiration requires unlink and re-pair. Revoking a chat clears its task and pending replies and discards detached media references. In-flight work may already have been accepted outside the plugin. Unlink cannot recall it.

- At most 16 chat grants, 3,000 characters per inbound prompt, 24,000 per correlated reply, and a bounded encrypted snapshot. Keep only current tasks. Oversized snapshots stop processing.
- Up to four media references per message, eight detached message groups, 8 MiB per file. CDN availability is time-limited. JPEG and PNG bytes are sent as images when the extension and signature agree. Other selections are sent as files. The transfer uses the protocol's AES-128-ECB padding and metadata format. Treat all received files as untrusted. There is no automatic execution or attachment forwarding to Bots.
- The file frame transfers chunks in memory and requires a separate save gesture. Explicitly saved files remain under the user's control. Existing voice transcripts are text. No additional speech provider is contacted.
- One installation per account. Avoid simultaneous upstream receivers. Test only with an account you control. The project does not publish credentials, QR codes, personal messages or live transcripts as evidence.
