import { randomUUID } from "node:crypto";
import { test, expect, showChats, openChat, reloadSignedIn } from "./fixtures.js";

async function api(request, account) {
  const response = await request.post("/api/auth/login", {
    data: { login: account.username, password: account.password },
  });
  expect(response.status()).toBe(200);
  const headers = { Authorization: "Bearer " + (await response.json()).access_token };
  return async (method, path = "", data, status = method === "GET" || method === "POST" ? 200 : 204) => {
    const res = await request.fetch("/api/plugins" + path, { method, headers, data });
    expect(res.status(), method + " " + path + " " + (res.ok() ? "" : await res.text())).toBe(status);
    if (status === 200) return res.json();
  };
}

const sample = {
  name: "Радуга",
  description: "Версии",
  cover: "/cover.png",
  source: {
    kind: "Inline",
    html: "<b>{{text}}</b>",
    css: "b{color: red}",
    js: "",
    uniforms: [{ name: "text", type: "String", label: "Текст", initial: "", htmlOnly: true }],
    resources: ["/picture.png"],
  },
  release: true,
};

test("library enforces ownership, draft isolation, immutable snapshots and independent pins", async ({
  app,
  request,
}) => {
  const owner = await api(request, await app.createAccount("author"));
  const reader = await api(request, await app.createAccount("reader"));
  const stranger = await api(request, await app.createAccount("stranger"));
  expect((await request.get("/api/plugins")).status()).toBe(401);
  const path = "/" + (await owner("POST", "", { ...sample, release: false }));
  const draft = await owner("GET", path);
  expect(draft.draft).toEqual(sample.source);
  expect(draft.versions).toEqual([]);
  await reader("GET", path, undefined, 404);
  await reader("PUT", path, { ...sample, revision: draft.revision }, 404);
  await reader("DELETE", path, undefined, 404);
  await owner("PUT", path + "/publication", { published: true }, 404);
  const release = { ...sample, revision: draft.revision, stable: true };
  await owner("PUT", path, release);
  await owner("PUT", path, release, 409);
  const first = await owner("GET", path);
  const v1 = first.version_id;
  expect(first.versions).toMatchObject([{ id: v1, version: 1, stable: true }]);
  expect(first.draft).toBeNull();
  const versionPath = path + "/versions/" + v1;
  expect(await reader("GET", versionPath)).toEqual(sample.source);
  expect(await reader("GET", path)).not.toHaveProperty("published");
  await reader("PUT", path + "/library", { version_id: v1 });
  await reader("PATCH", path + "/library", { favorite: true });
  await reader("PATCH", path + "/library", { used: v1 });
  await reader("PUT", versionPath + "/stable", { stable: false }, 404);
  const updated = {
    ...sample,
    name: "Изменения",
    description: "Новый текст",
    source: { ...sample.source, html: "second" },
  };
  await owner("PUT", path, { ...updated, revision: first.revision, release: false });
  expect(await reader("GET", path)).toMatchObject({
    draft: null,
    name: sample.name,
    description: sample.description,
  });
  const saved = await owner("GET", path);
  expect(saved).toMatchObject({
    name: updated.name,
    description: updated.description,
    draft: updated.source,
  });
  await owner("PUT", path, { ...updated, revision: saved.revision, stable: true });
  const detail = await reader("GET", path);
  expect(detail.versions).toMatchObject([
    { version: 2, stable: true },
    { version: 1, stable: true },
  ]);
  expect(detail.version_id).toBe(v1);
  expect((await owner("GET", path)).version_id).toBe(v1);
  expect(await reader("GET", versionPath)).toEqual(sample.source);
  const v2 = detail.versions[0].id;
  await reader("PUT", path + "/library", { version_id: v2 });
  const items = await reader("GET");
  expect(items).toMatchObject([
    { version: 2, kind: "Inline", is_favorite: true, last_used_at: expect.any(String) },
  ]);
  expect(items[0]).not.toHaveProperty("source");
  await reader("PUT", path + "/library", { version_id: v1 });
  await owner("PUT", versionPath + "/stable", { stable: false });
  expect((await reader("GET", path)).versions[1].stable).toBe(false);
  const other = "/" + (await owner("POST", "", sample));
  await owner("PUT", other + "/library", { version_id: v1 }, 404);
  await owner("DELETE", path);
  await stranger("GET", path, undefined, 404);
  await stranger("PUT", path + "/library", { version_id: v1 }, 404);
  await reader("GET", path + "/versions/" + v2, undefined, 404);
  expect(await reader("GET", versionPath)).toEqual(sample.source);
  await reader("DELETE", path + "/library");
  expect(await reader("GET")).toEqual([]);
  await reader("GET", versionPath, undefined, 404);
});

