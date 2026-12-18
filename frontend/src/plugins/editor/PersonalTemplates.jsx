import { useState } from "react";
import { plugins } from "../../api.js";
import { useSession, useTask } from "../../shared/hooks.js";
import ContextPopup from "../../shared/ContextPopup.jsx";
import PluginCard from "./PluginCard.jsx";
import { describeTemplate, templates } from "../templates.js";
import { importTemplate, localTemplates, useLibraryResource } from "./library.js";
import PluginDetails from "./PluginDetails.jsx";

const filters = [
  ["mine", "Мои"],
  ["added", "Добавленные"],
  ["favorite", "Избранные", "★"],
  ["recent", "Недавние", "◷"],
];

function visiblePlugins(list, section, user) {
  switch (section) {
    case "mine":
      return list.filter((item) => item.author_id === user.id);
    case "added":
      return list.filter((item) => item.author_id !== user.id);
    case "favorite":
      return list.filter((item) => item.is_favorite);
    case "recent":
      return list
        .filter((item) => item.last_used_at)
        .sort((a, b) => Date.parse(b.last_used_at) - Date.parse(a.last_used_at));
  }
}

function BrowserCards({ storageKey, renderCard }) {
  let items;
  try {
    items = localTemplates(storageKey);
  } catch {
    return <p role="alert">Не удалось прочитать локальные шаблоны. Данные сохранены в браузере.</p>;
  }
  return items.map((item, index) => {
    if (!item || !["id", "name", "html", "css", "js", "kind"].every((key) => typeof item[key] === "string")) {
      return <p key={index}>Не удалось прочитать шаблон. Он остался в браузере.</p>;
    }
    return renderCard(item, "local");
  });
}

function LocalActions({ item, storageKey, done }) {
  const { busy, run, error } = useTask();
  return (
    <div className="import-templates">
      <button
        type="button"
        className="library-link"
        disabled={busy}
        onClick={() =>
          run(async () => {
            await importTemplate(storageKey, item);
            done();
          })
        }
      >
        Перенести и выпустить v1
      </button>
      {error && (
        <div role="alert" className="plugin-error">
          {error}
        </div>
      )}
    </div>
  );
}

export default function PersonalTemplates({ choose, select }) {
  const { user, navigate } = useSession();
  const { data = [], error: loadError, reload } = useLibraryResource(plugins.list);
  const { run, busy, error, setError } = useTask();
  const [section, setSection] = useState("mine");
  const [menu, setMenu] = useState(null);
  const storageKey = "diffract:templates:v1:" + user.id;
  const items = visiblePlugins(data, section, user);

  function back() {
    setMenu(null);
    reload();
  }

  function edit(value) {
    setMenu(null);
    navigate("plugin", value);
  }

  function open(item, origin) {
    setMenu(null);
    if (origin === "starter") return select(item);
    if (origin === "local") return select(describeTemplate(item));
    const snapshot = choose();
    run(async () => {
      const source = await plugins.source(item.id, item.version_id);
      select(describeTemplate({ ...item, ...source }), snapshot);
    });
  }

  function card(item, origin) {
    return (
      <PluginCard
        key={origin + "-" + (item.id ?? item.name)}
        item={item}
        open={origin !== "server" || item.version_id ? () => open(item, origin) : null}
        showMenu={(point) => setMenu({ point, item, origin })}
      />
    );
  }

  return (
    <>
      <div className="library-filters" role="group" aria-label="Разделы библиотеки">
        {filters.map(([key, title, icon]) => (
          <button
            type="button"
            key={key}
            aria-pressed={section === key}
            aria-label={title}
            title={title}
            onClick={() => {
              setSection(key);
              setError("");
            }}
          >
            {icon || title}
          </button>
        ))}
      </div>
      {loadError && (
        <p role="alert">
          Не удалось загрузить библиотеку.{" "}
          <button type="button" className="library-link" onClick={reload}>
            Повторить
          </button>
        </p>
      )}
      {error && (
        <div role="alert" className="plugin-error">
          {error}
        </div>
      )}
      <fieldset disabled={busy} className="plugin-grid">
        {(section === "mine" || section === "added") && (
          <button
            type="button"
            className="plugin-card plugin-create"
            onClick={() => edit(section === "mine" ? { source: choose().source } : { lookup: true })}
          >
            <span aria-hidden="true">+</span>
            <strong>{section === "mine" ? "Создать стикер" : "Добавить по ID"}</strong>
          </button>
        )}
        {items.map((item) => card(item, "server"))}
        {section === "mine" && (
          <>
            <BrowserCards storageKey={storageKey} renderCard={card} />
            {templates.map((item) => card(item, "starter"))}
          </>
        )}
      </fieldset>
      {menu && (
        <ContextPopup
          point={menu.point}
          close={() => setMenu(null)}
          className="plugin-popup"
          role="dialog"
          aria-label={"Действия с плагином " + menu.item.name}
        >
          {menu.origin === "server" ? (
            <PluginDetails
              key={menu.item.id}
              id={menu.item.id}
              back={back}
              edit={edit}
              activate={(item) => open(item, "server")}
            />
          ) : (
            <>
              <h4>{menu.item.name}</h4>
              <button type="button" className="library-link" onClick={() => open(menu.item, menu.origin)}>
                Настроить вставку
              </button>
              {menu.origin === "local" && (
                <LocalActions item={menu.item} storageKey={storageKey} done={back} />
              )}
            </>
          )}
        </ContextPopup>
      )}
    </>
  );
}
