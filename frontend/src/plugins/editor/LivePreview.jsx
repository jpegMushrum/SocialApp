import { useLayoutEffect, useRef, useState } from "react";
import IssueText from "../IssueText.jsx";
import DocumentFrame from "../runtime/DocumentFrame.jsx";
import { tabs } from "./SourceEditor.jsx";

export default function LivePreview({ checked, issue, onError, close }) {
  // Keep the interactive frame mounted until its replacement has started successfully.
  const [current, setCurrent] = useState(null);
  const pending = !issue && checked !== current ? checked : null;
  // A previous preview can still send events while the next draft is being checked.
  const active = useRef(null);
  useLayoutEffect(() => {
    active.current = checked;
  }, [checked]);

  return (
    <section className={close ? "document-preview" : "sticker-preview"}>
      <div className="plugin-heading">
        <h3>Предпросмотр</h3>
        {close && (
          <button type="button" className="plugin-icon" aria-label="Закрыть предпросмотр" onClick={close}>
            ×
          </button>
        )}
      </div>
      {issue && (
        <div className="plugin-error" role="alert">
          <IssueText issue={issue} language={tabs[issue.tab]} />
          {current && current.id !== issue.id && <div>Показан последний рабочий вариант.</div>}
        </div>
      )}
      {[current, pending].filter(Boolean).map((frame) => (
        <div
          key={frame.id}
          className={frame === pending ? "preview-pending" : undefined}
          inert={frame === pending}
        >
          <DocumentFrame
            source={frame.source}
            title={frame === pending ? "Проверка кода" : "Предпросмотр"}
            onReady={() => {
              if (active.current === frame) setCurrent(frame);
            }}
            onError={(error) => {
              if (active.current === frame) onError({ tab: "js", id: frame.id, ...error });
            }}
          />
        </div>
      ))}
    </section>
  );
}