test("retries import one version, invalid releases cannot change it", async ({ app, request }) => {
  const owner = await api(request, await app.createAccount("import"));
  const data = { ...sample, import_id: randomUUID() };
  const id = await owner("POST", "", data);
  expect(await owner("POST", "", data)).toBe(id);
  expect(await owner("GET")).toHaveLength(1);
  for (const html of ["", "{{selection}}", "я".repeat(32769)]) {
    await owner("PUT", "/" + id, { ...sample, revision: 1, source: { ...sample.source, html } }, 422);
  }
  expect((await owner("GET", "/" + id)).versions).toHaveLength(1);
});

test("the server validates version fields, slider steps, choices and template references", async ({
  app,
  request,
}) => {
  const owner = await api(request, await app.createAccount("schema"));
  const [text] = sample.source.uniforms;
  const number = { name: "amount", label: "Число", type: "Float", control: "number", initial: -1234.125 };
  const range = { ...number, control: "range", min: 0, max: 1, step: 0.1, initial: 0.3 };
  const choice = {
    name: "side",
    label: "Сторона",
    type: "Enum",
    options: [{ label: "Влево", value: "left" }],
    initial: "left",
  };
  const payload = (uniforms) => ({ ...sample, source: { ...sample.source, uniforms } });
  for (const fields of [
    [text, text],
    [text, { ...text, name: "id" }],
    [text, { ...number, type: "Integer" }],
    [text, { ...range, step: 0 }],
    [text, { ...range, initial: 0.35 }],
    [text, { ...choice, initial: "right" }],
    [text, { ...choice, options: [...choice.options, ...choice.options] }],
    [choice],
  ])
    await owner("POST", "", payload(fields), 422);
  for (const field of [number, range]) {
    const data = payload([text, field, choice]);
    const id = await owner("POST", "", data);
    const { version_id } = await owner("GET", "/" + id);
    expect(await owner("GET", "/" + id + "/versions/" + version_id)).toEqual(data.source);
  }
});

const button = (page, name) => page.getByRole("button", { name, exact: true });

const card = (page, name) => button(page.locator(".plugin-grid"), name);
const popup = (page) => page.locator(".plugin-popup");
async function openActions(page, name) {
  await card(page, name).click({ button: "right" });
  await expect(popup(page)).toBeInViewport({ ratio: 0.99 });
}

async function library(page) {
  await showChats(page);
  await openChat(page, "Избранное");
  await button(page, "Плагины").click();
  await expect(page.locator(".plugin-library")).toBeVisible();
}

test("the selected version controls the uniform names, types and defaults in the library", async ({
  app,
  request,
}) => {
  const account = await app.createAccount("schemas");
  const owner = await api(request, account);
  const source = {
    ...sample.source,
    html: "<b>{{caption}}</b>",
    uniforms: [{ name: "caption", type: "String", label: "Подпись", initial: "Первая" }],
  };
  const id = await owner("POST", "", { ...sample, source });
  const first = await owner("GET", "/" + id);
  await owner("PUT", "/" + id, {
    ...sample,
    revision: first.revision,
    source: {
      ...source,
      html: "<b>{{count}}</b>",
      uniforms: [{ name: "count", type: "Integer", label: "Количество", initial: -7, control: "number" }],
    },
  });
  const page = await app.newPage(account);
  await library(page);
  await card(page, sample.name).click();
  await expect(page.getByLabel("Подпись")).toHaveValue("Первая");
  await button(page, "Отмена").click();
  await openActions(page, sample.name);
  await button(page, "Latest (v2)").click();
  await expect(card(page, sample.name)).toHaveAccessibleDescription(/v2/);
  await card(page, sample.name).click();
  await expect(page.getByLabel("Подпись")).toHaveCount(0);
  const number = page.getByLabel("Количество");
  await expect(number).toHaveValue("-7");
  await number.fill("1.5");
  await expect(button(page, "Применить")).toBeDisabled();
  await number.fill("100000");
  await expect(page.frameLocator('iframe[title="Образец"]').locator("b")).toHaveText("100000");
});

