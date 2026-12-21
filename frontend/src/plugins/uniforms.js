export const starterFields = [
  { type: "String", name: "text", label: "Текст", initial: "" },
  { type: "Color", name: "color", label: "Цвет", initial: "#a5b4fc" },
  {
    type: "Float",
    name: "speed",
    label: "Скорость",
    control: "range",
    min: 0.5,
    max: 3,
    step: 0.1,
    initial: 1,
  },
  {
    type: "Integer",
    name: "height",
    label: "Амплитуда",
    control: "range",
    min: 1,
    max: 12,
    step: 1,
    initial: 4,
  },
  {
    type: "Enum",
    name: "align",
    label: "Выравнивание",
    options: ["left", "center", "right"].map((value) => ({ label: value, value })),
    initial: "center",
  },
  { type: "Boolean", name: "stars", label: "Звёзды", initial: true },
];

export const serviceTokens = [
  { name: "id", label: "Идентификатор вставки" },
  { name: "selection", label: "Выделенный фрагмент", htmlOnly: true },
];

export const uniformTypes = ["String", "Color", "Float", "Integer", "Boolean", "Enum"];
export const tokenPattern = /\{\{(\w+)\}\}/g;
export const isNumeric = (type) => type === "Integer" || type === "Float";
export const maxUniforms = 64;

export function createUniform(type = "String") {
  const base = { type, name: "", label: "" };
  if (isNumeric(type)) return { ...base, control: "number", initial: 0 };
  if (type === "Enum") return { ...base, options: [{ label: "", value: "" }], initial: "" };
  if (type === "Boolean") return { ...base, initial: false };
  return { ...base, initial: type === "Color" ? "#a5b4fc" : "" };
}

// Old versions used an array of strings for Enum and implicit range controls.
export function readFields({ html, css, js, uniforms, defaults = {} }) {
  if (!uniforms?.length) {
    const source = [html, css, js].join("\n");
    return starterFields
      .filter(({ name }) => source.includes("{{" + name + "}}"))
      .map((field) => ({ ...field, initial: defaults[field.name] ?? field.initial }));
  }
  return uniforms.map((field) => {
    const { type, name, label, initial } = field;
    const base = { type, name, label, initial };
    if (isNumeric(type)) {
      const { control = field.min == null ? "number" : "range", min, max, step } = field;
      return control === "range" ? { ...base, control, min, max, step } : { ...base, control };
    }
    if (type === "Enum") {
      const options = Array.isArray(field.options)
        ? field.options.map((option) =>
            typeof option === "string" ? { label: option, value: option } : option,
          )
        : [];
      return { ...base, options };
    }
    return base;
  });
}

export function nameError(name, fields, index) {
  if (typeof name !== "string" || !/^[a-zA-Z_]\w*$/.test(name))
    return "Имя должно начинаться с латинской буквы или _ и может содержать цифры.";
  if (serviceTokens.some((token) => token.name === name)) return "Имя «" + name + "» зарезервировано.";
  if (fields.some((field, i) => i !== index && field.name === name))
    return "Имя «" + name + "» уже используется.";
  return null;
}

function validNumber(type, value) {
  return type === "Integer" ? Number.isSafeInteger(value) : Number.isFinite(value);
}

export function validValue(field, value) {
  switch (field.type) {
    case "String":
      return typeof value === "string" && value.length <= 2000;
    case "Color":
      return typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value);
    case "Boolean":
      return typeof value === "boolean";
    case "Enum":
      return field.options.some((option) => option.value === value);
    case "Integer":
    case "Float": {
      if (!validNumber(field.type, value)) return false;
      if (field.control === "number") return true;
      if (value < field.min || value > field.max) return false;
      const steps = (value - field.min) / field.step;
      return Math.abs(steps - Math.round(steps)) < 1e-8;
    }
    default:
      return false;
  }
}

const filled = (value) => typeof value === "string" && !!value.trim();

export function fieldError(field, index, fields) {
  const { type, name, label, initial, control, min, max, step, options } = field;
  const error = nameError(name, fields, index);
  if (error) return error;
  if (!filled(label)) return "Укажите подпись поля.";
  if (!uniformTypes.includes(type)) return "Неизвестный тип параметра.";
  if (isNumeric(type) && control !== "number") {
    if (
      control !== "range" ||
      ![min, max, step].every((n) => validNumber(type, n)) ||
      min >= max ||
      step <= 0
    )
      return "Укажите минимум меньше максимума и положительный шаг.";
  }
  if (type === "Enum") {
    if (!options.length || options.some((o) => !filled(o?.label) || !filled(o?.value)))
      return "Заполните названия и значения вариантов.";
    if (new Set(options.map((o) => o.value)).size !== options.length)
      return "Значения вариантов должны быть уникальны.";
  }
  return validValue(field, initial) ? null : "Проверьте значение по умолчанию.";
}

export function schemaError(fields) {
  if (fields.length > maxUniforms) return "Допустимо не более " + maxUniforms + " параметров.";
  for (const [index, field] of fields.entries()) {
    const error = fieldError(field, index, fields);
    if (error) return "Параметр " + (index + 1) + ". " + error;
  }
  return null;
}

export function referenceIssue(source, fields) {
  const names = new Set([...serviceTokens, ...fields].map((field) => field.name));
  for (const tab of ["html", "css", "js"]) {
    const input = source[tab] ?? "";
    for (const match of input.matchAll(tokenPattern)) {
      const name = match[1];
      if (names.has(name) && (tab === "html" || name !== "selection")) continue;
      const before = input.slice(0, match.index);
      return {
        tab,
        line: before.split("\n").length,
        column: match.index - before.lastIndexOf("\n"),
        length: match[0].length,
        message:
          name === "selection" ? "{{selection}} доступен только в HTML." : "Не объявлен параметр " + match[0],
      };
    }
  }
  return null;
}
