import { useEffect, useMemo, useRef, useState } from "react";
import { plugins } from "../../api.js";
import { useTask } from "../../shared/hooks.js";
import { serializeDocument } from "../document.js";
import { describeTemplate } from "../templates.js";
import SourceEditor, { SourceTabs } from "./SourceEditor.jsx";
import TemplateSettings from "./TemplateSettings.jsx";
import { versionSource } from "./library.js";

function sample(template) {
  const html = template.kind === "Modifier" ? "Пример" : "";
  return {
    template: describeTemplate({ ...template, defaults: { text: "Пример" } }),
    snapshot: { source: { html, css: "", js: "" }, range: { from: 0, to: html.length } },
  };
}

export default function PluginDraft({ plugin, source, cancel, recovery, onEditorError }) {
  const editor = useRef(null);
  const [draft] = useState(() => ({ source, library: true, range: { from: 0, to: 0 } }));
  const [name, setName] = useState(plugin?.name ?? "");
  const [description, setDescription] = useState(plugin?.description ?? "");
  const [cover, setCover] = useState(plugin?.cover ?? "");
  const [resources, setResources] = useState(() => (source.resources ?? []).join("\n"));
  const [kind, setKind] = useState(
    source.kind ?? (source.html.includes("{{selection}}") ? "Modifier" : "Inline"),
  );
  const [stable, setStable] = useState(false);
  const [tab, setTab] = useState(recovery.current?.tab ?? "html");
  const [code, setCode] = useState(source);
  const preview = useMemo(() => sample({ ...code, kind }), [code, kind]);
  const { run, busy, error } = useTask();
  const next = (plugin?.versions[0]?.version ?? 0) + 1;

  useEffect(() => {
    const input = editor.current;
    let timer;
    function update() {
      clearTimeout(timer);
      timer = setTimeout(() => setCode(input.snapshot().source), 400);
    }
    const unsubscribe = input.subscribe(update);
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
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
      cancel();
    });
  }

  return (
    <section className="plugin-page" aria-label="Редактор плагина">
      <div className="plugin-page-header">
        <button
          type="button"
          className="plugin-icon"
          aria-label="Вернуться к библиотеке"
          disabled={busy}
          onClick={cancel}
        >
          ←
        </button>
        <h1>{!plugin ? "Создать стикер" : plugin.has_draft ? "Изменить черновик" : "Новая версия"}</h1>
        <div className="plugin-page-actions">
          <button
            type="button"
            className="btn btn-outline"
            disabled={busy || !name.trim()}
            onClick={() => save(false)}
          >
            Сохранить черновик
          </button>
          <button type="button" className="btn" disabled={busy || !name.trim()} onClick={() => save(true)}>
            Выпустить v{next}
          </button>
        </div>
      </div>
      {error && (
        <div role="alert" className="plugin-error">
          {error}
        </div>
      )}
      <fieldset className="plugin-identity" disabled={busy}>
        <label>
          Название
          <input maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label>
          Вставка
          <select value={kind} onChange={(event) => setKind(event.target.value)}>
            <option>Inline</option>
            <option>Block</option>
            <option>Modifier</option>
          </select>
        </label>
        <label className="draft-stable">
          <input type="checkbox" checked={stable} onChange={(event) => setStable(event.target.checked)} />
          Stable
        </label>
      </fieldset>
      <div className="plugin-workspace">
        <div className="plugin-code" inert={busy}>
          <SourceTabs label="Код плагина" tab={tab} onChange={setTab} />
          <SourceEditor
            ref={editor}
            draft={draft}
            tab={tab}
            recovery={recovery}
            onEditorError={onEditorError}
          />
        </div>
        <div className="plugin-inspector">
          <section className="plugin-sample">
            <TemplateSettings {...preview} />
          </section>
          <fieldset className="plugin-metadata" disabled={busy}>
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
              <textarea value={resources} onChange={(event) => setResources(event.target.value)} />
            </label>
          </fieldset>
        </div>
      </div>
    </section>
  );
}
