import { useMemo, useState } from "react";
import { applyTemplate } from "../templates.js";
import { serializeDocument } from "../document.js";
import DocumentFrame from "../runtime/DocumentFrame.jsx";

function Uniform({ field, value, change }) {
  const { type, label, min, max, step } = field;
  const number = type === "Integer" || type === "Float";
  return (
    <label className="uniform">
      <span>
        {label}
        {number && <output>{value}</output>}
      </span>
      {type === "Enum" ? (
        <select value={value} onChange={(event) => change(event.target.value)}>
          {field.options.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      ) : type === "Boolean" ? (
        <input type="checkbox" checked={value} onChange={(event) => change(event.target.checked)} />
      ) : (
        <input
          type={number ? "range" : type === "Color" ? "color" : "text"}
          min={min}
          max={max}
          step={step}
          value={value}
          maxLength={2000}
          onChange={(event) => change(number ? event.target.valueAsNumber : event.target.value)}
        />
      )}
    </label>
  );
}

export default function TemplateSettings({ template, snapshot, apply, back }) {
  const [values, setValues] = useState(() =>
    Object.fromEntries(template.fields.map((f) => [f.name, f.initial])),
  );
  const [id] = useState(() => "p-" + crypto.randomUUID().slice(0, 8));
  const result = useMemo(() => {
    try {
      const insertion = applyTemplate(snapshot.source, snapshot.range, template, values, id);
      serializeDocument(insertion.source);
      return insertion;
    } catch (error) {
      return { error: error.message };
    }
  }, [snapshot, template, values, id]);

  return (
    <>
      <div className="template-sample">
        {result.error ? (
          <p role="status">{result.error}</p>
        ) : (
          <DocumentFrame key={JSON.stringify(values)} source={result.source} title="Образец" />
        )}
      </div>
      {template.fields.map((field) => (
        <Uniform
          key={field.name}
          field={field}
          value={values[field.name]}
          change={(value) => setValues((prev) => ({ ...prev, [field.name]: value }))}
        />
      ))}
      {apply && (
        <div className="template-actions">
          <button type="button" className="btn btn-outline" onClick={back}>
            Отмена
          </button>
          <button
            type="button"
            className="btn"
            disabled={!!result.error}
            onClick={() => apply(result, snapshot, template)}
          >
            Применить
          </button>
        </div>
      )}
    </>
  );
}
