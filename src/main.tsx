import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity, ArrowDown, ArrowRight, Bell, Check, ChevronDown, ChevronRight, CircleAlert,
  CircleCheck, Clock3, FlaskConical, Inbox, Layers3, List, LogOut, Menu, Plus, RotateCcw,
  Search, ShieldCheck, Terminal, UserRound, X, Zap,
} from 'lucide-react';
import type { FormEvent } from 'react';
import { ApiError, dateTime, errorText, initials, request, roleLabel, sla, statusLabels } from './data';
import type { Action, Detail, Incident, Workspace } from './data';
import './styles.css';

type Page = 'incidents' | 'inbox' | 'demo';
type Filter = 'all' | Incident['status'];
type SlaFilter = 'all' | 'breached' | 'met' | 'pending';
const pageTitles = { incidents: 'Incidents', inbox: 'Escalation inbox', demo: 'Demo lab' };
const demoAccounts = [
  { id: 'maya', name: 'Maya Chen', role: 'Team lead · Platform Ops' },
  { id: 'daniel', name: 'Daniel Lee', role: 'Engineer · Platform Ops' },
  { id: 'alex', name: 'Alex Wong', role: 'Team lead · Identity Ops' },
];

function Brand() {
  return <div className="brand"><span className="brand-mark"><Activity size={20} strokeWidth={2.7} /></span><strong>OpsDesk<span>.</span></strong></div>;
}

function Avatar({ name }: { name: string }) {
  const color = [...name].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 3;
  return <span className={'avatar avatar-' + color} aria-hidden="true">{initials(name)}</span>;
}

function SignIn({ demo, error, onLogin }: { demo: boolean; error: string; onLogin: (id: string, key?: string) => Promise<void> }) {
  const [id, setId] = useState('');
  const [key, setKey] = useState('');
  const [pending, setPending] = useState(false);
  async function login(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    try { await onLogin(id, key); } finally { setPending(false); }
  }
  return <main className="sign-in"><section className="login-card">
    <Brand /><h1>Sign in to OpsDesk</h1>
    {error && <p className="error" role="alert">{error}</p>}
    {demo ? <div className="account-list">{demoAccounts.map((account) =>
      <button key={account.id} className="account-row" onClick={() => void onLogin(account.id)}>
        <Avatar name={account.name} /><span><strong>{account.name}</strong><small>{account.role}</small></span><ArrowRight size={17} />
      </button>)}</div> :
      <form className="login-form" onSubmit={login}>
        <label>Account ID<input value={id} onChange={(event) => setId(event.target.value)} required autoComplete="username" /></label>
        <label>Access key<input type="password" value={key} onChange={(event) => setKey(event.target.value)} required autoComplete="current-password" /></label>
        <button className="primary" disabled={pending}>Sign in</button>
      </form>}
  </section></main>;
}

function Status({ status }: { status: Incident['status'] }) {
  return <span className={'status ' + status}><span />{statusLabels[status]}</span>;
}

