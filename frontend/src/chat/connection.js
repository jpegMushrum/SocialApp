import { t } from "../shared/i18n.js";
import { messenger } from "../api.js";
import { createOutbox } from "./outbox.js";
import { decodeMessage, messageStore } from "./messages.js";

// One instance per authenticated device. Leaving the Chats view only removes
// its listeners; device approvals and session notifications still arrive.
export function connect(userId, device, keys, signal, notify) {
  const listeners = new Set();
  const outbox = createOutbox(userId, device, signal, transmit);
  const store = messageStore(device, keys, outbox.enqueue, signal);
  let socket;
  let retry;
  let failures = 0;
  let opening = false;
  let queue = Promise.resolve();
  let connected = false;

  function transmit(message) {
    if (signal.aborted || socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(message));
    return true;
  }

  function send(message) {
    if (message.type === "send_message") return outbox.enqueue(message);
    if (!transmit(message) && !["typing", "mark_read"].includes(message.type)) {
      throw new Error(t("Chat disconnected. Please retry."));
    }
  }

  function emit(event) {
    if (signal.aborted) return;
    notify(event);
    for (const listener of listeners) listener(event);
  }

  async function receive(data) {
    if (signal.aborted) return;
    const event = JSON.parse(data);
    if (event.type === "message_result") {
      outbox.acknowledge(event.request_id, event.ok);
      return;
    }
    if (event.type === "new_message") {
      // The sender's live copy also proves commit, even if its ACK was lost.
      if (event.sender_id === userId && event.request_id) outbox.acknowledge(event.request_id, true);
      store.observe(event);
      emit(await decodeMessage(event, keys));
    } else {
      emit(event);
    }
  }

  function schedule() {
    if (signal.aborted) return;
    clearTimeout(retry);
    emit({ type: "disconnected" });
    if (navigator.onLine) retry = setTimeout(open, Math.min(1000 * 2 ** failures++, 30_000));
  }

  function disconnect() {
    clearTimeout(retry);
    if (socket) {
      socket.onmessage = socket.onclose = socket.onopen = null;
      socket.close();
      socket = null;
    }
    outbox.disconnected();
    schedule();
  }

  async function open() {
    if (signal.aborted || socket || opening) return;
    clearTimeout(retry);
    opening = true;
    try {
      if (failures || connected) {
        await messenger.checkSession(AbortSignal.any([signal, AbortSignal.timeout(15_000)]));
      }
      if (signal.aborted || !navigator.onLine) return;
      socket = messenger.connectWs(device.id);
      retry = setTimeout(disconnect, 15_000);
      socket.onopen = () => {
        clearTimeout(retry);
        const recovering = connected || failures > 0;
        failures = 0;
        console.log("[WS] Connected");
        if (recovering) store.invalidate();
        outbox.flush();
        emit({ type: recovering ? "reconnected" : "connected" });
        connected = true;
      };
      socket.onmessage = (event) => {
        // Decryption is asynchronous. Dispatch receipts and deletions in wire order.
        queue = queue.then(() => receive(event.data)).catch((err) => console.error("[WS]", err));
      };
      socket.onclose = disconnect;
    } catch {
      schedule();
    } finally {
      opening = false;
    }
  }

  signal.addEventListener("abort", () => {
    listeners.clear();
    disconnect();
  }, { once: true });
  window.addEventListener("offline", disconnect, { signal });
  window.addEventListener("online", open, { signal });
  open();

  return {
    outbox,
    device,
    keys,
    ...store,
    send,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    signal,
  };
}
