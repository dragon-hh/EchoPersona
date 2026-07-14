# Do not provide product data cleanup controls

MindMirror will not provide a separate in-product data cleanup interface in the first version. Removing a friend only hides that friend from the visible chat list, and the Raw Chat Cache, Source Material Packages, generated Persona Skills, in-app conversation history, and runtime artifacts may remain in local storage.

This prioritizes convenience, reversibility, debugging, and repeated distillation over explicit data lifecycle control. The product should avoid wording that suggests removal or reset actions purge data unless a future version adds real cleanup behavior.
