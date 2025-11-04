import { ThrottleAudit } from '../db/mongodb.js';
import { logger } from '../utils/logger.js';

export async function auditThrottle(data) {
  try {
    await ThrottleAudit.create(data);
  } catch (error) {
    // Don't fail the request if audit logging fails
    logger.error('Failed to audit throttle event', {
      error: error.message,
      correlationId: data.correlationId,
    });
  }
}

export async function getAuditLogs(filters = {}, limit = 100, skip = 0) {
  try {
    const query = {};
    
    if (filters.userId) query.userId = filters.userId;
    if (filters.ip) query.ip = filters.ip;
    if (filters.route) query.route = filters.route;
    if (filters.blocked !== undefined) query.blocked = filters.blocked;
    if (filters.tier) query.tier = filters.tier;
    if (filters.startDate || filters.endDate) {
      query.timestamp = {};
      if (filters.startDate) query.timestamp.$gte = new Date(filters.startDate);
      if (filters.endDate) query.timestamp.$lte = new Date(filters.endDate);
    }

    const logs = await ThrottleAudit
      .find(query)
      .sort({ timestamp: -1 })
      .limit(limit)
      .skip(skip)
      .lean();

    const total = await ThrottleAudit.countDocuments(query);

    return {
      logs,
      total,
      page: Math.floor(skip / limit) + 1,
      pages: Math.ceil(total / limit),
    };
  } catch (error) {
    logger.error('Failed to retrieve audit logs', { error: error.message });
    throw error;
  }
}

export async function getAuditStats(filters = {}) {
  try {
    const query = {};
    
    if (filters.userId) query.userId = filters.userId;
    if (filters.route) query.route = filters.route;
    if (filters.startDate || filters.endDate) {
      query.timestamp = {};
      if (filters.startDate) query.timestamp.$gte = new Date(filters.startDate);
      if (filters.endDate) query.timestamp.$lte = new Date(filters.endDate);
    }

    const stats = await ThrottleAudit.aggregate([
      { $match: query },
      {
        $group: {
          _id: null,
          totalRequests: { $sum: 1 },
          blockedRequests: { $sum: { $cond: ['$blocked', 1, 0] } },
          allowedRequests: { $sum: { $cond: ['$blocked', 0, 1] } },
          uniqueUsers: { $addToSet: '$userId' },
          uniqueIps: { $addToSet: '$ip' },
          routes: { $addToSet: '$route' },
        },
      },
      {
        $project: {
          _id: 0,
          totalRequests: 1,
          blockedRequests: 1,
          allowedRequests: 1,
          uniqueUsers: { $size: { $filter: { input: '$uniqueUsers', cond: { $ne: ['$$this', null] } } } },
          uniqueIps: { $size: '$uniqueIps' },
          routes: 1,
          blockRate: {
            $multiply: [
              { $divide: ['$blockedRequests', '$totalRequests'] },
              100,
            ],
          },
        },
      },
    ]);

    return stats[0] || {
      totalRequests: 0,
      blockedRequests: 0,
      allowedRequests: 0,
      uniqueUsers: 0,
      uniqueIps: 0,
      routes: [],
      blockRate: 0,
    };
  } catch (error) {
    logger.error('Failed to retrieve audit stats', { error: error.message });
    throw error;
  }
}
