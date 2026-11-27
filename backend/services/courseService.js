const normalizeCourse = (value) => {
    const course = String(value || '')
        .trim()
        .replace(/^\d+\.\s*/, '')
        .replace(/&/g, ' and ')
        .replace(/[–—-]/g, ' ')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLocaleLowerCase();

    // Course labels are entered by different teams in long and short forms.
    // Canonicalize only known aliases so an eligible student is not blocked
    // by spelling, punctuation, or a common abbreviation.
    if (/^(bms|bms cctv|bms and cctv|building management system(?:s)?(?: and cctv)?)$/.test(course)) return 'bms and cctv';
    if (/^(dm|digital marketing)$/.test(course)) return 'digital marketing';
    if (/^(it|information technology)$/.test(course)) return 'information technology it';
    if (/^(embedded iot|embedded and iot|embedded internet of things)$/.test(course)) return 'embedded and iot';
    return course;
};

const buildCourseGroups = (rows = []) => {
    const groups = new Map();
    const parentByCourse = new Map();
    let parent = '';
    rows.forEach((row) => {
        const candidateParent = normalizeCourse(row?.[0]);
        if (candidateParent) {
            parent = candidateParent;
            if (!groups.has(parent)) groups.set(parent, new Set());
        }
        const child = normalizeCourse(row?.[1]);
        if (parent && child) {
            groups.get(parent).add(child);
            parentByCourse.set(child, parent);
        }
    });
    return { groups, parentByCourse };
};

const getCourseAccess = (studentCourse, rows = []) => {
    const course = normalizeCourse(studentCourse);
    if (!course) return new Set();
    const { groups, parentByCourse } = buildCourseGroups(rows);
    const parent = parentByCourse.get(course);
    if (parent) return new Set([parent, course]);
    const children = groups.get(course);
    if (children) return new Set([course, ...children]);
    return new Set([course]);
};

const courseTokens = (value) => String(value || '')
    .split(/[,;|\n]+/)
    .map(normalizeCourse)
    .filter(Boolean);

const courseMatchesAccess = (targetCourse, accessSet, { allowAll = true } = {}) => {
    const tokens = courseTokens(targetCourse);
    if (!tokens.length) return allowAll;
    return tokens.some((token) => (allowAll && ['all', 'all courses', 'all students'].includes(token)) || accessSet.has(token));
};

module.exports = { normalizeCourse, buildCourseGroups, getCourseAccess, courseMatchesAccess };
