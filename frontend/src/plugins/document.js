export const MAX_BYTES = 64 * 1024;
const VERSION = 1;
export const emptySource = { html: "", css: "", js: "" };

export function escapeText(text) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("\n", "<br>");
}

// Never load user markup into the host DOM, even to produce the chat list.
export function summary(html) {
  return (
    html
      .replace(/<[^<>]*>/g, " ")
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&quot;", '"')
      .replaceAll("&#39;", "'")
      .replaceAll("&amp;", "&")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 180) || "Интерактивное сообщение"
  );
}

export function serializeDocument({ html, css, js }) {
  if (!html.trim() && !js.trim()) throw new Error("Добавьте HTML или JavaScript");
  const content = JSON.stringify({ version: VERSION, html, css, js, preview: summary(html) });
  if (new TextEncoder().encode(content).length > MAX_BYTES) throw new Error("Лимит сообщения — 64 КБ");
  return content;
}

export function readDocument(content) {
  if (typeof content !== "string" || content.length > MAX_BYTES) return null;
  try {
    const doc = JSON.parse(content);
    if (
      doc?.version !== VERSION ||
      !["html", "css", "js", "preview"].every((k) => typeof doc[k] === "string")
    )
      return null;
    if (new TextEncoder().encode(content).length > MAX_BYTES) return null;
    return { html: doc.html, css: doc.css, js: doc.js, preview: doc.preview.slice(0, 180) };
  } catch {
    return null;
  }
}
