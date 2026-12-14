"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

/**
 * A sidebar group that folds. Rarely used groups start folded for everyone, a group opens by itself while one of its
 * pages is shown, and a group someone opens or folds stays that way on this browser.
 */
export function NavGroup({ id, title, paths, open: byDefault = false, children }: { id: string; title: string; paths: string[]; open?: boolean; children: React.ReactNode }) {
  const p = usePathname() ?? "/";
  const here = paths.some((h) => p === h || p.startsWith(h + "/"));
  const [open, setOpen] = useState(byDefault || here);
  useEffect(() => {
    const saved = localStorage.getItem(`nav:${id}`);
    setOpen(here || (saved === null ? byDefault : saved === "1"));
  }, [id, here, byDefault]);
  return (
    <details className="grp" open={open} onToggle={(e) => {
      const now = e.currentTarget.open;
      if (now === open) return; // the open state was set here, not by the person
      setOpen(now);
      try { localStorage.setItem(`nav:${id}`, now ? "1" : "0"); } catch { /* storage off: the choice lasts this page only */ }
    }}>
      <summary className="sec">{title}</summary>
      {children}
    </details>
  );
}
