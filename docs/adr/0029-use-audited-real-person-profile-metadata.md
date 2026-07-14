# Use audited real-person profile metadata

Built-in Persona profile metadata is explicit application data rather than text inferred from a Persona Skill heading or English frontmatter. The `mindmirror.built-in-persona-catalog.v2` schema in `resources/built-in-personas/catalog.json` stores each Persona's display name and Chinese introduction alongside its provenance. The display name contains only the person's real or established public name; framework labels, fictional qualifiers, and Persona descriptors are invalid.

Every catalog entry must have an avatar mapping in `src/renderer/builtInPersonaAvatars.ts`. Multiple Persona Skills for the same person reuse one photo. Bundled avatars must be verified photographs of the represented person, never generated images, illustrations, fictional stand-ins, or unverified lookalikes.

`src/renderer/assets/avatars/ATTRIBUTION.md` records the source, author, license, and redistribution status of each local 256px crop. Non-free public-profile or editorial photographs may support the private local prototype but must be explicitly marked and replaced before public distribution.

Startup rejects missing or non-Chinese catalog introductions. Tests reject catalog/profile drift, descriptor-bearing display names, missing avatar mappings, and missing avatar files. Renderer lookup fails visibly if a Built-in Persona reaches the UI without an avatar.
