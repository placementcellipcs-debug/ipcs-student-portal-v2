const { google } = require('googleapis');
const path = require('path');
const { guardGoogleSheetsClient } = require('../services/mysqlSheetWriteGuard');
const mysqlPool = require('./mysqlPool');
const mysqlSheetArchive = require('../services/mysqlSheetArchiveService');

let connectionPromise;
let driveAuthPromise;

const connectDrive = async () => {
    if (!driveAuthPromise) {
        driveAuthPromise = (async () => {
            try {
                const auth = new google.auth.GoogleAuth({
                    keyFile: path.join(__dirname, '../google-credentials.json'),
                    scopes: ['https://www.googleapis.com/auth/drive'],
                });
                return await auth.getClient();
            } catch (error) {
                console.error('Google Drive authentication error:', error.message);
                throw error;
            }
        })();
    }
    try {
        return await driveAuthPromise;
    } catch (error) {
        driveAuthPromise = undefined;
        throw error;
    }
};

const connectSheet = async () => {
    if (String(process.env.MYSQL_SHEET_ARCHIVE_ENABLED || '').trim().toLowerCase() === 'true') {
        if (!mysqlPool.isEnabled()) throw new Error('MYSQL_SHEET_ARCHIVE_ENABLED requires MYSQL_ENABLED=true.');
        return { auth: null, googleSheets: mysqlSheetArchive.createArchiveSheetsApi() };
    }
    if (!connectionPromise) {
        connectionPromise = (async () => {
            try {
                const auth = new google.auth.GoogleAuth({
                    // Ensure google-credentials.json is beside the backend server.
                    keyFile: path.join(__dirname, '../google-credentials.json'),
                    scopes: [
                        'https://www.googleapis.com/auth/spreadsheets',
                        'https://www.googleapis.com/auth/drive'
                    ],
                });

                const client = await auth.getClient();
                const googleSheets = guardGoogleSheetsClient(google.sheets({ version: 'v4', auth: client }));

                console.log("Successfully authenticated with Google Cloud Platform.");
                return { auth, googleSheets };
            } catch (error) {
                console.error("Database Connection Error:", error.message);
                throw error;
            }
        })();
    }

    try {
        return await connectionPromise;
    } catch (error) {
        connectionPromise = undefined;
        throw error;
    }
};

module.exports = connectSheet;
module.exports.connectDrive = connectDrive;
