const express = require('express');
const crypto = require('node:crypto');
const { ethers } = require('ethers');

// In-memory sessions are enough for this single-process, local prototype.
function createWalletAuth() {
  const router = express.Router();
  const challenges = new Map(), sessions = new Map();
  function clean() {
    for (const map of [challenges, sessions]) for (const [key, value] of map) {
      if (value.expiresAt <= Date.now()) map.delete(key);
    }
  }
  router.post('/challenge', (req, res) => {
    clean();
    if (!ethers.isAddress(req.body.address)) return res.status(400).json({ error: 'Valid wallet address required' });
    if (challenges.size >= 1000) return res.status(429).json({ error: 'Too many challenges; try later' });
    const address = req.body.address.toLowerCase();
    const nonce = crypto.randomBytes(24).toString('hex');
    const message = `Sign in to the AgriHandshake local prototype.\nWallet: ${address}\nNonce: ${nonce}\nThis is not a payment or blockchain transaction.`;
    challenges.set(address, { message, expiresAt: Date.now() + 120000 });
    res.json({ message });
  });
  router.post('/verify', (req, res) => {
    clean();
    const address = String(req.body.address || '').toLowerCase();
    const challenge = challenges.get(address);
    challenges.delete(address); // Each challenge can be attempted once.
    if (!challenge) return res.status(401).json({ error: 'Challenge expired; request a new one' });
    try {
      if (ethers.verifyMessage(challenge.message, req.body.signature).toLowerCase() !== address) throw new Error('Wrong signer');
    } catch { return res.status(401).json({ error: 'Signature did not match the wallet' }); }
    if (sessions.size >= 1000) return res.status(429).json({ error: 'Too many sessions; try later' });
    const token = crypto.randomBytes(32).toString('hex'), expiresAt = Date.now() + 20 * 60 * 1000;
    sessions.set(token, { address, expiresAt });
    res.json({ token, expiresAt });
  });
  function requireWallet(req, res, next) {
    clean();
    const session = sessions.get((req.get('Authorization') || '').replace(/^Bearer /, ''));
    if (!session) return res.status(401).json({ error: 'Sign in with your wallet first' });
    req.wallet = session.address; next();
  }
  return { router, requireWallet };
}
module.exports = { createWalletAuth };
