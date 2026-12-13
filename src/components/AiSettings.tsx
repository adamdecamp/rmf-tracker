import { aiConfig } from "@/lib/ai-draft";
import { saveAiSettings, testAiServer } from "@/app/actions";
import { Back, Chip } from "@/components/ui";

/** Administrators turn statement drafting on here and name the model server the organization approved. Off by default. */
export function AiSettings({ back }: { back: string }) {
  const c = aiConfig();
  return (
    <div className="card">
      <h2>Drafting statements with AI</h2>
      <p className="small">Off unless turned on here. When on, people who can edit a control see <b>Draft with AI</b> under its implementation statement. RAMP sends that control&apos;s text, the statement already in the box, and the system&apos;s name, type, description, boundary and environment to the model server named here, and puts the answer in the statement box for the person to check, fix and save. Nothing else is sent: no findings, POA&amp;M items, inventory, people or evidence. Drafts are never saved on their own, and each request is in the audit log (without the text).</p>
      <p className="small">Use only a server your organization has approved for the information in your system descriptions, such as one it runs itself. It must offer the OpenAI-compatible chat completions API, as vLLM, llama.cpp&apos;s server, Ollama and LM Studio do. The server is contacted only when someone asks for a draft, in either network mode.</p>
      <form action={saveAiSettings}>
        <Back to={back} />
        <label className="chk"><input type="checkbox" name="ai_enabled" defaultChecked={c.enabled} /> Turn on drafting with AI</label>
        <div className="grid g3" style={{ gap: 10 }}>
          <label className="f">Model server address<input name="ai_url" defaultValue={c.url} placeholder="https://llm.example.test/v1" /></label>
          <label className="f">Model name<input name="ai_model" defaultValue={c.model} placeholder="as the server lists it" /></label>
          <div className="small" style={{ paddingTop: 18 }}>
            API key: {c.keySet ? <Chip v="Set from RMF_AI_API_KEY" tone="ok" /> : <span className="mut">none (set RMF_AI_API_KEY if the server needs one)</span>}
          </div>
        </div>
        <label className="chk"><input type="checkbox" name="ai_verify" defaultChecked={c.verifyTls} /> Verify the server&apos;s TLS certificate (add your roots with NODE_EXTRA_CA_CERTS)</label>
        <div className="actions"><button className="pri">Save drafting settings</button></div>
      </form>
      {c.url && c.model && <form action={testAiServer} style={{ marginTop: 8 }}><Back to={back} /><button>Test the model server</button></form>}
    </div>
  );
}
