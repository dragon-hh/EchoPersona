# Catalog bundled personas by provenance

MindMirror may bundle static public-figure Persona Skills from nuwa-skill examples and other audited upstream repositories. Each bundled Persona is a fixed snapshot, not a live GitHub dependency and not a user-facing public-figure generation flow.

`resources/built-in-personas/catalog.json` is the source of truth. Every direct Persona directory must have one entry that records its source class, repository, immutable revision, SPDX license, and checked-in license file. Startup fails when the catalog is missing, a directory is undeclared, a declared directory is absent, a revision is mutable, or a license file is missing.

The catalog is also authoritative for active Built-in Persona membership. At startup, cached Built-in Personas that are no longer declared are soft-retired and excluded from bootstrap state. Their profile, conversation, messages, and runtime sessions remain stored so a later catalog reactivation can restore the history. Generated Personas are never retired by this synchronization.

External Persona Skills are bundled only when their repositories grant explicit redistribution permission. A public repository without a license is not sufficient. Nuwa-based Personas that predate this catalog remain labeled `nuwa-skill-example`; other audited snapshots use `bundled-persona-skill`.

Runtime permissions are governed separately by ADR-0028. Persona provenance must not introduce a per-Persona permission branch.

This decision supersedes ADR-0014 only where it limited Built-in Persona sources to nuwa-skill examples. ADR-0015 still applies: MindMirror does not add a user-facing workflow for generating new public-figure Personas in V1.
