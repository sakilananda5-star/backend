const ApiError = require('../utils/ApiError');
const { escapeLike } = require('../utils/validation');
const { withTransaction } = require('../utils/transaction');

const SORT_COLUMNS = Object.freeze({
  category_id: 'c.category_id',
  category_name: 'c.category_name',
  is_active: 'c.is_active',
  created_at: 'c.created_at',
  updated_at: 'c.updated_at'
});

const SORT_DIRECTIONS = Object.freeze({
  ASC: 'ASC',
  DESC: 'DESC'
});

const UPDATABLE_COLUMNS = Object.freeze({
  category_name: 'category_name',
  description: 'description',
  is_active: 'is_active'
});

function resolveSort(sortBy, sortDir) {
  const column = Object.prototype.hasOwnProperty.call(SORT_COLUMNS, sortBy)
    ? SORT_COLUMNS[sortBy]
    : SORT_COLUMNS.category_name;
  const direction = Object.prototype.hasOwnProperty.call(SORT_DIRECTIONS, sortDir)
    ? SORT_DIRECTIONS[sortDir]
    : SORT_DIRECTIONS.ASC;
  return { column, direction };
}

class CategoriesRepository {
  constructor(database) {
    this.database = database;
  }

  async list({ q = null, isActive = null, sortBy = 'category_name', sortDir = 'ASC', limit = 20, offset = 0 }) {
    const likePattern = q ? `%${escapeLike(q)}%` : null;
    const activeFlag = isActive === null ? null : (isActive ? 1 : 0);
    const { column, direction } = resolveSort(sortBy, sortDir);

    const filterParams = [likePattern, likePattern, likePattern, activeFlag, activeFlag];

    const [countRows] = await this.database.execute(
      `SELECT COUNT(*) AS total
       FROM categories AS c
       WHERE (? IS NULL OR c.category_name LIKE ? ESCAPE '\\\\' OR c.description LIKE ? ESCAPE '\\\\')
         AND (? IS NULL OR c.is_active = ?)`,
      filterParams
    );

    const [rows] = await this.database.execute(
      `SELECT c.category_id, c.category_name, c.description, c.is_active, c.created_at, c.updated_at
       FROM categories AS c
       WHERE (? IS NULL OR c.category_name LIKE ? ESCAPE '\\\\' OR c.description LIKE ? ESCAPE '\\\\')
         AND (? IS NULL OR c.is_active = ?)
       ORDER BY ${column} ${direction}, c.category_id ASC
       LIMIT ? OFFSET ?`,
      [...filterParams, String(limit), String(offset)]
    );

    return {
      rows,
      total: Number(countRows[0].total) || 0
    };
  }

  async findById(categoryId, connection = this.database) {
    const [rows] = await connection.execute(
      `SELECT category_id, category_name, description, is_active, created_at, updated_at
       FROM categories
       WHERE category_id = ?
       LIMIT 1`,
      [categoryId]
    );

    return rows[0] || null;
  }

  async create({ category_name, description = null, is_active = true }) {
    const [result] = await this.database.execute(
      `INSERT INTO categories (category_name, description, is_active)
       VALUES (?, ?, ?)`,
      [category_name, description, is_active ? 1 : 0]
    );

    return this.findById(result.insertId);
  }

  async update(categoryId, patch) {
    const assignments = [];
    const params = [];

    for (const [key, columnName] of Object.entries(UPDATABLE_COLUMNS)) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        assignments.push(`${columnName} = ?`);
        params.push(key === 'is_active' ? (patch[key] ? 1 : 0) : patch[key]);
      }
    }

    if (assignments.length === 0) {
      return this.findById(categoryId);
    }

    params.push(categoryId);

    const [result] = await this.database.execute(
      `UPDATE categories
       SET ${assignments.join(', ')}
       WHERE category_id = ?`,
      params
    );

    if (result.affectedRows === 0) {
      return null;
    }

    return this.findById(categoryId);
  }

  async archiveIfUnused(categoryId) {
    return withTransaction(this.database, async (connection) => {
      const [existing] = await connection.execute(
        `SELECT category_id
         FROM categories
         WHERE category_id = ?
         FOR UPDATE`,
        [categoryId]
      );

      if (existing.length === 0) {
        return null;
      }

      const [refRows] = await connection.execute(
        `SELECT COUNT(*) AS ref_count
         FROM product_variants
         WHERE category_id = ?`,
        [categoryId]
      );

      if (Number(refRows[0].ref_count) > 0) {
        throw new ApiError(409, 'CATEGORY_IN_USE', 'Kategori masih digunakan oleh varian produk.');
      }

      await connection.execute(
        `UPDATE categories
         SET is_active = 0
         WHERE category_id = ?`,
        [categoryId]
      );

      return this.findById(categoryId, connection);
    });
  }
}

module.exports = {
  CategoriesRepository,
  SORT_COLUMNS
};
