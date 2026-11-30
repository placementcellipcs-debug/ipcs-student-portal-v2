import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link, useOutletContext } from 'react-router-dom';
import api from '../../config/axios';
import DriveImage from '../../components/ui/DriveImage';
import { formatPortalDate, isEventPast } from '../../utils/portalDate';
import { requiresPriorExperience } from '../../utils/jobEligibility';

function CompanyLogo({ src, company, className = '' }) {
  return (
    <span className={`company-logo-frame ${className}`} role="img" aria-label={`${company || 'Company'} logo`}>
      {src
        ? <DriveImage src={src} alt="" aria-hidden="true"><i className="ph-fill ph-buildings" aria-hidden="true"></i></DriveImage>
        : <i className="ph-fill ph-buildings" aria-hidden="true"></i>}
    </span>
  );
}

const isEventExpired = (dateStr) => {
  return isEventPast(dateStr);
};

const formatDateOrText = (value) => {
  const formattedDate = formatPortalDate(value);
  if (formattedDate) return formattedDate;
  const text = String(value || '').trim();
  if (!text) return '—';
  return /^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}/.test(text) ? 'Date unavailable' : text;
};

const displayOpeningId = (value) => {
  const openingId = String(value || '').trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(openingId) ? '' : openingId;
};

export default function JobVacancies() {
  const { user } = useOutletContext();
  const [vacancies, setVacancies] = useState([]);
  const [appliedJobs, setAppliedJobs] = useState([]);
  const [vacancyAccess, setVacancyAccess] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  
  // Modal States
  const [jobModal, setJobModal] = useState(null);
  const [showConsent, setShowConsent] = useState(false);
  const [q1, setQ1] = useState(false);
  const [q2, setQ2] = useState(false);
  const [actionStatus, setActionStatus] = useState(null);
  const [showConfetti, setShowConfetti] = useState(false);
  const [activeTab, setActiveTab] = useState('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [stateFilter, setStateFilter] = useState('all');
  const applySubmissionRef = useRef(false);

  const fetchData = useCallback(async () => {
    if (!user || !user.email) return null;
    try {
      const res = await api.get('/api/dashboard/vacancies', { timeout: 30000 });
      if (res.data.success) {
        setVacancies(res.data.vacancies || []);
        setAppliedJobs(res.data.appliedJobs || []);
        if (typeof res.data.vacancyAccess === 'boolean') setVacancyAccess(res.data.vacancyAccess);
        setLoadError('');
        return res.data;
      }
      setLoadError(res.data?.message || 'Job openings could not be loaded. Please try again.');
      return null;
    } catch (err) {
      console.error('Failed to load vacancies:', err);
      setLoadError(err.response?.data?.message || 'Job openings could not be loaded. Please try again.');
      return null;
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user?.email) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => { if (!cancelled) void fetchData(); }, 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [fetchData, reloadKey, user?.email]);

  const openApplyConfirm = () => {
    if (requiresExperience(jobModal) && studentIsFresher) {
      setActionStatus({ type: 'warning', message: 'This opening requires prior experience. Your profile is marked as a fresher, so applications are disabled.' });
      return;
    }
    if (!user.resume || user.resume === "N/A" || !user.resume.startsWith("http")) { 
      setActionStatus({ type: 'error', message: 'Resume Required! Please upload your PDF Resume document in your Profile before applying.' }); 
      setShowConsent(true); 
    } else { 
      setShowConsent(true); 
      setActionStatus(null); 
    }
  };

  const retryLoad = () => {
    setLoading(true);
    setLoadError('');
    setReloadKey((key) => key + 1);
  };

  const handleApply = async () => {
    if (applySubmissionRef.current) return;
    if (!q1 || !q2) { setActionStatus({ type: 'error', message: 'You must check both consent boxes to apply.' }); return; }
    applySubmissionRef.current = true;
    setActionStatus({ type: 'info', message: 'Submitting application...' });
    try {
      // The API derives the student identity and profile from the signed-in
      // session. Send only the opening key, with a timeout so the form cannot
      // remain stuck indefinitely if the test backend is cold or unreachable.
      const res = await api.post('/api/dashboard/apply', {
        jobId: jobModal.newsletterId,
      }, { timeout: 30000 });
      if(res.data.success) { 
        setAppliedJobs((current) => current.some((job) => String(job.jobId) === String(jobModal.newsletterId))
          ? current
          : [...current, { jobId: jobModal.newsletterId, company: jobModal.company, position: jobModal.position, status: 'Applied' }]);
        setShowConfetti(true); 
        fetchData(); 
        setTimeout(() => { 
          setJobModal(null); setActionStatus(null); setShowConsent(false); setQ1(false); setQ2(false); setShowConfetti(false); 
        }, 2500); 
      } else { 
        setActionStatus({ type: 'error', message: res.data.message || 'The application could not be saved. Please try again.' });
      }
    } catch(err) {
      console.error('Failed to submit job application:', err);
      const refreshed = await fetchData();
      const jobId = String(jobModal.newsletterId || '').trim();
      const applicationWasRecorded = (refreshed?.appliedJobs || []).some((job) => String(job.jobId || '').trim() === jobId);
      if (applicationWasRecorded) {
        setShowConfetti(true);
        setTimeout(() => {
          setJobModal(null); setActionStatus(null); setShowConsent(false); setQ1(false); setQ2(false); setShowConfetti(false);
        }, 2500);
      } else {
        const serverMessage = err.response?.data?.message;
        const statusCode = err.response?.status;
        setActionStatus({
          type: 'error',
          message: serverMessage || (statusCode === 403
            ? 'The server denied this application (HTTP 403). Refresh the opening and sign in again. If it continues, contact your Placement Officer.'
            : 'We could not confirm whether your application was saved. Check Application Status before trying again.'),
        });
      }
    } finally {
      applySubmissionRef.current = false;
    }
  };

  const processedVacancies = [...vacancies].sort((a, b) => {
    const aExp = isEventExpired(a.lastDate);
    const bExp = isEventExpired(b.lastDate);
    return Number(aExp) - Number(bExp);
  });
  const activeVacancies = processedVacancies.filter((vacancy) => !isEventExpired(vacancy.lastDate));
  const expiredVacancies = processedVacancies.filter((vacancy) => isEventExpired(vacancy.lastDate));
  const stateOptions = [...new Map(vacancies.map((vacancy) => {
    const label = String(vacancy.state || 'Other locations').trim() || 'Other locations';
    return [label.toLocaleLowerCase(), label];
  })).entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([, label]) => label);
  const visibleVacancies = (activeTab === 'active' ? activeVacancies : expiredVacancies).filter((vacancy) => (
    (stateFilter === 'all' || String(vacancy.state || 'Other locations').trim().toLocaleLowerCase() === stateFilter)
    && `${vacancy.position} ${vacancy.company} ${vacancy.location} ${vacancy.state}`.toLowerCase().includes(searchQuery.trim().toLowerCase())
  ));
  const groupedVacancies = [...visibleVacancies.reduce((groups, vacancy) => {
    const label = String(vacancy.state || 'Other locations').trim() || 'Other locations';
    const key = label.toLocaleLowerCase();
    if (!groups.has(key)) groups.set(key, { label, vacancies: [] });
    groups.get(key).vacancies.push(vacancy);
    return groups;
  }, new Map()).values()].sort((a, b) => a.label.localeCompare(b.label));
  const requiresExperience = (vacancy) => requiresPriorExperience(vacancy?.experience);
  const studentIsFresher = /fresher|no experience|entry.level/i.test(String(user?.fresherStatus || ''));
  const modalJobExpired = jobModal ? isEventExpired(jobModal.lastDate) : false;
  const modalJobApplied = jobModal ? appliedJobs.some((job) => String(job.jobId) === String(jobModal.newsletterId)) : false;
  const modalOpeningId = displayOpeningId(jobModal?.newsletterId);
  const profileExplicitlyBlocksVacancies = /^(no|false|0)$/i.test(String(user?.vacancyOpen || '').trim());
  const accessRestricted = vacancyAccess === false
    || (vacancyAccess === null && profileExplicitlyBlocksVacancies && !loading && !loadError);
  const closeJobModal = () => {
    setJobModal(null);
    setActionStatus(null);
    setShowConsent(false);
    setQ1(false);
    setQ2(false);
    setShowConfetti(false);
  };

  return (
    <div className="animate-fade-in" style={{ maxWidth: '1200px', margin: '0 auto', width: '100%' }}>
      <div className="vacancies-hero vacancies-hero-premium">
        <div className="vacancies-hero-copy"><p className="eyebrow">Career opportunities</p><h1>Job openings</h1><p>Explore roles matched to your course and track every application from one place.</p></div>
        <div className="vacancies-hero-icon"><i className="ph-fill ph-briefcase"></i></div>
      </div>
      
      {accessRestricted ? (
         <div className="alert alert-error" style={{ margin: '2rem auto', maxWidth: '600px', padding: '2rem', borderRadius: '16px' }}>
             <i className="ph-fill ph-lock-key" style={{ fontSize: '3rem', display: 'block', marginBottom: '10px' }}></i> 
             <h3>Job access is not enabled</h3>
             <p>Your student profile is not currently approved to view or apply for job openings. Contact your Placement Officer to review your access. Your existing applications remain available in Application Status.</p>
         </div>
       ) : (
         <>
           <div className="vacancy-toolbar">
             <div className="vacancy-tabs" role="tablist" aria-label="Opening status">
               <button type="button" role="tab" aria-selected={activeTab === 'active'} className={activeTab === 'active' ? 'active' : ''} onClick={() => setActiveTab('active')}>
                  <span>Active openings</span><strong>{loading || loadError ? '—' : activeVacancies.length}</strong>
               </button>
               <button type="button" role="tab" aria-selected={activeTab === 'expired'} className={activeTab === 'expired' ? 'active' : ''} onClick={() => setActiveTab('expired')}>
                  <span>Expired</span><strong>{loading || loadError ? '—' : expiredVacancies.length}</strong>
               </button>
             </div>
             <div className="vacancy-toolbar-filters">
               <label className="vacancy-state-select"><span>State</span><select value={stateFilter} onChange={(event) => setStateFilter(event.target.value)}><option value="all">All states</option>{stateOptions.map((state) => <option value={state.toLocaleLowerCase()} key={state}>{state}</option>)}</select></label>
               <label className="vacancy-search"><i className="ph ph-magnifying-glass" aria-hidden="true"></i><span className="sr-only">Search openings</span><input type="search" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search role, company, location" /></label>
             </div>
           </div>

            {loading && vacancies.length === 0 ? (
              <div className="vacancy-empty-state" role="status"><span><i className="ph ph-spinner animate-spin"></i></span><h2>Loading job openings</h2><p>Checking for roles available to your course…</p></div>
            ) : loadError && vacancies.length === 0 ? (
              <div className="vacancy-empty-state" role="alert"><span><i className="ph ph-warning-circle"></i></span><h2>Job openings didn’t load</h2><p>{loadError}</p><button type="button" className="btn-action" onClick={retryLoad}>Try again</button></div>
            ) : loadError ? (
              <div className="alert alert-error" role="alert" style={{ margin: '1rem 0' }}><span>{loadError}</span><button type="button" className="btn-action" onClick={retryLoad}>Retry</button></div>
            ) : vacancies.length === 0 ? (
             <div className="vacancy-empty-state"><span><i className="ph ph-briefcase"></i></span><h2>No openings yet</h2><p>New roles matched to your course will appear here.</p></div>
           ) : visibleVacancies.length === 0 ? (
             <div className="vacancy-empty-state"><span><i className="ph ph-magnifying-glass"></i></span><h2>{searchQuery ? 'No matching openings' : `No ${activeTab} openings`}</h2><p>{searchQuery ? 'Try a different title, company, or location.' : 'Choose the other tab to review openings in that status.'}</p></div>
           ) : (
             <div className="vacancy-state-groups">
               {groupedVacancies.map(({ label, vacancies: stateVacancies }) => (
                 <section className="vacancy-state-group" key={label} aria-label={`${label} openings`}>
                   <header><h2><i className="ph-fill ph-map-pin" aria-hidden="true"></i>{label}</h2><span>{stateVacancies.length} {stateVacancies.length === 1 ? 'opening' : 'openings'}</span></header>
                   <div className="vacancy-card-grid">
                     {stateVacancies.map((vacancy) => {
                       const isApplied = appliedJobs.some((job) => String(job.jobId).trim() === String(vacancy.newsletterId).trim());
                       const isExpired = isEventExpired(vacancy.lastDate);
                       const visibleOpeningId = displayOpeningId(vacancy.newsletterId);
                       return (
                         <article className={`vacancy-card ${isExpired ? 'expired' : ''}`} key={vacancy.newsletterId}>
                           <div className="vacancy-card-topline">{visibleOpeningId && <span className="vacancy-id">{visibleOpeningId}</span>}<span className={`vacancy-status ${isApplied ? 'applied' : isExpired ? 'expired' : 'active'}`}>{isApplied ? 'Applied' : isExpired ? 'Expired' : 'Accepting applications'}</span></div>
                           <div className="vacancy-title-row">
                             <CompanyLogo src={vacancy.companyLogo} company={vacancy.company} className="vacancy-company-logo" />
                             <div className="vacancy-title-block"><h2>{vacancy.position}</h2><p>{vacancy.company}</p></div>
                           </div>
                           <div className="vacancy-chip-row"><span><i className="ph ph-map-pin"></i>{vacancy.location}</span><span><i className="ph ph-buildings"></i>{vacancy.modeOfWork}</span></div>
                           <p className="vacancy-eligibility-note"><i className="ph ph-check-circle" aria-hidden="true"></i>{/^(all|all courses|all students)$/i.test(String(vacancy.course || '').trim()) ? `Open to all courses · your course: ${user.course || 'not set'}` : `Course match: ${vacancy.course || user.course || 'your student profile'}`}{requiresExperience(vacancy) && studentIsFresher ? ' · Prior experience required; your profile is marked fresher.' : ''}</p>
                           <dl className="vacancy-detail-grid">
                             <div><dt>Openings</dt><dd>{vacancy.openings}</dd></div>
                             <div><dt>Experience</dt><dd>{vacancy.experience}</dd></div>
                             <div><dt>Salary</dt><dd>{vacancy.salary}</dd></div>
                             <div><dt>Apply by</dt><dd>{formatDateOrText(vacancy.lastDate)}</dd></div>
                           </dl>
                           <div className="vacancy-card-footer">
                             <button type="button" className="btn-action vacancy-view-button" onClick={() => { setJobModal(vacancy); setActionStatus(null); setShowConsent(false); setQ1(false); setQ2(false); }}>View details <i className="ph ph-arrow-up-right"></i></button>
                           </div>
                         </article>
                       );
                     })}
                   </div>
                 </section>
               ))}
             </div>
           )}
         </>
       )}

      {/* PLACEMENT JOB MODAL */}
      {jobModal && createPortal(
        <div className="report-modal-overlay vacancy-modal-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeJobModal(); }}>
          <section className="report-card vacancy-modal-card" role="dialog" aria-modal="true" aria-labelledby="vacancy-modal-title">
            {showConfetti && (
              <div className="celebration-overlay">
                <div className="celebration-content">
                  <span className="party-emoji">🎉</span>
                  <h2>Application successful!</h2>
                  <p>Track this in Application Status.</p>
                </div>
              </div>
            )}
            <header className="vacancy-modal-header">
              <div className="vacancy-modal-company-lockup">
                <CompanyLogo src={jobModal.companyLogo} company={jobModal.company} className="vacancy-modal-logo" />
                <div className="vacancy-modal-heading">
                  <p>Opening details{modalOpeningId && <> <span>·</span> {modalOpeningId}</>}</p>
                  <h2 id="vacancy-modal-title">{jobModal.position}</h2>
                  <strong>{jobModal.company}</strong>
                </div>
              </div>
              <button type="button" className="vacancy-modal-close" aria-label="Close opening details" onClick={closeJobModal}><i className="ph ph-x" aria-hidden="true"></i></button>
            </header>
            <div className="vacancy-modal-body">
              <dl className="vacancy-modal-meta">
                <div><dt>Location</dt><dd>{jobModal.location}</dd></div>
                <div><dt>Course match</dt><dd>{/^(all|all courses|all students)$/i.test(String(jobModal.course || '').trim()) ? `All courses (your course: ${user.course || 'not set'})` : jobModal.course || user.course || 'Course details pending'}</dd></div>
                <div><dt>Work mode</dt><dd>{jobModal.modeOfWork}</dd></div>
                <div><dt>Openings</dt><dd>{jobModal.openings}</dd></div>
                <div><dt>Experience</dt><dd>{jobModal.experience}</dd></div>
                <div><dt>Salary</dt><dd>{jobModal.salary}</dd></div>
                <div><dt>Interview date</dt><dd>{formatDateOrText(jobModal.interviewDate)}</dd></div>
                <div><dt>Apply by</dt><dd>{formatDateOrText(jobModal.lastDate)}</dd></div>
              </dl>
              <section className="vacancy-modal-section">
                <h3>Qualification required</h3>
                <p>{jobModal.qualification || 'Details will be shared by the placement team.'}</p>
              </section>
              {jobModal.description && (
                <section className="vacancy-modal-section">
                  <h3>Job description</h3>
                  <div className="vacancy-modal-description">{jobModal.description}</div>
                </section>
              )}
              {modalJobApplied ? (
                <div className="vacancy-modal-notice applied"><i className="ph-fill ph-check-circle" aria-hidden="true"></i><span>You’ve applied for this opening. You can review the details here and track updates in Application Status.</span></div>
              ) : modalJobExpired ? (
                <div className="vacancy-modal-notice expired"><i className="ph-fill ph-clock-countdown" aria-hidden="true"></i><span>This opening has expired. Applications are closed, but you can still review its details.</span></div>
              ) : requiresExperience(jobModal) && studentIsFresher ? (
                <div className="vacancy-modal-notice"><i className="ph ph-info" aria-hidden="true"></i><span>This role requires prior experience. You can review its details, but applications are disabled for your fresher profile.</span></div>
              ) : showConsent ? (
                <section className="vacancy-consent-panel" aria-label="Application consent">
                  {actionStatus?.type === 'error' && actionStatus.message.includes('Resume') ? (
                    <div className="alert alert-error"><i className="ph-fill ph-warning-circle" aria-hidden="true"></i><span>{actionStatus.message}</span></div>
                  ) : (
                    <>
                      <label><input type="checkbox" checked={q1} onChange={(event) => setQ1(event.target.checked)} /><span>I agree to attend the interview whenever the company contacts me.</span></label>
                      <label><input type="checkbox" checked={q2} onChange={(event) => setQ2(event.target.checked)} /><span>I understand that missing the interview may affect my placement support.</span></label>
                      {actionStatus && <div className={'alert alert-' + actionStatus.type} role={actionStatus.type === 'error' ? 'alert' : 'status'}>{actionStatus.message}</div>}
                    </>
                  )}
                </section>
              ) : null}
            </div>
            <footer className="vacancy-modal-footer">
              {modalJobApplied || modalJobExpired || (requiresExperience(jobModal) && studentIsFresher) ? (
                <button type="button" className="btn-cancel" onClick={closeJobModal}>Close</button>
              ) : showConsent ? actionStatus?.type === 'error' && actionStatus.message.includes('Resume') ? (
                <><Link className="btn-action" to="/dashboard/profile" onClick={closeJobModal}>Go to profile</Link><button type="button" className="btn-cancel" onClick={closeJobModal}>Close</button></>
              ) : (
                <><button type="button" className="btn-action vacancy-apply-confirm" onClick={handleApply} disabled={!q1 || !q2 || actionStatus?.type === 'info'}>{actionStatus?.type === 'info' ? 'Submitting…' : 'Confirm & submit application'}</button><button type="button" className="btn-cancel" onClick={closeJobModal}>Cancel</button></>
              ) : (
                <><button type="button" className="btn-action" onClick={openApplyConfirm}>Apply now <i className="ph ph-arrow-right" aria-hidden="true"></i></button><button type="button" className="btn-cancel" onClick={closeJobModal}>Close</button></>
              )}
            </footer>
          </section>
        </div>,
        document.body,
      )}
    </div>
  );
}
