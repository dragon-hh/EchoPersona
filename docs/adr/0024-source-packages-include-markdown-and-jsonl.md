# Source packages include Markdown and JSONL

MindMirror will generate each Source Material Package with both a Markdown transcript and structured JSONL messages. The Markdown transcript is the default input for dot-skill and agent runtimes because it is easy for an agent to read and reason over. The JSONL messages are kept for structured processing, reproducibility, statistics, filtering, and future re-generation.

This keeps the boundary between human-readable distillation input and machine-readable cache data explicit, at the cost of storing the same selected conversation content in two forms.