test("two copies of a saved plugin have independent IDs, styles and click handlers", async ({
  app,
  request,
}) => {
  const account = await app.createAccount("copies");
  const owner = await api(request, account);
  const source = {
    kind: "Inline",
    html: '<button id="counter" class="action" data-target="counter"><b class="value">0</b></button>',
    css: ".action { color: {{color}}; } #counter.active .value { font-size: 23px; }",
    js: `const button = plugin.getElementById("counter");
const number = plugin.querySelector("#counter .value");
let count = 0;
button.addEventListener("click", () => {
  const name = button.dataset.target;
  if (plugin.getElementById(name) !== button || plugin.querySelector("#" + name) !== button) return;
  button.classList.toggle(plugin.className("active"));
  number.textContent = ++count;
});`,
  };
  const id = await owner("POST", "", { name: "Клики", source, release: true });
  const page = await app.newPage(account);
  await library(page);
  for (const color of ["#ff0000", "#0000ff"]) {
    await card(page, "Клики").click();
    await page.locator('.uniform input[type="color"]').fill(color);
    await button(page, "Применить").click();
    if (color === "#ff0000") await button(page, "Плагины").click();
  }

  async function checkCopies(frame) {
    const buttons = frame.locator("button");
    await expect(buttons).toHaveCount(2);
    const first = buttons.first();
    const second = buttons.last();
    await expect(first).toHaveCSS("color", "rgb(255, 0, 0)");
    await expect(second).toHaveCSS("color", "rgb(0, 0, 255)");
    expect(await first.getAttribute("id")).not.toBe(await second.getAttribute("id"));
    await second.click();
    await expect(buttons).toHaveText(["0", "1"]);
    await expect(second.locator("b")).toHaveCSS("font-size", "23px");
    await expect(first.locator("b")).not.toHaveCSS("font-size", "23px");
    await first.click();
    await first.click();
    await expect(buttons).toHaveText(["2", "1"]);
  }

  await button(page, "Предпросмотр").click();
  await checkCopies(page.frameLocator('iframe[title="Предпросмотр"]'));
  await button(page, "Отправить").click();
  await checkCopies(page.frameLocator(".message iframe"));
  const plugin = await owner("GET", "/" + id);
  expect(await owner("GET", "/" + id + "/versions/" + plugin.version_id)).toMatchObject(source);
});

test("dynamic DOM, CSS and compound selectors stay local across async calls and reload", async ({
  app,
  request,
}) => {
  const account = await app.createAccount("runtime");
  const owner = await api(request, account);
  const source = {
    kind: "Block",
    html: '<section id="player" data-name="play"></section>',
    css: "#player .play { color: {{color}}; }",
    js: `const root = plugin.getElementById("player");
const name = root.dataset.name;
plugin.addCSS("button { background-color: {{color}}; } .playing { font-size: 21px; }");
plugin.setHTML(root, '<label for="track">Click</label><button id="track" class="' + name + '">0</button>');
const button = plugin.querySelector("#player > ." + name + ":not([disabled])");
const status = plugin.createElement("output", { id: "status", className: "result" });
root.append(status);
button.onclick = async () => {
  await Promise.resolve();
  const tracks = plugin.querySelectorAll("button, #player > .result");
  if (tracks.length !== 2 || tracks[1] !== status || plugin.querySelector("label").control !== button) return;
  if (document.getElementById("track") || document.getElementById(plugin.id("track")) !== button) return;
  if (document.querySelectorAll("button").length !== 2 || plugin.querySelector("button") !== button) return;
  button.classList.add(plugin.className("playing"));
  status.textContent = ++button.textContent;
};`,
  };
  await owner("POST", "", { name: "Плеер", source, release: true });
  const page = await app.newPage(account);
  await library(page);
  for (const color of ["#ff0000", "#0000ff"]) {
    await card(page, "Плеер").click();
    await page.locator('.uniform input[type="color"]').fill(color);
    await button(page, "Применить").click();
    if (color === "#ff0000") await button(page, "Плагины").click();
  }
  await button(page, "Отправить").click();
  await expect(page.locator(".message iframe")).toHaveCount(1);
  await reloadSignedIn(page);
  await showChats(page);
  await openChat(page, "Избранное");
  const frame = page.frameLocator(".message iframe");
  const buttons = frame.locator("button");
  await expect(buttons).toHaveCount(2);
  await expect(buttons.first()).toHaveCSS("background-color", "rgb(255, 0, 0)");
  await expect(buttons.last()).toHaveCSS("background-color", "rgb(0, 0, 255)");
  await expect(buttons.first()).toHaveCSS("color", "rgb(255, 0, 0)");
  await buttons.last().click();
  await expect(frame.locator("output")).toHaveText(["", "1"]);
  await expect(buttons.last()).toHaveCSS("font-size", "21px");
  await buttons.first().click();
  await expect(frame.locator("output")).toHaveText(["1", "1"]);
});

