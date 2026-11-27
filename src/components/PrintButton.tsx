"use client";
export function PrintButton() {
  return <button className="noprint pri" onClick={() => window.print()}>Print / save as PDF</button>;
}
