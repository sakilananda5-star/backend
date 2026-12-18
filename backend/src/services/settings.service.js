const ApiError = require('../utils/ApiError');
const { mapDatabaseError } = require('../utils/dbErrors');
const { ensurePlainObject, parseRequiredString, toIsoTimestamp } = require('../utils/validation');

const SETTING_DEFINITIONS = Object.freeze({
  'store.name': Object.freeze({
    format: 'text',
    editable: true,
    validate(value) {
      return parseRequiredString(value, 'store.name', 160);
    }
  }),
  'inventory.timezone': Object.freeze({
    format: 'text',
    editable: true,
    validate(value) {
      const tz = parseRequiredString(value, 'inventory.timezone', 64);
      try {
        Intl.DateTimeFormat(undefined, { timeZone: tz });
      } catch {
        throw new ApiError(422, 'INVALID_TIMEZONE', 'Field inventory.timezone harus berupa timezone IANA yang valid.');
      }
      return tz;
    }
  }),
  'inventory.low_stock_operator': Object.freeze({
    format: 'text',
    editable: false
  }),
  'inventory.restock_formula': Object.freeze({
    format: 'text',
    editable: false
  })
});

const READABLE_SETTING_NAMES = Object.freeze(Object.keys(SETTING_DEFINITIONS));
const EDITABLE_SETTING_NAMES = Object.freeze(
  READABLE_SETTING_NAMES.filter((name) => SETTING_DEFINITIONS[name].editable)
);

function parseStoredValue(row) {
  if (row.value_format === 'number') {
    const numeric = Number(row.setting_value);
    return Number.isFinite(numeric) ? numeric : row.setting_value;
  }

  if (row.value_format === 'boolean') {
    return row.setting_value === 'true' || row.setting_value === '1';
  }

  if (row.value_format === 'json') {
    try {
      return JSON.parse(row.setting_value);
    } catch {
      return row.setting_value;
    }
  }

  return row.setting_value;
}

function serializeSettings(rows) {
  const settings = {};
  const items = [];

  for (const row of rows) {
    if (!Object.prototype.hasOwnProperty.call(SETTING_DEFINITIONS, row.setting_name)) {
      continue;
    }

    const definition = SETTING_DEFINITIONS[row.setting_name];
    const parsedValue = parseStoredValue(row);
    settings[row.setting_name] = parsedValue;
    items.push({
      setting_name: row.setting_name,
      setting_value: parsedValue,
      value_format: row.value_format,
      editable: definition.editable,
      updated_by: row.updated_by === null || row.updated_by === undefined ? null : Number(row.updated_by),
      updated_at: toIsoTimestamp(row.updated_at)
    });
  }

  return {
    settings,
    items,
    editable_keys: [...EDITABLE_SETTING_NAMES]
  };
}

function createSettingsService(repository) {
  async function getAll() {
    try {
      const rows = await repository.findByNames(READABLE_SETTING_NAMES);
      return serializeSettings(rows);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Pengaturan aplikasi tidak tersedia.'
      });
    }
  }

  async function update(body, actorUserId) {
    const payload = ensurePlainObject(body, 'Payload pengaturan harus berupa objek JSON.');
    const keys = Object.keys(payload);

    if (keys.length === 0) {
      throw new ApiError(400, 'EMPTY_UPDATE', 'Minimal satu pengaturan harus dikirim untuk pembaruan.');
    }

    const entries = [];

    for (const key of keys) {
      const definition = Object.prototype.hasOwnProperty.call(SETTING_DEFINITIONS, key)
        ? SETTING_DEFINITIONS[key]
        : null;

      if (!definition || !definition.editable) {
        throw new ApiError(
          422,
          'SETTING_NOT_ALLOWED',
          `Pengaturan ${key} tidak diizinkan untuk diubah.`
        );
      }

      const validatedValue = definition.validate(payload[key]);
      entries.push({
        setting_name: key,
        setting_value: String(validatedValue),
        value_format: definition.format
      });
    }

    try {
      const rows = await repository.upsertMany(entries, actorUserId, READABLE_SETTING_NAMES);
      return serializeSettings(rows);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Gagal memperbarui pengaturan aplikasi.'
      });
    }
  }

  return {
    getAll,
    update
  };
}

module.exports = {
  EDITABLE_SETTING_NAMES,
  READABLE_SETTING_NAMES,
  createSettingsService,
  serializeSettings
};
