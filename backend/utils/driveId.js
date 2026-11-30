const FORMULA_ERROR = /^#(?:REF|N\/A|VALUE|ERROR|NAME|DIV\/0|NUM|NULL)!?$/i;

function normalizeDriveId(value) {
    const raw = String(value ?? '').normalize('NFKC').trim();
    if (!raw || FORMULA_ERROR.test(raw)) return '';
    return raw.toLocaleUpperCase('en-US').replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ');
}

// The Event tab's Drive ID formula is `DRK - (1000 + ROW(A2:A) - 1)`.
// Derive the same key when a manually populated cell blocks the array formula.
function generatedDriveId(sheetRowNumber) {
    const rowNumber = Number(sheetRowNumber);
    if (!Number.isSafeInteger(rowNumber) || rowNumber < 2) return '';
    return `DRK-${999 + rowNumber}`;
}

function getEventDriveIds({ driveId, eventId } = {}, sheetRowNumber) {
    const sourceDriveId = normalizeDriveId(driveId);
    const formulaDriveId = sourceDriveId ? '' : generatedDriveId(sheetRowNumber);
    const sourceEventId = normalizeDriveId(eventId);
    const canonicalId = sourceDriveId || formulaDriveId || sourceEventId || `EVENT-${sheetRowNumber}`;
    const aliases = [...new Set([canonicalId, sourceDriveId, formulaDriveId, sourceEventId].filter(Boolean))];
    return { canonicalId, aliases };
}

function buildUniqueEventIdIndex(events) {
    const candidates = new Map();
    for (const event of events || []) {
        for (const alias of event.aliases || [event.eventId]) {
            const key = normalizeDriveId(alias);
            if (!key) continue;
            const matches = candidates.get(key) || [];
            matches.push(event);
            candidates.set(key, matches);
        }
    }
    return new Map([...candidates]
        .filter(([, matches]) => matches.length === 1)
        .map(([alias, matches]) => [alias, matches[0]]));
}

module.exports = { normalizeDriveId, generatedDriveId, getEventDriveIds, buildUniqueEventIdIndex };
