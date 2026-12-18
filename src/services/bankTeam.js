const Employee = require('../models/Employee');
const SalesManager = require('../models/SalesManager');
const User = require('../models/User');

module.exports = async function bankTeam(bankId, companyId) {
  const [employees, managers] = await Promise.all([
    Employee.find({
      $or: [{ bankId }, { bankIds: bankId }],
      companyId,
      deletedAt: null,
      status: 'active',
      accountDisabled: { $ne: true },
      userId: { $ne: null },
    }).select('userId name employeeId employmentRole department email phone status').lean(),
    SalesManager.find({
      bankId,
      bankType: 'bank',
      deletedAt: null,
      status: 'active',
      userId: { $ne: null },
    }).select('userId name employeeId designation email phone status').lean(),
  ]);
  const byUser = new Map();
  employees.forEach((employee) => {
    byUser.set(String(employee.userId), {
      userId: employee.userId,
      name: employee.name,
      employeeId: employee.employeeId || '',
      designation: employee.employmentRole || employee.department || '',
      email: employee.email || '',
      phone: employee.phone || '',
      staffType: 'employee',
    });
  });
  managers.forEach((manager) => {
    byUser.set(String(manager.userId), {
      userId: manager.userId,
      name: manager.name,
      employeeId: manager.employeeId || '',
      designation: manager.designation || '',
      email: manager.email || '',
      phone: manager.phone || '',
      staffType: 'salesManager',
    });
  });
  const userIds = [...byUser.values()].map((person) => person.userId);
  const activeUsers = await User.find({ _id: { $in: userIds }, status: 'active', deletedAt: null }).select('_id').lean();
  const activeUserIds = new Set(activeUsers.map((user) => String(user._id)));
  return [...byUser.values()]
    .filter((person) => activeUserIds.has(String(person.userId)))
    .sort((a, b) => a.name.localeCompare(b.name));
};
