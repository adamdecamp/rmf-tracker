"use client";
// Feedback for every form, without touching each one:
// - the button that submitted a form shows it is working, and a second click is ignored until the page comes back;
// - when a save comes back with its result (?ok= or ?err=, see handle() in app/actions.ts), the result is also shown
//   next to where the person was working, since the page's own message sits at the top of what can be a long page.
import { isRecord } from "@/lib/guards-core";
import { Suspense, useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

const KEY = "rmf-last-form";
const STALE_MS = 60_000; // a remembered form older than this is not the one the result belongs to
const RESET_MS = 30_000; // a submit that never navigates (a download, a lost connection) stops looking busy after this

type Last = { path: string; index: number; at: number };
/** The stored submit, when it has the shape this component wrote; anything else in storage is ignored. */
const readLast = (v: unknown): Last | null =>
  isRecord(v) && typeof v.path === "string" && typeof v.index === "number" && typeof v.at === "number" ? { path: v.path, index: v.index, at: v.at } : null;

/** Forms that answer with a file rather than a page: marking them busy would leave them looking stuck. */
const isDownload = (f: HTMLFormElement) => !!f.target || /\/api\//.test(f.getAttribute("action") ?? "");

function clearBusy() {
  document.querySelectorAll("form[data-busy]").forEach((f) => { delete (f as HTMLFormElement).dataset.busy; f.removeAttribute("aria-busy"); });
  document.querySelectorAll(".busy").forEach((b) => b.classList.remove("busy"));
}

/** In the signed-in layouts. Reads the address bar, so it sits in its own Suspense boundary. */
export function FormFeedback() {
  return <Suspense fallback={null}><Feedback /></Suspense>;
}

function Feedback() {
  const path = usePathname();
  const sp = useSearchParams();
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [working, setWorking] = useState(false);

  useEffect(() => {
    let timer: number | undefined;
    const onSubmit = (e: SubmitEvent) => {
      const f = e.target;
      if (!(f instanceof HTMLFormElement) || isDownload(f)) return;
      if (f.dataset.busy) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      f.dataset.busy = "1";
      f.setAttribute("aria-busy", "true");
      // Marked, not disabled: a disabled submitter would drop its own name and value from the form data.
      e.submitter?.classList.add("busy");
      setWorking(true);
      setMsg(null);
      try { sessionStorage.setItem(KEY, JSON.stringify({ path: location.pathname, index: Array.from(document.forms).indexOf(f), at: Date.now() } satisfies Last)); } catch { /* storage off: no message by the form */ }
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { clearBusy(); setWorking(false); }, RESET_MS);
    };
    window.addEventListener("submit", onSubmit, true);
    return () => { window.removeEventListener("submit", onSubmit, true); window.clearTimeout(timer); };
  }, []);

  useEffect(() => {
    clearBusy();
    setWorking(false);
    const ok = sp.get("ok"), err = sp.get("err");
    let last: Last | null = null;
    try { last = readLast(JSON.parse(sessionStorage.getItem(KEY) ?? "null")); sessionStorage.removeItem(KEY); } catch { /* none */ }
    if (!last || last.path !== path || Date.now() - last.at > STALE_MS || (!ok && !err)) return;
    const form = document.forms[last.index];
    const seen = (el: Element | null | undefined) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight; };
    if (form && !seen(form)) form.scrollIntoView({ block: "center" });
    // The page's own message at the top already says it when it is on screen.
    if (seen(document.querySelector("main .flash"))) return;
    setMsg({ text: (err ?? ok)!, err: !!err });
    if (!err) { const t = window.setTimeout(() => setMsg(null), 6000); return () => window.clearTimeout(t); }
    return undefined;
  }, [path, sp]);

  return (
    <>
      <div className="sr-only" role="status" aria-live="polite">{working ? "Working…" : ""}</div>
      {msg && (
        <div className={`flash toast noprint ${msg.err ? "err" : "ok"}`} role={msg.err ? "alert" : "status"}>
          <span>{msg.text}</span>
          <button type="button" className="sm" onClick={() => setMsg(null)}>Dismiss</button>
        </div>
      )}
    </>
  );
}
