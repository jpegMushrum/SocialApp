import { parse } from "acorn";
import { ancestor, fullAncestor } from "acorn-walk";
import { scopeAttribute, scopeSelector } from "./css.js";
import { editsFor } from "./names.js";

const selectors = new Set(["querySelector", "querySelectorAll", "matches", "closest"]);
const properties = new Map([
  ["id", "id"],
  ["className", "class"],
  ["htmlFor", "for"],
  ["href", "href"],
  ["innerHTML", "markup"],
  ["outerHTML", "markup"],
]);

function literal(node) {
  if (node?.type === "Literal" && typeof node.value === "string") return node.value;
  if (node?.type === "TemplateLiteral" && !node.expressions.length) return node.quasis[0].value.cooked;
}

function property(node) {
  if (node?.type !== "MemberExpression") return;
  return node.computed ? literal(node.property) : node.property.name;
}

// Resolve only unambiguous const strings, in their own lexical scope. Never evaluate plugin code.
function constantsIn(program) {
  const bindings = new Map();
  fullAncestor(program, (node, _, path, type) => {
    if (type !== "VariablePattern" || node.type !== "Identifier") return;
    const declaration = path.at(-3);
    const value = declaration?.kind === "const" ? literal(path.at(-2).init) : undefined;
    const binding = { value, scope: path.at(-4), start: node.start };
    bindings.set(node.name, bindings.has(node.name) ? null : binding);
  });
  return bindings;
}

function stringValue(node, bindings, path) {
  if (node?.type === "Identifier") {
    const entry = bindings.get(node.name);
    if (entry && entry.start < node.start && path.includes(entry.scope)) return entry.value;
  }
  if (node?.type === "BinaryExpression" && node.operator === "+") {
    const left = stringValue(node.left, bindings, path);
    const right = stringValue(node.right, bindings, path);
    if (left != null && right != null) return left + right;
  }
  if (node?.type === "TemplateLiteral") {
    let value = node.quasis[0].value.cooked;
    for (const [i, expression] of node.expressions.entries()) {
      const part = stringValue(expression, bindings, path);
      if (part == null) return;
      value += part + node.quasis[i + 1].value.cooked;
    }
    return value;
  }
  return literal(node);
}

export function prepareScript(source, names, { handler = false, markup, events = [] } = {}) {
  if (!source.trim()) return () => source;
  const program = parse(source, { ecmaVersion: "latest", allowReturnOutsideFunction: handler });
  const bindings = constantsIn(program);
  const edits = editsFor(source);
  const lookups = new Map();
  if (events.length) {
    const start = program.body.find((statement) => !statement.directive)?.start ?? source.length;
    edits.add(start, start, () => "\n" + events.map((render) => render()).join("\n") + "\n");
  }

  // Evaluate a computed argument exactly once. Tables stay inside this insertion's closure.
  function computed(node, kind) {
    if (handler || node.type === "SpreadElement") return;
    if (!lookups.has(kind)) {
      let name = "__local_" + kind;
      while (source.includes(name)) name += "_";
      lookups.set(kind, { name });
    }
    const table = lookups.get(kind);
    edits.add(node.start, node.start, () =>
      table.entries.length ? "((key) => " + table.name + ".get(key) ?? key)(" : "",
    );
    edits.add(node.end, node.end, () => (table.entries.length ? ")" : ""));
  }

  // Change only DOM arguments. A shared constant may also be used as text or data.
  function rewrite(node, path, attribute, options = {}) {
    if (!attribute || !node) return;
    if (node.type === "ConditionalExpression") {
      rewrite(node.consequent, path, attribute, options);
      rewrite(node.alternate, path, attribute, options);
      return;
    }
    const value = stringValue(node, bindings, path);
    if (value == null) {
      if (options.lookup) computed(node, attribute);
      return;
    }
    if (options.declare && (attribute === "id" || attribute === "class")) names.declare(attribute, value);
    const fragment = attribute === "markup" && options.declare && markup ? markup(value) : null;
    edits.add(node.start, node.end, (original) => {
      const next = fragment
        ? fragment()
        : attribute === "selector"
          ? scopeSelector(value, names)
          : scopeAttribute(attribute, value, names);
      return next === value ? original : JSON.stringify(next);
    });
  }

  function attributeOf(node) {
    if (node.type === "CallExpression" && property(node.callee) === "getAttribute") {
      return literal(node.arguments[0])?.toLowerCase();
    }
    if (property(node) === "value" && property(node.object) === "classList") return "class";
    return properties.get(property(node));
  }

  ancestor(program, {
    CallExpression({ callee, arguments: args }, _, path) {
      const method = property(callee);
      if (selectors.has(method)) rewrite(args[0], path, "selector", { lookup: true });
      else if (method === "getElementById") rewrite(args[0], path, "id", { lookup: true });
      else if (method === "getElementsByClassName") rewrite(args[0], path, "class", { lookup: true });
      else if (method === "insertAdjacentHTML") rewrite(args[1], path, "markup", { declare: true });
      else if (method === "setAttribute") {
        rewrite(args[1], path, stringValue(args[0], bindings, path)?.toLowerCase(), { declare: true });
      } else if (property(callee.object) === "classList") {
        if (method === "add" || method === "remove") {
          for (const arg of args) rewrite(arg, path, "class", { declare: method === "add", lookup: true });
        } else if (method === "replace") {
          rewrite(args[0], path, "class", { lookup: true });
          rewrite(args[1], path, "class", { declare: true, lookup: true });
        } else if (method === "toggle" || method === "contains") {
          rewrite(args[0], path, "class", { declare: method === "toggle", lookup: true });
        }
      }
    },
    AssignmentExpression({ left, operator, right }, _, path) {
      if (operator === "=" || operator === "+=") rewrite(right, path, attributeOf(left), { declare: true });
    },
    BinaryExpression({ left, operator, right }, _, path) {
      if (!["==", "===", "!=", "!=="].includes(operator)) return;
      rewrite(right, path, attributeOf(left));
      rewrite(left, path, attributeOf(right));
    },
  });

  // One classic script runs the entire message. Keep each insertion's declarations local.
  return () => {
    if (handler) return edits.render();
    for (const [kind, table] of lookups) table.entries = names.lookup(kind);
    const tables = [...lookups.values()].filter((table) => table.entries.length);
    const params = tables.map(({ name }) => name).join(", ");
    const args = tables.map(({ entries }) => "new Map(" + JSON.stringify(entries) + ")").join(", ");
    return `;((${params}) => {\n${edits.render()}\n})(${args});`;
  };
}
