import { redirect } from "next/navigation";

// My work is now part of the Inbox. Old links and bookmarks land there, with their query kept.
export default async function Moved({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const q = new URLSearchParams(await searchParams).toString();
  redirect(`/inbox${q ? `?${q}` : ""}#my-work`);
}
