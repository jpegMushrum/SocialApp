import { useEffect, useRef, useState } from "react";
import { plugins } from "../../api.js";
import { useTask } from "../../shared/hooks.js";
import { serializeDocument } from "../document.js";
import { describeTemplate } from "../templates.js";
import SourceEditor, { tabs } from "./SourceEditor.jsx";
import TemplateSettings from "./TemplateSettings.jsx";
import { versionSource } from "./library.js";

function sample(template) {
  const html = template.kind === "Modifier" ? "Пример" : "";
  return {
    template: describeTemplate({ ...template, defaults: { text: "Пример" } }),
    snapshot: { source: { html, css: "", js: "" }, range: { from: 0, to: html.length } },
  };
}

export default function PluginDraft({ plugin, source, close }) {
  const dialog = useRef(null);
  const editor = useRef(null);
  const recovery = useRef(null);
  const [draft] = useState(() => ({ source, library: true, range: { from: 0, to: 0 } }));
  const [name, setName] = useState(plugin?.name ?? "");
  const [description, setDescription] = useState(plugin?.description ?? "");
  const [cover, setCover] = useState(plugin?.cover ?? "");
  const [resources, setResources] = useState(() => (source.resources ?? []).join("\n"));
  const [kind, setKind] = useState(
    source.kind ?? (source.html.includes("{{selection}}") ? "Modifier" : "Inline"),
  );
  const [stable, setStable] = useState(false);
  const [tab, setTab] = useState("html");
  const [preview, setPreview] = useState(null);
  const { run, busy, error, setError } = useTask();
  const next = (plugin?.versions[0]?.version ?? 0) + 1;

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  function snapshot() {
    const links = resources
      .split("\n")
      .map((link) => link.trim())
      .filter(Boolean);
    return versionSource({ ...editor.current.snapshot().source, kind, resources: links });
  }

  function save(release) {
    run(async () => {
      const current = snapshot();
      if (release) serializeDocument(current);
      await plugins.save(plugin?.id, {
        name: name.trim(),
        description,
        cover,
        source: current,
        revision: plugin?.revision,
        release,
        stable,
      });
      close(true);
    });
  }

  return (
    <dialog
      className="plugin-draft"
      aria-label="Редактор плагина"
      ref={dialog}
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close(false);
      }}
    >
      <div className="plugin-heading">
        <h3>{plugin ? plugin.name : "Сохранить шаблон"}</h3>
        <button
          type="button"
          className="plugin-icon"
          aria-label="Закрыть черновик"
          onClick={() => close(false)}
          disabled={busy}
        >
          ×
        </button>
      </div>
      <p>Код сохранится на сервере без шифрования. Уберите личные данные перед сохранением.</p>
      <fieldset disabled={busy}>
        <div className="draft-fields">
          <label>
            Название шаблона
            <input maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label>
            Вставка
            <select
              value={kind}
              onChange={(event) => {
                setKind(event.target.value);
                setPreview(null);
              }}
            >
              <option>Inline</option>
              <option>Block</option>
              <option>Modifier</option>
            </select>
          </label>
        </div>
        <details>
          <summary>Описание, обложка и ресурсы</summary>
          <label>
            Описание
            <textarea
              maxLength={2000}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <label>
            Ссылка на обложку
            <input maxLength={2048} value={cover} onChange={(event) => setCover(event.target.value)} />
          </label>
          <label>
            Ссылки на ресурсы
            <textarea
              placeholder="По одной ссылке в строке"
              value={resources}
              onChange={(event) => setResources(event.target.value)}
            />
          </label>
        </details>
        <div className="source-tabs" role="tablist" aria-label="Код плагина">
          {Object.entries(tabs).map(([key, title]) => (
            <button
              type="button"
              role="tab"
              key={key}
              aria-selected={!preview && tab === key}
              onClick={() => {
                setPreview(null);
                setTab(key);
              }}
            >
              {title}
            </button>
          ))}
          <button
            type="button"
            role="tab"
            aria-selected={!!preview}
            onClick={() => setPreview(sample(snapshot()))}
          >
            Проверить
          </button>
        </div>
        <div hidden={!!preview} inert={busy}>
          <SourceEditor ref={editor} draft={draft} tab={tab} recovery={recovery} onEditorError={setError} />
          <p>
            Для текста используйте <code>{"{{text}}"}</code>, для выделения в Modifier —{" "}
            <code>{"{{selection}}"}</code>.
          </p>
        </div>
        {preview && <TemplateSettings {...preview} />}
        <label className="draft-stable">
          <input type="checkbox" checked={stable} onChange={(event) => setStable(event.target.checked)} />
          Отметить v{next} как stable при выпуске
        </label>
        {error && (
          <div role="alert" className="plugin-error">
            {String(error)}
          </div>
        )}
        {!plugin && <p>«Сохранить» создаст v1. Выложить плагин можно отдельно.</p>}
        {plugin?.published && <p>Новая версия будет доступна всем после выпуска.</p>}
        <div className="template-actions">
          <button
            type="button"
            className="btn btn-outline"
            disabled={!name.trim()}
            onClick={() => save(false)}
          >
            Сохранить черновик
          </button>
          <button type="button" className="btn" disabled={!name.trim()} onClick={() => save(true)}>
            {plugin ? "Выпустить v" + next : "Сохранить"}
          </button>
        </div>
      </fieldset>
    </dialog>
  );
}
