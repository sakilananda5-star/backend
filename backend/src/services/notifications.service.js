const ApiError = require('../utils/ApiError');
const { mapDatabaseError } = require('../utils/dbErrors');
const { buildPaginationMeta, parsePaginationAndSort } = require('../utils/pagination');
const {
  parseOptionalEnumQuery,
  parsePositiveIntId,
  toIsoTimestamp
} = require('../utils/validation');

const ALLOWED_STATUSES = ['pending', 'sent', 'failed', 'read'];
const SORT_FIELDS = Object.freeze({ created_at: 'created_at' });

function serializeNotification(row) {
  return {
    notification_id: Number(row.notification_id),
    user_id: Number(row.user_id),
    variant_id: row.variant_id === null || row.variant_id === undefined ? null : Number(row.variant_id),
    sku: row.sku ?? null,
    notification_channel: row.notification_channel,
    notification_title: row.notification_title,
    notification_message: row.notification_message,
    delivery_status: row.delivery_status,
    created_at: toIsoTimestamp(row.created_at),
    read_at: toIsoTimestamp(row.read_at)
  };
}

function createNotificationsService(repository) {
  async function list(query = {}, actorUserId) {
    const deliveryStatus = parseOptionalEnumQuery(
      query.delivery_status,
      'delivery_status',
      ALLOWED_STATUSES
    );
    const paging = parsePaginationAndSort(query, {
      allowedSortFields: SORT_FIELDS,
      defaultSortBy: 'created_at',
      defaultSortDir: 'desc'
    });

    try {
      const { rows, total } = await repository.listByUser({
        userId: actorUserId,
        deliveryStatus,
        limit: paging.limit,
        offset: paging.offset
      });

      return {
        data: rows.map(serializeNotification),
        meta: buildPaginationMeta(paging.page, paging.pageSize, total)
      };
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Daftar notifikasi tidak tersedia.'
      });
    }
  }

  async function markRead(rawId, actorUserId) {
    const notificationId = parsePositiveIntId(rawId, 'notification_id');

    try {
      const updated = await repository.markReadForUser(notificationId, actorUserId);
      if (!updated) {
        throw new ApiError(404, 'NOTIFICATION_NOT_FOUND', 'Notifikasi tidak ditemukan.');
      }

      return serializeNotification(updated);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Gagal memperbarui status notifikasi.'
      });
    }
  }

  return {
    list,
    markRead
  };
}

module.exports = {
  createNotificationsService,
  serializeNotification
};
