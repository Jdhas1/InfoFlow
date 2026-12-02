import { useState } from "react";

interface Props {
  placeholder: string;
  /** Called with the typed text on Enter (and on leaving the box when `addOnBlur`). */
  onAdd: (text: string) => void;
  list?: string;
  className?: string;
  "aria-label": string;
  addOnBlur?: boolean;
  "data-testid"?: string;
}

/** A small box for adding names: type, press Enter, and it clears. */
export function AddBox({ placeholder, onAdd, list, className, addOnBlur, ...rest }: Props) {
  const [text, setText] = useState("");
  const add = () => {
    if (text.trim()) onAdd(text);
    setText("");
  };
  return (
    <input
      type="text"
      className={`add-box${className ? ` ${className}` : ""}`}
      list={list}
      value={text}
      placeholder={placeholder}
      autoComplete="off"
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          add();
        }
      }}
      onBlur={() => { if (addOnBlur) add(); }}
      {...rest}
    />
  );
}
