// Declarations are local. References to the surrounding message keep their original names.
const idRefs = new Set([
  "id",
  "for",
  "form",
  "headers",
  "list",
  "itemref",
  "popovertarget",
  "commandfor",
  "aria-activedescendant",
  "aria-controls",
  "aria-describedby",
  "aria-details",
  "aria-errormessage",
  "aria-flowto",
  "aria-labelledby",
  "aria-owns",
]);
const tokens = /[^\t\n\f\r ]+/g;

export function localNames(instance) {
  const ids = new Set();
  const classes = new Set();
  const prefix = instance + "-";

  function declare(attribute, value) {
    const names = attribute === "id" ? ids : classes;
    for (const token of value.match(tokens) ?? []) {
      // The {{id}} token and names derived from it already belong to this insertion.
      if (token !== instance && !token.startsWith(prefix)) names.add(token);
    }
  }

  function attribute(name, value) {
    if (name === "class")
      return value.replace(tokens, (token) => (classes.has(token) ? prefix + token : token));
    if (idRefs.has(name)) return value.replace(tokens, (token) => (ids.has(token) ? prefix + token : token));
    if ((name === "href" || name === "xlink:href") && value.startsWith("#") && ids.has(value.slice(1))) {
      return "#" + prefix + value.slice(1);
    }
    return value;
  }

  // Only exact, locally declared names participate in computed DOM lookups.
  function lookup(kind) {
    if (kind === "id") return [...ids].map((id) => [id, prefix + id]);
    if (kind === "class") return [...classes].map((cls) => [cls, prefix + cls]);
    return [
      ...[...ids].map((id) => ["#" + id, "#" + prefix + id]),
      ...[...classes].map((cls) => ["." + cls, "." + prefix + cls]),
    ];
  }

  return { declare, attribute, lookup };
}

// Resolve edits after collecting declarations in all tabs, including forward references.
// Keep the original text between tokens, including comments and whitespace.
export function editsFor(source) {
  const edits = [];
  return {
    add(from, to, render) {
      edits.push({ from, to, render });
    },
    render() {
      let result = "";
      let cursor = 0;
      for (const { from, to, render } of edits.sort((a, b) => a.from - b.from)) {
        const original = source.slice(from, to);
        result += source.slice(cursor, from) + render(original);
        cursor = to;
      }
      return result + source.slice(cursor);
    },
  };
}
