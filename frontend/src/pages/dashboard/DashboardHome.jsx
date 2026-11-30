import { useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import api from '../../config/axios';
import Counter from '../../components/ui/Counter';
import DriveImage from '../../components/ui/DriveImage';
import { formatPortalDate, formatPortalTime, isEventPast, parsePortalDate } from '../../utils/portalDate';

const QUICK_LINKS = [
  { label: 'Mark attendance', detail: 'Check in to your Talentino session', path: '/dashboard/talentino', icon: 'ph-user-check', color: '#10b981' },
  { label: 'Assessments', detail: 'Continue your aptitude and course tests', path: '/dashboard/aptitude', icon: 'ph-brain', color: '#ec4899' },
  { label: 'Application status', detail: 'Follow your placement applications', path: '/dashboard/status', icon: 'ph-list-checks', color: '#818cf8' },
  { label: 'Study material', detail: 'Open notes and course resources', path: '/dashboard/materials', icon: 'ph-books', color: '#38bdf8' },
  { label: 'Contact', detail: 'Reach your placement officer', path: '/dashboard/help#contact-tpo', icon: 'ph-address-book', color: '#f59e0b' },
];

const showDate = (event) => {
  return formatPortalDate(event.date || event['Date of the Event']) || 'Date to be announced';
};

const indiaDateKey = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);

