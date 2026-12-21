import { htmlLanguage } from "@codemirror/lang-html";
import { decodeHTMLAttribute, escapeAttribute } from "entities";
import { scopeAttribute, scopeCSS } from "./css.js";
import { prepareScript } from "./javascript.js";
import { editsFor, localNames } from "./names.js";

function prepareHTML(html, names, events) {
  const edits = editsFor(html);
  const text = (node) => html.slice(node.from, node.to);
  const targets = new Map();
  function readAttribute(node) {
    const key = node.getChild("AttributeName");
    const token = node.getChild("AttributeValue") ?? node.getChild("UnquotedAttributeValue");
    if (!key || !token) return null;
    const raw = text(token);
    const quoted = token.name === "AttributeValue";
    const value = decodeHTMLAttribute(quoted ? raw.slice(1, -1) : raw);
    return { attribute: text(key).toLowerCase(), token, raw, quoted, value };
  }

  htmlLanguage.parser.parse(html).iterate({
    enter({ name, node, from, to }) {
      if (name === "StyleSheet" || name === "StyleText") {
        edits.add(from, to, (css) => scopeCSS(css, names));
        return false;
      }
      if (name !== "Attribute") return;
      const field = readAttribute(node);
      if (!field) return false;
      const { attribute, token, raw, quoted, value } = field;
      if (!value) return false;
      if (attribute === "id" || attribute === "class") names.declare(attribute, value);
      const handler = /^on[a-z]+$/.test(attribute) ? prepareScript(value, names, { handler: true }) : null;
      // Inline handlers must be able to call this copy's functions, even when two
      // copies declare the same name. Bind them in the script's lexical scope.
      if (handler && events) {
        const tag = node.parent;
        let target = targets.get(tag.from);
        let replacement = "";
        if (!target) {
          const field = tag
            .getChildren("Attribute")
            .map(readAttribute)
            .find((a) => a?.attribute === "id");
          target = field?.value;
          if (!target) {
            target = "p-" + crypto.randomUUID();
            if (field) edits.add(field.token.from, field.token.to, () => JSON.stringify(target));
            else replacement = 'id="' + target + '"';
          }
          targets.set(tag.from, target);
        }
        edits.add(!replacement && html[from - 1] === " " ? from - 1 : from, to, () => replacement);
        events.push(() => {
          const id = JSON.stringify(names.attribute("id", target));
          return `document.getElementById(${id}).${attribute} = function(event) {\n${handler()}\n};`;
        });
        return false;
      }
      edits.add(token.from, token.to, () => {
        const next = handler ? handler() : scopeAttribute(attribute, value, names);
        if (value === next) return raw;
        if (!quoted && !/[\s"'`=<>]/.test(next)) return escapeAttribute(next);
        if (raw.startsWith("'")) return "'" + escapeAttribute(next).replaceAll("'", "&#39;") + "'";
        return '"' + escapeAttribute(next) + '"';
      });
      return false;
    },
  });
  return edits.render;
}

// Only the new fragment participates. Never parse the host message as part of the template.
export function scopeInsertion(source, instance) {
  const names = localNames(instance);
  const events = [];
  const html = prepareHTML(source.html, names, source.js.trim() ? events : null);
  const js = prepareScript(source.js, names, { events, markup: (value) => prepareHTML(value, names) });
  return { html: html(), css: scopeCSS(source.css, names), js: js() };
}
