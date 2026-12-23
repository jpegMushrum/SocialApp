const id = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
const route = new RegExp(`^#/plugins/(${id})$`, "i");
const prefix = location.origin + "/#/plugins/";
const link = new RegExp(`(${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${id})(?![\\w-])`, "i");

export const pluginUrl = (pluginId) => prefix + pluginId;
export const linkedPlugin = () => route.exec(location.hash)?.[1];
export const splitPluginLinks = (text) => text.split(link);

export function clearPluginLink() {
  if (linkedPlugin()) history.replaceState(null, "", location.pathname + location.search);
}
