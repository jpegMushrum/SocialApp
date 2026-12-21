import { useEffect, useMemo, useRef, useState } from "react";
import { plugins } from "../../api.js";
import { useTask } from "../../shared/hooks.js";
import { serializeDocument } from "../document.js";
import { readFields, referenceIssue, schemaError } from "../uniforms.js";
import UniformEditor from "./UniformEditor.jsx";
import SourceEditor, { SourceTabs } from "./SourceEditor.jsx";
import TemplateSettings, { prepareTemplate } from "./TemplateSettings.jsx";
import { versionSource } from "./library.js";

function sample(source, kind, fields) {
  const html = kind === "Modifier" ? "Пример" : "";
  const problem = schemaError(fields);
  return {
    template: { ...source, kind, fields: problem ? [] : fields },
    snapshot: { source: { html, css: "", js: "" }, range: { from: 0, to: html.length } },
    issue: problem ? { message: problem } : referenceIssue(source, fields),
  };
}

function checkRelease(source) {
  serializeDocument(source);
  const { error } = prepareTemplate(sample(source, source.kind, source.uniforms));
  if (error) throw new Error(error.message);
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
  const [editingFields, setEditingFields] = useState(false);
  const [custom, setCustom] = useState(() => {
    if (recovery.current?.uniforms) return recovery.current.uniforms;
    if (!plugin) return null;
    if (plugin.has_draft && source.uniforms?.length === 0) return [];
    return readFields(source);
  });
  const fields = useMemo(() => custom ?? readFields(code), [custom, code]);
  const preview = useMemo(() => sample(code, kind, fields), [code, kind, fields]);
  const { run, busy, error } = useTask();
  const next = (plugin?.versions[0]?.version ?? 0) + 1;

  useEffect(() => {
    const input = editor.current;
    let timer;
    function update() {
      clearTimeout(timer);
      timer = setTimeout(() => setCode(input.snapshot().source), 400);
    }
    setCode(input.snapshot().source);
    const unsubscribe = input.subscribe(update);
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    editor.current.markIssue(preview.issue);
  }, [preview]);

  function changeFields(next) {
    recovery.current.uniforms = next;
    setCustom(next);
  }

  function showFields() {
    setCode(editor.current.snapshot().source);
    setEditingFields(true);
  }

  function showCode(name) {
    setEditingFields(false);
    setTab(name);
    if (tab === name) requestAnimationFrame(() => editor.current?.focus());
  }

  function snapshot() {
    const links = resources
      .split("\n")
      .map((link) => link.trim())
      .filter(Boolean);
    return versionSource({ ...editor.current.snapshot().source, kind, resources: links, uniforms: custom });
  }

  function save(release) {
    run(async () => {
      const current = snapshot();
      if (release) checkRelease(current);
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
            disabled={busy || !name.trim() || !!schemaError(fields)}
            onClick={() => save(false)}
          >
            Сохранить черновик
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy || !name.trim() || !!preview.issue}
            onClick={() => save(true)}
          >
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
          <SourceTabs label="Код плагина" tab={editingFields ? "uniforms" : tab} onChange={showCode}>
            <button type="button" role="tab" aria-selected={editingFields} onClick={showFields}>
              Uniforms
            </button>
          </SourceTabs>
          {editingFields && (
            <UniformEditor
              fields={fields}
              change={changeFields}
              rename={(previous, next) => {
                editor.current.renameUniform(previous, next);
                setCode(editor.current.snapshot().source);
              }}
            />
          )}
          <div hidden={editingFields}>
            <SourceEditor
              fields={preview.template.fields}
              ref={editor}
              draft={draft}
              tab={tab}
              recovery={recovery}
              onEditorError={onEditorError}
            />
          </div>
        </div>
        <div className="plugin-inspector">
          <section className="plugin-sample">
            <TemplateSettings key={JSON.stringify(fields)} {...preview} />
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
