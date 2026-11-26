export type Member = { id: string; name: string; role: 'lead' | 'engineer' };
export type SessionMember = Member & { team_id: string; team_name: string };
export type Incident = {
  id: number;
  title: string;
  detail: string;
  service: string;
  severity: 'P1' | 'P2' | 'P3' | 'P4';
  status: 'open' | 'acknowledged' | 'resolved';
  assignee_id: string | null;
  assignee: string | null;
  created_at: string;
  due_at: string;
  acknowledged_at: string | null;
  escalated_at: string | null;
};
export type TimelineEvent = { id: number; actor: string; message: string; created_at: string };
export type Notice = { id: number; title: string; delivered_at: string; attempts: number };
export type Workspace = {
  member: SessionMember;
  members: Member[];
  incidents: Incident[];
  notifications: Notice[];
  counts: Record<'active' | 'critical' | 'breached' | 'resolved', number>;
  serverTime: string;
};
export type Detail = { incident: Incident; timeline: TimelineEvent[] };
export type Action =
  | { action: 'acknowledge' }
  | { action: 'assign'; assigneeId: string }
  | { action: 'note' | 'resolve'; text: string };

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function request<T>(url: string, body?: object): Promise<T> {
  const response = await fetch('/api' + url, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new ApiError(response.status, data.error ?? 'Request failed.');
  return data;
}

export const errorText = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong.';
export const initials = (name: string) => name.split(' ').map((word) => word[0]).slice(0, 2).join('');
export const dateTime = (value: string) => new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit',
}).format(new Date(value));
export const roleLabel = (role: Member['role']) => role === 'lead' ? 'Team lead' : 'Engineer';
export const statusLabels = { open: 'Open', acknowledged: 'Acknowledged', resolved: 'Resolved' };

export function sla(incident: Incident, now: number) {
  const due = Date.parse(incident.due_at);
  if (incident.acknowledged_at) {
    return Date.parse(incident.acknowledged_at) <= due ? { label: 'Met', tone: 'green' } : { label: 'Breached', tone: 'red' };
  }
  const remaining = Math.ceil((due - now) / 1000);
  if (remaining <= 0) return { label: 'Breached', tone: 'red' };
  const label = remaining < 60 ? `${remaining}s left`
    : remaining < 3600 ? `${Math.ceil(remaining / 60)}m left`
    : `${Math.floor(remaining / 3600)}h ${Math.floor(remaining % 3600 / 60)}m left`;
  return { label, tone: remaining <= 300 ? 'amber' : 'muted' };
}
