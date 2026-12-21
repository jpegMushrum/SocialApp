import { composer, expect, openChat, showChats, test } from "./fixtures.js";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const code = (page) => page.locator(".cm-content");
const options = (page) => page.locator(".cm-tooltip-autocomplete");
const tab = (page, name) => page.getByRole("tab", { name, exact: true });

async function openEditor(page) {
  await showChats(page);
  await openChat(page, "Избранное");
  await button(page, "Редактор кода").click();
  await expect(code(page)).toBeVisible();
}

async function accept(page, expected) {
  await expect(options(page).locator('[aria-selected="true"]')).toContainText(expected);
  await page.keyboard.press("Enter");
  await expect(options(page)).toBeHidden();
}

test("Chats preloads the editor once without mounting it", async ({ app }) => {
  const page = await app.newPage(await app.createAccount("prefetch"));
  const loads = () =>
    page.evaluate(
      () =>
        performance
          .getEntriesByType("resource")
          .filter((entry) => entry.name.includes("/editor/DocumentComposer")).length,
    );
  expect(await loads()).toBe(0);
  await showChats(page);
  await expect.poll(loads).toBe(1);
  await expect(page.locator(".cm-editor")).toHaveCount(0);
  await openChat(page, "Избранное");
  await button(page, "Редактор кода").click();
  await expect(code(page)).toBeVisible();
  expect(await loads()).toBe(1);
});

test("clearing a message empties all tabs and keeps the editor ready for input", async ({ app }) => {
  const page = await app.newPage(await app.createAccount("clear"), { viewport: { width: 320, height: 760 } });
  await showChats(page);
  await openChat(page, "Избранное");
  await expect(page.getByTitle("Attach", { exact: true })).toHaveCount(0);
  await button(page, "Редактор кода").click();
  await expect(code(page)).toBeFocused();
  await page.keyboard.insertText("<b>test</b>");
  await tab(page, "CSS").click();
  await page.keyboard.insertText("b { color: red }");
  await tab(page, "JavaScript").click();
  await page.keyboard.insertText("const value = 5");
  await button(page, "Предпросмотр").click();
  const preview = page.locator('iframe[title="Предпросмотр"]');
  await expect(preview).toBeVisible();
  await expect(button(page, "Отправить")).toBeInViewport({ ratio: 1 });
  await button(page, "Очистить всё").click();
  await expect(preview).toHaveCount(0);
  await expect(code(page)).toBeFocused();
  await expect(tab(page, "JavaScript")).toHaveAttribute("aria-selected", "true");
  for (const name of ["JavaScript", "CSS", "HTML"]) {
    await tab(page, name).click();
    await expect(code(page).locator(".cm-placeholder")).toBeVisible();
  }
  await expect(button(page, "Отправить")).toBeDisabled();
  await page.keyboard.insertText("fresh");
  await button(page, "Отправить").click();
  await expect(page.frameLocator(".message iframe").locator("body")).toHaveText("fresh");
});

test("language suggestions, HTML selectors and template fields use the active tab", async ({ app }) => {
  const page = await app.newPage(await app.createAccount("complete"));
  await openEditor(page);
  await page.keyboard.type("<di");
  await expect(options(page)).toContainText("div");
  await page.keyboard.press("Escape");
  await expect(options(page)).toBeHidden();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText('<p id="headline" class="card badge">');
  await page.keyboard.type("{{te");
  await accept(page, "{{text}}");
  await expect(code(page)).toContainText(">{{text}}");
  await tab(page, "CSS").click();
  await page.keyboard.type(".ba");
  await accept(page, ".badge");
  await page.keyboard.type(", #he");
  await accept(page, "#headline");
  await page.keyboard.type(" { color: {{co");
  await accept(page, "{{color}}");
  await expect(code(page)).toHaveText(".badge, #headline { color: {{color}}}");
  await page.keyboard.type("; displ");
  await expect(options(page)).toContainText("display");
  await tab(page, "JavaScript").click();
  await page.keyboard.press("Control+Space");
  await expect(options(page)).toContainText("{{speed}}");
  await expect(options(page)).toContainText("{{text}}");
  await expect(options(page)).not.toContainText("{{selection}}");
  await page.keyboard.press("Escape");
  await page.keyboard.type("const waveSpeed = 1; wav");
  await accept(page, "waveSpeed");
  await expect(code(page)).toHaveText("const waveSpeed = 1; waveSpeed");
});

test("a failed lazy import leaves chat usable and can be retried", async ({ app }) => {
  const page = await app.newPage(await app.createAccount("retry"));
  const module = "**/editor/DocumentComposer.jsx*";
  await page.route(module, (route) => route.abort());
  await showChats(page);
  await openChat(page, "Избранное");
  await composer(page).fill("original");
  await button(page, "Редактор кода").click();
  await expect(page.locator(".editor-failure")).toBeVisible();
  await expect(page.locator("#chat-header")).toContainText("Избранное");
  await page.unroute(module);
  await button(page, "Повторить").click();
  await expect(code(page)).toHaveText("original");
});

test("a render failure is contained and retry restores all three buffers", async ({ app }) => {
  const page = await app.newPage(await app.createAccount("recover"));
  await page.route("**/editor/Library.jsx*", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: 'export default function Library(){throw new Error("Library failed")}',
    }),
  );
  await openEditor(page);
  await page.keyboard.insertText("<b>test</b>");
  await tab(page, "CSS").click();
  await page.keyboard.insertText("b {color:red}");
  await tab(page, "JavaScript").click();
  await page.keyboard.insertText("const value = 5");
  await button(page, "Плагины").click();
  await expect(page.locator(".editor-failure")).toBeVisible();
  await expect(page.locator("#chat-header")).toContainText("Избранное");
  await button(page, "Повторить").click();
  await expect(code(page)).toHaveText("const value = 5");
  await tab(page, "CSS").click();
  await expect(code(page)).toHaveText("b {color:red}");
  await tab(page, "HTML").click();
  await expect(code(page)).toHaveText("<b>test</b>");
});
