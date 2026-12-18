class AuthRepository {
  constructor(database) {
    this.database = database;
  }

  async findByEmail(email) {
    const [rows] = await this.database.execute(
      `SELECT user_id, full_name, email, password_hash, role_name, account_status
       FROM users
       WHERE email = ?
       LIMIT 1`,
      [email]
    );

    return rows[0] || null;
  }

  async findActiveByIdAndTokenHash(userId, tokenHash) {
    const [rows] = await this.database.execute(
      `SELECT u.user_id, u.full_name, u.email, u.role_name
       FROM users AS u
       WHERE u.user_id = ?
         AND u.account_status = 'active'
         AND NOT EXISTS (
           SELECT 1
           FROM revoked_tokens AS rt
           WHERE rt.token_identifier_hash = ?
             AND rt.expires_at > CURRENT_TIMESTAMP
         )
       LIMIT 1`,
      [userId, tokenHash]
    );

    return rows[0] || null;
  }

  async revokeToken(userId, tokenHash, expiresAt) {
    await this.database.execute(
      `INSERT INTO revoked_tokens (token_identifier_hash, user_id, expires_at)
       VALUES (?, ?, FROM_UNIXTIME(?))`,
      [tokenHash, userId, expiresAt]
    );
  }

  async bootstrapOwner(passwordHash) {
    const connection = await this.database.getConnection();
    let transactionStarted = false;

    try {
      await connection.beginTransaction();
      transactionStarted = true;

      const [owners] = await connection.execute(
        `SELECT user_id
         FROM users
         WHERE role_name = ? AND account_status = ? AND password_hash IS NULL
         FOR UPDATE`,
        ['Owner', 'pending_setup']
      );

      if (owners.length !== 1) {
        throw new Error('Exactly one pending Owner account is required for bootstrap.');
      }

      const [result] = await connection.execute(
        `UPDATE users
         SET password_hash = ?, account_status = ?
         WHERE user_id = ? AND role_name = ? AND account_status = ? AND password_hash IS NULL`,
        [passwordHash, 'active', owners[0].user_id, 'Owner', 'pending_setup']
      );

      if (result.affectedRows !== 1) {
        throw new Error('Pending Owner account changed during bootstrap.');
      }

      await connection.commit();
      transactionStarted = false;
    } catch (error) {
      if (transactionStarted) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          throw new AggregateError(
            [error, rollbackError],
            'Owner bootstrap failed and its transaction could not be rolled back.'
          );
        }
      }

      throw error;
    } finally {
      connection.release();
    }
  }
}

module.exports = {
  AuthRepository
};
