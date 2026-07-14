# Built-in Persona assets

This directory contains fixed Persona Skill snapshots bundled with MindMirror.

- `catalog.json` is the machine-validated source of truth for every direct Persona directory.
- `LICENSE.<owner>--<repository>` files preserve the upstream redistribution notices referenced by the catalog.
- Nuwa snapshots imported before the provenance catalog use `legacy-snapshot:echo-persona@<commit>` revisions because the exact upstream commit was not recorded at import time.
- Newly bundled upstream snapshots use `upstream:<commit>` revisions.

The loader fails fast when a directory and catalog entry do not match or when a declared license file is absent. Do not copy another directory here without adding its provenance and license.

## Bundled compatibility adaptations

- `huchenfeng-perspective` omits the upstream 84 MB vector index and MCP setup. Its bundled `SKILL.md` explicitly operates from the checked-in prompt and references only.
- `karlmarx-skill` uses Persona-directory-relative reference paths instead of repository-root absolute paths.
