jest.mock('./constants/contract', () => ({ API_BASE: 'http://local-api' }));

const response = (body, status = 200) => ({
  ok: status >= 200 && status < 300, status,
  json: async () => body,
  clone: () => response(body, status),
});
const signer = address => ({ getAddress: jest.fn(async () => address), signMessage: jest.fn(async () => 'signed-challenge') });

beforeEach(() => { jest.resetModules(); global.fetch = jest.fn(); });

test('an API request signs a challenge and sends its session token', async () => {
  fetch.mockResolvedValueOnce(response({ message: 'Sign in to the local prototype' }))
    .mockResolvedValueOnce(response({ token: 'demo-session', expiresAt: Date.now() + 60000 }))
    .mockResolvedValueOnce(response({ status: 'PENDING' }));
  const { walletFetch } = require('./api');
  const wallet = signer('0x-demo-wallet');
  const result = await walletFetch(wallet, 'http://local-api/api/db/escrows');
  expect(wallet.signMessage).toHaveBeenCalledWith('Sign in to the local prototype');
  expect(fetch.mock.calls[2][1].headers.Authorization).toBe('Bearer demo-session');
  expect((await result.json()).status).toBe('PENDING');
});

test('a valid session is reused without asking for another signature', async () => {
  fetch.mockResolvedValueOnce(response({ message: 'Sign in' }))
    .mockResolvedValueOnce(response({ token: 'demo-session', expiresAt: Date.now() + 60000 }))
    .mockResolvedValue(response([]));
  const { walletFetch } = require('./api');
  const wallet = signer('0x-demo-wallet');
  await walletFetch(wallet, 'http://local-api/api/db/listings');
  await walletFetch(wallet, 'http://local-api/api/db/escrows');
  expect(wallet.signMessage).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledTimes(4);
});

test('a refused database write is reported as an error', async () => {
  fetch.mockResolvedValueOnce(response({ message: 'Sign in' }))
    .mockResolvedValueOnce(response({ token: 'demo-session', expiresAt: Date.now() + 60000 }))
    .mockResolvedValueOnce(response({ error: 'Only the farmer can edit transport notes' }, 403));
  const { walletFetch } = require('./api');
  await expect(walletFetch(signer('0x-demo-wallet'), 'http://local-api/api/db/escrows/chain/1/tracking', { method: 'PUT' }))
    .rejects.toThrow('Only the farmer can edit transport notes');
});

test('a disconnected visitor cannot start an authenticated API request', async () => {
  const { walletFetch } = require('./api');
  await expect(walletFetch(null, 'http://local-api/api/db/listings')).rejects.toThrow('Connect your wallet first');
  expect(fetch).not.toHaveBeenCalled();
});
