const { expect } = require('chai');
const { ethers } = require('hardhat');
const { time, loadFixture } = require('@nomicfoundation/hardhat-network-helpers');
const unit = ethers.parseEther;

async function tradeFixture() {
  const [owner, farmer, buyer, outsider] = await ethers.getSigners();
  const contract = await (await ethers.getContractFactory('AgriEscrow')).deploy();
  await contract.connect(farmer).createListing('Rice', 'Grain', unit('10'), unit('1'), 'Pune', '', '', 0, unit('1'));
  await contract.connect(buyer).makeOffer(1, unit('2'), unit('1'));
  await contract.connect(farmer).acceptOffer(1, 0);
  return { contract, owner, farmer, buyer, outsider };
}
async function fundedFixture() {
  const setup = await tradeFixture();
  await setup.contract.connect(setup.buyer).depositFunds(1, { value: unit('2') });
  return setup;
}
async function proofFixture() {
  const setup = await fundedFixture();
  await setup.contract.connect(setup.farmer).uploadDeliveryProof(1, 'demo-proof-cid');
  return setup;
}

describe('AgriEscrow local prototype', function () {
  it('only the owner can replace the arbitrator, and zero is refused', async function () {
    const { contract, outsider, owner } = await loadFixture(tradeFixture);
    await expect(contract.connect(outsider).setArbitrator(outsider.address)).to.be.revertedWithCustomError(contract, 'OwnableUnauthorizedAccount');
    await expect(contract.setArbitrator(ethers.ZeroAddress)).to.be.revertedWith('Zero arbitrator');
    await contract.connect(owner).setArbitrator(outsider.address);
    expect(await contract.arbitrator()).to.equal(outsider.address);
  });
  it('refuses zero-price, zero-quantity and below-minimum offers', async function () {
    const { contract, buyer } = await loadFixture(tradeFixture);
    await expect(contract.connect(buyer).makeOffer(1, 0, unit('1'))).to.be.reverted;
    await expect(contract.connect(buyer).makeOffer(1, unit('1'), 0)).to.be.reverted;
    await expect(contract.connect(buyer).makeOffer(1, unit('0.5'), unit('1'))).to.be.revertedWith('Below minimum order');
  });
  it('refuses a listing without stock', async function () {
    const { contract, farmer } = await loadFixture(tradeFixture);
    await expect(contract.connect(farmer).createListing('Rice', 'Grain', 0, unit('1'), 'Pune', '', '', 0, 0)).to.be.reverted;
  });
  it('only accepts the exact deposit from the buyer', async function () {
    const { contract, buyer, outsider } = await loadFixture(tradeFixture);
    await expect(contract.connect(outsider).depositFunds(1, { value: unit('2') })).to.be.revertedWith('Only buyer');
    await expect(contract.connect(buyer).depositFunds(1, { value: unit('1') })).to.be.revertedWith('Incorrect ETH amount');
    await contract.connect(buyer).depositFunds(1, { value: unit('2') });
    expect((await contract.getEscrow(1)).details.deposited).to.equal(true);
  });
  it('requires nonempty delivery proof from the farmer', async function () {
    const { contract, farmer, buyer } = await loadFixture(fundedFixture);
    await expect(contract.connect(buyer).uploadDeliveryProof(1, 'proof')).to.be.revertedWith('Only farmer');
    await expect(contract.connect(farmer).uploadDeliveryProof(1, '')).to.be.revertedWith('Proof required');
  });
  it('completes deposit, proof, confirmation and a single payment', async function () {
    const { contract, buyer, farmer } = await loadFixture(proofFixture);
    await contract.connect(buyer).confirmDelivery(1);
    await expect(contract.connect(buyer).releasePayment(1)).to.changeEtherBalance(farmer, unit('2'));
    expect((await contract.getEscrow(1)).state.released).to.equal(true);
    await expect(contract.connect(buyer).releasePayment(1)).to.be.revertedWith('Already released');
    await expect(contract.connect(buyer).disputeDelivery(1, 'late', '')).to.be.revertedWith('Already released');
  });
  it('blocks both release paths while a confirmed trade is disputed', async function () {
    const { contract, buyer, farmer } = await loadFixture(proofFixture);
    await contract.connect(buyer).confirmDelivery(1);
    await contract.connect(buyer).disputeDelivery(1, 'Wrong goods', 'buyer-proof');
    await time.increase(86401);
    await expect(contract.connect(farmer).releasePayment(1)).to.be.revertedWith('Disputed - contact support');
    await expect(contract.connect(farmer).forceReleaseAfterTimeout(1)).to.be.reverted;
    const status = await contract.getEscrowStatus(1);
    expect(status[0]).to.equal('DISPUTED'); expect(status[2]).to.equal(false);
  });
  it('only the arbitrator can resolve a dispute with an exact split', async function () {
    const { contract, buyer, outsider, farmer } = await loadFixture(proofFixture);
    await contract.connect(buyer).disputeDelivery(1, 'Wrong goods', 'proof');
    await expect(contract.connect(outsider).resolveDispute(1, unit('1'), unit('1'))).to.be.revertedWith('Only arbitrator');
    await expect(contract.resolveDispute(1, unit('1'), 0)).to.be.revertedWith('Invalid split sum');
    await expect(contract.resolveDispute(1, unit('1'), unit('1'))).to.changeEtherBalances([farmer, buyer], [unit('1'), unit('1')]);
    expect((await contract.getEscrow(1)).state.resolved).to.equal(true);
  });
  it('lets the farmer release after an unanswered proof timeout', async function () {
    const { contract, farmer } = await loadFixture(proofFixture);
    await expect(contract.connect(farmer).forceReleaseAfterTimeout(1)).to.be.revertedWith('24hrs not passed');
    await time.increase(86401);
    await contract.connect(farmer).forceReleaseAfterTimeout(1);
    expect((await contract.getEscrow(1)).state.released).to.equal(true);
  });
  it('restores stock when an unfunded offer expires and cannot cancel twice', async function () {
    const { contract, farmer, buyer } = await loadFixture(tradeFixture);
    expect((await contract.getListing(1)).quantity).to.equal(unit('8'));
    await time.increaseTo(await contract.depositDeadline(1));
    await contract.connect(farmer).cancelUnfundedEscrow(1);
    expect((await contract.getListing(1)).quantity).to.equal(unit('10'));
    expect(await contract.cancelled(1)).to.equal(true);
    await expect(contract.connect(buyer).depositFunds(1, { value: unit('2') })).to.be.revertedWith('Escrow cancelled');
    await expect(contract.connect(farmer).cancelUnfundedEscrow(1)).to.be.revertedWith('Escrow cancelled');
  });
  it('does not allow early, outsider or funded cancellation', async function () {
    const { contract, farmer, outsider } = await loadFixture(tradeFixture);
    await expect(contract.connect(farmer).cancelUnfundedEscrow(1)).to.be.revertedWith('Deposit window open');
    await expect(contract.connect(outsider).cancelUnfundedEscrow(1)).to.be.revertedWith('Only trade party');
    const setup = await loadFixture(fundedFixture);
    await expect(setup.contract.connect(setup.farmer).cancelUnfundedEscrow(1)).to.be.revertedWith('Already deposited');
  });
  it('refunds the buyer and restores stock if proof is never uploaded', async function () {
    const { contract, buyer, farmer, outsider } = await loadFixture(fundedFixture);
    await expect(contract.connect(buyer).refundUnfulfilledEscrow(1)).to.be.revertedWith('Proof window open');
    await expect(contract.connect(outsider).refundUnfulfilledEscrow(1)).to.be.revertedWith('Only buyer');
    await time.increaseTo(await contract.proofDeadline(1));
    await expect(contract.connect(farmer).uploadDeliveryProof(1, 'late')).to.be.revertedWith('Proof deadline passed');
    await expect(contract.connect(buyer).refundUnfulfilledEscrow(1)).to.changeEtherBalance(buyer, unit('2'));
    expect(await contract.cancelled(1)).to.equal(true);
    expect((await contract.getListing(1)).quantity).to.equal(unit('10'));
    await expect(contract.connect(buyer).refundUnfulfilledEscrow(1)).to.be.revertedWith('Trade not refundable');
  });
  it('does not refund a trade with timely proof', async function () {
    const { contract, buyer } = await loadFixture(proofFixture);
    await time.increaseTo(await contract.proofDeadline(1));
    await expect(contract.connect(buyer).refundUnfulfilledEscrow(1)).to.be.revertedWith('Proof already uploaded');
  });
});