function IncidentBoard({ data, now, onSelect }: { data: Workspace; now: number; onSelect: (id: number) => void }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [severity, setSeverity] = useState('all');
  const [assignee, setAssignee] = useState('all');
  const [slaFilter, setSlaFilter] = useState<SlaFilter>('all');
  const needle = query.trim().toLowerCase();
  const visible = data.incidents.filter((incident) =>
    (filter === 'all' || incident.status === filter)
    && (severity === 'all' || incident.severity === severity)
    && (assignee === 'all' || (assignee === 'unassigned' ? !incident.assignee_id : incident.assignee_id === assignee))
    && (slaFilter === 'all' || (slaFilter === 'breached' ? sla(incident, now).label === 'Breached'
      : slaFilter === 'met' ? sla(incident, now).label === 'Met' : !['Breached', 'Met'].includes(sla(incident, now).label)))
    && [incident.title, incident.detail, incident.service, incident.assignee, `INC-${incident.id}`].some((item) => item?.toLowerCase().includes(needle)));
  const hasFilters = filter !== 'all' || severity !== 'all' || assignee !== 'all' || slaFilter !== 'all' || needle !== '';
  const metrics = [
    { key: 'active', label: 'Active incidents', icon: Activity, tone: 'purple', description: 'Open or acknowledged' },
    { key: 'critical', label: 'Critical priority', icon: Zap, tone: 'red', description: 'Active P1 incidents' },
    { key: 'breached', label: 'SLA breaches', icon: Clock3, tone: 'amber', description: 'Missed response targets' },
    { key: 'resolved', label: 'Resolved', icon: CircleCheck, tone: 'green', description: 'Closed incidents' },
  ] as const;
  const filters = ['all', 'open', 'acknowledged', 'resolved'] as const;
  return <>
    <div className="metrics">{metrics.map(({ key, label, icon: Icon, tone, description }) =>
      <article className="metric" key={key}><div className="metric-head"><span>{label}</span><span className={'metric-icon ' + tone}><Icon size={18} /></span></div>
        <strong>{data.counts[key]}</strong><small>{description}</small></article>)}</div>
    <section className="panel queue" aria-label="Incident queue">
      <div className="queue-heading"><div><h2>Incident queue</h2><p>Track and triage alerts across your team’s services.</p></div></div>
      <div className="toolbar">
        <div className="filters" aria-label="Filter by status">{filters.map((item) => <button className={filter === item ? 'active' : ''} aria-pressed={filter === item} key={item} onClick={() => setFilter(item)}>{item === 'all' ? 'All incidents' : statusLabels[item]}</button>)}</div>
        <div className="tools"><label className="search"><Search size={16} /><input aria-label="Search incidents" placeholder="Search title, details, or ID…" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
          <select aria-label="Filter by priority" value={severity} onChange={(event) => setSeverity(event.target.value)}><option value="all">All priorities</option>{['P1', 'P2', 'P3', 'P4'].map((item) => <option key={item}>{item}</option>)}</select>
          <select aria-label="Filter by assignee" value={assignee} onChange={(event) => setAssignee(event.target.value)}><option value="all">All assignees</option><option value="unassigned">Unassigned</option>{data.members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select>
          <select aria-label="Filter by response SLA" value={slaFilter} onChange={(event) => setSlaFilter(event.target.value as SlaFilter)}><option value="all">All SLA outcomes</option><option value="breached">Breached</option><option value="met">Met</option><option value="pending">Pending</option></select>
          {hasFilters && <button className="clear-filters" onClick={() => { setFilter('all'); setQuery(''); setSeverity('all'); setAssignee('all'); setSlaFilter('all'); }}>Clear filters</button>}</div>
      </div>
      <div className="table-wrap" role="region" aria-label="Incident list" tabIndex={0}><table>
        <thead><tr><th scope="col" aria-sort="descending">Incident <ArrowDown size={13} /></th><th scope="col">Priority</th><th scope="col">Status</th><th scope="col">Assignee</th><th scope="col">Response SLA</th><th scope="col"><span className="sr-only">Details</span></th></tr></thead>
        <tbody>{visible.map((incident) => {
          const response = sla(incident, now);
          return <tr key={incident.id} onClick={() => onSelect(incident.id)}>
            <td><div className="row-incident"><span className={'incident-icon ' + incident.severity}><Activity size={17} /></span>
              <div><button className="row-title" onClick={(event) => { event.stopPropagation(); onSelect(incident.id); }}>{incident.title}</button>
                <small>INC-{incident.id}<span>·</span>{incident.service}</small></div></div></td>
            <td><span className={'priority ' + incident.severity}>{incident.severity}</span></td>
            <td><Status status={incident.status} /></td>
            <td><span className="assignee">{incident.assignee ? <><Avatar name={incident.assignee} />{incident.assignee}</> : <><span className="avatar unassigned"><UserRound size={13} /></span>Unassigned</>}</span></td>
            <td><span className={'sla ' + response.tone}>{response.tone === 'green' ? <Check size={15} /> : <Clock3 size={14} />}{response.label}</span></td>
            <td><ChevronRight className="row-arrow" size={17} /></td>
          </tr>;
        })}</tbody>
      </table></div>
      {!visible.length && <div className="empty"><Inbox size={25} /><p>No incidents match these filters.</p></div>}
      <footer className="queue-footer">Showing {visible.length} of {data.incidents.length} recent incidents</footer>
    </section>
  </>;
}

function IncidentDrawer({ id, data, now, close, onChange }: { id: number; data: Workspace; now: number; close: () => void; onChange: () => Promise<void> }) {
  const [detail, setDetail] = useState<Detail>();
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [pending, setPending] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const refresh = useCallback(async () => setDetail(await request<Detail>(`/incidents/${id}`)), [id]);
  useEffect(() => {
    dialog.current?.showModal();
    let running = true;
    const update = () => request<Detail>(`/incidents/${id}`).then((result) => {
      if (running) setDetail(result);
    }).catch((cause) => { if (running) setError(errorText(cause)); });
    void update();
    const timer = window.setInterval(update, 2000);
    return () => { running = false; window.clearInterval(timer); };
  }, [id]);

  async function send(action: Action) {
    setPending(true);
    setError('');
    try {
      await request(`/incidents/${id}`, action);
      if (action.action === 'resolve' || action.action === 'note') setText('');
      await Promise.all([refresh(), onChange()]);
    } catch (cause) { setError(errorText(cause)); } finally { setPending(false); }
  }

  const incident = detail?.incident;
  const response = incident && sla(incident, now);
  return <dialog className="drawer" ref={dialog} aria-labelledby="incident-title" onCancel={(event) => { event.preventDefault(); close(); }} onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div className="drawer-shell">
      <div className="drawer-top"><span>INC-{id}</span><button className="icon-button" aria-label="Close incident" onClick={close} autoFocus><X size={21} /></button></div>
      <h2 id="incident-title">{incident?.title ?? 'Incident details'}</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {!incident && !error && <p>Loading incident…</p>}
      {incident && <>
        <div className="drawer-badges"><span className={'priority ' + incident.severity}>{incident.severity}</span><Status status={incident.status} /><span className={'sla ' + response!.tone}><Clock3 size={14} />{response!.label}</span></div>
        <p className="incident-description">{incident.detail}</p>
        <dl className="incident-meta"><div><dt>Service</dt><dd>{incident.service}</dd></div><div><dt>Response deadline</dt><dd>{dateTime(incident.due_at)}</dd></div>
          <div><dt>Assignee</dt><dd>{data.member.role === 'lead' && incident.status !== 'resolved' ?
            <select aria-label="Assign incident" value={incident.assignee_id ?? ''} disabled={pending} onChange={(event) => void send({ action: 'assign', assigneeId: event.target.value })}>
              <option value="" disabled>Unassigned</option>{data.members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
            </select> : incident.assignee ?? 'Unassigned'}</dd></div></dl>
        {incident.status !== 'resolved' && <div className="incident-actions">
          {incident.status === 'open' && <button className="primary" disabled={pending} onClick={() => void send({ action: 'acknowledge' })}><Check size={16} /> Acknowledge</button>}
          <label>Work or resolution note<textarea placeholder="What happened or what did you change?" maxLength={1000} rows={3} value={text} onChange={(event) => setText(event.target.value)} /></label>
          <div className="button-row"><button className="secondary" disabled={pending || !text.trim()} onClick={() => void send({ action: 'note', text })}>Add note</button>
            {incident.status === 'acknowledged' && <button className="primary" disabled={pending || !text.trim()} onClick={() => void send({ action: 'resolve', text })}>Resolve incident</button>}</div>
        </div>}
        <section className="timeline"><h3>Audit timeline</h3><ol>{detail.timeline.map((event) => <li key={event.id}><span className="timeline-dot" /><div><strong>{event.actor}</strong><time dateTime={event.created_at}>{dateTime(event.created_at)}</time><p>{event.message}</p></div></li>)}</ol></section>
      </>}
    </div>
  </dialog>;
}

function App() {
  const [demo, setDemo] = useState<boolean>();
  const [data, setData] = useState<Workspace>();
  const [page, setPage] = useState<Page>('incidents');
  const [selected, setSelected] = useState<number>();
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [accountMenu, setAccountMenu] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [timeOffset, setTimeOffset] = useState(0);
  const [pending, setPending] = useState(false);
  const [lab, setLab] = useState<{ eventId: string; id: number; replayed?: boolean }>();
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    const current = generation.current;
    try {
      const workspace = await request<Workspace>('/workspace');
      if (current !== generation.current) return;
      setTimeOffset(Date.parse(workspace.serverTime) - Date.now());
      setData(workspace);
      setError('');
    } catch (cause) {
      if (current !== generation.current) return;
      if (cause instanceof ApiError && cause.status === 401) setData(undefined);
      else setError(errorText(cause));
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    async function init() {
      try {
        const config = await request<{ demo: boolean }>('/config');
        if (!mounted) return;
        setDemo(config.demo);
        try { await request<Workspace>('/workspace'); } catch (cause) {
          if (cause instanceof ApiError && cause.status === 401 && config.demo) {
            await request('/session', { memberId: 'maya' });
          } else if (!(cause instanceof ApiError && cause.status === 401)) throw cause;
        }
        if (mounted) await refresh();
      } catch (cause) { if (mounted) setError(errorText(cause)); }
      finally { if (mounted) setReady(true); }
    }
    void init();
    return () => { mounted = false; };
  }, [refresh]);

  useEffect(() => {
    if (!data) return;
    const clock = window.setInterval(() => setNow(Date.now()), 500);
    const poll = window.setInterval(refresh, 2000);
    return () => { window.clearInterval(clock); window.clearInterval(poll); };
  }, [Boolean(data), refresh]);

  async function logIn(id: string, key?: string) {
    generation.current += 1;
    setPending(true);
    try {
      await request('/session', { memberId: id, key });
      setAccountMenu(false);
      setSelected(undefined);
      setLab(undefined);
      setPage('incidents');
      await refresh();
    } catch (cause) { setError(errorText(cause)); } finally { setPending(false); }
  }

  async function logOut() {
    generation.current += 1;
    try {
      await request('/logout', {});
      setData(undefined);
      setAccountMenu(false);
      setSelected(undefined);
      setLab(undefined);
    } catch (cause) { setError(errorText(cause)); }
  }

  function navigate(next: Page) { setPage(next); setMobileNav(false); setSelected(undefined); }

  async function sendDemo(replay: boolean) {
    const eventId = replay && lab ? lab.eventId : crypto.randomUUID();
    setPending(true);
    setError('');
    try {
      const result = await request<{ id: number; duplicate: boolean }>('/demo/alert', { eventId });
      setLab({ eventId, id: result.id, replayed: result.duplicate });
      await refresh();
    } catch (cause) { setError(errorText(cause)); } finally { setPending(false); }
  }

  if (!ready) return <main className="sign-in"><Brand /><p>Opening your workspace…</p></main>;
  if (!data) return <SignIn demo={demo ?? false} error={error} onLogin={logIn} />;
  const { member, notifications } = data;
  const showLab = demo && member.team_id === 'platform';
  const time = now + timeOffset;

  return <div className="layout">
    <aside className={'sidebar ' + (mobileNav ? 'mobile-open' : '')} aria-label="Workspace navigation">
      <Brand />
      <div className="workspace-label"><span><Layers3 size={17} /></span><div><strong>{member.team_name}</strong><small>Operations workspace</small></div></div>
      <nav className="nav"><div className="nav-label">Workspace</div>
        <button className={page === 'incidents' ? 'current' : ''} aria-current={page === 'incidents' ? 'page' : undefined} onClick={() => navigate('incidents')}><List size={18} /> Incidents</button>
        <button className={page === 'inbox' ? 'current' : ''} aria-current={page === 'inbox' ? 'page' : undefined} onClick={() => navigate('inbox')}><Bell size={18} /> Escalation inbox {notifications.length > 0 && <span className="nav-count">{notifications.length}</span>}</button>
        {showLab && <><div className="nav-label demo-nav">Sandbox</div><button className={page === 'demo' ? 'current' : ''} aria-current={page === 'demo' ? 'page' : undefined} onClick={() => navigate('demo')}><FlaskConical size={18} /> Demo lab</button></>}
      </nav>
      <div className="sidebar-footer"><ShieldCheck size={16} /> {demo ? 'Demo workspace' : 'Team workspace'}</div>
    </aside>
    <div className="app-body">
      <header className="topbar">
        <div className="breadcrumb"><button className="icon-button mobile-toggle" aria-label="Toggle navigation" aria-expanded={mobileNav} onClick={() => setMobileNav(!mobileNav)}><Menu size={22} /></button><span>Workspace</span><ChevronRight size={15} /><strong>{pageTitles[page]}</strong></div>
        <div className="account">
          <button className="account-trigger" onClick={() => setAccountMenu(!accountMenu)} aria-expanded={accountMenu}><Avatar name={member.name} /><span><strong>{member.name}</strong><small>{roleLabel(member.role)}</small></span><ChevronDown size={15} /></button>
          {accountMenu && <div className="account-menu">
            {demo && demoAccounts.filter((account) => account.id !== member.id).map((account) =>
              <button key={account.id} disabled={pending} onClick={() => void logIn(account.id)}><Avatar name={account.name} /><span><strong>{account.name}</strong><small>{account.role}</small></span></button>)}
            <button onClick={() => void logOut()}><LogOut size={16} /> Sign out</button>
          </div>}
        </div>
      </header>
      <main className="main">
        <div className="page-heading"><div><h1>{pageTitles[page]}</h1><p>{page === 'incidents' ? 'Monitor, assign, and resolve operational incidents.' : page === 'inbox' ? 'Review delivered SLA escalations for your team.' : 'Simulate a failed database backup and follow it through the incident workflow.'}</p></div>
          {page === 'incidents' && showLab && <button className="primary" onClick={() => navigate('demo')}><FlaskConical size={16} /> Run demo</button>}</div>
        {error && <p className="error" role="alert">{error}</p>}
        {page === 'incidents' && <IncidentBoard key={member.team_id} data={data} now={time} onSelect={setSelected} />}
        {page === 'inbox' && <section className="panel inbox">
          <h2>Delivered escalations</h2>
          {!notifications.length && <div className="empty"><Bell size={25} /><p>No escalations have been delivered.</p></div>}
          {notifications.map((item) => <button className="notice" key={item.id} onClick={() => setSelected(item.id)}>
            <span className="metric-icon amber"><Bell size={17} /></span><span><strong>{item.title}</strong><small>INC-{item.id} · {dateTime(item.delivered_at)} · {item.attempts} {item.attempts === 1 ? 'attempt' : 'attempts'}</small></span><ChevronRight size={17} />
          </button>)}
        </section>}
        {page === 'demo' && showLab && <section className="panel lab">
          <span className="metric-icon purple"><Terminal size={20} /></span>
          <h2>PostgreSQL backup failure</h2><p>Send a synthetic P1 alert, then replay its event ID to verify that only one incident is created. Leave it unacknowledged for 20 seconds to trigger an escalation. The first delivery attempt fails on purpose, and the worker retries five seconds later.</p>
          <div className="button-row"><button className="primary" disabled={pending} onClick={() => void sendDemo(false)}><Plus size={17} /> Send sample alert</button>
            <button className="secondary" disabled={pending || !lab} onClick={() => void sendDemo(true)}><RotateCcw size={16} /> Replay same event</button></div>
          {lab && <div className="lab-result" role="status"><CircleCheck size={20} /><div><strong>{lab.replayed ? 'Duplicate recognized' : 'Incident created'}</strong><small>Event {lab.eventId}</small></div><button className="secondary" onClick={() => setSelected(lab.id)}>View INC-{lab.id} <ArrowRight size={15} /></button></div>}
        </section>}
        <footer className="main-footer"><CircleAlert size={14} /> Response SLAs measure time to first acknowledgement.</footer>
      </main>
    </div>
    {selected !== undefined && <IncidentDrawer key={selected} id={selected} data={data} now={time} close={() => setSelected(undefined)} onChange={refresh} />}
  </div>;
}

createRoot(document.getElementById('root')!).render(<App />);
