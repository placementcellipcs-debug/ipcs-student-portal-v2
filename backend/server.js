const express = require('express');
const dotenv = require('dotenv');
const cors = require('cors');
const helmet = require('helmet');
const connectSheet = require('./config/db');

// Load environment variables
dotenv.config();

const app = express();
app.disable('x-powered-by');
const trustProxyHops = Number.parseInt(process.env.TRUST_PROXY_HOPS || '1', 10);
app.set('trust proxy', Number.isInteger(trustProxyHops) && trustProxyHops >= 0 ? trustProxyHops : 1);
const mysqlSheetArchiveEnabled = String(process.env.MYSQL_SHEET_ARCHIVE_ENABLED || '').trim().toLowerCase() === 'true';
const requiredWorkbookEnv = [
  'STUDENT_DATA_SPREADSHEET_ID',
  'PLACEMENT_SPREADSHEET_ID',
  'LEARNING_SPREADSHEET_ID',
  'OPERATIONS_SPREADSHEET_ID',
  'GAMEPAL_SPREADSHEET_ID',
];
const missingWorkbookEnv = requiredWorkbookEnv.filter((name) => !String(process.env[name] || '').trim());
if (mysqlSheetArchiveEnabled && String(process.env.MYSQL_ENABLED || '').trim().toLowerCase() !== 'true') {
  throw new Error('MYSQL_SHEET_ARCHIVE_ENABLED requires MYSQL_ENABLED=true.');
} else if (mysqlSheetArchiveEnabled) {
  console.info('[startup] Student sheet-shaped data operations will use the MySQL archive.');
} else if (missingWorkbookEnv.length) {
  console.error(`[startup] Missing spreadsheet routing variables: ${missingWorkbookEnv.join(', ')}`);
} else {
  console.info('[startup] All five spreadsheet routing variables are configured.');
}

// Configure CORS for the production portal and local/native development.
const allowedOrigins = [...new Set([
  ...(process.env.FRONTEND_URL || 'http://localhost:5173').split(',').map((origin) => origin.trim()).filter(Boolean),
  ...(process.env.NATIVE_APP_ORIGINS || '').split(',').map((origin) => origin.trim()).filter(Boolean),
  'http://localhost:5173',
  'http://localhost:3000',
  'https://ipcstalenzo.com',
  'https://www.ipcstalenzo.com',
  'https://ipcs-student-portal-v2.vercel.app', // Vercel test frontend uses the Render API.
  'https://localhost',                         // Bundled Capacitor Android app origin.
  'capacitor://localhost',                     // Native Mobile Fallback
  'ionic://localhost'
])];

app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps, curl, or Postman)
    const isStudentVercelPreview = /^https:\/\/ipcs-student-portal-v2(?:-[a-z0-9-]+)?\.vercel\.app$/i.test(String(origin || ''));
    if (!origin || allowedOrigins.includes(origin) || isStudentVercelPreview) {
      callback(null, true);
    } else {
      callback(new Error('Blocked by CORS policy'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(helmet({ contentSecurityPolicy: false }));

// Base64 file uploads are capped at 8 MB after decoding. The slightly larger
// JSON limit accommodates base64 expansion while rejecting oversized bodies.
app.use(express.json({ limit: '12mb' }));
app.use(express.urlencoded({ limit: '32kb', extended: false, parameterLimit: 20 }));

// Initialize the active data store. The archive mode does not initialize the
// Google Sheets API at all; file upload integrations remain separately configured.
if (!mysqlSheetArchiveEnabled) connectSheet().catch((err) => {
    console.error("Warning: Initial connection check failed.", err.message);
});

// Health Check Route
app.get('/', (req, res) => {
    res.status(200).json({ status: 'Active', message: 'Talenzo API is running.' });
});

// Import Routes
const authRoutes = require('./routes/authRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes'); 
const gamePalRoutes = require('./routes/gamePalRoutes');
const careerHubRoutes = require('./routes/careerHubRoutes');

// Mount routes
app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes); 
app.use('/api/gamepal', gamePalRoutes);
app.use('/api/career-hub', careerHubRoutes);

app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error?.type === 'entity.too.large') {
        return res.status(413).json({ success: false, code: 'PAYLOAD_TOO_LARGE', message: 'The request is too large. Profile documents must be 8 MB or smaller.' });
    }
    if (error instanceof SyntaxError && error.status === 400 && Object.prototype.hasOwnProperty.call(error, 'body')) {
        return res.status(400).json({ success: false, code: 'INVALID_JSON', message: 'The request could not be read. Check the submitted details and try again.' });
    }
    if (error?.message === 'Blocked by CORS policy') {
        return res.status(403).json({ success: false, code: 'ORIGIN_NOT_ALLOWED', message: 'This website is not allowed to access the portal API.' });
    }
    console.error('Unhandled API request error:', error?.message || error);
    return res.status(500).json({ success: false, message: 'The request could not be processed.' });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`Server executing on port ${PORT}`);
});
