import { useEffect, useMemo, useState } from "react";
import { Dialog } from "./dialog.tsx";

export type Command = {
  id: string;
  label: string;
  detail: string;
  kind: "go" | "item";
  run: () => void;
};

export function CommandPalette({
  commands,
  onClose,
}: {
  commands: Command[];
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return commands
      .filter((command) => (needle ? true : command.kind === "go"))
      .filter((command) => {
        if (!needle) return true;
        return `${command.label} ${command.detail}`
          .toLowerCase()
          .includes(needle);
      })
      .slice(0, 12);
  }, [commands, query]);
  useEffect(() => setActive(0), [query]);
  return (
    <Dialog title="Jump to" onClose={onClose} initialSelector="#palette-search">
      <div className="palette">
        <input
          id="palette-search"
          type="search"
          placeholder="Screens, courses, assignments"
          aria-label="Search commands"
          aria-controls="palette-list"
          aria-activedescendant={
            visible[active] ? `command-${visible[active].id}` : undefined
          }
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive((current) => Math.min(visible.length - 1, current + 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((current) => Math.max(0, current - 1));
            } else if (event.key === "Enter" && visible[active]) {
              event.preventDefault();
              visible[active].run();
              onClose();
            }
          }}
        />
        <ul id="palette-list" role="listbox" aria-label="Commands">
          {visible.length ? (
            visible.map((command, index) => (
              <li key={command.id}>
                <button
                  id={`command-${command.id}`}
                  type="button"
                  role="option"
                  aria-selected={index === active}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => {
                    command.run();
                    onClose();
                  }}
                >
                  <span>{command.label}</span>
                  <small className="muted">{command.detail}</small>
                </button>
              </li>
            ))
          ) : (
            <li className="muted" style={{ padding: 10 }}>
              Nothing matches that search.
            </li>
          )}
        </ul>
      </div>
    </Dialog>
  );
}
