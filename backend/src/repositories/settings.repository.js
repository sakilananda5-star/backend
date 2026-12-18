const { withTransaction } = require('../utils/transaction');

class SettingsRepository {
  constructor(database) {
    this.database = database;
  }

  async findByNames(settingNames, connection = this.database) {
    if (settingNames.length === 0) {
      return [];
    }

    const placeholders = settingNames.map(() => '?').join(', ');
    const [rows] = await connection.execute(
      `SELECT setting_id, setting_name, setting_value, value_format, updated_by, updated_at
       FROM app_settings
       WHERE setting_name IN (${placeholders})
       ORDER BY setting_name ASC`,
      settingNames
    );

    return rows;
  }

  async upsertMany(entries, updatedBy, readableNames) {
    return withTransaction(this.database, async (connection) => {
      for (const entry of entries) {
        await connection.execute(
          `INSERT INTO app_settings (setting_name, setting_value, value_format, updated_by)
           VALUES (?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             setting_value = VALUES(setting_value),
             value_format = VALUES(value_format),
             updated_by = VALUES(updated_by)`,
          [entry.setting_name, entry.setting_value, entry.value_format, updatedBy]
        );
      }

      return this.findByNames(readableNames, connection);
    });
  }
}

module.exports = {
  SettingsRepository
};
