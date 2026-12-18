import { useState } from "react";
import PersonalTemplates from "./PersonalTemplates.jsx";
import TemplateSettings from "./TemplateSettings.jsx";

export default function Library({ choose, apply, close }) {
  const [selection, setSelection] = useState(null);
  const select = (template, snapshot = choose()) => setSelection({ template, snapshot });
  return (
    <aside className="plugin-library" aria-label="Плагины">
      <div className="plugin-heading">
        <h3>{selection?.template.name || "Плагины"}</h3>
        <button type="button" className="plugin-icon" aria-label="Закрыть плагины" onClick={close}>
          ×
        </button>
      </div>
      {selection ? (
        <TemplateSettings {...selection} apply={apply} back={() => setSelection(null)} />
      ) : (
        <PersonalTemplates choose={choose} select={select} />
      )}
    </aside>
  );
}
