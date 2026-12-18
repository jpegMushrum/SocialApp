import { useEffect, useRef, useState } from "react";
import SourceEditor, { tabs } from "./SourceEditor.jsx";
import Library from "./Library.jsx";
import DocumentFrame from "../runtime/DocumentFrame.jsx";
import { serializeDocument } from "../document.js";
import { useSession } from "../../shared/hooks.js";

export default function DocumentComposer({ draft, cancel, send, disabled, recovery, onEditorError }) {
  const { toast } = useSession();
  const editor = useRef(null);
  const [tab, setTab] = useState(() => recovery.current?.tab ?? "html");
  const [library, setLibrary] = useState(() => draft.library && !recovery.current);
  const [preview, setPreview] = useState(null);
  const [sending, setSending] = useState(false);
  const [discard, setDiscard] = useState(false);

  useEffect(() => {
    function escape(event) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        setLibrary(false);
        setPreview(null);
        setDiscard(false);
      }
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);

  function togglePreview() {
    setLibrary(false);
    if (preview) return setPreview(null);
    const { source } = editor.current.snapshot();
    try {
      serializeDocument(source);
      setPreview(source);
    } catch (error) {
      toast(error.message);
    }
  }

  function apply(insertion, snapshot) {
    const { source } = editor.current.snapshot();
    if (Object.keys(tabs).some((name) => snapshot.source[name] !== source[name])) {
      toast("Код изменился. Выберите плагин снова.");
    } else {
      editor.current.insert(insertion);
      setTab("html");
    }
    setLibrary(false);
  }

  function close() {
    const { source } = editor.current.snapshot();
    if (Object.keys(tabs).some((key) => draft.source[key] !== source[key])) setDiscard(true);
    else cancel();
  }

  async function submit() {
    if (disabled || sending) return;
    try {
      const content = serializeDocument(editor.current.snapshot().source);
      setSending(true);
      await send(content);
    } catch (error) {
      toast(error.message);
      setSending(false);
    }
  }

  return (
    <>
      <section className="document-composer" aria-label="Редактор сообщения">
        {preview && (
          <section className="document-preview">
            <div className="plugin-heading">
              <h3>Предпросмотр</h3>
              <button
                type="button"
                className="plugin-icon"
                aria-label="Закрыть предпросмотр"
                onClick={togglePreview}
              >
                ×
              </button>
            </div>
            <DocumentFrame source={preview} title="Предпросмотр" />
          </section>
        )}
        <div className="document-actions">
          <button
            type="button"
            className="plugin-icon"
            aria-label="Вернуться к тексту"
            title="Вернуться к тексту"
            onClick={close}
            disabled={sending}
          >
            ←
          </button>
          <button type="button" className="preview-tab" aria-expanded={!!preview} onClick={togglePreview}>
            Предпросмотр
          </button>
          <button type="button" className="btn btn-sm" disabled={disabled || sending} onClick={submit}>
            Отправить
          </button>
        </div>
        {discard && (
          <div className="discard-source">
            Удалить изменения?
            <button type="button" className="btn btn-sm btn-outline" onClick={() => setDiscard(false)}>
              Оставить
            </button>
            <button type="button" className="btn btn-sm" onClick={cancel}>
              Удалить
            </button>
          </div>
        )}
        <div className="source-tabs" role="tablist" aria-label="Код сообщения">
          {Object.entries(tabs).map(([key, title]) => (
            <button
              type="button"
              role="tab"
              key={key}
              aria-selected={key === tab}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setTab(key)}
            >
              {title}
            </button>
          ))}
          <button
            type="button"
            className="plugin-toggle"
            aria-label="Плагины"
            title="Плагины"
            aria-expanded={library}
            onClick={() => {
              setPreview(null);
              setLibrary(!library);
            }}
          >
            P
          </button>
        </div>
        <div inert={sending || !!preview || discard}>
          <SourceEditor
            ref={editor}
            draft={draft}
            tab={tab}
            recovery={recovery}
            onEditorError={onEditorError}
          />
        </div>
      </section>
      {library && (
        <Library choose={() => editor.current.snapshot()} apply={apply} close={() => setLibrary(false)} />
      )}
    </>
  );
}
