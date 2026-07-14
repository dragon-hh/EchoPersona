# Default to a long-lived raw chat cache

MindMirror will keep a long-lived local Raw Chat Cache by default after extracting WeChat chat records. This supports search, re-distillation, debugging, incremental updates, and faster re-generation of Persona Skills without repeatedly reconnecting to WeChat or re-importing external exports.

This is a deliberate privacy trade-off. The cache makes MindMirror more useful as an ongoing local product, but it means the app must own clear storage location, encryption, deletion, and visibility rules instead of treating extracted chat records as disposable processing input.
