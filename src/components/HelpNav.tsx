"use client";
import { usePathname } from "next/navigation";
import { NavLink } from "./NavLink";
import { helpFor } from "@/lib/help-core";

/** Help in the sidebar, with a link to the help topic for the page shown when it has one. */
export function HelpNav() {
  const path = usePathname() ?? "/";
  const topic = !path.startsWith("/help") && helpFor(path);
  return (
    <>
      <NavLink href="/help">Help</NavLink>
      {topic && <a className="sub-link" href={`/help?for=${encodeURIComponent(path)}`} style={{ paddingLeft: 28, fontSize: 12.5 }}>Help for this page</a>}
    </>
  );
}
