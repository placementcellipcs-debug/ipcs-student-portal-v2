// MYSQL_ENABLED only opens the shared database connection. Each feature must
// opt in separately so an early connection test cannot switch every portal
// route away from the live Sheet-backed implementation.
const mysqlEnabled = () => String(process.env.MYSQL_ENABLED || '').trim().toLowerCase() === 'true';

const isMysqlFeatureEnabled = flagName => String(process.env[flagName] || '').trim().toLowerCase() === 'true';
// In sheet-shaped mode all operational tables are the imported sheet tables.
// Do not route features into the former normalized tables, which were removed.
const usesSheetTables = () => String(process.env.MYSQL_SHEET_ARCHIVE_ENABLED || '').trim().toLowerCase() === 'true';
const featureEnabled = flagName => !usesSheetTables() && isMysqlFeatureEnabled(flagName);

module.exports = { isMysqlFeatureEnabled: featureEnabled, mysqlEnabled, usesSheetTables };
