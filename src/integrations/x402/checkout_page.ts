/**
 * The buyer checkout page — a human face on the x402 buy loop.
 *
 * It serves one screen that a person can use to commission a cohort: see the
 * price, watch the 402 challenge come back, pay the stablecoin authorization,
 * and read the settlement hash. Everything is rendered from live state the
 * server passes in; the page never invents a price or a hash.
 *
 * The page is a demo surface, not a product console. It says so, in place.
 */

export interface CheckoutState {
  network: string;
  chainId: number;
  explorer: string;
  asset: string;
  assetAddress: string;
  sellerUrl: string;
  payer: string;
  payerUsdc: string;
  sellerUp: boolean;
  priceUsd: string;
  /** True when X402_API_KEY is a placeholder, so settlement cannot be metered. */
  keyPlaceholder: boolean;
  defaultIcp: string;
}

function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function checkoutPage(state: CheckoutState): string {
  const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>BD Crew — commission a cohort</title>
<style>
  :root { color-scheme: dark; --bg:#0b1220; --panel:#101a2e; --line:#1e293b; --ink:#e2e8f0;
    --muted:#94a3b8; --accent:#38bdf8; --ok:#22c55e; --warn:#f59e0b; --bad:#ef4444; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--ink);
    font:15px/1.6 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  .wrap { max-width:1080px; margin:0 auto; padding:36px 24px 72px; }
  header { display:flex; align-items:center; gap:14px; }
  header .mark { width:42px; height:42px; flex:none; }
  h1 { font-size:23px; margin:0; letter-spacing:.2px; }
  .sub { color:var(--muted); margin:4px 0 0; font-size:13px; }
  .badges { display:flex; gap:8px; flex-wrap:wrap; margin:18px 0 26px; }
  .badge { display:inline-flex; align-items:center; gap:6px; background:#0e1a2f; color:var(--muted);
    border:1px solid var(--line); border-radius:999px; padding:3px 11px; font-size:12px; }
  .badge b { color:var(--ink); font-weight:600; }
  .badge.ok { color:#86efac; border-color:#166534; background:#052e1a; }
  .badge.warn { color:#fcd34d; border-color:#78350f; background:#2a1c05; }
  .grid { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:20px; align-items:start; }
  @media (max-width:860px) { .grid { grid-template-columns:1fr; } }
  .card { background:var(--panel); border:1px solid var(--line); border-radius:14px; padding:20px; }
  .card h2 { font-size:12px; text-transform:uppercase; letter-spacing:.14em; color:var(--accent);
    margin:0 0 14px; font-weight:600; }
  label { display:block; font-size:12px; color:var(--muted); margin:14px 0 6px; }
  textarea, select, input { width:100%; background:#0a1526; color:var(--ink); border:1px solid var(--line);
    border-radius:9px; padding:10px 12px; font:inherit; font-size:14px; resize:vertical; }
  textarea:focus, select:focus { outline:2px solid #0ea5e9aa; outline-offset:1px; }
  .row { display:flex; gap:12px; }
  .row > * { flex:1; }
  .price { display:flex; align-items:baseline; justify-content:space-between; margin:20px 0 4px;
    padding-top:16px; border-top:1px dashed var(--line); }
  .price .amount { font-size:28px; font-weight:650; letter-spacing:-.5px; }
  .price .unit { color:var(--muted); font-size:13px; }
  button { width:100%; margin-top:18px; border:0; border-radius:10px; padding:13px 16px; font:inherit;
    font-weight:650; font-size:15px; cursor:pointer; background:linear-gradient(180deg,#38bdf8,#0ea5e9);
    color:#04121f; transition:filter .15s, transform .05s; }
  button:hover { filter:brightness(1.07); }
  button:active { transform:translateY(1px); }
  button:disabled { opacity:.55; cursor:not-allowed; }
  .hint { color:var(--muted); font-size:12px; margin-top:10px; }
  .kv { display:flex; justify-content:space-between; gap:14px; font-size:13px; padding:7px 0;
    border-bottom:1px solid #16233a; }
  .kv:last-child { border-bottom:0; }
  .kv span:first-child { color:var(--muted); }
  .mono { font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:12px; }
  ol.steps { list-style:none; margin:0; padding:0; }
  ol.steps li { display:grid; grid-template-columns:22px 1fr; gap:12px; padding:9px 0; position:relative; }
  ol.steps li .dot { width:22px; height:22px; border-radius:50%; border:2px solid #334155; color:var(--muted);
    display:grid; place-items:center; font-size:11px; font-weight:700; }
  ol.steps li .body .t { font-weight:600; font-size:13.5px; }
  ol.steps li .body .d { color:var(--muted); font-size:12.5px; word-break:break-word; }
  ol.steps li[data-state="run"] .dot { border-color:var(--accent); color:var(--accent); animation:pulse 1.1s infinite; }
  ol.steps li[data-state="ok"] .dot { border-color:var(--ok); color:#04121f; background:var(--ok); }
  ol.steps li[data-state="bad"] .dot { border-color:var(--bad); color:#04121f; background:var(--bad); }
  @keyframes pulse { 50% { opacity:.4; } }
  .result { margin-top:20px; }
  .result .link { color:var(--accent); text-decoration:none; }
  .result .link:hover { text-decoration:underline; }
  .err { color:#fca5a5; background:#2a0d0d; border:1px solid #7f1d1d; border-radius:9px;
    padding:10px 12px; font-size:13px; margin-top:14px; display:none; }
  .note { color:var(--muted); font-size:12px; margin-top:16px; line-height:1.55; }
  .spacer { height:6px; }
  footer { margin-top:28px; color:#64748b; font-size:12px; }
  .crew { display:none; margin-top:20px; }
  .crew.show { display:block; }
  ol.crew-steps { list-style:none; margin:0; padding:0; }
  ol.crew-steps li { display:grid; grid-template-columns:190px 1fr; gap:14px; padding:16px 0;
    border-bottom:1px solid #16233a; }
  ol.crew-steps li:last-child { border-bottom:0; }
  ol.crew-steps .who .name { font-weight:650; font-size:14px; }
  ol.crew-steps .who .id { display:inline-block; margin-top:6px; font-size:11px; color:var(--muted);
    border:1px solid var(--line); border-radius:999px; padding:2px 9px; }
  ol.crew-steps .who .tx { display:block; margin-top:6px; font-size:11px; color:#64748b; }
  ol.crew-steps .who .tx a { color:#64748b; }
  ol.crew-steps .work .t { font-size:13.5px; color:var(--muted); margin-bottom:6px; }
  ol.crew-steps .work ul { margin:0; padding-left:18px; font-size:13px; }
  ol.crew-steps .work li { margin:3px 0; }
  .handoff { margin-top:10px; font-size:12.5px; color:#86efac; }
  .handoff .arrow { color:var(--accent); font-weight:700; }
  @media (max-width:720px) { ol.crew-steps li { grid-template-columns:1fr; gap:8px; } }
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
      <circle cx="656" cy="628" r="70" fill="#1e293b" stroke="#22c55e" stroke-width="10"/>
    </svg>
    <div>
      <h1>Commission a prospecting cohort</h1>
      <p class="sub">The crew sells one cohort per request over x402. Pay, then the work runs.</p>
    </div>
  </header>

  <div class="badges">
    <span class="badge">Network <b>${esc(state.network)}</b> <span class="mono">${state.chainId}</span></span>
    <span class="badge">Asset <b>${esc(state.asset)}</b></span>
    <span class="badge" id="badge-seller">${state.sellerUp ? 'Seller <b>up</b>' : 'Seller <b>down</b>'}</span>
    <span class="badge ${state.keyPlaceholder ? 'warn' : 'ok'}" id="badge-key">
      ${state.keyPlaceholder ? 'Facilitator key <b>placeholder</b>' : 'Facilitator key <b>set</b>'}</span>
    <span class="badge">Testnet rehearsal <b>only</b></span>
  </div>

  <div class="grid">
    <section class="card">
      <h2>Order</h2>
      <label for="icp">Ideal customer profile</label>
      <textarea id="icp" rows="3">${esc(state.defaultIcp)}</textarea>
      <div class="row">
        <div>
          <label for="limit">Companies</label>
          <select id="limit">
            <option value="3">3</option>
            <option value="5" selected>5</option>
            <option value="8">8</option>
          </select>
        </div>
      </div>

      <div class="price">
        <div>
          <div class="amount" id="price">$${esc(state.priceUsd)}</div>
          <div class="unit">${esc(state.asset)} per cohort</div>
        </div>
        <div class="unit" style="text-align:right">
          payer<br/><span class="mono" title="${esc(state.payer)}">${esc(short(state.payer))}</span>
        </div>
      </div>
      <div class="kv"><span>Buyer wallet balance</span><span class="mono" id="balance">${esc(state.payerUsdc)} ${esc(state.asset)}</span></div>
      <div class="kv"><span>Seller</span><span class="mono">${esc(state.sellerUrl)}</span></div>

      <button id="pay">Pay &amp; run cohort</button>
      <p class="hint">One click runs the whole buyer loop: quote, cap check, sign, settle, then the paid work.</p>
      <div class="err" id="err"></div>
    </section>

    <section class="card">
      <h2>Payment trace</h2>
      <ol class="steps" id="steps">
        <li data-state="idle"><span class="dot">1</span><div class="body"><div class="t">Read the 402 challenge</div><div class="d">Free. The seller names the price, asset and pay-to address.</div></div></li>
        <li data-state="idle"><span class="dot">2</span><div class="body"><div class="t">Check the spend cap</div><div class="d">Refuse before signing if the price is above the cap.</div></div></li>
        <li data-state="idle"><span class="dot">3</span><div class="body"><div class="t">Sign and settle</div><div class="d">An EIP-3009 authorization; the facilitator submits it and pays the gas.</div></div></li>
        <li data-state="idle"><span class="dot">4</span><div class="body"><div class="t">Run the paid work</div><div class="d">Only after settlement: score, source, enrich, draft.</div></div></li>
      </ol>
      <div class="result" id="result"></div>
      <p class="note">
        The payer is a server-side testnet wallet on ${esc(state.network)}. It signs off-chain and needs no gas;
        the x402 facilitator submits the transfer. This page is a demo surface — it never invents a hash.
      </p>
    </section>
  </div>

  <div class="card crew" id="crew">
    <h2>The crew — four registered agents, one handoff chain</h2>
    <ol class="crew-steps" id="crew-steps"></ol>
    <p class="note">Every agent above is registered on-chain (ERC-8004 identity registry, Celo Sepolia); the badge is its agent ID and the tx that registered it. Handoffs pass plain data only — the crew never holds credentials, a card, or a key.</p>
  </div>

  <footer>BD Crew · x402 seller · <span class="mono">${esc(state.assetAddress)}</span></footer>
</div>

<script>
const steps = [...document.querySelectorAll('#steps li')];
const errBox = document.getElementById('err');
const payBtn = document.getElementById('pay');
const result = document.getElementById('result');

function setStep(i, state, detail) {
  const li = steps[i];
  if (!li) return;
  li.dataset.state = state;
  if (detail) {
    const d = li.querySelector('.d');
    d.textContent = detail;
  }
}
function resetSteps() {
  steps.forEach((li, i) => {
    li.dataset.state = 'idle';
    li.querySelector('.d').textContent = [
      'Free. The seller names the price, asset and pay-to address.',
      'Refuse before signing if the price is above the cap.',
      'An EIP-3009 authorization; the facilitator submits it and pays the gas.',
      'Only after settlement: score, source, enrich, draft.',
    ][i];
  });
  result.innerHTML = '';
  errBox.style.display = 'none';
}
function showError(msg) {
  errBox.textContent = msg;
  errBox.style.display = 'block';
}

function escHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderCrew(stages) {
  const crew = document.getElementById('crew');
  const list = document.getElementById('crew-steps');
  list.innerHTML = '';
  for (const s of stages) {
    const li = document.createElement('li');
    const work = (s.work || []).map((w) => '<li>' + escHtml(w) + '</li>').join('');
    const handoff = s.handoffTo
      ? '<div class="handoff"><span class="arrow">&rarr;</span> hands to <b>' + escHtml(s.handoffTo) + '</b>: ' + escHtml(s.handoffWhat || '') + '</div>'
      : '';
    li.innerHTML =
      '<div class="who"><div class="name">' + escHtml(s.agent) + '</div>' +
      '<div class="id">ERC-8004 agent ' + escHtml(s.agentId) + '</div>' +
      (s.txHash && s.txHash.length > 12
        ? '<div class="tx mono"><a href="https://celo-sepolia.blockscout.com/tx/' + escHtml(s.txHash).replace('…','') + '" target="_blank" rel="noreferrer">reg tx ' + escHtml(s.txHash) + '</a></div>'
        : '') +
      '</div>' +
      '<div class="work"><div class="t">' + escHtml(s.title) + '</div><ul>' + work + '</ul>' + handoff + '</div>';
    list.appendChild(li);
  }
  crew.classList.add('show');
}

payBtn.addEventListener('click', async () => {
  resetSteps();
  payBtn.disabled = true;
  payBtn.textContent = 'Running…';

  // Step 1 is a real request; show it running before it answers.
  setStep(0, 'run');

  try {
    const body = {
      icp: document.getElementById('icp').value.trim(),
      limit: Number(document.getElementById('limit').value),
    };
    const res = await fetch('/api/pay', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();

    // Replay the server's real trace, one step at a time.
    for (const step of data.trace || []) {
      setStep(step.index, 'run');
      await new Promise((r) => setTimeout(r, 260));
      setStep(step.index, step.ok ? 'ok' : 'bad', step.detail);
    }

    if (typeof data.balanceAfter === 'string') {
      document.getElementById('balance').textContent = data.balanceAfter + ' ${esc(state.asset)}';
    }

    if (!data.ok) {
      showError(data.error || 'The run stopped. See the step marked in red.');
      return;
    }

    const tx = data.settlement?.txHash;
    const r = data.result || {};
    renderCrew(data.pipeline || []);
    result.innerHTML =
      '<h2 style="margin-top:18px">Settled</h2>' +
      '<div class="kv"><span>Settlement tx</span><span class="mono">' +
        (tx ? '<a class="link" target="_blank" rel="noreferrer" href="' + data.settlement.explorer + '">' + tx.slice(0, 18) + '…</a>' : 'none') +
      '</span></div>' +
      '<div class="kv"><span>Paid</span><span class="mono">' + (data.priceUsd ?? '?') + ' ${esc(state.asset)}</span></div>' +
      '<div class="kv"><span>Cohort</span><span class="mono">' + (r.cohortId ?? '—') + '</span></div>' +
      '<div class="kv"><span>Qualified</span><span class="mono">' + (r.qualified ?? '—') + '</span></div>' +
      '<div class="kv"><span>Contacts</span><span class="mono">' + (r.contacts ?? '—') + '</span></div>' +
      '<div class="kv"><span>Drafts</span><span class="mono">' + (r.drafts ?? '—') + '</span></div>';
  } catch (e) {
    showError(e.message || String(e));
    const running = steps.find((l) => l.dataset.state === 'run');
    if (running) running.dataset.state = 'bad';
  } finally {
    payBtn.disabled = false;
    payBtn.textContent = 'Pay & run cohort';
  }
});
</script>
</body></html>`;
}