import { API_BASE } from './constants/contract';

let session;
let signingIn;
async function login(signer) {
  const address = await signer.getAddress();
  if (session?.address === address && session.expiresAt > Date.now() + 1000) return session;
  if (signingIn) { await signingIn; return login(signer); }
  signingIn = (async () => {
    const challenge = await fetch(`${API_BASE}/api/auth/challenge`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ address }) });
    const { message, error } = await challenge.json();
    if (!challenge.ok) throw new Error(error || 'Could not request wallet sign-in');
    const signature = await signer.signMessage(message);
    const result = await fetch(`${API_BASE}/api/auth/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ address, signature }) });
    const body = await result.json();
    if (!result.ok) throw new Error(body.error || 'Wallet sign-in failed');
    session = { address, ...body }; return session;
  })();
  try { return await signingIn; } finally { signingIn = undefined; }
}
export async function walletFetch(signer, url, options = {}) {
  if (!signer) throw new Error('Connect your wallet first');
  const signedIn = await login(signer);
  const response = await fetch(url, { ...options, headers: { ...options.headers, Authorization: `Bearer ${signedIn.token}` } });
  if (!response.ok) {
    if (response.status === 401) session = undefined;
    const body = await response.clone().json().catch(() => ({}));
    throw new Error(body.error || 'The local API request failed');
  }
  return response;
}
