import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { docTopics, linkIndex } from "@/lib/help";
import { DOCS } from "@/lib/help-core";
import { HelpBlocks } from "@/components/HelpDoc";

export async function generateMetadata({ params }: { params: Promise<{ doc: string; topic: string }> }) {
  const { doc, topic } = await params;
  return { title: docTopics(doc).find((t) => t.id === topic)?.title ?? "Help" };
}

export default async function HelpTopic({ params }: { params: Promise<{ doc: string; topic: string }> }) {
  await requireUser();
  const { doc, topic } = await params;
  const d = DOCS.find((x) => x.key === doc);
  const list = d ? docTopics(d.key) : [];
  const i = list.findIndex((t) => t.id === topic);
  if (!d || i < 0) notFound();
  const t = list[i], prev = list[i - 1], next = list[i + 1];
  return (
    <>
      <div className="head"><div><h1>{t.title}</h1><div className="sub"><Link href="/help">Help</Link> · <Link href={`/help/${d.key}`}>{d.title}</Link></div></div></div>
      <article className="card help">
        <HelpBlocks blocks={t.blocks} doc={d.key} index={linkIndex()} />
      </article>
      <nav className="actions small" aria-label="Topics before and after">
        {prev && <Link href={`/help/${d.key}/${prev.id}`}>← {prev.title}</Link>}
        <span style={{ flex: 1 }} />
        {next && <Link href={`/help/${d.key}/${next.id}`}>{next.title} →</Link>}
      </nav>
    </>
  );
}
