#!/usr/bin/env tsx
/**
 * 12 — submission assets.
 *
 *   npm run demo     # first: produce .state/demo_transcript.md and the ledger
 *   npm run assets   # then: render the screenshot page and the asset manifest
 *
 * It writes:
 *   - docs/assets/demo.html — a self-contained, styled render of the demo
 *     transcript plus the evidence table (open it, or screenshot it).
 *   - docs/assets/demo.png  — a screenshot of that page, when a Playwright
 *     Chromium is available on this machine.
 *   - docs/ASSETS.md        — what exists, what is missing, and the shot list.
 *
 * Nothing here touches the network or a secret.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadEnv } from '../src/lib/env.ts';
import { Logger } from '../src/lib/log.ts';
import { readEvidence, renderTable } from '../src/lib/evidence.ts';

const log = new Logger('assets');
const OUT_DIR = 'docs/assets';
const TRANSCRIPT = '.state/demo_transcript.md';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function inline(value: string): string {
  return escapeHtml(value)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`(.+?)`/g, '<code>$1</code>');
}

/** A tiny markdown renderer: headings, bullets, tables and paragraphs. Enough for our own output. */
function renderMarkdown(md: string): string {
  const out: string[] = [];
  let inList = false;
  const closeList = (): void => {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };
  for (const raw of md.split('\n')) {
    const line = raw.trimEnd();
    if (line.startsWith('|')) {
      closeList();
      const cells = line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => inline(c.trim()));
      if (/^\|[\s:|-]+\|$/.test(raw.trim())) {
        out.push(`<tr class="sep">${cells.map(() => '<td></td>').join('')}</tr>`);
      } else {
        out.push(`<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`);
      }
      continue;
    }
    if (line.startsWith('# ')) {
      closeList();
      out.push(`<h1>${inline(line.slice(2))}</h1>`);
    } else if (line.startsWith('## ')) {
      closeList();
      out.push(`<h2>${inline(line.slice(3))}</h2>`);
    } else if (line.startsWith('- ')) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${inline(line.slice(2))}</li>`);
    } else if (line === '') {
      closeList();
    } else {
      closeList();
      out.push(`<p>${inline(line)}</p>`);
    }
  }
  closeList();
  // Wrap the loose <tr> rows in a table.
  return out
    .join('\n')
    .replace(/(<tr[\s\S]*?<\/tr>\n?)+/g, (rows) => `<table>\n${rows.trim()}\n</table>`);
}

function page(transcriptMd: string, evidenceRows: number): string {
  const transcript = transcriptMd ? renderMarkdown(transcriptMd) : '<p>No transcript yet. Run <code>npm run demo</code>.</p>';
  const evidence = renderMarkdown(renderTable());
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>BD Crew — end-to-end run</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; background: #0b1220; color: #e2e8f0;
    font: 15px/1.6 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  .wrap { max-width: 900px; margin: 0 auto; padding: 40px 24px 72px; }
  header { display: flex; align-items: center; gap: 16px; margin-bottom: 8px; }
  header .mark { width: 44px; height: 44px; flex: none; }
  h1 { font-size: 26px; margin: 0; letter-spacing: .3px; }
  .sub { color: #94a3b8; margin: 2px 0 28px; }
  h2 { font-size: 15px; text-transform: uppercase; letter-spacing: .12em; color: #38bdf8;
    margin: 34px 0 10px; border-bottom: 1px solid #1e293b; padding-bottom: 6px; }
  ul { padding-left: 20px; margin: 6px 0; }
  li { margin: 2px 0; }
  p { margin: 6px 0; }
  code { background: #111a2e; border: 1px solid #1e293b; border-radius: 4px; padding: 1px 5px; font-size: 13px; }
  table { border-collapse: collapse; width: 100%; margin: 8px 0 4px; font-size: 13px; }
  td { border: 1px solid #1e293b; padding: 6px 8px; text-align: left; vertical-align: top; }
  tr.sep { display: none; }
  .badge { display: inline-block; background: #052e1a; color: #4ade80; border: 1px solid #166534;
    border-radius: 999px; padding: 2px 10px; font-size: 12px; }
</style></head>
<body><div class="wrap">
  <header>
    <svg class="mark" viewBox="0 0 1024 1024" aria-hidden="true">
      <rect width="1024" height="1024" rx="160" fill="#0b1220"/>
      <g stroke="#334155" stroke-width="10" stroke-linecap="round">
        <line x1="512" y1="356" x2="368" y2="628"/><line x1="512" y1="356" x2="656" y2="628"/>
        <line x1="368" y1="628" x2="656" y2="628"/>
      </g>
      <circle cx="512" cy="356" r="70" fill="#1e293b" stroke="#38bdf8" stroke-width="10"/>
      <circle cx="368" cy="628" r="70" fill="#1e293b" stroke="#38bdf8" stroke-width="10"/>
      <circle cx="656" cy="628" r="70" fill="#22c55e" stroke="#86efac" stroke-width="10"/>
    </svg>
    <h1>BD Crew — end-to-end run</h1>
  </header>
  <p class="sub"><span class="badge">${evidenceRows} evidence rows</span></p>
  ${transcript}
  <h2>Evidence ledger</h2>
  ${evidence}
</div></body></html>
`;
}

