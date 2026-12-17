import { useEffect, useRef, type ReactNode } from "react";

const focusable =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

export function Dialog({
  title,
  children,
  onClose,
  wide = false,
  initialSelector,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  initialSelector?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const previous = document.activeElement as HTMLElement | null;
    const items = () => [...node.querySelectorAll<HTMLElement>(focusable)];
    const preferred = initialSelector
      ? node.querySelector<HTMLElement>(initialSelector)
      : null;
    (preferred ?? items()[0])?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close.current();
        return;
      }
      if (event.key !== "Tab") return;
      const list = items();
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    node.addEventListener("keydown", onKey);
    return () => {
      node.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, []);
  return (
    <div className="dialog-backdrop" onMouseDown={() => close.current()}>
      <div
        className="dialog"
        style={wide ? { width: "min(760px, 100%)" } : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        ref={ref}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="spread">
          <h2 id="dialog-title">{title}</h2>
          <button
            type="button"
            className="button quiet"
            onClick={() => close.current()}
          >
            Close
          </button>
        </div>
        <div className="stack" style={{ marginTop: 12 }}>
          {children}
        </div>
      </div>
    </div>
  );
}

export function Drawer({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const previous = document.activeElement as HTMLElement | null;
    node.querySelector<HTMLElement>("button")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close.current();
      }
    };
    node.addEventListener("keydown", onKey);
    return () => {
      node.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, []);
  return (
    <>
      <button
        type="button"
        className="scrim"
        aria-label="Close details"
        onClick={() => close.current()}
      />
      <aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-title"
        ref={ref}
      >
        <div className="spread">
          <h2 id="drawer-title">{title}</h2>
          <button
            type="button"
            className="button quiet"
            onClick={() => close.current()}
          >
            Close
          </button>
        </div>
        <div className="stack" style={{ marginTop: 16 }}>
          {children}
        </div>
      </aside>
    </>
  );
}
