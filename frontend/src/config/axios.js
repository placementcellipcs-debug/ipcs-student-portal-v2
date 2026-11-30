import axios from 'axios';

const MAIN_API_URL = 'https://api.ipcstalenzo.com';
const RENDER_TEST_API_URL = 'https://ipcs-student-portal-v2.onrender.com';
const CONFIGURED_API_URL = import.meta.env.VITE_API_BASE
  || import.meta.env.VITE_BACKEND_URL
  || import.meta.env.VITE_API_URL;
const pageHost = typeof window === 'undefined' ? '' : window.location.hostname.toLowerCase();
const isMainPortal = pageHost === 'ipcstalenzo.com' || pageHost === 'www.ipcstalenzo.com';
const isVercelTestPortal = pageHost.endsWith('.vercel.app');

// Keep the public portal on the Hostinger API while Vercel deployments remain
// pointed at Render for testing. Local dev uses its configured API URL.
const API_BASE_URL = isMainPortal
  ? (CONFIGURED_API_URL || MAIN_API_URL)
  : isVercelTestPortal
    ? RENDER_TEST_API_URL
    : CONFIGURED_API_URL
      || (import.meta.env.PROD ? MAIN_API_URL : 'http://localhost:5000');

const api = axios.create({
  baseURL: API_BASE_URL,
});

let redirectingForAuthFailure = false;

const clearStudentSession = () => {
  try {
    localStorage.removeItem('talentino_student_token');
    localStorage.removeItem('talentino_student_user');
  } catch { /* Continue to the sign-in page if browser storage is unavailable. */ }
};

// Request Interceptor: Attach Token
api.interceptors.request.use(
  (config) => {
    try {
      const token = localStorage.getItem('talentino_student_token');
      // Remove extra quotes if they exist (sometimes happens with JSON.stringify)
      const cleanToken = token ? token.replace(/^"(.*)"$/, '$1') : null;
      
      if (cleanToken) {
        config.headers['Authorization'] = `Bearer ${cleanToken}`;
      }
    } catch (e) {
      console.error("Failed to parse token from local storage", e);
    }
    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const code = error.response?.data?.code;
    const sessionWasRejected = code === 'SESSION_REVOKED'
      || code === 'INVALID_OR_EXPIRED_TOKEN'
      || error.response?.status === 401;
    if (sessionWasRejected && typeof window !== 'undefined' && window.location.pathname.startsWith('/dashboard')) {
      clearStudentSession();
      if (!redirectingForAuthFailure) {
        redirectingForAuthFailure = true;
        const reason = code === 'SESSION_REVOKED' ? 'revoked' : 'expired';
        window.location.replace('/?session=' + reason);
      }
    }
    return Promise.reject(error);
  }
);

export default api;