function findChromium(): string | undefined {
  const bases = [join(homedir(), 'Library/Caches/ms-playwright'), join(homedir(), '.cache/ms-playwright')];
  const rels = [
    'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    'chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
    'chrome-linux/chrome',
    'chrome-win/chrome.exe',
  ];
  for (const base of bases) {
    if (!existsSync(base)) continue;
    for (const entry of readdirSync(base)) {
      for (const rel of rels) {
        const path = join(base, entry, rel);
        if (existsSync(path)) return path;
      }
    }
  }
  return undefined;
}

/** Screenshot the html to a png, when a Chromium is available. Best effort. */
async function screenshot(htmlPath: string, pngPath: string): Promise<boolean> {
  const executablePath = findChromium();
  if (!executablePath) {
    log.warn('no Playwright Chromium found; skipping the screenshot (the HTML is still written)');
    return false;
  }
  try {
    const { chromium } = (await import('playwright-core')) as typeof import('playwright-core');
    const browser = await chromium.launch({ executablePath });
    const page = await browser.newPage({ viewport: { width: 1000, height: 1400 }, deviceScaleFactor: 2 });
    await page.goto(`file://${htmlPath}`);
    await page.screenshot({ path: pngPath, fullPage: true });
    await browser.close();
    return true;
  } catch (err) {
    log.warn('screenshot failed; the HTML is still written', { error: (err as Error).message });
    return false;
  }
}

async function main(): Promise<void> {
  loadEnv();
  const dir = resolve(process.cwd(), OUT_DIR);
  mkdirSync(dir, { recursive: true });

  const transcriptPath = resolve(process.cwd(), TRANSCRIPT);
  const transcriptMd = existsSync(transcriptPath) ? readFileSync(transcriptPath, 'utf8') : '';
  const rows = readEvidence();

  const htmlPath = join(dir, 'demo.html');
  writeFileSync(htmlPath, page(transcriptMd, rows.length), 'utf8');

  const pngPath = join(dir, 'demo.png');
  const shot = await screenshot(htmlPath, pngPath);

  const manifest = `# Submission assets

Generated by \`npm run assets\`. Run \`npm run demo\` first for a fresh transcript.

| Asset | Path | Status |
|---|---|---|
| Project logo | \`assets/logo.png\` (1024×1024) | ${existsSync(resolve(process.cwd(), 'assets/logo.png')) ? 'ready' : 'missing'} |
| Demo transcript | \`${TRANSCRIPT}\` | ${transcriptMd ? 'ready' : 'missing — run npm run demo'} |
| Screenshot page | \`${OUT_DIR}/demo.html\` | ready |
| Screenshot image | \`${OUT_DIR}/demo.png\` | ${shot ? 'ready' : 'missing — no Chromium found'} |
| Evidence ledger | \`evidence/rows.jsonl\` (${rows.length} rows) | ${rows.length ? 'ready' : 'empty'} |
| Video | (record it) | missing — see [VIDEO_SCRIPT.md](../VIDEO_SCRIPT.md) |
| Demo URL | the deployed seller (\`npm run seller\`) | missing — deploy and paste the URL |

## Shot list (for the video)

1. \`npm run demo\` — the whole flow: score → contacts → drafts → approve/reject.
2. \`${OUT_DIR}/demo.html\` — the transcript and the evidence table, on screen.
3. \`npm run altana:kill\` — the cap refuses, the allowlist refuses, one-tx revoke.
4. The Agent Vault dashboard: the vaulted login and the purchase approval.
5. CeloScan on a tagged transaction (the ERC-8021 tag in the input data).
`;
  writeFileSync(resolve(process.cwd(), 'docs/ASSETS.md'), manifest, 'utf8');

  process.stdout.write(
    `${JSON.stringify({ html: htmlPath, png: shot ? pngPath : null, evidenceRows: rows.length, transcript: transcriptMd ? TRANSCRIPT : null }, null, 2)}\n`,
  );
}

main().catch((err: unknown) => {
  process.stderr.write(`${(err as Error).stack ?? String(err)}\n`);
  process.exitCode = 1;
});
