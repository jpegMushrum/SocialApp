import {
  chatItem,
  composer,
  createDirectChat,
  expect,
  messages,
  openChat,
  reloadSignedIn,
  showChats,
  test,
} from "./fixtures.js";

const saved = "Избранное";
const button = (page, name) => page.getByRole("button", { name, exact: true });
const code = (page) => page.locator(".cm-content");
const preview = (page) => page.frameLocator('iframe[title="Предпросмотр"]');
const output = (page) => page.frameLocator(".message iframe");
const template = (page, name) => button(page.locator(".plugin-grid"), name);

async function openAdded(page, name) {
  await button(page, "Добавленные").click();
  await template(page, name).click();
}

async function openSaved(page) {
  await showChats(page);
  await openChat(page, saved);
}

async function source(page, tab, text) {
  await page.getByRole("tab", { name: tab, exact: true }).click();
  await code(page).press("ControlOrMeta+a");
  await page.keyboard.insertText(text);
}

test("saved chat is pinned, private, unique and shared between the owner's devices", async ({ app }) => {
  const owner = await app.createAccount("notes");
  const peer = await app.createAccount("separate");
  const page = await app.newPage(owner);
  const second = await app.newPage(owner);
  if (process.env.E2E_ENCRYPTED_WEB_CHAT === "true") {
    await page.locator("#approve-device-btn").click();
    await expect(second.locator("#device-pending-status")).toBeHidden();
    await second.locator("#dismiss-sync-banner").click();
  }
  const other = await app.newPage(peer);
  await createDirectChat(page, peer);
  await Promise.all([openSaved(page), openSaved(second)]);
  await expect(page.locator(".chat-name").first()).toHaveText(saved);
  const id = await chatItem(page, saved).getAttribute("data-chat-id");
  await expect(chatItem(second, saved)).toHaveAttribute("data-chat-id", id);
  await composer(page).fill("Private note");
  await composer(page).press("Enter");
  await expect(output(page).locator("body")).toHaveText("Private note");
  await expect(output(second).locator("body")).toHaveText("Private note");
  await openChat(page, peer.username);
  await expect(messages(page)).toHaveCount(0);
  await expect(button(page, "Плагины")).toHaveCount(0);
  await createDirectChat(page, { ...owner, displayName: saved });
  await expect(chatItem(page, saved)).toHaveCount(1);
  await expect(output(page).locator("body")).toHaveText("Private note");
  await expect(chatItem(page, saved).locator(".unread-badge")).toBeHidden();
  const token = await other.evaluate(() => localStorage.getItem("access_token"));
  const res = await other.request.get("/api/messenger/chats/" + id + "/messages", {
    headers: { Authorization: "Bearer " + token },
  });
  expect(res.status()).toBe(403);
});

test("one saved document combines three templates, previews and survives reload", async ({ app }) => {
  const page = await app.newPage(await app.createAccount("wave"), { viewport: { width: 1600, height: 900 } });
  await openSaved(page);
  await composer(page).fill("свет");
  await composer(page).press("ControlOrMeta+a");
  await button(page, "Плагины").click();
  await openAdded(page, "Волна");
  await page.locator('input[type="range"]').first().press("End");
  await button(page, "Применить").click();
  await expect(page.locator(".plugin-library")).toHaveCount(0);
  await expect(messages(page)).toHaveCount(0);
  await expect(code(page)).toContainText("свет");
  await page.keyboard.insertText(" рядом ");
  for (const name of ["Счётчик", "Открытка"]) {
    await button(page, "Плагины").click();
    await openAdded(page, name);
    await button(page, "Применить").click();
  }
  await button(page, "Предпросмотр").click();
  await expect(preview(page).locator("body")).toContainText("свет рядом Нравится");
  await preview(page).locator("button").click();
  await expect(preview(page).locator("b")).toHaveText("1");
  await expect(preview(page).locator("section")).toContainText("С днём рождения!");
  await button(page, "Отправить").click();
  await expect(output(page).locator("b")).toHaveText("0");
  await expect(chatItem(page, saved)).not.toContainText("getElementById");
  if (process.env.E2E_ENCRYPTED_WEB_CHAT === "true") {
    const id = await chatItem(page, saved).getAttribute("data-chat-id");
    const token = await page.evaluate(() => localStorage.getItem("access_token"));
    const res = await page.request.get("/api/messenger/chats/" + id + "/messages", {
      headers: { Authorization: "Bearer " + token },
    });
    expect(await res.json()).toMatchObject([{ message_type: "interactive", encrypted_content: "e2ee" }]);
  }
  await reloadSignedIn(page);
  await openSaved(page);
  await expect(output(page).locator("span")).toHaveText("свет");
  expect(
    await output(page)
      .locator("span")
      .evaluate((el) => el.getAnimations()[0].effect.getTiming().duration),
  ).toBe(200);
  await output(page).locator("button").click();
  await expect(output(page).locator("b")).toHaveText("1");
  await expect(button(page, "Код в черновик")).toHaveCount(0);
  await expect(button(page, "Свернуть")).toHaveCount(0);
  await output(page).locator("button").click({ button: "right" });
  await expect(page.locator("#msg-ctx-menu")).toBeInViewport({ ratio: 1 });
  await button(page, "Свернуть").click();
  await expect(messages(page).locator("iframe")).toHaveCount(0);
  await expect(messages(page)).toContainText("свет рядом");
  await messages(page).locator(".message-text").click({ button: "right" });
  await button(page, "Показать").click();
  await expect(output(page).locator("b")).toHaveText("0");
  await messages(page).locator(".message-meta").click({ button: "right" });
  await button(page, "Код в черновик").click();
  await expect(code(page)).toContainText("<section");
});

