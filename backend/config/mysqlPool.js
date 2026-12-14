const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
// Prefer the already allow-listed IPv4 route for the Hostinger MySQL endpoint.
require('dns').setDefaultResultOrder('ipv4first');
const mysql = require('mysql2/promise');

let pool;
let quotaBlockedUntil = 0;
let quotaBackoffMs = 60_000;
let lastQuotaErrorAt = 0;

const isEnabled = () => String(process.env.MYSQL_ENABLED || '').trim().toLowerCase() === 'true';

const getPool = () => {
    if (!isEnabled()) {
        throw new Error('MySQL is not enabled for this backend. Set MYSQL_ENABLED=true only after local setup is ready.');
    }

    const required = ['MYSQL_HOST', 'MYSQL_DATABASE', 'MYSQL_USER', 'MYSQL_PASSWORD'];
    const missing = required.filter(name => !String(process.env[name] || '').trim());
    if (missing.length) throw new Error(`Missing MySQL settings: ${missing.join(', ')}`);

    if (!pool) {
        const sslEnabled = String(process.env.MYSQL_SSL || '').trim().toLowerCase() === 'true';
        const configuredLimit = Number(process.env.MYSQL_POOL_SIZE);
        const connectionLimit = Math.max(1, Math.min(4, Number.isFinite(configuredLimit) && configuredLimit > 0 ? configuredLimit : 2));
        const configuredMaxIdle = Number(process.env.MYSQL_POOL_MAX_IDLE);
        const maxIdle = Math.max(1, Math.min(connectionLimit, Number.isFinite(configuredMaxIdle) && configuredMaxIdle > 0 ? configuredMaxIdle : connectionLimit));
        const configuredIdleTimeout = Number(process.env.MYSQL_POOL_IDLE_TIMEOUT_MS);
        pool = mysql.createPool({
            host: process.env.MYSQL_HOST.trim(),
            port: Number(process.env.MYSQL_PORT || 3306),
            database: process.env.MYSQL_DATABASE.trim(),
            user: process.env.MYSQL_USER.trim(),
            password: process.env.MYSQL_PASSWORD,
            ssl: sslEnabled ? { rejectUnauthorized: true } : undefined,
            waitForConnections: true,
            connectionLimit,
            maxIdle,
            // Hostinger meters connection opens per hour. Keep the small pool
            // warm across cache refreshes instead of closing idle sockets.
            idleTimeout: Math.max(240_000, Number.isFinite(configuredIdleTimeout) && configuredIdleTimeout > 0 ? configuredIdleTimeout : 3_600_000),
            queueLimit: 0,
            connectTimeout: 10000,
            enableKeepAlive: true,
            timezone: 'Z',
            charset: 'utf8mb4',
            supportBigNumbers: true,
            bigNumberStrings: true,
            decimalNumbers: false,
        });
    }

    return pool;
};

const query = async (sql, values = []) => {
    if (Date.now() < quotaBlockedUntil) {
        const error = new Error('The shared MySQL account has reached its hourly connection allowance. The portal is waiting before retrying.');
        error.code = 'MYSQL_CONNECTION_QUOTA_COOLDOWN';
        throw error;
    }
    try {
        const result = await getPool().execute(sql, values);
        if (Date.now() - lastQuotaErrorAt >= 60 * 60 * 1000) quotaBackoffMs = 60_000;
        return result;
    } catch (error) {
        if (/max_connections_per_hour|exceeded the .*resource/i.test(String(error?.message || ''))) {
            lastQuotaErrorAt = Date.now();
            quotaBlockedUntil = lastQuotaErrorAt + quotaBackoffMs;
            quotaBackoffMs = Math.min(quotaBackoffMs * 2, 15 * 60 * 1000);
            console.error(`[MYSQL] Hourly connection allowance reached; pausing archive reads for ${Math.ceil((quotaBlockedUntil - Date.now()) / 1000)} seconds.`);
        }
        throw error;
    }
};

const ping = async () => {
    const [rows] = await getPool().execute('SELECT 1 AS ok');
    return Number(rows[0]?.ok) === 1;
};

const withTransaction = async callback => {
    const connection = await getPool().getConnection();
    try {
        await connection.beginTransaction();
        const result = await callback(connection);
        await connection.commit();
        return result;
    } catch (error) {
        try {
            await connection.rollback();
        } catch (rollbackError) {
            error.rollbackError = rollbackError;
        }
        throw error;
    } finally {
        connection.release();
    }
};

const close = async () => {
    if (!pool) return;
    const currentPool = pool;
    pool = undefined;
    await currentPool.end();
};

module.exports = { close, getPool, isEnabled, ping, query, withTransaction };
