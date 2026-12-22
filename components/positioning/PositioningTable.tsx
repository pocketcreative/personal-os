'use client';
import { useCallback, useEffect, useState } from 'react';
import { helperLink, partnerLink, sheetStatus, type SheetRow } from '@/lib/positioning';

const REFRESH_MS = 20_000;

const when = (iso: string) => new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Singapore', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true,
}).format(new Date(iso));

function Row({ sheet, onRemoved }: { sheet: SheetRow; onRemoved: () => void }) {
  const [note, setNote] = useState<string | null>(null);
  const status = sheetStatus(sheet);
  const percent = sheet.total ? Math.round((sheet.done / sheet.total) * 100) : 0;

  const copy = async () => {
    try { await navigator.clipboard.writeText(partnerLink(sheet.token)); setNote('Link copied'); }
    catch { setNote('Could not copy. Open the sheet instead.'); }
    setTimeout(() => setNote(null), 2500);
  };
  const remove = async () => {
    if (!confirm(`Remove ${sheet.name}? Their link stops working and the sheet leaves this list.`)) return;
    const res = await fetch(`/api/positioning-sheets/${sheet.id}`, { method: 'DELETE' });
    if (res.ok) onRemoved(); else setNote('Could not remove. Try again.');
  };

  return (
    <tr>
      <td>
        <div className="links-page-name">{sheet.name}</div>
        <div className="positioning-sub">{sheet.email}</div>
      </td>
      <td>
        <div className="positioning-count">{sheet.total ? `${sheet.done} of ${sheet.total}` : 'No answers yet'}</div>
        <div className="positioning-bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={`${sheet.name} progress`}>
          <i style={{ width: `${percent}%` }} />
        </div>
      </td>
      <td>
        <div>{when(sheet.updated_at)}</div>
        <div className="positioning-sub">by {sheet.last_by === 'brendan' ? 'you' : 'partner'}</div>
      </td>
      <td><span className="positioning-status" data-status={status}>{status}</span></td>
      <td>
        <div className="positioning-actions">
          <a className="positioning-btn primary" href={helperLink(sheet.token)} target="_blank" rel="noopener noreferrer">Open and edit</a>
          <button className="positioning-btn" onClick={copy}>Copy partner link</button>
          <button className="positioning-btn danger" onClick={remove}>Remove</button>
        </div>
        {note && <div className="positioning-sub" role="status">{note}</div>}
      </td>
    </tr>
  );
}

// The last copy seen in this tab. Shown straight away on return, then refreshed.
let lastSheets: SheetRow[] | null = null;

export default function PositioningTable() {
  const [sheets, setSheets] = useState<SheetRow[] | null>(lastSheets);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/positioning-sheets', { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      lastSheets = await res.json() as SheetRow[];
      setSheets(lastSheets);
      setError(false);
    } catch { setError(true); }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const id = setInterval(() => { if (document.visibilityState === 'visible') load(); }, REFRESH_MS);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [load]);

  return (
    <div className="links-page">
      <h1 className="links-page-title">Positioning</h1>
      <p className="links-page-intro">See how far each partner is in the positioning quiz. Open a sheet to read it and help edit.</p>
      {error && <p className="links-page-intro" role="alert">Could not load the list. It tries again every 20 seconds.</p>}
      {sheets && sheets.length === 0 && <p className="links-page-intro">No partners yet. They show up here once they enter their name in the quiz.</p>}
      {sheets && sheets.length > 0 && (
        <div className="links-page-table-wrap">
          <table className="links-page-table">
            <thead><tr><th>Partner</th><th>Progress</th><th>Last edited</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>{sheets.map((s) => <Row key={s.id} sheet={s} onRemoved={load} />)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
