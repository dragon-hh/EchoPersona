# Use WeChat connector adapters with wx-cli first

MindMirror will use a WeChat Connector Adapter architecture instead of hard-coding all WeChat data access to one tool. The first version will implement automatic local connection through wx-cli, using commands such as `init`, `contacts`, `history`, `export`, `attachments`, and `extract`.

On application startup, the wx-cli adapter detects the configured or PATH-resolved executable, explicitly starts wx-daemon when needed, and waits until `wx daemon status` reports a ready PID or the warm-up reaches an observable terminal failure. The result, including ready PID, whether this startup spawned the daemon, elapsed time, and status-poll count, is persisted in the connector availability state and structured startup logs. A failed or unavailable connector does not block the Manual Import Fallback. This keeps the first contact or history request from also carrying wx-daemon's Windows cold-start handshake.

PyWxDump, WeChatMsg, WeChatDataAnalysis, and similar tools are deferred as Manual Import Fallback formats rather than automatic connector implementations. This uses the locally available wx-cli path first while keeping the connector boundary open for additional tools later.
