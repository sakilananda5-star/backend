class DashboardRepository {
  constructor(database) {
    this.database = database;
  }

  async getInventorySummary() {
    const [rows] = await this.database.execute(
      `SELECT
         COALESCE(SUM(stock_on_hand), 0) AS total_units,
         COUNT(*) AS variant_count,
         COALESCE(SUM(stock_on_hand <= safety_stock), 0) AS low_stock_variant_count,
         COALESCE(SUM(stock_on_hand * unit_price), 0) AS inventory_value
       FROM product_variants`
    );

    return rows[0];
  }

  async getLowStockVariants() {
    const [rows] = await this.database.execute(
      `SELECT sku, stock_on_hand, safety_stock
       FROM product_variants
       WHERE stock_on_hand <= safety_stock
       ORDER BY stock_on_hand ASC, variant_id ASC
       LIMIT 10`
    );

    return rows;
  }

 async getMovementSummary(from, to) {
    const conditions = ["t.transaction_status = 'confirmed'"];
    const params = [];

    if (from) {
      conditions.push('t.occurred_at >= ?');
      params.push(from);
    }
    if (to) {
      conditions.push('t.occurred_at < DATE_ADD(?, INTERVAL 1 DAY)');
      params.push(to);
    }

    const whereClause = conditions.join(' AND ');

    const [rows] = await this.database.execute(
      `SELECT
         COALESCE(SUM(CASE WHEN t.transaction_type = 'stock_in' THEN i.quantity ELSE 0 END), 0) AS inbound_quantity,
         COALESCE(SUM(CASE WHEN t.transaction_type = 'stock_out' THEN i.quantity ELSE 0 END), 0) AS outbound_quantity
       FROM stock_transactions AS t
       INNER JOIN stock_transaction_items AS i ON i.transaction_id = t.transaction_id
       WHERE ${whereClause}`,
      params
    );

    const [daily] = await this.database.execute(
      `SELECT
         DATE_FORMAT(t.occurred_at, '%Y-%m-%d') AS movement_date,
         COALESCE(SUM(CASE WHEN t.transaction_type = 'stock_in' THEN i.quantity ELSE 0 END), 0) AS inbound_quantity,
         COALESCE(SUM(CASE WHEN t.transaction_type = 'stock_out' THEN i.quantity ELSE 0 END), 0) AS outbound_quantity
       FROM stock_transactions AS t
       INNER JOIN stock_transaction_items AS i ON i.transaction_id = t.transaction_id
       WHERE ${whereClause}
       GROUP BY DATE_FORMAT(t.occurred_at, '%Y-%m-%d')
       ORDER BY movement_date ASC`,
      params
    );

    return {
      totals: rows[0],
      daily
    };
  }
}

module.exports = {
  DashboardRepository
};
class DashboardRepository {
  constructor(database) {
    this.database = database;
  }

  async getInventorySummary() {
    const [rows] = await this.database.execute(
      `SELECT
         COALESCE(SUM(stock_on_hand), 0) AS total_units,
         COUNT(*) AS variant_count,
         COALESCE(SUM(stock_on_hand <= safety_stock), 0) AS low_stock_variant_count,
         COALESCE(SUM(stock_on_hand * unit_price), 0) AS inventory_value
       FROM product_variants`
    );

    return rows[0];
  }

  async getLowStockVariants() {
    const [rows] = await this.database.execute(
      `SELECT sku, stock_on_hand, safety_stock
       FROM product_variants
       WHERE stock_on_hand <= safety_stock
       ORDER BY stock_on_hand ASC, variant_id ASC
       LIMIT 10`
    );

    return rows;
  }

  async getMovementSummary(from, to) {
    const [rows] = await this.database.execute(
      `SELECT
         COALESCE(SUM(CASE WHEN t.transaction_type = 'stock_in' THEN i.quantity ELSE 0 END), 0)
           AS inbound_quantity,
         COALESCE(SUM(CASE WHEN t.transaction_type = 'stock_out' THEN i.quantity ELSE 0 END), 0)
           AS outbound_quantity
       FROM stock_transactions AS t
       INNER JOIN stock_transaction_items AS i ON i.transaction_id = t.transaction_id
       WHERE t.transaction_status = 'confirmed'
         AND (? IS NULL OR t.occurred_at >= ?)
         AND (? IS NULL OR t.occurred_at < DATE_ADD(?, INTERVAL 1 DAY))`,
      [from, from, to, to]
    );

    const [daily] = await this.database.execute(
      `SELECT
         DATE_FORMAT(t.occurred_at, '%Y-%m-%d') AS movement_date,
         COALESCE(SUM(CASE WHEN t.transaction_type = 'stock_in' THEN i.quantity ELSE 0 END), 0)
           AS inbound_quantity,
         COALESCE(SUM(CASE WHEN t.transaction_type = 'stock_out' THEN i.quantity ELSE 0 END), 0)
           AS outbound_quantity
       FROM stock_transactions AS t
       INNER JOIN stock_transaction_items AS i ON i.transaction_id = t.transaction_id
       WHERE t.transaction_status = 'confirmed'
         AND (? IS NULL OR t.occurred_at >= ?)
         AND (? IS NULL OR t.occurred_at < DATE_ADD(?, INTERVAL 1 DAY))
       GROUP BY DATE(t.occurred_at)
       ORDER BY DATE(t.occurred_at) ASC`,
      [from, from, to, to]
    );

    return {
      totals: rows[0],
      daily
    };
  }
}

module.exports = {
  DashboardRepository
};