test("inline handlers call the functions belonging to their own copy", async ({ app, request }) => {
  const account = await app.createAccount("handlers");
  const owner = await api(request, account);
  const source = {
    kind: "Inline",
    html: '<button onclick="increment(this)">+</button><b id="out">0</b><button id="reset" onclick="reset()">Reset</button>',
    css: "",
    js: `let count = 0;
const output = plugin.getElementById('out');
function increment(el) { output.textContent = ++count; el.textContent = "Clicked"; }
function reset() { count = 0; output.textContent = count; }`,
  };
  await owner("POST", "", { name: "Кнопки", source, release: true });
  const page = await app.newPage(account);
  await library(page);
  await card(page, "Кнопки").click();
  await button(page, "Применить").click();
  await button(page, "Плагины").click();
  await card(page, "Кнопки").click();
  await button(page, "Применить").click();
  await button(page, "Отправить").click();
  const frame = page.frameLocator(".message iframe");
  const buttons = frame.locator("button");
  await buttons.nth(0).click();
  await buttons.nth(2).click();
  await buttons.nth(2).click();
  await expect(frame.locator("b")).toHaveText(["1", "2"]);
  await buttons.nth(1).click();
  await expect(frame.locator("b")).toHaveText(["0", "2"]);
  await expect(buttons.nth(0)).toHaveText("Clicked");
});

test("one grid opens settings on click and keeps actions in an accessible context popup", async ({
  app,
  request,
}) => {
  const account = await app.createAccount("cards");
  const owner = await api(request, account);
  const id = await owner("POST", "", sample);
  const page = await app.newPage(account);
  await library(page);
  const grid = page.locator(".plugin-grid");
  await expect(grid).toHaveCount(1);
  await expect(grid.locator(".plugin-card")).toHaveCount(6);
  await expect(grid.locator("button")).toHaveCount(6);
  await expect(grid.locator(".plugin-card").first()).toHaveAccessibleName("Создать стикер");
  await expect(page.getByText(/Поставьте курсор/)).toHaveCount(0);
  const saved = card(page, "Радуга");
  await expect(saved.locator("small")).toHaveText("Inline");
  await expect(card(page, "Волна").locator("small")).toHaveText("Modifier");
  await expect(button(page, "В избранное")).toHaveCount(0);
  await openActions(page, "Радуга");
  await expect(button(page, "Latest (v1)")).toBeVisible();
  await expect(button(page, "Удалить плагин")).toBeVisible();
  await expect(button(page, "Выложить")).toHaveCount(0);
  await expect(button(page, "Скопировать ID")).toBeVisible();
  await expect(page.locator(".template-sample")).toHaveCount(0);
  await expect(grid).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popup(page)).toHaveCount(0);
  await expect(saved).toBeFocused();
  await saved.press("Shift+F10");
  await button(page, "В избранное").click();
  await expect(popup(page)).toHaveCount(0);
  await button(page, "Избранные").click();
  await openActions(page, "Радуга");
  await button(page, "Убрать из избранного").click();
  await expect(saved).toHaveCount(0);
  await button(page, "Мои").click();
  await openActions(page, "Открытка");
  await expect(button(popup(page), "Настроить вставку")).toBeVisible();
  await expect(button(page, "Удалить плагин")).toHaveCount(0);
  await page.locator(".plugin-heading h3").click();
  await expect(popup(page)).toHaveCount(0);
  await saved.click();
  await expect(button(page, "Применить")).toBeVisible();
  await expect(popup(page)).toHaveCount(0);
  expect((await owner("GET", "/" + id)).version).toBe(1);
});

