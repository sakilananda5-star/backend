const { escapeLike } = require('../utils/validation');

const SORT_COLUMNS = Object.freeze({
  occurred_at: 't.occurred_at',
  transaction_id: 't.transaction_id',
  sku: 'v.sku',
  quantity: 'i.quantity',
  transaction_type: 't.transaction_type'
});

const SORT_DIRECTIONS = Object.freeze({
  ASC: 'ASC',
  DESC: 'DESC'
});

function resolveSort(sortBy, sortDir) {
  const column = Object.prototype.hasOwnProperty.call(SORT_COLUMNS, sortBy)
    ? SORT_COLUMNS[sortBy]
    : SORT_COLUMNS.occurred_at;
  const direction = Object.prototype.hasOwnProperty.call(SORT_DIRECTIONS, sortDir)
    ? SORT_DIRECTIONS[sortDir]
    : SORT_DIRECTIONS.DESC;
  return { column, direction };
}

class StockMovementsRepository {
  constructor(database) {
    this.database = database;
  }

  async list({
    transactionType = null,
    variantId = null,
    sku = null,
    performedBy = null,
    from = null,
    to = null,
    referenceCode = null,
    sortBy = 'occurred_at',
    sortDir = 'DESC',
    limit = 20,
    offset = 0
  }) {
    const skuPattern = sku ? `%${escapeLike(sku)}%` : null;
    const refPattern = referenceCode ? `%${escapeLike(referenceCode)}%` : null;
    const { column, direction } = resolveSort(sortBy, sortDir);

    const filterParams = [
      transactionType, transactionType,
      variantId, variantId,
      skuPattern, skuPattern,
      performedBy, performedBy,
      from, from,
      to, to,
      refPattern, refPattern
    ];

    const whereSql = `
      WHERE t.transaction_status = 'confirmed'
        AND (? IS NULL OR t.transaction_type = ?)
        AND (? IS NULL OR i.variant_id = ?)
        AND (? IS NULL OR v.sku LIKE ? ESCAPE '\\\\')
        AND (? IS NULL OR t.performed_by = ?)
        AND (? IS NULL OR t.occurred_at >= ?)
        AND (? IS NULL OR t.occurred_at < DATE_ADD(?, INTERVAL 1 DAY))
        AND (? IS NULL OR t.reference_code LIKE ? ESCAPE '\\\\')
    `;

    const [countRows] = await this.database.execute(
      `SELECT COUNT(*) AS total
       FROM stock_transaction_items AS i
       INNER JOIN stock_transactions AS t ON t.transaction_id = i.transaction_id
       INNER JOIN product_variants AS v ON v.variant_id = i.variant_id
       ${whereSql}`,
      filterParams
    );

    const [rows] = await this.database.execute(
      `SELECT
         t.transaction_id,
         i.transaction_item_id,
         t.occurred_at,
         t.transaction_type,
         p.product_name,
         v.variant_id,
         v.sku,
         i.quantity,
         i.stock_before,
         i.stock_after,
         t.performed_by,
         u.full_name AS performed_by_name,
         t.reference_code,
         COALESCE(i.item_note, t.notes) AS notes
       FROM stock_transaction_items AS i
       INNER JOIN stock_transactions AS t ON t.transaction_id = i.transaction_id
       INNER JOIN product_variants AS v ON v.variant_id = i.variant_id
       INNER JOIN products AS p ON p.product_id = v.product_id
       INNER JOIN users AS u ON u.user_id = t.performed_by
       ${whereSql}
       ORDER BY ${column} ${direction}, t.transaction_id DESC, i.transaction_item_id DESC
       LIMIT ? OFFSET ?`,
      [...filterParams, String(limit), String(offset)]
    );

    return {
      rows,
      total: Number(countRows[0].total) || 0
    };
  }
}

module.exports = {
  SORT_COLUMNS,
  StockMovementsRepository
};
