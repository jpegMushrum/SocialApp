import {
  autocompletion,
  closeBrackets,
  insertCompletionText,
  pickedCompletion,
} from "@codemirror/autocomplete";
import { bracketMatching, ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { tooltips } from "@codemirror/view";
import { serviceTokens, starterFields } from "../uniforms.js";

function insertToken(view, option, from, to) {
  // CSS and JavaScript may already have paired one or both opening braces.
  const closing = from === to ? "" : view.state.sliceDoc(to, to + 2).match(/^\}{0,2}/)[0];
  view.dispatch({
    ...insertCompletionText(view.state, option.label, from, to + closing.length),
    annotations: pickedCompletion.of(option),
  });
}

function templateOptions(tab, fields = starterFields) {
  return [...serviceTokens, ...fields]
    .filter((token) => !token.htmlOnly || tab === "html")
    .map(({ name, label, type, options }) => ({
      label: "{{" + name + "}}",
      detail: label,
      info: options?.map((option) => option.label).join(", ") || type,
      type: "variable",
      apply: insertToken,
    }));
}

function cssSelector(context) {
  const match = context.matchBefore(/[.#][\p{L}\p{N}_-]*$/u);
  if (!match) return null;
  // A hash in a property value usually starts a color, not an id selector.
  const node = syntaxTree(context.state).resolveInner(match.from + 1, -1);
  if (
    ["Declaration", "StringLiteral", "Comment", "NumberLiteral"].some(
      (name) => node.name === name || node.parent?.name === name,
    )
  )
    return null;
  return match;
}

// Read the syntax tree, never instantiate the user's markup in the host document.
function selectors(state, prefix) {
  const values = new Set();
  const attr = prefix === "." ? "class" : "id";
  const tree = ensureSyntaxTree(state, state.doc.length, 20) ?? syntaxTree(state);
  tree.iterate({
    enter(node) {
      if (node.name !== "Attribute") return;
      const name = node.node.getChild("AttributeName");
      const value = node.node.getChild("AttributeValue") ?? node.node.getChild("UnquotedAttributeValue");
      if (!name || !value || state.sliceDoc(name.from, name.to).toLowerCase() !== attr) return;
      const text = state.sliceDoc(value.from, value.to).replace(/^['"]|['"]$/g, "");
      for (const word of text.split(/\s+/)) {
        if (/^-?[\p{L}_-][\p{L}\p{N}_-]*$/u.test(word)) values.add(prefix + word);
      }
    },
  });
  return [...values].map((label) => ({ label, detail: "HTML", type: "class", boost: 10 }));
}

export function completionExtensions(tab, getHtml, extraSources = [], getFields = () => starterFields) {
  function complete(context) {
    const token = context.matchBefore(/\{\{\w*$/);
    if (token) return { from: token.from, options: templateOptions(tab, getFields()), validFor: /^\{\{\w*$/ };

    const selector = tab === "css" && cssSelector(context);
    if (selector) {
      return {
        from: selector.from,
        options: selectors(getHtml(), selector.text[0]),
        validFor: /^[.#][\p{L}\p{N}_-]*$/u,
      };
    }

    if (!context.explicit || context.matchBefore(/[\p{L}\p{N}_$-]$/u)) return null;
    return { from: context.pos, options: templateOptions(tab, getFields()) };
  }

  const sources = [complete, ...extraSources].map((autocomplete) => ({ autocomplete }));
  return [
    closeBrackets(),
    bracketMatching(),
    // Add to the language's own completions, including embedded CSS and JS in HTML.
    EditorState.languageData.of(() => sources),
    tooltips({ tooltipSpace: (view) => view.dom.getBoundingClientRect() }),
    autocompletion({ activateOnTypingDelay: 80, interactionDelay: 0 }),
  ];
}
