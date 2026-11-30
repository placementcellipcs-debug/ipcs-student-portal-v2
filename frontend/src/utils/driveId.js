export function normalizeDriveId(value) {
  const raw = String(value ?? '').normalize('NFKC').trim();
  if (!raw || /^#(?:REF|N\/A|VALUE|ERROR|NAME|DIV\/0|NUM|NULL)!?$/i.test(raw)) return '';
  return raw.toLocaleUpperCase('en-US').replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ');
}
