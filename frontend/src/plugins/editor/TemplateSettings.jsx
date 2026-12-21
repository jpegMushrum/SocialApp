import { useMemo, useState } from "react";
import { applyTemplate, insertionId } from "../templates.js";
import { serializeDocument } from "../document.js";
import DocumentFrame from "../runtime/DocumentFrame.jsx";
import LivePreview from "./LivePreview.jsx";
import { sampleIssue } from "./SourceEditor.jsx";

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

function StickerPreview({ result }) {
  const [runtime, setRuntime] = useState(null);
  const checked = useMemo(() => {
    if (!result.source) return null;
    return { source: result.source, issue: sampleIssue(result.source), id: crypto.randomUUID() };
  }, [result]);
  const issue = result.error
    ? { message: result.error }
    : (checked?.issue ?? (runtime?.id === checked?.id ? runtime : null));
  return (
    <LivePreview
      key={!checked && !issue ? "empty" : "preview"}
      checked={checked}
      issue={issue}
      onError={setRuntime}
    />
  );
}

export default function TemplateSettings({ template, snapshot, apply, back }) {
  const [overrides, setOverrides] = useState({});
  const values = useMemo(
    () => Object.fromEntries(template.fields.map((f) => [f.name, overrides[f.name] ?? f.initial])),
    [template, overrides],
  );
  const [id] = useState(() => insertionId(snapshot.source));
  const result = useMemo(() => {
    if (!apply && !template.html.trim() && !template.js.trim()) return {};
    try {
      const insertion = applyTemplate(snapshot.source, snapshot.range, template, values, id);
      serializeDocument(insertion.source);
      return insertion;
    } catch (error) {
      return { error: error.message };
    }
  }, [snapshot, template, values, id, apply]);

  return (
    <>
      {apply ? (
        <div className="template-sample">
          {result.error ? (
            <p role="status">{result.error}</p>
          ) : (
            <DocumentFrame key={JSON.stringify(values)} source={result.source} title="Образец" />
          )}
        </div>
      ) : (
        <StickerPreview result={result} />
      )}
      {!apply && template.fields.length > 0 && <h3>Параметры</h3>}
      {template.fields.map((field) => (
        <Uniform
          key={field.name}
          field={field}
          value={values[field.name]}
          change={(value) => setOverrides((prev) => ({ ...prev, [field.name]: value }))}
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
