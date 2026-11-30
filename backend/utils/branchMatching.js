const normalize = value => String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase('en-US').replace(/\s+/g, ' ');
const normalizeBranch = value => normalize(value).replace(/\s+branch(?:\s+campus)?$/i, '').trim();

function branchMatches(audience, studentBranch) {
    const student = normalizeBranch(studentBranch);
    if (!student) return false;

    const branches = String(audience ?? '')
        .split(/[,;|\n]+/)
        .map(normalizeBranch)
        .filter(Boolean);

    // A blank audience is unknown. Use an explicit all-branches value for
    // events intended for every student branch.
    return branches.some(branch => ['all', 'all branches', 'all campuses'].includes(branch) || branch === student);
}

module.exports = { normalizeBranch, branchMatches };
