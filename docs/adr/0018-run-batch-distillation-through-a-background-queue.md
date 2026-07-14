# Run batch distillation through a background queue

MindMirror will run Batch Friend Distillation through a background Distillation Queue, processing selected friends one at a time. Each friend will expose an explicit status such as queued, extracting, distilling, ready, or failed.

This keeps the app responsive after a user selects multiple friends, while avoiding the cost, runtime contention, and error complexity of parallel distillation in the first version.
