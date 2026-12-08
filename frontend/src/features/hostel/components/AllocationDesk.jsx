import React, { useState } from 'react';
import {
  HOSTEL_REQUEST_KIND_LABELS,
  formatInr,
  formatShortDate,
  getStatusBadgeClass,
} from '../hostelConstants.js';

export function AllocationDesk({
  api,
  requests = [],
  availableBeds = [],
  onRefresh,
  onNotify,
  onOpenAllocationAction,
}) {
  const [allocForm, setAllocForm] = useState({
    studentId: '',
    bedId: '',
    academicYearId: '2026',
    requestId: '',
  });
  const [suggestions, setSuggestions] = useState([]);
  const [eligibilityError, setEligibilityError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function handleFetchSuggestions() {
    if (!allocForm.studentId) return;
    setBusy(true);
    try {
      const data = await api.suggestBeds({ studentId: Number(allocForm.studentId), limit: 6 });
      setSuggestions(data?.items || []);
    } catch (err) {
      onNotify?.({ type: 'error', text: err.message || 'Could not load bed suggestions' });
    } finally {
      setBusy(false);
    }
  }

  async function handleAllocate(e) {
    e.preventDefault();
    setBusy(true);
    setEligibilityError(null);
    try {
      const payload = {
        studentId: Number(allocForm.studentId),
        bedId: Number(allocForm.bedId),
        academicYearId: Number(allocForm.academicYearId),
      };
      if (allocForm.requestId) payload.requestId = Number(allocForm.requestId);

      const result = await api.allocateBed(payload);
      onNotify?.({
        type: 'success',
        text: `Allocated Bed #${result.allocation.bedId} to Student #${payload.studentId} & generated room/mess demands`,
      });
      setAllocForm({ studentId: '', bedId: '', academicYearId: allocForm.academicYearId, requestId: '' });
      setSuggestions([]);
      await onRefresh?.();
    } catch (err) {
      if (err.code === 'HOSTEL_TUITION_ELIGIBILITY_FAILED' && err.details) {
        setEligibilityError(err.details);
      }
      onNotify?.({ type: 'error', text: err.message || 'Allocation failed' });
    } finally {
      setBusy(false);
    }
  }

  async function handleRejectRequest(req) {
    const reason = window.prompt(`Enter rejection reason for Request #${req.id}:`);
    if (!reason || reason.trim().length < 3) return;
    setBusy(true);
    try {
      await api.rejectRequest(req.id, reason.trim());
      onNotify?.({ type: 'success', text: `Request #${req.id} rejected` });
      await onRefresh?.();
    } catch (err) {
      onNotify?.({ type: 'error', text: err.message || 'Failed to reject request' });
    } finally {
      setBusy(false);
    }
  }

  function prefillFromRequest(req) {
    if (req.kind === 'ALLOCATION') {
      setAllocForm({
        studentId: String(req.studentId),
        bedId: '',
        academicYearId: String(req.academicYearId),
        requestId: String(req.id),
      });
    } else if (req.kind === 'CHANGE_ROOM' && req.allocationId) {
      onOpenAllocationAction?.({ mode: 'transfer', allocationId: req.allocationId, requestId: req.id });
    } else if (req.kind === 'VACATE' && req.allocationId) {
      onOpenAllocationAction?.({ mode: 'vacate', allocationId: req.allocationId, requestId: req.id });
    }
  }

  const pendingRequests = requests.filter((r) => r.status === 'PENDING');

  return (
    <div className="space-y-6">
      {/* Direct Allocation / Request Fulfillment Form */}
      <form onSubmit={handleAllocate} className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-800">Allocate Hostel Bed</h3>
            <p className="text-xs text-slate-500">
              Checks active student status, gender policy, and tuition clearance inside one atomic transaction with HOSTEL_ROOM & HOSTEL_MESS billing.
            </p>
          </div>
          {allocForm.requestId && (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">
              Fulfilling Request #{allocForm.requestId}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            required
            type="number"
            min="1"
            placeholder="Student ID"
            value={allocForm.studentId}
            onChange={(e) => setAllocForm((s) => ({ ...s, studentId: e.target.value }))}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            required
            type="number"
            min="1"
            placeholder="Academic Year ID"
            value={allocForm.academicYearId}
            onChange={(e) => setAllocForm((s) => ({ ...s, academicYearId: e.target.value }))}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <select
            required
            value={allocForm.bedId}
            onChange={(e) => setAllocForm((s) => ({ ...s, bedId: e.target.value }))}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-2"
          >
            <option value="">Select Available Bed</option>
            {availableBeds.map((bed) => (
              <option key={bed.id} value={bed.id}>
                {bed.room?.block?.code} ({bed.room?.block?.genderType}) · Room {bed.room?.roomNo} · Bed #{bed.bedNo} —{' '}
                {bed.room?.roomType?.name} ({formatInr(bed.room?.roomType?.annualRent)})
              </option>
            ))}
          </select>
        </div>

        {eligibilityError && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            <p className="font-semibold">Fees Eligibility Refusal: {eligibilityError.reason}</p>
            <p className="mt-1">
              Required: {formatInr(eligibilityError.requiredAmount)} · Paid:{' '}
              {formatInr(eligibilityError.paidAmount)} · Pending: {formatInr(eligibilityError.pendingAmount)}
            </p>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            disabled={busy}
            type="submit"
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            Confirm Allocation & Raise Dues
          </button>
          <button
            disabled={busy || !allocForm.studentId}
            type="button"
            onClick={handleFetchSuggestions}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Suggest Compatible Beds
          </button>
        </div>

        {suggestions.length > 0 && (
          <div className="rounded-lg border border-indigo-100 bg-indigo-50/50 p-3 space-y-2">
            <p className="text-xs font-semibold text-indigo-900">Recommended Beds (Rule-Based Ranking)</p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {suggestions.map((s) => (
                <button
                  key={s.bedId}
                  type="button"
                  onClick={() => setAllocForm((f) => ({ ...f, bedId: String(s.bedId) }))}
                  className="text-left rounded-lg border border-indigo-200 bg-white p-2.5 hover:border-indigo-500"
                >
                  <p className="text-sm font-semibold text-slate-800">
                    {s.blockCode} · {s.roomNo} · Bed #{s.bedNo}
                  </p>
                  <p className="text-xs text-slate-600">
                    {s.roomTypeName} · Rent {formatInr(s.annualRent)}
                  </p>
                  <p className="mt-1 text-[11px] text-indigo-700">{s.reasons.join(' • ')}</p>
                </button>
              ))}
            </div>
          </div>
        )}
      </form>

      {/* Pending Requests Queue */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-base font-semibold text-slate-800 mb-3">
          Pending Student Requests ({pendingRequests.length})
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2 pr-3">ID</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Student ID</th>
                <th className="py-2 pr-3">Preference / Remark</th>
                <th className="py-2 pr-3">Submitted</th>
                <th className="py-2 pr-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pendingRequests.map((req) => (
                <tr key={req.id}>
                  <td className="py-2.5 pr-3 font-medium">#{req.id}</td>
                  <td className="py-2.5 pr-3">
                    <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${getStatusBadgeClass(req.status)}`}>
                      {HOSTEL_REQUEST_KIND_LABELS[req.kind] || req.kind}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3">#{req.studentId}</td>
                  <td className="py-2.5 pr-3 text-xs text-slate-600">
                    {req.preferredRoomType?.name ? `Room Type: ${req.preferredRoomType.name} · ` : ''}
                    {req.remark || '—'}
                  </td>
                  <td className="py-2.5 pr-3 text-xs text-slate-500">{formatShortDate(req.createdAt)}</td>
                  <td className="py-2.5 pr-3 flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => prefillFromRequest(req)}
                      className="rounded-md bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700"
                    >
                      {req.kind === 'ALLOCATION'
                        ? 'Allocate'
                        : req.kind === 'CHANGE_ROOM'
                          ? 'Transfer'
                          : 'Vacate'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRejectRequest(req)}
                      className="rounded-md border border-rose-300 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                    >
                      Reject
                    </button>
                  </td>
                </tr>
              ))}
              {pendingRequests.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">
                    No pending hostel requests.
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
