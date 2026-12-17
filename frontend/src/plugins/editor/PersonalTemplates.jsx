import { useState } from "react";
import { useSession } from "../../shared/hooks.js";
import { describeTemplate } from "../templates.js";
import { serializeDocument } from "../document.js";

function readTemplates(key) {
  try {
    const list = JSON.parse(localStorage.getItem(key) || "[]");
    return list.filter(
      (item) =>
        typeof item.name === "string" &&
        typeof item.id === "string" &&
        ["html", "css", "js"].every((name) => typeof item[name] === "string"),
    );
  } catch {
    return [];
  }
}

function SaveTemplate({ save, close, choose }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState("Inline");
  const [error, setError] = useState("");
  function submit(event) {
    event.preventDefault();
    try {
      const { source } = choose();
      serializeDocument(source);
      if (!name.trim()) throw new Error("Укажите название");
      if (source.html.includes("{{selection}}") !== (kind === "Modifier"))
        throw new Error("Для Modifier укажите {{selection}} в HTML. Для остальных типов уберите это поле.");
      save({ ...source, name: name.trim(), kind, id: crypto.randomUUID() });
      close();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <form className="save-template" onSubmit={submit}>
      <p>
        Сохранится весь код из трёх вкладок. Шаблон останется в этом браузере без шифрования. Уберите личные
        данные перед сохранением.
      </p>
      <input
        aria-label="Название шаблона"
        placeholder="Название шаблона"
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={40}
        required
      />
      <label className="uniform">
        Вставка
        <select value={kind} onChange={(event) => setKind(event.target.value)}>
          <option>Inline</option>
          <option>Block</option>
          <option>Modifier</option>
        </select>
      </label>
      <p>
        В HTML можно использовать <code>{"{{text}}"}</code> для текста и <code>{"{{selection}}"}</code> для
        выделения. Во всех вкладках доступны <code>{"{{id}}"}</code> и <code>{"{{color}}"}</code>.
      </p>
      {error && (
        <div role="alert" className="plugin-error">
          {error}
        </div>
      )}
      <div className="template-actions">
        <button type="button" className="btn btn-outline" onClick={close}>
          Отмена
        </button>
        <button className="btn" type="submit">
          Сохранить
        </button>
      </div>
    </form>
  );
}

export default function PersonalTemplates({ choose, select }) {
  const { user, toast } = useSession();
  const key = "diffract:templates:v1:" + user.id;
  const [items, setItems] = useState(() => readTemplates(key));
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(null);

  function write(next) {
    localStorage.setItem(key, JSON.stringify(next));
    setItems(next);
  }

  function remove(id) {
    if (removing !== id) return setRemoving(id);
    try {
      write(items.filter((item) => item.id !== id));
      setRemoving(null);
    } catch {
      toast("Не удалось удалить шаблон");
    }
  }

  return (
    <div className="personal-templates">
      {items.map((item) => (
        <div key={item.id}>
          <button type="button" onClick={() => select(describeTemplate(item))}>
            {item.name}
          </button>
          <button type="button" aria-label={"Удалить " + item.name} onClick={() => remove(item.id)}>
            {removing === item.id ? "Удалить?" : "×"}
          </button>
        </div>
      ))}
      {saving ? (
        <SaveTemplate
          save={(item) => write([item, ...items])}
          close={() => setSaving(false)}
          choose={choose}
        />
      ) : (
        <button type="button" className="save-source" onClick={() => setSaving(true)}>
          + Сохранить шаблон
        </button>
      )}
    </div>
  );
}
