# Store the raw chat cache as plaintext local data

MindMirror will store the Raw Chat Cache as plaintext files or records under the local application data area by default, rather than encrypting it with an application key or user passphrase. This prioritizes implementation simplicity, debuggability, local search, backup visibility, and easier interoperability with local agent runtimes and distillation tools.

This is a deliberate privacy risk. Extracted WeChat chat records will be readable to any process or user account that can access MindMirror's local data directory, and may be captured by local backups, sync tools, antivirus scanners, or manual file sharing. Because of that, the product must make the cache location, deletion controls, and export behavior explicit.
