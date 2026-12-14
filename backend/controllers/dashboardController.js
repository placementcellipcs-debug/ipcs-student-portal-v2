const DatabaseService = require('../services/dbService');
const connectSheet = require('../config/db');
const connectGoogleDrive = connectSheet.connectDrive;
const axios = require('axios');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pipeline } = require('node:stream/promises');
const { createEmailTransport, getEmailFrom } = require('../services/emailTransport');
const { requiresPriorExperience } = require('../utils/jobEligibility');
const { getCourseAccess, courseMatchesAccess } = require('../services/courseService');
const MySqlApplicationService = require('../services/mysqlApplicationService');
const mysqlSupportIssueService = require('../services/mysqlSupportIssueService');
const mysqlStudentProfileService = require('../services/mysqlStudentProfileService');
const mysqlStudentDriveService = require('../services/mysqlStudentDriveService');
const mysqlStudentAttendanceService = require('../services/mysqlStudentAttendanceService');
const mysqlLearningSourceService = require('../services/mysqlLearningSourceService');
const mysqlStudentAuthService = require('../services/mysqlStudentAuthService');
const { isMysqlFeatureEnabled, usesSheetTables } = require('../services/mysqlFeatureFlags');
const mysqlStudentSheetProfileService = require('../services/mysqlStudentSheetProfileService');
const { formatDateIndia, formatTimeIndia, formatDateTimeIndia, formatDateInputIndia } = require('../utils/portalDateTime');
const { normalizeDriveId, getEventDriveIds, buildUniqueEventIdIndex } = require('../utils/driveId');
const { branchMatches } = require('../utils/branchMatching');
const { buildAttendanceIdentityIndex, matchAttendanceStudent, normalizeRoll } = require('../utils/attendanceIdentity');

const MAX_PROFILE_DOCUMENT_BYTES = 8 * 1024 * 1024;

// Helpers
function isSameDay(dateStr, now) {
    const scheduledDate = parseDateKey(dateStr);
    return Boolean(scheduledDate && scheduledDate === dateKeyInIndia(now));
}

function calculateDistanceInMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

