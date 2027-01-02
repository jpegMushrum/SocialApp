import {
  composer, expect, login, messages, openChat, reloadSignedIn, showChats, socketConnected, test,
} from "./fixtures.js";

async function openSaved(page) {
  await showChats(page);
  await openChat(page, "Saved Messages");
}

async function submit(page, text) {
  await composer(page).fill(text);
  await composer(page).press("Enter");
}

test("a lost acknowledgement survives reload without a second message", async ({ app }) => {
  const page = await app.newPage();
  const attempts = [];
  let dropped = false;
  await page.routeWebSocket("**/api/messenger/ws?*", socket => {
    const server = socket.connectToServer();
    socket.onMessage(data => {
      if (JSON.parse(data).type === "send_message") attempts.push(data);
      server.send(data);
    });
    server.onMessage(data => {
      // Simulate losing the connection immediately after the database commit.
      if (attempts.length === 1 && JSON.parse(data).type === "new_message") return;
      if (!dropped && JSON.parse(data).type === "message_result") {
        dropped = true;
        return;
      }
      socket.send(data);
    });
  });
  await login(page, await app.createAccount("lostack"));
  await openSaved(page);
  await submit(page, "durable delivery");
  await expect.poll(() => dropped).toBe(true);
  await expect(page.locator(".outgoing")).toHaveCount(1);
  const payload = JSON.parse(attempts[0]);
  expect(payload.request_id).toBeTruthy();
  if (payload.device_ciphertexts) {
    const saved = await page.evaluate(() => Object.entries(localStorage)
      .filter(([key]) => key.startsWith("diffract:outbox:")));
    expect(saved).toHaveLength(1);
    expect(JSON.stringify(saved)).not.toContain("durable delivery");
  }
  await reloadSignedIn(page);
  await openSaved(page);
  await expect.poll(() => attempts.length).toBe(2);
  expect(attempts[1]).toBe(attempts[0]);
  await expect(page.locator(".outgoing")).toHaveCount(0);
  await reloadSignedIn(page);
  await openSaved(page);
  await expect(messages(page)).toHaveCount(1);
  await expect(messages(page).frameLocator("iframe").locator("body")).toContainText("durable delivery");
  expect(attempts).toHaveLength(2);
});

test("the sender's live copy replaces its pending bubble even without an ACK", async ({ app }) => {
  const page = await app.newPage();
  await page.routeWebSocket("**/api/messenger/ws?*", socket => {
    const server = socket.connectToServer();
    server.onMessage(data => {
      if (JSON.parse(data).type !== "message_result") socket.send(data);
    });
  });
  await login(page, await app.createAccount("echo"));
  await openSaved(page);
  await submit(page, "once");
  await expect(messages(page)).toHaveCount(1);
  await expect(page.locator(".outgoing")).toHaveCount(0);
});

test("reconnect renews an expired token and flushes offline sends", async ({ app }) => {
  const page = await app.newPage(await app.createAccount("offline"));
  await Promise.all([page.waitForResponse("**/api/plugins/default"), openSaved(page)]);
  await page.context().setOffline(true);
  await expect(page.locator("#chat-header")).toContainText("Reconnecting");
  await submit(page, "queued offline");
  await expect(page.locator('[data-delivery="queued"]')).toContainText("queued offline");
  await page.evaluate(() => localStorage.setItem("access_token", "expired"));
  const refreshed = page.waitForResponse(res => res.url().endsWith("/auth/refresh"));
  await Promise.all([socketConnected(page), page.context().setOffline(false)]);
  expect((await refreshed).ok()).toBe(true);
  await expect(page.locator("#chat-header")).not.toContainText("Reconnecting");
  await expect(page.locator(".outgoing")).toHaveCount(0);
  await expect(messages(page)).toHaveCount(1);
  await expect(messages(page).frameLocator("iframe").locator("body")).toContainText("queued offline");
});

test("a failed send retries the same request on demand", async ({ app }) => {
  const page = await app.newPage();
  const attempts = [];
  await page.routeWebSocket("**/api/messenger/ws?*", socket => {
    const server = socket.connectToServer();
    socket.onMessage(data => {
      const msg = JSON.parse(data);
      if (msg.type === "send_message") {
        attempts.push(msg.request_id);
        if (attempts.length === 1) {
          socket.send(JSON.stringify({ type: "message_result", request_id: msg.request_id, ok: false }));
          return;
        }
      }
      server.send(data);
    });
  });
  await login(page, await app.createAccount("retry"));
  await openSaved(page);
  await submit(page, "manual retry");
  await page.locator(".outgoing").getByRole("button", { name: "Retry" }).click();
  await expect(page.locator(".outgoing")).toHaveCount(0);
  await expect(messages(page)).toHaveCount(1);
  expect(attempts).toEqual([expect.any(String), attempts[0]]);
});

test("scrolling loads earlier messages in order and preserves the visible row", async ({ app }) => {
  test.skip(process.env.E2E_ENCRYPTED_WEB_CHAT === "true", "plain history seed");
  const page = await app.newPage(await app.createAccount("history"));
  await showChats(page);
  const id = await page.locator(".chat-item[data-saved]").getAttribute("data-chat-id");
  await page.evaluate(chat_id => new Promise((resolve, reject) => {
    const query = new URLSearchParams({ token: localStorage.getItem("access_token") });
    const socket = new WebSocket("ws://" + location.host + "/api/messenger/ws?" + query);
    let count = 0;
    socket.onopen = () => {
      for (let i = 0; i < 57; i++) {
        socket.send(JSON.stringify({
          type: "send_message", request_id: crypto.randomUUID(), chat_id,
          encrypted_content: "row " + i, nonce: "n",
        }));
      }
    };
    socket.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (msg.type !== "message_result") return;
      if (!msg.ok) reject(new Error("history seed failed"));
      if (++count === 57) {
        socket.close();
        resolve();
      }
    };
  }), id);
  await openChat(page, "Saved Messages");
  await expect(messages(page)).toHaveCount(50);
  const anchor = messages(page).filter({ has: page.getByText("row 10", { exact: true }) });
  const top = await anchor.evaluate(el => {
    el.parentElement.scrollTop = 0;
    return el.getBoundingClientRect().top;
  });
  await expect(messages(page)).toHaveCount(57);
  await expect(messages(page).locator(".message-text")).toHaveText(
    Array.from({ length: 57 }, (_, i) => "row " + i),
  );
  expect(Math.abs((await anchor.boundingBox()).y - top)).toBeLessThan(2);
});
