"use client";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import type { ActionResult } from "@/lib/action-result";

// A form for a server action: shows a pending button, asks for confirmation when needed,
// and reports the action's result inline instead of an error page.
export function ActionForm({ action, confirm, confirmIfChecked, confirmIfUnchecked, className = "stack", style, children }: {
  action: (formData: FormData) => Promise<ActionResult>;
  /** Ask before submitting. */
  confirm?: string;
  /** Only ask when this checkbox is ticked (e.g. "已审核"). */
  confirmIfChecked?: string;
  /** Only ask when this checkbox is unticked (e.g. turning off "使用中"). */
  confirmIfUnchecked?: string;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}) {
  const [state, formAction] = useActionState(async (previous: ActionResult, formData: FormData) => {
    const needsConfirm = confirm
      && (!confirmIfChecked || formData.get(confirmIfChecked) === "on")
      && (!confirmIfUnchecked || formData.get(confirmIfUnchecked) !== "on");
    if (needsConfirm && !window.confirm(confirm)) return previous;
    return action(formData);
  }, null);
  return <form action={formAction} className={className} style={style}>
    {children}
    {state && <p className={`notice ${state.ok ? "ok" : "error"}`} role="status">{state.ok ? "✓ " : "⚠ "}{state.message}</p>}
  </form>;
}

export function SubmitButton({ children, pendingText = "保存中…", className = "button", name, value }: {
  children: React.ReactNode; pendingText?: string; className?: string; name?: string; value?: string;
}) {
  const { pending } = useFormStatus();
  return <button className={className} disabled={pending} name={name} value={value}>{pending ? pendingText : children}</button>;
}

// Click to copy a suggested value into a field of the surrounding form.
export function SuggestFill({ field, value, label }: { field: string; value: string; label?: string }) {
  if (!value) return null;
  return <button type="button" className="chip" title="点击填入" onClick={event => {
    const input = event.currentTarget.form?.elements.namedItem(field);
    if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) { input.value = value; input.focus(); }
  }}>{label ? `${label}：` : ""}{value} ↵</button>;
}
