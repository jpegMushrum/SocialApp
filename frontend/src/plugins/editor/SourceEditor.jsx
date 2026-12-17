import { useImperativeHandle, useLayoutEffect, useRef } from "react";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap, lineNumbers, placeholder, drawSelection } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab, isolateHistory } from "@codemirror/commands";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { javascript } from "@codemirror/lang-javascript";
import { oneDark } from "@codemirror/theme-one-dark";

const languages = { html, css, js: javascript };
export const tabs = { html: "HTML", css: "CSS", js: "JavaScript" };

function createBuffer(name, doc, selection) {
  return EditorState.create({
    doc,
    selection,
    extensions: [
      languages[name](),
      oneDark,
      lineNumbers(),
      history(),
      drawSelection(),
      EditorView.lineWrapping,
      keymap.of([...historyKeymap, ...defaultKeymap, indentWithTab]),
      EditorView.contentAttributes.of({ "aria-label": tabs[name], spellcheck: "false" }),
      placeholder(name === "html" ? "Введите текст или выберите плагин" : tabs[name]),
    ],
  });
}

// Each tab keeps its own selection and edit history. Only one view owns the DOM.
export default function SourceEditor({ ref, draft, tab }) {
  const host = useRef(null);
  const instance = useRef(null);
  useLayoutEffect(() => {
    const { source, range } = draft;
    const buffers = {
      html: createBuffer("html", source.html, { anchor: range.from, head: range.to }),
      css: createBuffer("css", source.css),
      js: createBuffer("js", source.js),
    };
    const view = new EditorView({ parent: host.current, state: buffers.html });
    instance.current = { buffers, view, current: "html" };
    if (!draft.library) view.focus();
    return () => view.destroy();
  }, [draft]);

  useLayoutEffect(() => {
    const editor = instance.current;
    if (editor.current === tab) return;
    editor.buffers[editor.current] = editor.view.state;
    editor.current = tab;
    editor.view.setState(editor.buffers[tab]);
    editor.view.focus();
  }, [tab]);

  useImperativeHandle(
    ref,
    () => ({
      snapshot() {
        const { buffers, current, view } = instance.current;
        buffers[current] = view.state;
        const { from, to } = buffers.html.selection.main;
        const source = Object.fromEntries(
          Object.keys(tabs).map((name) => [name, buffers[name].doc.toString()]),
        );
        return { source, range: { from, to } };
      },
      insert({ source, cursor }) {
        const { buffers, current, view } = instance.current;
        buffers[current] = view.state;
        for (const name of Object.keys(tabs)) {
          const state = buffers[name];
          if (state.doc.toString() === source[name]) continue;
          buffers[name] = state.update({
            changes: { from: 0, to: state.doc.length, insert: source[name] },
            selection: name === "html" ? { anchor: cursor } : state.selection,
            annotations: isolateHistory.of("full"),
            scrollIntoView: true,
          }).state;
        }
        view.setState(buffers[current]);
        view.focus();
      },
    }),
    [],
  );

  return <div className="source-editor" ref={host} />;
}
