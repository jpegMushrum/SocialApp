import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { readDocument } from "../plugins/document.js";
import SavedDocument from "../plugins/runtime/SavedDocument.jsx";
import { useOutsideClick, useSession } from "../shared/hooks.js";
import { readPositions, useHistory } from "./useHistory.js";
import Composer from "./composer/Composer.jsx";
import MessageContent from "./content/MessageContent.jsx";
import { previewText } from "./content/parse.js";

function ContextMenu({ menu, mine, close, onEdit, onDelete }) {
  const ref = useRef(null);
  const { toast } = useSession();
  useOutsideClick(ref, close);

  useLayoutEffect(() => {
    const element = ref.current;
    function place() {
      const { offsetWidth, offsetHeight } = element;
      element.style.left = Math.max(4, Math.min(menu.x, innerWidth - offsetWidth - 4)) + "px";
      element.style.top = Math.max(4, Math.min(menu.y, innerHeight - offsetHeight - 4)) + "px";
    }
    place();
    element.focus({ preventScroll: true });
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [menu]);

  function run(action) {
    close();
    action();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(previewText(menu.message.content, menu.message.message_type));
    } catch {
      toast("Unable to copy text");
    }
  }

  return createPortal(
    <div id="msg-ctx-menu" className="msg-ctx-menu" ref={ref} tabIndex={-1}>
      <button type="button" className="ctx-item view-control" data-action="copy" onClick={() => run(copy)}>
        Copy text
      </button>
      {menu.plugin && (
        <>
          <button
            type="button"
            className="ctx-item view-control"
            onClick={() => run(() => onEdit(menu.plugin.source))}
          >
            Код в черновик
          </button>
          <button type="button" className="ctx-item view-control" onClick={() => run(menu.plugin.toggle)}>
            {menu.plugin.collapsed ? "Показать" : "Свернуть"}
          </button>
        </>
      )}
      {mine && (
        <button
          type="button"
          className="ctx-item ctx-danger view-control"
          data-action="delete"
          onClick={() => run(() => onDelete(menu.message.id))}
        >
          Delete for everyone
        </button>
      )}
    </div>,
    document.body,
  );
}

function Message({ msg, previous, mine, status, openMenu, saved }) {
  const { navigate } = useSession();
  const [collapsed, setCollapsed] = useState(false);
  const interactive = msg.message_type === "interactive";
  const source = useMemo(() => (interactive ? readDocument(msg.content) : null), [interactive, msg.content]);
  const canRun = saved && mine && source;
  function showMenu(point) {
    if (!point) return openMenu(null);
    const plugin = canRun ? { source, collapsed, toggle: () => setCollapsed((value) => !value) } : null;
    openMenu({ message: msg, ...point, plugin });
  }
  const grouped =
    previous &&
    previous.sender_id === msg.sender_id &&
    Date.parse(msg.created_at) - Date.parse(previous.created_at) < 180_000;
  const time = new Date(msg.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return (
    <div
      className={`message message-${mine ? "mine" : "theirs"}${grouped ? " message-grouped" : ""}`}
      data-message-id={msg.id}
      data-interactive={interactive || undefined}
      data-sender-id={msg.sender_id}
      data-created-at={msg.created_at}
      onContextMenu={(event) => {
        event.preventDefault();
        showMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      {!grouped && !mine && (
        <div
          className="message-sender user-link"
          data-user={msg.sender_username}
          onClick={() => navigate("profile", { username: msg.sender_username })}
        >
          {msg.sender_username}
        </div>
      )}
      <div className={"message-bubble " + (mine ? "bubble-mine" : "bubble-theirs")}>
        <div className="message-text">
          {canRun && !collapsed ? (
            <SavedDocument source={source} onMenu={showMenu} />
          ) : interactive ? (
            source?.preview || "Интерактивное сообщение недоступно"
          ) : (
            <MessageContent content={msg.content} />
          )}
        </div>
        <div className="message-meta">
          <span className="message-time">{time}</span>
          {mine && <span className={"msg-status " + status} />}
        </div>
      </div>
    </div>
  );
}

export default function Conversation({ chat, client, revision, back }) {
  const { user, navigate, toast } = useSession();
  const [menu, setMenu] = useState(null);
  const [draft, setDraft] = useState(null);
  const list = useRef(null);
  const { entries, error, loading, receipts, typing } = useHistory(chat, client, revision);
  const { mine, read } = readPositions(entries, chat.members, receipts, user.id);
  const lastId = entries.at(-1)?.id;

  function edit(source) {
    if (draft) return toast("Закройте текущий черновик");
    const end = source.html.length;
    setDraft({ source, range: { from: end, to: end }, library: false });
  }

  useLayoutEffect(() => {
    if (!loading) list.current.scrollTop = list.current.scrollHeight;
  }, [loading, lastId]);

  return (
    <>
      <div className="chat-header" id="chat-header">
        <button type="button" className="chat-back view-control" aria-label="К списку чатов" onClick={back}>
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M20 12H4m7-7-7 7 7 7" />
          </svg>
        </button>
        {chat.other ? (
          <strong
            className="chat-header-link"
            data-username={chat.other.username}
            onClick={() => navigate("profile", { username: chat.other.username })}
          >
            {chat.title}
          </strong>
        ) : (
          <strong>{chat.title}</strong>
        )}
        {chat.is_group && (
          <span className="muted" style={{ fontSize: 13 }}>
            {" "}
            ({chat.members.length} members)
          </span>
        )}
      </div>
      <div className="chat-messages" id="chat-messages" ref={list}>
        {error ? (
          <div className="error-msg">{error.message || "Failed to load messages"}</div>
        ) : !loading && !entries.length && chat.is_saved ? (
          <div className="saved-empty">
            <span className="saved-mark" aria-hidden="true" />
            <strong>Личные заметки и плагины</strong>
            <p>
              Выделите слово и нажмите <b>P</b>, чтобы добавить эффект. Для своего HTML, CSS и JavaScript
              откройте <b>&lt;/&gt;</b>.
            </p>
          </div>
        ) : loading || !entries.length ? (
          <div className="muted" style={{ padding: 20, textAlign: "center" }}>
            {loading ? "Loading messages..." : "No messages yet. Say hello!"}
          </div>
        ) : (
          entries.map((msg, i) => (
            <Message
              key={msg.id}
              msg={msg}
              previous={entries[i - 1]}
              openMenu={setMenu}
              saved={chat.is_saved}
              mine={msg.sender_id === user.id}
              status={i === read ? "visible read" : i === mine ? "visible" : ""}
            />
          ))
        )}
      </div>
      <div id="typing-indicator" className="typing-indicator">
        {typing}
      </div>
      <Composer disabled={loading || !!error} chat={chat} client={client} draft={draft} setDraft={setDraft} />
      {menu && (
        <ContextMenu
          menu={menu}
          close={() => setMenu(null)}
          mine={menu.message.sender_id === user.id}
          onEdit={edit}
          onDelete={(id) => {
            try {
              client.send({ type: "delete_message", chat_id: chat.id, message_id: id });
            } catch (err) {
              toast(err.message);
            }
          }}
        />
      )}
    </>
  );
}
