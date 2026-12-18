const ApiError = require('../utils/ApiError');
const { withTransaction } = require('../utils/transaction');

const OPEN_STATUSES = Object.freeze(['suggested', 'approved', 'ordered']);

class RestockRepository {
  constructor(database) {
    this.database = database;
  }

  async findAllRecordedAndDerivedLowStock() {
    const [recorded] = await this.database.execute(
      `SELECT
         r.restock_request_id,
         r.variant_id,
         v.sku,
         p.product_name,
         v.stock_on_hand,
         v.safety_stock,
         v.unit_price,
         r.supplier_id,
         s.supplier_name,
         r.recommended_quantity,
         r.request_status,
         r.requested_by,
         r.approved_by,
         r.cancel_reason,
         r.requested_at,
         r.approved_at,
         r.ordered_at,
         r.received_at,
         r.updated_at
       FROM restock_requests AS r
       INNER JOIN product_variants AS v ON v.variant_id = r.variant_id
       INNER JOIN products AS p ON p.product_id = v.product_id
       LEFT JOIN suppliers AS s ON s.supplier_id = r.supplier_id
       ORDER BY r.requested_at DESC, r.restock_request_id DESC`
    );

    const [derivedLowStock] = await this.database.execute(
      `SELECT
         v.variant_id,
         v.sku,
         p.product_name,
         v.stock_on_hand,
         v.safety_stock,
         v.unit_price,
         v.preferred_supplier_id AS supplier_id,
         s.supplier_name
       FROM product_variants AS v
       INNER JOIN products AS p ON p.product_id = v.product_id
       LEFT JOIN suppliers AS s ON s.supplier_id = v.preferred_supplier_id
       WHERE v.variant_status = 'active'
         AND v.stock_on_hand <= v.safety_stock
         AND NOT EXISTS (
           SELECT 1
           FROM restock_requests AS r
           WHERE r.variant_id = v.variant_id
             AND r.request_status IN ('suggested', 'approved', 'ordered')
         )
       ORDER BY v.stock_on_hand ASC, v.variant_id ASC`
    );

    return { recorded, derivedLowStock };
  }

  async findById(requestId, connection = this.database) {
    const [rows] = await connection.execute(
      `SELECT
         r.restock_request_id,
         r.variant_id,
         v.sku,
         p.product_name,
         v.stock_on_hand,
         v.safety_stock,
         v.unit_price,
         r.supplier_id,
         s.supplier_name,
         r.recommended_quantity,
         r.request_status,
         r.requested_by,
         r.approved_by,
         r.cancel_reason,
         r.requested_at,
         r.approved_at,
         r.ordered_at,
         r.received_at,
         r.updated_at
       FROM restock_requests AS r
       INNER JOIN product_variants AS v ON v.variant_id = r.variant_id
       INNER JOIN products AS p ON p.product_id = v.product_id
       LEFT JOIN suppliers AS s ON s.supplier_id = r.supplier_id
       WHERE r.restock_request_id = ?
       LIMIT 1`,
      [requestId]
    );

    return rows[0] || null;
  }

  async findHistory(requestId) {
    const [rows] = await this.database.execute(
      `SELECT
         h.restock_history_id,
         h.restock_request_id,
         h.previous_status,
         h.next_status,
         h.changed_by,
         u.full_name AS changed_by_name,
         h.change_note,
         h.changed_at
       FROM restock_request_history AS h
       INNER JOIN users AS u ON u.user_id = h.changed_by
       WHERE h.restock_request_id = ?
       ORDER BY h.changed_at ASC, h.restock_history_id ASC`,
      [requestId]
    );

    return rows;
  }