test("long press opens card actions without applying the plugin in the bottom sheet", async ({
  app,
  request,
}) => {
  const account = await app.createAccount("hold");
  const owner = await api(request, account);
  await owner("POST", "", sample);
  const page = await app.newPage(account, { viewport: { width: 390, height: 700 }, hasTouch: true });
  await library(page);
  const target = card(page, "Радуга");
  await target.scrollIntoViewIfNeeded();
  const { x, y } = await target.boundingBox();
  const press = { pointerType: "touch", isPrimary: true, clientX: x + 5, clientY: y + 5 };
  await target.dispatchEvent("pointerdown", press);
  await expect(button(popup(page), "Latest (v1)")).toBeVisible();
  await target.dispatchEvent("pointerup", press);
  await target.dispatchEvent("click", { detail: 1 });
  await expect(popup(page)).toBeInViewport({ ratio: 0.99 });
  await expect(page.locator(".template-sample")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await target.tap();
  await expect(button(page, "Применить")).toBeVisible();
});

test("draft editing, stability and manual upgrades sync between devices without changing sent code", async ({
  app,
}) => {
  const account = await app.createAccount("library");
  const first = await app.newPage(account);
  const second = await app.newPage(account, { viewport: { width: 390, height: 844 } });
  if (process.env.E2E_ENCRYPTED_WEB_CHAT === "true") {
    await first.locator("#approve-device-btn").click();
    await expect(second.locator("#device-pending-status")).toBeHidden();
    await second.locator("#dismiss-sync-banner").click();
  }
  await Promise.all([library(first), library(second)]);
  const editorPage = first.getByRole("region", { name: "Редактор плагина" });

  const editCode = async (value) => {
    await editorPage.locator(".cm-content").press("ControlOrMeta+a");
    await first.keyboard.insertText(value);
  };
  await button(first, "Создать стикер").click();
  await editorPage.getByLabel("Название").fill("Тест");
  await editCode("<b>Первая</b>");
  await expect(editorPage.frameLocator('iframe[title="Предпросмотр"]').locator("b")).toHaveText("Первая");
  await button(editorPage, "Сохранить черновик").click();
  await expect(button(second, "Тест")).toContainText("Черновик");
  await openActions(first, "Тест");
  await button(first, "Изменить черновик").click();
  await expect(editorPage.locator(".cm-content")).toHaveText("<b>Первая</b>");
  await editorPage.getByRole("checkbox").check();
  await button(editorPage, "Выпустить v1").click();
  await expect(card(second, "Тест")).toHaveAccessibleDescription(/v1/);
  await button(second, "Тест").click();
  await button(second, "Применить").click();
  await button(second, "Отправить").click();
  const sent = second.frameLocator(".message iframe").locator("b");
  await expect(sent).toHaveText("Первая");
  await button(second, "Плагины").click();
  await button(second, "Недавние").click();
  await expect(button(second, "Тест")).toBeVisible();
  await openActions(second, "Тест");
  await button(second, "В избранное").click();
  await button(first, "Избранные").click();
  await openActions(first, "Тест");
  await button(first, "Новая версия").click();
  await editCode("<b>Вторая</b>");
  await button(editorPage, "Выпустить v2").click();
  await expect(card(first, "Тест")).toHaveAccessibleDescription(/v1/);
  await openActions(first, "Тест");
  await expect(button(first, "Stable (v1)")).toHaveAttribute("aria-pressed", "true");
  await button(first, "Latest (v2)").click();
  await expect(card(second, "Тест")).toHaveAccessibleDescription(/v2/);
  await openActions(second, "Тест");
  await button(second, "Показать все опции →").click();
  const stable = second.getByLabel("Stable v2", { exact: true });
  await stable.click();
  await expect(stable).toBeChecked();
  await expect(button(second, "v2 (stable)")).toBeVisible();
  await button(second, "v1 (stable)").click();
  await expect(card(first, "Тест")).toHaveAccessibleDescription(/v1/);
  await openActions(first, "Тест");
  await expect(button(first, "Stable (v2)")).toHaveAttribute("aria-pressed", "false");
  await button(first, "Удалить плагин").click();
  await button(first, "Подтвердить").click();
  await expect(card(second, "Тест")).toHaveCount(0);
  await reloadSignedIn(second);
  await showChats(second);
  await openChat(second, "Избранное");
  await expect(sent).toHaveText("Первая");
});

test("Latest and Stable resolve to an exact version even when a new stable release appears", async ({
  app,
  request,
}) => {
  const account = await app.createAccount("releases");
  const owner = await api(request, account);
  const release = (number) => ({
    ...sample,
    revision: number - 1,
    stable: number % 2 === 0,
    source: { ...sample.source, html: "<b>v" + number + "</b>", uniforms: [] },
  });
  const path = "/" + (await owner("POST", "", release(1)));
  for (let number = 2; number <= 5; number++) await owner("PUT", path, release(number));
  const page = await app.newPage(account);
  await library(page);

  await openActions(page, "Радуга");
  await expect(button(page, "Latest (v5)")).toBeVisible();
  await button(page, "Stable (v4)").click();
  await expect(card(page, "Радуга")).toHaveAccessibleDescription(/v4/);
  await button(page, "Радуга").click();
  await button(page, "Применить").click();
  await button(page, "Отправить").click();
  const output = page.frameLocator(".message iframe").locator("b");
  await expect(output).toHaveText("v4");
  await button(page, "Плагины").click();
  await openActions(page, "Радуга");
  await owner("PUT", path, release(6));
  await expect(button(page, "Stable (v6)")).toHaveAttribute("aria-pressed", "false");
  await button(page, "Stable (v6)").click();
  await expect(card(page, "Радуга")).toHaveAccessibleDescription(/v6/);
  await openActions(page, "Радуга");
  await button(page, "Показать все опции →").click();
  await expect(page.locator(".version-choice")).toHaveText([
    "v6 (stable)",
    "v5",
    "v4 (stable)",
    "v3",
    "v2 (stable)",
    "v1",
  ]);
  await button(page, "v4 (stable)").click();
  await expect(card(page, "Радуга")).toHaveAccessibleDescription(/v4/);
  await expect(output).toHaveText("v4");
});

test("local transfer requires a click and keeps the browser copy until the server confirms", async ({
  app,
}) => {
  const account = await app.createAccount("legacy");
  const page = await app.newPage(account);
  const key = "diffract:templates:v1:" + account.id;
  const legacy = { name: "Браузер", id: randomUUID(), ...sample.source };
  await page.evaluate(([key, data]) => localStorage.setItem(key, JSON.stringify([data])), [key, legacy]);
  await library(page);
  const local = () => page.evaluate((key) => localStorage.getItem(key), key);
  await expect(button(page, "Перенести и выпустить v1")).toHaveCount(0);
  await openActions(page, "Браузер");
  await expect(button(page, "Перенести и выпустить v1")).toBeVisible();
  await page.route("**/api/plugins", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fetch();
    await route.abort();
  });
  await button(page, "Перенести и выпустить v1").click();
  await expect(page.locator(".import-templates [role=alert]")).toBeVisible();
  expect(JSON.parse(await local())).toEqual([legacy]);
  await page.unroute("**/api/plugins");
  await button(page, "Перенести и выпустить v1").click();
  await expect(button(page, "Перенести и выпустить v1")).toHaveCount(0);
  expect(await local()).toBeNull();
  await expect(button(page, "Браузер")).toHaveCount(1);
});

