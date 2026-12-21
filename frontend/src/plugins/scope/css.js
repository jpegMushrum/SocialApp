import { cssLanguage } from "@codemirror/lang-css";
import { editsFor } from "./names.js";

function unescapeIdentifier(token) {
  return token.replace(/\\(?:([0-9a-f]{1,6})\s?|(.))/gi, (_, hex, char) => {
    if (!hex) return char;
    const point = parseInt(hex, 16);
    return point && point <= 0x10ffff ? String.fromCodePoint(point) : "\uFFFD";
  });
}

// Preserve the author's CSS escapes. Only the generated prefix needs to be inserted.
function rename(names, attribute, token) {
  const decoded = unescapeIdentifier(token);
  const next = names.attribute(attribute, decoded);
  return next === decoded ? token : next.slice(0, -decoded.length) + token;
}

export function scopeCSS(css, names) {
  if (!css) return css;
  const edits = editsFor(css);
  const text = (node) => css.slice(node.from, node.to);
  cssLanguage.parser.parse(css).iterate({
    enter({ name, node, from, to }) {
      if (name === "IdName") {
        edits.add(from + 1, to, (token) => rename(names, "id", token));
      } else if (name === "ClassName") {
        edits.add(from, to, (token) => rename(names, "class", token));
      } else if (name === "AttributeSelector") {
        const attr = node.getChild("AttributeName");
        const op = node.getChild("MatchOp");
        const value = node.getChild("StringLiteral") ?? node.getChild("ValueName");
        if (!attr || !op || !value || !["=", "~="].includes(text(op))) return;
        const quote = value.name === "StringLiteral" ? 1 : 0;
        edits.add(value.from + quote, value.to - quote, (raw) =>
          names.attribute(text(attr).toLowerCase(), raw),
        );
      } else if (name === "CallLiteral") {
        const tag = node.getChild("CallTag");
        const arg = node.getChild("StringLiteral") ?? node.getChild("ParenthesizedContent");
        if (!tag || text(tag).toLowerCase() !== "url" || !arg) return;
        edits.add(arg.from, arg.to, (raw) =>
          raw.replace(
            /^(\s*["']?#)([^"'\s]+)(["']?\s*)$/,
            (_, start, id, end) => start + rename(names, "id", id) + end,
          ),
        );
      }
    },
  });
  return edits.render();
}

export function scopeSelector(selector, names) {
  return scopeCSS(selector + "{}", names).slice(0, -2);
}

const presentation = new Set([
  "fill",
  "stroke",
  "clip-path",
  "mask",
  "filter",
  "marker-start",
  "marker-mid",
  "marker-end",
  "cursor",
]);

export function scopeAttribute(attribute, value, names) {
  if (attribute === "style") return scopeCSS("x{" + value + "}", names).slice(2, -1);
  if (presentation.has(attribute)) {
    return scopeCSS("x{a:" + value + "}", names).slice(4, -1);
  }
  return names.attribute(attribute, value);
}
