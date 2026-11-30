import { statusTone } from './admissionsConstants.js';

export function StatusBadge({ status }) {
  return <span className={`erp-badge ${statusTone(status)}`}>{status}</span>;
}

export function HistoryTimeline({ history }) {
  if (!history.length) {
    return <p className="erp-subtitle">No status transitions recorded yet.</p>;
  }
  return (
    <ul className="erp-timeline">
      {history.map((item, idx) => (
        <li key={`${item.changedAt}-${idx}`}>
          <div>
            <strong>{item.fromStatus ? `${item.fromStatus} -> ${item.toStatus}` : item.toStatus}</strong>
          </div>
          <div className="erp-subtitle">
            {new Date(item.changedAt).toLocaleString()}
          </div>
          {item.remark && <p style={{ margin: '0.25rem 0 0' }}>Remark: {item.remark}</p>}
        </li>
      ))}
    </ul>
  );
}
