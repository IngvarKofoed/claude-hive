# Project chats clean themselves up

Each project keeps at most 10 chats, and a chat with no activity for more than 5 days is deleted, with its scratch
folder and images, through the same `ProjectChats.delete` that Delete uses. Cards made from a chat keep their own copy.
It runs at startup, hourly, and when a chat is created.

## Detail
- Busy chats are never cleaned: a running turn, a pending question, `retryOnLift` or a chat being deleted. They still
  count toward the 10, so a project of busy chats can stay over 10 until the next run.
- The first run after the update deletes, on every hive and with no trace, every chat idle over 5 days and everything
  past 10 per project. Only the `projectChat.deleted` event is sent: no chat note, no notification, no bin.
- The count is checked only on create and by the hourly timer, not when a turn ends. Rejected the extra hook in the turn
  loop: the case (busy chats holding a project over 10) is rare and harmless.
- Rejected softening the loss: a minimum age for the count rule, a log line per chat, a grace period before the folder
  goes. Accepted as written in the spec.
- Rejected deleting in SQL: it would skip the scratch folder, the image files and the event.
- A `delete` that throws is logged and the run carries on; the chat's `deleting` mark is cleared so the next run tries it again.
