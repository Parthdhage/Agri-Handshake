const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { ethers } = require('ethers');
const { createWalletAuth } = require('../auth');
const { createApp } = require('../app');

async function withServer(app, run) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try { await run(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(resolve => server.close(resolve)); }
}
function authApp() {
  const app = express(), auth = createWalletAuth();
  app.use(express.json()); app.use('/auth', auth.router);
  app.get('/private', auth.requireWallet, (req, res) => res.json({ wallet: req.wallet }));
  return app;
}
async function post(url, body) { return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }

test('an unsigned caller cannot read or mutate the database', async () => {
  await withServer(createApp({}), async base => {
    assert.equal((await fetch(base + '/api/db/escrows')).status, 401);
    assert.equal((await post(base + '/api/db/listings', { farmer: 'forged' })).status, 401);
  });
});
test('a signed challenge creates a session and cannot be replayed', async () => {
  const wallet = ethers.Wallet.createRandom();
  await withServer(authApp(), async base => {
    const { message } = await (await post(base + '/auth/challenge', { address: wallet.address })).json();
    const signature = await wallet.signMessage(message);
    const body = { address: wallet.address, signature };
    const signedIn = await post(base + '/auth/verify', body); assert.equal(signedIn.status, 200);
    const { token } = await signedIn.json();
    const privateResult = await fetch(base + '/private', { headers: { Authorization: 'Bearer ' + token } });
    assert.equal((await privateResult.json()).wallet, wallet.address.toLowerCase());
    assert.equal((await post(base + '/auth/verify', body)).status, 401);
  });
});
test('one wallet cannot sign in as another wallet', async () => {
  const owner = ethers.Wallet.createRandom(), other = ethers.Wallet.createRandom();
  await withServer(authApp(), async base => {
    const { message } = await (await post(base + '/auth/challenge', { address: owner.address })).json();
    assert.equal((await post(base + '/auth/verify', { address: owner.address, signature: await other.signMessage(message) })).status, 401);
  });
});
test('malformed wallet challenges are refused', async () => {
  await withServer(authApp(), async base => assert.equal((await post(base + '/auth/challenge', { address: 'admin' })).status, 400));
});

async function signIn(base, wallet) {
  const { message } = await (await post(base + '/api/auth/challenge', { address: wallet.address })).json();
  return (await (await post(base + '/api/auth/verify', { address: wallet.address, signature: await wallet.signMessage(message) })).json()).token;
}
test('a signed outsider still cannot sync another farmer listing', async () => {
  const farmer = ethers.Wallet.createRandom(), outsider = ethers.Wallet.createRandom();
  const entry = { farmer: farmer.address, crop: 'Rice', category: 'Grain', quantity: 10n ** 18n, pricePerKg: 10n ** 18n, location: 'Pune', description: '', imageHash: '', harvestDate: 0n, minOrderQty: 0n, active: true };
  const contract = { listingCount: async () => 1n, getListing: async () => entry };
  await withServer(createApp({ contract }), async base => {
    const token = await signIn(base, outsider);
    const result = await fetch(base + '/api/db/listings', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ chainListingId: 1, farmer: outsider.address }) });
    assert.equal(result.status, 403);
  });
});
test('a listing sync caches chain facts instead of forged request fields', async () => {
  const farmer = ethers.Wallet.createRandom();
  const entry = { farmer: farmer.address, crop: 'Real rice', category: 'Grain', quantity: 10n ** 18n, pricePerKg: 10n ** 18n, location: 'Pune', description: '', imageHash: '', harvestDate: 0n, minOrderQty: 0n, active: true };
  const contract = { listingCount: async () => 1n, getListing: async () => entry };
  let stored;
  const Listing = { findOrCreate: async ({ defaults }) => {
    stored = { ...defaults, update: async values => Object.assign(stored, values) }; return [stored];
  } };
  await withServer(createApp({ contract, Listing }), async base => {
    const token = await signIn(base, farmer);
    const result = await fetch(base + '/api/db/listings', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ chainListingId: 1, crop: 'Forged', price: 999999 }) });
    assert.equal(result.status, 201);
    assert.equal(stored.crop, 'Real rice'); assert.equal(stored.price, 1);
  });
});
