/**
 * The crew page — the work the four registered agents produced, in one screen.
 *
 * It is server-rendered from a persisted cohort record (.state/cohorts/*.json),
 * so what it shows is exactly what that run produced: the handoff chain, the
 * scored companies, the contacts the vault-paid calls returned, the drafts
 * waiting for a human, and the spend ledger.
 *
 * Nothing here is invented: every row comes from the run's own record, and a
 * mock-vendor row says so.
 */
function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export interface CrewAgent {
  role: string;
  agentId: string;
  txHash: string;
}

export interface CrewView {
  cohortId: string;
  icp: string;
  createdAt: string;
  settlementTx?: string;
  payer?: string;
  priceUsd?: string;
  budgetRemainingUsd: number;
  vaultSession?: string;
  agents: CrewAgent[];
  scored: Array<{
    domain: string;
    name: string;
    fitScore: number;
    band: string;
    pass: boolean;
    reasons: string[];
    evidence: string[];
  }>;
  contacts: Array<{ name: string; title: string; company: string; domain: string; email: string; linkedinUrl: string }>;
  drafts: Array<{ draftId: string; name: string; title: string; company: string; subject: string; body: string; groundedIn: string[]; status: string }>;
  purchases: Array<{ what: string; amountUsd?: number; url?: string; vendor?: string; phase?: string; txHash?: string; fallback?: boolean }>;
}

export interface PipelineStage {
  agent: string;
  agentId: string;
  txHash: string;
  title: string;
  work: string[];
  handoffTo?: string;
  handoffWhat?: string;
}

const COMMISSION_USD = 25;

/** The four agents' work and the handoffs between them, from the run record only. */
export function pipelineFrom(view: CrewView): PipelineStage[] {
  const ids = new Map(view.agents.map((a) => [a.role, a]));
  const full = (name: string): CrewAgent => ids.get(name) ?? { role: name, agentId: 'unregistered', txHash: '' };

  const spent = COMMISSION_USD - view.budgetRemainingUsd;
  const search = view.purchases.filter((p) => p.phase === 'search');
  const enrich = view.purchases.filter((p) => p.phase === 'enrich');
  const groups = new Map<string, { count: number; amount: number }>();
  for (const p of enrich) {
    const key = `${p.vendor ?? 'vendor'} @ $${p.amountUsd ?? 0}`;
    const g = groups.get(key) ?? { count: 0, amount: 0 };
    g.count += 1;
    g.amount += p.amountUsd ?? 0;
    groups.set(key, g);
  }
  const enrichLine = [...groups.entries()]
    .map(([key, g]) => `${g.count} enrich via ${key} each = $${g.amount.toFixed(2)}`)
    .join('; ');
  const qualifiedCount = view.scored.filter((s) => s.pass).length;

  return [
    {
      agent: 'manager',
      ...full('manager'),
      title: 'Orchestrator — runs the pipeline, owns the session wallet',
      work: [
        `took the paid job (cohort ${view.cohortId})`,
        `commission budget $${spent.toFixed(3)} spent of $${COMMISSION_USD}, $${view.budgetRemainingUsd.toFixed(3)} left`,
        view.purchases.length > 0
          ? `checked and committed ${view.purchases.length} paid purchases`
          : 'no paid purchases this run',
      ],
      handoffTo: 'enrichment',
      handoffWhat: 'the candidate companies, with the ICP rubric',
    },
    {
      agent: 'enrichment',
      ...full('enrichment'),
      title: 'Scores each company against the ICP rubric',
      work: [
        ...view.scored.slice(0, 4).map(
          (s) => `${s.domain} — fit ${s.fitScore}, ${s.band}${s.pass ? ', qualified' : ', rejected'}`,
        ),
        ...(view.scored.length > 4 ? [`…and ${view.scored.length - 4} more`] : []),
        `${qualifiedCount} of ${view.scored.length} passed the threshold`,
      ],
      handoffTo: 'people_finder',
      handoffWhat: 'qualified domains, plus the vault session handle (never credentials)',
    },
    {
      agent: 'people_finder',
      ...full('people_finder'),
      title: 'Signs in through Agent Vault, buys people data',
      work: [
        `vaulted login ${view.vaultSession ?? '—'} (the vault substitutes the credentials; the crew holds none)`,
        search.length > 0
          ? `${search.length} search call${search.length === 1 ? '' : 's'} via ${search[0]?.vendor ?? 'vendor'} — $${search.reduce((s, p) => s + (p.amountUsd ?? 0), 0).toFixed(3)}`
          : 'no search call this run',
        enrichLine || 'no enrich calls this run',
        `${view.contacts.length} contacts found`,
      ],
      handoffTo: 'messenger',
      handoffWhat: 'contacts joined with each company’s fit signals',
    },
    {
      agent: 'messenger',
      ...full('messenger'),
      title: 'Drafts first touches; a human approves every send',
      work: [
        `${view.drafts.length} drafts queued for review, status ${view.drafts[0]?.status ?? 'pending_review'}`,
        view.drafts[0] ? `example: “${view.drafts[0].subject}” to ${view.drafts[0].name}` : 'no drafts this run',
        'nothing is ever sent without a human approval',
      ],
    },
  ];
}

