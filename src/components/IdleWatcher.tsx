"use client";
// Session lock (AC-11): warns before the idle lock, hides the page when the session locks, and reports user activity.
// The server decides: the watcher asks it how much time is left, so activity in another tab keeps this one open too.
import { useCallback, useEffect, useRef, useState } from "react";

type Status = { ok: true; idleLeftMs: number; absoluteLeftMs: number; warnMs: number; idleMinutes: number; maxHours: number } | { ok: false; message: string };

const CHECK_MS = 15_000;
const PING_EVERY_MS = 60_000;
const EVENTS = ["mousedown", "keydown", "scroll", "touchstart", "wheel", "mousemove"] as const;
const clock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

export function IdleWatcher() {
  const [warn, setWarn] = useState<{ until: number; kind: "idle" | "limit"; hours: number } | null>(null);
  const [locked, setLocked] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const lastActivity = useRef(Date.now());
  const lastPing = useRef(Date.now());
  const deadline = useRef<number | null>(null); // local estimate of when the session ends, from the last good status
  const busy = useRef(false);
  const warnRef = useRef(false);
  useEffect(() => { warnRef.current = !!warn; }, [warn]);

  const lock = useCallback((message: string) => {
    setLocked(message);
    setWarn(null);
    window.setTimeout(() => window.location.assign(`/login?err=${encodeURIComponent(message)}`), 1200);
  }, []);

  const apply = useCallback((s: Status) => {
    if (!s.ok) { lock(s.message); return; }
    if (!("idleLeftMs" in s)) return;
    const left = Math.min(s.idleLeftMs, s.absoluteLeftMs);
    deadline.current = Date.now() + left;
    if (left <= s.warnMs) setWarn({ until: Date.now() + left, kind: s.absoluteLeftMs <= s.idleLeftMs ? "limit" : "idle", hours: s.maxHours });
    else setWarn(null);
  }, [lock]);

  const check = useCallback(async (ping: boolean) => {
    if (busy.current || locked) return;
    busy.current = true;
    try {
      const r = await fetch("/api/session", { method: ping ? "POST" : "GET", cache: "no-store", credentials: "same-origin" });
      if (ping) lastPing.current = Date.now();
      apply((await r.json()) as Status);
    } catch {
      // Server unreachable: still hide the page once the last known deadline passes.
      if (deadline.current && Date.now() >= deadline.current) lock("Your session has ended. Sign in again to continue.");
    } finally {
      busy.current = false;
    }
  }, [apply, lock, locked]);

  useEffect(() => {
    let lastMove = 0;
    const onActivity = (e: Event) => {
      const t = Date.now();
      if (e.type === "mousemove") { if (t - lastMove < 5_000) return; lastMove = t; }
      lastActivity.current = t;
      // Report activity at most once a minute, or at once if the warning is showing.
      if (t - lastPing.current >= PING_EVERY_MS || warnRef.current) void check(true);
    };
    for (const e of EVENTS) window.addEventListener(e, onActivity, { passive: true, capture: true });
    const onVisible = () => { if (document.visibilityState === "visible") void check(lastActivity.current > lastPing.current); };
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => void check(lastActivity.current > lastPing.current && Date.now() - lastPing.current >= PING_EVERY_MS), CHECK_MS);
    void check(false);
    return () => {
      for (const e of EVENTS) window.removeEventListener(e, onActivity, { capture: true });
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [check]);

  // Countdown while warning; when it runs out, ask the server (which ends the session) and lock.
  useEffect(() => {
    if (!warn) return;
    const t = window.setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= warn.until) void check(false);
    }, 1000);
    return () => window.clearInterval(t);
  }, [warn, check]);

  if (locked) {
    return (
      <div role="alert" style={{ position: "fixed", inset: 0, zIndex: 1000, background: "#0f1b2d", color: "#e8eef6", display: "grid", placeItems: "center", padding: 24 }}>
        <div style={{ maxWidth: 440, textAlign: "center" }}>
          <div style={{ fontSize: 40, marginBottom: 8 }} aria-hidden>🔒</div>
          <h2 style={{ color: "inherit" }}>Session locked</h2>
          <p>{locked}</p>
          <a className="btn pri" href={`/login?err=${encodeURIComponent(locked)}`}>Sign in</a>
        </div>
      </div>
    );
  }
  if (!warn) return null;
  const left = warn.until - now;
  return (
    <div data-idle-warning style={{ position: "fixed", inset: 0, zIndex: 999, background: "rgba(15,27,45,.55)", display: "grid", placeItems: "center", padding: 24 }}>
      <div role="alertdialog" aria-labelledby="idle-title" aria-describedby="idle-text" className="card" style={{ maxWidth: 460, margin: 0 }}>
        <h2 id="idle-title">{warn.kind === "idle" ? "Still there?" : "Session time limit"}</h2>
        <p id="idle-text">
          {warn.kind === "idle"
            ? <>Your session locks in <b>{clock(left)}</b> because there has been no activity. Unsaved changes on this page may be lost.</>
            : <>Your session reaches its {warn.hours}-hour limit in <b>{clock(left)}</b>. Save your work; you will need to sign in again.</>}
        </p>
        <div className="actions">
          {warn.kind === "idle" && <button className="pri" autoFocus onClick={() => { lastActivity.current = Date.now(); void check(true); }}>Stay signed in</button>}
          <button onClick={() => { void fetch("/api/session", { method: "DELETE", credentials: "same-origin" }).finally(() => lock("You locked your session. Sign in again to continue.")); }}>Lock now</button>
        </div>
      </div>
    </div>
  );
}
