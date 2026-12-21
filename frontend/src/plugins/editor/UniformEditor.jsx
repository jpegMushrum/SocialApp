import { useRef, useState } from "react";
import { createUniform, isNumeric, maxUniforms, nameError, uniformTypes } from "../uniforms.js";

function NumberSetting({ label, integer, value, change }) {
  return (
    <label>
      {label}
      <input
        type="number"
        step={integer ? 1 : "any"}
        value={value}
        onChange={({ target }) => change(target.value === "" ? "" : target.valueAsNumber)}
      />
    </label>
  );
}

function NumericSettings({ field, update }) {
  const { control, type } = field;
  const integer = type === "Integer";
  return (
    <>
      <label>
        Способ ввода
        <select
          value={control}
          onChange={(event) => {
            if (event.target.value === "range") {
              update({ control: "range", min: 0, max: 100, step: integer ? 1 : 0.1 });
            } else {
              update({ control: "number", min: undefined, max: undefined, step: undefined });
            }
          }}
        >
          <option value="number">Ввод числа</option>
          <option value="range">Ползунок</option>
        </select>
      </label>
      {control === "range" && (
        <div className="uniform-limits">
          {Object.entries({ min: "Минимум", max: "Максимум", step: "Шаг" }).map(([key, label]) => (
            <NumberSetting
              key={key}
              label={label}
              integer={integer}
              value={field[key]}
              change={(value) => update({ [key]: value })}
            />
          ))}
        </div>
      )}
      <NumberSetting
        label="По умолчанию"
        integer={integer}
        value={field.initial}
        change={(initial) => update({ initial })}
      />
    </>
  );
}

function EnumSettings({ field, update }) {
  const { options, initial } = field;
  function edit(index, change) {
    const next = options.map((option, i) => (i === index ? { ...option, ...change } : option));
    update({ options: next, initial: options[index].value === initial ? next[index].value : initial });
  }
  function remove(index) {
    const next = options.filter((_, i) => i !== index);
    update({ options: next, initial: options[index].value === initial ? next[0].value : initial });
  }
  return (
    <div className="uniform-options">
      {options.map((option, i) => (
        <div key={i} className="uniform-option">
          <label>
            Название варианта
            <input value={option.label} onChange={(event) => edit(i, { label: event.target.value })} />
          </label>
          <label>
            Значение
            <input value={option.value} onChange={(event) => edit(i, { value: event.target.value })} />
          </label>
          <button
            type="button"
            className="plugin-icon"
            disabled={options.length === 1}
            aria-label={"Удалить вариант " + (i + 1)}
            onClick={() => remove(i)}
          >
            ×
          </button>
        </div>
      ))}
      <button
        type="button"
        className="library-link"
        onClick={() => update({ options: [...options, { label: "", value: "" }] })}
      >
        + Добавить вариант
      </button>
      <label>
        По умолчанию
        <select value={initial} onChange={(event) => update({ initial: event.target.value })}>
          {options.map((option, i) => (
            <option key={i} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function UniformForm({ fields, index, change, rename }) {
  const field = fields[index];
  const { type, name, label, initial } = field;
  const original = useRef(name);
  const update = (patch) => change({ ...field, ...patch });
  function commitName() {
    if (nameError(name, fields, index) || name === original.current) return;
    if (!nameError(original.current, fields, index)) rename(original.current, name);
    original.current = name;
  }
  return (
    <div className="uniform-form">
      <label>
        Имя
        <input
          value={name}
          onChange={(event) => update({ name: event.target.value })}
          onBlur={commitName}
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <label>
        Тип
        <select
          value={type}
          onChange={(event) => change({ ...createUniform(event.target.value), name, label })}
        >
          {uniformTypes.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </label>
      <label className="uniform-label">
        Подпись
        <input value={label} onChange={(event) => update({ label: event.target.value })} />
      </label>
      {isNumeric(type) ? (
        <NumericSettings field={field} update={update} />
      ) : type === "Enum" ? (
        <EnumSettings field={field} update={update} />
      ) : type === "Boolean" ? (
        <label className="uniform-boolean">
          <input
            type="checkbox"
            checked={initial}
            onChange={(event) => update({ initial: event.target.checked })}
          />
          По умолчанию
        </label>
      ) : (
        <label>
          По умолчанию
          <input
            type={type === "Color" ? "color" : "text"}
            value={initial}
            maxLength={2000}
            onChange={(event) => update({ initial: event.target.value })}
          />
        </label>
      )}
    </div>
  );
}

export default function UniformEditor({ fields, change, rename }) {
  const [active, setActive] = useState(null);

  function add() {
    change([...fields, createUniform()]);
    setActive(fields.length);
  }

  function remove(index) {
    change(fields.filter((_, i) => i !== index));
    setActive(null);
  }

  return (
    <div className="uniform-editor" role="tabpanel" aria-label="Uniforms">
      {fields.map((field, i) => (
        <div className="uniform-row" key={i}>
          <div className="uniform-summary">
            <button
              type="button"
              aria-expanded={active === i}
              onClick={() => setActive(active === i ? null : i)}
            >
              <span>{field.name || "Новый параметр"}</span>
              <small>{field.type}</small>
            </button>
            <button
              type="button"
              className="plugin-icon"
              aria-label={"Удалить параметр " + (field.name || i + 1)}
              onClick={() => remove(i)}
            >
              ×
            </button>
          </div>
          {active === i && (
            <UniformForm
              fields={fields}
              index={i}
              rename={rename}
              change={(next) => change(fields.map((item, index) => (index === i ? next : item)))}
            />
          )}
        </div>
      ))}
      <button className="library-link" type="button" disabled={fields.length >= maxUniforms} onClick={add}>
        + Добавить параметр
      </button>
    </div>
  );
}
