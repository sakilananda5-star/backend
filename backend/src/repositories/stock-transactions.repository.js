const ApiError = require('../utils/ApiError');
const { escapeLike } = require('../utils/validation');
const { withTransaction } = require('../utils/transaction');

const SORT_COLUMNS = Object.freeze({
  transaction_id: 't.transaction_id',
  occurred_at: 't.occurred_at',
  reference_code: 't.reference_code',
  transaction_type: 't.transaction_type',
  transaction_status: 't.transaction_status',
  created_at: 't.created_at'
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

async function emitLowStockNotifications(connection, lowStockVariants) {
  if (lowStockVariants.length === 0) {
    return;
  }

  const [owners] = await connection.execute(
    `SELECT user_id
     FROM users
     WHERE role_name = 'Owner' AND account_status = 'active'`
  );

  for (const owner of owners) {
    for (const variant of lowStockVariants) {
      await connection.execute(
        `INSERT INTO notifications (
           user_id,
           variant_id,
           notification_channel,
           notification_title,
           notification_message,
           delivery_status
         )
         VALUES (?, ?, 'in_app', ?, ?, 'sent')`,
        [
          owner.user_id,
          variant.variant_id,
          `Stok rendah: ${variant.sku}`,
          `Stok ${variant.sku} saat ini ${variant.stock_after} unit (batas aman ${variant.safety_stock} unit).`
        ]
      );
    }
  }
}

class StockTransactionsRepository {
  constructor(database) {
    this.database = database;
  }

  async attachItems(transactions, connection = this.database) {
    if (transactions.length === 0) {
      return [];
    }

    const ids = transactions.map((tx) => Number(tx.transaction_id));
    const placeholders = ids.map(() => '?').join(', ');

    const [itemRows] = await connection.execute(
      `SELECT
         i.transaction_item_id,
         i.transaction_id,
         i.variant_id,
         v.sku,
         p.product_name,
         i.quantity,
         i.unit_price,
         i.stock_before,
         i.stock_after,
         i.item_note
       FROM stock_transaction_items AS i
       INNER JOIN product_variants AS v ON v.variant_id = i.variant_id
       INNER JOIN products AS p ON p.product_id = v.product_id
       WHERE i.transaction_id IN (${placeholders})
       ORDER BY i.transaction_item_id ASC`,
      ids
    );

    const itemMap = new Map();
    for (const row of itemRows) {
      const txId = Number(row.transaction_id);
      if (!itemMap.has(txId)) {
        itemMap.set(txId, []);
      }
      itemMap.get(txId).push(row);
    }

    return transactions.map((tx) => ({
      ...tx,
      items: itemMap.get(Number(tx.transaction_id)) || []
    }));
  }

  async list({
    transactionType = null,
    transactionStatus = null,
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
      transactionStatus, transactionStatus,
      performedBy, performedBy,
      from, from,
      to, to,
      refPattern, refPattern,
      variantId, variantId,
      skuPattern, skuPattern
    ];

    const whereSql = `
      WHERE (? IS NULL OR t.transaction_type = ?)
        AND (? IS NULL OR t.transaction_status = ?)
        AND (? IS NULL OR t.performed_by = ?)
        AND (? IS NULL OR t.occurred_at >= ?)
        AND (? IS NULL OR t.occurred_at < DATE_ADD(?, INTERVAL 1 DAY))
        AND (? IS NULL OR t.reference_code LIKE ? ESCAPE '\\\\')
        AND (
          ? IS NULL
          OR EXISTS (
            SELECT 1
            FROM stock_transaction_items AS sti
            WHERE sti.transaction_id = t.transaction_id
              AND sti.variant_id = ?
          )
        )
        AND (
          ? IS NULL
          OR EXISTS (
            SELECT 1
            FROM stock_transaction_items AS sti
            INNER JOIN product_variants AS pv ON pv.variant_id = sti.variant_id
            WHERE sti.transaction_id = t.transaction_id
              AND pv.sku LIKE ? ESCAPE '\\\\'
          )
        )
    `;

    const [countRows] = await this.database.execute(
      `SELECT COUNT(*) AS total
       FROM stock_transactions AS t
       ${whereSql}`,
      filterParams
    );

    const [rows] = await this.database.execute(
      `SELECT
         t.transaction_id,
         t.transaction_type,
         t.reference_code,
         t.supplier_id,
         s.supplier_name,
         t.performed_by,
         u.full_name AS performed_by_name,
         t.transaction_status,
         t.occurred_at,
         t.notes,
         t.created_at,
         t.updated_at
       FROM stock_transactions AS t
       INNER JOIN users AS u ON u.user_id = t.performed_by
       LEFT JOIN suppliers AS s ON s.supplier_id = t.supplier_id
       ${whereSql}
       ORDER BY ${column} ${direction}, t.transaction_id DESC
       LIMIT ? OFFSET ?`,
      [...filterParams, String(limit), String(offset)]
    );

    const enriched = await this.attachItems(rows);

    return {
      rows: enriched,
      total: Number(countRows[0].total) || 0
    };
  }

  async findById(transactionId, connection = this.database) {
    const [rows] = await connection.execute(
      `SELECT
         t.transaction_id,
         t.transaction_type,
         t.reference_code,
         t.supplier_id,
         s.supplier_name,
         t.performed_by,
         u.full_name AS performed_by_name,
         t.transaction_status,
         t.occurred_at,
         t.notes,
         t.created_at,
         t.updated_at
       FROM stock_transactions AS t
       INNER JOIN users AS u ON u.user_id = t.performed_by
       LEFT JOIN suppliers AS s ON s.supplier_id = t.supplier_id
       WHERE t.transaction_id = ?
       LIMIT 1`,
      [transactionId]
    );

    if (rows.length === 0) {
      return null;
    }

    const [enriched] = await this.attachItems(rows, connection);
    return enriched;
  }

  async applyConfirmation(connection, transactionId, transactionType, items) {
    const sortedItems = [...items].sort((a, b) => Number(a.variant_id) - Number(b.variant_id));
    const variantIds = sortedItems.map((item) => Number(item.variant_id));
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
    const lowStockTriggered = [];

    for (const item of sortedItems) {
      const variant = variantMap.get(Number(item.variant_id));
      if (!variant) {
        throw new ApiError(422, 'INVALID_VARIANT', 'Varian produk pada transaksi tidak ditemukan.');
      }

      if (variant.variant_status !== 'active') {
        throw new ApiError(422, 'INACTIVE_VARIANT', `Varian ${variant.sku} berstatus nonaktif.`);
      }

      const stockBefore = Number(variant.stock_on_hand);
      const quantity = Number(item.quantity);
      const stockAfter = transactionType === 'stock_in'
        ? stockBefore + quantity
        : stockBefore - quantity;

      if (stockAfter < 0) {
        throw new ApiError(409, 'INSUFFICIENT_STOCK', 'Stok tidak mencukupi untuk transaksi.');
      }

      await connection.execute(
        `UPDATE product_variants
         SET stock_on_hand = ?
         WHERE variant_id = ?`,
        [stockAfter, variant.variant_id]
      );

      await connection.execute(
        `UPDATE stock_transaction_items
         SET stock_before = ?, stock_after = ?
         WHERE transaction_item_id = ?`,
        [stockBefore, stockAfter, item.transaction_item_id]
      );

      if (stockAfter <= Number(variant.safety_stock)) {
        lowStockTriggered.push({
          variant_id: variant.variant_id,
          sku: variant.sku,
          stock_after: stockAfter,
          safety_stock: Number(variant.safety_stock)
        });
      }
    }

    await connection.execute(
      `UPDATE stock_transactions
       SET transaction_status = 'confirmed'
       WHERE transaction_id = ?`,
      [transactionId]
    );

    await emitLowStockNotifications(connection, lowStockTriggered);
  }

  async create({
    transaction_type,
    reference_code,
    supplier_id = null,
    performed_by,
    occurred_at,
    notes = null,
    items,
    confirm = false
  }) {
    return withTransaction(this.database, async (connection) => {
      if (supplier_id !== null) {
        const [suppliers] = await connection.execute(
          `SELECT supplier_id, supplier_status
           FROM suppliers
           WHERE supplier_id = ?
           LIMIT 1`,
          [supplier_id]
        );

        if (suppliers.length === 0 || suppliers[0].supplier_status !== 'active') {
          throw new ApiError(422, 'INVALID_SUPPLIER', 'Pemasok harus merujuk pemasok aktif yang valid.');
        }
      }

      const sortedIds = [...items].map((item) => item.variant_id).sort((a, b) => a - b);
      const placeholders = sortedIds.map(() => '?').join(', ');
      const [variants] = await connection.execute(
        `SELECT variant_id, sku, variant_status
         FROM product_variants
         WHERE variant_id IN (${placeholders})`,
        sortedIds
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
        `INSERT INTO stock_transactions (
           transaction_type,
           reference_code,
           supplier_id,
           performed_by,
           transaction_status,
           occurred_at,
           notes
         )
         VALUES (?, ?, ?, ?, 'draft', ?, ?)`,
        [transaction_type, reference_code, supplier_id, performed_by, occurred_at, notes]
      );

      const transactionId = headerResult.insertId;
      const insertedItems = [];

      for (const item of items) {
        const [itemResult] = await connection.execute(
          `INSERT INTO stock_transaction_items (
             transaction_id,
             variant_id,
             quantity,
             unit_price,
             item_note
           )
           VALUES (?, ?, ?, ?, ?)`,
          [transactionId, item.variant_id, item.quantity, item.unit_price, item.item_note]
        );

        insertedItems.push({
          transaction_item_id: itemResult.insertId,
          variant_id: item.variant_id,
          quantity: item.quantity
        });
      }

      if (confirm) {
        await this.applyConfirmation(connection, transactionId, transaction_type, insertedItems);
      }

      return this.findById(transactionId, connection);
    });
  }

  async confirm(transactionId) {
    return withTransaction(this.database, async (connection) => {
      const [headers] = await connection.execute(
        `SELECT transaction_id, transaction_type, transaction_status
         FROM stock_transactions
         WHERE transaction_id = ?
         FOR UPDATE`,
        [transactionId]
      );

      if (headers.length === 0) {
        return null;
      }

      const header = headers[0];
      if (header.transaction_status !== 'draft') {
        throw new ApiError(
          409,
          'INVALID_TRANSACTION_STATE',
          'Hanya transaksi berstatus draft yang dapat dikonfirmasi.'
        );
      }

      if (header.transaction_type !== 'stock_in' && header.transaction_type !== 'stock_out') {
        throw new ApiError(
          409,
          'INVALID_TRANSACTION_STATE',
          'Transaksi penyesuaian dikonfirmasi melalui proses stock opname.'
        );
      }

      const [items] = await connection.execute(
        `SELECT transaction_item_id, variant_id, quantity
         FROM stock_transaction_items
         WHERE transaction_id = ?
         ORDER BY variant_id ASC`,
        [transactionId]
      );

      if (items.length === 0) {
        throw new ApiError(422, 'EMPTY_ITEMS', 'Transaksi tidak memiliki item untuk dikonfirmasi.');
      }

      await this.applyConfirmation(connection, transactionId, header.transaction_type, items);

      return this.findById(transactionId, connection);
    });
  }

  async cancel(transactionId, actorUserId, reason, occurredAt) {
    return withTransaction(this.database, async (connection) => {
      const [headers] = await connection.execute(
        `SELECT transaction_id, transaction_type, reference_code, supplier_id, transaction_status
         FROM stock_transactions
         WHERE transaction_id = ?
         FOR UPDATE`,
        [transactionId]
      );

      if (headers.length === 0) {
        return null;
      }

      const header = headers[0];

      if (header.transaction_status === 'cancelled') {
        throw new ApiError(409, 'ALREADY_CANCELLED', 'Transaksi sudah dibatalkan sebelumnya.');
      }

      if (header.transaction_status === 'draft') {
        await connection.execute(
          `UPDATE stock_transactions
           SET transaction_status = 'cancelled',
               notes = CONCAT(COALESCE(notes, ''), CASE WHEN notes IS NULL OR notes = '' THEN '' ELSE ' | ' END, 'Dibatalkan: ', ?)
           WHERE transaction_id = ?`,
          [reason, transactionId]
        );

        return {
          cancelled: await this.findById(transactionId, connection),
          reversal: null
        };
      }

      if (header.transaction_type === 'stock_adjustment') {
        throw new ApiError(
          409,
          'INVALID_TRANSACTION_STATE',
          'Transaksi penyesuaian opname tidak dapat dibatalkan langsung.'
        );
      }

      const [items] = await connection.execute(
        `SELECT transaction_item_id, variant_id, quantity, unit_price
         FROM stock_transaction_items
         WHERE transaction_id = ?
         ORDER BY variant_id ASC`,
        [transactionId]
      );

      const variantIds = items.map((item) => Number(item.variant_id));
      const placeholders = variantIds.map(() => '?').join(', ');

      const [lockedVariants] = await connection.execute(
        `SELECT variant_id, sku, stock_on_hand, safety_stock
         FROM product_variants
         WHERE variant_id IN (${placeholders})
         ORDER BY variant_id ASC
         FOR UPDATE`,
        variantIds
      );

      const variantMap = new Map(lockedVariants.map((row) => [Number(row.variant_id), row]));
      const reversalReference = `REV-${header.reference_code}`.slice(0, 80);

      const [reversalHeader] = await connection.execute(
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
          reversalReference,
          actorUserId,
          occurredAt,
          `Pembalikan transaksi ${header.reference_code}: ${reason}`
        ]
      );

      const reversalId = reversalHeader.insertId;
      const lowStockTriggered = [];

      for (const item of items) {
        const variant = variantMap.get(Number(item.variant_id));
        const stockBefore = Number(variant.stock_on_hand);
        const qty = Number(item.quantity);
        const delta = header.transaction_type === 'stock_in' ? -qty : qty;
        const stockAfter = stockBefore + delta;

        if (stockAfter < 0) {
          throw new ApiError(
            409,
            'INSUFFICIENT_STOCK',
            'Stok saat ini tidak mencukupi untuk membalikkan transaksi barang masuk.'
          );
        }

        await connection.execute(
          `UPDATE product_variants
           SET stock_on_hand = ?
           WHERE variant_id = ?`,
          [stockAfter, variant.variant_id]
        );

        await connection.execute(
          `INSERT INTO stock_transaction_items (
             transaction_id,
             variant_id,
             quantity,
             unit_price,
             stock_before,
             stock_after,
             item_note
           )
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            reversalId,
            variant.variant_id,
            qty,
            item.unit_price,
            stockBefore,
            stockAfter,
            `Pembalikan ${header.reference_code} (${delta > 0 ? `+${delta}` : delta} unit)`
          ]
        );

        if (stockAfter <= Number(variant.safety_stock)) {
          lowStockTriggered.push({
            variant_id: variant.variant_id,
            sku: variant.sku,
            stock_after: stockAfter,
            safety_stock: Number(variant.safety_stock)
          });
        }
      }

      await connection.execute(
        `UPDATE stock_transactions
         SET transaction_status = 'cancelled'
         WHERE transaction_id = ?`,
        [transactionId]
      );

      await emitLowStockNotifications(connection, lowStockTriggered);

      return {
        cancelled: await this.findById(transactionId, connection),
        reversal: await this.findById(reversalId, connection)
      };
    });
  }
}

module.exports = {
  SORT_COLUMNS,
  StockTransactionsRepository,
  emitLowStockNotifications
};
