import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../config/axios';
import Counter from '../../components/ui/Counter';
import ipcsGlobalLogo from '../../assets/ipcs-global-logo.png';
import talenzoLogo from '../../assets/TALENZO111.png';

// Import Assets
import loadingVideo from '../../assets/video.mp4';

const isTestingPortal = typeof window !== 'undefined'
  && !['ipcstalenzo.com', 'www.ipcstalenzo.com'].includes(window.location.hostname.toLowerCase());

export default function Login() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [status, setStatus] = useState(() => {
    if (typeof window === 'undefined') return null;
    const sessionReason = new URLSearchParams(window.location.search).get('session');
    if (sessionReason !== 'expired' && sessionReason !== 'revoked') return null;
    return {
      type: 'info',
      message: sessionReason === 'revoked'
        ? 'Your account session was reset. Please sign in again.'
        : 'Your sign-in expired. Please sign in again to continue.',
    };
  });
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [fadeVideo, setFadeVideo] = useState(false);
  const [isVideoReady, setIsVideoReady] = useState(false);
  const transitionStarted = useRef(false);
  const fallbackTimer = useRef(null);
  const navigationTimer = useRef(null);

  const [showAuthForm, setShowAuthForm] = useState(false);
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [isRequestingReset, setIsRequestingReset] = useState(false);
  const [resetStatus, setResetStatus] = useState(null);

  const [liveUpdates] = useState([
    { name: "Anand Manikantan", role: "Data Analyst & Python Developer" },
    { name: "Sreejith S", role: "Automation Engineer" },
    { name: "Akhil Krishnan", role: "Embedded Systems Intern" },
    { name: "Mohammed Sinan", role: "Digital Marketing Executive" },
    { name: "Vishnu Kumar", role: "PLC Programmer" }
  ]);
  const [tickerIndex, setTickerIndex] = useState(0);

  useEffect(() => {
    if (liveUpdates.length > 0) {
      const interval = setInterval(() => {
        setTickerIndex((prev) => (prev + 1) % liveUpdates.length);
      }, 4000);
      return () => clearInterval(interval);
    }
  }, [liveUpdates.length]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sessionReason = params.get('session');
    if (sessionReason === 'expired' || sessionReason === 'revoked') {
      params.delete('session');
      const remainingQuery = params.toString();
      const nextUrl = window.location.pathname
        + (remainingQuery ? '?' + remainingQuery : '')
        + window.location.hash;
      window.history.replaceState(window.history.state, '', nextUrl);
    }
  }, []);

  const setSafeLocalStorage = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      console.error("LocalStorage write failed:", e);
    }
  };

  const finishLoginTransition = () => {
    if (transitionStarted.current) return;
    transitionStarted.current = true;
    window.clearTimeout(fallbackTimer.current);
    setFadeVideo(true);
    navigationTimer.current = window.setTimeout(() => navigate('/dashboard'), 550);
  };

  useEffect(() => () => {
    window.clearTimeout(fallbackTimer.current);
    window.clearTimeout(navigationTimer.current);
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!email || !password) { 
        setStatus({ type: 'error', message: 'Please enter both email and password.' }); 
        return; 
    }
    setIsAuthenticating(true);
    setStatus({ type: 'info', message: 'Verifying credentials...' });

    try {
      // Using our configured Axios instance
      const response = await api.post('/api/auth/login', { email, password });
      
      if (response.data.success) {
        setSafeLocalStorage('talentino_student_token', response.data.token);
        setSafeLocalStorage('talentino_student_user', response.data.user);

        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          navigate('/dashboard');
          return;
        }
        
        transitionStarted.current = false;
        setFadeVideo(false);
        setIsVideoReady(false);
        setIsLoggingIn(true);
        fallbackTimer.current = window.setTimeout(finishLoginTransition, 1_400);
      } else {
        setStatus({ type: 'error', message: response.data.message || 'We could not verify your account. Check your details and try again.' });
      }
    } catch (error) {
      setStatus({ type: 'error', message: error.response?.data?.message || 'Server Error. Is the backend running?' });
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleForgotPassword = async (event) => {
    event.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setResetStatus({ type: 'error', message: 'Enter your registered student email address.' });
      return;
    }
    setIsRequestingReset(true);
    setResetStatus({ type: 'info', message: 'Checking the student register and preparing your secure email…' });
    try {
      const response = await api.post('/api/auth/forgot-password', { email: cleanEmail });
      setResetStatus({ type: 'success', message: response.data?.message || 'A reset link has been sent to your email. It expires in 5 minutes.' });
    } catch (error) {
      setResetStatus({
        type: 'error',
        message: error.response?.data?.message || 'We could not send the reset link. Please try again shortly.',
      });
    } finally {
      setIsRequestingReset(false);
    }
  };

  if (isLoggingIn) {
    return (
      <div className={`video-loader-overlay ${fadeVideo ? 'fade-out' : ''}`}>
        <div className="video-loader-status" role="status" aria-live="polite">
          <span className="login-status-spinner" aria-hidden="true"></span>
          <span>Signing you in…</span>
        </div>
        <video
          src={loadingVideo}
          autoPlay
          muted
          playsInline
          preload="auto"
          onLoadedData={() => setIsVideoReady(true)}
          onCanPlay={() => setIsVideoReady(true)}
          onEnded={finishLoginTransition}
          onError={() => { setIsVideoReady(true); finishLoginTransition(); }}
          className={isVideoReady ? 'ready' : ''}
          aria-hidden="true"
        />
      </div>
    );
  }

  return (
    <div className="landing-wrapper" style={{ position: 'relative' }}>
      <div className="animate-pulse-glow" style={{ position: 'absolute', top: '25%', left: '5%', width: '380px', height: '380px', background: 'rgba(56, 189, 248, 0.08)', borderRadius: '50%', filter: 'blur(80px)', zIndex: 0, pointerEvents: 'none' }}></div>
      <div className="login-ambient-orb login-ambient-orb-one" aria-hidden="true"></div>
      <div className="login-ambient-orb login-ambient-orb-two" aria-hidden="true"></div>
      <div className="login-grid-glow" aria-hidden="true"></div>
      <span className="login-floating-shape login-floating-shape-ring" aria-hidden="true"></span>
      <span className="login-floating-shape login-floating-shape-diamond" aria-hidden="true"></span>
      <span className="login-floating-shape login-floating-shape-spark" aria-hidden="true"></span>

      <div className="landing-nav">
        <img className="login-brand-animate" src={ipcsGlobalLogo} alt="IPCS Global" style={{ height: '50px', objectFit: 'contain' }} />
      </div>
      
      <div className="landing-grid">
        <div className="hero-section login-copy-animate">
          <div style={{ display: 'flex', alignItems: 'center', gap: '20px', marginBottom: '1.5rem' }}>
            <span style={{ position: 'relative', display: 'flex', width: '14px', height: '14px', flexShrink: 0, marginTop: '-20px' }}>
              <span className="animate-ping" style={{ position: 'absolute', display: 'inline-flex', height: '100%', width: '100%', borderRadius: '50%', background: '#38bdf8', opacity: 0.75 }}></span>
              <span style={{ position: 'relative', display: 'inline-flex', borderRadius: '50%', height: '14px', width: '14px', background: '#38bdf8' }}></span>
            </span>
            
            <img className="login-brand-animate login-welcome-logo" src={talenzoLogo} alt="Talenzo" />
          </div>
          
          <h1 className="hero-title">Unlock Global Tech<br/><span style={{ color: '#38bdf8' }}>Careers with IPCS</span></h1>
          <p className="hero-desc">IPCS Global connects future-ready talent in Industrial Automation, Embedded Systems, IoT, and Digital Tech with leading blue-chip global firms. Experience zero-barrier career transitions.</p>
          <button className="btn-glow" onClick={() => setShowAuthForm(true)}>Login / Signup <i className="ph-bold ph-caret-right"></i></button>
          
          <div className="ticker-container">
            <div className="ticker-icon animate-bounce"><i className="ph-fill ph-lightning"></i></div>
            <div>
              <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#38bdf8', letterSpacing: '1px', textTransform: 'uppercase', marginBottom: '2px' }}>Live Hiring Updates</div>
              <div key={tickerIndex} className="ticker-animate" style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>
                {liveUpdates.length > 0 ? (
                  <span>{liveUpdates[tickerIndex].name} got hired as a {liveUpdates[tickerIndex].role}.</span>
                ) : (
                  <span>Loading recent placements...</span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="right-panel-wrapper">
          {!showAuthForm ? (
            <div className="hiring-dashboard-card animate-fade-in animate-float login-card-animate">
              <div className="hiring-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                  <div className="hover-scale" style={{ background: '#0284c7', color: '#ffffff', width: '42px', height: '42px', borderRadius: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.4rem' }}>
                    <i className="ph-fill ph-lightning"></i>
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '1.25rem', color: '#ffffff' }}>Hiring Dashboard</h3>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Realtime Campus Intake</span>
                  </div>
                </div>
                <div className="animate-opacity-pulse" style={{ border: '1px solid rgba(34, 197, 94, 0.3)', color: '#4ade80', padding: '6px 14px', borderRadius: '20px', fontSize: '0.7rem', fontWeight: 800, letterSpacing: '1px' }}>
                  ACTIVE STAGE
                </div>
              </div>
              
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <div className="hiring-stat-box">
                  <div className="hover-scale" style={{ background: 'rgba(56, 189, 248, 0.1)', color: '#38bdf8', width: '45px', height: '45px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.4rem' }}><i className="ph-fill ph-users"></i></div>
                  <div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '4px' }}>Total Students Hired</div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#ffffff', lineHeight: 1 }}>
                      <Counter target={1.5} suffix=" M +" isDecimal={true} />
                    </div>
                  </div>
                </div>
                <div className="hiring-stat-box">
                  <div className="hover-scale" style={{ background: 'rgba(59, 130, 246, 0.1)', color: '#3b82f6', width: '45px', height: '45px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.4rem' }}><i className="ph-fill ph-buildings"></i></div>
                  <div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '4px' }}>Enterprise Recruiters</div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#ffffff', lineHeight: 1 }}>
                      <Counter target={25} suffix=" K +" />
                    </div>
                  </div>
                </div>
                <div className="hiring-stat-box">
                  <div className="hover-scale" style={{ background: 'rgba(245, 158, 11, 0.1)', color: '#f59e0b', width: '45px', height: '45px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.4rem' }}><i className="ph-fill ph-medal"></i></div>
                  <div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '4px' }}>Presence Across Countries</div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#ffffff', lineHeight: 1 }}>
                      <Counter target={50} suffix=" +" />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="auth-card animate-fade-in login-form-animate">
              <div className="brand-logo-container"><img src={ipcsGlobalLogo} alt="IPCS Global" className="auth-logo-img" /></div>
              {isTestingPortal && <div className="auth-test-environment-note" role="note"><i className="ph ph-flask" aria-hidden="true"></i><span><strong>Testing portal:</strong> this site may use the Render test backend and its student sheet. Use <a href="https://ipcstalenzo.com">ipcstalenzo.com</a> for live student accounts.</span></div>}
              {!isForgotPassword ? (
                <>
                  <h2 style={{ textAlign: 'center', margin: '0 0 6px 0', color: '#ffffff' }}>Welcome</h2>
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem', textAlign: 'center', marginBottom: '1.8rem' }}>Sign in to continue to your student portal</p>
                  <form onSubmit={handleLogin}>
                    <div className="form-group"><label htmlFor="login-email">Email ID</label><input id="login-email" type="email" autoComplete="username" placeholder="student@ipcsglobal.com" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
                    <div className="form-group"><label htmlFor="login-password">Password</label>
                      <div className="pwd-wrapper">
                        <input id="login-password" type={showPassword ? "text" : "password"} autoComplete="current-password" placeholder="Enter password" style={{ paddingRight: '40px' }} value={password} onChange={(e) => setPassword(e.target.value)} />
                        <button type="button" className="pwd-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}><i className={`ph ${showPassword ? 'ph-eye-slash' : 'ph-eye'}`} aria-hidden="true"></i></button>
                      </div>
                    </div>
                    <div className="login-forgot-row"><button type="button" onClick={() => { setIsForgotPassword(true); setResetStatus(null); setStatus(null); }}>Forgot password?</button></div>
                    <button type="submit" className="btn-action login-submit-button" disabled={isAuthenticating} style={{ width: '100%', marginTop: '0.8rem', padding: '1rem', borderRadius: '10px' }}>
                      {isAuthenticating && <span className="login-status-spinner" aria-hidden="true"></span>}
                      {isAuthenticating ? 'Signing in…' : 'Sign in →'}
                    </button>
                    {status && <div className={`login-auth-status ${status.type}`} role={status.type === 'error' ? 'alert' : 'status'} aria-live="polite">
                      <i className={`ph ${status.type === 'error' ? 'ph-warning-circle' : 'ph-shield-check'}`} aria-hidden="true"></i>
                      <span>{status.message}</span>
                    </div>}
                  </form>
                  <div className="switch-mode">Don't have an account? <span onClick={() => navigate('/signup')}>Create account</span></div>
                </>
              ) : (
                <>
                  <h2 style={{ textAlign: 'center', margin: '0 0 6px 0', color: '#ffffff' }}>Reset your password</h2>
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem', textAlign: 'center', marginBottom: '1.8rem' }}>Enter the email address registered to your student account. We’ll email a link that expires in 5 minutes.</p>
                  <form onSubmit={handleForgotPassword}>
                    <div className="form-group"><label htmlFor="reset-email">Student email ID</label><input id="reset-email" type="email" autoComplete="email" placeholder="student@ipcsglobal.com" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
                    <button type="submit" className="btn-action login-submit-button" disabled={isRequestingReset} style={{ width: '100%', marginTop: '0.8rem', padding: '1rem', borderRadius: '10px' }}>
                      {isRequestingReset && <span className="login-status-spinner" aria-hidden="true"></span>}
                      {isRequestingReset ? 'Sending secure link…' : 'Email reset link'}
                    </button>
                    {resetStatus && <div className={`login-auth-status ${resetStatus.type}`} role={resetStatus.type === 'error' ? 'alert' : 'status'} aria-live="polite">
                      <i className={`ph ${resetStatus.type === 'error' ? 'ph-warning-circle' : resetStatus.type === 'success' ? 'ph-check-circle' : 'ph-shield-check'}`} aria-hidden="true"></i>
                      <span>{resetStatus.message}</span>
                    </div>}
                  </form>
                  <div className="switch-mode"><button type="button" onClick={() => { setIsForgotPassword(false); setResetStatus(null); }}>Back to sign in</button></div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
