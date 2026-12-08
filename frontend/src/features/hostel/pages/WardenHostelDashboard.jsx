import React, { useCallback, useEffect, useState } from 'react';
import { useHostelApi } from '../useHostelApi.js';
import { formatInr, formatShortDate, getStatusBadgeClass } from '../hostelConstants.js';
import { VacancySummaryBar } from '../components/VacancySummaryBar.jsx';
import { InventoryManager } from '../components/InventoryManager.jsx';
import { AllocationDesk } from '../components/AllocationDesk.jsx';
import { AllocationActionsModal } from '../components/AllocationActionsModal.jsx';
import { HostelFinesPanel } from '../components/HostelFinesPanel.jsx';

const TABS = [
  { id: 'overview', label: 'Allocations & Requests' },
  { id: 'inventory', label: 'Room & Bed Inventory' },
  { id: 'residents', label: 'Active Residents (Transfer / Vacate)' },
  { id: 'fines', label: 'Fines & Hostel Dues' },
  { id: 'settings', label: 'Policy Settings' },
];

export function WardenHostelDashboard({ getToken }) {
  const api = useHostelApi({ getToken });

  const [activeTab, setActiveTab] = useState('overview');
  const [summary, setSummary] = useState(null);
  const [blocks, setBlocks] = useState([]);
  const [roomTypes, setRoomTypes] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [beds, setBeds] = useState([]);
  const [requests, setRequests] = useState([]);
  const [allocations, setAllocations] = useState([]);
  const [fines, setFines] = useState([]);
  const [settings, setSettings] = useState([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState(null);
  const [modalAction, setModalAction] = useState(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [
        summaryData,
        blocksData,
        roomTypesData,
        roomsData,
        bedsData,
        requestsData,
        allocationsData,
        finesData,
        settingsData,
      ] = await Promise.all([
        api.getVacancySummary(),
        api.listBlocks({ limit: 100 }),
        api.listRoomTypes({ limit: 100 }),
        api.listRooms({ limit: 100 }),
        api.listBeds({ limit: 100 }),
        api.listRequests({ limit: 100 }),
        api.listAllocations({ limit: 100 }),
        api.listFines({ limit: 100 }),
        api.listSettings(),
      ]);

      setSummary(summaryData);
      setBlocks(blocksData?.items || []);
      setRoomTypes(roomTypesData?.items || []);
      setRooms(roomsData?.items || []);
      setBeds(bedsData?.items || []);
      setRequests(requestsData?.items || []);
      setAllocations(allocationsData?.items || []);
      setFines(finesData?.items || []);
      setSettings(settingsData?.items || []);
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to load Hostel dashboard data' });
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const availableBeds = beds.filter((b) => b.isAllocatable);

  async function handleUpdateSetting(setting, nextValue) {
    try {
      await api.updateSetting(setting.key, { value: nextValue });
      setNotice({ type: 'success', text: `Setting ${setting.key} updated to ${nextValue}` });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to update setting' });
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Hostel Management (Warden)</h1>
          <p className="text-sm text-slate-500">
            Room & bed inventory, allocation, vacancy tracking, room transfers, vacate workflow, and Fees dues integration.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          disabled={loading}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          {loading ? 'Refreshing...' : 'Refresh Data'}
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

      <VacancySummaryBar summary={summary} loading={loading} />

      <nav className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-lg px-3.5 py-2 text-sm font-medium transition ${
              activeTab === tab.id
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {activeTab === 'overview' && (
        <AllocationDesk
          api={api}
          requests={requests}
          availableBeds={availableBeds}
          onRefresh={loadAll}
          onNotify={setNotice}
          onOpenAllocationAction={setModalAction}
        />
      )}

      {activeTab === 'inventory' && (
        <InventoryManager
          api={api}
          blocks={blocks}
          roomTypes={roomTypes}
          rooms={rooms}
          beds={beds}
          onRefresh={loadAll}
          onNotify={setNotice}
        />
      )}

      {activeTab === 'residents' && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-base font-semibold text-slate-800 mb-3">
            Hostel Allocations ({allocations.length})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <th className="py-2 pr-3">Alloc ID</th>
                  <th className="py-2 pr-3">Student</th>
                  <th className="py-2 pr-3">Block / Room / Bed</th>
                  <th className="py-2 pr-3">Year</th>
                  <th className="py-2 pr-3">Snapshot Rates</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Allocated On</th>
                  <th className="py-2 pr-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allocations.map((alloc) => (
                  <tr key={alloc.id}>
                    <td className="py-2.5 pr-3 font-medium">#{alloc.id}</td>
                    <td className="py-2.5 pr-3">Student #{alloc.studentId}</td>
                    <td className="py-2.5 pr-3">
                      {alloc.bed?.room?.block?.code}-{alloc.bed?.room?.roomNo} · Bed #{alloc.bed?.bedNo}
                    </td>
                    <td className="py-2.5 pr-3">{alloc.academicYearId}</td>
                    <td className="py-2.5 pr-3 text-xs text-slate-600">
                      Rent {formatInr(alloc.annualRentSnapshot)} · Mess {formatInr(alloc.annualMessSnapshot)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-xs font-medium ${getStatusBadgeClass(
                          alloc.status
                        )}`}
                      >
                        {alloc.status}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-xs text-slate-500">{formatShortDate(alloc.allocatedOn)}</td>
                    <td className="py-2.5 pr-3">
                      {alloc.status === 'ACTIVE' ? (
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => setModalAction({ mode: 'transfer', allocation: alloc })}
                            className="rounded border border-indigo-300 px-2 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50"
                          >
                            Transfer
                          </button>
                          <button
                            type="button"
                            onClick={() => setModalAction({ mode: 'renew', allocation: alloc })}
                            className="rounded border border-emerald-300 px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                          >
                            Renew
                          </button>
                          <button
                            type="button"
                            onClick={() => setModalAction({ mode: 'vacate', allocation: alloc })}
                            className="rounded border border-rose-300 px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                          >
                            Vacate
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">Closed</span>
                      )}
                    </td>
                  </tr>
                ))}
                {allocations.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-slate-500">
                      No allocations found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'fines' && (
        <HostelFinesPanel
          api={api}
          allocations={allocations}
          fines={fines}
          onRefresh={loadAll}
          onNotify={setNotice}
        />
      )}

      {activeTab === 'settings' && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <h3 className="text-base font-semibold text-slate-800">Hostel Policy Settings</h3>
          <div className="divide-y divide-slate-100">
            {settings.map((setting) => (
              <div key={setting.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-mono text-sm font-semibold text-slate-800">{setting.key}</p>
                  <p className="text-xs text-slate-500">{setting.description}</p>
                </div>
                <div className="flex items-center gap-2">
                  {setting.value === 'true' || setting.value === 'false' ? (
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateSetting(setting, setting.value === 'true' ? 'false' : 'true')
                      }
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        setting.value === 'true'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {setting.value === 'true' ? 'Enabled (Click to Disable)' : 'Disabled (Click to Enable)'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const val = window.prompt(`Update ${setting.key}:`, setting.value);
                        if (val !== null && val.trim()) handleUpdateSetting(setting, val.trim());
                      }}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700"
                    >
                      Value: {setting.value} (Edit)
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <AllocationActionsModal
        api={api}
        action={modalAction}
        availableBeds={availableBeds}
        onClose={() => setModalAction(null)}
        onSuccess={loadAll}
        onNotify={setNotice}
      />
    </div>
  );
}
