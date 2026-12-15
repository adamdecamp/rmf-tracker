"use client";
// "Draft with AI" under a control's implementation statement: asks the model server the administrator set up for a draft
// and puts it in the statement box, for the person to read, fix and save. Nothing is saved until they press Save.
import { useRef, useState } from "react";

export function AiDraftButton({ systemId, controlId, model }: { systemId: number; controlId: string; model: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const box = () => ref.current?.closest("form")?.querySelector<HTMLTextAreaElement>("textarea[name=impl_statement]") ?? null;
  async function draft() {
    const ta = box();
    if (!ta) return;
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(`/api/systems/${systemId}/controls/${encodeURIComponent(controlId)}/draft`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ current: ta.value }),
      });
      const j = (await r.json().catch(() => null)) as { ok?: boolean; text?: string; message?: string } | null;
      if (!r.ok || !j?.ok || !j.text) { setMsg({ ok: false, text: j?.message ?? `The draft could not be made (HTTP ${r.status}).` }); return; }
      ta.value = j.text;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      ta.focus();
      setMsg({ ok: true, text: `Draft from ${model} is in the box. It is not saved: check every sentence against the system, fill in anything marked [TO CONFIRM], then save.` });
    } catch {
      setMsg({ ok: false, text: "The draft could not be made: the server did not answer." });
    } finally { setBusy(false); }
  }
  return (
    <span ref={ref} className="noprint" style={{ display: "block", margin: "-4px 0 10px" }}>
      <button type="button" className="sm" onClick={() => void draft()} disabled={busy} aria-describedby={`ai-note-${controlId}`}>{busy ? "Drafting…" : "Draft with AI"}</button>
      <span id={`ai-note-${controlId}`} className="small mut" style={{ marginLeft: 8 }}>
        Sends this control, any text in the box, and the system&apos;s name, type, description, boundary and environment to {model}. The draft replaces the text in the box.
      </span>
      <span role="status" className={`small ${msg?.ok ? "" : "err"}`} style={{ display: "block", marginTop: 4 }}>{msg?.text}</span>
    </span>
  );
}
