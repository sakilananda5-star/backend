const ApiError = require('../utils/ApiError');
const { escapeLike } = require('../utils/validation');
const { withTransaction } = require('../utils/transaction');
const { emitLowStockNotifications } = require('./stock-transactions.repository');

const SORT_COLUMNS = Object.freeze({
  opname_id: 'o.opname_id',
  occurred_at: 'o.occurred_at',
  reference_code: 'o.reference_code',
  opname_status: 'o.opname_status',
  created_at: 'o.created_at'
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

class StockOpnamesRepository {
  constructor(database) {
    this.database = database;
  }

  async attachItems(opnames, connection = this.database) {
    if (opnames.length === 0) {
      return [];
    }

    const ids = opnames.map((row) => Number(row.opname_id));
    const placeholders = ids.map(() => '?').join(', ');

    const [itemRows] = await connection.execute(
      `SELECT
         i.opname_item_id,
         i.opname_id,
         i.variant_id,
         v.sku,
         p.product_name,
         i.adjustment_transaction_item_id,
         i.system_quantity,
         i.physical_quantity,
         i.difference_value,
         i.reason
       FROM stock_opname_items AS i
       INNER JOIN product_variants AS v ON v.variant_id = i.variant_id
       INNER JOIN products AS p ON p.product_id = v.product_id
       WHERE i.opname_id IN (${placeholders})
       ORDER BY i.opname_item_id ASC`,
      ids
    );

    const itemMap = new Map();
    for (const row of itemRows) {
      const id = Number(row.opname_id);
      if (!itemMap.has(id)) {
        itemMap.set(id, []);
      }
      itemMap.get(id).push(row);
    }

    return opnames.map((row) => ({
      ...row,
      items: itemMap.get(Number(row.opname_id)) || []
    }));
  }

  async list({
    opnameStatus = null,
    performedBy = null,
    from = null,
    to = null,
    referenceCode = null,
    sortBy = 'occurred_at',
    sortDir = 'DESC',
    limit = 20,
    offset = 0
  }) {
    const refPattern = referenceCode ? `%${escapeLike(referenceCode)}%` : null;
    const { column, direction } = resolveSort(sortBy, sortDir);

    const filterParams = [
      opnameStatus, opnameStatus,
      performedBy, performedBy,
      from, from,
      to, to,
      refPattern, refPattern
    ];

    const whereSql = `
      WHERE (? IS NULL OR o.opname_status = ?)
        AND (? IS NULL OR o.performed_by = ?)
        AND (? IS NULL OR o.occurred_at >= ?)
        AND (? IS NULL OR o.occurred_at < DATE_ADD(?, INTERVAL 1 DAY))
        AND (? IS NULL OR o.reference_code LIKE ? ESCAPE '\\\\')
    `;

    const [countRows] = await this.database.execute(
      `SELECT COUNT(*) AS total
       FROM stock_opnames AS o
       ${whereSql}`,
      filterParams
    );

    const [rows] = await this.database.execute(
      `SELECT
         o.opname_id,
         o.reference_code,
         o.performed_by,
         u.full_name AS performed_by_name,
         o.opname_status,
         o.occurred_at,
         o.notes,
         o.created_at
       FROM stock_opnames AS o
       INNER JOIN users AS u ON u.user_id = o.performed_by
       ${whereSql}
       ORDER BY ${column} ${direction}, o.opname_id DESC
       LIMIT ? OFFSET ?`,
      [...filterParams, String(limit), String(offset)]
    );

    const enriched = await this.attachItems(rows);

    return {
      rows: enriched,
      total: Number(countRows[0].total) || 0
    };
  }

  async findById(opnameId, connection = this.database) {
    const [rows] = await connection.execute(
      `SELECT
         o.opname_id,
         o.reference_code,
         o.performed_by,
         u.full_name AS performed_by_name,
         o.opname_status,
         o.occurred_at,
         o.notes,
         o.created_at
       FROM stock_opnames AS o
       INNER JOIN users AS u ON u.user_id = o.performed_by
       WHERE o.opname_id = ?
       LIMIT 1`,
      [opnameId]
    );

    if (rows.length === 0) {
      return null;
    }

    const [enriched] = await this.attachItems(rows, connection);
    return enriched;
  }

  async create({ reference_code, performed_by, occurred_at, notes = null, items }) {
    return withTransaction(this.database, async (connection) => {
      const variantIds = [...items].map((item) => item.variant_id).sort((a, b) => a - b);
      const placeholders = variantIds.map(() => '?').join(', ');

      const [variants] = await connection.execute(
        `SELECT variant_id, sku, stock_on_hand, variant_status
         FROM product_variants
         WHERE variant_id IN (${placeholders})`,
        variantIds
      );

      const variantMap = new Map(variants.map((row) => [Number(row.variant_id), row]));
      for (const item of items) {
        const variant = variantMap.get(item.variant_id);
        if (!variant) {
          throw new ApiError(422, 'INVALID_VARIANT', 'Varian produk tidak ditemukan.');
        }
        if (variant.variant_status !== 'active') {
          throw new ApiError(422, 'INACTIVE_VARIANT', `Varian ${variant.sku} berstatus nonaktif.`);
        }
      }

      const [headerResult] = await connection.execute(
        `INSERT INTO stock_opnames (
           reference_code,
           performed_by,
           opname_status,
           occurred_at,
           notes
         )
         VALUES (?, ?, 'draft', ?, ?)`,
        [reference_code, performed_by, occurred_at, notes]
      );

      const opnameId = headerResult.insertId;

      for (const item of items) {
        const variant = variantMap.get(item.variant_id);
        const systemQty = Number(variant.stock_on_hand);
        const difference = item.physical_quantity - systemQty;

        await connection.execute(
          `INSERT INTO stock_opname_items (
             opname_id,
             variant_id,
             system_quantity,
             physical_quantity,
             difference_value,
             reason
           )
           VALUES (?, ?, ?, ?, ?, ?)`,
          [opnameId, item.variant_id, systemQty, item.physical_quantity, difference, item.reason]
        );
      }

      return this.findById(opnameId, connection);
    });
  }

  async updateDraft(opnameId, patch) {
    return withTransaction(this.database, async (connection) => {
      const [headers] = await connection.execute(
        `SELECT opname_id, opname_status
         FROM stock_opnames
         WHERE opname_id = ?
         FOR UPDATE`,
        [opnameId]
      );

      if (headers.length === 0) {
        return null;
      }

      if (headers[0].opname_status !== 'draft') {
        throw new ApiError(409, 'INVALID_OPNAME_STATE', 'Hanya sesi opname berstatus draft yang dapat diubah.');
      }

      const assignments = [];
      const params = [];

      if (Object.prototype.hasOwnProperty.call(patch, 'occurred_at')) {
        assignments.push('occurred_at = ?');
        params.push(patch.occurred_at);
      }

      if (Object.prototype.hasOwnProperty.call(patch, 'notes')) {
        assignments.push('notes = ?');
        params.push(patch.notes);
      }

      if (assignments.length > 0) {
        params.push(opnameId);
        await connection.execute(
          `UPDATE stock_opnames
           SET ${assignments.join(', ')}
           WHERE opname_id = ?`,
          params
        );
      }

      if (Object.prototype.hasOwnProperty.call(patch, 'items')) {
        const variantIds = [...patch.items].map((item) => item.variant_id).sort((a, b) => a - b);
        const placeholders = variantIds.map(() => '?').join(', ');

        const [variants] = await connection.execute(
          `SELECT variant_id, sku, stock_on_hand, variant_status
           FROM product_variants
           WHERE variant_id IN (${placeholders})`,
          variantIds
        );

        const variantMap = new Map(variants.map((row) => [Number(row.variant_id), row]));
        for (const item of patch.items) {
          const variant = variantMap.get(item.variant_id);
          if (!variant) {
            throw new ApiError(422, 'INVALID_VARIANT', 'Varian produk tidak ditemukan.');
          }
          if (variant.variant_status !== 'active') {
            throw new ApiError(422, 'INACTIVE_VARIANT', `Varian ${variant.sku} berstatus nonaktif.`);
          }
        }

        await connection.execute(
          `DELETE FROM stock_opname_items
           WHERE opname_id = ?`,
          [opnameId]
        );

        for (const item of patch.items) {
          const variant = variantMap.get(item.variant_id);
          const systemQty = Number(variant.stock_on_hand);
          const difference = item.physical_quantity - systemQty;

          await connection.execute(
            `INSERT INTO stock_opname_items (
               opname_id,
               variant_id,
               system_quantity,
               physical_quantity,
               difference_value,
               reason
             )
             VALUES (?, ?, ?, ?, ?, ?)`,
            [opnameId, item.variant_id, systemQty, item.physical_quantity, difference, item.reason]
          );
        }
      }

      return this.findById(opnameId, connection);
    });
  }

  async confirm(opnameId, actorUserId) {
    return withTransaction(this.database, async (connection) => {
      const [headers] = await connection.execute(
        `SELECT opname_id, reference_code, opname_status, occurred_at, notes
         FROM stock_opnames
         WHERE opname_id = ?
         FOR UPDATE`,
        [opnameId]
      );

      if (headers.length === 0) {
        return null;
      }

      const header = headers[0];
      if (header.opname_status !== 'draft') {
        throw new ApiError(
          409,
          'INVALID_OPNAME_STATE',
          'Hanya sesi opname berstatus draft yang dapat dikonfirmasi.'
        );
      }

      const [items] = await connection.execute(
        `SELECT opname_item_id, variant_id, physical_quantity, reason
         FROM stock_opname_items
         WHERE opname_id = ?
         ORDER BY variant_id ASC`,
        [opnameId]
      );

      if (items.length === 0) {
        throw new ApiError(422, 'EMPTY_ITEMS', 'Sesi opname tidak memiliki item hitung.');
      }

      const variantIds = items.map((item) => Number(item.variant_id));
      const placeholders = variantIds.map(() => '?').join(', ');

      const [lockedVariants] = await connection.execute(
        `SELECT variant_id, sku, stock_on_hand, safety_stock, variant_status
         FROM product_variants
         WHERE variant_id IN (${placeholders})
         ORDER BY variant_id ASC
         FOR UPDATE`,
        variantIds
      );

      const variantMap = new Map(lockedVariants.map((row) => [Number(row.variant_id), row]));
      const reconciled = [];

      for (const item of items) {
        const variant = variantMap.get(Number(item.variant_id));
        if (!variant) {
          throw new ApiError(422, 'INVALID_VARIANT', 'Varian produk pada opname tidak ditemukan.');
        }

        const systemQty = Number(variant.stock_on_hand);
        const physicalQty = Number(item.physical_quantity);
        const difference = physicalQty - systemQty;

        reconciled.push({
          ...item,
          variant,
          system_quantity: systemQty,
          physical_quantity: physicalQty,
          difference_value: difference
        });
      }

      const adjustedItems = reconciled.filter((item) => item.difference_value !== 0);
      let adjustmentTransactionId = null;

      if (adjustedItems.length > 0) {
        const [txResult] = await connection.execute(
          `INSERT INTO stock_transactions (
             transaction_type,
             reference_code,
             supplier_id,
             performed_by,
             transaction_status,
             occurred_at,
             notes
           )
           VALUES ('stock_adjustment', ?, NULL, ?, 'confirmed', ?, ?)`,
          [
            header.reference_code,
            actorUserId,
            header.occurred_at,
            header.notes || `Penyesuaian stock opname ${header.reference_code}`
          ]
        );

        adjustmentTransactionId = txResult.insertId;
      }

      const lowStockTriggered = [];

      for (const item of reconciled) {
        let adjustmentItemId = null;

        if (item.difference_value !== 0) {
          const signedDiff = item.difference_value > 0
            ? `+${item.difference_value}`
            : String(item.difference_value);

          const [txItemResult] = await connection.execute(
            `INSERT INTO stock_transaction_items (
               transaction_id,
               variant_id,
               quantity,
               unit_price,
               stock_before,
               stock_after,
               item_note
             )
             VALUES (?, ?, ?, NULL, ?, ?, ?)`,
            [
              adjustmentTransactionId,
              item.variant.variant_id,
              Math.abs(item.difference_value),
              item.system_quantity,
              item.physical_quantity,
              item.reason || `Penyesuaian stok opname (${signedDiff} unit)`
            ]
          );

          adjustmentItemId = txItemResult.insertId;

          await connection.execute(
            `UPDATE product_variants
             SET stock_on_hand = ?
             WHERE variant_id = ?`,
            [item.physical_quantity, item.variant.variant_id]
          );

          if (item.physical_quantity <= Number(item.variant.safety_stock)) {
            lowStockTriggered.push({
              variant_id: item.variant.variant_id,
              sku: item.variant.sku,
              stock_after: item.physical_quantity,
              safety_stock: Number(item.variant.safety_stock)
            });
          }
        }

        await connection.execute(
          `UPDATE stock_opname_items
           SET system_quantity = ?,
               difference_value = ?,
               adjustment_transaction_item_id = ?
           WHERE opname_item_id = ?`,
          [
            item.system_quantity,
            item.difference_value,
            adjustmentItemId,
            item.opname_item_id
          ]
        );
      }

      await connection.execute(
        `UPDATE stock_opnames
         SET opname_status = 'confirmed'
         WHERE opname_id = ?`,
        [opnameId]
      );

      await emitLowStockNotifications(connection, lowStockTriggered);

      return this.findById(opnameId, connection);
    });
  }
}

module.exports = {
  SORT_COLUMNS,
  StockOpnamesRepository
};
