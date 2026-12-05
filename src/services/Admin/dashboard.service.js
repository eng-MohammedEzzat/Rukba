'use strict';

const { User, Trip } = require('../../models');
const { listApplications } = require('../Driver/driverApplication.service');

async function getDashboard() {
  const [userCounts, applications, activeTrips] = await Promise.all([
    User.aggregate([
      { $match: { isDeleted: { $ne: true }, status: { $ne: 'deleted' } } },
      { $group: { _id: '$role', count: { $sum: 1 } } },
    ]),
    listApplications({ page: 1, limit: 1 }),
    Trip.countDocuments({ isDeleted: { $ne: true }, status: { $in: ['boarding', 'in_progress'] } }),
  ]);
  const counts = new Map(userCounts.map(({ _id, count }) => [_id, count]));
  const passengers = counts.get('passenger') || 0;
  const drivers = counts.get('driver') || 0;
  const admins = counts.get('admin') || 0;
  return {
    users: { total: passengers + drivers + admins, passengers, drivers, admins },
    pendingDriverApplications: applications.pagination.total,
    activeTrips,
  };
}

module.exports = { getDashboard };
