"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

/**
 * On a narrow window the sidebar sits above the page, and its 40-odd links pushed every page's content off the first
 * screen. This button folds them away there (CSS shows it only under 760px); it closes again when a link is followed.
 */
export function MenuToggle() {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => { document.getElementById("side")?.classList.toggle("open", open); }, [open]);
  return <button type="button" className="menu-toggle" aria-expanded={open} aria-controls="side-nav" onClick={() => setOpen((o) => !o)}>{open ? "Close menu" : "Menu"}</button>;
}
