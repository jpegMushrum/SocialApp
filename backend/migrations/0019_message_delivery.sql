-- Keep receipts even when an individual message is deleted. A delayed retry
-- must not recreate it or repeat media links and notifications.
CREATE TABLE message_receipts (
    chat_id UUID NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    request_id UUID NOT NULL,
    PRIMARY KEY (chat_id, sender_id, request_id)
);

CREATE INDEX messages_history_cursor ON messages (chat_id, created_at DESC, id DESC);
