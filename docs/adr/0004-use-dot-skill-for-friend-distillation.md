# Use dot-skill for WeChat friend distillation

MindMirror will use dot-skill as the default Distillation Skill backend for WeChat friends, invoking its `relationship` character family for selected contacts. Nuwa-skill remains an optional backend for built-in public-figure personas or high-fidelity public research personas, because its workflow is optimized around public-source research, public stance validation, and fidelity reports rather than private chat-history-based relationships.

This decision lets MindMirror focus on the WeChat Data Connector, friend selection, source material packaging, runtime invocation, generated-skill installation, export, and chat handoff. The persona-generation method itself stays owned by the selected Distillation Skill.
