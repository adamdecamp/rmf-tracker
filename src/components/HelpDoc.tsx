import Link from "next/link";
import { resolveLink, type Block, type Inline } from "@/lib/help-core";

type Index = { doc: string; id: string; anchors: string[] }[];

function Inl({ c, doc, index }: { c: Inline[]; doc: string; index: Index }) {
  return (
    <>{c.map((x, i) => {
      switch (x.t) {
        case "text": return <span key={i}>{x.v}</span>;
        case "b": return <b key={i}><Inl c={x.c} doc={doc} index={index} /></b>;
        case "i": return <i key={i}><Inl c={x.c} doc={doc} index={index} /></i>;
        case "code": return <code key={i}>{x.v}</code>;
        case "link": {
          const r = resolveLink(x.href, doc, index);
          if (r.kind === "help") return <Link key={i} href={r.href}><Inl c={x.c} doc={doc} index={index} /></Link>;
          // Outside addresses are shown, not followed from here: the server may be air-gapped, and help pages should
          // not send people off the network by surprise.
          if (r.kind === "web") return <span key={i}><Inl c={x.c} doc={doc} index={index} /> <span className="mut small">({r.href})</span></span>;
          return <span key={i}><Inl c={x.c} doc={doc} index={index} /></span>;
        }
      }
    })}</>
  );
}

/** A help topic's Markdown blocks. Headings start one level below the page's own (h2 and down). */
export function HelpBlocks({ blocks, doc, index }: { blocks: Block[]; doc: string; index: Index }) {
  return (
    <>{blocks.map((b, i) => {
      switch (b.t) {
        case "h": {
          const H = (`h${Math.min(6, Math.max(3, b.level))}`) as "h3" | "h4" | "h5" | "h6";
          return <H key={i} id={b.id}><Inl c={b.c} doc={doc} index={index} /></H>;
        }
        case "p": return <p key={i}><Inl c={b.c} doc={doc} index={index} /></p>;
        case "ul": case "ol": {
          const L = b.t;
          return <L key={i}>{b.items.map((it, j) => <li key={j}><Inl c={it.c} doc={doc} index={index} />{it.sub.length > 0 && <HelpBlocks blocks={it.sub} doc={doc} index={index} />}</li>)}</L>;
        }
        case "table": return (
          <div key={i} style={{ overflowX: "auto" }}>
            <table>
              <thead><tr>{b.head.map((h, j) => <th key={j} scope="col"><Inl c={h} doc={doc} index={index} /></th>)}</tr></thead>
              <tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}><Inl c={c} doc={doc} index={index} /></td>)}</tr>)}</tbody>
            </table>
          </div>
        );
        case "pre": return <pre key={i} style={{ whiteSpace: "pre-wrap" }}><code>{b.v}</code></pre>;
        case "quote": return <blockquote key={i} style={{ borderLeft: "3px solid var(--line)", margin: "8px 0", paddingLeft: 12 }}><HelpBlocks blocks={b.c} doc={doc} index={index} /></blockquote>;
      }
    })}</>
  );
}
