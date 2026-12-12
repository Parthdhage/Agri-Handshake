require('dotenv').config();
const { ethers } = require('ethers');
const { DataTypes } = require('sequelize');
const sequelize = require('./database');
const Listing = require('./models/Listing');
const Escrow = require('./models/Escrow');
const { createApp } = require('./app');

const address = process.env.CONTRACT_ADDRESS;
if (!ethers.isAddress(address)) throw new Error('Deploy the local contract first to populate backend/.env.');
const provider = new ethers.JsonRpcProvider(process.env.RPC_URL || 'http://127.0.0.1:8545', 31337);
const abi = require('../artifacts/contracts/AgriEscrow.sol/AgriEscrow.json').abi;
const contract = new ethers.Contract(address, abi, provider);

async function start() {
  const network = await provider.getNetwork();
  if (network.chainId !== 31337n) throw new Error('This demo requires the local chain ID 31337.');
  await sequelize.sync();
  // Additive compatibility migration; do not use sync({alter:true}) on existing data.
  const columns = await sequelize.getQueryInterface().describeTable('Listings');
  if (!columns.chainListingId) await sequelize.getQueryInterface().addColumn('Listings', 'chainListingId', { type: DataTypes.INTEGER, allowNull: true });
  createApp({ contract, Listing, Escrow }).listen(Number(process.env.PORT || 5000), '127.0.0.1', () => console.log('Local API ready on http://127.0.0.1:' + (process.env.PORT || 5000)));
}
start().catch(error => { console.error(error.message); process.exitCode = 1; });
