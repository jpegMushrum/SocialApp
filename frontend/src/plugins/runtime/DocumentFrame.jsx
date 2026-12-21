import { useEffect, useRef, useState } from "react";
import bootstrap from "./frame.html?raw";
import runtime from "./plugin-api.js?bundle";

// A fixed data URL gives each sandbox an opaque origin without an app session.
const frameUrl = "data:text/html;charset=utf-8," + encodeURIComponent(bootstrap);
const denied = [
  "camera",
  "microphone",
  "geolocation",
  "display-capture",
  "clipboard-read",
  "clipboard-write",
  "payment",
  "fullscreen",
]
  .map((feature) => feature + " 'none'")
  .join("; ");

export default function DocumentFrame({
  source,
  title = "Интерактивное сообщение",
  onMenu,
  onReady,
  onError,
}) {
  const [height, setHeight] = useState(42);
  const [error, setError] = useState("");
  const channel = useRef(null);

  useEffect(() => () => channel.current?.close(), []);

  function start(event) {
    function fail(message, line, column) {
      channel.current?.close();
      if (onError) onError({ message, line, column });
      else setError(message);
    }

    // A second load indicates navigation. Never resend private content to a new document.
    if (channel.current) {
      const message = "Переход из документа запрещён";
      setError(message);
      fail(message);
      return;
    }
    const { port1, port2 } = new MessageChannel();
    channel.current = port1;
    const frame = event.currentTarget;
    let ready = false;
    port1.onmessage = ({ data }) => {
      if (onMenu && data?.type === "contextmenu") {
        const { x, y } = data;
        const rect = frame.getBoundingClientRect();
        if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > rect.width || y > rect.height)
          return;
        onMenu({ x: rect.left + x, y: rect.top + y });
      } else if (onMenu && data?.type === "dismiss") {
        onMenu(null);
      } else if (typeof data?.error === "string") {
        fail(
          data.error.slice(0, 180) || "Ошибка JavaScript",
          Number.isSafeInteger(data.line) && data.line > 0 ? data.line : undefined,
          Number.isSafeInteger(data.column) && data.column > 0 ? data.column : undefined,
        );
      } else if (Number.isFinite(data?.height)) {
        setHeight(Math.max(36, Math.min(380, data.height)));
        if (!ready) {
          ready = true;
          onReady?.();
        }
      }
    };
    const { html, css, js } = source;
    frame.contentWindow.postMessage({ html, css, js, runtime, menu: Boolean(onMenu) }, "*", [port2]);
  }

  if (error && onError) return null;
  if (error)
    return (
      <div role="alert" className="plugin-error">
        {error}
      </div>
    );
  return (
    <iframe
      className="plugin-frame"
      title={title}
      sandbox="allow-scripts"
      allow={denied}
      referrerPolicy="no-referrer"
      src={frameUrl}
      onLoad={start}
      style={{ height }}
    />
  );
}
