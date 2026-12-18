const { escapeLike } = require('../utils/validation');
const { withTransaction } = require('../utils/transaction');

const SORT_COLUMNS = Object.freeze({
  variant_id: 'v.variant_id',
  sku: 'v.sku',
  product_name: 'p.product_name',
  stock_on_hand: 'v.stock_on_hand',
  safety_stock: 'v.safety_stock',
  unit_price: 'v.unit_price',
  created_at: 'v.created_at',
  updated_at: 'v.updated_at'
});

const SORT_DIRECTIONS = Object.freeze({
  ASC: 'ASC',
  DESC: 'DESC'
});

const UPDATABLE_COLUMNS = Object.freeze({
  category_id: 'category_id',
  preferred_supplier_id: 'preferred_supplier_id',
  sku: 'sku',
  barcode: 'barcode',
  material_name: 'material_name',
  model_name: 'model_name',
  color_or_motif: 'color_or_motif',
  size_label: 'size_label',
  safety_stock: 'safety_stock',
  unit_price: 'unit_price',
  display_tone: 'display_tone',
  variant_status: 'variant_status'
});

const VARIANT_SELECT_SQL = `
  SELECT
    v.variant_id,
    v.product_id,
    p.product_name,
    v.category_id,
    c.category_name,
    v.preferred_supplier_id,
    s.supplier_name,
    v.sku,
    v.barcode,
    v.material_name,
    v.model_name,
    v.color_or_motif,
    v.size_label,
    v.stock_on_hand,
    v.safety_stock,
    v.unit_price,
    v.display_tone,
    v.variant_status,
    v.created_at,
    v.updated_at
  FROM product_variants AS v
  INNER JOIN products AS p ON p.product_id = v.product_id
  INNER JOIN categories AS c ON c.category_id = v.category_id
  LEFT JOIN suppliers AS s ON s.supplier_id = v.preferred_supplier_id
`;

function resolveSort(sortBy, sortDir) {
  const column = Object.prototype.hasOwnProperty.call(SORT_COLUMNS, sortBy)
    ? SORT_COLUMNS[sortBy]
    : SORT_COLUMNS.variant_id;
  const direction = Object.prototype.hasOwnProperty.call(SORT_DIRECTIONS, sortDir)
    ? SORT_DIRECTIONS[sortDir]
    : SORT_DIRECTIONS.ASC;
  return { column, direction };
}

class VariantsRepository {
  constructor(database) {
    this.database = database;
  }

  async list({
    q = null,
    categoryId = null,
    supplierId = null,
    stockState = null,
    variantStatus = null,
    sortBy = 'variant_id',
    sortDir = 'ASC',
    limit = 20,
    offset = 0
  }) {
    const likePattern = q ? `%${escapeLike(q)}%` : null;
    const { column, direction } = resolveSort(sortBy, sortDir);

    const filterParams = [
      likePattern, likePattern, likePattern, likePattern, likePattern, likePattern, likePattern, likePattern,
      categoryId, categoryId,
      supplierId, supplierId,
      stockState, stockState, stockState,
      variantStatus, variantStatus
    ];

    const whereSql = `
      WHERE (
          ? IS NULL
          OR v.sku LIKE ? ESCAPE '\\\\'
          OR v.barcode LIKE ? ESCAPE '\\\\'
          OR p.product_name LIKE ? ESCAPE '\\\\'
          OR v.material_name LIKE ? ESCAPE '\\\\'
          OR v.model_name LIKE ? ESCAPE '\\\\'
          OR v.color_or_motif LIKE ? ESCAPE '\\\\'
          OR v.size_label LIKE ? ESCAPE '\\\\'
        )
        AND (? IS NULL OR v.category_id = ?)
        AND (? IS NULL OR v.preferred_supplier_id = ?)
        AND (
          ? IS NULL
          OR (? = 'low' AND v.stock_on_hand <= v.safety_stock)
          OR (? = 'safe' AND v.stock_on_hand > v.safety_stock)
        )
        AND (? IS NULL OR v.variant_status = ?)
    `;

    const [countRows] = await this.database.execute(
      `SELECT COUNT(*) AS total
       FROM product_variants AS v
       INNER JOIN products AS p ON p.product_id = v.product_id
       ${whereSql}`,
      filterParams
    );

    const [rows] = await this.database.execute(
      `${VARIANT_SELECT_SQL}
       ${whereSql}
       ORDER BY ${column} ${direction}, v.variant_id ASC
       LIMIT ? OFFSET ?`,
      [...filterParams, String(limit), String(offset)]
    );

    return {
      rows,
      total: Number(countRows[0].total) || 0
    };
  }

