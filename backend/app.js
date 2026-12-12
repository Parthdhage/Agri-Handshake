const express = require('express');
const cors = require('cors');
const { ethers } = require('ethers');
const { Op } = require('sequelize');
const { createWalletAuth } = require('./auth');

function createApp({ contract, Listing, Escrow }) {
  const app = express();
  app.use(cors({ origin: ['http://localhost:3000', 'http://127.0.0.1:3000'] }));
  app.use(express.json({ limit: '64kb' }));
  const auth = createWalletAuth();
  app.use('/api/auth', auth.router);
  const route = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
  const fail = (status, message) => Object.assign(new Error(message), { status });
  const number = value => Number(ethers.formatEther(value));
  const isParty = (wallet, escrow) => [escrow.details.buyer, escrow.details.farmer].some(address => address.toLowerCase() === wallet);
  const id = value => {
    if (!/^[1-9]\d*$/.test(String(value)) || !Number.isSafeInteger(Number(value))) throw fail(400, 'Positive integer chain ID required');
    return Number(value);
  };
  async function getListing(listingId) {
    if (listingId > Number(await contract.listingCount())) throw fail(404, 'Listing not found');
    const entry = await contract.getListing(listingId);
    return { chainListingId: listingId, farmer: entry.farmer.toLowerCase(), crop: entry.crop, category: entry.category,
      quantity: number(entry.quantity), price: number(entry.pricePerKg), location: entry.location,
      description: entry.description, imageHash: entry.imageHash,
      harvestDate: Number(entry.harvestDate) ? new Date(Number(entry.harvestDate) * 1000) : null,
      minOrderQty: number(entry.minOrderQty), active: entry.active };
  }
  async function getEscrow(escrowId) {
    if (escrowId > Number(await contract.escrowCount())) throw fail(404, 'Escrow not found');
    return contract.getEscrow(escrowId);
  }
  async function syncEscrow(escrowId, wallet) {
    const entry = await getEscrow(escrowId);
    if (!isParty(wallet, entry) && (await contract.arbitrator()).toLowerCase() !== wallet) throw fail(403, 'Only a trade party or arbitrator can access this escrow');
    const [offers, chainStatus] = await Promise.all([contract.getOffers(entry.details.listingId), contract.getEscrowStatus(escrowId)]);
    const state = entry.state;
    const status = chainStatus[0] === 'CANCELLED' ? 'CANCELLED' : state.resolved ? 'RESOLVED' : state.released ? 'RELEASED' : state.disputed ? 'DISPUTED' : Number(state.deliveryConfirmedAt) ? 'CONFIRMED' : Number(state.proofUploadedAt) ? 'PROOF_UPLOADED' : entry.details.deposited ? 'DEPOSITED' : 'PENDING';
    const values = { chainEscrowId: escrowId, listingId: Number(entry.details.listingId),
      buyer: entry.details.buyer.toLowerCase(), farmer: entry.details.farmer.toLowerCase(),
      amount: number(entry.details.amount), quantity: number(offers[2][Number(entry.details.offerId)]), status,
      ipfsProof: entry.details.ipfsProof, proofViewedByBuyer: state.proofViewedByBuyer,
      disputed: state.disputed, disputeReason: state.disputeReason, buyerDisputeProof: state.buyerDisputeProof,
      resolved: state.resolved, autoReleaseTime: Number(state.autoReleaseTime) ? new Date(Number(state.autoReleaseTime)*1000) : null };
    const [record] = await Escrow.findOrCreate({ where: { chainEscrowId: escrowId }, defaults: values });
    await record.update(values); return { record, entry };
  }
  app.get('/health', (req, res) => res.json({ status: 'ok', scope: 'local prototype' }));
  app.get('/api/chain/listings', route(async (req, res) => {
    const entries = [];
    for (let i = 1, count = Number(await contract.listingCount()); i <= count; i++) {
      const listing = await getListing(i); entries.push({ ...listing, id: i });
    }
    res.json(entries);
  }));
  // The database is a convenience cache. Status/payment facts come from the contract.
  app.use('/api/db', auth.requireWallet);
  app.get('/api/db/listings', route(async (req, res) => res.json(await Listing.findAll({ where: { farmer: req.wallet } }))));
  app.post('/api/db/listings', route(async (req, res) => {
    const values = await getListing(id(req.body.chainListingId));
    if (values.farmer !== req.wallet) throw fail(403, 'Only the listing farmer can sync it');
    const [record] = await Listing.findOrCreate({ where: { chainListingId: values.chainListingId }, defaults: values });
    await record.update(values); res.status(201).json(record);
  }));
  app.get('/api/db/escrows', route(async (req, res) => {
    const where = (await contract.arbitrator()).toLowerCase() === req.wallet ? {} : { [Op.or]: [{ farmer: req.wallet }, { buyer: req.wallet }] };
    res.json(await Escrow.findAll({ where }));
  }));
  app.post('/api/db/escrows', route(async (req, res) => {
    const { record } = await syncEscrow(id(req.body.chainEscrowId), req.wallet); res.status(201).json(record);
  }));
  app.put('/api/db/escrows/chain/:chainId', route(async (req, res) => {
    const { record } = await syncEscrow(id(req.params.chainId), req.wallet); res.json(record);
  }));
  app.put('/api/db/escrows/chain/:chainId/tracking', route(async (req, res) => {
    const { record, entry } = await syncEscrow(id(req.params.chainId), req.wallet);
    if (entry.details.farmer.toLowerCase() !== req.wallet) throw fail(403, 'Only the farmer can edit transport notes');
    if (!entry.details.deposited || entry.state.released) throw fail(409, 'Transport notes require a funded, unfinished trade');
    const values = {};
    for (const field of ['transportMethod', 'vehicleNumber', 'driverName', 'driverPhone', 'pickupPoint']) {
      if (typeof req.body[field] !== 'string' || req.body[field].length > 100) throw fail(400, 'Transport fields must be strings up to 100 characters');
      values[field] = req.body[field].trim();
    }
    const methods = ['tractor', 'truck', 'tempo', 'pickup', 'auto', 'bullock', 'bike', 'buyer_pickup'];
    // Method labels are descriptive notes, not proof that delivery happened.
    if (!methods.includes(values.transportMethod)) throw fail(400, 'Select a supported transport method');
    const estimate = req.body.estimatedDelivery ? new Date(req.body.estimatedDelivery) : null;
    if (estimate && Number.isNaN(estimate.getTime())) throw fail(400, 'Invalid delivery estimate');
    await record.update({ ...values, estimatedDelivery: estimate, shippedAt: new Date() });
    res.json(record);
  }));
  app.get('/api/db/escrows/chain/:chainId/tracking', route(async (req, res) => {
    const { record } = await syncEscrow(id(req.params.chainId), req.wallet);
    const fields = ['transportMethod','vehicleNumber','driverName','driverPhone','pickupPoint','estimatedDelivery','shippedAt','status'];
    res.json(Object.fromEntries(fields.map(key => [key, record[key]])));
  }));
  app.use((error, req, res, next) => {
    const status = error.status || 500;
    if (status === 500) console.error(error.message);
    res.status(status).json({ error: status === 500 ? 'Local database or chain request failed. Check that Hardhat is running and redeploy after resets.' : error.message });
  });
  return app;
}
module.exports = { createApp };
