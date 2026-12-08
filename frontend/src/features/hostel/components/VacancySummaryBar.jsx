import React from 'react';

export function VacancySummaryBar({ summary, loading = false }) {
  if (loading && !summary) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 animate-pulse">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-20 rounded-xl bg-slate-200" />
        ))}
      </div>
    );
  }

  if (!summary) return null;

  const cards = [
    { label: 'Total Beds', value: summary.totalBeds, tone: 'text-slate-900' },
    { label: 'Occupied', value: summary.occupiedBeds, tone: 'text-blue-700' },
    { label: 'Vacant (Allocatable)', value: summary.vacantBeds, tone: 'text-emerald-700' },
    { label: 'Blocked / Repair', value: summary.blockedBeds, tone: 'text-rose-700' },
    { label: 'Occupancy Rate', value: `${summary.occupancyPercentage}%`, tone: 'text-indigo-700' },
  ];

  return (
    <section className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {cards.map((card) => (
          <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{card.label}</p>
            <p className={`mt-1 text-2xl font-bold ${card.tone}`}>{card.value}</p>
          </div>
        ))}
      </div>

      {Array.isArray(summary.byBlock) && summary.byBlock.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-800">Block-wise Vacancy & Occupancy</h3>
            <span className="text-xs text-slate-500">
              Pending Requests: <strong>{summary.pendingRequests}</strong> · Active Allocations:{' '}
              <strong>{summary.activeAllocations}</strong>
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {summary.byBlock.map((b) => (
              <div key={b.blockId} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-semibold text-slate-800">
                    {b.code} — {b.name} ({b.genderType})
                  </span>
                  <span className="text-xs font-medium text-slate-600">{b.occupancyPercentage}% full</span>
                </div>
                <div className="mt-2 h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className="h-full bg-blue-600 transition-all"
                    style={{ width: `${Math.min(100, b.occupancyPercentage)}%` }}
                  />
                </div>
                <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-600">
                  <span>Rooms: {b.roomCount}</span>
                  <span>Occupied: {b.occupiedBeds}</span>
                  <span className="text-emerald-700 font-medium">Vacant: {b.allocatableBeds}</span>
                  <span className="text-rose-700">Blocked: {b.blockedBeds}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
