import { verifyReceipt } from "@/lib/verify";
import { EXPLORER_OBJ } from "@/lib/cairn-config";

export const dynamic = "force-dynamic";

export default async function VerifyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await verifyReceipt(id);

  if (!result.found) {
    return (
      <main className="mx-auto max-w-2xl px-6 py-20">
        <h1 className="text-2xl font-bold text-white">Proof not found</h1>
        <p className="mt-2 text-sm text-gray-400">No Cairn Receipt object at <code className="font-mono">{id}</code> on this network.</p>
      </main>
    );
  }

  const allOk = result.checks.every((c) => c.ok);
  const r = result.receipt!;

  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <p className="font-mono text-xs uppercase tracking-widest text-gray-500">Cairn · independent verification</p>
      <h1 className="mt-2 text-3xl font-bold text-white">
        Proof #{r.seq} {allOk ? "✅ verified" : "⚠ failed"}
      </h1>
      <p className="mt-1 text-sm text-gray-400">
        Agent <span className="font-mono text-white">{r.agent}</span> · answer <span className="font-mono">{r.answerId}</span>
      </p>

      <ul className="mt-8 space-y-3">
        {result.checks.map((c) => (
          <li key={c.label} className={`rounded-md border p-4 ${c.ok ? "border-emerald-500/30 bg-emerald-500/5" : "border-red-500/30 bg-red-500/5"}`}>
            <div className="flex items-center justify-between">
              <span className="font-medium text-white">{c.ok ? "✅" : "❌"} {c.label}</span>
            </div>
            <p className="mt-1 font-mono text-xs text-gray-400">{c.detail}</p>
          </li>
        ))}
      </ul>

      <div className="mt-8 space-y-1 font-mono text-xs text-gray-500">
        <p>used: {r.usedNamespaces.join(", ") || "—"}</p>
        <p>blocked: {r.blockedNamespaces.join(", ") || "—"}</p>
        <p>walrus blob: {r.walrusBlob}</p>
        <p>chain digest: {r.chainDigestHex}</p>
        <a className="text-accent underline" href={EXPLORER_OBJ(id)} target="_blank" rel="noreferrer">on-chain object ↗</a>
      </div>
    </main>
  );
}
