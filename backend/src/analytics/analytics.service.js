import { getRedis } from '../config/redis.js';
import { invalidateTenantAnalyticsCache } from './analytics.cache.js';
import { emitUsageUpdate } from '../realtime/socketHandler.js';

function truncateToBucket(date, granularity) {
  const d = new Date(date);
  if (granularity === 'month') {
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 0, 0, 0, 0));
  }
  if (granularity === 'week') {
    // Mongo's $dateTrunc with unit 'week' defaults to Sunday as start of week in UTC
    const day = d.getUTCDay();
    const diff = d.getUTCDate() - day;
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), diff, 0, 0, 0, 0));
  }
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0));
}

function advanceBucket(date, granularity) {
  const d = new Date(date);
  if (granularity === 'month') {
    d.setUTCMonth(d.getUTCMonth() + 1);
  } else if (granularity === 'week') {
    d.setUTCDate(d.getUTCDate() + 7);
  } else {
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return d;
}

function generateTimeBuckets(startDate, endDate, granularity) {
  const startBucket = truncateToBucket(startDate, granularity);
  const endBucket = truncateToBucket(endDate, granularity);
  const buckets = [];

  let curr = new Date(startBucket);
  while (curr <= endBucket) {
    buckets.push(new Date(curr));
    curr = advanceBucket(curr, granularity);
  }

  return buckets;
}

const RANGE_DAYS = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

export function buildUsagePipeline(tenantId, startDay, endDay, granularity) {
  return [
    {
      $match: {
        orgId: tenantId,
        timestamp: {
          $gte: startDay,
          $lte: endDay,
        },
      },
    },
    {
      $group: {
        _id: {
          $dateTrunc: {
            date: '$timestamp',
            unit: granularity,
          },
        },
        totalCost: { $sum: '$cost' },
      },
    },
    {
      $sort: { _id: 1 },
    },
  ];
}

export function buildByResourcePipeline(tenantId, startDay, endDay) {
  const matchFilter = { orgId: tenantId };
  if (startDay && endDay) {
    matchFilter.timestamp = { $gte: startDay, $lte: endDay };
  }

  return [
    {
      $match: matchFilter,
    },
    {
      $group: {
        _id: '$resource',
        totalCost: { $sum: '$cost' },
        count: { $sum: 1 },
      },
    },
    {
      $setWindowFields: {
        output: {
          totalOverallCost: {
            $sum: '$totalCost',
            window: {
              documents: ['unbounded', 'unbounded'],
            },
          },
        },
      },
    },
    {
      $project: {
        resource: '$_id',
        totalCost: 1,
        totalOverallCost: 1,
        percentage: {
          $cond: [
            { $gt: ['$totalOverallCost', 0] },
            {
              $round: [
                {
                  $multiply: [
                    { $divide: ['$totalCost', '$totalOverallCost'] },
                    100,
                  ],
                },
                2,
              ],
            },
            0,
          ],
        },
      },
    },
    {
      $sort: { totalCost: -1 },
    },
  ];
}

export function buildLimitsPipeline(tenantId, startOfMonth, endOfMonth) {
  return [
    {
      $match: {
        orgId: tenantId,
        timestamp: {
          $gte: startOfMonth,
          $lte: endOfMonth,
        },
      },
    },
    {
      $group: {
        _id: null,
        totalSpent: { $sum: '$cost' },
      },
    },
  ];
}

export async function getUsage(tenantId, query, log, db) {
  log?.info({ tenantId, query }, 'fetching usage metrics');

  const range = query?.range || '30d';
  const granularity = query?.granularity || 'day';
  const days = RANGE_DAYS[range] || 30;

  const end = query?.toDate ? new Date(query.toDate) : new Date();
  const endDay = new Date(
    Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate(), 23, 59, 59, 999)
  );
  const startDay = new Date(
    Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() - (days - 1), 0, 0, 0, 0)
  );

  const timeBuckets = generateTimeBuckets(startDay, endDay, granularity);

  const UsageEvent =
    db?.models?.UsageEvent || (typeof db?.model === 'function' ? db.model('UsageEvent') : null);

  let results = [];
  if (UsageEvent) {
    results = await UsageEvent.aggregate(
      buildUsagePipeline(tenantId, startDay, endDay, granularity)
    );
  }

  const costMap = new Map();
  for (const row of results) {
    if (row._id) {
      const key = new Date(row._id).toISOString().slice(0, 10);
      costMap.set(key, (costMap.get(key) || 0) + row.totalCost);
    }
  }

  const labels = [];
  const data = [];

  for (const bucket of timeBuckets) {
    const label = bucket.toISOString().slice(0, 10);
    labels.push(label);

    const cents = costMap.get(label) || 0;
    // Minor units (cents) converted to major currency units (dollars) for display
    const currencyAmount = Math.round(cents) / 100;
    data.push(currencyAmount);
  }

  return {
    labels,
    datasets: [
      {
        label: 'Usage',
        data,
      },
    ],
  };
}