function stageHtml(stage: PipelineStage): string {
  const work = stage.work.map((w) => `<li>${esc(w)}</li>`).join('');
  const handoff = stage.handoffTo
    ? `<div class="handoff"><span class="arrow">&rarr;</span> hands to <b>${esc(stage.handoffTo)}</b>: ${esc(stage.handoffWhat ?? '')}</div>`
    : '';
  const tx = stage.txHash
    ? `<div class="tx mono"><a href="https://celo-sepolia.blockscout.com/tx/${esc(stage.txHash)}" target="_blank" rel="noreferrer">reg tx ${esc(`${stage.txHash.slice(0, 10)}…`)}</a></div>`
    : '';
  return `<li>
    <div class="who">
      <div class="name">${esc(stage.agent)}</div>
      <div class="id">ERC-8004 agent ${esc(stage.agentId)}</div>
      ${tx}
    </div>
    <div class="work">
      <div class="t">${esc(stage.title)}</div>
      <ul>${work}</ul>
      ${handoff}
    </div>
  </li>`;
}

function companyCard(s: CrewView['scored'][number]): string {
  const reasons = s.reasons.map((r) => `<li>${esc(r)}</li>`).join('');
  const pct = Math.max(0, Math.min(100, s.fitScore));
  return `<article class="co">
    <header>
      <div>
        <div class="co-name">${esc(s.name)}</div>
        <div class="co-domain mono">${esc(s.domain)}</div>
      </div>
      <div class="co-fit">
        <div class="fit-num">${s.fitScore}</div>
        <div class="fit-label">fit</div>
      </div>
    </header>
    <div class="bar"><span class="bar-fill ${s.band}" style="width:${pct}%"></span></div>
    <div class="co-band"><span class="pill ${s.band}">${esc(s.band)}</span>${s.pass ? '<span class="pill pass">qualified</span>' : '<span class="pill fail">below threshold</span>'}</div>
    <div class="co-why"><div class="label">Why it fits</div><ul>${reasons}</ul></div>
    <div class="co-ev"><div class="label">Evidence</div><div class="chips">${s.evidence.map((e) => `<span class="chip">${esc(e)}</span>`).join('')}</div></div>
  </article>`;
}

function contactsTable(view: CrewView): string {
  const byDomain = new Map<string, CrewView['contacts']>();
  for (const c of view.contacts) {
    const list = byDomain.get(c.domain) ?? [];
    list.push(c);
    byDomain.set(c.domain, list);
  }
  const sections = [...byDomain.entries()].map(([domain, list]) => {
    const rows = list
      .map(
        (c) => `<tr>
          <td><div class="p-name">${esc(c.name)}</div><div class="p-title">${esc(c.title)}</div></td>
          <td><a class="mono link" href="mailto:${esc(c.email)}">${esc(c.email)}</a></td>
          <td><a class="link mono" href="${esc(c.linkedinUrl)}" target="_blank" rel="noreferrer">${esc(c.linkedinUrl.replace('https://www.linkedin.com/in/', 'in/'))}</a></td>
        </tr>`,
      )
      .join('');
    return `<div class="co-group">
      <div class="co-group-head">${esc(list[0]?.company ?? domain)} <span class="mono muted">${esc(domain)} · ${list.length} contacts</span></div>
      <table><thead><tr><th>Person</th><th>Work email</th><th>LinkedIn</th></tr></thead><tbody>${rows}</tbody></table>
    </div>`;
  });
  return sections.join('');
}

function draftCard(d: CrewView['drafts'][number]): string {
  const chips = d.groundedIn.map((g) => `<span class="chip">${esc(g)}</span>`).join('');
  return `<article class="draft">
    <header>
      <div>
        <div class="d-subject">${esc(d.subject)}</div>
        <div class="d-to">to <b>${esc(d.name)}</b>, ${esc(d.title)} at ${esc(d.company)}</div>
      </div>
      <span class="pill pending">${esc(d.status)}</span>
    </header>
    <pre class="d-body">${esc(d.body)}</pre>
    <div class="co-ev"><div class="label">Grounded in</div><div class="chips">${chips}</div></div>
  </article>`;
}

