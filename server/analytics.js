import { db, findById } from './store.js';

const dayKey = (iso) => new Date(iso).toISOString().slice(0, 10);

function lastDays(count) {
  const days = [];
  for (let index = count - 1; index >= 0; index -= 1) {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - index);
    days.push(date.toISOString().slice(0, 10));
  }
  return days;
}

export function confirmedRevenue(payment) {
  return payment.status === 'confirmed' ? Number(payment.amountCents || 0) : 0;
}

export function businessMetrics(businessId) {
  const id = Number(businessId);
  const orders = db.orders.filter((order) => Number(order.businessId) === id);
  const bookings = db.bookings.filter((booking) => Number(booking.businessId) === id);
  const payments = db.payments.filter((payment) => orders.some((order) => order.id === payment.orderId));
  const products = db.products.filter((product) => Number(product.businessId) === id);
  const expenses = db.expenses.filter((expense) => Number(expense.businessId) === id);

  const revenueCents = payments.reduce((total, payment) => total + confirmedRevenue(payment), 0);
  const expenseCents = expenses.reduce((total, expense) => total + Number(expense.amountCents || 0), 0);
  const completed = orders.filter((order) => order.status === 'completed').length;
  const days = lastDays(14);
  const revenueByDay = days.map((day) => ({
    day,
    cents: payments
      .filter((payment) => payment.status === 'confirmed' && dayKey(payment.createdAt) === day)
      .reduce((total, payment) => total + Number(payment.amountCents || 0), 0),
  }));

  const productSales = new Map();
  for (const order of orders) {
    if (order.status === 'cancelled') continue;
    for (const item of db.orderItems.filter((row) => row.orderId === order.id)) {
      const current = productSales.get(item.name) || { name: item.name, qty: 0, cents: 0 };
      current.qty += Number(item.qty || 0);
      current.cents += Number(item.qty || 0) * Number(item.unitPriceCents || 0);
      productSales.set(item.name, current);
    }
  }

  const lowStock = products.filter((product) => product.active && Number(product.stock) <= Number(product.lowStockThreshold ?? 5));

  return {
    revenueCents,
    expenseCents,
    profitCents: revenueCents - expenseCents,
    orderCount: orders.length,
    completedOrders: completed,
    openOrders: orders.filter((order) => !['completed', 'cancelled', 'refunded'].includes(order.status)).length,
    bookingCount: bookings.length,
    pendingBookings: bookings.filter((booking) => booking.status === 'pending').length,
    productCount: products.length,
    lowStock,
    revenueByDay,
    topProducts: [...productSales.values()].sort((a, b) => b.cents - a.cents).slice(0, 5),
    averageOrderCents: orders.length ? Math.round(orders.reduce((total, order) => total + Number(order.totalCents || 0), 0) / orders.length) : 0,
    completionRate: orders.length ? Math.round((completed / orders.length) * 100) : 0,
  };
}

export function platformMetrics() {
  const payments = db.payments.filter((payment) => payment.status === 'confirmed');
  const orders = db.orders;
  const days = lastDays(14);
  const revenueByDay = days.map((day) => ({
    day,
    cents: payments.filter((payment) => dayKey(payment.createdAt) === day).reduce((total, payment) => total + Number(payment.amountCents || 0), 0),
  }));

  const customers = db.users.filter((user) => user.role === 'customer');
  const newCustomersByDay = days.map((day) => ({
    day,
    count: customers.filter((user) => dayKey(user.createdAt) === day).length,
  }));

  const deliveries = db.deliveries;
  const delivered = deliveries.filter((delivery) => delivery.status === 'delivered').length;

  return {
    revenueCents: payments.reduce((total, payment) => total + Number(payment.amountCents || 0), 0),
    orderCount: orders.length,
    completedOrders: orders.filter((order) => order.status === 'completed').length,
    pendingOrders: orders.filter((order) => order.status === 'pending').length,
    bookingCount: db.bookings.length,
    pendingBookings: db.bookings.filter((booking) => booking.status === 'pending').length,
    customerCount: customers.length,
    businessCount: db.businesses.length,
    approvedBusinesses: db.businesses.filter((business) => business.status === 'approved').length,
    pendingBusinesses: db.businesses.filter((business) => business.status === 'pending').length,
    pendingStaffApplications: db.staffApplications.filter((application) => application.status === 'pending').length,
    openTickets: db.tickets.filter((ticket) => ticket.status !== 'closed').length,
    activeDeliveries: deliveries.filter((delivery) => ['assigned', 'picked_up', 'in_transit'].includes(delivery.status)).length,
    deliveryCompletionRate: deliveries.length ? Math.round((delivered / deliveries.length) * 100) : 0,
    lowStockCount: db.products.filter((product) => product.active && Number(product.stock) <= Number(product.lowStockThreshold ?? 5)).length,
    revenueByDay,
    newCustomersByDay,
    orderStatusBreakdown: ['pending', 'confirmed', 'preparing', 'ready', 'delivering', 'completed', 'cancelled', 'refunded'].map((status) => ({
      status,
      count: orders.filter((order) => order.status === status).length,
    })),
    topBusinesses: db.businesses
      .map((business) => {
        const metrics = businessMetrics(business.id);
        return { id: business.id, name: business.name, revenueCents: metrics.revenueCents, orderCount: metrics.orderCount };
      })
      .sort((a, b) => b.revenueCents - a.revenueCents)
      .slice(0, 5),
    recentActivity: db.audit.slice(-10).reverse(),
  };
}

export function businessForUser(user) {
  const owned = db.businesses.find((business) => Number(business.ownerUserId) === Number(user.id));
  if (owned) return { business: owned, membership: null };
  const membership = db.staffMembers.find(
    (member) => Number(member.userId) === Number(user.id) && member.status === 'active',
  );
  if (!membership) return null;
  const business = findById('businesses', membership.businessId);
  if (!business) return null;
  return { business, membership };
}
