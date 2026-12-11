"use client";

import { formatDateLabel } from "@/lib/time";

/**
 * A tappable date field with a visible placeholder. It shows "Select a date" until a date is chosen
 * (nothing is picked by default). The native date input sits invisibly on top, so tapping anywhere opens
 * the phone's date picker and the layout never breaks.
 */
export default function DateField(props: {
  value: string;
  min?: string;
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  const { value, min, placeholder = "Select a date", onChange } = props;
  return (
    <label className="date-field">
      <span className={value ? "df-val" : "df-ph"}>{value ? formatDateLabel(value) : placeholder}</span>
      <span aria-hidden="true">📅</span>
      <input
        type="date"
        value={value}
        min={min}
        aria-label={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onClick={(e) => {
          try {
            (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
          } catch {
            /* some browsers only open the picker from their own control */
          }
        }}
      />
    </label>
  );
}
