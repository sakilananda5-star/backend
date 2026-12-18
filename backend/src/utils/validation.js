const ApiError = require('./ApiError');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function ensurePlainObject(value, message = 'Payload permintaan harus berupa objek JSON.') {
  if (!isPlainObject(value)) {
    throw new ApiError(400, 'INVALID_PAYLOAD', message);
  }

  return value;
}

function rejectUnknownFields(body, allowedFields) {
  const allowed = new Set(allowedFields);
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) {
      throw new ApiError(400, 'UNKNOWN_FIELD', `Field ${key} tidak dikenali atau tidak diizinkan.`);
    }
  }
}

function parsePositiveIntId(value, name) {
  const raw = typeof value === 'number'
    ? (Number.isSafeInteger(value) ? String(value) : '')
    : (typeof value === 'string' ? value.trim() : '');

  if (!/^\d+$/.test(raw)) {
    throw new ApiError(400, 'INVALID_ID', `Parameter ${name} harus berupa bilangan bulat positif.`);
  }

  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new ApiError(400, 'INVALID_ID', `Parameter ${name} harus berupa bilangan bulat positif.`);
  }

  return parsed;
}

function parseRequiredPositiveInt(value, name) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new ApiError(422, 'VALIDATION_ERROR', `Field ${name} harus berupa bilangan bulat positif.`);
  }

  return value;
}

function parseOptionalNullablePositiveInt(value, name) {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  return parseRequiredPositiveInt(value, name);
}

function parseRequiredString(value, name, maxLength) {
  if (typeof value !== 'string') {
    throw new ApiError(422, 'VALIDATION_ERROR', `Field ${name} wajib berupa teks.`);
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new ApiError(422, 'VALIDATION_ERROR', `Field ${name} tidak boleh kosong.`);
  }

  if (maxLength && trimmed.length > maxLength) {
    throw new ApiError(422, 'VALIDATION_ERROR', `Field ${name} maksimal ${maxLength} karakter.`);
  }

  return trimmed;
}

function parseOptionalNullableString(value, name, maxLength) {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  if (typeof value !== 'string') {
    throw new ApiError(422, 'VALIDATION_ERROR', `Field ${name} harus berupa teks atau null.`);
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (maxLength && trimmed.length > maxLength) {
    throw new ApiError(422, 'VALIDATION_ERROR', `Field ${name} maksimal ${maxLength} karakter.`);
  }

  return trimmed;
}

function parseOptionalNullableEmail(value, name = 'email', maxLength = 190) {
  const normalized = parseOptionalNullableString(value, name, maxLength);
  if (normalized === undefined || normalized === null) {
    return normalized;
  }

  const lower = normalized.toLowerCase();
  if (!EMAIL_PATTERN.test(lower)) {
    throw new ApiError(422, 'VALIDATION_ERROR', `Format ${name} tidak valid.`);
  }

  return lower;
}

function parseOptionalNullableHexColor(value, name = 'display_tone') {
  const normalized = parseOptionalNullableString(value, name, 7);
  if (normalized === undefined || normalized === null) {
    return normalized;
  }

  if (!HEX_COLOR_PATTERN.test(normalized)) {
    throw new ApiError(422, 'VALIDATION_ERROR', `Field ${name} harus berformat warna hex #RRGGBB.`);
  }

  return normalized.toLowerCase();
}

function parseBooleanValue(value, name) {
  if (typeof value !== 'boolean') {
    throw new ApiError(422, 'VALIDATION_ERROR', `Field ${name} harus berupa boolean.`);
  }

  return value;
}

function parseOptionalBooleanQuery(value, name) {
  if (value === undefined || value === '') {
    return null;
  }

  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') {
    return true;
  }

  if (normalized === 'false' || normalized === '0') {
    return false;
  }

  throw new ApiError(400, 'INVALID_FILTER', `Filter ${name} harus bernilai true atau false.`);
}

function parseOptionalEnumQuery(value, name, allowedValues) {
  if (value === undefined || value === '') {
    return null;
  }

  const normalized = String(value).trim();
  if (!allowedValues.includes(normalized)) {
    throw new ApiError(
      400,
      'INVALID_FILTER',
      `Filter ${name} harus salah satu dari: ${allowedValues.join(', ')}.`
    );
  }

  return normalized;
}

function parseEnumValue(value, name, allowedValues) {
  if (typeof value !== 'string' || !allowedValues.includes(value.trim())) {
    throw new ApiError(
      422,
      'VALIDATION_ERROR',
      `Field ${name} harus salah satu dari: ${allowedValues.join(', ')}.`
    );
  }

  return value.trim();
}

function parseNonNegativeInt(value, name) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new ApiError(422, 'VALIDATION_ERROR', `Field ${name} harus berupa bilangan bulat non-negatif.`);
  }

  return value;
}

function parseNonNegativeMoney(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new ApiError(422, 'VALIDATION_ERROR', `Field ${name} harus berupa angka non-negatif.`);
  }

  if (value > 9999999999.99) {
    throw new ApiError(422, 'VALIDATION_ERROR', `Field ${name} melebihi batas maksimum.`);
  }

  const rounded = Math.round(value * 100) / 100;
  if (Math.abs(value - rounded) > 1e-9) {
    throw new ApiError(422, 'VALIDATION_ERROR', `Field ${name} maksimal memiliki 2 angka desimal.`);
  }

  return rounded;
}

function parseOptionalSearchQuery(value, maxLength = 120) {
  if (value === undefined || value === '') {
    return null;
  }

  if (typeof value !== 'string') {
    throw new ApiError(400, 'INVALID_FILTER', 'Parameter pencarian q harus berupa teks.');
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (trimmed.length > maxLength) {
    throw new ApiError(400, 'INVALID_FILTER', `Parameter pencarian q maksimal ${maxLength} karakter.`);
  }

  return trimmed;
}

function escapeLike(value) {
  return value.replace(/[\\%_]/g, '\\$&');
}

function toNumber(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function toBoolean(value) {
  return value === true || value === 1 || value === '1';
}

function toIsoTimestamp(value) {
  if (value === null || value === undefined) {
    return null;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  return String(value);
}

module.exports = {
  ensurePlainObject,
  escapeLike,
  isPlainObject,
  parseBooleanValue,
  parseEnumValue,
  parseNonNegativeInt,
  parseNonNegativeMoney,
  parseOptionalBooleanQuery,
  parseOptionalEnumQuery,
  parseOptionalNullableEmail,
  parseOptionalNullableHexColor,
  parseOptionalNullablePositiveInt,
  parseOptionalNullableString,
  parseOptionalSearchQuery,
  parsePositiveIntId,
  parseRequiredPositiveInt,
  parseRequiredString,
  rejectUnknownFields,
  toBoolean,
  toIsoTimestamp,
  toNumber
};
