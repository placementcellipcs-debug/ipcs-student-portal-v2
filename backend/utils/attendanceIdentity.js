const text = value => String(value ?? '').normalize('NFKC').trim();
const normalizeIdentity = value => text(value).toLocaleLowerCase('en-US').replace(/\s+/g, ' ');
const normalizeRoll = value => {
    const roll = normalizeIdentity(value).replace(/\s+/g, '');
    return ['n/a', 'na', 'none', 'null', 'undefined', 'unknown', 'notavailable', '0'].includes(roll) ? '' : roll;
};
const identityKey = (name, branch) => `${normalizeIdentity(name)}\u0000${normalizeIdentity(branch)}`;

function countsFor(rows, selector) {
    const counts = new Map();
    for (const row of rows) {
        const key = selector(row);
        if (key) counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
}

function buildAttendanceIdentityIndex(students) {
    const rollCounts = countsFor(students, row => normalizeRoll(row.normalized_roll_number || row.roll_number || row.rollNumber));
    const emailCounts = countsFor(students, row => normalizeIdentity(row.normalized_email || row.email || row.personal_email));
    const byRoll = new Map();
    const byNameBranch = new Map();

    for (const student of students) {
        const roll = normalizeRoll(student.normalized_roll_number || student.roll_number || student.rollNumber);
        const name = normalizeIdentity(student.full_name || student.name || student.student_name);
        const branch = normalizeIdentity(student.branch_name || student.branch || student.normalized_branch_name);
        const email = normalizeIdentity(student.normalized_email || student.email || student.personal_email);
        if (roll && rollCounts.get(roll) === 1) byRoll.set(roll, student);
        if (name && branch) {
            const key = identityKey(name, branch);
            const candidates = byNameBranch.get(key) || [];
            candidates.push({ student, roll, email });
            byNameBranch.set(key, candidates);
        }
    }

    return { byRoll, byNameBranch, rollCounts, emailCounts };
}

function matchAttendanceStudent({ sourceStudentId, studentName, branchName }, index) {
    const roll = normalizeRoll(sourceStudentId);
    if (roll && index.byRoll.has(roll)) {
        return { student: index.byRoll.get(roll), method: 'roll_number', reason: '' };
    }

    const name = normalizeIdentity(studentName);
    const branch = normalizeIdentity(branchName);
    if (!name || !branch) return { student: null, method: '', reason: 'missing_name_or_branch' };
    const candidates = index.byNameBranch.get(identityKey(name, branch)) || [];
    if (candidates.length > 1) return { student: null, method: '', reason: 'ambiguous_name_and_branch' };
    if (!candidates.length) return { student: null, method: '', reason: 'no_name_and_branch_match' };

    const [{ student, roll: candidateRoll, email }] = candidates;
    if (!email || index.emailCounts.get(email) !== 1) {
        return { student: null, method: '', reason: 'candidate_identity_not_unique' };
    }
    return { student, method: 'exact_unique_name_branch', reason: '' };
}

module.exports = { normalizeIdentity, normalizeRoll, buildAttendanceIdentityIndex, matchAttendanceStudent };
