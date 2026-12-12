import React, { useEffect, useState } from 'react';
import { useWallet } from '../context/WalletContext';
import { API_BASE } from '../constants/contract';
import { walletFetch } from '../api';

export default function DatabaseView() {
  const { signer, account } = useWallet();
  const [tab, setTab] = useState('listings'), [rows, setRows] = useState([]), [error, setError] = useState(''), [loading, setLoading] = useState(false);
  useEffect(() => {
    setRows([]); setError('');
  }, [account, tab]);
  async function load() {
    setLoading(true); setError('');
    try { setRows(await (await walletFetch(signer, `${API_BASE}/api/db/${tab}`)).json()); }
    catch (exception) { setError(exception.message); }
    finally { setLoading(false); }
  }
  return <main className="max-w-5xl mx-auto px-4 py-24"><h1 className="text-3xl font-bold">My local database records</h1>
    <p>Sign a wallet message to view your cached records. Payment and dispute facts are read from the local contract. Transport notes are off-chain notes, not delivery proof.</p>
    <label>Records <select value={tab} onChange={event => setTab(event.target.value)}><option value="listings">My listings</option><option value="escrows">My trades</option></select></label>
    <button className="ml-4 px-4 py-2 border rounded" onClick={load} disabled={!signer || loading}>{loading ? 'Loading…' : 'Load my records'}</button>
    {error && <p role="alert">{error}</p>}<pre className="overflow-auto mt-6">{JSON.stringify(rows, null, 2)}</pre>
  </main>;
}
