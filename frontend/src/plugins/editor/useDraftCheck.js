import { useEffect, useState } from "react";
import { MAX_BYTES, serializeDocument } from "../document.js";

function inspect(input) {
  const { source } = input.snapshot();
  try {
    // Skip parsing oversized pastes. Serialization checks the exact encoded size.
    const length = source.html.length + source.css.length + source.js.length;
    const issue = length <= MAX_BYTES ? input.syntaxIssue() : null;
    if (issue) return { source, issue };
    return { source, content: serializeDocument(source) };
  } catch (error) {
    return { source, issue: { message: error.message } };
  }
}

export default function useDraftCheck(editor, preview) {
  const [checked, setChecked] = useState(null);
  const [runtime, setRuntime] = useState(null);

  useEffect(() => {
    const input = editor.current;
    let timer;
    let id = 0;
    const check = () => {
      const { source, issue } = inspect(input);
      setChecked({ id: ++id, source, issue });
    };
    check();
    const unsubscribe = input.subscribe(() => {
      // A previous successful check never authorizes sending the next edit.
      setChecked(null);
      clearTimeout(timer);
      timer = setTimeout(check, 400);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [editor]);

  const issue = checked?.issue ?? (preview && runtime?.id === checked?.id ? runtime : null);
  useEffect(() => {
    if (!preview) setRuntime(null);
    editor.current?.markIssue(issue);
  }, [editor, preview, issue]);

  function contentToSend() {
    const result = inspect(editor.current);
    if (!result.issue) return result.content;
    setChecked(result);
    return null;
  }

  return { checked, issue, setRuntime, contentToSend };
}
