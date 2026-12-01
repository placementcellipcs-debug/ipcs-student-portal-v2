const DatabaseService = require('../services/dbService');
const mysqlLearningSourceService = require('../services/mysqlLearningSourceService');
const { normalizeCourse, getCourseAccess, courseMatchesAccess } = require('../services/courseService');
const crypto = require('crypto');
const { isMysqlFeatureEnabled } = require('../services/mysqlFeatureFlags');

const usesMysqlStudyMaterials = () => isMysqlFeatureEnabled('MYSQL_STUDY_MATERIALS_ENABLED');

const getStudentMaterialAccess = async (email) => {
    if (usesMysqlStudyMaterials()) return mysqlLearningSourceService.getStudentMaterialAccess(email);
    const [userDataRows, courseRows] = await Promise.all([
        DatabaseService.getSheetData('Data!A:AE', 60),
        DatabaseService.getSheetData('Courses!A:B', 300)
    ]);
    const student = userDataRows.slice(1).reverse().find((row) => (
        String(row[3] || '').trim().toLowerCase() === String(email || '').trim().toLowerCase()
    ));
    if (!student) return { allowed: false, courses: new Set() };

    const access = String(student[30] || '').trim().toLowerCase();
    if (!['yes', 'true', '1'].includes(access)) return { allowed: false, courses: new Set() };

    const studentCourse = normalizeCourse(student[7]);
    if (!studentCourse) return { allowed: false, courses: new Set() };

    return { allowed: true, courses: getCourseAccess(studentCourse, courseRows) };
};

const getStudyMaterialRows = async () => (usesMysqlStudyMaterials()
    ? mysqlLearningSourceService.getArchivedTabRows('shared_learning', 'Study_Materials')
    : DatabaseService.getSheetData('Study_Materials!A:G', 0));

const materialMatchesStudent = (materialCourse, courseAccess) => {
    return courseMatchesAccess(materialCourse, courseAccess);
};

const getSourceIdentity = (link) => {
    try {
        const url = new URL(String(link || '').trim());
        const host = url.hostname.toLowerCase();
        const decodedPath = decodeURIComponent(url.pathname).replace(/\/+$/, '');
        const path = decodedPath.toLowerCase();

        if (host === 'drive.google.com' || host === 'docs.google.com') {
            // Google Drive IDs are case-sensitive; normalize the path around
            // the ID but preserve the ID itself when it comes from the path.
            const fileId = url.searchParams.get('id') || decodedPath.match(/\/(?:d|presentation\/d)\/([\w-]+)/)?.[1];
            if (fileId) return `google:${fileId}`;
        }

        if (host.includes('sharepoint.com') || host.includes('onedrive.live.com')) {
            const fileId = url.searchParams.get('sourcedoc')
                || url.searchParams.get('resid')
                || url.searchParams.get('id');
            if (fileId) return `microsoft:${fileId.replace(/[{}]/g, '').toLowerCase()}`;
            // Share links commonly carry an opaque file key in the path and a
            // short-lived access token in the `e` query parameter. Compare the
            // stable path, not the sharing token or embed action.
            return `microsoft:${host}${path}`;
        }

        return `${host}${path}`;
    } catch {
        return String(link || '').trim().toLowerCase();
    }
};

const markDuplicateSources = (materials) => {
    const sourceGroups = new Map();
    for (const material of materials) {
        if (!material.oneDriveLink) continue;
        const sourceId = getSourceIdentity(material.oneDriveLink);
        if (!sourceGroups.has(sourceId)) sourceGroups.set(sourceId, []);
        sourceGroups.get(sourceId).push(material);
    }

    return materials.map((material) => {
        const sourceId = getSourceIdentity(material.oneDriveLink);
        const sourceGroup = sourceGroups.get(sourceId) || [];
        const otherSourceRows = [...new Set(sourceGroup
            .filter((other) => other.id !== material.id)
            .map((other) => `${other.course}\u001f${other.topic}\u001f${other.title}`))];
        return { ...material, sourceConflict: otherSourceRows.length > 0 };
    });
};

