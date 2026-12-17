import { useEffect, useRef, useState } from "react";
import DocumentFrame from "./DocumentFrame.jsx";

export default function SavedDocument({ source, onMenu }) {
  const root = useRef(null);
  const [visible, setVisible] = useState(false);
  const [height, setHeight] = useState(46);
  useEffect(() => {
    const element = root.current;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) setHeight(element.offsetHeight);
        setVisible(entry.isIntersecting);
      },
      { root: element.closest(".chat-messages"), rootMargin: "160px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="saved-surface" ref={root} style={{ minHeight: visible ? undefined : height }}>
      {visible ? <DocumentFrame source={source} onMenu={onMenu} /> : source.preview}
    </div>
  );
}
