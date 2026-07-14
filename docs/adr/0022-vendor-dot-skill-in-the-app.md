# Vendor dot-skill in the app

MindMirror will bundle a fixed dot-skill snapshot as a Vendored Distillation Skill in the app. Friend distillation will use this bundled version by default rather than downloading dot-skill on first run or requiring users to install it themselves.

This keeps the first-run experience reliable and gives MindMirror a stable integration target for prompt paths, generated artifacts, writer behavior, and runtime installation. Updating dot-skill becomes an explicit app-maintenance action instead of an implicit runtime dependency.
