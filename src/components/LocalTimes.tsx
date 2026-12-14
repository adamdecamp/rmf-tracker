"use client";
import { useEffect, useState } from "react";

const STAMP = /(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) UTC/g;

/**
 * Text with "YYYY-MM-DD HH:MM UTC" times in it (the sign-in notice, AC-9), shown in the reader's own time zone once the
 * page is running in their browser. The server's render, and a browser without script, keep the UTC wording.
 */
export function LocalTimes({ text }: { text: string }) {
  const [shown, setShown] = useState(text);
  useEffect(() => {
    setShown(text.replace(STAMP, (all, d: string, hm: string) => {
      const t = new Date(`${d}T${hm}:00Z`);
      if (Number.isNaN(t.getTime())) return all;
      return t.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
    }));
  }, [text]);
  return <>{shown}</>;
}