const getActiveMaterial = (row) => {
    const status = String(row[6] || 'active').trim().toLowerCase();
    if (status.includes('inactive') || status === 'false') return null;
    const course = String(row[1] || '').trim();
    const topic = String(row[2] || 'General').trim();
    const title = String(row[3] || 'Study Material').trim();
    const fileType = String(row[4] || 'PPTX').trim();
    const oneDriveLink = String(row[5] || '').trim();
    if (!course && !oneDriveLink) return null;

    // Material IDs must follow the file/record, not its current sheet row.
    // Row-based IDs can silently point to a different deck after rows are
    // inserted, sorted, or reordered between the list and stream requests.
    const identity = [
        course.toLowerCase(),
        topic.toLowerCase(),
        title.toLowerCase(),
        fileType.toLowerCase(),
        oneDriveLink,
    ].join('\u001f');
    const id = `MAT-${crypto.createHash('sha256').update(identity).digest('hex').slice(0, 24)}`;
    return {
        id,
        materialGroupId: row[0] || '',
        course,
        topic,
        title,
        fileType,
        oneDriveLink
    };
};

const getStudyMaterialsList = async (req, res) => {
    try {
        const email = req.user?.email;
        const studentAccess = await getStudentMaterialAccess(email);
        if (!studentAccess.allowed) {
            return res.status(403).json({ success: false, message: "Access Restricted: You do not have permission to view Study Materials." });
        }

        // Staff maintain this sheet directly, so don't hold a per-process copy
        // that can keep showing an old module-to-file mapping after edits.
        const matData = await getStudyMaterialRows();
        const allActiveMaterials = matData.slice(1)
            .map((row) => getActiveMaterial(row))
            .filter(Boolean);
        const materials = markDuplicateSources(allActiveMaterials)
            .filter((material) => materialMatchesStudent(material.course, studentAccess.courses));

        // The student list is only a catalogue. Keep source file URLs on the
        // server and provide an embed URL only when the student opens a file.
        const studentMaterials = materials.map(({ oneDriveLink, ...material }) => material);
        return res.status(200).json({ success: true, materials: studentMaterials });
    } catch (error) {
        console.error("Get Study Materials Error:", error.message);
        return res.status(500).json({ success: false, message: "Failed to fetch study materials." });
    }
};

const streamMaterialPdf = async (req, res) => {
    try {
        const email = req.user?.email;
        const { materialId } = req.body;
        const studentAccess = await getStudentMaterialAccess(email);
        if (!studentAccess.allowed) {
            return res.status(403).json({ success: false, message: "Access Restricted: You do not have permission to view Study Materials." });
        }

        const matData = await getStudyMaterialRows();
        const allActiveMaterials = matData.slice(1).map(getActiveMaterial).filter(Boolean);
        const selectedMaterial = markDuplicateSources(allActiveMaterials).find((material) => (
            String(material.id) === String(materialId)
            && materialMatchesStudent(material.course, studentAccess.courses)
        ));
        if (selectedMaterial?.sourceConflict) {
            return res.status(409).json({
                success: false,
                code: 'DUPLICATE_MATERIAL_SOURCE',
                message: 'This file link is also assigned to another module. IPCS needs to correct the Study_Materials link before it can be opened here.',
            });
        }
        const oneDriveLink = selectedMaterial?.oneDriveLink || '';
        if (!oneDriveLink || !oneDriveLink.startsWith('http')) {
            return res.status(404).json({ success: false, message: "This material is not available for your course." });
        }

        let embedUrl = oneDriveLink.trim();

        if (embedUrl.includes('drive.google.com') || embedUrl.includes('docs.google.com')) {
            const fileIdMatch = embedUrl.match(/(?:id=|\/d\/)([\w-]+)/);
            if (fileIdMatch && fileIdMatch[1]) {
                embedUrl = embedUrl.includes('presentation')
                    ? `https://docs.google.com/presentation/d/${fileIdMatch[1]}/embed?start=false&loop=false`
                    : `https://drive.google.com/file/d/${fileIdMatch[1]}/preview`;
            }
        } else if (embedUrl.includes('sharepoint.com') || embedUrl.includes('onedrive.live.com')) {
            if (embedUrl.includes('?')) {
                if (!embedUrl.includes('action=embedview')) embedUrl += '&action=embedview';
            } else {
                embedUrl += '?action=embedview';
            }
        }

        return res.status(200).json({
            success: true,
            materialId: selectedMaterial.id,
            embedUrl,
        });
    } catch (error) {
        console.error("Material Viewer Error:", error.message);
        return res.status(500).json({ success: false, message: "Failed to process the document link." });
    }
};

module.exports = { getStudyMaterialsList, streamMaterialPdf, getSourceIdentity, markDuplicateSources };