function ledgerTable(view: CrewView): string {
  if (view.purchases.length === 0) {
    return `<p class="muted">No paid purchases in this run.</p>`;
  }
  const rows = view.purchases
    .map((p) => {
      const label = p.what.replace(/^Buy route — /, '');
      const phase = p.phase ?? '';
      const vendor = p.vendor ?? '';
      const tx = p.txHash
        ? `<a class="link mono" href="https://celo-sepolia.blockscout.com/tx/${esc(p.txHash)}" target="_blank" rel="noreferrer">${esc(`${p.txHash.slice(0, 10)}…`)}</a>`
        : '<span class="muted">—</span>';
      return `<tr>
        <td>${esc(label)}${p.fallback ? ' <span class="pill fallback">fallback</span>' : ''}</td>
        <td><span class="pill phase">${esc(phase)}</span> <span class="mono muted">${esc(vendor)}</span></td>
        <td class="mono">${p.amountUsd !== undefined ? `$${p.amountUsd.toFixed(3)}` : '—'}</td>
        <td>${tx}</td>
      </tr>`;
    })
    .join('');
  const total = view.purchases.reduce((sum, p) => sum + (p.amountUsd ?? 0), 0);
  return `<table>
    <thead><tr><th>Call</th><th>Phase / vendor</th><th>Amount</th><th>On-chain</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td>Total data spend</td><td></td><td class="mono">$${total.toFixed(3)}</td><td></td></tr></tfoot>
  </table>`;
}

function section(id: string, title: string, count: string, body: string): string {
  return `<section class="card" id="${esc(id)}">
    <h2>${esc(title)}<span class="count">${esc(count)}</span></h2>
    ${body}
  </section>`;
}