  async create({ variant_id, supplier_id = null, recommended_quantity, requested_by, note = null }) {
    return withTransaction(this.database, async (connection) => {
      const [variants] = await connection.execute(
        `SELECT variant_id, preferred_supplier_id, stock_on_hand, safety_stock, variant_status
         FROM product_variants
         WHERE variant_id = ?
         FOR UPDATE`,
        [variant_id]
      );

      if (variants.length === 0) {
        throw new ApiError(404, 'VARIANT_NOT_FOUND', 'Varian produk tidak ditemukan.');
      }

      const variant = variants[0];
      if (variant.variant_status !== 'active') {
        throw new ApiError(422, 'INACTIVE_VARIANT', 'Varian nonaktif tidak dapat diajukan restock.');
      }

      const resolvedSupplierId = supplier_id !== undefined
        ? supplier_id
        : (variant.preferred_supplier_id ?? null);

      if (resolvedSupplierId !== null) {
        const [suppliers] = await connection.execute(
          `SELECT supplier_id, supplier_status
           FROM suppliers
           WHERE supplier_id = ?
           LIMIT 1`,
          [resolvedSupplierId]
        );

        if (suppliers.length === 0 || suppliers[0].supplier_status !== 'active') {
          throw new ApiError(422, 'INVALID_SUPPLIER', 'Pemasok harus merujuk pemasok aktif yang valid.');
        }
      }

      const [openRows] = await connection.execute(
        `SELECT restock_request_id
         FROM restock_requests
         WHERE variant_id = ?
           AND request_status IN ('suggested', 'approved', 'ordered')
         LIMIT 1`,
        [variant_id]
      );

      if (openRows.length > 0) {
        throw new ApiError(409, 'OPEN_RESTOCK_EXISTS', 'Varian ini sudah memiliki permintaan restock aktif.');
      }

      const baselineQty = Math.max(
        2 * Number(variant.safety_stock) - Number(variant.stock_on_hand),
        Number(variant.safety_stock),
        1
      );
      const qty = recommended_quantity ?? baselineQty;

      const [result] = await connection.execute(
        `INSERT INTO restock_requests (
           variant_id,
           supplier_id,
           recommended_quantity,
           request_status,
           requested_by
         )
         VALUES (?, ?, ?, 'suggested', ?)`,
        [variant_id, resolvedSupplierId, qty, requested_by]
      );

      const requestId = result.insertId;

      await connection.execute(
        `INSERT INTO restock_request_history (
           restock_request_id,
           previous_status,
           next_status,
           changed_by,
           change_note
         )
         VALUES (?, NULL, 'suggested', ?, ?)`,
        [requestId, requested_by, note || 'Usulan restock dibuat']
      );

      return this.findById(requestId, connection);
    });
  }

  async transitionStatus(requestId, { allowedFrom, nextStatus, actorUserId, note = null, cancelReason = null }) {
    return withTransaction(this.database, async (connection) => {
      const [rows] = await connection.execute(
        `SELECT restock_request_id, variant_id, request_status
         FROM restock_requests
         WHERE restock_request_id = ?
         FOR UPDATE`,
        [requestId]
      );

      if (rows.length === 0) {
        return null;
      }

      const current = rows[0];
      if (!allowedFrom.includes(current.request_status)) {
        throw new ApiError(
          409,
          'INVALID_STATUS_TRANSITION',
          `Transisi status dari ${current.request_status} ke ${nextStatus} tidak diizinkan.`
        );
      }

      if (nextStatus === 'suggested') {
        const [openRows] = await connection.execute(
          `SELECT restock_request_id
           FROM restock_requests
           WHERE variant_id = ?
             AND restock_request_id <> ?
             AND request_status IN ('suggested', 'approved', 'ordered')
           LIMIT 1`,
          [current.variant_id, requestId]
        );

        if (openRows.length > 0) {
          throw new ApiError(
            409,
            'OPEN_RESTOCK_EXISTS',
            'Tidak dapat memulihkan karena sudah ada permintaan restock aktif untuk varian ini.'
          );
        }
      }

      if (nextStatus === 'approved') {
        await connection.execute(
          `UPDATE restock_requests
           SET request_status = 'approved',
               approved_by = ?,
               approved_at = CURRENT_TIMESTAMP
           WHERE restock_request_id = ?`,
          [actorUserId, requestId]
        );
      } else if (nextStatus === 'ordered') {
        await connection.execute(
          `UPDATE restock_requests
           SET request_status = 'ordered',
               ordered_at = CURRENT_TIMESTAMP
           WHERE restock_request_id = ?`,
          [requestId]
        );
      } else if (nextStatus === 'cancelled') {
        await connection.execute(
          `UPDATE restock_requests
           SET request_status = 'cancelled',
               cancel_reason = ?
           WHERE restock_request_id = ?`,
          [cancelReason, requestId]
        );
      } else if (nextStatus === 'suggested') {
        await connection.execute(
          `UPDATE restock_requests
           SET request_status = 'suggested',
               cancel_reason = NULL
           WHERE restock_request_id = ?`,
          [requestId]
        );
      }

      await connection.execute(
        `INSERT INTO restock_request_history (
           restock_request_id,
           previous_status,
           next_status,
           changed_by,
           change_note
         )
         VALUES (?, ?, ?, ?, ?)`,
        [requestId, current.request_status, nextStatus, actorUserId, note]
      );

      return this.findById(requestId, connection);
    });
  }