// A frame can have a transparent computed background but still paint an opaque canvas.
async function framePixel(frame) {
  const png = await frame.screenshot();
  return frame.page().evaluate(
    async (bytes) => {
      const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
      const canvas = new OffscreenCanvas(1, 1);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, image.width - 6, 6, 1, 1, 0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      return "rgb(" + [r, g, b].join(", ") + ")";
    },
    [...png],
  );
}

test("saving a composed counter as a template preserves independent nested contexts", async ({ app }) => {
  const page = await app.newPage(await app.createAccount("nested"));
  await openSaved(page);
  await button(page, "Плагины").click();
  await openAdded(page, "Счётчик");
  await button(page, "Применить").click();
  await button(page, "Плагины").click();
  await button(page, "Создать стикер").click();
  await page.getByLabel("Название", { exact: true }).fill("Копия");
  await button(page, "Выпустить v1").click();
  await template(page, "Копия").click();
  await button(page, "Применить").click();
  await button(page, "Отправить").click();
  const buttons = output(page).locator("button");
  await expect(buttons).toHaveCount(2);
  await buttons.last().click();
  await expect(buttons.locator("b")).toHaveText(["0", "1"]);
  await buttons.first().click();
  await expect(buttons.locator("b")).toHaveText(["1", "1"]);
});

test("plugin background follows the bubble unless the document specifies a color", async ({ app }) => {
  const page = await app.newPage(await app.createAccount("surface"), {
    viewport: { width: 390, height: 800 },
  });
  await openSaved(page);
  for (const css of ["", "body { background: #e46432; }"]) {
    await button(page, "Редактор кода").click();
    await source(page, "HTML", "<span>Test</span>");
    if (css) await source(page, "CSS", css);
    await button(page, "Отправить").click();
    const bubble = messages(page).last().locator(".message-bubble");
    const frame = bubble.locator("iframe");
    await expect(frame.contentFrame().locator("span")).toHaveText("Test");
    const expected = css
      ? "rgb(228, 100, 50)"
      : await bubble.evaluate((el) => getComputedStyle(el).backgroundColor);
    await expect.poll(() => framePixel(frame)).toBe(expected);
    await frame.contentFrame().locator("span").click({ button: "right" });
    await expect(page.locator("#msg-ctx-menu")).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(page.locator("#msg-ctx-menu")).toBeHidden();
  }
});

test("message frames fit their content and only scroll when requested", async ({ app }) => {
  const page = await app.newPage(await app.createAccount("frames"), {
    viewport: { width: 494, height: 800 },
  });
  await openSaved(page);
  await button(page, "Редактор кода").click();
  await source(page, "HTML", "<div>Привет</div>");
  await source(page, "CSS", "body { width: 100%; margin-block: 10px } div { height: 24px }");
  await button(page, "Отправить").click();

  const body = output(page).locator("body");
  await expect(body).toHaveText("Привет");
  await expect(body).toHaveCSS("overflow", "hidden");
  await expect.poll(() => body.evaluate(() => document.documentElement.scrollWidth === innerWidth)).toBe(true);
  const height = () => body.evaluate(() => innerHeight);
  await expect.poll(height).toBe(56); // 24px of content, 12px of padding and 20px of margins
  await body.evaluate((el) => { el.style.margin = "0"; });
  await expect.poll(height).toBe(36);

  await body.evaluate((el) => {
    el.style.overflowY = "auto";
    el.firstElementChild.style.height = "500px";
  });
  await expect.poll(height).toBe(380);
  await expect.poll(() => body.evaluate(() => {
    window.scrollTo(0, 40);
    return window.scrollY;
  })).toBe(40);
});

