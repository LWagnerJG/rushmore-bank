"use client";

import { useState } from "react";

/** Compact, collapsible list — score reveal only (after voting). */
export function HonorableMentions({ items }: { items: string[] }) {
  const [open, setOpen] = useState(false);
  if (!items.length) return null;

  return (
    <div className="honorable-mentions">
      <button
        type="button"
        className="honorable-mentions-toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="honorable-mentions-label">Honorable mentions</span>
        <span className="honorable-mentions-count tabular-nums">
          {items.length}
        </span>
        <span className="honorable-mentions-caret" aria-hidden="true">
          {open ? "▴" : "▾"}
        </span>
      </button>
      {open ? (
        <ol className="honorable-mentions-list">
          {items.map((text, i) => (
            <li key={`${i}-${text}`}>
              <span className="honorable-mentions-rank tabular-nums">
                {i + 1}
              </span>
              <span className="honorable-mentions-text">{text}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
