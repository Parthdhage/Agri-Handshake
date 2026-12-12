const fs = require('fs');
const path = require('path');
const { ethers } = require('hardhat');

async function main() {
  const contract = await (await ethers.getContractFactory('AgriEscrow')).deploy();
  await contract.waitForDeployment();
  const address = await contract.getAddress();
  const constants = path.join(__dirname, '../frontend/src/constants/contract.js');
  const source = fs.readFileSync(constants, 'utf8').replace(/export const CONTRACT_ADDRESS = "0x[0-9a-fA-F]+"/, `export const CONTRACT_ADDRESS = "${address}"`);
  fs.writeFileSync(constants, source);
  fs.writeFileSync(path.join(__dirname, '../backend/.env'), `PORT=5000\nRPC_URL=http://127.0.0.1:8545\nCONTRACT_ADDRESS=${address}\n`);
  console.log('Local AgriEscrow deployed:', address, '(chain ID 31337). Restart the API after redeploying.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
