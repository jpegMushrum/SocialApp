import { t } from "../shared/i18n.js";

const ACK_TIMEOUT = 30_000;

// Persist the final wire payload only. In encrypted chats the preview and
// the keys stay in memory, and every retry uses exactly the same ciphertext.
export function createOutbox(userId, device, signal, transmit) {
  const prefix = `diffract:outbox:${userId}:${device.id || "plain"}:`;
  const pending = new Map();
  const subscribers = new Set();
  let snapshot = [];

  function update() {
    snapshot = Array.from(pending.values(), ({ message, preview, status }) => ({
      id: message.request_id, chatId: message.chat_id, type: message.message_type,
      preview: preview ?? message.encrypted_content, status,
    }));
    for (const listener of subscribers) listener();
  }

  function restore() {
    const saved = [];
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      try {
        const entry = JSON.parse(localStorage.getItem(key));
        if (entry?.message?.type === "send_message" && prefix + entry.message.request_id === key) {
          saved.push(entry);
        }
      } catch {
        // A corrupt record must not prevent other queued messages from sending.
      }
    }
    for (const { message, time } of saved.sort((a, b) => a.time - b.time)) {
      pending.set(message.request_id, { message, time, status: "queued" });
    }
    update();
  }

  function attempt(entry) {
    if (!entry || signal.aborted || entry.status === "sending") return;
    if (!transmit(entry.message)) {
      entry.status = "queued";
      return;
    }
    entry.status = "sending";
    entry.timer = setTimeout(() => {
      entry.status = "unconfirmed";
      entry.editor?.resolve();
      entry.editor = null;
      update();
    }, ACK_TIMEOUT);
  }

  function enqueue(payload, preview) {
    signal.throwIfAborted();
    const id = crypto.randomUUID();
    const message = { ...payload, request_id: id };
    const time = Date.now();
    try {
      localStorage.setItem(prefix + id, JSON.stringify({ message, time }));
    } catch {
      throw new Error(t("Cannot queue message. Check browser storage."));
    }
    const entry = { message, time, preview };
    pending.set(id, entry);
    attempt(entry);
    update();
    // A stale media reference needs the original editable draft on rejection.
    if (message.media_ids?.length && entry.status === "sending") {
      return new Promise((resolve, reject) => { entry.editor = { resolve, reject }; });
    }
  }

  function acknowledge(id, ok) {
    const entry = pending.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    if (ok || entry.editor) {
      pending.delete(id);
      localStorage.removeItem(prefix + id);
      if (ok) entry.editor?.resolve();
      else entry.editor.reject(new Error(t("Could not save the message with these files.")));
    } else {
      entry.status = "failed";
    }
    update();
  }

  function disconnected() {
    for (const entry of pending.values()) {
      if (entry.status !== "sending") continue;
      clearTimeout(entry.timer);
      entry.status = "queued";
      entry.editor?.resolve();
      entry.editor = null;
    }
    update();
  }

  restore();
  window.addEventListener("storage", event => {
    if (event.key?.startsWith(prefix) && event.newValue === null) {
      acknowledge(event.key.slice(prefix.length), true);
    }
  }, { signal });

  return {
    enqueue, acknowledge, disconnected,
    flush() {
      for (const entry of pending.values()) {
        if (entry.status !== "failed") attempt(entry);
      }
      update();
    },
    retry(id) {
      attempt(pending.get(id));
      update();
    },
    subscribe(listener) {
      subscribers.add(listener);
      return () => subscribers.delete(listener);
    },
    snapshot: () => snapshot,
  };
}
