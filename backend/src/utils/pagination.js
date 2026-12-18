const ApiError = require('./ApiError');

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

const SORT_DIRECTIONS = Object.freeze({
  asc: 'ASC',
  desc: 'DESC'
});

function parsePageInt(value, name, defaultValue, maxValue) {
  if (value === undefined || value === '') {
    return defaultValue;
  }

  const raw = typeof value === 'string' ? value.trim() : String(value);
  if (!/^\d+$/.test(raw)) {
    throw new ApiError(400, 'INVALID_PAGINATION', `Parameter ${name} harus berupa bilangan bulat positif.`);
  }

  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || (maxValue && parsed > maxValue)) {
    const detail = maxValue
      ? `Parameter ${name} harus antara 1 dan ${maxValue}.`
      : `Parameter ${name} harus minimal 1.`;
    throw new ApiError(400, 'INVALID_PAGINATION', detail);
  }

  return parsed;
}

function parsePaginationAndSort(query = {}, options = {}) {
  const {
    allowedSortFields = {},
    defaultSortBy,
    defaultSortDir = 'asc'
  } = options;

  const page = parsePageInt(query.page, 'page', DEFAULT_PAGE);
  const pageSize = parsePageInt(query.page_size, 'page_size', DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);

  const requestedSortBy = query.sort_by === undefined || query.sort_by === ''
    ? defaultSortBy
    : String(query.sort_by).trim();

  if (!Object.prototype.hasOwnProperty.call(allowedSortFields, requestedSortBy)) {
    throw new ApiError(400, 'INVALID_SORT', 'Kolom pengurutan sort_by tidak diizinkan.');
  }

  const requestedSortDir = query.sort_dir === undefined || query.sort_dir === ''
    ? defaultSortDir
    : String(query.sort_dir).trim().toLowerCase();

  if (!Object.prototype.hasOwnProperty.call(SORT_DIRECTIONS, requestedSortDir)) {
    throw new ApiError(400, 'INVALID_SORT', 'Arah pengurutan sort_dir harus asc atau desc.');
  }

  return {
    page,
    pageSize,
    limit: pageSize,
    offset: (page - 1) * pageSize,
    sortBy: requestedSortBy,
    sortColumn: allowedSortFields[requestedSortBy],
    sortDir: SORT_DIRECTIONS[requestedSortDir]
  };
}

function buildPaginationMeta(page, pageSize, total) {
  const numericTotal = Number(total) || 0;
  return {
    page,
    page_size: pageSize,
    total: numericTotal,
    total_pages: numericTotal === 0 ? 0 : Math.ceil(numericTotal / pageSize)
  };
}

module.exports = {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  buildPaginationMeta,
  parsePaginationAndSort
};