  async findById(variantId, connection = this.database) {
    const [rows] = await connection.execute(
      `${VARIANT_SELECT_SQL}
       WHERE v.variant_id = ?
       LIMIT 1`,
      [variantId]
    );

    return rows[0] || null;
  }

  async findByProductIds(productIds, connection = this.database) {
    if (productIds.length === 0) {
      return [];
    }

    const placeholders = productIds.map(() => '?').join(', ');
    const [rows] = await connection.execute(
      `${VARIANT_SELECT_SQL}
       WHERE v.product_id IN (${placeholders})
       ORDER BY v.variant_id ASC`,
      productIds
    );

    return rows;
  }

  async findProductState(productId, connection = this.database) {
    const [rows] = await connection.execute(
      `SELECT product_id, is_active
       FROM products
       WHERE product_id = ?
       LIMIT 1`,
      [productId]
    );

    return rows[0] || null;
  }

  async findCategoryState(categoryId, connection = this.database) {
    const [rows] = await connection.execute(
      `SELECT category_id, is_active
       FROM categories
       WHERE category_id = ?
       LIMIT 1`,
      [categoryId]
    );

    return rows[0] || null;
  }

  async findSupplierState(supplierId, connection = this.database) {
    const [rows] = await connection.execute(
      `SELECT supplier_id, supplier_status
       FROM suppliers
       WHERE supplier_id = ?
       LIMIT 1`,
      [supplierId]
    );

    return rows[0] || null;
  }

  async insertVariant(productId, data, connection = this.database) {
    const [result] = await connection.execute(
      `INSERT INTO product_variants (
         product_id,
         category_id,
         preferred_supplier_id,
         sku,
         barcode,
         material_name,
         model_name,
         color_or_motif,
         size_label,
         stock_on_hand,
         safety_stock,
         unit_price,
         display_tone,
         variant_status
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        productId,
        data.category_id,
        data.preferred_supplier_id,
        data.sku,
        data.barcode,
        data.material_name,
        data.model_name,
        data.color_or_motif,
        data.size_label,
        data.stock_on_hand,
        data.safety_stock,
        data.unit_price,
        data.display_tone,
        data.variant_status
      ]
    );

    return result.insertId;
  }

  async create(productId, data) {
    const variantId = await this.insertVariant(productId, data);
    return this.findById(variantId);
  }

  async update(variantId, patch) {
    return withTransaction(this.database, async (connection) => {
      const [existing] = await connection.execute(
        `SELECT variant_id
         FROM product_variants
         WHERE variant_id = ?
         FOR UPDATE`,
        [variantId]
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
        params.push(variantId);
        await connection.execute(
          `UPDATE product_variants
           SET ${assignments.join(', ')}
           WHERE variant_id = ?`,
          params
        );
      }

      return this.findById(variantId, connection);
    });
  }

  async archive(variantId) {
    return withTransaction(this.database, async (connection) => {
      const [existing] = await connection.execute(
        `SELECT variant_id
         FROM product_variants
         WHERE variant_id = ?
         FOR UPDATE`,
        [variantId]
      );

      if (existing.length === 0) {
        return null;
      }

      await connection.execute(
        `UPDATE product_variants
         SET variant_status = 'inactive'
         WHERE variant_id = ?`,
        [variantId]
      );

      return this.findById(variantId, connection);
    });
  }
}

module.exports = {
  SORT_COLUMNS,
  VARIANT_SELECT_SQL,
  VariantsRepository
};
