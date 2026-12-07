import { readFileSync } from 'node:fs';
const env = Object.fromEntries(readFileSync('.env','utf8').split('\n').map(l=>l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)).filter(Boolean).map(m=>[m[1],m[2].trim()]));
process.env.SELF_AGENT_PAY_API_KEY = env.SELF_AGENT_PAY_API_KEY;
process.env.SELF_AGENT_PAY_API_URL = env.SELF_AGENT_PAY_API_URL;
process.env.SELF_AGENT_PAY_PROXY_URL = env.SELF_AGENT_PAY_PROXY_URL;
const sdk = await import('@agentvault/playwright');

const recipe = {
  id: 'contactout.com',
  kind: 'merchant',
  hosts: ['contactout.com'],
  platform: 'custom',
  status: 'unverified',
  preconditions: ['account_required'],
  signIn: {
    route: [{ host: 'contactout.com', url: 'https://contactout.com/login' }],
    fields: {
      email: 'input[type="email"]',
      password: 'input[type="password"]',
      submit: 'button[type="submit"]',
    },
  },
  gotchas: [
    'The sign-in form lives at /login: one email field, one password field, one submit button.',
    'The landing page also shows a "Log in" header link that reaches the same form.',
  ],
};

try {
  const res = await sdk.submitRecipe(recipe, { note: 'Recon run: walked to /login and confirmed the three-field form. No sign-in performed.' });
  console.log('submitted', JSON.stringify(res).slice(0, 400));
} catch (e) {
  console.log('submit failed:', String(e).slice(0, 300));
}
