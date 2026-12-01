import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendDir = path.resolve(__dirname, '..');

process.env.PORT = process.env.PORT || '3001';
process.env.NODE_ENV = process.env.NODE_ENV || 'test';
process.env.MONGO_BASE_URI = process.env.MONGO_BASE_URI || 'mongodb://localhost:27017';
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
process.env.JWT_PRIVATE_KEY_PATH =
  process.env.JWT_PRIVATE_KEY_PATH || path.join(backendDir, 'keys', 'private.pem');
process.env.JWT_PUBLIC_KEY_PATH =
  process.env.JWT_PUBLIC_KEY_PATH || path.join(backendDir, 'keys', 'public.pem');
process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'silent';

// Reuse locally cached mongod binary if MONGOMS_VERSION isn't explicitly set
if (!process.env.MONGOMS_VERSION) {
  const binDir = path.join(os.homedir(), '.cache', 'mongodb-binaries');
  if (fs.existsSync(binDir)) {
    const match = fs.readdirSync(binDir).find((f) => /^mongod-.*-(\d+\.\d+\.\d+)/.test(f));
    if (match) {
      const ver = match.match(/(\d+\.\d+\.\d+)/)?.[1];
      if (ver) process.env.MONGOMS_VERSION = ver;
    }
  }
}

const { MongoMemoryReplSet } = await import(
  pathToFileURL(path.join(backendDir, 'node_modules', 'mongodb-memory-server', 'index.js')).href
);
const { connectionManager } = await import(
  pathToFileURL(path.join(backendDir, 'src', 'db', 'connectionManager.js')).href
);
const { buildUsagePipeline, buildByResourcePipeline, buildLimitsPipeline } = await import(
  pathToFileURL(path.join(backendDir, 'src', 'analytics', 'analytics.service.js')).href
);

function collectPlanStages(node, stages = [], indexes = []) {
  if (!node || typeof node !== 'object') return { stages, indexes };

  if (typeof node.stage === 'string') {
    stages.push(node.stage);
  }
  if (typeof node.indexName === 'string') {
    indexes.push(node.indexName);
  }

  for (const key of ['inputStage', 'outerStage', 'innerStage', 'winningPlan', 'queryPlan']) {
    if (node[key]) collectPlanStages(node[key], stages, indexes);
  }

  if (Array.isArray(node.inputStages)) {
    for (const child of node.inputStages) {
      collectPlanStages(child, stages, indexes);
    }
  }

  if (Array.isArray(node.shards)) {
    for (const shard of node.shards) {
      collectPlanStages(shard, stages, indexes);
    }
  }

  return { stages, indexes };
}

function analyzeExplainOutput(explainDoc) {
  const cursorStage = Array.isArray(explainDoc?.stages)
    ? explainDoc.stages.find((s) => s.$cursor)?.$cursor
    : null;

  const execStats = cursorStage?.executionStats || explainDoc?.executionStats || {};
  const queryPlanner = cursorStage?.queryPlanner || explainDoc?.queryPlanner || {};

  // Inspect logical winningPlan first (captures IXSCAN/COLLSCAN even when SBE uses ixseek)
  const plannerResult = collectPlanStages(queryPlanner.winningPlan || {});
  const execResult = collectPlanStages(execStats.executionStages || {});

  const allStages = Array.from(new Set([...plannerResult.stages, ...execResult.stages]));
  const allIndexes = Array.from(new Set([...plannerResult.indexes, ...execResult.indexes]));

  const usesIxScan = allStages.includes('IXSCAN') || allStages.includes('ixseek');
  const usesCollScan = allStages.includes('COLLSCAN') || allStages.includes('scan');

  return {
    plannerStages: Array.from(new Set(plannerResult.stages)),
    execStages: Array.from(new Set(execResult.stages)),
    indexes: allIndexes,
    usesIxScan,
    usesCollScan,
    nReturned: execStats.nReturned ?? 0,
    totalKeysExamined: execStats.totalKeysExamined ?? 0,
    totalDocsExamined: execStats.totalDocsExamined ?? 0,
    executionTimeMillis: execStats.executionTimeMillis ?? 0,
  };
}

