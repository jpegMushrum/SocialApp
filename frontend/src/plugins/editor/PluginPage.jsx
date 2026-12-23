import { useState } from "react";
import { useSession } from "../../shared/hooks.js";
import PluginDetails from "./PluginDetails.jsx";
import PluginDraft from "./PluginDraft.jsx";
import PluginOverview from "./PluginOverview.jsx";

function PluginLookup({ cancel }) {
  const { navigate } = useSession();
  const [id, setId] = useState("");
  const [selected, setSelected] = useState(null);
  return (
    <section className="plugin-page plugin-lookup" aria-label="Добавить по ID">
      <div className="plugin-page-header">
        <button type="button" className="plugin-icon" aria-label="Вернуться к библиотеке" onClick={cancel}>
          ←
        </button>
        <h1>Добавить по ID</h1>
      </div>
      <form
        className="add-by-id"
        onSubmit={(event) => {
          event.preventDefault();
          setSelected(id.trim());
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
        <button type="submit" className="btn">
          Открыть
        </button>
      </form>
      {selected && (
        <PluginDetails key={selected} id={selected} back={cancel} edit={(data) => navigate("plugin", data)} />
      )}
    </section>
  );
}

export default function PluginPage({ lookup, viewId, ...props }) {
  if (viewId) return <PluginOverview id={viewId} cancel={props.cancel} />;
  return lookup ? <PluginLookup cancel={props.cancel} /> : <PluginDraft {...props} />;
}
