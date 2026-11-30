const express = require('express');
const dotenv = require('dotenv');
const cors = require('cors');
const connectSheet = require('./config/db');

// Load environment variables
dotenv.config();

const app = express();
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

// Increase payload limit for base64 image/resume uploads
app.use(express.json({ limit: '50mb' })); 
app.use(express.urlencoded({ limit: '50mb', extended: true }));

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

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`Server executing on port ${PORT}`);
});
