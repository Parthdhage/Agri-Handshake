# Agri-Handshake

A team-built crop-trading **local prototype** using React, Express, SQLite and Solidity. Farmers create listings, buyers offer a price/quantity, and a local contract holds test ETH until delivery confirmation or dispute resolution. This is a learning demo, not a public marketplace or audited financial system. No real money or private contact details are needed.

## Run locally

Use Node.js 22 and MetaMask. Install each part with `npm ci` in the root, backend and frontend directories. Then use four terminals:

```sh
# 1: root
npm run node
# 2: root, while that node stays running
npm run deploy:local
# 3
cd backend
npm start
# 4
cd frontend
npm start
```

MetaMask must use RPC http://127.0.0.1:8545, chain ID 31337. Import disposable Hardhat accounts printed by the local node. Those public test keys must never hold real funds. The deployer starts as owner/arbitrator. Use a different local account as farmer and another as buyer. The deploy script writes the contract address and backend/.env; the API uses the compiled artifact's ABI. Do not bypass a wallet safety warning—verify the local network and transaction instead.

Open http://localhost:3000. API requests stay on this computer at port 5000. The first database request asks for a wallet message signature; that creates a short-lived in-memory API session. It is separate from a payment transaction. The backend starts only after SQLite and the local chain are reachable.

## Implemented flow

1. Farmer lists a crop; a buyer offers a positive price/quantity respecting the minimum order.
2. Farmer accepts; the buyer has 24 hours to deposit the exact test ETH amount. After an unpaid deadline, either party can cancel and restore reserved stock.
3. Farmer supplies a proof reference; buyer may confirm or dispute within the prototype's 24-hour proof window.
4. Normal release is blocked while a dispute is unresolved. Only the arbitrator may resolve it. Arbitrator changes require the owner.
5. Database status is refreshed from the contract. Transport details are farmer-edited notes, not independently verified delivery information.

## Checks

```sh
# root: real escrow tests, not a starter Lock contract
npm test
# backend: signed-session and API checks
npm test
# frontend
npm test -- --watchAll=false --runInBand
npm run build
```

The database viewer shows the connected wallet's cached records; the on-chain arbitrator may inspect cached disputes. There is no hardcoded admin password. LocalStorage farmer/buyer selection controls the UI only; server-side wallet checks and contract rules decide access.

## Limits

- Keep this on the local Hardhat chain; the contract has not had an independent security audit.
- SQLite is a convenience cache. The contract determines money/status, and sync failures are reported separately from confirmed transactions. Amounts in the cache are display numbers; Solidity wei values are authoritative.
- Restarting the API clears its sessions. Restarting/resetting Hardhat requires redeployment and a fresh demo database. Back up/rename backend/database.sqlite before starting a new local chain; old transport notes must not be reused for new trades.
- IPFS references are entered manually. No Pinata upload credentials or verified oracle/delivery service are implemented. Price lookup uses CoinGecko and may be unavailable.
- The 24-hour automatic proof timeout is a classroom rule, not an assurance of fair real-world delivery verification. The owner and arbitrator are trusted demo roles.

The existing team prototype and UI are retained. [Change notes](docs/CHANGES.md) explain the maintenance. Source files retain their own license headers; the original repository did not establish a consistent project-wide license, so no new license grant is invented here.

## Funded trade without delivery proof

The local contract now gives the farmer seven days from deposit to submit proof. If no proof is submitted by the deadline, the buyer can call `refundUnfulfilledEscrow(id)` using the contract directly or the History page. The refund restores reserved inventory and cannot be repeated. This changes contract behavior and requires redeployment; the History page now displays the deadline and exposes a refund action for eligible buyers. A production payment system still needs independent review, explicit commercial terms and a tested withdrawal mechanism for smart-contract recipients.
