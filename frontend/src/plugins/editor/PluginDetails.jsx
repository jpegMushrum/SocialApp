import { useState } from "react";
import { plugins } from "../../api.js";
import { useSession, useTask } from "../../shared/hooks.js";
import { useLibraryResource } from "./library.js";

function VersionMenu({ plugin, owner, select, toggleStable }) {
  const [all, setAll] = useState(false);
  const latest = plugin.versions[0];
  const stable = plugin.versions.find((item) => item.stable);
  if (!latest) return null;

  function choice(version, label) {
    return (
      <button
        type="button"
        className="version-choice"
        aria-label={label}
        aria-pressed={version?.id === plugin.version_id}
        disabled={!version}
        onClick={() => select(version)}
      >
        {label}
      </button>
    );
  }

  return (
    <div className="version-menu">
      {all ? (
        <>
          <button type="button" className="library-link" onClick={() => setAll(false)}>
            ← Быстрый выбор
          </button>
          {plugin.versions.map((version) => (
            <div className="library-row" key={version.id}>
              {choice(version, "v" + version.version + (version.stable ? " (stable)" : ""))}
              {owner && (
                <label className="version-stable">
                  <input
                    type="checkbox"
                    checked={version.stable}
                    onChange={() => toggleStable(version)}
                    aria-label={"Stable v" + version.version}
                  />
                  stable
                </label>
              )}
            </div>
          ))}
        </>
      ) : (
        <>
          {choice(latest, "Latest (v" + latest.version + ")")}
          {choice(stable, stable ? "Stable (v" + stable.version + ")" : "Stable")}
          <button type="button" className="library-link" onClick={() => setAll(true)}>
            Показать все опции →
          </button>
        </>
      )}
    </div>
  );
}

function ConfirmAction({ label, confirm, perform }) {
  const [asking, setAsking] = useState(false);
  return asking ? (
    <div className="library-confirm">
      <span>{confirm}</span>
      <button type="button" onClick={() => setAsking(false)}>
        Отмена
      </button>
      <button
        type="button"
        onClick={() => {
          setAsking(false);
          perform();
        }}
      >
        Подтвердить
      </button>
    </div>
  ) : (
    <button type="button" className="library-link" onClick={() => setAsking(true)}>
      {label}
    </button>
  );
}

export default function PluginDetails({ id, back, edit, activate }) {
  const { user, toast } = useSession();
  const { data: plugin, error: loadError, reload } = useLibraryResource(plugins.get, id);
  const { busy, run, error } = useTask();
  const [candidate, setCandidate] = useState(null);
  const owner = plugin?.author_id === user.id;

  function change(action, done = reload) {
    run(async () => {
      await action();
      done();
    });
  }

  function pin(version) {
    change(() => plugins.select(id, version.id), back);
  }

  function select(version) {
    if (owner || plugin.version_id === version.id) return pin(version);
    run(async () => {
      const source = await plugins.source(id, version.id);
      setCandidate({ version, source });
    });
  }

  function editLatest() {
    run(async () => {
      const source = plugin.draft ?? (await plugins.source(id, plugin.versions[0].id));
      edit({ plugin, source });
    });
  }

  return (
    <section className="plugin-details">
      {!activate && (
        <button type="button" className="library-link" onClick={back}>
          ← Библиотека
        </button>
      )}
      {(loadError || error) && (
        <div role="alert" className="plugin-error">
          {loadError?.message || error}
        </div>
      )}
      {!plugin && !loadError && <p role="status">Загрузка…</p>}
      {plugin && !loadError && (
        <fieldset disabled={busy}>
          <h4>{plugin.name}</h4>
          <small>
            @{plugin.username}
            {plugin.version && ", выбрана v" + plugin.version}
          </small>
          {plugin.description && <p>{plugin.description}</p>}
          {candidate ? (
            <>
              <p>
                Пользуйтесь с осторожностью. Плагин v{candidate.version.version} может содержать JavaScript.
              </p>
              {["html", "css", "js"].map(
                (key) =>
                  candidate.source[key] && (
                    <details key={key}>
                      <summary>{key.toUpperCase()}</summary>
                      <pre>{candidate.source[key]}</pre>
                    </details>
                  ),
              )}
              <div className="template-actions">
                <button type="button" className="btn btn-outline" onClick={() => setCandidate(null)}>
                  Отмена
                </button>
                <button type="button" className="btn" onClick={() => pin(candidate.version)}>
                  {plugin.version_id ? "Выбрать" : "Добавить к себе"}
                </button>
              </div>
            </>
          ) : (
            <>
              {activate && plugin.version_id && (
                <div className="library-tools">
                  <button type="button" className="library-link" onClick={() => activate(plugin)}>
                    Настроить вставку
                  </button>
                  <button
                    type="button"
                    className="library-link"
                    onClick={() => change(() => plugins.favorite(id, !plugin.is_favorite), back)}
                  >
                    {plugin.is_favorite ? "Убрать из избранного" : "В избранное"}
                  </button>
                </div>
              )}
              {owner || plugin.published ? (
                <VersionMenu
                  plugin={plugin}
                  owner={owner}
                  select={select}
                  toggleStable={(v) => change(() => plugins.stable(id, v.id, !v.stable))}
                />
              ) : (
                <p>
                  {plugin.deleted ? "Плагин удалён." : "Плагин снят с публикации."} Доступна выбранная версия.
                </p>
              )}
              {owner && (
                <div className="library-tools">
                  <button type="button" className="library-link" onClick={editLatest}>
                    {plugin.has_draft ? "Изменить черновик" : "Новая версия"}
                  </button>
                  {plugin.published ? (
                    <>
                      <button
                        type="button"
                        className="library-link"
                        onClick={() =>
                          run(async () => {
                            await navigator.clipboard.writeText(id);
                            toast("ID плагина скопирован");
                          })
                        }
                      >
                        Скопировать ID
                      </button>
                      <ConfirmAction
                        label="Снять с публикации"
                        confirm="Закрыть доступ для новых пользователей?"
                        perform={() => change(() => plugins.publish(id, false))}
                      />
                    </>
                  ) : (
                    plugin.versions.length > 0 && (
                      <ConfirmAction
                        label="Выложить плагин"
                        confirm="Открыть исходники всех выпущенных версий по ID?"
                        perform={() => change(() => plugins.publish(id, true))}
                      />
                    )
                  )}
                </div>
              )}
              <div className="library-tools">
                {plugin.version_id && (
                  <ConfirmAction
                    label="Убрать из библиотеки"
                    confirm="Убрать выбранную версию из библиотеки?"
                    perform={() => change(() => plugins.remove(id), back)}
                  />
                )}
                {owner && (
                  <ConfirmAction
                    label="Удалить плагин"
                    confirm="Удалить плагин и его черновик? Это действие нельзя отменить."
                    perform={() => change(() => plugins.delete(id), back)}
                  />
                )}
              </div>
            </>
          )}
        </fieldset>
      )}
    </section>
  );
}
