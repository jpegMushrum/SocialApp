import { lazy, Suspense, useRef, useState } from "react";
import { emptySource, escapeText } from "../../plugins/document.js";
import { useOutsideClick, useSession } from "../../shared/hooks.js";
import { formatFileSize, prepareAttachment, sendDraft } from "../content/attachments.js";
import { Emoji } from "../../shared/Emoji.jsx";
import { convertEmoji, plainText, selectionIn, serializeDraft, undoShortcode } from "./editor.js";
import FormatMenu from "./FormatMenu.jsx";
import EmojiPicker from "./EmojiPicker.jsx";

const DocumentComposer = lazy(() => import("../../plugins/editor/DocumentComposer.jsx"));

function AttachButton({ disabled, add }) {
  const button = useRef(null);
  const menu = useRef(null);
  const media = useRef(null);
  const file = useRef(null);
  const [position, setPosition] = useState(null);
  useOutsideClick(menu, (event) => {
    if (!button.current?.contains(event.target)) setPosition(null);
  });

  function toggle() {
    const rect = button.current.getBoundingClientRect();
    setPosition(
      position ? null : { left: Math.min(rect.left, innerWidth - 200), bottom: innerHeight - rect.top + 6 },
    );
  }

  function choose(input) {
    setPosition(null);
    input.current.click();
  }

  function attach(event, kind) {
    const files = Array.from(event.target.files);
    event.target.value = "";
    add(files, kind);
  }

  return (
    <>
      <button
        className="attach-btn"
        type="button"
        id="attach-btn"
        title="Attach"
        disabled={disabled}
        ref={button}
        onClick={toggle}
      >
        <Emoji symbol="📎" />
      </button>
      {position && (
        <div className="attach-menu" id="attach-menu" ref={menu} style={position}>
          <button type="button" className="attach-item" id="attach-media-btn" onClick={() => choose(media)}>
            📷 Photo / Video / GIF
          </button>
          <button type="button" className="attach-item" id="attach-file-btn" onClick={() => choose(file)}>
            📄 File
          </button>
        </div>
      )}
      <input
        type="file"
        id="media-file-input"
        accept="image/*,video/*"
        multiple
        hidden
        ref={media}
        onChange={(e) => attach(e, "media")}
      />
      <input type="file" id="raw-file-input" multiple hidden ref={file} onChange={(e) => attach(e, "file")} />
    </>
  );
}

