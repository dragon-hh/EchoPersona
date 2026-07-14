# Delegate persona generation to distillation skills

MindMirror will delegate Persona Skill generation to an external Distillation Skill, such as dot-skill or nuwa-skill, instead of implementing its own persona-analysis and skill-writing pipeline. MindMirror owns the product workflow around WeChat data connection, friend selection, source-material preparation, runtime invocation, result installation, export, and chat handoff; the Distillation Skill owns how the selected source material is analyzed and converted into a Persona Skill.
