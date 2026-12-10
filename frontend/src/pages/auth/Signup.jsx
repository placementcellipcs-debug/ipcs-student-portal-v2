import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import Cropper from 'react-easy-crop';
import api from '../../config/axios';
import ipcsGlobalLogo from '../../assets/ipcs-global-logo.png';
import ModalPortal from '../../components/ui/ModalPortal';

const isTestingPortal = typeof window !== 'undefined'
  && !['ipcstalenzo.com', 'www.ipcstalenzo.com'].includes(window.location.hostname.toLowerCase());


const sanitizePhoneNumber = (val) => {
  if (!val) return '';
  let digits = String(val).replace(/\D/g, '');
  if (digits.startsWith('91') && digits.length === 12) digits = digits.slice(2);
  if (digits.startsWith('0') && digits.length === 11) digits = digits.slice(1);
  return digits.slice(-10);
};

export default function Signup() {
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const [status, setStatus] = useState(null);
  
  const [courseList, setCourseList] = useState([]);
  const [branchList, setBranchList] = useState([]);
  const [isFetchingData, setIsFetchingData] = useState(true);
  const [lookupError, setLookupError] = useState('');
  const [lookupReloadKey, setLookupReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const fetchDynamicData = async () => {
      setIsFetchingData(true);
      setLookupError('');
      const [courseResult, branchResult] = await Promise.allSettled([
        api.get('/api/auth/courses'),
        api.get('/api/auth/branches'),
      ]);
      if (cancelled) return;

      const errors = [];
      if (courseResult.status === 'fulfilled' && courseResult.value.data?.success && Array.isArray(courseResult.value.data.groupedCourses) && courseResult.value.data.groupedCourses.length) {
        setCourseList(courseResult.value.data.groupedCourses);
      } else {
        setCourseList([]);
        errors.push(courseResult.status === 'rejected'
          ? courseResult.reason.response?.data?.message || 'Course options could not load.'
          : courseResult.value.data?.message || 'No course options are available right now.');
      }
      if (branchResult.status === 'fulfilled' && branchResult.value.data?.success && Array.isArray(branchResult.value.data.groupedBranches) && branchResult.value.data.groupedBranches.length) {
        setBranchList(branchResult.value.data.groupedBranches);
      } else {
        setBranchList([]);
        errors.push(branchResult.status === 'rejected'
          ? branchResult.reason.response?.data?.message || 'Branch options could not load.'
          : branchResult.value.data?.message || 'No branch options are available right now.');
      }
      setLookupError(errors.join(' '));
      setIsFetchingData(false);
    };
    fetchDynamicData();
    return () => { cancelled = true; };
  }, [lookupReloadKey]);

  const [showTncModal, setShowTncModal] = useState(false); 
  const [rulesViewed, setRulesViewed] = useState(false);
  const [rulePdfLoaded, setRulePdfLoaded] = useState(false);
  const [finalSignatureBase64, setFinalSignatureBase64] = useState('');
  const [signatureName, setSignatureName] = useState('');
  const [signatureError, setSignatureError] = useState('');
  const [showSignatureCropModal, setShowSignatureCropModal] = useState(false);
  const [signatureImageSrc, setSignatureImageSrc] = useState(null);
  const [signatureCrop, setSignatureCrop] = useState({ x: 0, y: 0 });
  const [signatureZoom, setSignatureZoom] = useState(1);
  const [signatureCroppedAreaPixels, setSignatureCroppedAreaPixels] = useState(null);
  const cameraSignatureInput = useRef(null);
  const fileSignatureInput = useRef(null);
  
  const [showCropModal, setShowCropModal] = useState(false); 
  const [imageSrc, setImageSrc] = useState(null); 
  const [crop, setCrop] = useState({ x: 0, y: 0 }); 
  const [zoom, setZoom] = useState(1); 
  const [croppedAreaPixels, setCroppedAreaPixels] = useState(null); 
  const [finalPhotoBase64, setFinalPhotoBase64] = useState('');

  const [formData, setFormData] = useState({ 
      rollNo: '', name: '', phone: '', email: '', age: '', gender: '', branch: '', course: '', 
      joiningDate: '', fresherStatus: '', homeTown: '', linkedin: '', instagram: '', placementReq: '', 
      parentName: '', parentContact: '', friend1Name: '', friend1Phone: '', friend2Name: '', friend2Phone: '', 
      password: '', confirmPassword: '', qualification: '', customQualification: '', stream: '', customStream: '' 
  });

  const handleChange = (e) => {
      setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const onFileChange = async (e) => { 
      if (e.target.files && e.target.files.length > 0) { 
          const file = e.target.files[0]; 
          const reader = new FileReader(); 
          reader.addEventListener('load', () => { 
              setImageSrc(reader.result); 
              setShowCropModal(true); 
          }); 
          reader.readAsDataURL(file); 
      } 
  };
  
  const onCropComplete = (croppedArea, croppedPixels) => { 
      setCroppedAreaPixels(croppedPixels); 
  };

  const generateCroppedImage = () => {
    if (!croppedAreaPixels || !imageSrc) return;
    
    const canvas = document.createElement('canvas'); 
    const image = new Image(); 
    image.src = imageSrc;
    
    image.onload = () => { 
        canvas.width = 250; 
        canvas.height = 250; 
        const ctx = canvas.getContext('2d'); 
        ctx.drawImage( 
            image, 
            croppedAreaPixels.x, 
            croppedAreaPixels.y, 
            croppedAreaPixels.width, 
            croppedAreaPixels.height, 
            0, 
            0, 
            250, 
            250 
        ); 
        setFinalPhotoBase64(canvas.toDataURL('image/jpeg')); 
        setShowCropModal(false); 
    };
  };

  const onSignatureFileChange = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp']);
    const allowedExtensions = /\.(jpe?g|png|webp|gif|bmp)$/i;
    if ((!allowedTypes.has(file.type) && !(file.type === '' && allowedExtensions.test(file.name))) || file.size > 12 * 1024 * 1024) {
      setSignatureError(file.size > 12 * 1024 * 1024 ? 'Choose an image smaller than 12 MB.' : 'Only JPEG, PNG, WebP, GIF, or BMP images can be used as a signature.');
      setFinalSignatureBase64('');
      setSignatureName('');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setSignatureError('This image could not be opened. Choose a different image.');
    reader.onload = () => {
      if (typeof reader.result !== 'string' || !reader.result.startsWith('data:image/')) {
        setSignatureError('This file is not a supported image. Choose another image.');
        return;
      }
      setSignatureImageSrc(reader.result);
      setSignatureCrop({ x: 0, y: 0 });
      setSignatureZoom(1);
      setSignatureCroppedAreaPixels(null);
      setSignatureName(file.name);
      setSignatureError('');
      setFinalSignatureBase64('');
      setShowSignatureCropModal(true);
    };
    reader.readAsDataURL(file);
  };

  const onSignatureCropComplete = (_area, croppedPixels) => setSignatureCroppedAreaPixels(croppedPixels);

  const generateCroppedSignature = () => {
    if (!signatureImageSrc || !signatureCroppedAreaPixels) {
      setSignatureError('Position the crop around your signature before continuing.');
      return;
    }
    const image = new Image();
    image.onerror = () => setSignatureError('This signature image could not be prepared. Choose another image.');
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1400;
      canvas.height = 350;
      const context = canvas.getContext('2d');
      if (!context) {
        setSignatureError('Your browser could not prepare this signature image. Try another browser.');
        return;
      }
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(
        image,
        signatureCroppedAreaPixels.x,
        signatureCroppedAreaPixels.y,
        signatureCroppedAreaPixels.width,
        signatureCroppedAreaPixels.height,
        0,
        0,
        canvas.width,
        canvas.height,
      );
      const encoded = canvas.toDataURL('image/jpeg', 0.86);
      if (encoded.length > 1_180_000) {
        setSignatureError('This signature image is too large after processing. Choose a smaller image.');
        return;
      }
      setFinalSignatureBase64(encoded);
      setSignatureError('');
      setShowSignatureCropModal(false);
    };
    image.src = signatureImageSrc;
  };

  const handleSignup = async (e) => {
    e.preventDefault();
    if (status && status.type === 'info') return; 
    if (isFetchingData || lookupError || !courseList.length || !branchList.length) {
      setStatus({ type: 'error', message: 'Course and branch options must finish loading before account creation.' });
      return;
    }
    
    const cleanPhone = sanitizePhoneNumber(formData.phone);
    const cleanF1 = sanitizePhoneNumber(formData.friend1Phone);
    const cleanF2 = sanitizePhoneNumber(formData.friend2Phone);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) { setStatus({ type: 'error', message: 'Please enter a valid email format.' }); return; }
    if (cleanPhone.length !== 10) { setStatus({ type: 'error', message: 'Your phone number must be exactly 10 digits.' }); return; }
    if (cleanF1.length !== 10 || cleanF2.length !== 10) { setStatus({ type: 'error', message: 'Referral phone numbers must be exactly 10 digits.' }); return; }
    if (cleanF1 === cleanF2) { setStatus({ type: 'error', message: 'Friend 1 and Friend 2 referral phone numbers cannot be the same.' }); return; }
    if (formData.password !== formData.confirmPassword) { setStatus({ type: 'error', message: 'Passwords do not match!' }); return; }
    if (!rulesViewed) { setStatus({ type: 'error', message: 'Open and review the official IPCS Placement Rule Set before signing.' }); return; }

    const resolvedQualification = formData.qualification === 'Other' ? formData.customQualification : formData.qualification;
    const resolvedStream = formData.stream === 'Other' ? formData.customStream : formData.stream;

    if (!resolvedQualification.trim()) { setStatus({ type: 'error', message: 'Please specify your qualification.' }); return; }
    if (!finalPhotoBase64) { setStatus({ type: 'error', message: 'Profile Photo is mandatory. Please upload a photo.' }); return; }
    if (!finalSignatureBase64) { setStatus({ type: 'error', message: 'Upload your signature image to accept the IPCS Placement Rule Set.' }); return; }

    const finalRollNo = `IPCS - ${formData.rollNo.trim()}`;

    setStatus({ type: 'info', message: 'Saving your signature and creating your account...' });
    
    const payload = { 
        ...formData, 
        phone: cleanPhone, 
        friend1Phone: cleanF1, 
        friend2Phone: cleanF2, 
        rollNo: finalRollNo, 
        qualification: resolvedQualification, 
        stream: resolvedStream, 
        photoBase64: finalPhotoBase64,
        placementRuleSignatureBase64: finalSignatureBase64,
    };

    try {
      const response = await api.post('/api/auth/register', payload);
      if (response.data.success) { 
          setStatus({ type: 'success', message: `${response.data.message || 'Account created.'} Redirecting to login...` });
          setTimeout(() => navigate('/'), 2500); 
      }
    } catch (error) { 
        setStatus({ type: 'error', message: error.response?.data?.message || 'Server Error.' }); 
    }
  };
  
  return (
    <div className="auth-wrapper" style={{ background: '#0b0f17' }}>
      <div className="profile-reg-card">
        {isTestingPortal && <div className="auth-test-environment-note" role="note"><i className="ph ph-flask" aria-hidden="true"></i><span><strong>Testing portal:</strong> this site may use the Render test backend and its student sheet. Use <a href="https://ipcstalenzo.com">ipcstalenzo.com</a> for live student accounts.</span></div>}
        <div className="reg-header">
          <div>
              <h2 style={{ margin: '0 0 4px 0' }}>Create Student Profile</h2>
              <p style={{ color: 'var(--text-muted)', margin: 0, fontSize: '0.9rem' }}>Register records, course details, and placement preferences</p>
          </div>
          <div className="brand-logo-container" style={{ marginBottom: 0 }}>
              <img src={ipcsGlobalLogo} alt="IPCS Global" style={{ height: '38px', width: '110px', objectFit: 'contain' }} />
          </div>
        </div>

        {lookupError && <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem' }}>
          <span>{lookupError} Account creation needs the current course and branch lists.</span>
          <button type="button" className="btn-action" onClick={() => setLookupReloadKey((key) => key + 1)}>Try again</button>
        </div>}

        <form onSubmit={handleSignup}>
          <div className="section-title" style={{ color: '#38bdf8' }}><i className="ph ph-user" style={{ fontSize: '1.2rem' }}></i> PRIMARY DETAILS</div>
          <div className="primary-layout-row">
            <label className="avatar-upload-box" htmlFor="photoUpload">
              <input type="file" id="photoUpload" accept="image/*" className="sr-only" aria-label="Upload profile photo" onChange={onFileChange} />
              <div className="avatar-preview-circle">
                  {finalPhotoBase64 ? <img src={finalPhotoBase64} alt="Profile" /> : (formData.name ? formData.name.charAt(0).toUpperCase() : 'U')}
              </div>
              <span style={{ fontSize: '0.72rem', color: '#38bdf8', fontWeight: 700 }}>Tap to Upload</span>
            </label>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div className="grid-2col">
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>IPCS Roll Number *</label>
                  <div style={{ display: 'flex', background: 'var(--input-bg)', border: '1px solid var(--input-border)', borderRadius: '10px', overflow: 'hidden' }}>
                    <span style={{ padding: '0.8rem 1rem', background: 'rgba(255,255,255,0.05)', borderRight: '1px solid var(--input-border)', color: 'var(--text-muted)', fontWeight: 700 }}>IPCS -</span>
                    <input type="text" name="rollNo" placeholder="XXXXXX" onChange={handleChange} required style={{ border: 'none', borderRadius: 0, backgroundColor: 'transparent' }} />
                  </div>
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                    <label>Full Name *</label>
                    <input type="text" name="name" placeholder="e.g. Vishnu Kumar" onChange={handleChange} required />
                </div>
              </div>
              <div className="grid-2col">
                <div className="form-group" style={{ marginBottom: 0 }}>
                    <label>Phone Number *</label>
                    <input type="tel" name="phone" placeholder="10 Digit Number" onChange={handleChange} required />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                    <label>Email ID *</label>
                    <input type="email" name="email" placeholder="student@ipcsglobal.com" onChange={handleChange} required />
                </div>
              </div>
            </div>
          </div>

          <div className="grid-3col" style={{ marginTop: '1.1rem' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Age</label>
                <input type="number" name="age" placeholder="e.g. 22" onChange={handleChange} />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Gender</label>
                <select name="gender" onChange={handleChange} defaultValue="">
                    <option value="" disabled>Select</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                </select>
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label>Branch Campus *</label>
              <select name="branch" onChange={handleChange} defaultValue="" required>
                <option value="" disabled>{isFetchingData ? "Loading Branches..." : "Select Branch"}</option>
                {branchList?.map((group, idx) => (
                  <optgroup key={idx} label={group?.region || "Region"}>
                    {group?.branches?.map((bName, bIdx) => (
                      <option key={bIdx} value={bName}>{bName}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
          </div>

          <div className="grid-2col" style={{ marginTop: '1.1rem' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Parent/Guardian Name</label>
                <input type="text" name="parentName" placeholder="Full Name" onChange={handleChange} />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Parent Contact No.</label>
                <input type="tel" name="parentContact" placeholder="10 Digit Number" onChange={handleChange} />
            </div>
          </div>

          <div className="section-title" style={{ color: '#4ade80', marginTop: '2rem' }}><i className="ph ph-graduation-cap" style={{ fontSize: '1.2rem' }}></i> ACADEMIC & COURSE DETAILS</div>
          <div className="grid-3col">
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label>Course Category *</label>
              <select name="course" onChange={handleChange} defaultValue="" required>
                <option value="" disabled>{isFetchingData ? "Loading Courses..." : "Select Course Category"}</option>
                {courseList?.map((group, idx) => (
                  <optgroup key={idx} label={group?.category || "Category"}>
                    {group?.courses?.map((cName, cIdx) => (<option key={cIdx} value={cName}>{cName}</option>))}
                  </optgroup>
                ))}
              </select>
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Joining Date *</label>
                <input type="date" lang="en-GB" name="joiningDate" onChange={handleChange} required />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label>Qualification *</label>
              <select name="qualification" onChange={handleChange} defaultValue="" required>
                <option value="" disabled>Select Qualification</option>
                <option value="SSLC">SSLC</option><option value="HSE">HSE</option><option value="ITI">ITI</option>
                <option value="Diploma">Diploma</option><option value="B.Tech">B.Tech</option><option value="Bsc">Bsc</option>
                <option value="PG">PG</option><option value="Other">Other</option>
              </select>
              {formData.qualification === 'Other' && (<input type="text" name="customQualification" placeholder="Specify Qualification" onChange={handleChange} required style={{ marginTop: '0.6rem' }} />)}
            </div>
          </div>

          <div className="grid-3col" style={{ marginTop: '1.1rem' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label>Stream / Branch *</label>
              <select name="stream" onChange={handleChange} defaultValue="" required>
                <option value="" disabled>Select Stream</option>
                <option value="IT">IT</option><option value="EEE">EEE</option><option value="EC">EC</option>
                <option value="Mechanical">Mechanical</option><option value="Science">Science</option><option value="Other">Other</option>
              </select>
              {formData.stream === 'Other' && (<input type="text" name="customStream" placeholder="Specify Stream / Branch" onChange={handleChange} required style={{ marginTop: '0.6rem' }} />)}
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Experience Status *</label>
                <select name="fresherStatus" onChange={handleChange} defaultValue="" required>
                    <option value="" disabled>Select Status</option>
                    <option value="Fresher">Fresher</option>
                    <option value="Experienced">Experienced</option>
                </select>
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Home Town *</label>
                <input type="text" name="homeTown" placeholder="e.g. Kozhikode" onChange={handleChange} required />
            </div>
          </div>

          <div className="grid-2col" style={{ marginTop: '1.1rem' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
                <label>LinkedIn Link</label>
                <input type="text" name="linkedin" placeholder="www.linkedin.com/in/..." onChange={handleChange} />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Instagram Handle</label>
                <input type="text" name="instagram" placeholder="@username" onChange={handleChange} />
            </div>
          </div>
          <div className="form-group" style={{ marginTop: '1.1rem' }}>
              <label>Placement Requirements</label>
              <textarea name="placementReq" rows="2" placeholder="Preferred location, salary expectation..." onChange={handleChange}></textarea>
          </div>

          <div className="section-title" style={{ color: '#c084fc', marginTop: '2rem' }}><i className="ph ph-users" style={{ fontSize: '1.2rem' }}></i> REFERRALS & SECURITY CREDENTIALS</div>
          <div className="grid-2col">
            <div style={{ background: 'var(--input-bg)', padding: '1rem', borderRadius: '12px', border: '1px solid var(--input-border)' }}>
              <span style={{ fontSize: '0.78rem', color: '#c084fc', fontWeight: 700, display: 'block', marginBottom: '0.6rem', textTransform: 'uppercase' }}>FRIEND 1 REFERRAL *</span>
              <input type="text" name="friend1Name" placeholder="Full Name" style={{ marginBottom: '0.6rem' }} onChange={handleChange} required />
              <input type="tel" name="friend1Phone" placeholder="10 Digit Contact Number" onChange={handleChange} required />
            </div>
            <div style={{ background: 'var(--input-bg)', padding: '1rem', borderRadius: '12px', border: '1px solid var(--input-border)' }}>
              <span style={{ fontSize: '0.78rem', color: '#c084fc', fontWeight: 700, display: 'block', marginBottom: '0.6rem', textTransform: 'uppercase' }}>FRIEND 2 REFERRAL *</span>
              <input type="text" name="friend2Name" placeholder="Full Name" style={{ marginBottom: '0.6rem' }} onChange={handleChange} required />
              <input type="tel" name="friend2Phone" placeholder="10 Digit Contact Number" onChange={handleChange} required />
            </div>
          </div>

          <div className="grid-2col" style={{ marginTop: '1.1rem' }}>
            <div className="form-group" style={{ marginBottom: 0 }}><label>Password *</label>
              <div className="pwd-wrapper">
                <input type={showPassword ? "text" : "password"} name="password" placeholder="Create account password" onChange={handleChange} required style={{ paddingRight: '40px' }} />
                <button type="button" className="pwd-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}><i className={`ph ${showPassword ? 'ph-eye-slash' : 'ph-eye'}`} aria-hidden="true"></i></button>
              </div>
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}><label>Confirm Password *</label>
              <div className="pwd-wrapper">
                  <input type={showPassword ? "text" : "password"} name="confirmPassword" placeholder="Re-enter password" onChange={handleChange} required style={{ paddingRight: '40px' }} />
              </div>
            </div>
          </div>

          <section className="form-group" aria-labelledby="placement-signature-title" style={{ marginTop: '20px', padding: '1.1rem', border: '1px solid var(--input-border)', borderRadius: '14px', background: 'var(--input-bg)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
              <div>
                <h3 id="placement-signature-title" style={{ margin: '0 0 5px', color: 'var(--text-main)', fontSize: '1rem' }}>IPCS Placement Rule Set &amp; Signature *</h3>
                <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '0.83rem', lineHeight: 1.5 }}>Review the complete official PDF, then add your signature image to record acceptance.</p>
              </div>
              <button type="button" className="btn-cancel" onClick={() => { setRulePdfLoaded(false); setShowTncModal(true); }} style={{ whiteSpace: 'nowrap' }}>
                <i className="ph ph-file-pdf" aria-hidden="true"></i> {rulesViewed ? 'View official rules' : 'Read official rules'}
              </button>
            </div>
            <p style={{ margin: '0.9rem 0', color: rulesViewed ? '#22c55e' : '#f59e0b', fontSize: '0.8rem', fontWeight: 700 }} role="status">
              {rulesViewed ? 'Official rule set reviewed.' : 'Review the official rule set before signing.'}
            </p>
            <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
              <button type="button" className="btn-action" onClick={() => cameraSignatureInput.current?.click()} disabled={!rulesViewed} style={{ opacity: rulesViewed ? 1 : 0.55 }}>
                <i className="ph ph-camera" aria-hidden="true"></i> Use camera
              </button>
              <button type="button" className="btn-cancel" onClick={() => fileSignatureInput.current?.click()} disabled={!rulesViewed} style={{ opacity: rulesViewed ? 1 : 0.55 }}>
                <i className="ph ph-folder-open" aria-hidden="true"></i> Choose image from files
              </button>
              <input ref={cameraSignatureInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/bmp" capture="environment" className="sr-only" aria-label="Take a signature photo with the camera" onChange={onSignatureFileChange} />
              <input ref={fileSignatureInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/bmp" className="sr-only" aria-label="Choose signature image from files" onChange={onSignatureFileChange} />
            </div>
            {signatureError && <div className="alert alert-error" role="alert" style={{ marginTop: '0.8rem' }}>{signatureError}</div>}
            {finalSignatureBase64 && <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginTop: '1rem', padding: '0.8rem', border: '1px solid var(--input-border)', borderRadius: '10px', background: '#fff', flexWrap: 'wrap' }}>
              <img src={finalSignatureBase64} alt="Preview of uploaded student signature" style={{ display: 'block', maxWidth: '240px', maxHeight: '90px', objectFit: 'contain', borderBottom: '1px solid #94a3b8' }} />
              <div style={{ color: '#334155', fontSize: '0.82rem' }}><strong>Signature image ready</strong><br />{signatureName}</div>
              <button type="button" className="btn-cancel" onClick={() => { setFinalSignatureBase64(''); setSignatureName(''); }} style={{ marginLeft: 'auto' }}>Remove</button>
            </div>}
            <p style={{ margin: '0.85rem 0 0', color: 'var(--text-muted)', fontSize: '0.78rem', lineHeight: 1.5 }}>By submitting your signature, you confirm that you have read and accept the rules. The portal saves it with your student record and includes it in a static signed PDF.</p>
          </section>

          {status && <div className={`alert alert-${status.type}`} role={status.type === 'error' ? 'alert' : 'status'}>{status.message}</div>}

          <div className="form-footer-bar">
            <button type="button" className="btn-cancel" onClick={() => navigate('/')}>Cancel</button>
            <button type="submit" className="btn-action" disabled={isFetchingData || Boolean(lookupError) || (status && status.type === 'info')} style={{ padding: '0.8rem 2rem', background: (isFetchingData || lookupError || (status && status.type === 'info')) ? '#475569' : '#2563eb' }}>
              {isFetchingData ? 'Loading course options…' : (status && status.type === 'info') ? 'Creating...' : 'Create Account \u2192'}
            </button>
          </div>
        </form>
      </div>

      {showCropModal && (
        <ModalPortal>
        <div className="report-modal-overlay">
          <div className="report-card" style={{ maxWidth: '400px', textAlign: 'center' }}>
            <div className="modal-header-border">
              <h3 style={{ margin: 0, color: 'var(--text-main)' }}>Adjust Profile Photo</h3>
              <i className="ph ph-x" style={{ cursor: 'pointer', color: 'var(--text-muted)' }} onClick={() => setShowCropModal(false)}></i>
            </div>
            <div style={{ position: 'relative', width: '100%', height: '250px', background: '#333', borderRadius: '12px', overflow: 'hidden' }}>
              <Cropper 
                  image={imageSrc} 
                  crop={crop} 
                  zoom={zoom} 
                  aspect={1} 
                  cropShape="round" 
                  onCropChange={setCrop} 
                  onZoomChange={setZoom} 
                  onCropComplete={onCropComplete} 
              />
            </div>
            <input type="range" min="1" max="3" step="0.1" value={zoom} onChange={(e) => setZoom(e.target.value)} style={{ margin: '20px 0', width: '100%' }} />
            <div style={{ display: 'flex', gap: '10px' }}>
              <button type="button" className="btn-action" style={{ flex: 1, background: '#22c55e' }} onClick={generateCroppedImage}>Confirm Photo</button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {showSignatureCropModal && signatureImageSrc && (
        <ModalPortal>
        <div className="report-modal-overlay">
          <div className="report-card" style={{ maxWidth: '560px' }}>
            <div className="modal-header-border">
              <h3 style={{ margin: 0, color: 'var(--text-main)' }}>Crop your signature</h3>
              <button type="button" className="btn-cancel" aria-label="Cancel signature crop" onClick={() => setShowSignatureCropModal(false)}><i className="ph ph-x" aria-hidden="true"></i></button>
            </div>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem', lineHeight: 1.5 }}>Move and zoom until the signature fills the box. This keeps the signature readable in your signed placement PDF.</p>
            <div style={{ position: 'relative', width: '100%', height: '210px', background: '#fff', border: '1px solid var(--input-border)', borderRadius: '12px', overflow: 'hidden' }}>
              <Cropper
                image={signatureImageSrc}
                crop={signatureCrop}
                zoom={signatureZoom}
                aspect={4}
                cropShape="rect"
                showGrid
                onCropChange={setSignatureCrop}
                onZoomChange={setSignatureZoom}
                onCropComplete={onSignatureCropComplete}
              />
            </div>
            <label style={{ display: 'block', color: 'var(--text-muted)', fontSize: '0.82rem', marginTop: '1rem' }} htmlFor="signatureZoom">Zoom</label>
            <input id="signatureZoom" type="range" min="1" max="5" step="0.05" value={signatureZoom} onChange={(e) => setSignatureZoom(Number(e.target.value))} style={{ margin: '8px 0 18px', width: '100%' }} />
            {signatureError && <div className="alert alert-error" role="alert">{signatureError}</div>}
            <div style={{ display: 'flex', gap: '0.7rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button type="button" className="btn-cancel" onClick={() => setShowSignatureCropModal(false)}>Cancel</button>
              <button type="button" className="btn-action" onClick={generateCroppedSignature}>Use this signature</button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {showTncModal && (
        <ModalPortal>
        <div className="report-modal-overlay">
          <div className="report-card" style={{ maxWidth: '900px', width: 'min(94vw, 900px)' }}>
            <div className="modal-header-border">
              <h3 style={{ margin: 0, color: 'var(--text-main)' }}>Official IPCS Placement Rule Set</h3>
              <button type="button" className="btn-cancel" aria-label="Close placement rules" onClick={() => setShowTncModal(false)}><i className="ph ph-x" aria-hidden="true"></i></button>
            </div>
            <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', marginTop: 0 }}>This is the complete official PDF supplied by IPCS. Review it before adding your signature.</p>
            <div style={{ width: '100%', maxHeight: 'min(68vh, 760px)', overflow: 'auto', border: '1px solid var(--input-border)', borderRadius: '10px', background: '#fff', textAlign: 'center' }}>
              <img
                src="/IPCS-Placement-Rule-Set-Preview.jpg"
                alt="Complete official IPCS Placement Rule Set, including eligibility, interview and joining rules, promotional media consent, declaration, and signature fields."
                onLoad={() => setRulePdfLoaded(true)}
                style={{ display: 'block', width: '100%', height: 'auto', margin: '0 auto' }}
              />
            </div>
            <p style={{ margin: '0.7rem 0', textAlign: 'center', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              <a href="/IPCS-Placement-Rule-Set.pdf" target="_blank" rel="noreferrer">Open or download the official PDF</a>.
            </p>
            <button type="button" className="btn-action" style={{ width: '100%' }} onClick={() => { setRulesViewed(true); setShowTncModal(false); }}>
              {rulePdfLoaded ? 'Continue to signature' : 'I reviewed the official PDF — continue'}
            </button>
          </div>
        </div>
        </ModalPortal>
      )}
    </div>
  );
}
