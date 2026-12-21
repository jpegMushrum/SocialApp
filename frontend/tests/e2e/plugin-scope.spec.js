import { expect, test } from "@playwright/test";
import { applyTemplate, describeTemplate } from "../../src/plugins/templates.js";

const empty = { html: "", css: "", js: "" };
const start = { from: 0, to: 0 };

function insert(source) {
  return applyTemplate(empty, start, describeTemplate(source), {}, "p-one").source;
}

test("only local selector tokens and fragment references change", () => {
  const { html, css, js } = insert({
    html: `<label for="abc" aria-controls="abc external">#abc .tab</label>
      <input id=abc class="tab tab-long" aria-labelledby="external">
      <svg><linearGradient id="grad"/><path fill="url(#grad)" style="stroke: #abc"/></svg>
      <a href="#abc">abc</a><a href="other#abc">other</a>
      <style>.tab { background: url('#grad') }</style>`,
    css: `/* #abc .tab */ @media (min-width: 1px) {
      #abc.tab:is(.tab-long, .external), [for="abc"], [class~=tab] {
        color: #abc; content: "#abc .tab"; filter: url(#grad);
      }
    }`,
    js: `const id = "abc";
      // document.querySelector("#abc")
      const el = document.getElementById(id);
      el.closest('[for="abc"]');
      el.matches(".tab.tab-long");
      document.querySelectorAll("#" + id + " .tab");
      document.getElementsByClassName("tab tab-long");
      document.getElementById("external");
      el.textContent = "abc .tab #abc";`,
  });
  expect(html).toContain('for="p-one-abc" aria-controls="p-one-abc external">#abc .tab</label>');
  expect(html).toContain('id=p-one-abc class="p-one-tab p-one-tab-long"');
  expect(html).toContain('fill="url(#p-one-grad)" style="stroke: #abc"');
  expect(html).toContain('href="#p-one-abc">abc</a><a href="other#abc"');
  expect(html).toContain(".p-one-tab { background: url('#p-one-grad') }");
  expect(css).toContain("/* #abc .tab */");
  expect(css).toContain(
    '#p-one-abc.p-one-tab:is(.p-one-tab-long, .external), [for="p-one-abc"], [class~=p-one-tab]',
  );
  expect(css).toContain('color: #abc; content: "#abc .tab"; filter: url(#p-one-grad)');
  expect(js).toContain('const id = "abc"');
  expect(js).toContain('// document.querySelector("#abc")');
  expect(js).toContain('document.getElementById("p-one-abc")');
  expect(js).toContain(JSON.stringify('[for="p-one-abc"]'));
  expect(js).toContain('el.matches(".p-one-tab.p-one-tab-long")');
  expect(js).toContain('document.querySelectorAll("#p-one-abc .p-one-tab")');
  expect(js).toContain('document.getElementsByClassName("p-one-tab p-one-tab-long")');
  expect(js).toContain('document.getElementById("external")');
  expect(js).toContain('el.textContent = "abc .tab #abc"');
});

test("a modifier scopes its wrapper without rewriting the selection or existing message", () => {
  const source = {
    html: '<b id="a" class="tag">$& {{text}}</b>',
    css: "#a.tag { color: red }",
    js: 'const x = document.getElementById("a");',
  };
  const template = describeTemplate({
    kind: "Modifier",
    html: '<span id="a" class="tag">{{selection}}</span>',
    css: "#a.tag { color: blue }",
    js: 'const x = document.querySelector("#a.tag");',
  });
  const result = applyTemplate(source, { from: 0, to: source.html.length }, template, {}, "p-two");
  expect(result.source.html).toBe('<span id="p-two-a" class="p-two-tag">' + source.html + "</span>");
  expect(result.source.css).toBe(source.css + "\n\n#p-two-a.p-two-tag { color: blue }");
  expect(result.source.js.startsWith(source.js)).toBe(true);
  expect(result.source.js).toContain('document.querySelector("#p-two-a.p-two-tag")');
  expect(result.cursor).toBe(result.source.html.length);
});

test("a saved copy of expanded {{id}} receives a fresh ID on every insertion", () => {
  const original = insert({
    html: '<span id="{{id}}" class="{{id}}-item"></span>',
    css: "#{{id}}.{{id}}-item { opacity: 1 }",
    js: 'document.getElementById("{{id}}");',
  });
  expect(original.html).toBe('<span id="p-one" class="p-one-item"></span>');
  const copy = describeTemplate(original);
  const a = applyTemplate(empty, start, copy, {});
  const b = applyTemplate(a.source, { from: a.cursor, to: a.cursor }, copy, {});
  const ids = [...b.source.html.matchAll(/id="([^"]+)"/g)].map((match) => match[1]);
  expect(new Set(ids).size).toBe(2);
  for (const id of ids) {
    expect(b.source.css).toContain("#" + id + "." + id + "-item");
    expect(b.source.js).toContain('document.getElementById("' + id + '")');
  }
});

test("DOM writes and classList operations share the same local names as CSS", () => {
  const { css, js } = insert({
    html: "<section></section>",
    css: "#new.active.ready, .old, .updated { color: green }",
    js: `const el = document.createElement("b");
      el.id = "new";
      el.setAttribute("class", "old ready");
      el.classList.add("active", "ready");
      el.classList.replace("old", "updated");
      el.classList.contains("active");
      el.classList.remove("active", "ready");
      if (el.id === "new") el.className = "ready";`,
  });
  expect(css).toContain("#p-one-new.p-one-active.p-one-ready, .p-one-old, .p-one-updated");
  expect(js).toContain('el.setAttribute("class", "p-one-old p-one-ready")');
  expect(js).toContain('el.classList.replace("p-one-old", "p-one-updated")');
  expect(js).toContain('el.classList.contains("p-one-active")');
  expect(js).toContain('el.classList.remove("p-one-active", "p-one-ready")');
  expect(js).toContain('if (el.id === "p-one-new") el.className = "p-one-ready"');
});

test("markup literals created by JS participate in the same scope as the HTML tab", () => {
  const { html, css, js } = insert({
    html: '<section id="root" aria-labelledby="title"></section>',
    css: "#root #title.highlight { color: green }",
    js: `const root = document.getElementById("root");
      root.innerHTML = '<b id="title" class="title">title</b>';
      root.insertAdjacentHTML("beforeend", '<a href="#title">title</a>');
      const title = root.querySelector("#title");
      title.className = selected ? "highlight" : "title";
      if (title.getAttribute("id") === "title") title.textContent = "title";`,
  });
  expect(html).toContain('aria-labelledby="p-one-title"');
  expect(css).toContain("#p-one-root #p-one-title.p-one-highlight");
  expect(js).toContain(JSON.stringify('<b id="p-one-title" class="p-one-title">title</b>'));
  expect(js).toContain(JSON.stringify('<a href="#p-one-title">title</a>'));
  expect(js).toContain('title.className = selected ? "p-one-highlight" : "p-one-title"');
  expect(js).toContain('title.getAttribute("id") === "p-one-title"');
  expect(js).toContain('title.textContent = "title"');
});
