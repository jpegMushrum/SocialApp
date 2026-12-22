import { useRef, useState } from "react";
import { plugins } from "../../api.js";
import EditorBoundary from "../../plugins/editor/EditorBoundary.jsx";
import { useLibraryResource } from "../../plugins/editor/library.js";
import { escapeText } from "../../plugins/document.js";
import { useSession } from "../../shared/hooks.js";
import { convertEmoji, plainText, selectionIn, serializeDraft, undoShortcode } from "./editor.js";
import FormatMenu from "./FormatMenu.jsx";
import EmojiPicker from "./EmojiPicker.jsx";

export default function Composer(props) {
  return props.chat.is_saved ? <SavedComposer {...props} /> : <MessageForm {...props} />;
}

function SavedComposer(props) {
  const { data, loading, error } = useLibraryResource(plugins.defaultSource);

  async function prepare(text, range) {
    // Never use a stale version while another device's change is being fetched.
    const [input, plugin] = await Promise.all([
      import("../../plugins/editor/quickInput.js"),
      text && (loading || error) ? plugins.defaultSource() : data,
    ]);
    return input.prepareQuickInput(plugin, text, range);
  }

  return <MessageForm {...props} prepare={prepare} formatText={data === null} />;
}

function MessageForm({ client, chat, disabled, draft, setDraft, prepare, formatText = true }) {
  const { toast } = useSession();
  const [sending, setSending] = useState(false);
  const editor = useRef(null);
  const caret = useRef(null);
  const conversion = useRef(null);
  const lastTyped = useRef(0);

  function textRange(root, text) {
    const selected = selectionIn(root) ?? caret.current;
    let from = escapeText(text).length;
    let to = from;
    if (selected && root.contains(selected.commonAncestorContainer)) {
      const before = selected.cloneRange();
      before.setStart(root, 0);
      before.setEnd(selected.startContainer, selected.startOffset);
      from = escapeText(plainText(before.cloneContents())).length;
      to = from + escapeText(plainText(selected.cloneContents())).length;
    }
    return { from, to };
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

  async function openSource(library) {
    if (disabled || sending) return;
    const field = editor.current;
    const text = plainText(field);
    setSending(true);
    try {
      const prepared = await prepare(text, textRange(field, text));
      if (field.isConnected) setDraft({ ...prepared, library, fromText: true });
    } catch (error) {
      toast(error.message || "Не удалось подготовить черновик");
    } finally {
      setSending(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (disabled || sending) return;
    const field = editor.current;
    // Keep explicitly formatted spans readable until the text effects become plugins.
    const interactive = prepare && !(formatText && field.querySelector("[data-style]"));
    const text = interactive ? plainText(field) : serializeDraft(field);
    if (!text?.trim()) return;
    setSending(true);
    try {
      const content = interactive ? await prepare(text) : text;
      if (!field.isConnected) return;
      await client.publish(chat, content, interactive ? "interactive" : "text");
      if (field.isConnected) clearText();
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
        <EditorBoundary draft={draft} cancel={() => setDraft(null)} send={sendDocument} disabled={disabled} />
      )}
      <form className="chat-input" id="chat-input-form" hidden={!!draft} onSubmit={submit}>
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
            disabled={disabled || sending}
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
            disabled={disabled || sending}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => openSource(true)}
          >
            P
          </button>
        )}
        {!draft && <EmojiPicker editor={editor} caret={caret} disabled={disabled || sending} />}
        <button className="btn" type="submit" disabled={disabled || sending}>
          Send
        </button>
      </form>
      {!draft && formatText && <FormatMenu editor={editor} />}
    </>
  );
}