async function main() {
  const tenantId = 'org_explain_demo';
  const otherTenantId = 'org_explain_other';
  const replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });

  try {
    const uri = replSet.getUri();
    process.env.MONGO_BASE_URI = uri;
    connectionManager.setTenantUri(tenantId, uri);

    const conn = await connectionManager.getTenantConnection(tenantId);
    const UsageEvent = conn.model('UsageEvent');
    const Transaction = conn.model('Transaction');

    await UsageEvent.syncIndexes();
    await Transaction.syncIndexes();

    const now = new Date('2026-11-30T12:00:00.000Z');
    const resources = ['api_calls', 'storage', 'compute', 'bandwidth'];
    const docs = [];

    // Seed 600 usage events across 60 days so planner demonstrates selective index scan
    for (let day = 0; day < 60; day += 1) {
      for (let i = 0; i < 10; i += 1) {
        const ts = new Date(now.getTime() - day * 24 * 60 * 60 * 1000);
        docs.push({
          orgId: day % 5 === 0 ? otherTenantId : tenantId,
          resource: resources[(day + i) % resources.length],
          cost: 50 + ((day * 13 + i * 7) % 500),
          timestamp: ts,
        });
      }
    }
    await UsageEvent.insertMany(docs);

    const txDocs = [];
    for (let i = 0; i < 100; i += 1) {
      txDocs.push({
        idempotencyKey: `tx_explain_${i}`,
        orgId: i % 4 === 0 ? otherTenantId : tenantId,
        accountId: `acc_${tenantId}`,
        amount: 1000 + i * 10,
        currency: 'USD',
        type: 'charge',
        status: i % 5 === 0 ? 'failed' : 'completed',
        createdAt: new Date(now.getTime() - i * 3600 * 1000),
      });
    }
    await Transaction.insertMany(txDocs);

    const endDay = new Date(Date.UTC(2026, 10, 30, 23, 59, 59, 999));
    const start30d = new Date(Date.UTC(2026, 10, 1, 0, 0, 0, 0));
    const startMonth = new Date(Date.UTC(2026, 10, 1, 0, 0, 0, 0));
    const endMonth = new Date(Date.UTC(2026, 10, 30, 23, 59, 59, 999));

    const pipelines = [
      {
        name: 'GET /analytics/usage (30d, day)',
        model: UsageEvent,
        pipeline: buildUsagePipeline(tenantId, start30d, endDay, 'day'),
      },
      {
        name: 'GET /analytics/by-resource (30d)',
        model: UsageEvent,
        pipeline: buildByResourcePipeline(tenantId, start30d, endDay),
      },
      {
        name: 'GET /analytics/limits (current month)',
        model: UsageEvent,
        pipeline: buildLimitsPipeline(tenantId, startMonth, endMonth),
      },
      {
        name: 'GET /analytics/summary',
        model: Transaction,
        pipeline: [
          { $match: { orgId: tenantId, status: 'completed' } },
          { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } },
        ],
      },
      {
        name: 'GET /analytics/trends',
        model: Transaction,
        pipeline: [
          { $match: { orgId: tenantId, status: 'completed' } },
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
              totalAmount: { $sum: '$amount' },
              count: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
        ],
      },
    ];

    console.log('Analytics Aggregation Explain Proof');
    console.log('====================================');
    console.log(`Seeded ${docs.length} UsageEvent docs and ${txDocs.length} Transaction docs`);
    console.log('');

    let anyCollScan = false;

    for (const entry of pipelines) {
      const explainDoc = await entry.model.aggregate(entry.pipeline).explain('executionStats');
      const stats = analyzeExplainOutput(explainDoc);
      if (!stats.usesIxScan || stats.usesCollScan) {
        anyCollScan = true;
      }

      console.log(`Pipeline: ${entry.name}`);
      console.log(
        `  Scan Type:       ${stats.usesIxScan ? 'IXSCAN' : stats.plannerStages.join(' -> ')} (COLLSCAN: ${stats.usesCollScan})`
      );
      console.log(`  Planner Stages:  ${stats.plannerStages.join(' -> ')}`);
      console.log(`  Index Used:      ${stats.indexes.join(', ') || 'none'}`);
      console.log(`  Docs Examined:   ${stats.totalDocsExamined}`);
      console.log(`  Keys Examined:   ${stats.totalKeysExamined}`);
      console.log(`  Docs Returned:   ${stats.nReturned}`);
      console.log(`  Exec Time (ms):  ${stats.executionTimeMillis}`);
      console.log('');
    }

    if (anyCollScan) {
      console.error('ERROR: One or more pipelines did not use an index scan (IXSCAN).');
      process.exitCode = 1;
    } else {
      console.log('Result: All analytics pipelines verified to use IXSCAN (zero COLLSCAN).');
    }
  } finally {
    await connectionManager.disconnectAll();
    await replSet.stop();
  }
}

main().catch((err) => {
  console.error('explainProof failed:', err);
  process.exit(1);
});
