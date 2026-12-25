import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

function CopyBlock({ code, label }: { code: string; label: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="mt-3 overflow-hidden rounded-lg border border-slate-200 bg-slate-900">
      <div className="flex items-center justify-between border-b border-slate-800 px-3.5 py-2">
        <span className="font-mono text-[11px] text-slate-400">{label}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" aria-hidden="true" />
              Copy
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed text-slate-100">
        <code>{code}</code>
      </pre>
    </div>
  );
}

const LOCAL_RUN_COMMANDS = `npm install
export GEMINI_API_KEY="<YOUR-GEMINI-API-KEY>"
npm run dev`;

const PROD_COMMANDS = `npm ci
npm run build
NODE_ENV=production GEMINI_API_KEY="<YOUR-GEMINI-API-KEY>" npm start`;

const GIT_COMMANDS = `git init
git add .
git commit -m "Initial commit: Nabin document Q&A app"
git branch -M main
git remote add origin https://github.com/<YOUR-GITHUB-USERNAME>/<YOUR-REPO-NAME>.git
git push -u origin main`;

export function DeployGuideView({ onBackToWorkspace }: { onBackToWorkspace: () => void }) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6 lg:py-12">
      <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-slate-200 pb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Run &amp; Deploy Nabin
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Nabin runs as a full-stack Node.js + Express app so every visitor can ask questions
            right away using the server-configured Gemini API key.
          </p>
        </div>
        <button
          type="button"
          onClick={onBackToWorkspace}
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          Back to Workspace
        </button>
      </div>

      <ol className="mt-8 space-y-8">
        <li>
          <h2 className="text-base font-semibold text-slate-900">
            1. Configure your Gemini API key on the server
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            All Gemini file uploads and streaming answers run on the server using the{' '}
            <span className="font-mono text-xs">GEMINI_API_KEY</span> environment variable. In AI
            Studio, you can view or update the attached key under{' '}
            <strong>Settings → Secrets</strong>. Never commit keys into source files.
          </p>
        </li>

        <li>
          <h2 className="text-base font-semibold text-slate-900">
            2. Run locally during development
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            Install dependencies and start the Express + Vite development server on port{' '}
            <span className="font-mono text-xs">3000</span>:
          </p>
          <CopyBlock code={LOCAL_RUN_COMMANDS} label="Terminal" />
        </li>

        <li>
          <h2 className="text-base font-semibold text-slate-900">
            3. Build and deploy to any Node.js host
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            Deploy to Cloud Run, Render, Railway, or Fly.io by setting{' '}
            <span className="font-mono text-xs">GEMINI_API_KEY</span> in your host&apos;s
            environment secrets and running the production build and start commands:
          </p>
          <CopyBlock code={PROD_COMMANDS} label="Production build & start" />
        </li>

        <li>
          <h2 className="text-base font-semibold text-slate-900">
            4. Push your code to GitHub
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            Save your project to a GitHub repository to connect automated deployments on your
            hosting provider:
          </p>
          <CopyBlock code={GIT_COMMANDS} label="Git" />
        </li>

        <li className="border-t border-slate-200 pt-6">
          <h2 className="text-base font-semibold text-slate-900">Troubleshooting</h2>
          <ul className="mt-2.5 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-600">
            <li>
              <strong>Quota or rate-limit errors (429):</strong> Switch to{' '}
              <strong>Auto — Best Available Flash</strong> in <strong>Model</strong> settings, or
              wait a few seconds before sending the next message.
            </li>
            <li>
              <strong>Expired uploaded file:</strong> Gemini retains uploaded Files API documents
              for 48 hours. Click <strong>Update File</strong> in the sidebar to upload a fresh
              copy to your saved record.
            </li>
            <li>
              <strong>Large or legacy formats:</strong> PDFs up to 50 MB use Gemini&apos;s Files
              API directly; legacy <span className="font-mono text-xs">.doc</span> or{' '}
              <span className="font-mono text-xs">.pptx</span> files should be saved as{' '}
              <span className="font-mono text-xs">.docx</span> or{' '}
              <span className="font-mono text-xs">.pdf</span> first.
            </li>
          </ul>
        </li>
      </ol>
    </main>
  );
}
