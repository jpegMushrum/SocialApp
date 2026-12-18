import { useState } from "react";
import { plugins } from "../../api.js";
import { useSession, useTask } from "../../shared/hooks.js";
import ContextPopup from "../../shared/ContextPopup.jsx";
import PluginCard from "./PluginCard.jsx";
import { describeTemplate, templates } from "../templates.js";
import { importTemplate, localTemplates, useLibraryResource } from "./library.js";
import PluginDetails from "./PluginDetails.jsx";
import PluginDraft from "./PluginDraft.jsx";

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

function AddById({ open }) {
  const [id, setId] = useState("");
  return (
    <form
      className="library-row add-by-id"
      onSubmit={(event) => {
        event.preventDefault();
        open(id.trim());
      }}
    >
      <input
        aria-label="ID плагина"
        placeholder="ID плагина"
        required
        pattern="[0-9a-fA-F\-]{36}"
        value={id}
        onChange={(event) => setId(event.target.value)}
      />
      <button type="submit" className="library-link">
        Открыть
      </button>
    </form>
  );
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
      <p>При переносе код сохранится на сервере без шифрования. Локальная копия удалится после переноса.</p>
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
        Перенести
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
  const { user } = useSession();
  const { data = [], loading, error: loadError, reload } = useLibraryResource(plugins.list);
  const { run, busy, error, setError } = useTask();
  const [section, setSection] = useState("mine");
  const [detail, setDetail] = useState(null);
  const [menu, setMenu] = useState(null);
  const [draft, setDraft] = useState(null);
  const storageKey = "diffract:templates:v1:" + user.id;
  const items = visiblePlugins(data, section, user);

  function back() {
    setDetail(null);
    setMenu(null);
    reload();
  }

  function edit(value) {
    setMenu(null);
    setDraft(value);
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
      {draft && (
        <PluginDraft
          {...draft}
          close={(saved) => {
            setDraft(null);
            if (saved) back();
          }}
        />
      )}
      {detail ? (
        <PluginDetails key={detail} id={detail} back={back} edit={edit} />
      ) : (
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
          {section === "mine" && (
            <>
              <button type="button" className="library-link save-source" onClick={() => edit(choose())}>
                + Сохранить шаблон
              </button>
              <p>Поставьте курсор в HTML или выделите текст для эффекта.</p>
            </>
          )}
          {section === "added" && <AddById open={setDetail} />}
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
          {!loading && !loadError && section !== "mine" && !items.length && <p>Пока нет плагинов</p>}
          <fieldset disabled={busy} className="plugin-grid">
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
      )}
    </>
  );
}
