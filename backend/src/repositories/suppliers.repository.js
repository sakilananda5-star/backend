const ApiError = require('../utils/ApiError');
const { escapeLike } = require('../utils/validation');
const { withTransaction } = require('../utils/transaction');

const SORT_COLUMNS = Object.freeze({
  supplier_id: 's.supplier_id',
  supplier_name: 's.supplier_name',
  supplier_status: 's.supplier_status',
  created_at: 's.created_at',
  updated_at: 's.updated_at'
});

const SORT_DIRECTIONS = Object.freeze({
  ASC: 'ASC',
  DESC: 'DESC'
});

const UPDATABLE_COLUMNS = Object.freeze({
  supplier_name: 'supplier_name',
  phone: 'phone',
  email: 'email',
  address: 'address',
  supplier_status: 'supplier_status'
});

function resolveSort(sortBy, sortDir) {
  const column = Object.prototype.hasOwnProperty.call(SORT_COLUMNS, sortBy)
    ? SORT_COLUMNS[sortBy]
    : SORT_COLUMNS.supplier_name;
  const direction = Object.prototype.hasOwnProperty.call(SORT_DIRECTIONS, sortDir)
    ? SORT_DIRECTIONS[sortDir]
    : SORT_DIRECTIONS.ASC;
  return { column, direction };
}

class SuppliersRepository {
  constructor(database) {
    this.database = database;
  }

  async attachCategories(rows, connection = this.database) {
    if (rows.length === 0) {
      return [];
    }

    const ids = rows.map((row) => Number(row.supplier_id));
    const placeholders = ids.map(() => '?').join(', ');

    const [labelRows] = await connection.execute(
      `SELECT supplier_id, category_label
       FROM supplier_categories
       WHERE supplier_id IN (${placeholders})
       ORDER BY category_label ASC`,
      ids
    );

    const labelMap = new Map();
    for (const labelRow of labelRows) {
      const id = Number(labelRow.supplier_id);
      if (!labelMap.has(id)) {
        labelMap.set(id, []);
      }

      labelMap.get(id).push(labelRow.category_label);
    }

    return rows.map((row) => ({
      ...row,
      categories: labelMap.get(Number(row.supplier_id)) || []
    }));
  }

  async list({
    q = null,
    supplierStatus = null,
    categoryLabel = null,
    sortBy = 'supplier_name',
    sortDir = 'ASC',
    limit = 20,
    offset = 0
  }) {
    const likePattern = q ? `%${escapeLike(q)}%` : null;
    const { column, direction } = resolveSort(sortBy, sortDir);

    const filterParams = [
      likePattern, likePattern, likePattern, likePattern, likePattern,
      supplierStatus, supplierStatus,
      categoryLabel, categoryLabel
    ];

    const [countRows] = await this.database.execute(
      `SELECT COUNT(*) AS total
       FROM suppliers AS s
       WHERE (
           ? IS NULL
           OR s.supplier_name LIKE ? ESCAPE '\\\\'
           OR s.phone LIKE ? ESCAPE '\\\\'
           OR s.email LIKE ? ESCAPE '\\\\'
           OR s.address LIKE ? ESCAPE '\\\\'
         )
         AND (? IS NULL OR s.supplier_status = ?)
         AND (
           ? IS NULL
           OR EXISTS (
             SELECT 1
             FROM supplier_categories AS sc
             WHERE sc.supplier_id = s.supplier_id
               AND sc.category_label = ?
           )
         )`,
      filterParams
    );

    const [rows] = await this.database.execute(
      `SELECT s.supplier_id, s.supplier_name, s.phone, s.email, s.address, s.supplier_status, s.created_at, s.updated_at
       FROM suppliers AS s
       WHERE (
           ? IS NULL
           OR s.supplier_name LIKE ? ESCAPE '\\\\'
           OR s.phone LIKE ? ESCAPE '\\\\'
           OR s.email LIKE ? ESCAPE '\\\\'
           OR s.address LIKE ? ESCAPE '\\\\'
         )
         AND (? IS NULL OR s.supplier_status = ?)
         AND (
           ? IS NULL
           OR EXISTS (
             SELECT 1
             FROM supplier_categories AS sc
             WHERE sc.supplier_id = s.supplier_id
               AND sc.category_label = ?
           )
         )
       ORDER BY ${column} ${direction}, s.supplier_id ASC
       LIMIT ? OFFSET ?`,
      [...filterParams, String(limit), String(offset)]
    );

    const enriched = await this.attachCategories(rows);

    return {
      rows: enriched,
      total: Number(countRows[0].total) || 0
    };
  }

