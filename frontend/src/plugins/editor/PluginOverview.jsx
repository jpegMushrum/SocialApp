import { useCallback, useMemo, useState } from "react";
import { plugins } from "../../api.js";
import { useResource, useSession, useTask } from "../../shared/hooks.js";
import { pluginUrl } from "../../shared/links.js";
import { useLibraryResource } from "./library.js";
import { VersionMenu } from "./PluginDetails.jsx";
import { SourceTabs } from "./SourceEditor.jsx";
import TemplateSettings, { sample } from "./TemplateSettings.jsx";

function VersionSource({ id, version, pinned, reload }) {
  const load = useCallback((versionId) => plugins.source(id, versionId), [id]);
  const { data: source, error, reload: retry } = useResource(load, version.id);
  const [tab, setTab] = useState("html");
  const [preview, setPreview] = useState(false);
  const example = useMemo(() => source && sample(source), [source]);
  const save = useTask();
  const selected = pinned?.id === version.id;

  function pin() {
    save.run(async () => {
      await plugins.select(id, version.id);
      reload();
    });
  }

  if (error) return (
    <p className="plugin-error" role="alert">
      {error.message} <button className="library-link" onClick={retry}>Повторить</button>
    </p>
  );
  if (!source) return <p role="status">Загрузка…</p>;
  return (
    <section className="version-source">
      <div className="release-heading">
        <h2>v{version.version}{version.stable && " (stable)"}</h2>
        <span>{source.kind}</span>
        <time dateTime={version.created_at}>{new Date(version.created_at).toLocaleDateString()}</time>
      </div>
      <div className="release-code">
        <SourceTabs label="Исходники" tab={tab} onChange={setTab} />
        <pre role="tabpanel">{source[tab]}</pre>
        {source.resources.length > 0 && (
          <details>
            <summary>Ресурсы</summary>
            <pre>{source.resources.join("\n")}</pre>
          </details>
        )}
      </div>
      <div className="release-actions">
        <button className="btn btn-outline" aria-expanded={preview} onClick={() => setPreview(!preview)}>
          {preview ? "Скрыть предпросмотр" : "Предпросмотр"}
        </button>
        <button className="btn" disabled={selected || save.busy} onClick={pin}>
          {selected ? "В библиотеке" : pinned ? "Выбрать v" + version.version : "Добавить к себе"}
        </button>
      </div>
      {!selected && (
        <p className="release-warning">Пользуйтесь с осторожностью. Плагин может содержать JavaScript.</p>
      )}
      {save.error && <p role="alert" className="plugin-error">{save.error}</p>}
      {preview && <div className="plugin-sample"><TemplateSettings {...example} /></div>}
    </section>
  );
}

function Release({ plugin, reload }) {
  const { toast, navigate } = useSession();
  const [versionId, setVersionId] = useState(plugin.versions[0].id);
  const version = plugin.versions.find((item) => item.id === versionId) ?? plugin.versions[0];
  const pinned = plugin.versions.find((item) => item.id === plugin.pinned_version_id);
  const { busy, run, error } = useTask();

  function copyLink() {
    run(async () => {
      await navigator.clipboard.writeText(pluginUrl(plugin.id));
      toast("Ссылка на плагин скопирована");
    });
  }

  function like() {
    run(async () => {
      await plugins.setLiked(plugin.id, !plugin.is_liked);
      reload();
    });
  }

  return (
    <>
      <div className="release-info">
        <button
          className="view-control plugin-link"
          onClick={() => navigate("profile", { username: plugin.username, section: "plugins" })}
        >
          @{plugin.username}
        </button>
        <div className="release-actions">
          <button type="button" className="btn btn-outline" onClick={copyLink} disabled={busy}>
            Скопировать ссылку
          </button>
          <button
            type="button"
            className="btn btn-outline plugin-like"
            aria-label={plugin.is_liked ? "Убрать лайк" : "Поставить лайк"}
            aria-pressed={plugin.is_liked}
            onClick={like}
            disabled={busy}
          >
            {plugin.is_liked ? "♥" : "♡"} {plugin.like_count}
          </button>
        </div>
      </div>
      {error && <p role="alert" className="plugin-error">{error}</p>}
      {plugin.description && <p className="release-description">{plugin.description}</p>}
      <div className="release-layout">
        <aside>
          <h2>Версии</h2>
          {pinned && <p className="muted">В библиотеке v{pinned.version}</p>}
          <VersionMenu plugin={plugin} selected={version.id} select={(item) => setVersionId(item.id)} />
        </aside>
        <VersionSource key={version.id} id={plugin.id} {...{ version, pinned, reload }} />
      </div>
    </>
  );
}

export default function PluginOverview({ id, cancel }) {
  const { data, error, reload } = useLibraryResource(plugins.overview, id);
  return (
    <section className="plugin-page plugin-overview" aria-label="Страница плагина">
      <div className="plugin-page-header">
        <button className="plugin-icon" aria-label="Назад" onClick={cancel}>←</button>
        <h1>{data?.name ?? "Плагин"}</h1>
      </div>
      {error ? (
        <p role="alert" className="plugin-error">
          {error.message} <button className="library-link" onClick={reload}>Повторить</button>
        </p>
      ) : data ? (
        <Release plugin={data} reload={reload} />
      ) : <p role="status">Загрузка…</p>}
    </section>
  );
}