test("source tabs, sandbox boundaries and literal text in a narrow viewport", async ({ app }) => {
  const page = await app.newPage(await app.createAccount("source"), {
    viewport: { width: 390, height: 844 },
  });
  await openSaved(page);
  await expect(page.locator("#chat-list")).toBeHidden();
  await button(page, "К списку чатов").click();
  await expect(page.locator("#chat-list")).toBeVisible();
  await expect(page.locator("#chat-main")).toBeHidden();
  await openChat(page, saved);
  const literal = "<script>throw 1</script>";
  await composer(page).fill(literal);
  await button(page, "Send").click();
  await expect(output(page).locator("body")).toHaveText(literal);
  await expect(output(page).locator("body")).toContainText(literal, { useInnerText: true });
  await button(page, "Редактор кода").click();
  await button(page, "Плагины").click();
  await expect(page.locator(".plugin-library")).toBeInViewport({ ratio: 0.99 });
  const panel = page.locator(".plugin-library");
  const field = await code(page).boundingBox();
  expect((await panel.boundingBox()).y).toBeGreaterThanOrEqual(field.y + field.height - 1);
  await page.setViewportSize({ width: 1028, height: 720 });
  await expect(page.locator("#chat-list")).toBeVisible();
  await expect(button(page, "К списку чатов")).toBeHidden();
  const wideField = await code(page).boundingBox();
  expect((await panel.boundingBox()).x).toBeGreaterThanOrEqual(wideField.x + wideField.width - 1);
  await page.setViewportSize({ width: 510, height: 720 });
  await expect(page.locator("#chat-list")).toBeHidden();
  await expect(button(page, "К списку чатов")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await openAdded(page, "Волна");
  await expect(button(page, "Применить")).toBeDisabled();
  await button(page, "Закрыть плагины").click();
  await source(page, "HTML", "<strong>Demo</strong>");
  await source(page, "CSS", "strong { color: lime; }");
  await source(
    page,
    "JavaScript",
    `const out = document.querySelector("strong");
    try { parent.document.title; } catch { out.textContent += " isolated"; }
    try { localStorage.length; } catch { out.textContent += " private"; }
    fetch("/api/auth/me").catch(() => out.textContent += " offline");`,
  );
  await button(page, "Предпросмотр").click();
  await expect(preview(page).locator("strong")).toHaveText("Demo isolated private offline");
  await expect(preview(page).locator("strong")).toHaveCSS("color", "rgb(0, 255, 0)");
  await expect(button(page, "Отправить")).toBeInViewport({ ratio: 1 });
  await button(page, "Отправить").click();
  await expect(output(page).last().locator("strong")).toHaveText("Demo isolated private offline");
  await expect(page.locator("#chat-messages iframe").last()).toHaveAttribute("sandbox", "allow-scripts");
});

test("send checks all three tabs without running the draft or opening preview", async ({ app }) => {
  const page = await app.newPage(await app.createAccount("static"));
  await openSaved(page);
  await button(page, "Редактор кода").click();
  const send = button(page, "Отправить");
  const error = page.locator(".document-composer [role=alert]");
  await source(page, "HTML", "<b>Работает</b>");
  await expect(send).toBeEnabled();
  await source(page, "HTML", "<b>Ошибка</i>");
  await expect(send).toBeDisabled();
  await expect(error).toContainText("HTML");
  await expect(page.locator(".cm-lintRange-error")).toBeVisible();
  await source(page, "HTML", "<b>Работает</b>");
  await expect(send).toBeEnabled();
  await source(page, "CSS", "b { color: red;");
  await page.getByRole("tab", { name: "JavaScript" }).click();
  await expect(error).toContainText("CSS");
  await expect(send).toBeDisabled();
  await source(page, "CSS", "b { color: red; }");
  await source(page, "JavaScript", "const value = 1;\nconst value = 2;");
  await expect(error).toContainText("JavaScript — строка 2");
  await expect(send).toBeDisabled();
  await button(page, "Предпросмотр").click();
  await expect(send).toBeDisabled();
  await button(page, "Закрыть предпросмотр").click();
  await expect(send).toBeDisabled();
  await expect(page.locator(".cm-lintRange-error")).toBeVisible();
  await source(page, "JavaScript", "document.querySelector('b').textContent = 'Готово'");
  await expect(send).toBeEnabled();
  await expect(error).toHaveCount(0);
  await expect(page.locator(".document-composer iframe")).toHaveCount(0);
  await expect(messages(page)).toHaveCount(0);
  await send.click();
  await expect(output(page).locator("b")).toHaveText("Готово");
});

test("runtime errors stop only the affected message and restart from its original source", async ({ app }) => {
  const page = await app.newPage(await app.createAccount("restart"), {
    viewport: { width: 390, height: 800 },
  });
  await openSaved(page);
  await button(page, "Редактор кода").click();
  await source(page, "HTML", "<button id='count'>0</button><button id='fail'>Ошибка</button>");
  await source(
    page,
    "JavaScript",
    [
      "const count = document.querySelector('#count');",
      "count.onclick = () => ++count.textContent;",
      "document.querySelector('#fail').onclick = () => { throw Error('button failed') };",
      "count.ondblclick = () => Promise.reject(new Error('promise failed'));",
    ].join("\n"),
  );
  await button(page, "Отправить").click();
  const message = messages(page).first();
  const id = await message.getAttribute("data-message-id");
  const count = output(page).locator("#count");
  const alert = message.getByRole("alert");
  const restart = message.getByRole("button", { name: "Перезапустить" });
  await count.click();
  await expect(count).toHaveText("1");
  await output(page).locator("#fail").click();
  await expect(alert).toContainText("Ошибка выполнения");
  await expect(alert).toContainText("button failed");
  await expect(alert).toContainText("строка 3");
  await expect(message.locator("iframe")).toHaveCount(0);
  await restart.click();
  await expect(count).toHaveText("0");
  await expect(alert).toHaveCount(0);
  await count.dblclick();
  await expect(alert).toContainText("promise failed");
  await restart.click();
  await expect(count).toHaveText("0");
  await expect(message.locator("iframe")).toHaveAttribute("sandbox", "allow-scripts");
  await expect(message).toHaveAttribute("data-message-id", id);
  await expect(messages(page)).toHaveCount(1);
});

test("live preview keeps typing focus and recovers from syntax errors in each tab", async ({ app }) => {
  const page = await app.newPage(await app.createAccount("live"), { viewport: { width: 390, height: 800 } });
  await openSaved(page);
  await button(page, "Редактор кода").click();
  await button(page, "Предпросмотр").click();
  const error = page.locator(".document-preview [role=alert]");
  const mark = page.locator(".cm-lintRange-error");
  await expect(error).toContainText("Добавьте HTML или JavaScript");
  await expect(code(page)).toBeFocused();
  await page.keyboard.insertText("<b>Первый</b>");
  await expect(preview(page).locator("b")).toHaveText("Первый");
  await expect(code(page)).toBeFocused();
  await source(page, "HTML", "<b>Второй</i>");
  await expect(error).toContainText("HTML");
  await expect(mark).toBeVisible();
  await expect(preview(page).locator("b")).toHaveText("Первый");
  await source(page, "HTML", "<b>Второй");
  await expect(error).toContainText("Пропущен закрывающий тег </b>");
  await expect(preview(page).locator("b")).toHaveText("Первый");
  await source(page, "HTML", "<b>Второй</b>");
  await expect(preview(page).locator("b")).toHaveText("Второй");
  await expect(error).toHaveCount(0);
  await expect(mark).toHaveCount(0);
  await source(page, "CSS", "b { color: red;");
  await expect(error).toContainText("CSS");
  await expect(mark).toBeVisible();
  await page.keyboard.insertText(" }");
  await expect(preview(page).locator("b")).toHaveCSS("color", "rgb(255, 0, 0)");
  await source(page, "JavaScript", "const value = 5;\nconst = 2;");
  await expect(error).toContainText("JavaScript — строка 2");
  await expect(mark).toBeVisible();
  await source(page, "JavaScript", "document.querySelector('b').textContent = 'Готово'");
  await expect(preview(page).locator("b")).toHaveText("Готово");
  await expect(error).toHaveCount(0);
  await expect(code(page)).toBeFocused();
  await button(page, "Закрыть предпросмотр").click();
  await expect(page.locator(".document-preview")).toHaveCount(0);
  await expect(messages(page)).toHaveCount(0);
});

test("a failing script leaves the previous interactive preview running", async ({ app }) => {
  const page = await app.newPage(await app.createAccount("livejs"));
  await openSaved(page);
  await button(page, "Редактор кода").click();
  await source(page, "HTML", "<button>0</button>");
  await source(
    page,
    "JavaScript",
    "const b = document.querySelector('button'); b.onclick = () => ++b.textContent;",
  );
  await button(page, "Предпросмотр").click();
  const counter = preview(page).locator("button");
  await counter.click();
  await expect(counter).toHaveText("1");
  await source(page, "JavaScript", "document.body.replaceChildren();\nthrow Error('preview failed')");
  const error = page.locator(".document-preview [role=alert]");
  await expect(error).toContainText("preview failed");
  await expect(button(page, "Отправить")).toBeEnabled();
  await expect(error).toContainText("строка 2");
  await expect(counter).toHaveText("1");
  await counter.click();
  await expect(counter).toHaveText("2");
  await source(page, "JavaScript", "document.querySelector('button').textContent = 3");
  await expect(counter).toHaveText("3");
  await expect(error).toHaveCount(0);
  await expect(page.locator(".document-preview iframe")).toHaveCount(1);
});

test("the sticker page previews edits independently and returns to the message on a narrow screen", async ({
  app,
}) => {
  const page = await app.newPage(await app.createAccount("sticker"), {
    viewport: { width: 390, height: 844 },
  });
  await openSaved(page);
  await button(page, "Редактор кода").click();
  await source(page, "HTML", "<b>Черновик сообщения</b>");
  await button(page, "Плагины").click();
  await button(page, "Создать стикер").click();
  const editor = page.getByRole("region", { name: "Редактор плагина" });
  await expect(editor).toBeVisible();
  await expect(page.locator(".chat-layout")).toBeHidden();
  await expect(editor.locator(".cm-content")).toHaveText("<b>Черновик сообщения</b>");
  await source(page, "HTML", "<b>{{text}}</b>");
  await editor.getByLabel("Текст", { exact: true }).fill("Проба");
  await expect(preview(editor).locator("b")).toHaveText("Проба");
  await source(page, "JavaScript", "const = ");
  await expect(editor.getByRole("alert")).toBeVisible();
  await expect(preview(editor).locator("b")).toHaveText("Проба");
  await source(page, "JavaScript", 'document.querySelector("b").textContent = "Готово"');
  await expect(preview(editor).locator("b")).toHaveText("Готово");
  await expect(editor.getByRole("alert")).toHaveCount(0);
  await button(page, "Вернуться к библиотеке").click();
  await expect(button(page, "Создать стикер")).toBeVisible();
  await expect(code(page)).toHaveText("<b>Черновик сообщения</b>");
  await expect(messages(page)).toHaveCount(0);
});

test("a server template applies once, escapes text and remains editable as source", async ({ app }) => {
  const page = await app.newPage(await app.createAccount("template"));
  await openSaved(page);
  await button(page, "Редактор кода").click();
  await source(page, "HTML", '<em id="{{id}}">{{text}}</em>');
  await source(page, "CSS", "#{{id}} { color: {{color}}; }");
  await button(page, "Плагины").click();
  await button(page, "Создать стикер").click();
  await page.getByLabel("Название").fill("Курсив");
  await expect(page.locator(".plugin-page .uniform input[type=text]")).toHaveCount(1);
  await button(page, "Выпустить v1").click();
  await expect(button(page, "Курсив")).toBeVisible();
  await expect(messages(page)).toHaveCount(0);
  await reloadSignedIn(page);
  await openSaved(page);
  await button(page, "Плагины").click();
  await button(page, "Курсив").click();
  await page.locator('.uniform input[type="text"]').fill("<strong>Привет</strong>");
  await button(page, "Применить").click();
  await expect(code(page)).not.toContainText("{{");
  await expect(page.locator(".uniform")).toHaveCount(0);
  await button(page, "Предпросмотр").click();
  await expect(preview(page).locator("em")).toHaveText("<strong>Привет</strong>");
  await expect(preview(page).locator("strong")).toHaveCount(0);
  await button(page, "Закрыть предпросмотр").click();
  await source(page, "JavaScript", "throw Error('error in my document')");
  await button(page, "Предпросмотр").click();
  await expect(page.locator(".plugin-error")).toContainText("error in my document");
  await button(page, "Закрыть предпросмотр").click();
  await source(page, "JavaScript", "document.querySelector('em').textContent = 'Готово'");
  await button(page, "Отправить").click();
  await expect(output(page).locator("em")).toHaveText("Готово");
});