  async findById(supplierId, connection = this.database) {
    const [rows] = await connection.execute(
      `SELECT supplier_id, supplier_name, phone, email, address, supplier_status, created_at, updated_at
       FROM suppliers
       WHERE supplier_id = ?
       LIMIT 1`,
      [supplierId]
    );

    if (rows.length === 0) {
      return null;
    }

    const [enriched] = await this.attachCategories(rows, connection);
    return enriched;
  }

  async create({
    supplier_name,
    phone = null,
    email = null,
    address = null,
    supplier_status = 'active',
    categories = []
  }) {
    return withTransaction(this.database, async (connection) => {
      const [result] = await connection.execute(
        `INSERT INTO suppliers (supplier_name, phone, email, address, supplier_status)
         VALUES (?, ?, ?, ?, ?)`,
        [supplier_name, phone, email, address, supplier_status]
      );

      const supplierId = result.insertId;

      for (const label of categories) {
        await connection.execute(
          `INSERT INTO supplier_categories (supplier_id, category_label)
           VALUES (?, ?)`,
          [supplierId, label]
        );
      }

      return this.findById(supplierId, connection);
    });
  }

  async update(supplierId, patch) {
    return withTransaction(this.database, async (connection) => {
      const [existing] = await connection.execute(
        `SELECT supplier_id
         FROM suppliers
         WHERE supplier_id = ?
         FOR UPDATE`,
        [supplierId]
      );

      if (existing.length === 0) {
        return null;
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
        params.push(supplierId);
        await connection.execute(
          `UPDATE suppliers
           SET ${assignments.join(', ')}
           WHERE supplier_id = ?`,
          params
        );
      }

      if (Object.prototype.hasOwnProperty.call(patch, 'categories')) {
        await connection.execute(
          `DELETE FROM supplier_categories
           WHERE supplier_id = ?`,
          [supplierId]
        );

        for (const label of patch.categories) {
          await connection.execute(
            `INSERT INTO supplier_categories (supplier_id, category_label)
             VALUES (?, ?)`,
            [supplierId, label]
          );
        }
      }

      return this.findById(supplierId, connection);
    });
  }

  async archiveIfUnused(supplierId) {
    return withTransaction(this.database, async (connection) => {
      const [existing] = await connection.execute(
        `SELECT supplier_id
         FROM suppliers
         WHERE supplier_id = ?
         FOR UPDATE`,
        [supplierId]
      );

      if (existing.length === 0) {
        return null;
      }

      const [refRows] = await connection.execute(
        `SELECT
           (SELECT COUNT(*) FROM product_variants WHERE preferred_supplier_id = ?) +
           (SELECT COUNT(*) FROM stock_transactions WHERE supplier_id = ?) +
           (SELECT COUNT(*) FROM restock_requests WHERE supplier_id = ?) AS ref_count`,
        [supplierId, supplierId, supplierId]
      );

      if (Number(refRows[0].ref_count) > 0) {
        throw new ApiError(
          409,
          'SUPPLIER_IN_USE',
          'Pemasok masih direferensikan oleh varian produk, transaksi, atau restock.'
        );
      }

      await connection.execute(
        `UPDATE suppliers
         SET supplier_status = 'inactive'
         WHERE supplier_id = ?`,
        [supplierId]
      );

      return this.findById(supplierId, connection);
    });
  }
}

module.exports = {
  SORT_COLUMNS,
  SuppliersRepository
};
