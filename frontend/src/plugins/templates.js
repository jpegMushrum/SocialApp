import { expand } from "./expand.js";
import { scopeInsertion } from "./scope/insertion.js";
import { readFields, referenceIssue, schemaError, validValue } from "./uniforms.js";

export function describeTemplate(template) {
  const fields = readFields(template);
  const error = schemaError(fields);
  if (error) throw new Error(error);
  return { ...template, fields };
}

export const standardText = {
  name: "Стандартный текст",
  kind: "Inline",
  icon: "Aa",
  html: "{{text}}",
};

export const templates = [
  standardText,
  {
    name: "Волна",
    kind: "Modifier",
    icon: "∿",
    html: '<span id="word">{{selection}}</span>',
    css: "#word { color: {{color}}; display: inline-block; }",
    js: `const word = plugin.getElementById("word");
word.animate([
  { transform: "translateY(0)" },
  { transform: "translateY(-{{height}}px)" }
], { duration: 600 / {{speed}}, direction: "alternate", easing: "ease-in-out", iterations: Infinity });`,
  },
  {
    name: "Счётчик",
    kind: "Inline",
    icon: "+1",
    defaults: { text: "Нравится" },
    html: '<button id="counter">{{text}} <b class="value">0</b></button>',
    css: `#counter {
  font: inherit; color: #141414; background: {{color}};
  padding: 4px 10px; border: 0; border-radius: 20px; cursor: pointer;
}`,
    js: `const button = plugin.getElementById("counter");
const value = plugin.querySelector("#counter .value");
button.onclick = () => { value.textContent = Number(value.textContent) + 1; };`,
  },
  {
    name: "Открытка",
    kind: "Block",
    icon: "◇",
    defaults: { text: "С днём рождения!", color: "#4338ca" },
    html: '<section class="card" data-stars="{{stars}}">{{text}}</section>',
    css: `.card {
  background: linear-gradient(120deg, {{color}}, #15152c);
  color: white; text-align: {{align}}; margin: 8px 0;
  padding: 22px 14px; border-radius: 14px; font-size: 19px;
}
.card[data-stars=true]::before, .card[data-stars=true]::after { content: " ✦ "; }`,
  },
].map(describeTemplate);

export function insertionId(source) {
  let id;
  do {
    id = "p-" + crypto.randomUUID().slice(0, 8);
  } while (source.html.includes(id) || source.css.includes(id) || source.js.includes(id));
  return id;
}

export function applyTemplate(source, range, template, values, id = insertionId(source)) {
  const { from, to } = range;
  const selected = source.html.slice(from, to);
  if (template.kind === "Modifier" && !selected.trim()) throw new Error("Выделите фрагмент на вкладке HTML");
  const issue = referenceIssue(template, template.fields);
  if (issue) throw new Error(issue.message);
  const missing = template.fields.find((field) => !validValue(field, values[field.name]));
  if (missing) throw new Error("Проверьте поле «" + missing.label + "»");
  // A modifier owns its wrapper, never the existing nodes inside the selection.
  const slot = selected ? crypto.randomUUID() : "";
  const insert = scopeInsertion(expand(template, values, id, slot), id);
  if (slot) insert.html = insert.html.replaceAll(slot, () => selected);
  const end = template.kind === "Modifier" ? to : from;
  const append = (current, added) => (added ? [current, added].filter(Boolean).join("\n\n") : current);
  return {
    source: {
      html: source.html.slice(0, from) + insert.html + source.html.slice(end),
      css: append(source.css, insert.css),
      js: append(source.js, insert.js),
    },
    cursor: from + insert.html.length,
  };
}
