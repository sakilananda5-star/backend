class NotificationsRepository {
  constructor(database) {
    this.database = database;
  }

  async listByUser({ userId, deliveryStatus = null, limit = 20, offset = 0 }) {
    const filterParams = [userId, deliveryStatus, deliveryStatus];

    const [countRows] = await this.database.execute(
      `SELECT COUNT(*) AS total
       FROM notifications
       WHERE user_id = ?
         AND notification_channel = 'in_app'
         AND (? IS NULL OR delivery_status = ?)`,
      filterParams
    );

    const [rows] = await this.database.execute(
      `SELECT
         n.notification_id,
         n.user_id,
         n.variant_id,
         v.sku,
         n.notification_channel,
         n.notification_title,
         n.notification_message,
         n.delivery_status,
         n.created_at,
         n.read_at
       FROM notifications AS n
       LEFT JOIN product_variants AS v ON v.variant_id = n.variant_id
       WHERE n.user_id = ?
         AND n.notification_channel = 'in_app'
         AND (? IS NULL OR n.delivery_status = ?)
       ORDER BY n.created_at DESC, n.notification_id DESC
       LIMIT ? OFFSET ?`,
      [...filterParams, String(limit), String(offset)]
    );

    return {
      rows,
      total: Number(countRows[0].total) || 0
    };
  }

  async markReadForUser(notificationId, userId) {
    const [result] = await this.database.execute(
      `UPDATE notifications
       SET delivery_status = 'read',
           read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
       WHERE notification_id = ?
         AND user_id = ?
         AND notification_channel = 'in_app'`,
      [notificationId, userId]
    );

    if (result.affectedRows === 0) {
      return null;
    }

    const [rows] = await this.database.execute(
      `SELECT
         n.notification_id,
         n.user_id,
         n.variant_id,
         v.sku,
         n.notification_channel,
         n.notification_title,
         n.notification_message,
         n.delivery_status,
         n.created_at,
         n.read_at
       FROM notifications AS n
       LEFT JOIN product_variants AS v ON v.variant_id = n.variant_id
       WHERE n.notification_id = ? AND n.user_id = ?
       LIMIT 1`,
      [notificationId, userId]
    );

    return rows[0] || null;
  }
}

module.exports = {
  NotificationsRepository
};
