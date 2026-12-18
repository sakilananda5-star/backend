class ReportsRepository {
  constructor(database) {
    this.database = database;
  }

  async getStockPosition({ categoryId = null, supplierId = null, stockState = null }) {
    const params = [
      categoryId, categoryId,
      supplierId, supplierId,
      stockState, stockState, stockState
    ];

    const [rows] = await this.database.execute(
      `SELECT
         v.variant_id,
         v.sku,
         p.product_name,
         v.category_id,
         c.category_name,
         v.preferred_supplier_id AS supplier_id,
         s.supplier_name,
         v.stock_on_hand,
         v.safety_stock,
         v.unit_price,
         (v.stock_on_hand * v.unit_price) AS inventory_value,
         v.variant_status
       FROM product_variants AS v
       INNER JOIN products AS p ON p.product_id = v.product_id
       INNER JOIN categories AS c ON c.category_id = v.category_id
       LEFT JOIN suppliers AS s ON s.supplier_id = v.preferred_supplier_id
       WHERE (? IS NULL OR v.category_id = ?)
         AND (? IS NULL OR v.preferred_supplier_id = ?)
         AND (
           ? IS NULL
           OR (? = 'low' AND v.stock_on_hand <= v.safety_stock)
           OR (? = 'safe' AND v.stock_on_hand > v.safety_stock)
         )
       ORDER BY v.sku ASC, v.variant_id ASC`,
      params
    );

    return rows;
  }

  async getMovementReport({
    from = null,
    to = null,
    transactionType = null,
    variantId = null,
    performedBy = null
  }) {
    const params = [
      from, from,
      to, to,
      transactionType, transactionType,
      variantId, variantId,
      performedBy, performedBy
    ];

    const whereSql = `
      WHERE t.transaction_status = 'confirmed'
        AND (? IS NULL OR t.occurred_at >= ?)
        AND (? IS NULL OR t.occurred_at < DATE_ADD(?, INTERVAL 1 DAY))
        AND (? IS NULL OR t.transaction_type = ?)
        AND (? IS NULL OR i.variant_id = ?)
        AND (? IS NULL OR t.performed_by = ?)
    `;

    const [rows] = await this.database.execute(
      `SELECT
         t.transaction_id,
         i.transaction_item_id,
         t.occurred_at,
         t.transaction_type,
         t.reference_code,
         p.product_name,
         v.variant_id,
         v.sku,
         i.quantity,
         i.stock_before,
         i.stock_after,
         t.performed_by,
         u.full_name AS performed_by_name,
         COALESCE(i.item_note, t.notes) AS notes
       FROM stock_transaction_items AS i
       INNER JOIN stock_transactions AS t ON t.transaction_id = i.transaction_id
       INNER JOIN product_variants AS v ON v.variant_id = i.variant_id
       INNER JOIN products AS p ON p.product_id = v.product_id
       INNER JOIN users AS u ON u.user_id = t.performed_by
       ${whereSql}
       ORDER BY t.occurred_at DESC, t.transaction_id DESC, i.transaction_item_id DESC`,
      params
    );

    const [daily] = await this.database.execute(
      `SELECT
         DATE_FORMAT(t.occurred_at, '%Y-%m-%d') AS movement_date,
         COALESCE(SUM(CASE WHEN t.transaction_type = 'stock_in' THEN i.quantity ELSE 0 END), 0) AS inbound_quantity,
         COALESCE(SUM(CASE WHEN t.transaction_type = 'stock_out' THEN i.quantity ELSE 0 END), 0) AS outbound_quantity
       FROM stock_transaction_items AS i
       INNER JOIN stock_transactions AS t ON t.transaction_id = i.transaction_id
       ${whereSql}
       GROUP BY DATE(t.occurred_at)
       ORDER BY DATE(t.occurred_at) ASC`,
      params
    );

    return { rows, daily };
  }
}

module.exports = {
  ReportsRepository
};
