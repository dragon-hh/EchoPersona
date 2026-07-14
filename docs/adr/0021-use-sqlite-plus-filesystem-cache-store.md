# Use a SQLite plus filesystem cache store

MindMirror will store structured local data in SQLite and store generated or bulky artifacts on the filesystem. SQLite will hold contacts, conversations, messages, indexes, connector state, runtime state, and distillation queue state. Filesystem directories will hold Source Material Packages, generated Persona Skills, Skill Exports, attachments, logs, and other larger artifacts.

This gives Electron efficient local querying, pagination, search, and task-state management without forcing every artifact into database blobs. It also keeps generated skills and source packages easy for local runtimes and debugging tools to inspect.
