// MYSQL_ENABLED only opens the shared database connection. Each feature must
// opt in separately so an early connection test cannot switch every portal
// route away from the live Sheet-backed implementation.
const mysqlEnabled = () => String(process.env.MYSQL_ENABLED || '').trim().toLowerCase() === 'true';

const isMysqlFeatureEnabled = flagName => String(process.env[flagName] || '').trim().toLowerCase() === 'true';

module.exports = { isMysqlFeatureEnabled, mysqlEnabled };
