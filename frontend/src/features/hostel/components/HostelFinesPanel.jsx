import React, { useState } from 'react';
import { formatInr, formatShortDate, getStatusBadgeClass } from '../hostelConstants.js';

export function HostelFinesPanel({ api, allocations = [], fines = [], onRefresh, onNotify }) {
  const [fineForm, setFineForm] = useState({
    allocationId: '',
    amount: '',
    reason: '',
    dueDate: '',
  });
  const [selectedDues, setSelectedDues] = useState(null);
  const [busy, setBusy] = useState(false);

  async function handleImposeFine(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.imposeFine(Number(fineForm.allocationId), {
        amount: fineForm.amount,
        reason: fineForm.reason.trim(),
        dueDate: fineForm.dueDate,
      });
      onNotify?.({
        type: 'success',
        text: `Fine imposed (${formatInr(res.fine.amount)}) & Fees demand #${res.demandId} created`,
      });
      setFineForm({ allocationId: '', amount: '', reason: '', dueDate: '' });
      await onRefresh?.();
    } catch (err) {
      onNotify?.({ type: 'error', text: err.message || 'Failed to impose hostel fine' });
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelFine(fine) {
    const reason = window.prompt(`Enter cancellation reason for Fine #${fine.id}:`);
    if (!reason || reason.trim().length < 3) return;
    setBusy(true);
    try {
      await api.cancelFine(fine.id, reason.trim());
      onNotify?.({ type: 'success', text: `Fine #${fine.id} cancelled through Fees` });
      await onRefresh?.();
    } catch (err) {
      onNotify?.({ type: 'error', text: err.message || 'Cannot cancel fine' });
    } finally {
      setBusy(false);
    }
  }

  async function handleInspectDues(allocationId) {
    setBusy(true);
    try {
      const data = await api.getAllocationDues(allocationId);
      setSelectedDues(data);
    } catch (err) {
      onNotify?.({ type: 'error', text: err.message || 'Unable to load live hostel dues from Fees' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Impose Fine Form */}
        <form onSubmit={handleImposeFine} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <h3 className="text-base font-semibold text-slate-800">Impose Hostel Fine (Synced with Fees)</h3>
          <select
            required
            value={fineForm.allocationId}
            onChange={(e) => setFineForm((s) => ({ ...s, allocationId: e.target.value }))}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="">Select Allocation / Resident</option>
            {allocations.map((a) => (
              <option key={a.id} value={a.id}>
                Alloc #{a.id} · Student #{a.studentId} · {a.bed?.room?.block?.code}-{a.bed?.room?.roomNo} (
                {a.status})
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input
              required
              placeholder="Amount (e.g. 500.00)"
              value={fineForm.amount}
              onChange={(e) => setFineForm((s) => ({ ...s, amount: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              type="date"
              value={fineForm.dueDate}
              onChange={(e) => setFineForm((s) => ({ ...s, dueDate: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <input
            required
            minLength={3}
            placeholder="Written reason shown to student in Fees statement"
            value={fineForm.reason}
            onChange={(e) => setFineForm((s) => ({ ...s, reason: e.target.value }))}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            disabled={busy}
            type="submit"
            className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50"
          >
            Impose Fine & Create Fee Demand
          </button>
        </form>

        {/* Live Hostel Dues Inspector */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-800">Live Hostel Dues Lookup</h3>
            <select
              onChange={(e) => e.target.value && handleInspectDues(Number(e.target.value))}
              defaultValue=""
              className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
            >
              <option value="">Inspect Allocation Dues...</option>
              {allocations.map((a) => (
                <option key={a.id} value={a.id}>
                  Allocation #{a.id} (Student #{a.studentId})
                </option>
              ))}
            </select>
          </div>
          {selectedDues ? (
            <div className="space-y-2 text-sm">
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-lg bg-slate-50 p-2.5">
                  <p className="text-[11px] text-slate-500">Total Billed</p>
                  <p className="font-bold text-slate-900">{formatInr(selectedDues.totals?.billedAmount)}</p>
                </div>
                <div className="rounded-lg bg-emerald-50 p-2.5">
                  <p className="text-[11px] text-emerald-700">Paid</p>
                  <p className="font-bold text-emerald-800">{formatInr(selectedDues.totals?.paidAmount)}</p>
                </div>
                <div className="rounded-lg bg-rose-50 p-2.5">
                  <p className="text-[11px] text-rose-700">Pending</p>
                  <p className="font-bold text-rose-800">{formatInr(selectedDues.totals?.pendingAmount)}</p>
                </div>
              </div>
              <div className="text-xs text-slate-600 space-y-1 pt-1">
                {selectedDues.roomRent && (
                  <p>
                    Room Rent: <strong>{formatInr(selectedDues.roomRent.amount)}</strong> ({selectedDues.roomRent.status})
                  </p>
                )}
                {selectedDues.messCharge && (
                  <p>
                    Mess Charge: <strong>{formatInr(selectedDues.messCharge.amount)}</strong> ({selectedDues.messCharge.status})
                  </p>
                )}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500 py-6 text-center">
              Select an allocation above to fetch live payment status directly from the Fees module.
            </p>
          )}
        </div>
      </div>

      {/* Fines Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-base font-semibold text-slate-800 mb-3">Hostel Fines Ledger ({fines.length})</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2 pr-3">ID</th>
                <th className="py-2 pr-3">Student</th>
                <th className="py-2 pr-3">Amount</th>
                <th className="py-2 pr-3">Reason</th>
                <th className="py-2 pr-3">Imposed On</th>
                <th className="py-2 pr-3">Fine Status</th>
                <th className="py-2 pr-3">Fees Status</th>
                <th className="py-2 pr-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {fines.map((fine) => (
                <tr key={fine.id}>
                  <td className="py-2 pr-3 font-medium">#{fine.id}</td>
                  <td className="py-2 pr-3">Student #{fine.studentId}</td>
                  <td className="py-2 pr-3 font-semibold">{formatInr(fine.amount)}</td>
                  <td className="py-2 pr-3 text-xs text-slate-600">{fine.reason}</td>
                  <td className="py-2 pr-3 text-xs text-slate-500">{formatShortDate(fine.imposedOn)}</td>
                  <td className="py-2 pr-3">
                    <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${getStatusBadgeClass(fine.status)}`}>
                      {fine.status}
                    </span>
                  </td>
                  <td className="py-2 pr-3">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-xs font-medium ${getStatusBadgeClass(
                        fine.paymentStatus || 'PENDING'
                      )}`}
                    >
                      {fine.paymentStatus || 'UNAVAILABLE'}
                    </span>
                  </td>
                  <td className="py-2 pr-3">
                    {fine.status === 'IMPOSED' && fine.paymentStatus !== 'PAID' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleCancelFine(fine)}
                        className="rounded-md border border-rose-300 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                      >
                        Cancel Fine
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {fines.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-slate-500">
                    No hostel fines recorded.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