const dateKeyInIndia = (date) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(date).map((part) => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
};
const parseDateKey = (value) => {
    const text = String(value || '').replace(/,/g, '').trim();
    if (!text || /^tba$/i.test(text)) return null;
    let match = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (match) {
        const [, yearText, monthText, dayText] = match;
        const year = Number(yearText); const month = Number(monthText); const day = Number(dayText);
        const check = new Date(Date.UTC(year, month - 1, day));
        if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
        return `${yearText}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    match = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
    if (match) {
        const first = Number(match[1]);
        const second = Number(match[2]);
        // Prefer the portal's DD/MM/YYYY sheet format. Keep unambiguous legacy
        // M/D/YYYY values readable when the second number cannot be a month.
        const monthFirst = first <= 12 && second > 12;
        const month = monthFirst ? first : second;
        const day = monthFirst ? second : first;
        const year = Number(match[3]);
        const check = new Date(Date.UTC(year, month - 1, day));
        if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
        return `${match[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : dateKeyInIndia(date);
};

const parseEventTime = (value) => {
    const text = String(value || '').trim();
    const match = text.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i);
    if (!match) return null;
    let hour = Number(match[1]);
    const minute = Number(match[2]);
    const second = Number(match[3] || 0);
    const meridiem = (match[4] || '').toLowerCase();
    if (minute > 59 || second > 59 || hour > (meridiem ? 12 : 23) || (meridiem && hour === 0)) return null;
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
    return { hour, minute, second };
};

const isEventPast = (dateValue, timeValue, now = new Date()) => {
    const key = parseDateKey(dateValue);
    if (!key) return false;
    const [year, month, day] = key.split('-').map(Number);
    const time = parseEventTime(timeValue);
    const deadline = new Date(Date.UTC(
        year, month - 1, day,
        time ? time.hour : 23,
        time ? time.minute : 59,
        time ? time.second : 59,
        time ? 0 : 999,
    ) - (5 * 60 + 30) * 60 * 1000);
    return now.getTime() > deadline.getTime();
};

const getCol = (row, idx, fallback = "") => (row && row[idx] !== undefined && row[idx] !== null) ? row[idx].toString().trim() : fallback;
const normalize = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
const supportTicketId = (email, timestamp, details) => `IPCS-${crypto.createHash('sha256').update(`${normalize(email)}\u001f${String(timestamp || '').trim()}\u001f${String(details || '').trim()}`).digest('hex').slice(0, 8).toUpperCase()}`;
const usesMysqlSupportIssues = () => isMysqlFeatureEnabled('MYSQL_SUPPORT_ISSUES_ENABLED');
const usesMysqlStudentProfile = () => isMysqlFeatureEnabled('MYSQL_STUDENT_PROFILE_ENABLED');
const usesMysqlStudentDrives = () => isMysqlFeatureEnabled('MYSQL_STUDENT_DRIVES_ENABLED');
const usesMysqlStudentAttendance = () => isMysqlFeatureEnabled('MYSQL_TALENTINO_ATTENDANCE_ENABLED');
const usesMysqlStudentDashboardReads = () => isMysqlFeatureEnabled('MYSQL_STUDENT_DASHBOARD_READS_ENABLED');
const normalizeSheetHeader = (value) => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
const TALENTINO_ONLINE_ATTENDANCE_SHEET = 'Talentino_Online_Attendance';
const TALENTINO_ONLINE_ATTENDANCE_HEADERS = [
    'Attendance Request ID', 'Session ID', 'Session Title', 'Session Date', 'Student Email',
    'Student Name', 'Roll Number', 'Branch', 'Course', 'Marked At', 'Status',
    'Reviewed By', 'Reviewed At', 'Reviewer Notes',
];
const readArraySheetField = (row, headers, aliases, fallbackIndex = -1) => {
    const wanted = new Set(aliases.map(normalizeSheetHeader));
    const index = headers.findIndex(header => wanted.has(normalizeSheetHeader(header)));
    const value = index >= 0 ? row?.[index] : fallbackIndex >= 0 ? row?.[fallbackIndex] : '';
    return String(value ?? '').trim();
};
const onlineAttendanceRows = async () => {
    try {
        return await DatabaseService.getSheetData(`${TALENTINO_ONLINE_ATTENDANCE_SHEET}!A:N`, undefined, 30);
    } catch (error) {
        // The tab is created only when the first online session attendance is submitted.
        if (error?.response?.status === 400 || /range|worksheet|sheet/i.test(String(error.message || ''))) return [];
        throw error;
    }
};
const getNewsletterColumns = (headerRow = []) => {
    const findColumn = (aliases, fallback) => {
        const normalizedAliases = new Set(aliases.map(normalizeSheetHeader));
        const headerIndex = headerRow.findIndex((header) => normalizedAliases.has(normalizeSheetHeader(header)));
        return { index: headerIndex >= 0 ? headerIndex : fallback, hasHeader: headerIndex >= 0 };
    };
    const column = (aliases, fallback) => findColumn(aliases, fallback).index;
    const jobId = findColumn(['jobid', 'jobidentifier', 'openingid', 'id'], 19);

    return {
        date: column(['date', 'posteddate', 'dateposted'], 1),
        company: column(['companyname', 'company'], 2),
        companyLogo: column(['companylogo', 'companylogourl', 'logo', 'logourl'], 22),
        course: column(['course', 'program'], 4),
        position: column(['position', 'role', 'jobtitle'], 5),
        state: column(['state', 'region'], 6),
        location: column(['openingatlocation', 'location', 'city'], 7),
        modeOfWork: column(['workmode', 'modeofwork', 'mode'], 8),
        openings: column(['noofopenings', 'numberofopenings', 'openings'], 9),
        qualification: column(['qualification', 'educationalqualification', 'eligibility'], 10),
        description: column(['jobdescription', 'description', 'roleoverview'], 11),
        experience: column(['experience', 'yearsofexperience'], 12),
        salary: column(['salary', 'package', 'ctc', 'compensation'], 13),
        interviewDate: column(['interviewdate'], 15),
        lastDate: column(['lastdate', 'applicationdeadline', 'applyby'], 16),
        placementOfficer: column(['placementofficer', 'tpo', 'tponame'], 17),
        status: column(['status', 'openingstatus'], 18),
        jobId: jobId.index,
        jobIdHasHeader: jobId.hasHeader,
    };
};
const getNewsletterCell = (row, columns, key, fallback = '') => getCol(row, columns[key], fallback);
const getNewsletterJobId = (row, columns, rowIndex) => {
    const savedId = getNewsletterCell(row, columns, 'jobId').trim();
    if (savedId) return savedId;
    if (!columns.jobIdHasHeader) {
        const legacyId = getCol(row, 19, '').trim() || getCol(row, 20, '').trim();
        if (legacyId) return legacyId;
    }
    return `JOB-${1000 + rowIndex}`;
};
const getEventCourse = (eventRows, row) => {
    const courseColumn = (eventRows?.[0] || []).findIndex((header) => normalize(header) === 'course');
    return courseColumn < 0 ? '' : getCol(row, courseColumn);
};
const driveMatchesCourse = (eventRows, row, studentCourseAccess) => {
    const eventCourse = getEventCourse(eventRows, row);
    // Blank Course cells stay hidden. "All Courses" explicitly enables a broad drive.
    return Boolean(eventCourse) && courseMatchesAccess(eventCourse, studentCourseAccess, { allowAll: true });
};
const getStudentCourseAccess = async (course) => {
    try {
        const mysqlCourseCatalog = usesMysqlStudentDashboardReads()
            || isMysqlFeatureEnabled('MYSQL_ASSESSMENTS_ENABLED')
            || isMysqlFeatureEnabled('MYSQL_JOB_APPLICATIONS_ENABLED')
            || usesMysqlStudentDrives();
        const rows = mysqlCourseCatalog
            ? await mysqlLearningSourceService.getArchivedTabRows('shared_learning', 'Courses')
            : await DatabaseService.getSheetData('Courses!A:B');
        return getCourseAccess(course, rows);
    } catch (error) {
        // Retain exact-course matching if course-group metadata is temporarily unavailable.
        console.warn('Could not load course groups for drive filtering:', error.message);
        return getCourseAccess(course, []);
    }
};
const findStudent = async (email) => {
    const normalizedEmail = normalize(email);
    if (!normalizedEmail) return null;
    if (usesMysqlStudentProfile()) {
        const profile = await mysqlStudentProfileService.getStudentByEmail(normalizedEmail);
        if (!profile) return null;
        return { ...profile, phone: profile.phone || 'N/A', vacancyOpen: profile.vacancyOpen || 'No' };
    }
    const rows = await DatabaseService.getSheetData('Data!A:AG');
    const row = rows.slice(1).reverse().find((item) => normalize(item[3]) === normalizedEmail);
    if (!row) return null;
    return {
        name: getCol(row, 1, 'Student'), phone: getCol(row, 2), email: getCol(row, 3),
        rollNo: getCol(row, 5), joiningDate: getCol(row, 6), course: getCol(row, 7),
        branch: getCol(row, 8), photo: getCol(row, 9), qualification: getCol(row, 11), fresherStatus: getCol(row, 13),
        resume: getCol(row, 21), vacancyOpen: getCol(row, 29, 'No'),
    };
};

const buildEventIdResolver = (eventRows) => {
    const events = [];
    for (let index = 1; index < eventRows.length; index++) {
        const row = eventRows[index];
        events.push(getEventDriveIds({ driveId: row[9], eventId: row[10] }, index + 1));
    }
    const aliases = buildUniqueEventIdIndex(events);
    return (value) => {
        const key = normalizeDriveId(value);
        return key ? aliases.get(key)?.canonicalId || key : '';
    };
};

// 1. DASHBOARD INITIALIZATION
const getDashboardData = async (req, res) => {
    try {
        const email = normalize(req.user?.email);
        if (!email) return res.status(401).json({ success: false, message: 'Please sign in again.' });

        const mysqlDashboardReads = usesMysqlStudentDashboardReads();
        const useMysqlJobs = mysqlDashboardReads
            || isMysqlFeatureEnabled('MYSQL_JOB_APPLICATIONS_ENABLED');
        const useMysqlStudentIdentity = usesMysqlStudentProfile() || mysqlDashboardReads || useMysqlJobs || usesMysqlStudentDrives();
        const mysqlJobData = useMysqlJobs ? await MySqlApplicationService.getVacancyData({ email }) : null;
        const archivedRows = (sourceKey, tabName) => mysqlLearningSourceService.getArchivedTabRows(sourceKey, tabName);

        // Fetch the current source from the configured database path.
        const [userDataRows, appData, evData, driveData, schedData, attData, nlData, contactData] = await Promise.all([
            useMysqlStudentIdentity ? Promise.resolve([]) : DatabaseService.getSheetData("Data!A:AG"),
            useMysqlJobs ? Promise.resolve([]) : DatabaseService.getSheetData("Opening_Applied!A:O"),
            usesMysqlStudentDrives() ? Promise.resolve([]) : mysqlDashboardReads ? archivedRows('shared_placement', 'Event') : DatabaseService.getSheetData("Event!A:U"),
            usesMysqlStudentDrives() ? Promise.resolve([]) : mysqlDashboardReads ? archivedRows('shared_placement', 'Drive_Registration') : DatabaseService.getSheetData("Drive_Registration!A:J"),
            mysqlDashboardReads || usesMysqlStudentAttendance() ? archivedRows('shared_learning', 'Talentino_Schedule') : DatabaseService.getSheetData("Talentino_Schedule!A:Z"),
            usesMysqlStudentAttendance() ? mysqlStudentAttendanceService.getAttendanceRows()
                : mysqlDashboardReads ? archivedRows('shared_learning', 'Talentino_Attendance') : DatabaseService.getSheetData("Talentino_Attendance!A:J"),
            useMysqlJobs ? Promise.resolve([]) : DatabaseService.getSheetData("NewsLetter!A:X", undefined, 60),
            mysqlDashboardReads ? archivedRows('shared_operations', 'Contact') : DatabaseService.getSheetData("Contact!A:H"),
        ]);

        let userInfo = useMysqlStudentIdentity
            ? await mysqlStudentProfileService.getStudentByEmail(email) || {}
            : {};
        if (!useMysqlStudentIdentity) {
            for (let i = userDataRows.length - 1; i >= 1; i--) {
                if (normalize(userDataRows[i][3]) === email) {
                    userInfo = {
                    name: userDataRows[i][1] || "Student", phone: userDataRows[i][2] || "N/A", email: userDataRows[i][3], rollNo: userDataRows[i][5] || "N/A", 
                    joiningDate: userDataRows[i][6] || "N/A", course: userDataRows[i][7] || "N/A", branch: userDataRows[i][8] || "Bangalore", photo: userDataRows[i][9] || "", 
                    homeTown: userDataRows[i][10] || "N/A", qualification: userDataRows[i][11] || "N/A", stream: userDataRows[i][12] || "N/A", fresherStatus: userDataRows[i][13] || "N/A",
                    linkedin: userDataRows[i][14] || "N/A", instagram: userDataRows[i][15] || "N/A", placementReq: userDataRows[i][16] || "N/A", resume: userDataRows[i][21] || "N/A", 
                    friend1Name: userDataRows[i][17] || "N/A", friend1Phone: userDataRows[i][18] || "N/A", friend2Name: userDataRows[i][19] || "N/A", friend2Phone: userDataRows[i][20] || "N/A",
                    parentName: userDataRows[i][22] || "N/A", parentContact: userDataRows[i][23] || "N/A", studyStatus: userDataRows[i][24] || "Currently Studying",
                    completedDate: userDataRows[i][25] || "N/A", age: userDataRows[i][26] || "N/A", gender: userDataRows[i][27] || "N/A", certificate: userDataRows[i][28] || "N/A",
                    vacancyOpen: userDataRows[i][29] || "No", techExamAccess: userDataRows[i][32] || "No"
                    };
                    break;
                }
            }
        }

        if (!userInfo.email) return res.status(404).json({ success: false, message: 'Student profile was not found.' });
        const attendanceStudentRows = userDataRows.length > 1
            ? userDataRows.slice(1).map(row => ({
                id: normalize(row[3]),
                full_name: row[1],
                email: row[3],
                roll_number: row[5],
                branch_name: row[8],
            }))
            : await mysqlStudentProfileService.getStudentIdentityRows();
        const attendanceIdentityIndex = buildAttendanceIdentityIndex(attendanceStudentRows);
        const actualBranch = normalize(userInfo.branch);
        const studentCourseAccess = await getStudentCourseAccess(userInfo.course);
        const resolveEventId = buildEventIdResolver(evData);
        const vacancyAccess = /^(yes|true|1)$/i.test(String(userInfo.vacancyOpen || 'No').trim());
        const mysqlDriveData = usesMysqlStudentDrives()
            ? await mysqlStudentDriveService.getStudentDriveData({ email })
            : null;

        // Process Applied Jobs
        let appliedJobs = [];
        let stats = { applied: 0, interviews: 0, offers: 0, attended: 0, totalConducted: 0, onLeave: 0 };
        if (mysqlJobData) {
            appliedJobs = mysqlJobData.appliedJobs || [];
            for (const application of appliedJobs) {
                stats.applied += 1;
                const status = String(application.status || 'Applied').toLowerCase();
                if (status.includes('interview')) stats.interviews += 1;
                if (status.includes('offer') || status.includes('hired') || status.includes('placed')) stats.offers += 1;
            }
        } else for (let i = 1; i < appData.length; i++) {
            if (normalize(appData[i][3]) === email) {
                let status = appData[i][13] || "Applied";
                stats.applied++;
                if (status.toLowerCase().includes("interview")) stats.interviews++;
                if (status.toLowerCase().includes("offer") || status.toLowerCase().includes("hired") || status.toLowerCase().includes("placed")) stats.offers++;
                appliedJobs.push({
                    jobId: appData[i][9] || "N/A", company: appData[i][10] || "Unknown",
                    position: appData[i][11] || "Role details pending", status,
                    date: appData[i][0] || "Recently", remarks: appData[i][14] || "The placement team will share updates here."
                });
            }
        }

        // Process Events
        let events = mysqlDriveData?.events || [];
        for (let i = 1; !usesMysqlStudentDrives() && i < evData.length; i++) {
            const isPlacementDrive = /placement drive/i.test(getCol(evData[i], 3));
            if (isPlacementDrive) {
                if (!driveMatchesCourse(evData, evData[i], studentCourseAccess)) continue;
            } else if (!branchMatches(evData[i][2], actualBranch)) {
                continue;
            }
            const { canonicalId } = getEventDriveIds({ driveId: evData[i][9], eventId: evData[i][10] }, i + 1);
            events.push({ date: evData[i][0] || "TBA", branch: evData[i][2] || "", course: getEventCourse(evData, evData[i]), type: evData[i][3] || "GENERAL", title: evData[i][4] || "Event", description: evData[i][5] || "", time: evData[i][6] || "", location: evData[i][7] || "", posterLink: evData[i][8] || "", id: canonicalId });
        }

        // Process Drive RSVPs
        let driveRSVPs = mysqlDriveData?.driveRSVPs || [];
        for (let i = 1; !usesMysqlStudentDrives() && i < driveData.length; i++) {
            if (normalize(driveData[i][3]) === email) {
                driveRSVPs.push({ driveId: resolveEventId(driveData[i][0]), status: driveData[i][8] || "" });
            }
        }

        // Process Attendance and Schedule
        let attendanceHistory = [];
        let hasMarkedToday = false;
        let isScheduledToday = false;
        const onlineSessions = [];
        const now = new Date();
        const scheduleHeaders = schedData[0] || [];
        const onlineRows = await onlineAttendanceRows();
        const onlineHeaders = onlineRows[0] || [];
        const onlineRequestsBySession = new Map();
        for (let i = 1; i < onlineRows.length; i++) {
            const rowEmail = normalize(readArraySheetField(onlineRows[i], onlineHeaders, ['student email', 'email', 'mail id'], 4));
            const rowSession = readArraySheetField(onlineRows[i], onlineHeaders, ['session id', 'event id'], 1);
            if (rowEmail !== email || !rowSession) continue;
            const status = readArraySheetField(onlineRows[i], onlineHeaders, ['status', 'attendance status'], 10) || 'Pending';
            const request = {
                status,
                sessionDate: readArraySheetField(onlineRows[i], onlineHeaders, ['session date', 'date'], 3),
                markedAt: readArraySheetField(onlineRows[i], onlineHeaders, ['marked at', 'submitted at'], 9),
                notes: readArraySheetField(onlineRows[i], onlineHeaders, ['reviewer notes', 'notes'], 13),
            };
            onlineRequestsBySession.set(rowSession, request);
            if (/^(present|absent)$/i.test(status)) {
                const dateStr = request.sessionDate || request.markedAt;
                if (/^present$/i.test(status)) stats.attended++;
                attendanceHistory.push({ timestamp: request.markedAt, rating: 0, dateStr, status, mode: 'Online', notes: request.notes });
                if (isSameDay(dateStr, now)) hasMarkedToday = true;
            } else if (/pending|review/i.test(status)) {
                attendanceHistory.push({ timestamp: request.markedAt, rating: 0, dateStr: request.sessionDate || request.markedAt, status: 'Pending TPO Review', mode: 'Online', notes: request.notes });
            }
        }
        const pendingOnlineAttendanceCount = [...onlineRequestsBySession.values()].filter(request => /pending|review/i.test(request.status)).length;
        
        const upcomingTalentinoSessions = [];
        const calendarTalentinoSessions = [];
        for (let i = 1; i < schedData.length; i++) {
            const scheduleBranch = readArraySheetField(schedData[i], scheduleHeaders, ['conducted in', 'branch', 'sitting branch'], 2);
            if (branchMatches(scheduleBranch, actualBranch)) {
                const sessionDate = readArraySheetField(schedData[i], scheduleHeaders, ['date of talentino', 'date', 'session date'], 0);
                const sessionTime = readArraySheetField(schedData[i], scheduleHeaders, ['time', 'session time', 'time of the event'], -1);
                const attendanceMode = readArraySheetField(schedData[i], scheduleHeaders, ['attendance mode', 'session mode', 'delivery mode', 'mode'], -1).toLowerCase();
                const sessionStatus = readArraySheetField(schedData[i], scheduleHeaders, ['status', 'session status'], -1).toLowerCase();
                const sessionId = readArraySheetField(schedData[i], scheduleHeaders, ['session id', 'event id', 'event reference'], -1);
                const inactiveSession = /cancel|delete|reject|inactive|closed/.test(sessionStatus);
                const sessionTitle = readArraySheetField(schedData[i], scheduleHeaders, ['session title', 'title', 'topic'], -1) || 'Talentino Session';
                const rawSessionLocation = readArraySheetField(schedData[i], scheduleHeaders, ['session location', 'location', 'venue'], -1);
                const rawSessionDescription = readArraySheetField(schedData[i], scheduleHeaders, ['session description', 'description', 'notes'], -1);
                const markedMeetingLink = rawSessionDescription.match(/\[\[TALENTINO_MEETING_LINK\]\]\s*(https?:\/\/[^\s<>"']+)/i)?.[1]?.replace(/[),.;]+$/, '') || '';
                const explicitMeetingLink = readArraySheetField(schedData[i], scheduleHeaders, ['meeting link', 'session link', 'join link'], -1);
                const sessionMeetingLink = explicitMeetingLink || markedMeetingLink || (/^https?:\/\//i.test(rawSessionLocation) ? rawSessionLocation : '');
                const sessionLocation = sessionMeetingLink || rawSessionLocation;
                const sessionDescription = rawSessionDescription.replace(/\s*\[\[TALENTINO_MEETING_LINK\]\]\s*https?:\/\/[^\s<>"']+\s*/i, '\n').trim();
                if (!inactiveSession && parseDateKey(sessionDate)) {
                    calendarTalentinoSessions.push({
                        sessionId: sessionId || `TAL-${i}`,
                        title: sessionTitle,
                        date: sessionDate,
                        time: sessionTime,
                        mode: /online/.test(attendanceMode) ? 'Online' : 'Offline',
                        branch: scheduleBranch,
                        location: sessionLocation,
                        meetingLink: sessionMeetingLink,
                        description: sessionDescription,
                    });
                }
                if (!inactiveSession && parseDateKey(sessionDate) && isEventPast(sessionDate, sessionTime, now)) stats.totalConducted++;
                if (!inactiveSession && parseDateKey(sessionDate) && !isEventPast(sessionDate, sessionTime, now)) {
                    upcomingTalentinoSessions.push({
                        sessionId: sessionId || `TAL-${i}`,
                        title: sessionTitle,
                        date: sessionDate,
                        time: sessionTime,
                        mode: /online/.test(attendanceMode) ? 'Online' : 'Offline',
                        branch: scheduleBranch,
                        status: onlineRequestsBySession.get(sessionId)?.status || '',
                    });
                }
                if (isSameDay(sessionDate, now) && !/online/.test(attendanceMode)) isScheduledToday = true;
                if (isSameDay(sessionDate, now) && /online/.test(attendanceMode) && sessionId && !inactiveSession) {
                    onlineSessions.push({
                        sessionId,
                        title: sessionTitle === 'Talentino Session' ? 'Talentino Online Session' : sessionTitle,
                        date: sessionDate,
                        time: sessionTime,
                        location: sessionLocation,
                        meetingLink: sessionMeetingLink,
                        description: sessionDescription,
                        branch: scheduleBranch,
                        status: onlineRequestsBySession.get(sessionId)?.status || '',
                    });
                }
            }
        }
        
        const attendanceHeaders = attData[0] || [];
        for (let i = 1; i < attData.length; i++) {
            const row = attData[i];
            const remarks = readArraySheetField(row, attendanceHeaders, ['Remarks', 'Notes'], 13);
            const emailInRemarks = String(remarks || '').match(/student email:\s*([^\s·]+)/i)?.[1] || '';
            const recordEmail = normalize(readArraySheetField(row, attendanceHeaders, ['Student Email', 'Email', 'Mail ID'], -1) || emailInRemarks);
            const recordRoll = normalizeRoll(readArraySheetField(row, attendanceHeaders, ['Student ID', 'Student Id', 'StudentID', 'Roll Number', 'Roll No', 'IPCS Roll Number'], -1));
            const recordName = readArraySheetField(row, attendanceHeaders, ['Student Name', 'Name'], 2);
            const recordBranch = readArraySheetField(row, attendanceHeaders, ['Branch', 'Sitting Branch'], 3);
            const identityMatch = matchAttendanceStudent({
                sourceStudentId: recordRoll,
                studentName: recordName,
                branchName: recordBranch,
            }, attendanceIdentityIndex);
            const matchedStudentEmail = normalize(identityMatch.student?.normalized_email || identityMatch.student?.email || identityMatch.student?.personal_email);
            const linkedToStudent = recordEmail === email
                || (identityMatch.student && matchedStudentEmail === email);
            if (!linkedToStudent) continue;

            const status = readArraySheetField(row, attendanceHeaders, ['Attendance Status', 'Status'], -1);
            if (/absent|pending|review|reject|cancel/i.test(status)) continue;
            const timestamp = readArraySheetField(row, attendanceHeaders, ['Timestamp', 'Marked At', 'Submitted At', 'Created At'], 0);
            const recDate = readArraySheetField(row, attendanceHeaders, ['Date', 'Attendance Date', 'Session Date'], 8);
            const ratingText = readArraySheetField(row, attendanceHeaders, ['Rating', 'Session Rating'], 6);
            stats.attended++;
            const numRating = parseInt(String(ratingText || '0').charAt(0), 10) || 0;
            attendanceHistory.push({ timestamp, rating: numRating, dateStr: recDate, status: status || 'Present', mode: 'Offline' });
            if (isSameDay(recDate || timestamp, now)) hasMarkedToday = true;
        }
        attendanceHistory.reverse();
        stats.onLeave = Math.max(0, stats.totalConducted - stats.attended - pendingOnlineAttendanceCount);

        // Process Job Vacancies
        let vacancies = mysqlJobData?.vacancies || [];
        const newsletterColumns = getNewsletterColumns(nlData[0] || []);

        for (let i = 1; !mysqlJobData && vacancyAccess && i < nlData.length; i++) {
            const status = normalize(getNewsletterCell(nlData[i], newsletterColumns, 'status', 'yes') || 'yes');
            if (status.includes("no") || status.includes("closed") || status === "false") continue;
            const rowCourse = getNewsletterCell(nlData[i], newsletterColumns, 'course', 'All') || 'All';
            if (!courseMatchesAccess(rowCourse, studentCourseAccess, { allowAll: true })) continue;
            
            // Do not turn blank / partially filled NewsLetter rows into fake
            // openings by filling both fields with display defaults below.
            const company = getNewsletterCell(nlData[i], newsletterColumns, 'company');
            const position = getNewsletterCell(nlData[i], newsletterColumns, 'position');
            if (!company || !position) continue;

            const logoValue = getNewsletterCell(nlData[i], newsletterColumns, 'companyLogo');
            vacancies.push({
                date: getNewsletterCell(nlData[i], newsletterColumns, 'date'), company,
                companyLogo: logoValue, position,
                state: getNewsletterCell(nlData[i], newsletterColumns, 'state', 'OTHER STATES') || 'OTHER STATES',
                location: getNewsletterCell(nlData[i], newsletterColumns, 'location', 'Multiple Locations') || 'Multiple Locations',
                modeOfWork: getNewsletterCell(nlData[i], newsletterColumns, 'modeOfWork', 'On-site') || 'On-site',
                openings: getNewsletterCell(nlData[i], newsletterColumns, 'openings', '01-02') || '01-02',
                qualification: getNewsletterCell(nlData[i], newsletterColumns, 'qualification', 'Degree') || 'Degree',
                description: getNewsletterCell(nlData[i], newsletterColumns, 'description'),
                experience: getNewsletterCell(nlData[i], newsletterColumns, 'experience', 'Fresher') || 'Fresher',
                salary: getNewsletterCell(nlData[i], newsletterColumns, 'salary', 'Market Standard') || 'Market Standard',
                interviewDate: getNewsletterCell(nlData[i], newsletterColumns, 'interviewDate', 'Will inform once scheduled') || 'Will inform once scheduled',
                lastDate: getNewsletterCell(nlData[i], newsletterColumns, 'lastDate', 'Open') || 'Open',
                course: getNewsletterCell(nlData[i], newsletterColumns, 'course', 'All') || 'All',
                newsletterId: getNewsletterJobId(nlData[i], newsletterColumns, i),
            });
        }

        // Process TPO Info
        let tpoInfo = { name: "Placement Officer", email: "placement@ipcsglobal.com", phone: "N/A", sittingBranch: "N/A", assignedBranches: "N/A", profilePhoto: "" };
        for (let k = 1; k < contactData.length; k++) {
            const assignedRegion = contactData[k][4] || "";
            if (branchMatches(assignedRegion, actualBranch)) {
                tpoInfo = { name: contactData[k][0] || "Placement Officer", phone: contactData[k][1] || "N/A", email: contactData[k][2] || "placement@ipcsglobal.com", sittingBranch: contactData[k][3] || "N/A", assignedBranches: assignedRegion, profilePhoto: contactData[k][6] || "" };
                break;
            }
        }

        const calendarEventIds = new Set(events.map((event) => String(event.id || '')));
        const calendarEventKeys = new Set(events.map((event) => [
            String(event.date || '').trim(), normalize(event.branch), normalize(event.title),
        ].join('\u001f')));
        for (const session of calendarTalentinoSessions) {
            const id = `TAL-${session.sessionId}`;
            const key = [String(session.date || '').trim(), normalize(session.branch), normalize(session.title)].join('\u001f');
            if (calendarEventIds.has(id) || calendarEventKeys.has(key)) continue;
            events.push({
                id, date: session.date, time: session.time, branch: session.branch,
                type: 'Training Session', title: session.title,
                description: session.description || '',
                location: session.location || (session.mode === 'Online' ? 'Online' : ''),
                attendanceMode: session.mode,
            });
            calendarEventIds.add(id);
            calendarEventKeys.add(key);
        }

        return res.status(200).json({ success: true, userInfo, stats, appliedJobs, events, attendanceHistory, isScheduledToday, hasMarkedToday, onlineSessions, upcomingTalentinoSessions, pendingOnlineAttendanceCount, vacancies, vacancyAccess, tpoInfo, driveRSVPs });
    } catch (error) { 
        return res.status(500).json({ success: false, message: "Server Error fetching dashboard." }); 
    }
};

// Targeted short-poll endpoint for new placement-drive reminders.
const getDriveAlerts = async (req, res) => {
    if (usesMysqlStudentDrives()) {
        try {
            const email = normalize(req.user?.email);
            if (!email) return res.status(401).json({ success: false, message: 'Please sign in again.' });
            const result = await mysqlStudentDriveService.getDriveAlerts({ email });
            return res.status(200).json({ success: true, ...result, source: 'mysql' });
        } catch (error) {
            if (error instanceof mysqlStudentDriveService.StudentDriveError) {
                return res.status(error.status).json({ success: false, code: error.code, message: error.message });
            }
            console.error('MySQL drive reminder poll failed:', error.message);
            return res.status(503).json({ success: false, message: 'Drive reminders are temporarily unavailable.' });
        }
    }
    try {
        const email = normalize(req.user?.email);
        if (!email) return res.status(401).json({ success: false, message: 'Please sign in again.' });
        const student = await findStudent(email);
        if (!student) return res.status(404).json({ success: false, message: 'Student profile was not found.' });
        const archivedReads = usesMysqlStudentDashboardReads();
        const [eventRows, responseRows] = await Promise.all([
            archivedReads
                ? mysqlLearningSourceService.getArchivedTabRows('shared_placement', 'Event')
                : DatabaseService.getSheetData('Event!A:U', 10),
            archivedReads
                ? mysqlLearningSourceService.getArchivedTabRows('shared_placement', 'Drive_Registration')
                : DatabaseService.getSheetData('Drive_Registration!A:J', 10),
        ]);
        const studentCourseAccess = await getStudentCourseAccess(student.course);
        const resolveEventId = buildEventIdResolver(eventRows);
        const drives = [];
        for (let index = 1; index < eventRows.length; index++) {
            const row = eventRows[index];
            const type = getCol(row, 3).toLowerCase();
            const date = parseDateKey(getCol(row, 0));
            if (!type.includes('placement drive') || !date || isEventPast(getCol(row, 0), getCol(row, 6)) || !driveMatchesCourse(eventRows, row, studentCourseAccess)) continue;
            drives.push({
                date: row[0] || 'TBA', branch: row[2] || 'All', type: row[3] || 'PLACEMENT DRIVE',
                title: row[4] || 'Placement Drive', description: row[5] || '', time: row[6] || '',
                location: row[7] || '', posterLink: row[8] || '', id: getEventDriveIds({ driveId: row[9], eventId: row[10] }, index + 1).canonicalId,
            });
        }
        const driveRSVPs = responseRows.slice(1)
            .filter((row) => normalize(row[3]) === email)
            .map((row) => ({ driveId: resolveEventId(row[0]), status: row[8] || '' }));
        return res.status(200).json({ success: true, drives, driveRSVPs });
    } catch (error) {
        console.error('Drive reminder poll failed:', error.message);
        return res.status(503).json({ success: false, message: 'Drive reminders are temporarily unavailable.' });
    }
};

const getVacancyData = async (req, res) => {
    if (isMysqlFeatureEnabled('MYSQL_JOB_APPLICATIONS_ENABLED') || usesMysqlStudentDashboardReads()) {
        try {
            const data = await MySqlApplicationService.getVacancyData({ email: req.user?.email });
            return res.status(200).json({ success: true, ...data, source: 'mysql' });
        } catch (error) {
            if (error instanceof MySqlApplicationService.ApplicationError) {
                return res.status(error.status).json({ success: false, code: error.code, message: error.message });
            }
            console.error('MySQL vacancy read failed:', error.message);
            return res.status(500).json({ success: false, message: 'Job openings could not be loaded from the database.' });
        }
    }
    return getDashboardData(req, res);
};

// Return the latest Android and Windows installers from the shared app folder.
const getAppDownloads = async (req, res) => {
    try {
        const folderId = String(process.env.APP_DOWNLOADS_DRIVE_FOLDER_ID || '12xh3OO3wZ1TDZcIg6kbmo1kmJKugi4yV').trim();
        if (!folderId) return res.status(503).json({ success: false, message: 'App downloads are not configured.' });

        const { google } = require('googleapis');
        const auth = await connectGoogleDrive();
        const drive = google.drive({ version: 'v3', auth });
        const response = await DatabaseService.withRetry(() => drive.files.list({
            q: `'${folderId.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' in parents and trashed = false`,
            pageSize: 100,
            orderBy: 'modifiedTime desc',
            fields: 'files(id,name,mimeType,modifiedTime,size,version,md5Checksum)',
            supportsAllDrives: true,
            includeItemsFromAllDrives: true,
        }));
        const files = response.data.files || [];
        const latestByType = {};
        for (const file of files) {
            const name = String(file.name || '').trim();
            const extension = name.toLowerCase().match(/\.(apk|exe)$/)?.[1];
            if (!extension || latestByType[extension]) continue;
            const releaseVersion = name.match(/(?:^|[^0-9])v?(\d+\.\d+(?:\.\d+){0,2}(?:[-+][0-9a-z.-]+)?)(?=[^0-9]|$)/i)?.[1];
            latestByType[extension] = {
                id: file.id,
                name,
                driveVersion: file.version || '1',
                versionLabel: `Version ${releaseVersion || file.version || '1'}`,
                versionKey: [file.id, file.version || '', file.md5Checksum || '', file.modifiedTime || ''].join(':'),
                modifiedTime: file.modifiedTime || null,
                size: Number(file.size) || null,
            };
        }
        return res.status(200).json({ success: true, downloads: { apk: latestByType.apk || null, exe: latestByType.exe || null } });
    } catch (error) {
        console.error('App download lookup failed:', error.message);
        return res.status(503).json({ success: false, message: 'The latest app downloads could not be loaded from Google Drive.' });
    }
};

// Create a short-lived, download-only URL for the newest installer in the shared Drive folder.
const createAppDownloadLink = async (req, res) => {
    try {
        const type = String(req.params.type || '').toLowerCase();
        if (!['apk', 'exe'].includes(type)) return res.status(400).json({ success: false, message: 'Choose an APK or Windows installer.' });
        if (!process.env.JWT_SECRET) return res.status(503).json({ success: false, message: 'Downloads are temporarily unavailable.' });

        const folderId = String(process.env.APP_DOWNLOADS_DRIVE_FOLDER_ID || '12xh3OO3wZ1TDZcIg6kbmo1kmJKugi4yV').trim();
        if (!folderId) return res.status(503).json({ success: false, message: 'App downloads are not configured.' });
        const { google } = require('googleapis');
        const auth = await connectGoogleDrive();
        const drive = google.drive({ version: 'v3', auth });
        const response = await DatabaseService.withRetry(() => drive.files.list({
            q: `'${folderId.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' in parents and trashed = false`,
            pageSize: 100,
            orderBy: 'modifiedTime desc',
            fields: 'files(id,name,modifiedTime,size,version,md5Checksum)',
            supportsAllDrives: true,
            includeItemsFromAllDrives: true,
        }));
        const file = (response.data.files || []).find((entry) => String(entry.name || '').trim().toLowerCase().endsWith(`.${type}`));
        if (!file) return res.status(404).json({ success: false, message: `No ${type.toUpperCase()} installer is currently available.` });

        const name = String(file.name || `Talenzo.${type}`).trim();
        const versionKey = [file.id, file.version || '', file.md5Checksum || '', file.modifiedTime || ''].join(':');
        const releaseVersion = name.match(/(?:^|[^0-9])v?(\d+\.\d+(?:\.\d+){0,2}(?:[-+][0-9a-z.-]+)?)(?=[^0-9]|$)/i)?.[1];
        const token = jwt.sign({ purpose: 'app-installer-download', fileId: file.id, fileName: name, appType: type }, process.env.JWT_SECRET, { expiresIn: '2m' });
        return res.status(200).json({
            success: true,
            downloadPath: `/api/dashboard/app-downloads/file?token=${encodeURIComponent(token)}`,
            versionKey,
            versionLabel: `Version ${releaseVersion || file.version || '1'}`,
            fileName: name,
        });
    } catch (error) {
        console.error('App download link creation failed:', error.message);
        return res.status(503).json({ success: false, message: 'The download could not be prepared. Please try again.' });
    }
};

// Stream a scoped, short-lived installer URL to the browser as a file download.
const streamAppDownload = async (req, res) => {
    try {
        const secret = process.env.JWT_SECRET;
        const token = String(req.query.token || '');
        if (!secret || !token) return res.status(401).json({ success: false, message: 'This download link is invalid or has expired.' });
        let claims;
        try { claims = jwt.verify(token, secret); } catch {
            return res.status(401).json({ success: false, message: 'This download link is invalid or has expired.' });
        }
        if (claims.purpose !== 'app-installer-download' || !claims.fileId || !['apk', 'exe'].includes(claims.appType)) {
            return res.status(401).json({ success: false, message: 'This download link is invalid or has expired.' });
        }

        const { google } = require('googleapis');
        const auth = await connectGoogleDrive();
        const drive = google.drive({ version: 'v3', auth });
        const response = await drive.files.get({ fileId: claims.fileId, alt: 'media', supportsAllDrives: true }, { responseType: 'stream' });
        const filename = String(claims.fileName || `Talenzo.${claims.appType}`).replace(/[\\/\r\n\u0000-\u001f\u007f]/g, '_').replace(/[";]/g, '').trim() || `Talenzo.${claims.appType}`;
        const fallbackFilename = filename.replace(/[^\x20-\x7e]/g, '_');
        const encodedFilename = encodeURIComponent(filename).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
        res.set({
            'Content-Type': 'application/octet-stream',
            'Content-Disposition': `attachment; filename="${fallbackFilename}"; filename*=UTF-8''${encodedFilename}`,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
        });
        const length = response.headers?.['content-length'];
        if (length) res.set('Content-Length', length);
        await pipeline(response.data, res);
    } catch (error) {
        console.error('App installer stream failed:', error.message);
        if (!res.headersSent) return res.status(502).json({ success: false, message: 'The installer could not be downloaded from Google Drive.' });
        res.destroy(error);
    }
};

// 2. MARK ATTENDANCE
// 2. MARK ATTENDANCE
const markAttendance = async (req, res) => {
    try {
        const email = normalize(req.user?.email);
        if (!email) return res.status(401).json({ success: false, message: 'Please sign in again.' });
        const mysqlAttendance = usesMysqlStudentAttendance();
        const student = await findStudent(email);
        if (!student) return res.status(404).json({ success: false, message: 'Student profile was not found.' });
        const { rating, feedback, userLat, userLng, sessionId: requestedSessionId } = req.body;
        if (requestedSessionId) {
            const scheduleRows = await DatabaseService.getSheetData('Talentino_Schedule!A:Z', undefined, 0);
            const headers = scheduleRows[0] || [];
            const session = scheduleRows.slice(1).find(row =>
                readArraySheetField(row, headers, ['session id', 'event id', 'event reference'], -1) === String(requestedSessionId).trim()
            );
            if (!session) return res.status(404).json({ success: false, message: 'That online Talentino session could not be found.' });
            const branch = readArraySheetField(session, headers, ['conducted in', 'branch', 'sitting branch'], 2);
            const sessionDate = readArraySheetField(session, headers, ['date of talentino', 'date', 'session date'], 0);
            const mode = readArraySheetField(session, headers, ['attendance mode', 'session mode', 'delivery mode', 'mode'], -1).toLowerCase();
            const status = readArraySheetField(session, headers, ['status', 'session status'], -1).toLowerCase();
            if (!/online/.test(mode)) return res.status(400).json({ success: false, message: 'This session does not accept online attendance.' });
            if (!branchMatches(branch, student.branch)) return res.status(403).json({ success: false, message: 'This session is not assigned to your branch.' });
            if (!isSameDay(sessionDate, new Date())) return res.status(400).json({ success: false, message: 'Online attendance can only be submitted on the scheduled session date.' });
            if (/cancel|delete|reject/.test(status)) return res.status(400).json({ success: false, message: 'This Talentino session is no longer active.' });

            await DatabaseService.ensureWorksheetWithHeaders(TALENTINO_ONLINE_ATTENDANCE_SHEET, TALENTINO_ONLINE_ATTENDANCE_HEADERS);
            const existingRows = await DatabaseService.getSheetData(`${TALENTINO_ONLINE_ATTENDANCE_SHEET}!A:N`, undefined, 0);
            const existingHeaders = existingRows[0] || [];
            const duplicate = existingRows.slice(1).some(row =>
                normalize(readArraySheetField(row, existingHeaders, ['student email', 'email', 'mail id'], 4)) === email
                && readArraySheetField(row, existingHeaders, ['session id', 'event id'], 1) === String(requestedSessionId).trim()
            );
            if (duplicate) return res.status(409).json({ success: false, message: 'Your attendance for this session is already submitted or reviewed.' });

            const markedAt = formatDateTimeIndia(new Date());
            const attendanceRequestId = `TLO-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
            const sessionTitle = readArraySheetField(session, headers, ['session title', 'title', 'topic'], -1) || 'Talentino Online Session';
            await DatabaseService.appendRowRaw(`${TALENTINO_ONLINE_ATTENDANCE_SHEET}!A:N`, [
                attendanceRequestId, String(requestedSessionId).trim(), sessionTitle, sessionDate,
                email, student.name, student.rollNo || '', student.branch, student.course, markedAt,
                'Pending', '', '', '',
            ]);
            return res.status(200).json({ success: true, pendingApproval: true, message: 'Attendance submitted. Your TPO must review it before it is added to your attendance record.' });
        }
        const latitude = Number(userLat);
        const longitude = Number(userLng);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return res.status(400).json({ success: false, message: 'GPS required. Please enable Location Services.' });

        const now = new Date();
        const timestamp = formatDateTimeIndia(now);
        const dateOnly = formatDateIndia(now);

        // Basic Time Checks (9:30 AM to 7:00 PM)
        const [currentHour, currentMinute] = formatTimeIndia(now).split(':').map(Number);
        const currentTimeMins = currentHour * 60 + currentMinute;
        const isTimeValid = (currentTimeMins >= (9 * 60 + 30) && currentTimeMins <= (19 * 60));

        let isScheduledToday = false;
        let scheduledSession = null;
        const schedData = mysqlAttendance
            ? await mysqlLearningSourceService.getArchivedTabRows('shared_learning', 'Talentino_Schedule')
            : await DatabaseService.getSheetData("Talentino_Schedule!A:Z");
        for (let i = 1; i < schedData.length; i++) {
            const scheduleHeaders = schedData[0] || [];
            const branch = readArraySheetField(schedData[i], scheduleHeaders, ['conducted in', 'branch', 'sitting branch'], 2);
            const mode = readArraySheetField(schedData[i], scheduleHeaders, ['attendance mode', 'session mode', 'delivery mode', 'mode'], -1).toLowerCase();
            const sessionDate = readArraySheetField(schedData[i], scheduleHeaders, ['date of talentino', 'date', 'session date'], 0);
            if (!/online/.test(mode) && branchMatches(branch, student.branch) && isSameDay(sessionDate, now)) {
                isScheduledToday = true;
                scheduledSession = schedData[i];
                break;
            }
        }

        let isWithinGeofence = false, calculatedDistance = 999999;
        const branchesData = mysqlAttendance
            ? (await mysqlLearningSourceService.getArchivedTabRows('shared_operations', 'Branches')).map(row => row.slice(1, 5))
            : await DatabaseService.getSheetData("Branches!B:E");
        let targetCampus = null;
        for (let i = 1; i < branchesData.length; i++) {
            if (normalize(branchesData[i][1]) !== normalize(student.branch)) continue;
            const lat = Number(branchesData[i][2]);
            const lng = Number(branchesData[i][3]);
            if (Number.isFinite(lat) && Number.isFinite(lng)) targetCampus = { lat, lng };
            break;
        }
        if (!targetCampus) return res.status(400).json({ success: false, message: `Coordinates for ${student.branch} are not configured in the database. Please contact Admin.` });
        calculatedDistance = calculateDistanceInMeters(latitude, longitude, targetCampus.lat, targetCampus.lng);
        isWithinGeofence = calculatedDistance <= 1000;

        let alreadyMarked = false;
        const attData = mysqlAttendance
            ? await mysqlStudentAttendanceService.getAttendanceRows()
            : await DatabaseService.getSheetData("Talentino_Attendance!A:N");
        const attendanceHeaders = attData[0] || [];
        for (let i = 1; i < attData.length; i++) {
            const row = attData[i];
            const remarks = readArraySheetField(row, attendanceHeaders, ['remarks', 'notes'], 13);
            const emailInRemarks = String(remarks || '').match(/student email:\s*([^\s·]+)/i)?.[1] || '';
            const recordedEmail = normalize(readArraySheetField(row, attendanceHeaders, ['student email', 'email', 'mail id'], -1) || emailInRemarks);
            const recordedStudentId = normalizeRoll(readArraySheetField(row, attendanceHeaders, ['student id', 'roll number', 'roll no', 'roll'], 3));
            const recordedName = normalize(readArraySheetField(row, attendanceHeaders, ['student name', 'name'], 2));
            const recordedBranch = normalize(readArraySheetField(row, attendanceHeaders, ['branch', 'sitting branch'], 7));
            const recordedDate = readArraySheetField(row, attendanceHeaders, ['date', 'attendance date'], 8);
            const recordedTimestamp = readArraySheetField(row, attendanceHeaders, ['timestamp', 'date time', 'datetime'], 0);
            const studentRoll = normalizeRoll(student.rollNo || '');
            const sameStudent = recordedEmail === email
                || (studentRoll && recordedStudentId === studentRoll)
                || (recordedName && recordedName === normalize(student.name)
                    && recordedBranch && recordedBranch === normalize(student.branch));
            if (sameStudent && (isSameDay(recordedDate, now) || isSameDay(recordedTimestamp, now))) {
                alreadyMarked = true;
                break;
            }
        }

        if (alreadyMarked) return res.status(400).json({ success: false, message: `Attendance Already Marked for today (${dateOnly}).` });
        if (!isScheduledToday) return res.status(400).json({ success: false, message: "No active session scheduled today." });
        if (!isTimeValid) return res.status(400).json({ success: false, message: "Attendance allowed only between 9:30 AM and 7:00 PM." });
        if (!isWithinGeofence) return res.status(400).json({ success: false, message: `Must be within 1000m of campus. (You are ${Math.round(calculatedDistance)}m away).` }); 
        const safeRating = Math.min(5, Math.max(1, Math.round(Number(rating) || 0)));
        if (!safeRating) return res.status(400).json({ success: false, message: 'Select a session rating before submitting.' });
        if (mysqlAttendance) {
            await mysqlStudentAttendanceService.saveAttendance({
                email, latitude, longitude, rating: safeRating, feedback,
                attendanceDate: dateKeyInIndia(now), attendanceDateRaw: dateOnly,
                timestamp, requestId: req.portalAuditRequestId,
            });
        } else if (usesSheetTables()) {
            // The imported MySQL Talentino_Attendance table uses the current
            // attendance schema (Attendance ID / Session ID / Student ID),
            // not the retired ten-column Google Form layout. Writing the old
            // positional row here returned success but put values under the
            // wrong fields, so the TPO portal could not recognize the record.
            const attendanceId = `TAL-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
            const sessionId = readArraySheetField(scheduledSession, schedData[0] || [], ['session id', 'event id', 'event reference'], -1);
            const safeFeedback = String(feedback || '').trim().slice(0, 900);
            const remarks = [`Student Portal GPS check-in`, `Student email: ${email}`, `Rating: ${safeRating}/5`, safeFeedback].filter(Boolean).join(' · ');
            await DatabaseService.appendRowRaw("Talentino_Attendance!A:N", [
                attendanceId, sessionId, '', student.rollNo || email, student.name,
                student.course || '', student.qualification || '', student.branch || '', dateOnly,
                'Present', 'Student Portal GPS', 'Yes', 'Student Portal', remarks,
            ]);
        } else {
            await DatabaseService.appendRowRaw("Talentino_Attendance!A:J", [timestamp, email, student.name, student.branch, student.course, `${latitude},${longitude}`, `${safeRating} / 5 Stars`, String(feedback || '').slice(0, 1000) || "None", dateOnly, "None"]);
        }

        return res.status(200).json({ success: true, message: "Attendance marked successfully!" });
    } catch (error) { 
        console.error("Attendance Error:", error.message);
        return res.status(500).json({ success: false, message: "Failed to submit attendance." }); 
    }
};

// 3. APPLY FOR JOB
const applyForJob = async (req, res) => {
    // If a student is seeing MySQL vacancies, keep the application write on
    // MySQL too. Mixing the database vacancy feed with a Sheets-only apply
    // route makes valid openings look unavailable and drops the application.
    if (isMysqlFeatureEnabled('MYSQL_JOB_APPLICATIONS_ENABLED') || usesMysqlStudentDashboardReads()) {
        try {
            const result = await MySqlApplicationService.applyForOpening({
                email: req.user?.email,
                jobId: req.body?.jobId,
            });
            return res.status(200).json({
                success: true,
                message: 'Applied successfully!',
                applicationId: result.applicationId,
            });
        } catch (error) {
            if (error instanceof MySqlApplicationService.ApplicationError) {
                return res.status(error.status).json({ success: false, code: error.code, message: error.message });
            }
            console.error('MySQL job application save failed:', error.message);
            return res.status(500).json({
                success: false,
                code: 'APPLICATION_SAVE_FAILED',
                message: 'Your application could not be saved. Please try again, or contact your Placement Officer if the problem continues.',
            });
        }
    }
    try {
        const email = normalize(req.user?.email);
        if (!email) return res.status(401).json({ success: false, message: 'Please sign in again.' });
        const student = await findStudent(email);
        if (!student) return res.status(404).json({ success: false, message: 'Student profile was not found.' });
        if (!/^(yes|true|1)$/i.test(student.vacancyOpen)) return res.status(403).json({ success: false, code: 'VACANCY_ACCESS_RESTRICTED', message: 'Your access to job openings is currently restricted.' });
        const { jobId } = req.body;
        if (!jobId) return res.status(400).json({ success: false, message: 'Select a valid job opening.' });
        const timestamp = formatDateTimeIndia();

        const checkData = await DatabaseService.getSheetData("Opening_Applied!A:J");
        for (let i = 1; i < checkData.length; i++) {
            if (normalize(getCol(checkData[i], 3)) === email && getCol(checkData[i], 9, "").trim() === String(jobId).trim()) {
                return res.status(400).json({ success: false, message: "You have already applied for this job opening." });
            }
        }

        const nlData = await DatabaseService.getSheetData("NewsLetter!A:X", undefined, 0);
        const newsletterColumns = getNewsletterColumns(nlData[0] || []);
        let opening = null;
        for (let i = 1; i < nlData.length; i++) {
            const currentId = getNewsletterJobId(nlData[i], newsletterColumns, i);
            if (currentId === String(jobId).trim()) {
                opening = nlData[i];
                break;
            }
        }
        if (!opening) return res.status(404).json({ success: false, message: 'This job opening is no longer available.' });
        if (requiresPriorExperience(getNewsletterCell(opening, newsletterColumns, 'experience')) && /fresher|no experience|entry.level/i.test(student.fresherStatus)) {
            return res.status(403).json({ success: false, code: 'EXPERIENCE_REQUIRED', message: 'This opening requires prior experience. Your profile is marked as a fresher, so applications are disabled.' });
        }
        const openingStatus = normalize(getNewsletterCell(opening, newsletterColumns, 'status', 'yes') || 'yes');
        if (openingStatus.includes('no') || openingStatus.includes('closed') || openingStatus === 'false') return res.status(400).json({ success: false, message: 'This job opening has closed.' });
        const applyBy = parseDateKey(getNewsletterCell(opening, newsletterColumns, 'lastDate'));
        if (applyBy && applyBy < dateKeyInIndia(new Date())) return res.status(400).json({ success: false, message: 'This job opening has expired.' });
        const openingCourse = getNewsletterCell(opening, newsletterColumns, 'course', 'All') || 'All';
        const studentCourseAccess = await getStudentCourseAccess(student.course);
        if (!courseMatchesAccess(openingCourse, studentCourseAccess, { allowAll: true })) {
            return res.status(403).json({ success: false, code: 'COURSE_MISMATCH', message: 'This opening is not matched to your course.' });
        }
        const position = getNewsletterCell(opening, newsletterColumns, 'position', 'N/A');
        const companyName = getNewsletterCell(opening, newsletterColumns, 'company', 'Placement Partner');
        const placementOfficer = getNewsletterCell(opening, newsletterColumns, 'placementOfficer', 'TPO Auto-Assigned');
        if (!student.resume || student.resume === 'N/A') return res.status(400).json({ success: false, message: 'Upload your resume before applying.' });

        await DatabaseService.appendRowRaw("Opening_Applied!A:N", [timestamp, student.name, student.phone, student.email, student.rollNo, student.course, student.branch, student.qualification || "N/A", student.resume, jobId, companyName, position, placementOfficer, "Applied"]);
        let placementLogSaved = true;
        try {
            await DatabaseService.appendRowRaw("TPO_Log!A:V", [ timestamp, student.name, student.phone, student.email, student.rollNo, student.course, student.branch, student.qualification || "N/A", student.resume, jobId, companyName, position, placementOfficer, "Applied", "", "", "", "", "", "", "", "" ]);
        } catch (logError) {
            // Opening_Applied is the record that confirms the student's
            // application. A failure to mirror it to the placement timeline
            // must not make the student believe the application was rejected
            // and submit it again.
            placementLogSaved = false;
            console.error("Application saved but TPO log append failed:", logError.message);
        }

        return res.status(200).json({
            success: true,
            message: placementLogSaved ? "Applied successfully!" : "Application received. Placement tracking will update shortly.",
            trackingPending: !placementLogSaved,
        });
    } catch (error) { 
        console.error("Job application save failed:", error.message);
        return res.status(500).json({ success: false, message: "Your application could not be saved. Please try again, or contact your Placement Officer if the problem continues." }); 
    }
};

// 4. UPDATE PROFILE (Uses ConnectSheet directly for Batch Updates)
const updateProfile = async (req, res) => {
    if (usesSheetTables()) {
        const email = normalize(req.user?.email);
        if (!email) return res.status(401).json({ success: false, message: 'Please sign in again.' });
        const { age, gender, studyStatus, completedDate, stream, homeTown, fresherStatus, qualification, linkedin, instagram, placementReq, parentName, parentContact } = req.body || {};
        const numericAge = Number(age);
        const savedAge = age && Number.isFinite(numericAge) ? String(numericAge) : 'N/A';
        try {
            await mysqlStudentSheetProfileService.updateProfile({
                email,
                values: {
                    homeTown, qualification, stream, fresherStatus, linkedin, instagram, placementReq,
                    parentName, parentContact, studyStatus: studyStatus || 'Currently Studying',
                    completedDate: formatDateInputIndia(completedDate) || 'N/A', age: savedAge, gender,
                },
            });
            DatabaseService.flushCache();
            const rows = await DatabaseService.getSheetData('Data!A:AG', undefined, 0);
            const row = [...rows].reverse().find((item) => normalize(item[3]) === email);
            if (!row) throw new Error('The saved profile could not be reloaded from MySQL.');
            return res.status(200).json({ success: true, message: 'Profile updated successfully!', user: {
                name: getCol(row, 1, 'Student'), phone: getCol(row, 2, 'N/A'), email: getCol(row, 3), rollNo: getCol(row, 5, 'N/A'),
                course: getCol(row, 7, 'N/A'), branch: getCol(row, 8, 'N/A'), photo: getCol(row, 9), homeTown: getCol(row, 10, 'N/A'),
                qualification: getCol(row, 11, 'N/A'), stream: getCol(row, 12, 'N/A'), fresherStatus: getCol(row, 13, 'N/A'),
                linkedin: getCol(row, 14, 'N/A'), instagram: getCol(row, 15, 'N/A'), placementReq: getCol(row, 16, 'N/A'),
                parentName: getCol(row, 22, 'N/A'), parentContact: getCol(row, 23, 'N/A'), studyStatus: getCol(row, 24, 'Currently Studying'),
                completedDate: getCol(row, 25, 'N/A'), age: getCol(row, 26, 'N/A'), gender: getCol(row, 27, 'N/A'),
                certificate: getCol(row, 28, 'N/A'), vacancyOpen: getCol(row, 29, 'No'), resume: getCol(row, 21, 'N/A'),
            }});
        } catch (error) {
            console.error('MySQL sheet student profile update failed:', error.message);
            return res.status(error.status || 503).json({ success: false, code: error.code || 'STUDENT_PROFILE_UPDATE_FAILED', message: error.status ? error.message : 'Failed to save your profile to MySQL. Please try again.' });
        }
    }
    if (usesMysqlStudentProfile()) {
        const email = normalize(req.user?.email);
        if (!email) return res.status(401).json({ success: false, message: 'Please sign in again.' });
        const { age, gender, studyStatus, completedDate, stream, homeTown, fresherStatus, qualification, linkedin, instagram, placementReq, parentName, parentContact } = req.body || {};
        const numericAge = Number(age);
        const savedAge = age && Number.isFinite(numericAge) ? String(numericAge) : 'N/A';
        try {
            const result = await mysqlStudentProfileService.updateProfile({
                email,
                requestId: req.portalAuditRequestId,
                values: {
                    homeTown, qualification, stream, fresherStatus, linkedin, instagram, placementReq,
                    parentName, parentContact, studyStatus: studyStatus || 'Currently Studying',
                    completedDate: formatDateInputIndia(completedDate) || 'N/A', age: savedAge, gender,
                },
            });
            return res.status(200).json({ success: true, message: 'Profile updated successfully!', user: result.user });
        } catch (error) {
            console.error('MySQL student profile update failed:', error.message);
            return res.status(error.status || 503).json({
                success: false,
                code: error.code || 'STUDENT_PROFILE_UPDATE_FAILED',
                message: error.status ? error.message : 'Failed to update profile. Please try again.',
            });
        }
    }
    try {
        const email = normalize(req.user?.email);
        if (!email) return res.status(401).json({ success: false, message: 'Please sign in again.' });
        const { age, gender, studyStatus, completedDate, stream, homeTown, fresherStatus, qualification, linkedin, instagram, placementReq, parentName, parentContact } = req.body;
        const numericAge = Number(age);
        const savedAge = age && Number.isFinite(numericAge) ? numericAge : "N/A";
        
        const rows = await DatabaseService.getSheetData("Data!A:AF");
        let targetRowIndex = -1;
        
        for (let i = rows.length - 1; i >= 1; i--) {
            if (getCol(rows[i], 3, "").toLowerCase() === email.toLowerCase()) { targetRowIndex = i + 1; break; }
        }
        
        if (targetRowIndex === -1) return res.status(404).json({ success: false, message: "User not found." });

        await DatabaseService.updateRanges([
            { range: `Data!K${targetRowIndex}:Q${targetRowIndex}`, values: [[homeTown || "N/A", qualification || "N/A", stream || "N/A", fresherStatus || "N/A", linkedin || "N/A", instagram || "N/A", placementReq || "N/A"]] },
            { range: `Data!W${targetRowIndex}:X${targetRowIndex}`, values: [[parentName || "N/A", parentContact || "N/A"]] },
            { range: `Data!Y${targetRowIndex}:Z${targetRowIndex}`, values: [[studyStatus || "Currently Studying", formatDateInputIndia(completedDate) || "N/A"]] },
            { range: `Data!AA${targetRowIndex}:AB${targetRowIndex}`, values: [[savedAge, gender || "N/A"]] },
        ]);

        // Fetch the newly updated user to return to frontend
        const updatedRows = await DatabaseService.getSheetData("Data!A:AF");
        const updatedRow = updatedRows[targetRowIndex - 1];

        const completeUserObj = {
            name: getCol(updatedRow, 1, "Student"), phone: getCol(updatedRow, 2, "N/A"), email: getCol(updatedRow, 3), rollNo: getCol(updatedRow, 5, "N/A"), course: getCol(updatedRow, 7, "N/A"), branch: getCol(updatedRow, 8, "Bangalore"), photo: getCol(updatedRow, 9, ""), homeTown: getCol(updatedRow, 10, "N/A"), qualification: getCol(updatedRow, 11, "N/A"), stream: getCol(updatedRow, 12, "N/A"), fresherStatus: getCol(updatedRow, 13, "N/A"), linkedin: getCol(updatedRow, 14, "N/A"), instagram: getCol(updatedRow, 15, "N/A"), placementReq: getCol(updatedRow, 16, "N/A"), parentName: getCol(updatedRow, 22, "N/A"), parentContact: getCol(updatedRow, 23, "N/A"), studyStatus: getCol(updatedRow, 24, "Currently Studying"), completedDate: getCol(updatedRow, 25, "N/A"), age: getCol(updatedRow, 26, "N/A"), gender: getCol(updatedRow, 27, "N/A"), vacancyOpen: getCol(updatedRow, 29, "Yes")
        };

        return res.status(200).json({ success: true, message: "Profile updated successfully!", user: completeUserObj });
    } catch (error) { 
        return res.status(500).json({ success: false, message: "Failed to update profile." }); 
    }
};

// 5. UPLOAD DOCUMENT
const uploadDocument = async (req, res) => {
    try {
        const email = normalize(req.user?.email);
        if (!email) return res.status(401).json({ success: false, message: 'Please sign in again.' });
        const student = usesMysqlStudentProfile()
            ? await mysqlStudentProfileService.getStudentByEmail(email)
            : await findStudent(email);
        if (!student) return res.status(404).json({ success: false, message: 'Student profile was not found.' });
        if (!process.env.APPS_SCRIPT_PHOTO_URL || !process.env.DRIVE_FOLDER_ID) {
            return res.status(503).json({ success: false, message: 'File uploads are not configured. Please contact IPCS support.' });
        }
        const { base64, docType } = req.body;
        const dataUrlMatch = typeof base64 === 'string' && base64.match(/^data:([^;,]+);base64,([\s\S]+)$/i);
        if (!['Photo', 'Resume', 'Certificate'].includes(docType) || !dataUrlMatch) {
            return res.status(400).json({ success: false, message: 'Choose a valid profile document.' });
        }
        const mimeType = dataUrlMatch[1].toLowerCase();
        if ((docType === 'Photo' && !['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) || (docType !== 'Photo' && mimeType !== 'application/pdf')) {
            return res.status(400).json({ success: false, message: docType === 'Photo' ? 'Choose a valid image file.' : 'Choose a PDF document.' });
        }
        const rollNo = student.rollNo;
        const base64Clean = dataUrlMatch[2].replace(/\s/g, '');
        if (!/^[A-Za-z0-9+/]*={0,2}$/.test(base64Clean) || base64Clean.length % 4 !== 0) {
            return res.status(400).json({ success: false, message: 'This file could not be read. Choose it again and retry.' });
        }
        const documentBytes = Buffer.from(base64Clean, 'base64');
        if (!documentBytes.length || documentBytes.length > MAX_PROFILE_DOCUMENT_BYTES) {
            return res.status(413).json({ success: false, code: 'DOCUMENT_TOO_LARGE', message: 'Profile documents must be 8 MB or smaller.' });
        }
        const validImageSignature = mimeType === 'image/jpeg'
            ? documentBytes[0] === 0xff && documentBytes[1] === 0xd8 && documentBytes[2] === 0xff
            : mimeType === 'image/png'
                ? documentBytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
                : mimeType === 'image/webp'
                    ? documentBytes.subarray(0, 4).toString('ascii') === 'RIFF' && documentBytes.subarray(8, 12).toString('ascii') === 'WEBP'
                    : false;
        if (docType === 'Photo' && !validImageSignature) {
            return res.status(400).json({ success: false, message: 'The selected file is not a valid JPEG, PNG, or WebP image.' });
        }
        if (docType !== 'Photo' && documentBytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
            return res.status(400).json({ success: false, message: 'The selected file is not a valid PDF.' });
        }
        const uploadMimeType = docType === 'Photo' ? mimeType : 'application/pdf';
        
        const response = await axios.post(process.env.APPS_SCRIPT_PHOTO_URL, { 
            action: 'uploadOnly', email: email, rollNo: rollNo, base64: base64Clean, docType: docType,
            filename: `${rollNo}_${docType}`, mimeType: uploadMimeType,
            folderName: docType === 'Photo' ? 'Profile Photo' : (docType === 'Resume' ? 'Resumes' : 'Certificates'),
            folderId: process.env.DRIVE_FOLDER_ID, parentFolderId: process.env.DRIVE_FOLDER_ID
        }, { timeout: 60000 });
        
        const uploadedUrl = String(response.data?.url || '').trim();
        if (!response.data?.success || !uploadedUrl) {
            return res.status(502).json({ success: false, message: response.data?.message || 'The file could not be saved to Drive.' });
        }

        const versionedUrl = new URL(uploadedUrl);
        versionedUrl.searchParams.set('v', String(Date.now()));
        if (usesMysqlStudentProfile()) {
            await mysqlStudentProfileService.saveDocument({
                email, docType, url: versionedUrl.toString(), requestId: req.portalAuditRequestId,
            });
            return res.status(200).json({ success: true, message: `${docType} uploaded successfully!`, url: versionedUrl.toString() });
        }

        if (usesSheetTables()) {
            await mysqlStudentSheetProfileService.saveDocument({ email, docType, url: versionedUrl.toString() });
            DatabaseService.flushCache();
            return res.status(200).json({ success: true, message: `${docType} uploaded successfully!`, url: versionedUrl.toString() });
        }

        const rows = await DatabaseService.getSheetData('Data!A:D');
        let targetRowIndex = -1;
        for (let i = rows.length - 1; i >= 1; i--) {
            if (normalize(rows[i][3]) === email) {
                targetRowIndex = i + 1;
                break;
            }
        }
        if (targetRowIndex === -1) {
            return res.status(404).json({ success: false, message: 'The uploaded file could not be linked to your student profile.' });
        }

        const columnLetter = docType === 'Photo' ? 'J' : (docType === 'Resume' ? 'V' : 'AC');
        await DatabaseService.updateRanges([
            { range: `Data!${columnLetter}${targetRowIndex}`, values: [[versionedUrl.toString()]] },
        ]);
        DatabaseService.flushCache();

        return res.status(200).json({ success: true, message: `${docType} uploaded successfully!`, url: versionedUrl.toString() });
    } catch (error) { 
        console.error('Profile document upload failed:', error.response?.data || error.message);
        return res.status(500).json({ success: false, message: 'The upload could not be completed. Please try again.' });
    }
};

// 6. UPDATE PASSWORD
const updatePassword = async (req, res) => {
    if (usesSheetTables()) {
        try {
            const email = normalize(req.user?.email);
            if (!email) return res.status(401).json({ success: false, message: 'Please sign in again.' });
            await mysqlStudentSheetProfileService.changePassword({ email, ...req.body });
            DatabaseService.flushCache();
            return res.status(200).json({ success: true, message: 'Password updated successfully. Please sign in again on your other devices.' });
        } catch (error) {
            console.error('MySQL sheet student password update failed:', error.message);
            return res.status(error.status || 503).json({ success: false, code: error.code || 'PASSWORD_UPDATE_FAILED', message: error.status ? error.message : 'Failed to save your password to MySQL. Please try again.' });
        }
    }
    try {
        const email = normalize(req.user?.email);
        if (!email) return res.status(401).json({ success: false, message: 'Please sign in again.' });
        const { currentPassword, newPassword } = req.body;
        if (isMysqlFeatureEnabled('MYSQL_STUDENT_AUTH_ENABLED')) {
            await mysqlStudentAuthService.changeStudentPassword({
                email, currentPassword, newPassword, requestId: req.portalAuditRequestId,
            });
            return res.status(200).json({ success: true, message: 'Password updated successfully!' });
        }
        const rows = await DatabaseService.getSheetData("Data!A:AF");
        let targetRowIndex = -1;
        
        for (let i = rows.length - 1; i >= 1; i--) {
            if ((rows[i][3] || "").toLowerCase() === email.toLowerCase()) {
                const rowPass = rows[i][4] || "";
                let isMatch = false;
                
                if (rowPass === currentPassword) isMatch = true; 
                else { try { isMatch = await bcrypt.compare(currentPassword, rowPass); } catch(e) {} }

                if (!isMatch) return res.status(400).json({ success: false, message: "Incorrect current password." });
                targetRowIndex = i + 1; break;
            }
        }
        if (targetRowIndex === -1) return res.status(404).json({ success: false, message: "User not found." });

        const salt = await bcrypt.genSalt(10);
        const hashedNewPassword = await bcrypt.hash(newPassword, salt);

        const session = await AuthSessionService.ensureSessionRecord(email);
        const nextSessionVersion = String(Number(session.version || '0') + 1);
        await DatabaseService.updateRanges([
            { range: `Data!E${targetRowIndex}`, values: [[hashedNewPassword]] },
            { range: `Auth_Sessions!B${session.rowIndex}:C${session.rowIndex}`, values: [[nextSessionVersion, formatDateTimeIndia()]] },
        ]);
        DatabaseService.flushCache();
        
        return res.status(200).json({ success: true, message: "Password updated successfully!" });
    } catch (error) { 
        console.error('Student password update failed:', error.message);
        return res.status(500).json({ success: false, message: "Failed to update password." }); 
    }
};

// 7. SUBMIT ISSUE
const submitIssue = async (req, res) => {
    if (usesMysqlSupportIssues()) {
        try {
            const email = String(req.user?.email || '').trim().toLowerCase();
            if (!email) return res.status(401).json({ success: false, message: 'Please sign in again.' });
            const result = await mysqlSupportIssueService.submitStudentIssue({
                email,
                details: req.body?.issueDetails,
                location: req.body?.location || 'Student Portal',
                requestId: req.portalAuditRequestId,
            });
            return res.status(200).json({ success: true, message: result.message, ticketId: result.ticketId });
        } catch (error) {
            console.error('MySQL support issue submission failed:', error.message);
            return res.status(error.status || 503).json({
                success: false,
                code: error.code || 'SUPPORT_ISSUE_UNAVAILABLE',
                message: error.status ? error.message : 'Failed to submit the issue. Please try again.',
            });
        }
    }
    try {
        const email = normalize(req.user?.email);
        if (!email) return res.status(401).json({ success: false, message: 'Please sign in again.' });
        const student = await findStudent(email);
        if (!student) return res.status(404).json({ success: false, message: 'Student profile was not found.' });
        const { issueDetails, location } = req.body;
        if (!String(issueDetails || '').trim()) return res.status(400).json({ success: false, message: 'Describe the issue before submitting.' });
        const timestamp = formatDateTimeIndia();
        const details = String(issueDetails).trim().slice(0, 2000);
        await DatabaseService.appendRowRaw("Issues!A:K", [ timestamp, student.name, student.phone || "N/A", student.rollNo || "N/A", student.email, student.branch || "N/A", student.course || "N/A", String(location || 'Student Portal').slice(0, 120), details, "Pending", "" ]);
        return res.status(200).json({ success: true, message: "Issue reported successfully!", ticketId: supportTicketId(email, timestamp, details) });
    } catch (error) { 
        return res.status(500).json({ success: false, message: "Failed to submit issue." }); 
    }
};

const getStudentSupportIssues = async (req, res) => {
    const email = normalize(req.user?.email);
    if (!email) return res.status(401).json({ success: false, message: 'Please sign in again.' });
    if (usesMysqlSupportIssues()) {
        try {
            const issues = await mysqlSupportIssueService.getStudentIssues(email);
            return res.status(200).json({ success: true, issues });
        } catch (error) {
            return res.status(error.status || 503).json({ success: false, code: error.code || 'SUPPORT_ISSUES_UNAVAILABLE', message: error.status ? error.message : 'Your support history is temporarily unavailable.' });
        }
    }
    try {
        const rows = await DatabaseService.getSheetData('Issues!A:K', undefined, 30);
        const issues = rows.slice(1).flatMap(row => {
            if (normalize(row[4]) !== email) return [];
            return [{
                ticketId: supportTicketId(email, row[0], row[8]),
                reportedAt: String(row[0] || ''),
                details: String(row[8] || ''),
                status: String(row[9] || 'Pending'),
                remarks: String(row[10] || ''),
            }];
        }).reverse().slice(0, 100);
        return res.status(200).json({ success: true, issues });
    } catch (error) {
        console.error('Student support history could not be loaded:', error.message);
        return res.status(503).json({ success: false, message: 'Your support history is temporarily unavailable.' });
    }
};

// 8. SUBMIT DRIVE RESPONSE
const submitDriveResponse = async (req, res) => {
    if (usesMysqlStudentDrives()) {
        try {
            const email = normalize(req.user?.email);
            if (!email) return res.status(401).json({ success: false, message: 'Please sign in again.' });
            const { driveId, title, status } = req.body || {};
            const result = await mysqlStudentDriveService.submitDriveResponse({
                email, driveId: driveId || title, status, requestId: req.portalAuditRequestId,
            });
            if (result.status === 'Registered' && process.env.EMAIL_USER && process.env.EMAIL_PASS) {
                try {
                    const safeName = String(result.studentName).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
                    const safeTitle = String(result.eventTitle).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
                    await createEmailTransport().sendMail({
                        from: getEmailFrom(),
                        to: result.email,
                        cc: result.tpoEmail,
                        subject: `Drive Registration Confirmed: ${safeTitle}`,
                        html: `<div style="font-family:Arial,sans-serif;padding:20px"><div style="max-width:600px;margin:0 auto;background:#fff;padding:30px;border-radius:10px;border-top:5px solid #38bdf8"><h2>Registration Successful!</h2><p>Dear <strong>${safeName}</strong>,</p><p>You have successfully registered for the placement drive: <strong>${safeTitle}</strong>.</p><p><strong>Drive ID:</strong> ${String(result.eventId).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])}<br><strong>Location:</strong> ${String(result.eventLocation).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])}</p><p>Please carry a physical copy of your resume and arrive on time in formal attire.</p></div></div>`,
                    });
                } catch (mailError) {
                    console.error('Drive registration email could not be sent:', mailError.message);
                }
            }
            return res.status(200).json({ success: true, message: result.message });
        } catch (error) {
            if (error instanceof mysqlStudentDriveService.StudentDriveError) {
                return res.status(error.status).json({ success: false, code: error.code, message: error.message });
            }
            console.error('MySQL drive response could not be saved:', error.message);
            return res.status(503).json({ success: false, message: 'Failed to record response.' });
        }
    }
    try {
        const email = normalize(req.user?.email);
        if (!email) return res.status(401).json({ success: false, message: 'Please sign in again.' });
        const student = await findStudent(email);
        if (!student) return res.status(404).json({ success: false, message: 'Student profile was not found.' });
        const { driveId, title, status } = req.body;
        const targetDriveId = normalizeDriveId(driveId || title) || "N/A";
        if (!['Registered', 'Not Attending', 'Maybe', 'Not Interested'].includes(status)) return res.status(400).json({ success: false, message: 'Select a valid drive response.' });

        const [rows, eventRows, contacts] = await Promise.all([
            DatabaseService.getSheetData("Drive_Registration!A:D"),
            DatabaseService.getSheetData("Event!A:U", 60),
            DatabaseService.getSheetData("Contact!A:H"),
        ]);
        const event = eventRows.slice(1).find((row, index) => {
            const id = normalizeDriveId(getCol(row, 9)) || generatedDriveId(index + 2);
            return id === targetDriveId && /placement drive/i.test(getCol(row, 3));
        });
        if (!event) return res.status(404).json({ success: false, message: 'This placement drive is no longer available.' });
        const studentCourseAccess = await getStudentCourseAccess(student.course);
        if (!driveMatchesCourse(eventRows, event, studentCourseAccess)) return res.status(403).json({ success: false, message: 'This drive is not assigned to your course.' });
        if (isEventPast(getCol(event, 0), getCol(event, 6))) return res.status(400).json({ success: false, message: 'This placement drive has already passed.' });
        for (let i = 1; i < rows.length; i++) {
            if (normalizeDriveId(rows[i][0]) === targetDriveId && normalize(rows[i][3]) === email) {
                return res.status(400).json({ success: false, message: 'You have already submitted a response for this drive.' });
            }
        }

        const timestamp = formatDateTimeIndia();
        await DatabaseService.appendRowRaw("Drive_Registration!A:J", [ targetDriveId, student.name, student.phone || "N/A", student.email, student.course || "N/A", student.branch || "N/A", student.resume || "N/A", student.qualification || "N/A", status, timestamp ]);

        if (status === 'Registered' && process.env.EMAIL_USER && process.env.EMAIL_PASS) {
            try {
                const transporter = createEmailTransport();
                const assignedTpo = contacts.slice(1).find((row) => branchMatches(getCol(row, 4), student.branch));
                const ccTpoEmail = getCol(assignedTpo, 2, 'placement@ipcsglobal.com');
                const safeName = String(student.name).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
                const safeTitle = String(getCol(event, 4, title || 'Placement Drive')).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

                const mailOptions = {
                    from: getEmailFrom(),
                    to: student.email, cc: ccTpoEmail, subject: `Drive Registration Confirmed: ${safeTitle}`,
                    html: `<div style="font-family: Arial, sans-serif; padding: 20px;"><div style="max-width: 600px; margin: 0 auto; background: #ffffff; padding: 30px; border-radius: 10px; border-top: 5px solid #38bdf8;">
                            <h2>Registration Successful! 🎉</h2>
                            <p>Dear <strong>${safeName}</strong>,</p>
                            <p>You have successfully registered for the placement drive: <strong>${safeTitle}</strong>.</p>
                            <p><strong>Drive ID:</strong> ${targetDriveId}<br><strong>Location:</strong> ${getCol(event, 7, 'IPCS')}</p>
                            <p>Please carry a physical copy of your resume and arrive on time in formal attire.</p>
                        </div></div>`
                };
                await transporter.sendMail(mailOptions);
            } catch (mailErr) {}
        }
        return res.status(200).json({ success: true, message: `Status updated to: ${status}` });
    } catch (error) { 
        return res.status(500).json({ success: false, message: 'Failed to record response.' }); 
    }
};

module.exports = { getDashboardData, getVacancyData, getDriveAlerts, getAppDownloads, createAppDownloadLink, streamAppDownload, markAttendance, applyForJob, updateProfile, uploadDocument, updatePassword, submitIssue, getStudentSupportIssues, submitDriveResponse };
