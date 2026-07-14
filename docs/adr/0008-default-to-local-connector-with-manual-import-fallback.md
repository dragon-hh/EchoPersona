# Default to local connector with manual import fallback

MindMirror will default to a local WeChat Data Connector that orchestrates account discovery, contact listing, and chat-history extraction, but it will expose each step's state and provide a Manual Import Fallback when automatic connection cannot complete. Users can continue by supplying data exported by tools such as PyWxDump, WeChatMsg, WeChatDataAnalysis, wx-cli, or another compatible local exporter.

This preserves MindMirror's product promise that WeChat data connection is part of the app experience, while acknowledging that local WeChat database paths, decryption, permissions, tool availability, and version compatibility can fail in ways the product must surface rather than hide. Automatic connection is the default path; manual import is a recovery path, not the primary product model.
