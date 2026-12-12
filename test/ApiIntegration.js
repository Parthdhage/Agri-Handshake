const { expect } = require('chai');
const { ethers } = require('hardhat');

// This integration check never opens the file-backed development database.
process.env.DATABASE_STORAGE = ':memory:';
const sequelize = require('../backend/database');
const Listing = require('../backend/models/Listing');
const Escrow = require('../backend/models/Escrow');
const { createApp } = require('../backend/app');

describe('Contract, SQLite and signed API integration', function () {
  after(async function () { await sequelize.close(); });
  it('uses on-chain ownership/status and restricts transport notes to the farmer', async function () {
    expect(sequelize.options.storage).to.equal(':memory:');
    await sequelize.sync({ force: true });
    const [, farmer, buyer, outsider] = await ethers.getSigners();
    const contract = await (await ethers.getContractFactory('AgriEscrow')).deploy();
    const unit = ethers.parseEther;
    await contract.connect(farmer).createListing('Rice', 'Grain', unit('10'), unit('1'), 'Pune', '', '', 0, 0);
    await contract.connect(buyer).makeOffer(1, unit('2'), unit('1'));
    await contract.connect(farmer).acceptOffer(1, 0);
    const server = createApp({ contract, Listing, Escrow }).listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    async function request(method, path, body, token) {
      const response = await fetch(base + path, {
        method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    }
    async function login(signer) {
      const address = await signer.getAddress();
      const challenge = await request('POST', '/api/auth/challenge', { address });
      return (await request('POST', '/api/auth/verify', { address, signature: await signer.signMessage(challenge.body.message) })).body.token;
    }
    try {
      const farmerToken = await login(farmer), buyerToken = await login(buyer), outsiderToken = await login(outsider);
      expect((await request('POST', '/api/db/listings', { chainListingId: 1 }, outsiderToken)).status).to.equal(403);
      const listing = await request('POST', '/api/db/listings', { chainListingId: 1, crop: 'Forged crop' }, farmerToken);
      expect(listing.status).to.equal(201); expect(listing.body.crop).to.equal('Rice');
      const escrow = await request('POST', '/api/db/escrows', { chainEscrowId: 1, amount: 999, status: 'RELEASED' }, buyerToken);
      expect(escrow.status).to.equal(201); expect(escrow.body.amount).to.equal(2); expect(escrow.body.status).to.equal('PENDING');
      await contract.connect(buyer).depositFunds(1, { value: unit('2') });
      const refreshed = await request('PUT', '/api/db/escrows/chain/1', { status: 'RELEASED' }, buyerToken);
      expect(refreshed.body.status).to.equal('DEPOSITED');
      const tracking = { transportMethod: 'truck', vehicleNumber: 'DEMO', driverName: 'Sample driver', driverPhone: '', pickupPoint: 'Farm Gate', estimatedDelivery: null };
      expect((await request('PUT', '/api/db/escrows/chain/1/tracking', tracking, buyerToken)).status).to.equal(403);
      expect((await request('PUT', '/api/db/escrows/chain/1/tracking', tracking, farmerToken)).status).to.equal(200);
      expect((await request('GET', '/api/db/escrows/chain/1/tracking', undefined, buyerToken)).body.vehicleNumber).to.equal('DEMO');
      expect((await request('GET', '/api/db/escrows/chain/1/tracking', undefined, outsiderToken)).status).to.equal(403);
    } finally { await new Promise(resolve => server.close(resolve)); }
  });
});
