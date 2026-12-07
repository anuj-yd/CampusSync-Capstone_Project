import React, { useCallback, useEffect, useState } from 'react';
import { useHostelApi } from '../useHostelApi.js';
import {
  HOSTEL_REQUEST_KIND_LABELS,
  formatInr,
  formatShortDate,
  getStatusBadgeClass,
} from '../hostelConstants.js';

export function StudentHostelPortal({ getToken }) {
  const api = useHostelApi({ getToken });

  const [allocation, setAllocation] = useState(null);
  const [dues, setDues] = useState(null);
  const [requests, setRequests] = useState([]);
  const [blocks, setBlocks] = useState([]);
  const [roomTypes, setRoomTypes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState(null);

  const [allocReqForm, setAllocReqForm] = useState({
    academicYearId: '2026',
    roomTypeId: '',
    preferredBlockId: '',
    remark: '',
  });
  const [changeForm, setChangeForm] = useState({
    kind: 'CHANGE_ROOM',
    preferredBlockId: '',
    remark: '',
  });
  const [busy, setBusy] = useState(false);

  const loadStudentHostelData = useCallback(async () => {
    setLoading(true);
    try {
      const [allocData, duesData, reqData, blocksData, rtData] = await Promise.all([
        api.getOwnAllocation(),
        api.getOwnDues().catch(() => null),
        api.listOwnRequests({ limit: 50 }),
        api.listBlocks({ active: true, limit: 100 }),
        api.listRoomTypes({ active: true, limit: 100 }),
      ]);
      setAllocation(allocData);
      setDues(duesData);
      setRequests(reqData?.items || []);
      setBlocks(blocksData?.items || []);
      setRoomTypes(rtData?.items || []);
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Unable to load your hostel details' });
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    loadStudentHostelData();
  }, [loadStudentHostelData]);

  async function handleSubmitAllocationRequest(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.submitRequest({
        kind: 'ALLOCATION',
        academicYearId: Number(allocReqForm.academicYearId),
        roomTypeId: Number(allocReqForm.roomTypeId),
        ...(allocReqForm.preferredBlockId ? { preferredBlockId: Number(allocReqForm.preferredBlockId) } : {}),
        ...(allocReqForm.remark.trim() ? { remark: allocReqForm.remark.trim() } : {}),
      });
      setNotice({ type: 'success', text: 'Hostel bed request submitted to the Warden.' });
      setAllocReqForm((s) => ({ ...s, remark: '' }));
      await loadStudentHostelData();
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to submit hostel request' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitChangeOrVacate(e) {
    e.preventDefault();
    if (!allocation) return;
    setBusy(true);
    try {
      await api.submitRequest({
        kind: changeForm.kind,
        allocationId: allocation.id,
        ...(changeForm.kind === 'CHANGE_ROOM' && changeForm.preferredBlockId
          ? { preferredBlockId: Number(changeForm.preferredBlockId) }
          : {}),
        remark: changeForm.remark.trim(),
      });
      setNotice({
        type: 'success',
        text: `${HOSTEL_REQUEST_KIND_LABELS[changeForm.kind]} request submitted for Warden approval.`,
      });
      setChangeForm((s) => ({ ...s, remark: '' }));
      await loadStudentHostelData();
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Request submission failed' });
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelRequest(reqId) {
    setBusy(true);
    try {
      await api.cancelOwnRequest(reqId);
      setNotice({ type: 'success', text: `Request #${reqId} cancelled.` });
      await loadStudentHostelData();
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Could not cancel request' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Hostel</h1>
          <p className="text-sm text-slate-500">
            View your room assignment, live hostel dues & fines, and submit allocation, room-change, or vacate requests.
          </p>
        </div>
        <button
          type="button"
          onClick={loadStudentHostelData}
          disabled={loading}
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700"
        >
          {loading ? 'Loading...' : 'Refresh'}
        </button>
      </header>

      {notice && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm ${
            notice.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs font-semibold">
            Dismiss
          </button>
        </div>
      )}

      {/* Current Allocation Card & Live Dues Card */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-800">Current Room Assignment</h2>
          {allocation ? (
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Block</dt>
                <dd className="font-semibold text-slate-900">
                  {allocation.bed?.room?.block?.code} — {allocation.bed?.room?.block?.name}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Room & Bed</dt>
                <dd className="font-semibold text-slate-900">
                  Room {allocation.bed?.room?.roomNo} · Bed #{allocation.bed?.bedNo}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Room Type</dt>
                <dd className="text-slate-800">{allocation.bed?.room?.roomType?.name || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Allocated On</dt>
                <dd className="text-slate-800">{formatShortDate(allocation.allocatedOn)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Annual Room Rent</dt>
                <dd className="font-medium text-slate-900">{formatInr(allocation.annualRentSnapshot)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Annual Mess Charge</dt>
                <dd className="font-medium text-slate-900">{formatInr(allocation.annualMessSnapshot)}</dd>
              </div>
            </dl>
          ) : (
            <p className="mt-4 text-sm text-slate-500">
              No hostel bed is currently allocated to your account. Submit a request below to apply.
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-800">Hostel Dues & Fines (Live from Fees)</h2>
          {dues ? (
            <div className="mt-3 space-y-3">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-slate-50 p-2">
                  <p className="text-[11px] text-slate-500">Billed</p>
                  <p className="text-sm font-bold text-slate-900">{formatInr(dues.totals?.billedAmount)}</p>
                </div>
                <div className="rounded-lg bg-emerald-50 p-2">
                  <p className="text-[11px] text-emerald-700">Paid</p>
                  <p className="text-sm font-bold text-emerald-800">{formatInr(dues.totals?.paidAmount)}</p>
                </div>
                <div className="rounded-lg bg-rose-50 p-2">
                  <p className="text-[11px] text-rose-700">Pending</p>
                  <p className="text-sm font-bold text-rose-800">{formatInr(dues.totals?.pendingAmount)}</p>
                </div>
              </div>
              {Array.isArray(dues.fines) && dues.fines.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-slate-700">Hostel Fines</p>
                  {dues.fines.map((fine) => (
                    <div
                      key={fine.id}
                      className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5 text-xs"
                    >
                      <span>
                        {fine.reason} ({formatInr(fine.amount)})
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 font-medium ${getStatusBadgeClass(
                          fine.paymentStatus || fine.status
                        )}`}
                      >
                        {fine.paymentStatus || fine.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="mt-4 text-sm text-slate-500">
              Live hostel dues status is currently unavailable. Check the Fees portal for full payment details.
            </p>
          )}
        </div>
      </div>

      {/* Request Form (New Allocation OR Room Change / Vacate) */}
      {!allocation ? (
        <form
          onSubmit={handleSubmitAllocationRequest}
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 shadow-sm"
        >
          <h2 className="text-base font-semibold text-slate-800">Request a Hostel Bed</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              required
              type="number"
              min="1"
              placeholder="Academic Year ID"
              value={allocReqForm.academicYearId}
              onChange={(e) => setAllocReqForm((s) => ({ ...s, academicYearId: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              required
              value={allocReqForm.roomTypeId}
              onChange={(e) => setAllocReqForm((s) => ({ ...s, roomTypeId: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Preferred Room Type</option>
              {roomTypes.map((rt) => (
                <option key={rt.id} value={rt.id}>
                  {rt.name} ({rt.capacity}-sharing · {formatInr(rt.annualRent)}/yr)
                </option>
              ))}
            </select>
            <select
              value={allocReqForm.preferredBlockId}
              onChange={(e) => setAllocReqForm((s) => ({ ...s, preferredBlockId: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Preferred Block (Optional)</option>
              {blocks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name} ({b.genderType})
                </option>
              ))}
            </select>
          </div>
          <input
            placeholder="Optional note for the Warden"
            value={allocReqForm.remark}
            onChange={(e) => setAllocReqForm((s) => ({ ...s, remark: e.target.value }))}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            disabled={busy}
            type="submit"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            Submit Hostel Request
          </button>
        </form>
      ) : (
        <form
          onSubmit={handleSubmitChangeOrVacate}
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 shadow-sm"
        >
          <h2 className="text-base font-semibold text-slate-800">Request Room Change or Vacate</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={changeForm.kind}
              onChange={(e) => setChangeForm((s) => ({ ...s, kind: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="CHANGE_ROOM">Request Room Change (Same-Price Room Type)</option>
              <option value="VACATE">Request to Vacate Hostel</option>
            </select>
            {changeForm.kind === 'CHANGE_ROOM' && (
              <select
                value={changeForm.preferredBlockId}
                onChange={(e) => setChangeForm((s) => ({ ...s, preferredBlockId: e.target.value }))}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Preferred Block (Optional)</option>
                {blocks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <textarea
            required
            minLength={3}
            rows={2}
            placeholder="Reason for room change or vacate request..."
            value={changeForm.remark}
            onChange={(e) => setChangeForm((s) => ({ ...s, remark: e.target.value }))}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            disabled={busy}
            type="submit"
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            Submit {HOSTEL_REQUEST_KIND_LABELS[changeForm.kind]} Request
          </button>
        </form>
      )}

      {/* Own Requests History */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-slate-800 mb-3">My Hostel Requests ({requests.length})</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2 pr-3">ID</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Note / Decision Reason</th>
                <th className="py-2 pr-3">Date</th>
                <th className="py-2 pr-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {requests.map((req) => (
                <tr key={req.id}>
                  <td className="py-2 pr-3 font-medium">#{req.id}</td>
                  <td className="py-2 pr-3">{HOSTEL_REQUEST_KIND_LABELS[req.kind] || req.kind}</td>
                  <td className="py-2 pr-3">
                    <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${getStatusBadgeClass(req.status)}`}>
                      {req.status}
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-xs text-slate-600">
                    {req.decisionReason ? `Warden: ${req.decisionReason}` : req.remark || '—'}
                  </td>
                  <td className="py-2 pr-3 text-xs text-slate-500">{formatShortDate(req.createdAt)}</td>
                  <td className="py-2 pr-3">
                    {req.status === 'PENDING' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleCancelRequest(req.id)}
                        className="rounded border border-rose-300 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                      >
                        Cancel
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {requests.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">
                    You have not submitted any hostel requests yet.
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
