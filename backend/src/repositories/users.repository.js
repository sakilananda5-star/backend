const ApiError = require('../utils/ApiError');
const { escapeLike } = require('../utils/validation');
const { withTransaction } = require('../utils/transaction');

const SORT_COLUMNS = Object.freeze({
  user_id: 'u.user_id',
  full_name: 'u.full_name',
  email: 'u.email',
  role_name: 'u.role_name',
  account_status: 'u.account_status',
  created_at: 'u.created_at'
});

const SORT_DIRECTIONS = Object.freeze({
  ASC: 'ASC',
  DESC: 'DESC'
});

const UPDATABLE_COLUMNS = Object.freeze({
  full_name: 'full_name',
  phone: 'phone',
  role_name: 'role_name',
  account_status: 'account_status'
});

function resolveSort(sortBy, sortDir) {
  const column = Object.prototype.hasOwnProperty.call(SORT_COLUMNS, sortBy)
    ? SORT_COLUMNS[sortBy]
    : SORT_COLUMNS.user_id;
  const direction = Object.prototype.hasOwnProperty.call(SORT_DIRECTIONS, sortDir)
    ? SORT_DIRECTIONS[sortDir]
    : SORT_DIRECTIONS.ASC;
  return { column, direction };
}

class UsersRepository {
  constructor(database) {
    this.database = database;
  }

  async list({
    q = null,
    roleName = null,
    accountStatus = null,
    sortBy = 'user_id',
    sortDir = 'ASC',
    limit = 20,
    offset = 0
  }) {
    const likePattern = q ? `%${escapeLike(q)}%` : null;
    const { column, direction } = resolveSort(sortBy, sortDir);

    const filterParams = [
      likePattern, likePattern, likePattern,
      roleName, roleName,
      accountStatus, accountStatus
    ];

    const whereSql = `
      WHERE (? IS NULL OR u.full_name LIKE ? ESCAPE '\\\\' OR u.email LIKE ? ESCAPE '\\\\')
        AND (? IS NULL OR u.role_name = ?)
        AND (? IS NULL OR u.account_status = ?)
    `;

    const [countRows] = await this.database.execute(
      `SELECT COUNT(*) AS total
       FROM users AS u
       ${whereSql}`,
      filterParams
    );

    const [rows] = await this.database.execute(
      `SELECT u.user_id, u.full_name, u.email, u.phone, u.role_name, u.account_status, u.created_at, u.updated_at
       FROM users AS u
       ${whereSql}
       ORDER BY ${column} ${direction}, u.user_id ASC
       LIMIT ? OFFSET ?`,
      [...filterParams, String(limit), String(offset)]
    );

    return {
      rows,
      total: Number(countRows[0].total) || 0
    };
  }

  async findById(userId, connection = this.database) {
    const [rows] = await connection.execute(
      `SELECT user_id, full_name, email, phone, role_name, account_status, created_at, updated_at
       FROM users
       WHERE user_id = ?
       LIMIT 1`,
      [userId]
    );

    return rows[0] || null;
  }

  async createPending({ full_name, email, phone = null, role_name }) {
    const [result] = await this.database.execute(
      `INSERT INTO users (full_name, email, phone, password_hash, role_name, account_status)
       VALUES (?, ?, ?, NULL, ?, 'pending_setup')`,
      [full_name, email, phone, role_name]
    );

    return this.findById(result.insertId);
  }

  async updateProfile(userId, patch) {
    const assignments = [];
    const params = [];

    if (Object.prototype.hasOwnProperty.call(patch, 'full_name')) {
      assignments.push('full_name = ?');
      params.push(patch.full_name);
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'phone')) {
      assignments.push('phone = ?');
      params.push(patch.phone);
    }

    if (assignments.length === 0) {
      return this.findById(userId);
    }

    params.push(userId);
    const [result] = await this.database.execute(
      `UPDATE users
       SET ${assignments.join(', ')}
       WHERE user_id = ?`,
      params
    );

    if (result.affectedRows === 0) {
      return null;
    }

    return this.findById(userId);
  }

  async updateByOwner(userId, patch) {
    return withTransaction(this.database, async (connection) => {
      const [rows] = await connection.execute(
        `SELECT user_id, role_name, account_status, (password_hash IS NOT NULL) AS has_password
         FROM users
         WHERE user_id = ?
         FOR UPDATE`,
        [userId]
      );

      if (rows.length === 0) {
        return null;
      }

      const existing = rows[0];
      if (patch.account_status === 'active' && !existing.has_password) {
        throw new ApiError(
          422,
          'PASSWORD_NOT_CONFIGURED',
          'Akun belum memiliki password yang terkonfigurasi dan tidak dapat diaktifkan.'
        );
      }

      const assignments = [];
      const params = [];

      for (const [key, columnName] of Object.entries(UPDATABLE_COLUMNS)) {
        if (Object.prototype.hasOwnProperty.call(patch, key)) {
          assignments.push(`${columnName} = ?`);
          params.push(patch[key]);
        }
      }

      if (assignments.length > 0) {
        params.push(userId);
        await connection.execute(
          `UPDATE users
           SET ${assignments.join(', ')}
           WHERE user_id = ?`,
          params
        );
      }

      return this.findById(userId, connection);
    });
  }

  async deactivate(userId) {
    return withTransaction(this.database, async (connection) => {
      const [rows] = await connection.execute(
        `SELECT user_id
         FROM users
         WHERE user_id = ?
         FOR UPDATE`,
        [userId]
      );

      if (rows.length === 0) {
        return null;
      }

      await connection.execute(
        `UPDATE users
         SET account_status = 'inactive'
         WHERE user_id = ?`,
        [userId]
      );

      return this.findById(userId, connection);
    });
  }
}

module.exports = {
  SORT_COLUMNS,
  UsersRepository
};
