import { store } from "@/lib/store";
import { getLLM } from "@/lib/adapters";
import { recall, buildReceipt, NAMESPACES } from "@cairn/core";
import { readIsAllowed } from "@/lib/sui";
import type { AgentId, NamespaceId } from "@cairn/core";

export async function POST(req: Request) {
  const { agentId, query, policyId } = await req.json() as { agentId: AgentId; query: string; policyId?: string };

  // Content match against all memories (no policy yet)
  const matched = recall(agentId, query, store.list(), allAllow());

  let allowedNs: Set<NamespaceId>;
  if (policyId) {
    const verdicts = await Promise.all(
      NAMESPACES.map((ns) => readIsAllowed(agentId, ns, policyId).then((ok) => [ns, ok] as const)),
    );
    allowedNs = new Set(verdicts.filter(([, ok]) => ok).map(([ns]) => ns));
  } else {
    // Fallback: in-process policy (mock-first)
    const p = store.getPolicy();
    allowedNs = new Set(NAMESPACES.filter((ns) => p[agentId]?.[ns] === true));
  }

  const memories = matched.memories.filter((m) => allowedNs.has(m.namespace));
  const blockedNamespaces = Array.from(
    new Set(matched.memories.filter((m) => !allowedNs.has(m.namespace)).map((m) => m.namespace)),
  );

  const answer = await getLLM(agentId).complete({ agentId, query, memories });
  const checks = await Promise.all(memories.map((m) => store.walrus.verify(m.walrusRef).catch(() => false)));
  const verifiedRefs = new Set(memories.filter((_, i) => checks[i]).map((m) => m.walrusRef));
  const receipt = buildReceipt({
    agentId,
    answerId: `ans-${crypto.randomUUID()}`,
    used: memories,
    blockedNamespaces,
    verifiedRefs,
    createdAt: new Date().toISOString(),
  });
  return Response.json({ answer, receipt });
}

function allAllow() {
  return {
    "agent-a": { diet: true, health: true, project: true, billing: true },
    "agent-b": { diet: true, health: true, project: true, billing: true },
  } as const;
}
