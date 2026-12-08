import React, { useState } from 'react';
import {
  CSV_ROOMS_SAMPLE,
  HOSTEL_GENDER_OPTIONS,
  HOSTEL_ROOM_STATUS_OPTIONS,
  formatInr,
  getStatusBadgeClass,
} from '../hostelConstants.js';

export function InventoryManager({
  api,
  blocks = [],
  roomTypes = [],
  rooms = [],
  beds = [],
  onRefresh,
  onNotify,
}) {
  const [blockForm, setBlockForm] = useState({ code: '', name: '', genderType: 'MALE' });
  const [roomTypeForm, setRoomTypeForm] = useState({
    code: '',
    name: '',
    capacity: 2,
    annualRent: '36000.00',
    annualMessCharge: '24000.00',
  });
  const [roomForm, setRoomForm] = useState({ blockId: '', roomNo: '', floor: 1, roomTypeId: '' });
  const [csvText, setCsvText] = useState(CSV_ROOMS_SAMPLE);
  const [bedFilterStatus, setBedFilterStatus] = useState('');
  const [busy, setBusy] = useState(false);

  async function runAction(fn, successMessage) {
    setBusy(true);
    try {
      await fn();
      onNotify?.({ type: 'success', text: successMessage });
      await onRefresh?.();
    } catch (err) {
      onNotify?.({ type: 'error', text: err.message || 'Inventory update failed' });
    } finally {
      setBusy(false);
    }
  }

  const handleCreateBlock = (e) => {
    e.preventDefault();
    runAction(() => api.createBlock(blockForm), `Block ${blockForm.code.toUpperCase()} created`);
  };

  const handleCreateRoomType = (e) => {
    e.preventDefault();
    runAction(
      () =>
        api.createRoomType({
          ...roomTypeForm,
          capacity: Number(roomTypeForm.capacity),
        }),
      `Room type ${roomTypeForm.code.toUpperCase()} created`
    );
  };

  const handleCreateRoom = (e) => {
    e.preventDefault();
    runAction(
      () =>
        api.createRoom({
          blockId: Number(roomForm.blockId),
          roomNo: roomForm.roomNo,
          floor: Number(roomForm.floor),
          roomTypeId: Number(roomForm.roomTypeId),
        }),
      `Room ${roomForm.roomNo} created with auto-generated beds`
    );
  };

  const handleCsvImport = (e) => {
    e.preventDefault();
    runAction(() => api.importRoomsCsv(csvText), 'Rooms imported from CSV');
  };

  const handleToggleBedBlock = (bed) => {
    if (bed.status === 'OCCUPIED') return;
    if (bed.status === 'AVAILABLE') {
      const reason = window.prompt(`Enter maintenance/repair reason for blocking Bed #${bed.bedNo}:`);
      if (!reason || reason.trim().length < 3) return;
      runAction(
        () => api.updateBed(bed.id, { status: 'BLOCKED', blockReason: reason.trim() }),
        `Bed #${bed.bedNo} blocked for maintenance`
      );
    } else {
      runAction(
        () => api.updateBed(bed.id, { status: 'AVAILABLE' }),
        `Bed #${bed.bedNo} marked available`
      );
    }
  };

  const handleRoomStatusChange = (room, nextStatus) => {
    runAction(
      () => api.updateRoom(room.id, { status: nextStatus }),
      `Room ${room.roomNo} status updated to ${nextStatus}`
    );
  };

  const filteredBeds = bedFilterStatus ? beds.filter((b) => b.status === bedFilterStatus) : beds;

  return (
    <div className="space-y-6">
      {/* Row 1: Create Block & Room Type */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={handleCreateBlock} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <h3 className="text-base font-semibold text-slate-800">Add Hostel Block</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              required
              placeholder="Code (e.g. BH1)"
              value={blockForm.code}
              onChange={(e) => setBlockForm((s) => ({ ...s, code: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Block Name"
              value={blockForm.name}
              onChange={(e) => setBlockForm((s) => ({ ...s, name: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={blockForm.genderType}
              onChange={(e) => setBlockForm((s) => ({ ...s, genderType: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {HOSTEL_GENDER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <button
            disabled={busy}
            type="submit"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            Create Block
          </button>
        </form>

        <form onSubmit={handleCreateRoomType} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <h3 className="text-base font-semibold text-slate-800">Add Room Type & Rate Card</h3>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <input
              required
              placeholder="Code"
              value={roomTypeForm.code}
              onChange={(e) => setRoomTypeForm((s) => ({ ...s, code: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Name"
              value={roomTypeForm.name}
              onChange={(e) => setRoomTypeForm((s) => ({ ...s, name: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              type="number"
              min="1"
              max="20"
              placeholder="Beds"
              value={roomTypeForm.capacity}
              onChange={(e) => setRoomTypeForm((s) => ({ ...s, capacity: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Annual Rent"
              value={roomTypeForm.annualRent}
              onChange={(e) => setRoomTypeForm((s) => ({ ...s, annualRent: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Annual Mess"
              value={roomTypeForm.annualMessCharge}
              onChange={(e) => setRoomTypeForm((s) => ({ ...s, annualMessCharge: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <button
            disabled={busy}
            type="submit"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            Create Room Type
          </button>
        </form>
      </div>

      {/* Row 2: Create Room & Bulk CSV Import */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={handleCreateRoom} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <h3 className="text-base font-semibold text-slate-800">Add Room (Auto-Creates Beds)</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <select
              required
              value={roomForm.blockId}
              onChange={(e) => setRoomForm((s) => ({ ...s, blockId: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Select Block</option>
              {blocks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} ({b.genderType})
                </option>
              ))}
            </select>
            <input
              required
              placeholder="Room No (A-101)"
              value={roomForm.roomNo}
              onChange={(e) => setRoomForm((s) => ({ ...s, roomNo: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              type="number"
              min="0"
              placeholder="Floor"
              value={roomForm.floor}
              onChange={(e) => setRoomForm((s) => ({ ...s, floor: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              required
              value={roomForm.roomTypeId}
              onChange={(e) => setRoomForm((s) => ({ ...s, roomTypeId: e.target.value }))}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Room Type</option>
              {roomTypes.map((rt) => (
                <option key={rt.id} value={rt.id}>
                  {rt.code} ({rt.capacity} beds · {formatInr(rt.annualRent)})
                </option>
              ))}
            </select>
          </div>
          <button
            disabled={busy}
            type="submit"
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            Create Room
          </button>
        </form>

        <form onSubmit={handleCsvImport} className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <h3 className="text-base font-semibold text-slate-800">Bulk Import Rooms (CSV)</h3>
          <textarea
            rows={3}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="w-full rounded-lg border border-slate-300 p-2 font-mono text-xs"
          />
          <button
            disabled={busy}
            type="submit"
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            Import CSV Rooms
          </button>
        </form>
      </div>

      {/* Rooms Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-base font-semibold text-slate-800 mb-3">Rooms Inventory ({rooms.length})</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2 pr-3">Block</th>
                <th className="py-2 pr-3">Room</th>
                <th className="py-2 pr-3">Floor</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Beds (Avail/Occ/Blk)</th>
                <th className="py-2 pr-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rooms.map((room) => (
                <tr key={room.id}>
                  <td className="py-2 pr-3 font-medium">{room.block?.code || room.blockId}</td>
                  <td className="py-2 pr-3">{room.roomNo}</td>
                  <td className="py-2 pr-3">{room.floor}</td>
                  <td className="py-2 pr-3">
                    {room.roomType?.name || room.roomTypeId} (
                    {room.roomType ? formatInr(room.roomType.annualRent) : '—'})
                  </td>
                  <td className="py-2 pr-3">
                    <span className="text-emerald-700 font-medium">{room.bedSummary?.available ?? 0}</span> /{' '}
                    <span className="text-blue-700 font-medium">{room.bedSummary?.occupied ?? 0}</span> /{' '}
                    <span className="text-rose-700 font-medium">{room.bedSummary?.blocked ?? 0}</span>
                  </td>
                  <td className="py-2 pr-3">
                    <select
                      disabled={busy}
                      value={room.status}
                      onChange={(e) => handleRoomStatusChange(room, e.target.value)}
                      className="rounded border border-slate-300 px-2 py-1 text-xs"
                    >
                      {HOSTEL_ROOM_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
              {rooms.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">
                    No hostel rooms configured yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bed Vacancy Grid */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-base font-semibold text-slate-800">Bed Vacancy Tracker ({filteredBeds.length})</h3>
          <div className="flex gap-2">
            {['', 'AVAILABLE', 'OCCUPIED', 'BLOCKED'].map((status) => (
              <button
                key={status || 'ALL'}
                type="button"
                onClick={() => setBedFilterStatus(status)}
                className={`rounded-lg px-3 py-1 text-xs font-medium border ${
                  bedFilterStatus === status
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-300'
                }`}
              >
                {status || 'All Beds'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {filteredBeds.map((bed) => (
            <div key={bed.id} className="rounded-lg border border-slate-200 p-3 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">
                    {bed.room?.block?.code}-{bed.room?.roomNo} · Bed #{bed.bedNo}
                  </span>
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${getStatusBadgeClass(bed.status)}`}>
                    {bed.status}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {bed.room?.roomType?.name} · Floor {bed.room?.floor}
                </p>
                {bed.blockReason && (
                  <p className="mt-1 text-xs text-rose-700">Reason: {bed.blockReason}</p>
                )}
              </div>
              <div className="mt-3">
                <button
                  type="button"
                  disabled={busy || bed.status === 'OCCUPIED'}
                  onClick={() => handleToggleBedBlock(bed)}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  {bed.status === 'OCCUPIED'
                    ? 'Occupied (Protected)'
                    : bed.status === 'BLOCKED'
                      ? 'Unblock Bed'
                      : 'Block for Repair'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
