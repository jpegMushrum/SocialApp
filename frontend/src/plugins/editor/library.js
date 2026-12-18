import { useEffect } from "react";
import { plugins } from "../../api.js";
import { useResource, useSession } from "../../shared/hooks.js";
import { describeTemplate } from "../templates.js";

export function useLibraryResource(load, key) {
  const { chat } = useSession();
  const resource = useResource(load, key);
  const { reload } = resource;
  useEffect(() => {
    const unsubscribe = chat.client?.subscribe(({ type }) => {
      if (type === "plugin_library_changed" || type === "reconnected") reload();
    });
    window.addEventListener("focus", reload);
    return () => {
      unsubscribe?.();
      window.removeEventListener("focus", reload);
    };
  }, [chat.client, reload]);
  return resource;
}

export function versionSource({ html, css, js, kind, resources = [] }) {
  const { fields } = describeTemplate({ html, css, js });
  return { html, css, js, kind, uniforms: fields, resources };
}

export function localTemplates(key) {
  const list = JSON.parse(localStorage.getItem(key) || "[]");
  if (!Array.isArray(list)) throw new Error("Не удалось прочитать локальные шаблоны");
  return list;
}

export async function importTemplate(key, item) {
  await plugins.save(null, {
    name: item.name,
    import_id: item.id,
    release: true,
    source: versionSource(item),
  });
  // Re-read after the request so another tab's changes are never discarded.
  const remaining = localTemplates(key).filter((other) => JSON.stringify(other) !== JSON.stringify(item));
  if (remaining.length) localStorage.setItem(key, JSON.stringify(remaining));
  else localStorage.removeItem(key);
}
