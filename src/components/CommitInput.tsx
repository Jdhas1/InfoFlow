import { useEffect, useState, type InputHTMLAttributes } from "react";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "defaultValue" | "onChange"> & {
  value: string;
  /** Called with the new text when the person leaves the box or presses Enter, only if it changed. */
  onCommit: (text: string) => void;
};

/**
 * A text box that saves when you leave it or press Enter (like the prototype's onChange),
 * rather than on every keystroke. Escape puts the old text back.
 */
export function CommitInput({ value, onCommit, onKeyDown, onBlur, ...rest }: Props) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => {
    if (text !== value) onCommit(text);
  };
  return (
    <input
      type="text"
      {...rest}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={(e) => {
        commit();
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setText(value);
        onKeyDown?.(e);
      }}
    />
  );
}
