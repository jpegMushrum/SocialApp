import { useEffect, useRef, useState } from "react";
import SourceEditor, { SourceTabs, tabs } from "./SourceEditor.jsx";
import Library from "./Library.jsx";
import LivePreview from "./LivePreview.jsx";
import IssueText from "../IssueText.jsx";
import { emptySource } from "../document.js";
import useDraftCheck from "./useDraftCheck.js";
import { useSession } from "../../shared/hooks.js";
import { plugins } from "../../api.js";

export default function DocumentComposer({ draft, cancel, send, disabled, recovery, onEditorError }) {
  const { toast } = useSession();
  const editor = useRef(null);
  const [tab, setTab] = useState(() => recovery.current?.tab ?? "html");
  const [library, setLibrary] = useState(() => draft.library && !recovery.current);
  const [preview, setPreview] = useState(false);
  const [sending, setSending] = useState(false);
  const [discard, setDiscard] = useState(false);
  const { checked, issue, setRuntime, contentToSend } = useDraftCheck(editor, preview);
  const canSend = !disabled && !sending && !!checked && !checked.issue;

  useEffect(() => {
    function escape(event) {
      if (event.key === "Escape" && !event.defaultPrevented) {
        setLibrary(false);
        setPreview(false);
        setDiscard(false);
      }
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);

  function togglePreview() {
    setLibrary(false);
    setPreview(!preview);
    editor.current.focus();
  }

  function clearSource() {
    setLibrary(false);
    setPreview(false);
    editor.current.replaceSource({ source: emptySource, cursor: 0 });
  }

  function apply(insertion, snapshot, template) {
    const { source } = editor.current.snapshot();
    if (Object.keys(tabs).some((name) => snapshot.source[name] !== source[name])) {
      toast("Код изменился. Выберите плагин снова.");
    } else {
      editor.current.replaceSource(insertion);
      setTab("html");
      if (template.version_id) {
        plugins.used(template.id, template.version_id).catch(() => toast("Не удалось обновить недавние"));
      }
    }
    setLibrary(false);
  }

  function close() {
    const { source } = editor.current.snapshot();
    if (Object.keys(tabs).some((key) => draft.source[key] !== source[key])) setDiscard(true);
    else cancel();
  }

  async function submit() {
    if (!canSend) return;
    try {
      const content = contentToSend();
      if (!content) return;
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
          <LivePreview checked={checked} issue={issue} onError={setRuntime} close={togglePreview} />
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
          <button
            type="button"
            className="plugin-icon"
            aria-label="Очистить всё"
            title="Очистить всё"
            onClick={clearSource}
            disabled={sending || discard}
          >
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" />
            </svg>
          </button>
          <button type="button" className="preview-tab" aria-expanded={preview} onClick={togglePreview}>
            Предпросмотр
          </button>
          <button type="button" className="btn btn-sm" disabled={!canSend} onClick={submit}>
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
        <SourceTabs label="Код сообщения" tab={tab} onChange={setTab}>
          <button
            type="button"
            className="plugin-toggle"
            aria-label="Плагины"
            title="Плагины"
            aria-expanded={library}
            onClick={() => {
              setPreview(false);
              setLibrary(!library);
            }}
          >
            P
          </button>
        </SourceTabs>
        {!preview && issue && Object.values(checked.source).some((part) => part.trim()) && (
          <div className="plugin-error source-error" role="alert">
            <IssueText issue={issue} language={tabs[issue.tab]} />
          </div>
        )}
        <div inert={sending || discard}>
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
