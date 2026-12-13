import { ShieldAlert, Terminal } from 'lucide-react';

interface IsolationViewProps {
  sandboxDir: string;
  maxRetries: number;
}

export function IsolationView({ sandboxDir, maxRetries }: IsolationViewProps) {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">
          Sandbox Isolation & CLI Reference
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Security boundaries enforced in-process and mandatory OS/hypervisor isolation guidance for untrusted workloads.
        </p>
      </div>

      <section className="bg-amber-50/70 border border-amber-200 rounded-xl p-6 space-y-3">
        <div className="flex items-center gap-2.5 text-amber-900">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <h2 className="text-sm font-semibold">
            Container / VM Isolation Warning
          </h2>
        </div>
        <p className="text-sm text-amber-950 leading-relaxed">
          In-process directory confinement inside{' '}
          <code className="font-mono text-xs bg-white/80 px-1.5 py-0.5 rounded border border-amber-200">
            {sandboxDir}
          </code>{' '}
          protects against accidental path traversal, symlink escapes, and credential leakage into child processes, but it is{' '}
          <span className="font-semibold">not a hard security boundary</span> against arbitrary code execution. When running untrusted prompts or repositories in production, execute Harness Studio inside a hardened OCI container, gVisor (<code className="font-mono text-xs">runsc</code>), or Firecracker microVM with network egress disabled.
        </p>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Enforced In-Process Safeguards
          </h2>
          <dl className="divide-y divide-slate-100 text-xs">
            <div className="py-3 flex justify-between gap-4">
              <dt className="font-medium text-slate-700">Path & Symlink Confinement</dt>
              <dd className="text-slate-600 text-right">
                <code className="font-mono">path.resolve</code> + <code className="font-mono">realpathSync</code> prefix guard
              </dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="font-medium text-slate-700">Child Env Scrubbing</dt>
              <dd className="text-slate-600 text-right">
                Strips <code className="font-mono">GEMINI_API_KEY</code>, <code className="font-mono">OPENAI_API_KEY</code>, <code className="font-mono">ANTHROPIC_API_KEY</code>
              </dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="font-medium text-slate-700">FreeHand Timeout Enforcement</dt>
              <dd className="text-slate-600 text-right font-mono tabular-nums">
                1–120s per bash command (SIGTERM → SIGKILL)
              </dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="font-medium text-slate-700">Structured Destructive Guard</dt>
              <dd className="text-slate-600 text-right">
                Blocks <code className="font-mono">rm -rf</code>, <code className="font-mono">git reset --hard</code>, <code className="font-mono">chmod 777</code>, <code className="font-mono">curl|sh</code>
              </dd>
            </div>
            <div className="py-3 flex justify-between gap-4">
              <dt className="font-medium text-slate-700">Bounded Retry Escalation</dt>
              <dd className="text-slate-600 text-right font-mono tabular-nums">
                Default MAX_RETRIES={maxRetries}
              </dd>
            </div>
          </dl>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-slate-900">
            <Terminal className="w-4 h-4 shrink-0" />
            <h2 className="text-sm font-semibold">
              Hardened Docker & TypeScript CLI Usage
            </h2>
          </div>

          <div className="space-y-3">
            <div>
              <div className="text-xs font-medium text-slate-700 mb-1.5">
                TypeScript CLI Execution
              </div>
              <pre className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs font-mono text-slate-800 whitespace-pre-wrap">
{`# Auto-route task (FreeHand vs Structured)
npm run harness -- "Add edge-case tests in tests/pricing.test.mjs"

# Pin mode and retry threshold
npm run harness -- "Refactor pricing and inventory" --mode freehand
npm run harness -- "Fix coupon rounding" --mode structured --max-retries 2

# Reset sandbox workspace
npm run harness -- reset-sandbox`}
              </pre>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-700 mb-1.5">
                Recommended Production Container Sandbox
              </div>
              <pre className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs font-mono text-slate-800 whitespace-pre-wrap">
{`docker run --rm -it \\
  --cap-drop=ALL --security-opt=no-new-privileges \\
  --read-only --tmpfs /tmp:rw,noexec,nosuid,size=256m \\
  -v "$(pwd)/sandbox:/workspace:rw" \\
  --memory=1g --cpus=1 --pids-limit=64 --network=none \\
  node:22-alpine`}
              </pre>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
