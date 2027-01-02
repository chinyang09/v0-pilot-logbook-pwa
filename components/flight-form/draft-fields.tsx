"use client";

/** Text typed into a flight: each field answers the key itself and commits to the form in a transition. */

import type React from "react";
import { useState, startTransition } from "react";
import { cn } from "@/lib/utils";
import { afterPrefill } from "@/lib/utils/flight-seed";

/**
 * A text field that answers the KEY, not the form.
 *
 * Each keystroke used to set the whole form's state, so the field could only
 * show the new character once all ~50 rows had re-rendered — ~140ms of main
 * thread per key at a 4× throttle, i.e. typing that visibly trailed the finger.
 * The field now shows its own draft at once and hands the value to the form
 * inside a TRANSITION, which React renders interruptibly: a quick run of keys
 * is one form render, not one per key.
 *
 * While focused the draft is what is shown; unfocused, the form's value (so a
 * clear, an OCR fill or a pulled edit lands as before). Between the two, the
 * draft holds until the form has caught up with it, or a blur straight after
 * the last key would flash the value from before it. The unmount flush saves
 * the COMMITTED form state, and a transition commits within a frame or two of
 * the key — long before a tap on Back.
 */
function useDraftText(value: string, commit: (next: string) => void, prefill?: string) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  const [awaiting, setAwaiting] = useState(false);
  if (awaiting && value === draft) setAwaiting(false);
  return {
    value: focused || awaiting ? draft : value,
    onFocus: () => {
      // An empty field may start with a prefix (the airline) — shown while
      // focused, committed only once something is typed after it.
      if (!awaiting) setDraft(value === "" && prefill ? prefill : value);
      setFocused(true);
    },
    onBlur: () => setFocused(false),
    change: (typed: string) => {
      const next = afterPrefill(draft, typed, prefill);
      setDraft(next);
      setAwaiting(true);
      startTransition(() => commit(next));
    },
  };
}

/** A single-line text input on `useDraftText`. `transform` shapes what is typed (upper case). */
export function DraftInput({
  value,
  onCommit,
  transform,
  prefill,
  ref,
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onCommit: (next: string) => void;
  transform?: (raw: string) => string;
  /** Shown in an EMPTY field on focus, committed only once more is typed. */
  prefill?: string;
  ref?: React.Ref<HTMLInputElement>;
}) {
  const draft = useDraftText(value, onCommit, prefill);
  return (
    <input
      {...props}
      ref={ref}
      value={draft.value}
      onFocus={draft.onFocus}
      onBlur={draft.onBlur}
      onChange={(e) => draft.change(transform ? transform(e.target.value) : e.target.value)}
    />
  );
}

/**
 * Remarks: multi-line, growing with what is written — and sized by CSS, not
 * by script. A hidden copy of the text shares the textarea's grid cell, so the
 * cell is as tall as the text and the textarea stretches to it. The old
 * `height = auto; height = scrollHeight` fit was a forced layout of the whole
 * app on every keystroke (`field-sizing: content` would do it in one line, but
 * one engine lacks it, and the look must not depend on the engine).
 */
export function RemarksField({ value, onCommit }: { value: string; onCommit: (next: string) => void }) {
  const draft = useDraftText(value, onCommit);
  const text = "block w-full text-base leading-snug [grid-area:1/1] whitespace-pre-wrap break-words";
  return (
    <div className="grid">
      {/* The trailing space gives a final empty line its height. */}
      <div aria-hidden className={cn(text, "invisible min-h-[2lh]")}>
        {draft.value + " "}
      </div>
      <textarea
        aria-label="Remarks"
        placeholder="Add"
        rows={2}
        value={draft.value}
        onFocus={draft.onFocus}
        onBlur={draft.onBlur}
        onChange={(e) => draft.change(e.target.value)}
        className={cn(
          text,
          "h-full resize-none overflow-hidden bg-transparent text-foreground outline-none placeholder:text-muted-foreground",
        )}
      />
    </div>
  );
}

export const toUpper = (raw: string) => raw.toUpperCase();
