import { useEffect, useState, type InputHTMLAttributes } from "react";

type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "onChange" | "min" | "max"
> & {
  value: number;
  min: number;
  max: number;
  onCommit: (value: number) => void;
};

/**
 * A number field that keeps what the student types until it is a value in
 * range. Committing each keystroke through a clamp would turn "3" into the
 * minimum before "300" could be typed, and an empty field into a number.
 */
export function NumberInput({
  value,
  min,
  max,
  onCommit,
  onBlur,
  onFocus,
  ...props
}: Props) {
  const [draft, setDraft] = useState(String(value));
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setDraft(String(value));
  }, [value, editing]);
  return (
    <input
      {...props}
      type="number"
      min={min}
      max={max}
      value={draft}
      onFocus={(event) => {
        setEditing(true);
        onFocus?.(event);
      }}
      onChange={(event) => {
        const text = event.target.value;
        setDraft(text);
        const next = Number(text);
        if (text.trim() !== "" && Number.isFinite(next)) {
          if (next >= min && next <= max) onCommit(next);
        }
      }}
      onBlur={(event) => {
        setEditing(false);
        setDraft(String(value));
        onBlur?.(event);
      }}
    />
  );
}