test("adding another author's version reviews source first and removing it keeps the original", async ({
  app,
  request,
}) => {
  const owner = await api(request, await app.createAccount("publisher"));
  const id = await owner("POST", "", sample);
  const reader = await app.newPage(await app.createAccount("viewer"));
  await library(reader);
  await button(reader, "Добавленные").click();
  await expect(reader.locator(".plugin-library input")).toHaveCount(0);
  await button(reader, "Добавить по ID").click();
  await reader.getByLabel("ID плагина").fill(id);
  await button(reader, "Открыть").click();
  await expect(button(reader, "Новая версия")).toHaveCount(0);
  await button(reader, "Latest (v1)").click();
  await expect(reader.locator(".plugin-details")).toContainText("Пользуйтесь с осторожностью");
  await reader.locator(".plugin-details summary").first().click();
  await expect(reader.locator(".plugin-details pre").first()).toHaveText(sample.source.html);
  await button(reader, "Добавить к себе").click();
  await openActions(reader, "Радуга");
  await expect(button(reader, "Новая версия")).toHaveCount(0);
  await expect(button(reader, "Удалить плагин")).toHaveCount(0);
  await button(reader, "Убрать из библиотеки").click();
  await button(reader, "Подтвердить").click();
  await expect(card(reader, "Радуга")).toHaveCount(0);
  await expect(button(reader, "Добавить по ID")).toBeVisible();
  expect(await owner("GET")).toHaveLength(1);
});
