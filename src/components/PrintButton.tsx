"use client";
import { usePathname } from "next/navigation";
import { wordPage } from "@/lib/docx-core";
import { WordButton } from "./WordButton";

/** Print, and on a system's reports also a Word copy to edit. */
export function PrintButton() {
  const path = usePathname();
  return (
    <>
      <button className="noprint pri" onClick={() => window.print()}>Print / save as PDF</button>
      {wordPage(path) && <WordButton page={path} />}
    </>
  );
}
