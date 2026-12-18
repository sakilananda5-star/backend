const { escapeLike } = require('../utils/validation');
const { withTransaction } = require('../utils/transaction');

const SORT_COLUMNS = Object.freeze({
  product_id: 'p.product_id',
  product_name: 'p.product_name',
  is_active: 'p.is_active',
  created_at: 'p.created_at',
  updated_at: 'p.updated_at'
});

const SORT_DIRECTIONS = Object.freeze({
  ASC: 'ASC',
  DESC: 'DESC'
});

const UPDATABLE_COLUMNS = Object.freeze({
  product_name: 'product_name',
  description: 'description',
  is_active: 'is_active'
});

function resolveSort(sortBy, sortDir) {
  const column = Object.prototype.hasOwnProperty.call(SORT_COLUMNS, sortBy)
    ? SORT_COLUMNS[sortBy]
    : SORT_COLUMNS.product_name;
  const direction = Object.prototype.hasOwnProperty.call(SORT_DIRECTIONS, sortDir)
    ? SORT_DIRECTIONS[sortDir]
    : SORT_DIRECTIONS.ASC;
  return { column, direction };
}

class ProductsRepository {
  constructor(database, variantsRepository) {
    this.database = database;
    this.variantsRepository = variantsRepository;
  }

  async attachVariants(products, connection = this.database) {
    if (products.length === 0) {
      return [];
    }

    const productIds = products.map((product) => Number(product.product_id));
    const variantRows = await this.variantsRepository.findByProductIds(productIds, connection);

    const variantMap = new Map();
    for (const row of variantRows) {
      const productId = Number(row.product_id);
      if (!variantMap.has(productId)) {
        variantMap.set(productId, []);
      }

      variantMap.get(productId).push(row);
    }

    return products.map((product) => ({
      ...product,
      variants: variantMap.get(Number(product.product_id)) || []
    }));
  }

  async list({
    q = null,
    categoryId = null,
    stockState = null,
    isActive = null,
    sortBy = 'product_name',
    sortDir = 'ASC',
    limit = 20,
    offset = 0
  }) {
    const likePattern = q ? `%${escapeLike(q)}%` : null;
    const activeFlag = isActive === null ? null : (isActive ? 1 : 0);
    const { column, direction } = resolveSort(sortBy, sortDir);

    const filterParams = [
      likePattern, likePattern, likePattern, likePattern, likePattern,
      categoryId, categoryId,
      stockState, stockState, stockState,
      activeFlag, activeFlag
    ];

    const whereSql = `
      WHERE (
          ? IS NULL
          OR p.product_name LIKE ? ESCAPE '\\\\'
          OR p.description LIKE ? ESCAPE '\\\\'
          OR EXISTS (
            SELECT 1
            FROM product_variants AS pv
            WHERE pv.product_id = p.product_id
              AND (pv.sku LIKE ? ESCAPE '\\\\' OR pv.barcode LIKE ? ESCAPE '\\\\')
          )
        )
        AND (
          ? IS NULL
          OR EXISTS (
            SELECT 1
            FROM product_variants AS pv
            WHERE pv.product_id = p.product_id
              AND pv.category_id = ?
          )
        )
        AND (
          ? IS NULL
          OR (
            ? = 'low'
            AND EXISTS (
              SELECT 1
              FROM product_variants AS pv
              WHERE pv.product_id = p.product_id
                AND pv.stock_on_hand <= pv.safety_stock
            )
          )
          OR (
            ? = 'safe'
            AND EXISTS (
              SELECT 1
              FROM product_variants AS pv
              WHERE pv.product_id = p.product_id
            )
            AND NOT EXISTS (
              SELECT 1
              FROM product_variants AS pv
              WHERE pv.product_id = p.product_id
                AND pv.stock_on_hand <= pv.safety_stock
            )
          )
        )
        AND (? IS NULL OR p.is_active = ?)
    `;

    const [countRows] = await this.database.execute(
      `SELECT COUNT(*) AS total
       FROM products AS p
       ${whereSql}`,
      filterParams
    );

    const [rows] = await this.database.execute(
      `SELECT p.product_id, p.product_name, p.description, p.is_active, p.created_at, p.updated_at
       FROM products AS p
       ${whereSql}
       ORDER BY ${column} ${direction}, p.product_id ASC
       LIMIT ? OFFSET ?`,
      [...filterParams, String(limit), String(offset)]
    );

    const enriched = await this.attachVariants(rows);

    return {
      rows: enriched,
      total: Number(countRows[0].total) || 0
    };
  }

  async findById(productId, connection = this.database) {
    const [rows] = await connection.execute(
      `SELECT product_id, product_name, description, is_active, created_at, updated_at
       FROM products
       WHERE product_id = ?
       LIMIT 1`,
      [productId]
    );

    if (rows.length === 0) {
      return null;
    }

    const [enriched] = await this.attachVariants(rows, connection);
    return enriched;
  }

  async create({ product_name, description = null, is_active = true, variants = [] }) {
    return withTransaction(this.database, async (connection) => {
      const [result] = await connection.execute(
        `INSERT INTO products (product_name, description, is_active)
         VALUES (?, ?, ?)`,
        [product_name, description, is_active ? 1 : 0]
      );

      const productId = result.insertId;

      for (const variant of variants) {
        await this.variantsRepository.insertVariant(productId, variant, connection);
      }

      return this.findById(productId, connection);
    });
  }

  async update(productId, patch) {
    const assignments = [];
    const params = [];

    for (const [key, columnName] of Object.entries(UPDATABLE_COLUMNS)) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        assignments.push(`${columnName} = ?`);
        params.push(key === 'is_active' ? (patch[key] ? 1 : 0) : patch[key]);
      }
    }

    if (assignments.length === 0) {
      return this.findById(productId);
    }

    params.push(productId);

    const [result] = await this.database.execute(
      `UPDATE products
       SET ${assignments.join(', ')}
       WHERE product_id = ?`,
      params
    );

    if (result.affectedRows === 0) {
      return null;
    }

    return this.findById(productId);
  }

  async archive(productId) {
    return withTransaction(this.database, async (connection) => {
      const [existing] = await connection.execute(
        `SELECT product_id
         FROM products
         WHERE product_id = ?
         FOR UPDATE`,
        [productId]
      );

      if (existing.length === 0) {
        return null;
      }

      await connection.execute(
        `UPDATE products
         SET is_active = 0
         WHERE product_id = ?`,
        [productId]
      );

      await connection.execute(
        `UPDATE product_variants
         SET variant_status = 'inactive'
         WHERE product_id = ?`,
        [productId]
      );

      return this.findById(productId, connection);
    });
  }
}

module.exports = {
  ProductsRepository,
  SORT_COLUMNS
};