function Tray({ items, remove }) {
  if (!items.length) return null;
  return (
    <div id="pending-tray" className="pending-tray">
      {items.map((item) => (
        <div key={item.id} className={"pending-att" + (item.kind === "file" ? " pending-att-file" : "")}>
          {item.kind === "file" ? (
            <>
              <div className="pending-att-name">{item.file.name}</div>
              <div className="pending-att-size">{formatFileSize(item.file.size)}</div>
            </>
          ) : item.thumb ? (
            <img className="pending-thumb-img" src={item.thumb} alt="" />
          ) : (
            <div className="pending-thumb-icon">{item.file.type.startsWith("video/") ? "🎥" : "🖼️"}</div>
          )}
          <button type="button" className="pending-remove" onClick={() => remove(item.id)}>
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

export default function Composer({ client, chat, disabled, draft, setDraft }) {
  const { toast } = useSession();
  const [items, setItems] = useState([]);
  const [preparing, setPreparing] = useState(false);
  const [sending, setSending] = useState(false);
  const editor = useRef(null);
  const caret = useRef(null);
  const conversion = useRef(null);
  const lastTyped = useRef(0);

  function openSource(library) {
    if (items.length) return toast("Сначала отправьте или уберите вложения");
    const root = editor.current;
    const html = escapeText(plainText(root));
    const selected = selectionIn(root) ?? caret.current;
    let from = html.length;
    let to = from;
    if (selected && root.contains(selected.commonAncestorContainer)) {
      const before = selected.cloneRange();
      before.setStart(root, 0);
      before.setEnd(selected.startContainer, selected.startOffset);
      from = escapeText(plainText(before.cloneContents())).length;
      to = from + escapeText(plainText(selected.cloneContents())).length;
    }
    setDraft({ source: { ...emptySource, html }, range: { from, to }, library, fromText: true });
  }

  function clearText() {
    editor.current.replaceChildren();
    caret.current = conversion.current = null;
  }

  async function sendDocument(content) {
    await client.publish(chat, content, "interactive");
    if (!editor.current) return;
    if (draft.fromText) clearText();
    setDraft(null);
  }

  async function add(files, kind) {
    setPreparing(true);
    try {
      const prepared = await Promise.all(files.map((file) => prepareAttachment(file, kind)));
      setItems((prev) => [...prev, ...prepared]);
    } catch (error) {
      toast(error.message || "Failed to prepare attachments");
    } finally {
      setPreparing(false);
    }
  }

  function remove(id) {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }

  function input(event) {
    if (!event.nativeEvent.isComposing) conversion.current = convertEmoji(editor.current);
    const now = Date.now();
    if (now - lastTyped.current > 2000) client.send({ type: "typing", chat_id: chat.id });
    lastTyped.current = now;
  }

  function keydown(event) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Backspace" && undoShortcode(editor.current, conversion.current))
      event.preventDefault();
    conversion.current = null;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.closest("form").requestSubmit();
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (disabled || sending || preparing) return;
    const field = editor.current;
    const text = serializeDraft(field);
    if (!items.length && !text) return;
    setSending(true);
    try {
      await sendDraft(items, text, (content, type) => client.publish(chat, content, type), remove);
      if (!field.isConnected) return;
      setItems([]);
      clearText();
    } catch (error) {
      toast(error.message || "Failed to send message");
    } finally {
      setSending(false);
      requestAnimationFrame(() => field.focus());
    }
  }

  return (
    <>
      {draft && (
        <Suspense fallback={<div className="chat-status">Открываем редактор…</div>}>
          <DocumentComposer
            draft={draft}
            cancel={() => setDraft(null)}
            send={sendDocument}
            disabled={disabled}
          />
        </Suspense>
      )}
      {!draft && <Tray items={items} remove={remove} />}
      <form className="chat-input" id="chat-input-form" hidden={!!draft} onSubmit={submit}>
        <AttachButton disabled={disabled || sending || preparing} add={add} />
        <div
          id="chat-input"
          className="chat-input-field"
          ref={editor}
          contentEditable={!disabled && !sending}
          role="textbox"
          aria-label="Message"
          aria-multiline="true"
          data-placeholder={chat.is_saved ? "Сообщение" : "Type a message..."}
          onInput={input}
          onKeyDown={keydown}
          onBlur={() => {
            caret.current = selectionIn(editor.current);
            conversion.current = null;
          }}
          onPaste={(event) => {
            event.preventDefault();
            document.execCommand("insertText", false, event.clipboardData.getData("text/plain"));
          }}
        />
        {chat.is_saved && (
          <button
            className="source-open"
            type="button"
            aria-label="Редактор кода"
            title="Редактор кода"
            disabled={disabled || sending || preparing}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => openSource(false)}
          >
            &lt;/&gt;
          </button>
        )}
        {chat.is_saved && (
          <button
            className="plugin-toggle"
            type="button"
            aria-label="Плагины"
            title="Плагины"
            disabled={disabled || sending || preparing}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => openSource(true)}
          >
            P
          </button>
        )}
        {!draft && <EmojiPicker editor={editor} caret={caret} disabled={disabled || sending} />}
        <button className="btn" type="submit" disabled={disabled || sending || preparing}>
          {sending && items.length ? "Uploading…" : "Send"}
        </button>
      </form>
      {!draft && <FormatMenu editor={editor} />}
    </>
  );
}
