import { htmlLanguage } from "@codemirror/lang-html";
import { emptySource, escapeText, serializeDocument } from "../document.js";
import { applyTemplate, describeTemplate, standardText } from "../templates.js";
import { sampleIssue, tabs } from "./SourceEditor.jsx";

const start = { from: 0, to: 0 };

function quickSource(plugin, text) {
  if (!text) return emptySource;
  const template = describeTemplate(plugin ?? standardText);
  const [field] = template.fields;
  if (template.fields.length !== 1 || field.type !== "String" || template.kind === "Modifier")
    throw new Error("Плагин не поддерживает быстрый ввод");
  return applyTemplate(emptySource, start, template, { [field.name]: text }).source;
}

export function prepareQuickInput(plugin, text, range) {
  const source = quickSource(plugin, text);
  if (range) return { source, range: quickRange(source.html, text, range) };
  const content = serializeDocument(source);
  const issue = sampleIssue(source);
  if (issue) throw new Error(`${tabs[issue.tab]} (${issue.line}, ${issue.column}) — ${issue.message}`);
  return content;
}

// A template can use the string in JS or CSS only. Never select a match in a tag or attribute.
function quickRange(html, text, range) {
  const escaped = escapeText(text);
  if (html === escaped) return range;
  let at = html.indexOf(escaped);
  if (at >= 0) {
    const tree = htmlLanguage.parser.parse(html);
    while (at >= 0) {
      if (["Text", "EntityReference", "CharacterReference"].includes(tree.resolve(at, 1).name)) {
        return { from: at + range.from, to: at + range.to };
      }
      at = html.indexOf(escaped, at + 1);
    }
  }
  return { from: html.length, to: html.length };
}
