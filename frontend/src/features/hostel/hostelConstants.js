export const HOSTEL_GENDER_OPTIONS = Object.freeze([
  { value: 'MALE', label: 'Boys (Male)' },
  { value: 'FEMALE', label: 'Girls (Female)' },
]);

export const HOSTEL_ROOM_STATUS_OPTIONS = Object.freeze([
  { value: 'ACTIVE', label: 'Active' },
  { value: 'MAINTENANCE', label: 'Maintenance' },
  { value: 'CLOSED', label: 'Closed' },
]);

export const HOSTEL_BED_STATUS_OPTIONS = Object.freeze([
  { value: 'AVAILABLE', label: 'Available' },
  { value: 'OCCUPIED', label: 'Occupied' },
  { value: 'BLOCKED', label: 'Blocked (Repair)' },
]);

export const HOSTEL_REQUEST_KIND_LABELS = Object.freeze({
  ALLOCATION: 'New Bed Allocation',
  CHANGE_ROOM: 'Room Change',
  VACATE: 'Vacate Hostel',
});

export const STATUS_BADGE_CLASSES = Object.freeze({
  ACTIVE: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  AVAILABLE: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  PAID: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  ALLOCATED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  APPROVED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  OCCUPIED: 'bg-blue-100 text-blue-800 border-blue-200',
  TRANSFERRED: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  PENDING: 'bg-amber-100 text-amber-800 border-amber-200',
  PARTIAL: 'bg-amber-100 text-amber-800 border-amber-200',
  MAINTENANCE: 'bg-amber-100 text-amber-800 border-amber-200',
  IMPOSED: 'bg-orange-100 text-orange-800 border-orange-200',
  BLOCKED: 'bg-rose-100 text-rose-800 border-rose-200',
  REJECTED: 'bg-rose-100 text-rose-800 border-rose-200',
  CLOSED: 'bg-slate-200 text-slate-700 border-slate-300',
  VACATED: 'bg-slate-200 text-slate-700 border-slate-300',
  CANCELLED: 'bg-slate-200 text-slate-700 border-slate-300',
});

export const CSV_ROOMS_SAMPLE = [
  'blockCode,roomNo,floor,roomTypeCode,status',
  'BH1,A-101,1,DOUBLE,ACTIVE',
  'BH1,A-102,1,DOUBLE,ACTIVE',
].join('\n');

export function getStatusBadgeClass(status) {
  return STATUS_BADGE_CLASSES[status] || 'bg-slate-100 text-slate-700 border-slate-200';
}

export function formatInr(amount) {
  if (amount === null || amount === undefined || amount === '') return '₹0.00';
  const num = Number(amount);
  if (!Number.isFinite(num)) return String(amount);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatShortDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toISOString().slice(0, 10);
}