  async receive(requestId, { actorUserId, receivedQuantity, referenceCode, occurredAt, notes }) {
    return withTransaction(this.database, async (connection) => {
      const [rows] = await connection.execute(
        `SELECT restock_request_id, variant_id, supplier_id, recommended_quantity, request_status
         FROM restock_requests
         WHERE restock_request_id = ?
         FOR UPDATE`,
        [requestId]
      );

      if (rows.length === 0) {
        return null;
      }

      const request = rows[0];
      if (request.request_status !== 'ordered') {
        throw new ApiError(
          409,
          'INVALID_STATUS_TRANSITION',
          'Hanya permintaan restock berstatus ordered yang dapat diterima.'
        );
      }

      const [variants] = await connection.execute(
        `SELECT variant_id, sku, stock_on_hand, unit_price, variant_status
         FROM product_variants
         WHERE variant_id = ?
         FOR UPDATE`,
        [request.variant_id]
      );

      if (variants.length === 0) {
        throw new ApiError(422, 'INVALID_VARIANT', 'Varian produk terkait tidak ditemukan.');
      }

      const variant = variants[0];
      const qty = receivedQuantity ?? Number(request.recommended_quantity);
      const stockBefore = Number(variant.stock_on_hand);
      const stockAfter = stockBefore + qty;
      const resolvedRef = referenceCode || `RST-${requestId}`;

      const [txHeader] = await connection.execute(
        `INSERT INTO stock_transactions (
           transaction_type,
           reference_code,
           supplier_id,
           performed_by,
           transaction_status,
           occurred_at,
           notes
         )
         VALUES ('stock_in', ?, ?, ?, 'confirmed', ?, ?)`,
        [
          resolvedRef,
          request.supplier_id,
          actorUserId,
          occurredAt,
          notes || `Penerimaan restock #${requestId}`
        ]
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
          txHeader.insertId,
          variant.variant_id,
          qty,
          variant.unit_price,
          stockBefore,
          stockAfter,
          `Penerimaan restock #${requestId}`
        ]
      );

      await connection.execute(
        `UPDATE product_variants
         SET stock_on_hand = ?
         WHERE variant_id = ?`,
        [stockAfter, variant.variant_id]
      );

      await connection.execute(
        `UPDATE restock_requests
         SET request_status = 'received',
             received_at = CURRENT_TIMESTAMP
         WHERE restock_request_id = ?`,
        [requestId]
      );

      await connection.execute(
        `INSERT INTO restock_request_history (
           restock_request_id,
           previous_status,
           next_status,
           changed_by,
           change_note
         )
         VALUES (?, 'ordered', 'received', ?, ?)`,
        [requestId, actorUserId, notes || `Diterima ${qty} unit (ref ${resolvedRef})`]
      );

      return {
        request: await this.findById(requestId, connection),
        stock_transaction_id: txHeader.insertId,
        reference_code: resolvedRef,
        received_quantity: qty,
        stock_before: stockBefore,
        stock_after: stockAfter
      };
    });
  }
}

module.exports = {
  OPEN_STATUSES,
  RestockRepository
};