export default function DashboardHome() {
  const { user, dashboardData, dashboardDataLoading, dashboardDataError, retryDashboardData } = useOutletContext();
  const [clockNow, setClockNow] = useState(() => new Date());
  const [gamepalState, setGamepalState] = useState({ loading: true, error: '', stats: null });
  const [gamepalReloadKey, setGamepalReloadKey] = useState(0);
  const [supportState, setSupportState] = useState({ loading: true, error: '', items: [] });
  const [supportReloadKey, setSupportReloadKey] = useState(0);
  const [materialsState, setMaterialsState] = useState({ loading: true, error: '', items: [] });
  const [materialsReloadKey, setMaterialsReloadKey] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(new Date()), 10_000);
    return () => window.clearInterval(timer);
  }, []);

  const stats = dashboardData?.stats || {};
  const firstName = (user?.name || 'Student').trim().split(/\s+/)[0];
  const hasPhoto = user?.photo && user.photo !== 'N/A';
  const attended = Number(stats.attended) || 0;
  const currentDate = new Date();
  const todayKey = indiaDateKey(currentDate);
  const upcomingEvents = (dashboardData?.events || [])
    .map((event) => ({ ...event, parsedDate: parsePortalDate(event.date || event['Date of the Event']) }))
    .filter((event) => !event.parsedDate || !isEventPast(event.date || event['Date of the Event'], event.time || event['Time of the Event'], clockNow))
    .sort((a, b) => {
      if (!a.parsedDate) return 1;
      if (!b.parsedDate) return -1;
      return a.parsedDate - b.parsedDate;
    })
    .slice(0, 4);
  const vacancyAccess = dashboardData
    ? Boolean(dashboardData.vacancyAccess)
    : /^(yes|true|1)$/i.test(String(user?.vacancyOpen || ''));
  const activeVacancyCount = Array.isArray(dashboardData?.vacancies)
    ? dashboardData.vacancies.filter((vacancy) => !isEventPast(vacancy.lastDate, undefined, clockNow)).length
    : 0;
  const upcomingSessions = (dashboardData?.upcomingTalentinoSessions || dashboardData?.onlineSessions || []).slice(0, 3);
  const pendingAttendanceCount = dashboardData?.pendingOnlineAttendanceCount ?? (dashboardData?.onlineSessions || []).filter((session) => /pending/i.test(String(session.status || ''))).length;

  let workoutPlanned = 3;
  let workoutCompleted = 0;
  if (typeof window !== 'undefined') {
    try {
      const goals = JSON.parse(localStorage.getItem(`talenzo_gamepal_goals_${user?.email || 'student'}`) || 'null');
      if (Array.isArray(goals) && goals.length) workoutPlanned = Math.min(3, goals.length);
      const completions = JSON.parse(localStorage.getItem(`talenzo_gamepal_daily_${user?.email || 'student'}_${todayKey}`) || '[]');
      if (Array.isArray(completions)) workoutCompleted = Math.min(workoutPlanned, completions.length);
    } catch {
      // Use the default three-session workout if saved progress is unavailable.
    }
  }

  useEffect(() => {
    if (!user?.email) return undefined;
    let cancelled = false;
    api.post('/api/gamepal/dashboard', {}, { timeout: 30000 })
      .then((response) => {
        if (!response.data?.success) throw new Error(response.data?.message || 'GamePal progress could not be loaded.');
        if (!cancelled) setGamepalState({ loading: false, error: '', stats: response.data.stats || null });
      })
      .catch((error) => {
        if (!cancelled) setGamepalState({ loading: false, error: error.response?.data?.message || error.message || 'GamePal progress could not be loaded.', stats: null });
      });
    return () => { cancelled = true; };
  }, [user?.email, gamepalReloadKey]);

  useEffect(() => {
    if (!user?.email) return undefined;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) setSupportState((current) => ({ ...current, loading: true, error: '' }));
    });
    api.get('/api/dashboard/support/issues', { timeout: 30000 })
      .then((response) => {
        if (!response.data?.success) throw new Error(response.data?.message || 'Help requests could not be loaded.');
        if (!cancelled) setSupportState({ loading: false, error: '', items: response.data.issues || [] });
      })
      .catch((error) => {
        if (!cancelled) setSupportState((current) => ({ ...current, loading: false, error: error.response?.data?.message || error.message || 'Help requests could not be loaded.' }));
      });
    return () => { cancelled = true; };
  }, [user?.email, supportReloadKey]);

  useEffect(() => {
    if (!user?.email) return undefined;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) setMaterialsState((current) => ({ ...current, loading: true, error: '' }));
    });
    api.post('/api/dashboard/study-materials', {}, { timeout: 30000 })
      .then((response) => {
        if (!response.data?.success) throw new Error(response.data?.message || 'Course materials could not be loaded.');
        if (!cancelled) setMaterialsState({ loading: false, error: '', items: response.data.materials || [] });
      })
      .catch((error) => {
        if (!cancelled) setMaterialsState((current) => ({ ...current, loading: false, error: error.response?.data?.message || error.message || 'Course materials could not be loaded.' }));
      });
    return () => { cancelled = true; };
  }, [user?.email, materialsReloadKey]);

  const pendingHelpCount = supportState.items.filter((item) => /pending|review|progress/i.test(String(item.status || 'pending'))).length;

  const statCards = [
    { label: 'Sessions attended', value: dashboardData ? attended : null, icon: 'ph-check-circle', color: '#10b981' },
    { label: 'Jobs applied', value: dashboardData ? stats.applied || 0 : null, icon: 'ph-briefcase', color: '#38bdf8' },
    { label: 'Interviews', value: dashboardData ? stats.interviews || 0 : null, icon: 'ph-calendar-check', color: '#f59e0b' },
    { label: 'Offers received', value: dashboardData ? stats.offers || 0 : null, icon: 'ph-certificate', color: '#a855f7' },
  ];

  return (
    <div className="dashboard-home animate-fade-in">
      <section className="dashboard-welcome-card">
        <div className="dashboard-welcome-copy">
          <p className="eyebrow">{formatPortalDate(currentDate)}</p>
          <h1>Welcome back, <span>{firstName}</span></h1>
          <p>Your classes, placement journey, and student resources are all in one place.</p>
          <div className="welcome-actions">
            <Link className="btn-action" to="/dashboard/events">Explore events <i className="ph ph-arrow-right"></i></Link>
            <Link className="welcome-secondary-action" to="/dashboard/profile">View profile</Link>
          </div>
        </div>
        <div className="welcome-student-avatar">
          {hasPhoto ? <DriveImage src={user.photo} alt={`${firstName}'s profile`}>{firstName.charAt(0).toUpperCase()}</DriveImage> : <span>{firstName.charAt(0).toUpperCase()}</span>}
        </div>
      </section>

      {dashboardDataError && (
        <div className="dashboard-data-alert" role="alert">
          <span><i className="ph ph-warning-circle" aria-hidden="true"></i> {dashboardData ? 'Some dashboard information could not be refreshed.' : dashboardDataError}</span>
          <button type="button" className="text-action" onClick={retryDashboardData}>Try again</button>
        </div>
      )}

      <Link className="dashboard-vacancy-card" to="/dashboard/vacancies">
        <span className="dashboard-vacancy-icon"><i className="ph-fill ph-briefcase"></i></span>
        <span className="dashboard-vacancy-copy">
          <strong>Latest placement openings</strong>
          <small>{vacancyAccess
            ? dashboardData ? `${activeVacancyCount} active openings matched to your course` : dashboardDataError ? 'Opening information is temporarily unavailable. Try again.' : 'Explore active openings matched to your course'
            : 'Check your opening access or contact the placement team'}</small>
        </span>
        <span className="dashboard-vacancy-action">View openings <i className="ph ph-arrow-right"></i></span>
      </Link>

      <section className="dashboard-attention-grid" aria-label="Student follow-ups and learning resources">
        <article className="dashboard-attention-card">
          <span className="dashboard-attention-icon attendance"><i className="ph ph-user-check" aria-hidden="true"></i></span>
          <div className="dashboard-attention-copy">
            <strong>Attendance review</strong>
            {dashboardDataLoading && !dashboardData ? <span role="status">Checking your online check-ins…</span>
              : dashboardDataError && !dashboardData ? <span role="alert">Your check-ins couldn’t load.</span>
                : <span>{pendingAttendanceCount ? `${pendingAttendanceCount} waiting for TPO review` : 'No check-ins waiting for review'}</span>}
          </div>
          <Link to="/dashboard/talentino" aria-label="Open Talentino attendance">Open</Link>
        </article>
        <article className="dashboard-attention-card">
          <span className="dashboard-attention-icon support"><i className="ph ph-headset" aria-hidden="true"></i></span>
          <div className="dashboard-attention-copy">
            <strong>Help requests</strong>
            {supportState.loading && !supportState.items.length ? <span role="status">Checking request status…</span>
              : supportState.error && !supportState.items.length ? <span role="alert">Request status couldn’t load.</span>
                : <span>{pendingHelpCount ? `${pendingHelpCount} awaiting staff review` : 'No requests awaiting review'}</span>}
          </div>
          {supportState.error && !supportState.items.length
            ? <button type="button" onClick={() => setSupportReloadKey((key) => key + 1)}>Retry</button>
            : <Link to="/dashboard/help#request-history">View</Link>}
        </article>
        <article className="dashboard-attention-card dashboard-materials-attention">
          <span className="dashboard-attention-icon materials"><i className="ph ph-books" aria-hidden="true"></i></span>
          <div className="dashboard-attention-copy">
            <strong>Study materials</strong>
            {materialsState.loading && !materialsState.items.length ? <span role="status">Loading course materials…</span>
              : materialsState.error && !materialsState.items.length ? <span role="alert">Course materials couldn’t load.</span>
                : materialsState.items.length ? <span>{materialsState.items.slice(0, 2).map((item) => item.topic || item.title).join(' · ')}</span>
                  : <span>No materials are listed for your course yet.</span>}
          </div>
          {materialsState.error && !materialsState.items.length
            ? <button type="button" onClick={() => setMaterialsReloadKey((key) => key + 1)}>Retry</button>
            : <Link to="/dashboard/materials">Browse</Link>}
        </article>
      </section>

      <div className="dashboard-actions-events-grid">
        <section className="portal-panel quick-actions-panel">
          <div className="panel-heading"><span className="panel-heading-icon"><i className="ph ph-squares-four"></i></span><div><h2>Quick actions</h2><p>Your most-used student tools</p></div></div>
          <div className="dashboard-quick-links">
            {QUICK_LINKS.map((item) => (
              <Link className="dashboard-quick-link" to={item.path} key={item.label}>
                <span className="quick-link-icon" style={{ color: item.color, background: `${item.color}1a` }}><i className={`ph-fill ${item.icon}`}></i></span>
                <span><strong>{item.label}</strong><small>{item.detail}</small></span>
                <i className="ph ph-arrow-up-right" aria-hidden="true"></i>
              </Link>
            ))}
          </div>
        </section>

        <section className="portal-panel upcoming-events-panel">
          <div className="panel-heading panel-heading-with-link">
            <div className="panel-heading-main"><span className="panel-heading-icon"><i className="ph ph-calendar-star"></i></span><div><h2>Upcoming events</h2><p>Drives, classes, and IPCS events</p></div></div>
            <Link className="panel-link compact-panel-link" to="/dashboard/events">All events <i className="ph ph-arrow-right"></i></Link>
          </div>
          {dashboardDataLoading && !dashboardData ? (
            <div className="dashboard-loading"><i className="ph ph-spinner animate-spin"></i> Loading events…</div>
          ) : dashboardDataError && !dashboardData ? (
            <div className="empty-panel-message" role="alert"><i className="ph ph-warning-circle"></i><strong>Events couldn’t load</strong><span>{dashboardDataError}</span><button type="button" className="text-action" onClick={retryDashboardData}>Try again</button></div>
          ) : upcomingEvents.length ? (
            <div className="upcoming-event-list">
              {upcomingEvents.map((event, index) => (
                <Link className="upcoming-event-row" to="/dashboard/events" key={event.id || event['Drive ID'] || `${event.title || event.Title}-${index}`}>
                  <span className="upcoming-event-date">{showDate(event)}</span>
                  <span className="upcoming-event-copy"><strong>{event.title || event.Title || 'IPCS event'}</strong><small>{event.type || event.Event || 'General event'}{(event.time || event['Time of the Event']) ? ` · ${formatPortalTime(event.time || event['Time of the Event']) || 'Time TBA'}` : ''}</small></span>
                  <i className="ph ph-caret-right" aria-hidden="true"></i>
                </Link>
              ))}
            </div>
          ) : <div className="empty-panel-message"><i className="ph ph-calendar-blank"></i><strong>No upcoming events</strong><span>New branch events and placement drives will show here.</span></div>}
        </section>
      </div>

      <section className="portal-panel upcoming-sessions-panel">
        <div className="panel-heading panel-heading-with-link">
          <div className="panel-heading-main"><span className="panel-heading-icon"><i className="ph ph-video-camera"></i></span><div><h2>Talentino sessions</h2><p>Sessions scheduled for your branch</p></div></div>
          <Link className="panel-link compact-panel-link" to="/dashboard/talentino">Attendance <i className="ph ph-arrow-right"></i></Link>
        </div>
        {!dashboardData && dashboardDataLoading ? (
          <div className="dashboard-loading"><i className="ph ph-spinner animate-spin"></i> Loading sessions…</div>
        ) : upcomingSessions.length ? (
          <div className="upcoming-event-list">
            {upcomingSessions.map((session) => (
              <Link className="upcoming-event-row" to="/dashboard/talentino" key={session.sessionId || `${session.title}-${session.date}`}>
                <span className="upcoming-event-date">{formatPortalDate(session.date) || 'Date to be announced'}</span>
                <span className="upcoming-event-copy"><strong>{session.title || 'Talentino session'}</strong><small>{session.mode || 'Online'}{session.time ? ` · ${formatPortalTime(session.time) || 'Time TBA'}` : ''}{session.status ? ` · ${session.status}` : ''}</small></span>
                <i className="ph ph-caret-right" aria-hidden="true"></i>
              </Link>
            ))}
          </div>
        ) : dashboardDataError && !dashboardData ? (
          <div className="empty-panel-message" role="alert"><i className="ph ph-warning-circle"></i><strong>Sessions couldn’t load</strong><span>{dashboardDataError}</span><button type="button" className="text-action" onClick={retryDashboardData}>Try again</button></div>
        ) : (
          <div className="empty-panel-message"><i className="ph ph-calendar-blank"></i><strong>No upcoming sessions</strong><span>{pendingAttendanceCount ? `${pendingAttendanceCount} online check-in${pendingAttendanceCount === 1 ? '' : 's'} awaiting review.` : 'Your branch sessions will appear here when scheduled.'}</span></div>
        )}
      </section>

      <section className="portal-panel placement-progress-panel">
        <div className="panel-heading"><span className="panel-heading-icon"><i className="ph ph-trend-up"></i></span><div><h2>Placement progress</h2><p>Your application activity at a glance</p></div></div>
        <div className="dashboard-progress-stat-grid" aria-label="Student summary">
          {statCards.map((item) => (
            <article className="dashboard-progress-stat" key={item.label}>
              <span className="dashboard-stat-icon" style={{ color: item.color, background: `${item.color}1a` }}><i className={`ph-fill ${item.icon}`}></i></span>
              <div><strong>{item.value === null ? '—' : <Counter target={Number(item.value) || 0} />}</strong><span>{item.label}</span></div>
            </article>
          ))}
        </div>
        <div className="placement-progress-list">
          <div><span>Applications</span><strong>{dashboardData ? stats.applied || 0 : '—'}</strong></div>
          <div className="placement-progress-track"><span style={{ width: `${dashboardData && stats.applied ? 100 : 0}%` }}></span></div>
          <div><span>Interviews</span><strong>{dashboardData ? stats.interviews || 0 : '—'}</strong></div>
          <div className="placement-progress-track interview-track"><span style={{ width: `${dashboardData && stats.applied ? Math.min(100, Math.round(((stats.interviews || 0) / stats.applied) * 100)) : 0}%` }}></span></div>
          <div><span>Offers</span><strong>{dashboardData ? stats.offers || 0 : '—'}</strong></div>
          <div className="placement-progress-track offer-track"><span style={{ width: `${dashboardData && stats.applied ? Math.min(100, Math.round(((stats.offers || 0) / stats.applied) * 100)) : 0}%` }}></span></div>
        </div>
        <Link className="panel-link" to="/dashboard/status">View application history <i className="ph ph-arrow-right"></i></Link>
      </section>

      <section className="dashboard-gamepal-card">
        <div className="dashboard-gamepal-copy">
          <p className="dashboard-gamepal-kicker"><i className="ph-fill ph-game-controller"></i> GamePal <span>·</span> a quick brain break</p>
          <h2>Give your mind a fresh challenge.</h2>
          <p>Build focus one short game at a time. Your daily routine is ready whenever you are.</p>
          <Link className="dashboard-gamepal-cta" to="/dashboard/gamepal">{workoutCompleted ? 'Pick up today’s challenge' : 'Start a quick workout'} <i className="ph ph-arrow-up-right"></i></Link>
        </div>
        <div className="dashboard-gamepal-art" aria-hidden="true">
          <span className="dashboard-gamepal-orbit orbit-one"></span><span className="dashboard-gamepal-orbit orbit-two"></span>
          <span className="dashboard-gamepal-brain"><i className="ph-fill ph-brain"></i><b>+1</b></span>
        </div>
        <div className="dashboard-gamepal-summary">
          <div><span>Brain score</span><strong>{gamepalState.loading || gamepalState.error ? '—' : Number(gamepalState.stats?.overallScore) || 0}</strong></div>
          <div><span>Day streak</span><strong>{gamepalState.loading || gamepalState.error ? '—' : Number(gamepalState.stats?.currentStreak) || 0} <small>days</small></strong></div>
          <div className="dashboard-gamepal-today"><span>Today’s warm-up</span><strong>{workoutCompleted}<small> / {workoutPlanned} rounds</small></strong><span className="dashboard-gamepal-progress"><i style={{ width: `${Math.min(100, Math.round((workoutCompleted / workoutPlanned) * 100))}%` }}></i></span></div>
        </div>
        {gamepalState.error && <div className="dashboard-gamepal-error" role="alert"><span>GamePal progress is temporarily unavailable.</span><button type="button" onClick={() => { setGamepalState((current) => ({ ...current, loading: true, error: '' })); setGamepalReloadKey((key) => key + 1); }}>Try again</button></div>}
      </section>
    </div>
  );
}
