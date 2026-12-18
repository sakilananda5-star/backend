const ApiError = require('../utils/ApiError');

function parseDateFilter(value, name) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    throw new ApiError(400, 'INVALID_DATE', `Parameter ${name} harus berformat YYYY-MM-DD.`);
  }

  const normalized = value.trim();
  const [year, month, day] = normalized.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) {
    throw new ApiError(400, 'INVALID_DATE', `Parameter ${name} harus berformat YYYY-MM-DD.`);
  }

  return normalized;
}

function parseOptionalDateRange(query = {}) {
  let from = null;
  let to = null;

  if (query.from !== undefined && query.from !== '') {
    from = parseDateFilter(query.from, 'from');
  }

  if (query.to !== undefined && query.to !== '') {
    to = parseDateFilter(query.to, 'to');
  }

  if (from && to && from > to) {
    throw new ApiError(400, 'INVALID_DATE_RANGE', 'Parameter from tidak boleh setelah to.');
  }

  return { from, to };
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function formatDateTimeJakarta(date) {
  const jakartaMs = date.getTime() + 7 * 60 * 60 * 1000;
  const shifted = new Date(jakartaMs);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())} `
    + `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}:${pad2(shifted.getUTCSeconds())}`;
}

function parseOccurredAt(value, name = 'occurred_at') {
  if (value === undefined || value === null || value === '') {
    return formatDateTimeJakarta(new Date());
  }

  if (typeof value !== 'string') {
    throw new ApiError(422, 'VALIDATION_ERROR', `Field ${name} harus berupa string ISO-8601.`);
  }

  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return trimmed;
  }

  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
    throw new ApiError(422, 'VALIDATION_ERROR', `Field ${name} harus berformat ISO-8601 yang valid.`);
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new ApiError(422, 'VALIDATION_ERROR', `Field ${name} bukan tanggal/waktu yang valid.`);
  }

  return formatDateTimeJakarta(parsed);
}

module.exports = {
  formatDateTimeJakarta,
  parseDateFilter,
  parseOccurredAt,
  parseOptionalDateRange
};
