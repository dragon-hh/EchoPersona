# 0031 Sort And Pin Chat Conversations

## Status

Accepted.

## Decision

The Chat Surface orders visible Persona conversations with pinned conversations first and all remaining conversations by latest activity descending. Within the pinned group, latest activity still determines order. Activity uses the latest locally visible chat message timestamp and falls back to the persisted conversation `updatedAt` when no message exists.

Conversation pin state is stored in SQLite on the conversation itself and survives application restarts. Users toggle it from the existing friend-management dialog. Pinning changes list position only; it does not change Persona visibility, runtime context, message history, or WeChat data.
