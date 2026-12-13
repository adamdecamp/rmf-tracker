import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { docTopics } from "@/lib/help";
import { DOCS } from "@/lib/help-core";

export async function generateMetadata({ params }: { params: Promise<{ doc: string }> }) {
  const { doc } = await params;
  return { title: DOCS.find((d) => d.key === doc)?.title ?? "Help" };
}

export default async function HelpDocument({ params }: { params: Promise<{ doc: string }> }) {
  await requireUser();
  const { doc } = await params;
  const d = DOCS.find((x) => x.key === doc);
  const list = d ? docTopics(d.key) : [];
  if (!d || !list.length) notFound();
  return (
    <>
      <div className="head"><div><h1>{d.title}</h1><div className="sub"><Link href="/help">Help</Link></div></div></div>
      <section className="card" aria-label="Topics">
        <ul className="small" style={{ columns: "18em", paddingLeft: 18, margin: 0 }}>{list.map((t) => <li key={t.id}><Link href={`/help/${d.key}/${t.id}`}>{t.title}</Link></li>)}</ul>
      </section>
    </>
  );
}
