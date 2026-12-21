import { escapeText } from "./document.js";
import { scopeInsertion } from "./scope/insertion.js";

const fields = [
  { type: "String", name: "text", label: "Текст", initial: "", htmlOnly: true },
  { type: "Color", name: "color", label: "Цвет", initial: "#a5b4fc" },
  { type: "Float", name: "speed", label: "Скорость", min: 0.5, max: 3, step: 0.1, initial: 1 },
  { type: "Integer", name: "height", label: "Амплитуда", min: 1, max: 12, step: 1, initial: 4 },
  {
    type: "Enum",
    name: "align",
    label: "Выравнивание",
    options: ["left", "center", "right"],
    initial: "center",
  },
  { type: "Boolean", name: "stars", label: "Звёзды", initial: true },
];

export const templateTokens = [
  { name: "id", label: "Идентификатор вставки" },
  { name: "selection", label: "Выделенный фрагмент", htmlOnly: true },
  ...fields,
];

// Both starter and personal templates are inert data. Only the sandbox runs JavaScript.
export function describeTemplate(template) {
  const { html, css, js, defaults = {} } = template;
  const source = [html, css, js].join("\n");
  const uniforms = fields
    .filter((field) => source.includes("{{" + field.name + "}}"))
    .map((field) => ({ ...field, initial: defaults[field.name] ?? field.initial }));
  return { ...template, fields: uniforms };
}

export const templates = [
  {
    name: "Обычное сообщение",
    kind: "Inline",
    icon: "Aa",
    html: "{{text}}",
  },
  {
    name: "Волна",
    kind: "Modifier",
    icon: "∿",
    html: '<span id="{{id}}">{{selection}}</span>',
    css: "#{{id}} { color: {{color}}; display: inline-block; }",
    js: `{
  const word = document.getElementById("{{id}}");
  word.animate([
    { transform: "translateY(0)" },
    { transform: "translateY(-{{height}}px)" }
  ], { duration: 600 / {{speed}}, direction: "alternate", easing: "ease-in-out", iterations: Infinity });
}`,
  },
  {
    name: "Счётчик",
    kind: "Inline",
    icon: "+1",
    defaults: { text: "Нравится" },
    html: '<button id="{{id}}">{{text}} <b>0</b></button>',
    css: `#{{id}} {
  font: inherit; color: #141414; background: {{color}};
  padding: 4px 10px; border: 0; border-radius: 20px; cursor: pointer;
}`,
    js: `{
  const button = document.getElementById("{{id}}");
  const value = button.querySelector("b");
  button.onclick = () => { value.textContent = Number(value.textContent) + 1; };
}`,
  },
  {
    name: "Открытка",
    kind: "Block",
    icon: "◇",
    defaults: { text: "С днём рождения!", color: "#4338ca" },
    html: '<section id="{{id}}" data-stars="{{stars}}">{{text}}</section>',
    css: `#{{id}} {
  background: linear-gradient(120deg, {{color}}, #15152c);
  color: white; text-align: {{align}}; margin: 8px 0;
  padding: 22px 14px; border-radius: 14px; font-size: 19px;
}
#{{id}}[data-stars=true]::before, #{{id}}[data-stars=true]::after { content: " ✦ "; }`,
  },
].map(describeTemplate);

function expand(template, values, id, selection) {
  // Single-pass substitution keeps tokens typed by users literal. Free-form text
  // is only allowed in HTML, never interpolated into scripts or styles.
  function render(input = "", markup = false) {
    return input.replace(/\{\{(\w+)\}\}/g, (original, name) => {
      if (name === "id") return id;
      if (templateTokens.find((token) => token.name === name)?.htmlOnly) {
        if (!markup) throw new Error("Поля текста и выделения доступны только в HTML");
        return name === "selection" ? selection : escapeText(values[name]);
      }
      return Object.hasOwn(values, name) ? String(values[name]) : original;
    });
  }
  return { html: render(template.html, true), css: render(template.css), js: render(template.js) };
}

function validate(field, value) {
  switch (field.type) {
    case "String":
      return typeof value === "string" && value.trim() && value.length <= 2000;
    case "Color":
      return /^#[a-f0-9]{6}$/i.test(value);
    case "Boolean":
      return typeof value === "boolean";
    case "Enum":
      return field.options.includes(value);
    case "Integer":
    case "Float":
      return (
        Number.isFinite(value) &&
        value >= field.min &&
        value <= field.max &&
        (field.type !== "Integer" || Number.isInteger(value))
      );
    default:
      return false;
  }
}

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
  const missing = template.fields.find((field) => !validate(field, values[field.name]));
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
