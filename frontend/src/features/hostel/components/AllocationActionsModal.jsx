import React, { useState } from 'react';
import { formatInr } from '../hostelConstants.js';

export function AllocationActionsModal({
  api,
  action, // { mode: 'transfer' | 'vacate' | 'renew', allocation, allocationId, requestId? }
  availableBeds = [],
  onClose,
  onSuccess,
  onNotify,
}) {
  const [targetBedId, setTargetBedId] = useState('');
  const [reason, setReason] = useState('');
  const [vacatedOn, setVacatedOn] = useState('');
  const [markBedBlocked, setMarkBedBlocked] = useState(false);
  const [blockReason, setBlockReason] = useState('');
  const [cancelErroneousCharges, setCancelErroneousCharges] = useState(false);
  const [nextAcademicYearId, setNextAcademicYearId] = useState('');
  const [busy, setBusy] = useState(false);

  if (!action) return null;

  const allocationId = action.allocation?.id || action.allocationId;

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      if (action.mode === 'transfer') {
        await api.transferAllocation(allocationId, {
          bedId: Number(targetBedId),
          reason: reason.trim(),
          ...(action.requestId ? { requestId: action.requestId } : {}),
        });
        onNotify?.({
          type: 'success',
          text: `Allocation #${allocationId} transferred atomically (billing reference preserved)`,
        });
      } else if (action.mode === 'vacate') {
        const res = await api.vacateAllocation(allocationId, {
          reason: reason.trim(),
          ...(vacatedOn ? { vacatedOn } : {}),
          markBedBlocked,
          ...(markBedBlocked ? { blockReason: blockReason.trim() } : {}),
          cancelErroneousCharges,
          ...(action.requestId ? { requestId: action.requestId } : {}),
        });
        const duesNote = res.outstandingDues?.hasOutstandingDues
          ? ' (Bed released; remaining hostel dues stay payable in Fees)'
          : '';
        onNotify?.({ type: 'success', text: `Allocation #${allocationId} vacated${duesNote}` });
      } else if (action.mode === 'renew') {
        await api.renewAllocation(allocationId, Number(nextAcademicYearId));
        onNotify?.({
          type: 'success',
          text: `Allocation #${allocationId} renewed for academic year #${nextAcademicYearId}`,
        });
      }
      await onSuccess?.();
      onClose?.();
    } catch (err) {
      onNotify?.({ type: 'error', text: err.message || 'Action failed' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <h3 className="text-lg font-semibold text-slate-900">
            {action.mode === 'transfer' && `Room Change / Transfer (Allocation #${allocationId})`}
            {action.mode === 'vacate' && `Vacate Hostel Bed (Allocation #${allocationId})`}
            {action.mode === 'renew' && `Year-End Renewal (Allocation #${allocationId})`}
          </h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600">
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {action.mode === 'transfer' && (
            <>
              <p className="text-xs text-slate-600">
                v1 room changes require the same gender policy and identical annual rent & mess rates. Existing annual charges are preserved without re-billing.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Target Available Bed</label>
                <select
                  required
                  value={targetBedId}
                  onChange={(e) => setTargetBedId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select target bed</option>
                  {availableBeds.map((bed) => (
                    <option key={bed.id} value={bed.id}>
                      {bed.room?.block?.code} · {bed.room?.roomNo} · Bed #{bed.bedNo} ({bed.room?.roomType?.name} ·{' '}
                      {formatInr(bed.room?.roomType?.annualRent)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Reason for Transfer</label>
                <textarea
                  required
                  minLength={3}
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  placeholder="Enter reason for room change..."
                />
              </div>
            </>
          )}

          {action.mode === 'vacate' && (
            <>
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                Vacating releases the bed immediately and closes pending requests. Any unpaid hostel dues remain payable in Fees (no automatic refund).
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Vacate Reason</label>
                <textarea
                  required
                  minLength={3}
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  placeholder="End of term, course completion, withdrawal..."
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Vacate Date (optional, defaults to IST today)</label>
                <input
                  type="date"
                  value={vacatedOn}
                  onChange={(e) => setVacatedOn(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={markBedBlocked}
                  onChange={(e) => setMarkBedBlocked(e.target.checked)}
                />
                Block bed for maintenance/damage after vacate
              </label>
              {markBedBlocked && (
                <input
                  required
                  placeholder="Describe damage or repair reason"
                  value={blockReason}
                  onChange={(e) => setBlockReason(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              )}
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={cancelErroneousCharges}
                  onChange={(e) => setCancelErroneousCharges(e.target.checked)}
                />
                Cancel erroneous unpaid room/mess charges via Fees (refused if already paid)
              </label>
            </>
          )}

          {action.mode === 'renew' && (
            <>
              <p className="text-xs text-slate-600">
                Explicitly renews this bed for the next academic year, checks tuition clearance, and creates fresh HOSTEL_ROOM & HOSTEL_MESS demands.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Next Academic Year ID</label>
                <input
                  required
                  type="number"
                  min="1"
                  placeholder="e.g. 2027"
                  value={nextAcademicYearId}
                  onChange={(e) => setNextAcademicYearId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              disabled={busy}
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {busy ? 'Processing...' : 'Confirm'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
