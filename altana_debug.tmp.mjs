process.env.AGENT_PRIVATE_KEY = process.env.AGENT_PRIVATE_KEY;
const { resolveNetwork } = await import('/Users/jys/Documents/celo/prot/src/lib/network.ts');
const mod = await import('/Users/jys/Documents/celo/prot/src/integrations/altana/client.ts');
const client = await mod.altanaClient(resolveNetwork());
const addr = '0xE4C3986c7CE8eEbAaF20FDd9fc42BAEF5686AE07';
// What does the relay know about this wallet?
for (const meth of ['getWallet','wallet','getAccount','account']) {
  try { const r = await client[meth]({ address: addr }); console.log(meth, JSON.stringify(r, (_k,v)=>typeof v==='bigint'?v.toString():v).slice(0,600)); }
  catch (e) { console.log(meth, 'ERR', String(e).slice(0,160)); }
}
console.log('client methods:', Object.getOwnPropertyNames(Object.getPrototypeOf(client)).join(', '));
process.exit(0);
