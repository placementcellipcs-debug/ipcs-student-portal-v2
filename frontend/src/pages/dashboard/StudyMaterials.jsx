import { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import api from '../../config/axios';
import ModalPortal from '../../components/ui/ModalPortal';

const getBookmarks = (email) => {
  try {
    const saved = JSON.parse(localStorage.getItem(`talenzo_material_bookmarks_${String(email || 'student').toLowerCase()}`) || '[]');
    return new Set(Array.isArray(saved) ? saved.map(String) : []);
  } catch { return new Set(); }
};

const getMaterialReportUrl = (material) => {
  const details = `Study material link needs review: ${material.topic || 'Module'} — ${material.title || 'Untitled material'} (${material.id}). Please check the link in the Study_Materials sheet.`;
  return `/dashboard/help?issue=${encodeURIComponent(details)}#request-help`;
};

export default function StudyMaterials() {
  const { user } = useOutletContext();
  const [materials, setMaterials] = useState([]);
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState('');
  const [topicFilter, setTopicFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [savedOnly, setSavedOnly] = useState(false);
  const [bookmarks, setBookmarks] = useState(() => getBookmarks(user?.email));

  // Modal States
  const [materialModal, setMaterialModal] = useState(null);
  const [pdfBlobUrl, setPdfBlobUrl] = useState(null);
  const [isPdfLoading, setIsPdfLoading] = useState(false);
  const viewerRequestId = useRef(0);
  const bookmarkOwnerRef = useRef(String(user?.email || '').toLowerCase());

  const loadMaterials = useCallback(async () => {
    setLoading(true);
    setStatus(null);
    try {
      const response = await api.post('/api/dashboard/study-materials', {}, { timeout: 30000 });
      if (!response.data?.success) throw new Error(response.data?.message || 'Study materials could not be loaded.');
      setMaterials(response.data.materials || []);
    } catch (error) {
      setStatus({ type: 'error', message: error.response?.data?.message || error.message || 'Study materials could not be loaded. Please try again.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user?.email) return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => { if (!cancelled) void loadMaterials(); }, 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [user?.email, loadMaterials, reloadKey]);

  useEffect(() => {
    if (!user?.email) return;
    const email = String(user.email).toLowerCase();
    if (bookmarkOwnerRef.current !== email) {
      bookmarkOwnerRef.current = email;
      setBookmarks(getBookmarks(email));
      return;
    }
    try {
      localStorage.setItem(`talenzo_material_bookmarks_${email}`, JSON.stringify([...bookmarks]));
    } catch { /* Bookmarks remain usable in this tab if storage is unavailable. */ }
  }, [bookmarks, user?.email]);

  const topics = useMemo(() => [...new Set(materials.map((material) => String(material.topic || 'General').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [materials]);
  const fileTypes = useMemo(() => [...new Set(materials.map((material) => String(material.fileType || 'File').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [materials]);
  const visibleMaterials = useMemo(() => materials.filter((material) => {
    const type = String(material.fileType || 'File').trim();
    const topic = String(material.topic || 'General').trim();
    const text = `${material.title || ''} ${topic} ${material.course || ''} ${type}`.toLocaleLowerCase();
    return (!savedOnly || bookmarks.has(String(material.id)))
      && (topicFilter === 'all' || topic === topicFilter)
      && (typeFilter === 'all' || type.toLocaleLowerCase() === typeFilter.toLocaleLowerCase())
      && text.includes(query.trim().toLocaleLowerCase());
  }), [materials, savedOnly, bookmarks, topicFilter, typeFilter, query]);

  const toggleBookmark = (materialId) => {
    const key = String(materialId);
    setBookmarks((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const handleViewMaterial = async (material) => {
    if (!user?.email) return;
    const requestId = viewerRequestId.current + 1;
    viewerRequestId.current = requestId;
    setMaterialModal(material);
    setIsPdfLoading(true);
    setPdfBlobUrl(null);
    try {
      const response = await api.post('/api/dashboard/study-materials/stream', { materialId: material.id });
      if (requestId !== viewerRequestId.current) return;
      if (response.data.success && response.data.embedUrl && response.data.materialId === material.id) {
        setPdfBlobUrl(response.data.embedUrl);
        setIsPdfLoading(false);
      } else {
        throw new Error(response.data.message || 'The server returned a different study material. Please refresh and try again.');
      }
    } catch (error) {
      if (requestId !== viewerRequestId.current) return;
      console.error('Failed to load study material:', error);
      setIsPdfLoading(false);
      setMaterialModal({ ...material, error: error.response?.data?.message || error.message || 'Failed to load document securely.' });
    }
  };

  const closeMaterialModal = () => {
    viewerRequestId.current += 1;
    setMaterialModal(null);
    setPdfBlobUrl(null);
    setIsPdfLoading(false);
  };

  return (
    <div className="animate-fade-in">
      <header className="portal-page-heading" style={{ marginBottom: '1.5rem' }}>
        <p className="eyebrow">Course learning</p>
        <h1>Study Materials</h1>
        <p>Course and module links come from the Study_Materials sheet. Search, save, and report a link for review.</p>
      </header>

      <section className="materials-toolbar" aria-label="Study material filters">
        <label className="materials-search"><span className="sr-only">Search materials</span><i className="ph ph-magnifying-glass" aria-hidden="true"></i><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search title, module, or course" /></label>
        <label className="materials-filter"><span>Module</span><select value={topicFilter} onChange={(event) => setTopicFilter(event.target.value)}><option value="all">All modules</option>{topics.map((topic) => <option key={topic} value={topic}>{topic}</option>)}</select></label>
        <label className="materials-filter"><span>File type</span><select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}><option value="all">All types</option>{fileTypes.map((type) => <option key={type} value={type.toLocaleLowerCase()}>{type}</option>)}</select></label>
        <button type="button" className={`materials-saved-toggle ${savedOnly ? 'active' : ''}`} aria-pressed={savedOnly} onClick={() => setSavedOnly((value) => !value)}><i className={savedOnly ? 'ph-fill ph-bookmark-simple' : 'ph ph-bookmark-simple'} aria-hidden="true"></i> Saved ({bookmarks.size})</button>
      </section>

      {loading && materials.length === 0 ? (
        <div className="materials-state" role="status"><i className="ph ph-spinner animate-spin" aria-hidden="true"></i><strong>Loading study materials</strong><span>Finding files assigned to your course…</span></div>
      ) : status?.type === 'error' && materials.length === 0 ? (
        <div className="materials-state error" role="alert"><i className="ph ph-warning-circle" aria-hidden="true"></i><strong>Study materials couldn’t load</strong><span>{status.message}</span><button type="button" className="btn-action" onClick={() => setReloadKey((key) => key + 1)}>Try again</button></div>
      ) : status?.type === 'error' ? (
        <div className="alert alert-error" role="alert"><span>{status.message} Showing the materials already loaded.</span><button type="button" className="btn-action" onClick={() => setReloadKey((key) => key + 1)}>Retry</button></div>
      ) : materials.length === 0 ? (
        <div className="materials-state"><i className="ph ph-books" aria-hidden="true"></i><strong>No study materials uploaded for your course yet</strong><span>New module files will appear here when they are added to the Study_Materials sheet.</span></div>
      ) : visibleMaterials.length === 0 ? (
        <div className="materials-state"><i className="ph ph-magnifying-glass" aria-hidden="true"></i><strong>No matching materials</strong><span>{savedOnly ? 'No saved files match these filters yet.' : 'Try a different title, module, or file type.'}</span><button type="button" className="btn-cancel" onClick={() => { setQuery(''); setTopicFilter('all'); setTypeFilter('all'); setSavedOnly(false); }}>Clear filters</button></div>
      ) : (
        <div className="resume-grid materials-grid">
          {visibleMaterials.map((material) => {
            const fileType = String(material.fileType || 'File').trim();
            const isPdf = fileType.toLowerCase().includes('pdf');
            const isSaved = bookmarks.has(String(material.id));
            return (
              <article key={material.id} className="resume-card material-card">
                <div className="resume-icon-box" aria-hidden="true" style={{ background: isPdf ? 'rgba(239, 68, 68, 0.15)' : 'rgba(56, 189, 248, 0.15)', color: isPdf ? '#ef4444' : '#38bdf8' }}><i className={`ph-fill ${isPdf ? 'ph-file-pdf' : 'ph-presentation'}`}></i></div>
                <div className="material-card-content">
                  <div className="material-topic">{material.topic || 'General'}</div>
                  <h2 title={material.title}>{material.title || 'Study material'}</h2>
                  <div className="material-meta"><span>{fileType}</span>{material.course && <span>{material.course}</span>}</div>
                  {material.sourceConflict && <p className="material-source-warning" id={`material-warning-${material.id}`}><i className="ph-fill ph-warning-circle" aria-hidden="true"></i> This file is assigned to more than one module and needs IPCS review.</p>}
                </div>
                <div className="material-card-actions">
                  <button type="button" className="btn-action" onClick={() => handleViewMaterial(material)} disabled={material.sourceConflict} aria-describedby={material.sourceConflict ? `material-warning-${material.id}` : undefined}>{material.sourceConflict ? 'Review needed' : 'Open material'}</button>
                  <button type="button" className="btn-cancel material-bookmark" aria-label={`${isSaved ? 'Remove saved bookmark for' : 'Save'} ${material.title || 'study material'}`} aria-pressed={isSaved} onClick={() => toggleBookmark(material.id)}><i className={isSaved ? 'ph-fill ph-bookmark-simple' : 'ph ph-bookmark-simple'} aria-hidden="true"></i>{isSaved ? 'Saved' : 'Save'}</button>
                  <Link className="material-report-link" to={getMaterialReportUrl(material)}>Report broken link</Link>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {materialModal && (
        <ModalPortal>
          <div className="report-modal-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeMaterialModal(); }}>
            <section className="material-viewer-card" role="dialog" aria-modal="true" aria-labelledby="material-viewer-title" onContextMenu={(event) => event.preventDefault()} style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' }}>
              <header className="material-viewer-header">
                <div><div className="material-topic">{materialModal.topic}</div><h2 id="material-viewer-title">{materialModal.title}</h2></div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {/^https:\/\//i.test(String(materialModal.oneDriveLink || '')) && <a className="btn-cancel" href={materialModal.oneDriveLink} target="_blank" rel="noreferrer">Open original file</a>}
                <button type="button" className="btn-cancel" aria-label="Close study material" onClick={closeMaterialModal}><i className="ph-bold ph-x" aria-hidden="true"></i></button>
                </div>
              </header>
              <div className="material-iframe-container">
                {materialModal.sourceConflict && !materialModal.error && <div className="alert alert-warning" role="status">This file is assigned to more than one module. If it does not match this topic, please report the link to IPCS.</div>}
                {isPdfLoading && <div className="material-viewer-state" role="status"><i className="ph ph-spinner animate-spin" aria-hidden="true"></i><span>Opening material securely…</span></div>}
                {materialModal.error && <div className="material-viewer-error" role="alert"><i className="ph ph-warning-circle" aria-hidden="true"></i><p>{materialModal.error}</p><Link className="btn-action" to={getMaterialReportUrl(materialModal)} onClick={closeMaterialModal}>Report this link</Link></div>}
                {pdfBlobUrl && !isPdfLoading && <iframe key={`${materialModal.id}:${pdfBlobUrl}`} src={pdfBlobUrl} title={materialModal.title || 'Study material'} allowFullScreen />}
              </div>
            </section>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
