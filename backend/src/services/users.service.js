const ApiError = require('../utils/ApiError');
const { mapDatabaseError } = require('../utils/dbErrors');
const { buildPaginationMeta, parsePaginationAndSort } = require('../utils/pagination');
const {
  ensurePlainObject,
  parseEnumValue,
  parseOptionalEnumQuery,
  parseOptionalNullableEmail,
  parseOptionalNullableString,
  parseOptionalSearchQuery,
  parsePositiveIntId,
  parseRequiredString,
  rejectUnknownFields,
  toIsoTimestamp
} = require('../utils/validation');
const { SORT_COLUMNS } = require('../repositories/users.repository');

const ALLOWED_ROLES = ['Owner', 'Admin Gudang'];
const ALLOWED_STATUSES = ['pending_setup', 'active', 'inactive'];

function serializeUser(row) {
  return {
    user_id: Number(row.user_id),
    full_name: row.full_name,
    email: row.email,
    phone: row.phone ?? null,
    role_name: row.role_name,
    account_status: row.account_status,
    created_at: toIsoTimestamp(row.created_at),
    updated_at: toIsoTimestamp(row.updated_at)
  };
}

function createUsersService(repository) {
  async function list(query = {}) {
    const q = parseOptionalSearchQuery(query.q);
    const roleName = parseOptionalEnumQuery(query.role_name, 'role_name', ALLOWED_ROLES);
    const accountStatus = parseOptionalEnumQuery(query.account_status, 'account_status', ALLOWED_STATUSES);
    const paging = parsePaginationAndSort(query, {
      allowedSortFields: SORT_COLUMNS,
      defaultSortBy: 'user_id',
      defaultSortDir: 'asc'
    });

    try {
      const { rows, total } = await repository.list({
        q,
        roleName,
        accountStatus,
        sortBy: paging.sortBy,
        sortDir: paging.sortDir,
        limit: paging.limit,
        offset: paging.offset
      });

      return {
        data: rows.map(serializeUser),
        meta: buildPaginationMeta(paging.page, paging.pageSize, total)
      };
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Daftar pengguna tidak tersedia.'
      });
    }
  }

  async function getById(rawId) {
    const userId = parsePositiveIntId(rawId, 'user_id');

    try {
      const user = await repository.findById(userId);
      if (!user) {
        throw new ApiError(404, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan.');
      }

      return serializeUser(user);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Detail pengguna tidak tersedia.'
      });
    }
  }

  async function create(body) {
    const payload = ensurePlainObject(body);
    rejectUnknownFields(payload, ['full_name', 'email', 'phone', 'role_name']);

    const fullName = parseRequiredString(payload.full_name, 'full_name', 120);
    const email = parseOptionalNullableEmail(payload.email, 'email', 190);
    if (!email) {
      throw new ApiError(422, 'VALIDATION_ERROR', 'Field email wajib diisi.');
    }
    const phone = payload.phone === undefined
      ? null
      : parseOptionalNullableString(payload.phone, 'phone', 32);
    const roleName = parseEnumValue(payload.role_name, 'role_name', ALLOWED_ROLES);

    try {
      const created = await repository.createPending({
        full_name: fullName,
        email,
        phone,
        role_name: roleName
      });

      return serializeUser(created);
    } catch (error) {
      throw mapDatabaseError(error, {
        duplicateCode: 'DUPLICATE_EMAIL',
        duplicateMessage: 'Email pengguna sudah terdaftar.',
        unavailableMessage: 'Gagal membuat akun pengguna.'
      });
    }
  }

  async function updateMe(actorUserId, body) {
    const payload = ensurePlainObject(body);
    rejectUnknownFields(payload, ['full_name', 'phone']);

    const patch = {};
    if (Object.prototype.hasOwnProperty.call(payload, 'full_name')) {
      patch.full_name = parseRequiredString(payload.full_name, 'full_name', 120);
    }
    if (Object.prototype.hasOwnProperty.call(payload, 'phone')) {
      patch.phone = parseOptionalNullableString(payload.phone, 'phone', 32);
    }

    if (Object.keys(patch).length === 0) {
      throw new ApiError(400, 'EMPTY_UPDATE', 'Minimal satu field profil harus dikirim.');
    }

    try {
      const updated = await repository.updateProfile(actorUserId, patch);
      if (!updated) {
        throw new ApiError(404, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan.');
      }

      return serializeUser(updated);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Gagal memperbarui profil pengguna.'
      });
    }
  }

  async function update(rawId, body, actorUserId) {
    const userId = parsePositiveIntId(rawId, 'user_id');
    const payload = ensurePlainObject(body);
    rejectUnknownFields(payload, ['full_name', 'phone', 'role_name', 'account_status']);

    const patch = {};

    if (Object.prototype.hasOwnProperty.call(payload, 'full_name')) {
      patch.full_name = parseRequiredString(payload.full_name, 'full_name', 120);
    }
    if (Object.prototype.hasOwnProperty.call(payload, 'phone')) {
      patch.phone = parseOptionalNullableString(payload.phone, 'phone', 32);
    }
    if (Object.prototype.hasOwnProperty.call(payload, 'role_name')) {
      patch.role_name = parseEnumValue(payload.role_name, 'role_name', ALLOWED_ROLES);
    }
    if (Object.prototype.hasOwnProperty.call(payload, 'account_status')) {
      patch.account_status = parseEnumValue(payload.account_status, 'account_status', ALLOWED_STATUSES);
    }

    if (Object.keys(patch).length === 0) {
      throw new ApiError(400, 'EMPTY_UPDATE', 'Minimal satu field valid harus dikirim untuk pembaruan.');
    }

    if (userId === actorUserId) {
      if (patch.role_name && patch.role_name !== 'Owner') {
        throw new ApiError(409, 'SELF_LOCKOUT', 'Owner tidak dapat menurunkan perannya sendiri.');
      }
      if (patch.account_status && patch.account_status !== 'active') {
        throw new ApiError(409, 'SELF_LOCKOUT', 'Owner tidak dapat menonaktifkan akunnya sendiri.');
      }
    }

    try {
      const updated = await repository.updateByOwner(userId, patch);
      if (!updated) {
        throw new ApiError(404, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan.');
      }

      return serializeUser(updated);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Gagal memperbarui akun pengguna.'
      });
    }
  }

  async function remove(rawId, actorUserId) {
    const userId = parsePositiveIntId(rawId, 'user_id');

    if (userId === actorUserId) {
      throw new ApiError(409, 'SELF_LOCKOUT', 'Owner tidak dapat menonaktifkan akunnya sendiri.');
    }

    try {
      const deactivated = await repository.deactivate(userId);
      if (!deactivated) {
        throw new ApiError(404, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan.');
      }

      return serializeUser(deactivated);
    } catch (error) {
      throw mapDatabaseError(error, {
        unavailableMessage: 'Gagal menonaktifkan pengguna.'
      });
    }
  }

  return {
    create,
    getById,
    list,
    remove,
    update,
    updateMe
  };
}

module.exports = {
  createUsersService,
  serializeUser
};
