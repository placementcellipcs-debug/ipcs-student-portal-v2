import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useOutletContext } from 'react-router-dom';
import api from '../../config/axios';
import DriveImage from '../../components/ui/DriveImage';
import { formatPortalDateTime } from '../../utils/portalDate';

export default function HelpCenter() {
  const { user, dashboardData, dashboardDataLoading, dashboardDataError, retryDashboardData } = useOutletContext();
  const location = useLocation();
  const [issueDetails, setIssueDetails] = useState('');
  const [issueStatus, setIssueStatus] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const [history, setHistory] = useState({ loading: true, error: '', items: [] });
  const tpo = dashboardData?.tpoInfo || {};
  const tpoName = tpo.name || tpo['TPO Name'] || 'Placement Officer';
  const tpoEmail = tpo.email || tpo.mailId || tpo['Mail ID'] || 'placement@ipcsglobal.com';
  const tpoPhone = tpo.phone || tpo.contactNumber || tpo['Contact Number'] || '';
  const tpoBranch = tpo.sittingBranch || tpo['Sitting Branch'] || 'Contact the IPCS placement team';
  const tpoRegions = tpo.assignedBranches || tpo.assignedRegions || tpo['Assigned Branches'] || '';
  const tpoPhoto = tpo.profilePhoto || tpo.photo || tpo['Profile Photo'];
  const phoneDigits = String(tpoPhone).replace(/\D/g, '');

  const loadIssues = useCallback(async () => {
    setHistory((current) => ({ ...current, loading: true, error: '' }));
    try {
      const response = await api.get('/api/dashboard/support/issues', { timeout: 30000 });
      if (!response.data?.success) throw new Error(response.data?.message || 'Your request history could not be loaded.');
      setHistory({ loading: false, error: '', items: response.data.issues || [] });
    } catch (error) {
      setHistory((current) => ({ ...current, loading: false, error: error.response?.data?.message || error.message || 'Your request history could not be loaded.' }));
    }
  }, []);

  useEffect(() => { void loadIssues(); }, [loadIssues]);

  useEffect(() => {
    const requestedIssue = new URLSearchParams(location.search).get('issue');
    if (requestedIssue) setIssueDetails(requestedIssue.slice(0, 2000));
    const target = location.hash.slice(1);
    if (!target) return undefined;
    const timeout = window.setTimeout(() => document.getElementById(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
    return () => window.clearTimeout(timeout);
  }, [location.hash, location.search]);

  const submitIssue = async (event) => {
    event.preventDefault();
    if (submitLock.current) return;
    const details = issueDetails.trim();
    if (details.length < 10) {
      setIssueStatus({ type: 'error', message: 'Please describe the issue in at least 10 characters.' });
      return;
    }

    submitLock.current = true;
    setSubmitting(true);
    setIssueStatus({ type: 'info', message: 'Sending your request to the placement team…' });
    try {
      const response = await api.post('/api/dashboard/support/issue', {
        issueDetails: details,
      }, { timeout: 30000 });
      if (!response.data?.success) throw new Error(response.data?.message || 'Your request could not be saved. Please try again.');
      const ticketId = response.data.ticketId;
      setIssueStatus({ type: 'success', message: `${response.data.message || 'Your request was sent successfully.'}${ticketId ? ` Reference: ${ticketId}.` : ''}` });
      setIssueDetails('');
      await loadIssues();
    } catch (error) {
      setIssueStatus({ type: 'error', message: error.response?.data?.message || 'Your request could not be sent. Please try again.' });
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  };

  return (
    <section className="portal-page animate-fade-in">
      <header className="portal-page-heading">
        <p className="eyebrow">Student support</p>
        <h1>Contact & Help</h1>
        <p>Reach your placement officer or send a question to the IPCS placement team.</p>
      </header>

      <div className="help-page-grid">
        <section className="portal-panel tpo-panel" id="contact-tpo" aria-labelledby="contact-tpo-title">
          <div className="tpo-profile">
            <div className="tpo-avatar">
              {tpoPhoto && tpoPhoto !== 'N/A'
                ? <DriveImage src={tpoPhoto} alt={`${tpoName} profile`}><i className="ph ph-user-tie" aria-hidden="true"></i></DriveImage>
                : <i className="ph ph-user-tie" aria-hidden="true"></i>}
            </div>
            <div><p className="eyebrow">Your placement contact</p><h2 id="contact-tpo-title">{tpoName}</h2><p>{tpoBranch}</p></div>
          </div>
          <dl className="contact-details">
            <div><dt>Email</dt><dd><a href={`mailto:${tpoEmail}`}>{tpoEmail}</a></dd></div>
            <div><dt>Phone</dt><dd>{tpoPhone || 'Contact details not available'}</dd></div>
            {tpoRegions && <div><dt>Assigned regions</dt><dd>{tpoRegions}</dd></div>}
          </dl>
          <div className="contact-actions">
            {phoneDigits && <a className="btn-action" href={`tel:${phoneDigits}`}><i className="ph ph-phone" aria-hidden="true"></i> Call</a>}
            {phoneDigits && <a className="btn-action whatsapp-action" href={`https://wa.me/${phoneDigits}`} target="_blank" rel="noopener noreferrer"><i className="ph ph-whatsapp-logo" aria-hidden="true"></i> WhatsApp</a>}
            <a className="btn-cancel" href={`mailto:${tpoEmail}?cc=placementcell.ipcs@gmail.com&subject=${encodeURIComponent(`Student inquiry: ${user?.name || 'IPCS student'} (${user?.rollNo || ''})`)}`}><i className="ph ph-envelope" aria-hidden="true"></i> Email</a>
          </div>
          {!dashboardData && dashboardDataLoading && <p className="portal-note" role="status">Loading branch contact details…</p>}
          {!dashboardData && dashboardDataError && <div className="alert alert-error" role="alert"><span>Placement contact details could not load.</span><button type="button" className="btn-action" onClick={retryDashboardData}>Try again</button></div>}
          {!dashboardData && !dashboardDataLoading && !dashboardDataError && <p className="portal-note">Branch contact details are not available.</p>}
        </section>

        <section className="portal-panel help-form-panel" id="request-help" aria-labelledby="request-help-title">
          <div className="panel-heading">
            <span className="panel-heading-icon"><i className="ph ph-headset" aria-hidden="true"></i></span>
            <div><h2 id="request-help-title">Request help</h2><p>Save a request and track the placement team’s review here.</p></div>
          </div>
          <form onSubmit={submitIssue}>
            <div className="form-group">
              <label htmlFor="issue-details">Describe your issue or inquiry</label>
              <textarea id="issue-details" rows="7" maxLength={2000} required value={issueDetails} onChange={(event) => setIssueDetails(event.target.value)} placeholder="Tell us what happened and how we can help…" aria-describedby="issue-character-count" />
              <small id="issue-character-count" className="character-count">{issueDetails.length}/2000</small>
            </div>
            <button type="submit" className="btn-action" disabled={submitting} aria-busy={submitting}>{submitting ? 'Sending…' : 'Submit request'}</button>
            {issueStatus && <div role={issueStatus.type === 'error' ? 'alert' : 'status'} className={`alert alert-${issueStatus.type}`} style={{ marginTop: '1rem' }}>{issueStatus.message}</div>}
          </form>
        </section>
      </div>

      <section className="portal-panel support-history-panel" id="request-history" aria-labelledby="support-history-title">
        <div className="panel-heading panel-heading-with-link">
          <div><p className="eyebrow">Your requests</p><h2 id="support-history-title">Help request history</h2></div>
          <button type="button" className="btn-cancel" onClick={() => void loadIssues()} disabled={history.loading}>{history.loading ? 'Refreshing…' : 'Refresh'}</button>
        </div>
        {history.loading && history.items.length === 0 && <p role="status" className="portal-note">Loading your requests…</p>}
        {!history.loading && history.error && history.items.length === 0 && <div className="alert alert-error" role="alert"><span>{history.error}</span><button type="button" className="btn-action" onClick={() => void loadIssues()}>Try again</button></div>}
        {!history.loading && history.error && history.items.length > 0 && <div className="alert alert-error" role="alert"><span>Could not refresh your request history. Showing saved results. {history.error}</span><button type="button" className="btn-action" onClick={() => void loadIssues()}>Retry</button></div>}
        {!history.loading && !history.error && history.items.length === 0 && <div className="help-history-empty"><i className="ph ph-chat-circle-dots" aria-hidden="true"></i><strong>No help requests yet</strong><span>Requests you submit will appear here with their review status.</span></div>}
        {!history.loading && !history.error && history.items.length > 0 && <div className="help-history-list">{history.items.map((item) => (
          <article className="help-history-card" key={item.ticketId}>
            <div className="help-history-title"><strong>{item.ticketId}</strong><span className={`support-ticket-status ${/resolved|closed|complete/i.test(item.status) ? 'resolved' : /review|progress/i.test(item.status) ? 'reviewing' : 'pending'}`}>{item.status || 'Pending'}</span></div>
            <p>{item.details}</p>
            <small>Submitted {formatPortalDateTime(item.reportedAt) || 'Date unavailable'}</small>
            {item.remarks && <div className="support-staff-remarks"><strong>Staff update</strong><span>{item.remarks}</span></div>}
          </article>
        ))}</div>}
      </section>
    </section>
  );
}