export function crewPage(view: CrewView, cohorts: string[]): string {
  const spent = COMMISSION_USD - view.budgetRemainingUsd;
  const stages = pipelineFrom(view).map(stageHtml).join('');
  const companies = view.scored
    .filter((s) => s.pass)
    .sort((a, b) => b.fitScore - a.fitScore)
    .map(companyCard)
    .join('');
  const switcher = cohorts.length > 1
    ? `<div class="switcher">${cohorts
        .map((c) => `<a class="switch ${c === view.cohortId ? 'on' : ''}" href="/run?cohort=${esc(c)}">${esc(c.replace('cohort_', ''))}</a>`)
        .join('')}</div>`
    : '';
  const pay = view.settlementTx
    ? `<div class="kv"><span>Cohort fee</span><span class="mono">${esc(view.priceUsd ?? '—')} USDC · payer ${esc(view.payer ?? '—')}</span></div>
       <div class="kv"><span>Settlement</span><span class="mono"><a class="link" target="_blank" rel="noreferrer" href="https://celo-sepolia.blockscout.com/tx/${esc(view.settlementTx)}">${esc(view.settlementTx)}</a></span></div>`
    : '<div class="kv"><span>Cohort fee</span><span class="muted">no settlement recorded for this run</span></div>';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>BD Crew — the run ${esc(view.cohortId)}</title>
<style>
  :root { color-scheme: dark; --bg:#0b1220; --panel:#101a2e; --line:#1e293b; --ink:#e2e8f0;
    --muted:#94a3b8; --accent:#38bdf8; --ok:#22c55e; --warn:#f59e0b; --bad:#ef4444; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--ink);
    font:15px/1.6 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  .wrap { max-width:1080px; margin:0 auto; padding:36px 24px 72px; }
  header.top { display:flex; align-items:center; gap:14px; }
  header.top .mark { width:42px; height:42px; flex:none; }
  h1 { font-size:23px; margin:0; letter-spacing:.2px; }
  .sub { color:var(--muted); margin:4px 0 0; font-size:13px; }
  .badges { display:flex; gap:8px; flex-wrap:wrap; margin:18px 0 10px; }
  .badge { display:inline-flex; align-items:center; gap:6px; background:#0e1a2f; color:var(--muted);
    border:1px solid var(--line); border-radius:999px; padding:3px 11px; font-size:12px; }
  .badge b { color:var(--ink); font-weight:600; }
  .badge.ok { color:#86efac; border-color:#166534; background:#052e1a; }
  .switcher { display:flex; gap:6px; flex-wrap:wrap; margin:0 0 20px; }
  .switch { font-size:12px; color:var(--muted); border:1px solid var(--line); border-radius:999px;
    padding:3px 10px; text-decoration:none; }
  .switch.on { color:#04121f; background:var(--accent); border-color:var(--accent); font-weight:650; }
  .switch:hover { color:var(--ink); }
  .card { background:var(--panel); border:1px solid var(--line); border-radius:14px; padding:20px; margin-bottom:20px; }
  .card h2 { font-size:12px; text-transform:uppercase; letter-spacing:.14em; color:var(--accent);
    margin:0 0 14px; font-weight:600; display:flex; align-items:center; gap:10px; }
  .card h2 .count { color:#64748b; font-weight:500; letter-spacing:0; text-transform:none; font-size:12px; }
  .kv { display:flex; justify-content:space-between; gap:14px; font-size:13px; padding:7px 0;
    border-bottom:1px solid #16233a; }
  .kv:last-child { border-bottom:0; }
  .kv span:first-child { color:var(--muted); }
  .mono { font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:12px; }
  .muted { color:#64748b; }
  .link { color:var(--accent); text-decoration:none; }
  .link:hover { text-decoration:underline; }
  ol.crew-steps { list-style:none; margin:0; padding:0; }
  ol.crew-steps li { display:grid; grid-template-columns:190px 1fr; gap:14px; padding:16px 0;
    border-bottom:1px solid #16233a; }
  ol.crew-steps li:last-child { border-bottom:0; }
  ol.crew-steps .who .name { font-weight:650; font-size:14px; }
  ol.crew-steps .who .id { display:inline-block; margin-top:6px; font-size:11px; color:var(--muted);
    border:1px solid var(--line); border-radius:999px; padding:2px 9px; }
  ol.crew-steps .who .tx { display:block; margin-top:6px; font-size:11px; color:#64748b; }
  ol.crew-steps .work .t { font-size:13.5px; color:var(--muted); margin-bottom:6px; }
  ol.crew-steps .work ul { margin:0; padding-left:18px; font-size:13px; }
  ol.crew-steps .work li { margin:3px 0; }
  .handoff { margin-top:10px; font-size:12.5px; color:#86efac; }
  .handoff .arrow { color:var(--accent); font-weight:700; }
  .grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(300px,1fr)); gap:14px; }
  article.co { background:#0d1830; border:1px solid var(--line); border-radius:12px; padding:16px; }
  article.co header { display:flex; justify-content:space-between; align-items:flex-start; gap:10px; }
  .co-name { font-weight:650; font-size:15px; }
  .co-domain { color:var(--muted); }
  .co-fit { text-align:right; }
  .fit-num { font-size:26px; font-weight:700; letter-spacing:-.5px; }
  .fit-label { color:#64748b; font-size:11px; text-transform:uppercase; letter-spacing:.1em; }
  .bar { height:6px; background:#16233a; border-radius:999px; margin:10px 0; overflow:hidden; }
  .bar-fill { display:block; height:100%; border-radius:999px; background:var(--accent); }
  .bar-fill.strong { background:var(--ok); }
  .bar-fill.possible { background:var(--warn); }
  .bar-fill.weak { background:var(--bad); }
  .co-band { display:flex; gap:6px; margin-bottom:10px; }
  .pill { display:inline-block; border-radius:999px; padding:2px 9px; font-size:11px;
    border:1px solid var(--line); color:var(--muted); }
  .pill.strong { color:#86efac; border-color:#166534; background:#052e1a; }
  .pill.possible { color:#fcd34d; border-color:#78350f; background:#2a1c05; }
  .pill.weak { color:#fca5a5; border-color:#7f1d1d; background:#2a0d0d; }
  .pill.pass { color:#86efac; border-color:#166534; background:#052e1a; }
  .pill.fail { color:#fca5a5; border-color:#7f1d1d; background:#2a0d0d; }
  .pill.pending { color:#fcd34d; border-color:#78350f; background:#2a1c05; }
  .pill.fallback { color:#fcd34d; border-color:#78350f; background:#2a1c05; }
  .pill.phase { color:#7dd3fc; border-color:#155e75; background:#04202b; }
  .label { color:#64748b; font-size:11px; text-transform:uppercase; letter-spacing:.1em; margin:10px 0 5px; }
  .co-why ul { margin:0; padding-left:18px; font-size:13px; }
  .co-why li { margin:2px 0; }
  .chips { display:flex; flex-wrap:wrap; gap:6px; }
  .chip { font-size:11.5px; background:#0a1526; border:1px solid var(--line); border-radius:999px;
    padding:2px 9px; color:var(--muted); }
  .co-group { margin-bottom:16px; }
  .co-group:last-child { margin-bottom:0; }
  .co-group-head { font-weight:650; font-size:14px; margin-bottom:8px; }
  .co-group-head .muted { font-weight:400; }
  table { border-collapse:collapse; width:100%; font-size:13px; }
  th { text-align:left; color:#64748b; font-size:11px; text-transform:uppercase; letter-spacing:.08em;
    font-weight:600; padding:6px 10px 6px 0; border-bottom:1px solid var(--line); }
  td { padding:8px 10px 8px 0; border-bottom:1px solid #16233a; vertical-align:top; }
  tr:last-child td { border-bottom:0; }
  tfoot td { border-top:1px solid var(--line); border-bottom:0; font-weight:650; padding-top:10px; }
  .p-name { font-weight:600; }
  .p-title { color:var(--muted); font-size:12.5px; }
  .grid-drafts { display:grid; grid-template-columns:repeat(auto-fill,minmax(320px,1fr)); gap:14px; }
  article.draft { background:#0d1830; border:1px solid var(--line); border-radius:12px; padding:16px; }
  article.draft header { display:flex; justify-content:space-between; gap:10px; align-items:flex-start; }
  .d-subject { font-weight:650; font-size:14px; }
  .d-to { color:var(--muted); font-size:12.5px; margin-top:2px; }
  pre.d-body { white-space:pre-wrap; font:13px/1.55 inherit; background:#0a1526; border:1px solid var(--line);
    border-radius:9px; padding:12px; margin:12px 0 0; color:#cbd5e1; overflow-x:auto; }
  .note { color:var(--muted); font-size:12px; margin-top:14px; line-height:1.55; }
  footer { margin-top:8px; color:#64748b; font-size:12px; }
  @media (max-width:720px) { ol.crew-steps li { grid-template-columns:1fr; gap:8px; } }
</style></head>
<body><div class="wrap">
  <header class="top">
    <svg class="mark" viewBox="0 0 1024 1024" aria-hidden="true">
      <rect width="1024" height="1024" rx="160" fill="#0b1220"/>
      <g stroke="#334155" stroke-width="10" stroke-linecap="round">
        <line x1="512" y1="356" x2="368" y2="628"/><line x1="512" y1="356" x2="656" y2="628"/>
        <line x1="368" y1="628" x2="656" y2="628"/>
      </g>
      <circle cx="512" cy="356" r="70" fill="#1e293b" stroke="#38bdf8" stroke-width="10"/>
      <circle cx="368" cy="628" r="70" fill="#1e293b" stroke="#38bdf8" stroke-width="10"/>
      <circle cx="656" cy="628" r="70" fill="#1e293b" stroke="#22c55e" stroke-width="10"/>
    </svg>
    <div>
      <h1>The crew at work</h1>
      <p class="sub">Cohort ${esc(view.cohortId)} — what each agent produced, and what it handed on.</p>
    </div>
  </header>

  <div class="badges">
    <span class="badge">Created <b>${esc(view.createdAt.slice(0, 19).replace('T', ' '))}Z</b></span>
    <span class="badge ok">Companies <b>${view.scored.filter((s) => s.pass).length}</b> qualified</span>
    <span class="badge ok">Contacts <b>${view.contacts.length}</b></span>
    <span class="badge ok">Drafts <b>${view.drafts.length}</b></span>
    <span class="badge">Data spend <b>$${spent.toFixed(3)}</b></span>
    <span class="badge">Commission left <b>$${view.budgetRemainingUsd.toFixed(3)}</b></span>
  </div>
  ${switcher}

  <section class="card">
    <h2>ICP<span>${esc(view.icp)}</span></h2>
    ${pay}
    ${view.vaultSession ? `<div class="kv"><span>Vault session</span><span class="mono">${esc(view.vaultSession)}</span></div>` : ''}
  </section>

  ${section('pipeline', 'The handoff chain', 'four registered agents', `<ol class="crew-steps">${stages}</ol>`)}
  ${section('companies', 'Qualified companies', `${view.scored.filter((s) => s.pass).length} scored`, `<div class="grid">${companies}</div>`)}
  ${section('contacts', 'Contacts', `${view.contacts.length} people`, contactsTable(view))}
  ${section('drafts', 'Drafts awaiting a human', `${view.drafts.length} queued`, `<div class="grid-drafts">${view.drafts.slice(0, 12).map(draftCard).join('')}</div>`)}
  ${section('ledger', 'Spend ledger', `${view.purchases.length} calls`, ledgerTable(view))}

  <p class="note">Read straight from the run's own record: <span class="mono">.state/cohorts/${esc(view.cohortId)}.json</span>. Drafts stay in the review queue; nothing is sent without a human approval.</p>
  <footer>BD Crew · <a class="link" href="/">commission another cohort</a></footer>
</div></body></html>`;
}