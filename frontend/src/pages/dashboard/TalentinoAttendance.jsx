import { useState, useEffect, useCallback } from 'react';
import { useOutletContext } from 'react-router-dom';
import api from '../../config/axios';
import { formatPortalDate, formatPortalTime } from '../../utils/portalDate';
import { getPortalLocation, getPortalLocationErrorMessage } from '../../utils/portalLocation';

export default function TalentinoAttendance() {
  const { user } = useOutletContext();
  const [data, setData] = useState({ stats: {}, attendanceHistory: [], onlineSessions: [], isScheduledToday: false, hasMarkedToday: false });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  // Form States
  const [gpsCoords, setGpsCoords] = useState(null);
  const [locStatus, setLocStatus] = useState("Click to Capture GPS Location");
  const [gpsLoading, setGpsLoading] = useState(false);
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [attStatus, setAttStatus] = useState(null);
  const [attendanceSubmitting, setAttendanceSubmitting] = useState(false);
  const [onlineSubmitting, setOnlineSubmitting] = useState('');
  const [onlineStatus, setOnlineStatus] = useState(null);

  const fetchDashboardData = useCallback(async () => {
    if (!user || !user.email) return;
    try {
      const res = await api.post('/api/dashboard/data', {}, { timeout: 30000 });
      if (!res.data.success) throw new Error(res.data?.message || 'Talentino attendance could not be loaded.');
      setData(res.data);
      setLoadError('');
    } catch (error) {
      console.error("Dashboard fetch error:", error);
      setLoadError(error.response?.data?.message || 'Talentino attendance could not be loaded. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user?.email) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => { if (!cancelled) void fetchDashboardData(); }, 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [fetchDashboardData, reloadKey, user?.email]);

  const retryLoad = () => {
    setLoading(true);
    setLoadError('');
    setReloadKey((key) => key + 1);
  };

  const captureGPS = async () => {
    if (loadError || gpsLoading) return;
    if (!data.isScheduledToday || data.hasMarkedToday) return;
    setGpsCoords(null);
    setGpsLoading(true);
    setLocStatus('Requesting precise location access…');
    try {
      const position = await getPortalLocation();
      setGpsCoords({ lat: position.latitude, lng: position.longitude });
      const accuracy = position.accuracy ? `, ±${Math.round(position.accuracy)} m accuracy` : '';
      setLocStatus(`${position.latitude.toFixed(4)}, ${position.longitude.toFixed(4)} (GPS verified${accuracy})`);
    } catch (error) {
      setLocStatus(getPortalLocationErrorMessage(error));
    } finally {
      setGpsLoading(false);
    }
  };

  const submitOnlineAttendance = async sessionId => {
    setOnlineSubmitting(sessionId);
    setOnlineStatus(null);
    try {
      const response = await api.post('/api/dashboard/attendance', { sessionId }, { timeout: 30000 });
      if (!response.data?.success) throw new Error(response.data?.message || 'Could not submit attendance. Please try again.');
      setOnlineStatus({ type: 'success', message: response.data?.message || 'Attendance was submitted for TPO review.' });
      await fetchDashboardData();
    } catch (error) {
      setOnlineStatus({ type: 'error', message: error.response?.data?.message || 'Could not submit attendance. Please try again.' });
    } finally {
      setOnlineSubmitting('');
    }
  };

  const submitAttendance = async () => {
    if (attendanceSubmitting || !gpsCoords || rating < 1) return;
    setAttendanceSubmitting(true);
    setAttStatus({ type: 'info', message: 'Verifying location and syncing with server...' });
    try {
      const res = await api.post('/api/dashboard/attendance', {
        rating,
        userLat: gpsCoords?.lat || null,
        userLng: gpsCoords?.lng || null,
        feedback,
      }, { timeout: 30000 });
      
      if(res.data.success) { 
        setAttStatus({ type: 'success', message: 'Attendance marked successfully!' }); 
        await fetchDashboardData(); // Refresh to show "Already Marked"
      } else {
        throw new Error(res.data?.message || 'Attendance could not be saved. Please try again.');
      }
    } catch(err) { 
      setAttStatus({ type: 'error', message: err.response?.data?.message || err.message || 'Failed to submit attendance.' });
    } finally {
      setAttendanceSubmitting(false);
    }
  };

  if (loading) return <div role="status" aria-live="polite" style={{ textAlign: 'center', padding: '5rem', color: '#10b981' }}><i className="ph ph-spinner animate-spin" aria-hidden="true" style={{ fontSize: '3rem' }}></i><span className="sr-only">Loading Talentino attendance…</span></div>;
  if (loadError) return <section className="events-load-error"><span><i className="ph ph-calendar-x"></i></span><h2>Talentino didn’t load</h2><p>{loadError}</p><button className="btn-action" type="button" onClick={retryLoad}><i className="ph ph-arrow-clockwise"></i> Try again</button></section>;

  const totalConducted = data.stats?.totalConducted || 0;
  const attended = data.stats?.attended || 0;
  const onLeave = data.stats?.onLeave || 0;
  const percentage = totalConducted > 0 ? Math.round((attended / totalConducted) * 100) : 0;

  return (
    <div className="animate-fade-in" style={{ maxWidth: '1200px', margin: '0 auto', width: '100%' }}>
      <div style={{ marginBottom: '2.5rem' }}>
        <h2 style={{ margin: '0 0 5px 0', fontSize: '2.2rem', fontWeight: 900, color: '#fff', letterSpacing: '-0.5px' }}>Talentino Attendance</h2>
        <p style={{ color: '#94a3b8', fontSize: '1rem', margin: 0 }}>Mark online Talentino sessions here, or record an offline session from its branch location.</p>
      </div>
      
      {/* Top Stats */}
      <div className="talentino-summary-grid">
        <div className="tilt-card" style={{ padding: '2rem', border: '1px solid rgba(16, 185, 129, 0.2)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '0.9rem', color: '#94a3b8', fontWeight: 700, textTransform: 'uppercase', marginBottom: '15px' }}>
            <i className="ph-fill ph-check-circle" style={{ color: '#10b981', fontSize: '1.4rem' }}></i> Present Check-ins
          </div>
          <div className="t-stat-num">{attended}</div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', color: '#cbd5e1', fontWeight: 700 }}>
            <span>Progress</span><span style={{ color: '#10b981' }}>{percentage}%</span>
          </div>
          <div className="t-progress-bar" style={{ marginTop: '8px' }}>
            <div className="t-progress-fill" style={{ width: `${percentage}%` }}></div>
          </div>
        </div>
        
        <div className="tilt-card" style={{ padding: '2rem', border: '1px solid rgba(59, 130, 246, 0.2)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '0.9rem', color: '#94a3b8', fontWeight: 700, textTransform: 'uppercase', marginBottom: '15px' }}>
            <i className="ph-fill ph-calendar-check" style={{ color: '#3b82f6', fontSize: '1.4rem' }}></i> Total Conducted
          </div>
          <div className="t-stat-num">{totalConducted}</div>
          <div style={{ fontSize: '0.85rem', color: '#64748b', fontWeight: 600 }}>Sessions in your branch since joining</div>
        </div>
        
        <div className="tilt-card" style={{ padding: '2rem', border: '1px solid rgba(245, 158, 11, 0.2)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '0.9rem', color: '#94a3b8', fontWeight: 700, textTransform: 'uppercase', marginBottom: '15px' }}>
            <i className="ph-fill ph-coffee" style={{ color: '#f59e0b', fontSize: '1.4rem' }}></i> Not marked present
          </div>
          <div className="t-stat-num">{onLeave}</div>
          <div style={{ fontSize: '0.85rem', color: '#64748b', fontWeight: 600 }}>Past sessions without a present record or pending review</div>
        </div>
      </div>

      {(data.onlineSessions || []).length > 0 && <section aria-label="Online Talentino sessions" style={{ background: 'var(--card-bg)', border: '1px solid rgba(45, 212, 191, .28)', borderRadius: '20px', padding: '24px', marginBottom: '28px' }}>
        <div style={{ marginBottom: '16px' }}>
          <h3 style={{ margin: 0, color: '#fff', fontSize: '1.25rem', fontWeight: 800 }}>Online Talentino sessions</h3>
          <p style={{ margin: '6px 0 0', color: '#94a3b8', fontSize: '.9rem' }}>Your check-in will remain pending until your TPO reviews and confirms it.</p>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '12px' }}>
          {data.onlineSessions.map(session => {
            const status = String(session.status || '').toLowerCase();
            const isReviewed = status === 'present' || status === 'absent';
            const badgeColor = status === 'present' ? '#10b981' : status === 'absent' ? '#f87171' : status === 'pending' ? '#fbbf24' : '#2dd4bf';
            return <article key={session.sessionId} style={{ padding: '16px', borderRadius: '14px', background: 'rgba(15,23,42,.72)', border: '1px solid var(--card-border)' }}>
              <strong style={{ color: '#fff', display: 'block', fontSize: '1rem' }}>{session.title}</strong>
              <span style={{ display: 'block', marginTop: '7px', color: '#94a3b8', fontSize: '.84rem' }}>{formatPortalDate(session.date)}{session.time ? ` · ${formatPortalTime(session.time)}` : ''}</span>
              {session.description && <p style={{ margin: '9px 0 0', color: '#cbd5e1', fontSize: '.82rem', lineHeight: 1.5 }}>{session.description}</p>}
              {(session.meetingLink || session.location) && <div style={{ marginTop: '8px', fontSize: '.82rem' }}>{/^https?:\/\//i.test(session.meetingLink || session.location)
                ? <a href={session.meetingLink || session.location} target="_blank" rel="noreferrer" style={{ color: '#7dd3fc', fontWeight: 700 }}>Open online meeting</a>
                : <span style={{ color: '#94a3b8' }}>{session.location}</span>}</div>}
              <span style={{ display: 'inline-flex', marginTop: '12px', padding: '5px 9px', borderRadius: '99px', color: badgeColor, background: `${badgeColor}20`, fontSize: '.72rem', fontWeight: 800, textTransform: 'uppercase' }}>{status === 'pending' ? 'Pending TPO review' : session.status || 'Ready to check in'}</span>
              {!isReviewed && <button type="button" className="btn-action" disabled={Boolean(session.status) || Boolean(onlineSubmitting)} onClick={() => submitOnlineAttendance(session.sessionId)} style={{ display: 'block', width: '100%', marginTop: '13px', padding: '10px', background: '#0f9f95', color: '#fff', border: 0, borderRadius: '9px', fontWeight: 800, cursor: session.status ? 'default' : 'pointer', opacity: session.status ? .65 : 1 }}>
                {onlineSubmitting === session.sessionId ? 'Submitting…' : session.status ? 'Awaiting TPO review' : 'Mark attendance for review'}
              </button>}
            </article>;
          })}
        </div>
        {onlineStatus && <div role="status" className={`alert alert-${onlineStatus.type}`} style={{ marginTop: '14px' }}>{onlineStatus.message}</div>}
      </section>}

      {/* Main Action Area */}
      <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: '24px', padding: '3rem 2.5rem', marginBottom: '3rem', boxShadow: '0 20px 40px rgba(0,0,0,0.3)', position: 'relative', overflow: 'hidden' }}>
        
        <h3 style={{ margin: '0 0 2rem 0', fontSize: '1.5rem', color: '#fff', fontWeight: 800 }}>Initialize Today's Check-in</h3>
        
        {data.hasMarkedToday ? (
            <div style={{ background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.3)', padding: '2rem', borderRadius: '16px', display: 'flex', alignItems: 'center', gap: '15px', color: '#10b981', fontWeight: 700, fontSize: '1.2rem' }}>
               <i className="ph-fill ph-check-circle" style={{ fontSize: '2.5rem' }}></i> Attendance Registered for Today.
            </div>
        ) : (
            <div className="attendance-action-grid" style={{ opacity: data.isScheduledToday ? 1 : 0.5, pointerEvents: data.isScheduledToday ? 'auto' : 'none' }}>
              
              {/* Left Form Col */}
              <div>
                <div style={{ background: data.isScheduledToday ? 'rgba(59, 130, 246, 0.1)' : 'rgba(239, 68, 68, 0.1)', border: `1px solid ${data.isScheduledToday ? 'rgba(59, 130, 246, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`, padding: '16px 20px', borderRadius: '12px', display: 'flex', alignItems: 'center', gap: '12px', color: '#fff', fontWeight: 700, marginBottom: '2rem', fontSize: '1rem' }}>
                  <i className="ph-fill ph-broadcast" style={{ color: data.isScheduledToday ? '#3b82f6' : '#ef4444', fontSize: '1.6rem', animation: data.isScheduledToday ? 'pulse 2s infinite' : 'none' }}></i>
                  {data.isScheduledToday ? <span>Secure Network Active <span style={{ color: '#94a3b8', fontWeight: 500 }}>(Closes at 19:00 IST)</span></span> : <span style={{ color: '#ef4444' }}>No Session Configured for Today</span>}
                </div>
                
                <div className="form-group">
                  <label>Step 1: Geofence Verification</label>
                  <button type="button" className="attendance-gps-button" disabled={!data.isScheduledToday || data.hasMarkedToday || gpsLoading} onClick={captureGPS} aria-busy={gpsLoading} style={{ background: gpsCoords ? 'rgba(16, 185, 129, 0.15)' : 'var(--input-bg)', color: gpsCoords ? '#10b981' : 'var(--text-main)', border: `1px solid ${gpsCoords ? '#10b981' : 'var(--input-border)'}`, boxShadow: gpsCoords ? '0 0 20px rgba(16, 185, 129, 0.2)' : 'none' }}>
                    <i className={`ph ${gpsLoading ? 'ph-spinner-gap animate-spin' : 'ph-fill ph-map-pin'}`} style={{ marginRight: '10px' }} aria-hidden="true"></i> {locStatus}
                  </button>
                  <p className="portal-note" role="status" aria-live="polite">{gpsLoading ? 'Waiting for a precise location. Keep this page open and allow location access.' : gpsCoords ? 'Location captured. Your coordinates are sent only with this offline attendance check-in.' : ''}</p>
                </div>
              </div>

              {/* Right Form Col */}
              <div>
                <div className="form-group" style={{ textAlign: 'center' }}>
                  <label style={{ textAlign: 'center' }}>Step 2: Session Rating</label>
                  <div className="star-rating" role="radiogroup" aria-label="Rate today's session">
                    {[1,2,3,4,5].map(s => (
                      <button key={s} type="button" role="radio" aria-checked={rating === s} aria-label={`${s} out of 5 stars`} className={`star ${rating >= s ? 'selected' : ''}`} onClick={() => setRating(s)}>★</button>
                    ))}
                  </div>
                </div>
                
                <div className="form-group">
                  <label>Step 3: Feedback Log (Optional)</label>
                  <textarea rows="3" value={feedback} onChange={e => setFeedback(e.target.value)} placeholder="Submit any technical issues or feedback here..."></textarea>
                </div>

                <button 
                  className="btn-action" 
                  style={{ width: '100%', padding: '1.2rem', fontSize: '1.1rem', background: (data.isScheduledToday && gpsCoords && rating > 0) ? '#10b981' : 'var(--input-border)', color: (data.isScheduledToday && gpsCoords && rating > 0) ? '#fff' : '#64748b' }} 
                  disabled={!(data.isScheduledToday && gpsCoords && rating > 0) || attendanceSubmitting}
                  aria-busy={attendanceSubmitting}
                  onClick={submitAttendance}
                >
                  {attendanceSubmitting ? 'Submitting attendance…' : 'Confirm & Sync Attendance →'}
                </button>
                {attStatus && <div className={`alert alert-${attStatus.type}`} style={{marginTop: '15px'}}>{attStatus.message}</div>}
              </div>

            </div>
        )}
      </div>

      {/* History Log */}
      <h3 style={{ margin: '0 0 1.5rem 0', color: '#fff', fontWeight: 800, fontSize: '1.3rem' }}><i className="ph-bold ph-clock-counter-clockwise" style={{ color: '#38bdf8' }}></i> Audit Log</h3>
      
      <div>
         {(data.attendanceHistory || []).length === 0 ? (
           <div style={{ textAlign: 'center', color: '#64748b', padding: '3rem', background: 'var(--card-bg)', borderRadius: '20px', border: '1px dashed var(--input-border)', fontWeight: 600 }}>No attendance activity yet. Online check-ins awaiting TPO review will appear here.</div>
         ) : (
           (data.attendanceHistory || []).map((hist, idx) => {
              const parsedDate = formatPortalDate(hist.dateStr) || 'Date unavailable';

              const parsedTime = formatPortalTime(hist.timestamp) || 'Time unavailable';
              
              let statusText = hist.mode === 'Online' ? `ONLINE · ${String(hist.status || 'REVIEWED').toUpperCase()}` : hist.rating >= 4 ? 'Optimal' : (hist.rating === 3 ? 'Standard' : 'Sub-Optimal');

              return (
                <div key={idx} className="history-card">
                   <div style={{ display: 'flex', gap: '20px', alignItems: 'center' }}>
                      <div style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', width: '50px', height: '50px', borderRadius: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.6rem', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
                        <i className="ph-fill ph-shield-check"></i>
                      </div>
                      <div>
                         <strong style={{ display: 'block', color: '#fff', fontSize: '1.1rem', marginBottom: '4px' }}>{parsedDate}</strong>
                         <span style={{ color: '#94a3b8', fontSize: '0.85rem', fontWeight: 600, letterSpacing: '1px', textTransform: 'uppercase' }}>SYNC TIME: {parsedTime} <span style={{margin: '0 8px'}}>|</span> STATE: {statusText}</span>
                      </div>
                   </div>
                   <div style={{ color: '#f59e0b', fontSize: '1.5rem', letterSpacing: '4px', textShadow: '0 0 10px rgba(245, 158, 11, 0.4)' }}>
                      {'★'.repeat(hist.rating)}{'☆'.repeat(5 - hist.rating)}
                   </div>
                </div>
              )
           })
         )}
      </div>
    </div>
  );
}