export async function getByResource(tenantId, query, log, db) {
  log?.info({ tenantId, query }, 'fetching cost by resource breakdown');

  const range = query?.range || '30d';
  const end = query?.toDate ? new Date(query.toDate) : new Date();

  let startDay = null;
  let endDay = null;
  if (range !== 'all') {
    const days = RANGE_DAYS[range] || 30;
    endDay = new Date(
      Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate(), 23, 59, 59, 999)
    );
    startDay = new Date(
      Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() - (days - 1), 0, 0, 0, 0)
    );
  }

  const UsageEvent =
    db?.models?.UsageEvent || (typeof db?.model === 'function' ? db.model('UsageEvent') : null);

  let results = [];
  if (UsageEvent) {
    results = await UsageEvent.aggregate(buildByResourcePipeline(tenantId, startDay, endDay));
  }

  const labels = [];
  const data = [];
  const percentages = [];

  for (const row of results) {
    labels.push(row.resource);
    // Cost in cents converted to major currency units
    const costDollars = Math.round(row.totalCost) / 100;
    data.push(costDollars);
    percentages.push(row.percentage);
  }

  return {
    labels,
    datasets: [
      {
        label: 'Cost by Resource',
        data,
        percentages,
      },
    ],
    percentages,
  };
}

export async function getLimits(tenantId, query, log, db) {
  log?.info({ tenantId, query }, 'fetching tenant limit status');

  const now = query?.toDate ? new Date(query.toDate) : new Date();
  const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
  const endOfMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999)
  );

  const UsageEvent =
    db?.models?.UsageEvent || (typeof db?.model === 'function' ? db.model('UsageEvent') : null);
  const TenantSettings =
    db?.models?.TenantSettings ||
    (typeof db?.model === 'function' ? db.model('TenantSettings') : null);

  let spentCents = 0;
  if (UsageEvent) {
    const spendAgg = await UsageEvent.aggregate(
      buildLimitsPipeline(tenantId, startOfMonth, endOfMonth)
    );
    spentCents = spendAgg[0]?.totalSpent || 0;
  }

  let settings = null;
  if (TenantSettings) {
    settings = await TenantSettings.findOne({ orgId: tenantId }).lean();
  }

  const spent = Math.round(spentCents) / 100;
  let limit = null;
  let remaining = null;
  let percentUsed = 0;

  if (settings && typeof settings.monthlyLimit === 'number' && settings.monthlyLimit > 0) {
    limit = Math.round(settings.monthlyLimit) / 100;
    remaining = Math.max(0, Number((limit - spent).toFixed(2)));
    percentUsed = Number(((spent / limit) * 100).toFixed(2));
  }

  return {
    spent,
    limit,
    remaining,
    percentUsed,
  };
}

export async function recordUsage(tenantId, data, log, db, options = {}) {
  log?.info({ tenantId, resource: data.resource, cost: data.cost }, 'recording usage event');

  const UsageEvent =
    db?.models?.UsageEvent || (typeof db?.model === 'function' ? db.model('UsageEvent') : null);

  if (!UsageEvent) {
    throw new Error('UsageEvent model unavailable on tenant connection');
  }

  const timestamp = data.timestamp ? new Date(data.timestamp) : new Date();
  const doc = await UsageEvent.create({
    orgId: tenantId,
    resource: data.resource,
    cost: data.cost,
    timestamp,
  });

  const redis = options.redis || getRedis();
  await invalidateTenantAnalyticsCache(redis, tenantId, log);

  const eventPayload = {
    eventId: doc._id ? doc._id.toString() : doc.id,
    orgId: tenantId,
    resource: doc.resource,
    cost: doc.cost,
    timestamp: doc.timestamp.toISOString(),
  };

  emitUsageUpdate(tenantId, eventPayload);

  return eventPayload;
}

export async function getSummary(tenantId, query, log, db) {
  log?.info({ tenantId, query }, 'fetching ledger summary');
  if (db?.models?.Transaction) {
    const Transaction = db.models.Transaction;
    const stats = await Transaction.aggregate([
      { $match: { orgId: tenantId, status: 'completed' } },
      {
        $group: {
          _id: null,
          total: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
    ]);
    const summary = stats[0] || { total: 0, count: 0 };
    return {
      total: summary.total,
      count: summary.count,
      currency: 'USD',
      orgId: tenantId,
    };
  }
  return {
    total: 0,
    credited: 0,
    debited: 0,
    currency: 'USD',
  };
}

export async function getTrends(tenantId, query, log, db) {
  log?.info({ tenantId, query }, 'fetching ledger trends');
  if (db?.models?.Transaction) {
    const Transaction = db.models.Transaction;
    const trends = await Transaction.aggregate([
      { $match: { orgId: tenantId, status: 'completed' } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          totalAmount: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]);
    return {
      interval: query?.granularity || 'day',
      data: trends,
    };
  }
  return {
    interval: query?.granularity || 'day',
    data: [],
  };
}
