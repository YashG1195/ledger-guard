import { expect, test } from '@playwright/test';

const companies = {
  'a@example.test': {
    email: 'a@example.test', password: 'password-a', orgId: 'org-company-a', userId: 'user-company-a', name: 'Company A', token: 'token-company-a',
    transaction: { _id: 'txn-company-a', amount: 8400, currency: 'USD', status: 'completed', createdAt: '2026-01-01T12:00:00.000Z', metadata: { description: 'Company A confidential charge' } },
    total: 8400,
  },
  'b@example.test': {
    email: 'b@example.test', password: 'password-b', orgId: 'org-company-b', userId: 'user-company-b', name: 'Company B', token: 'token-company-b',
    transaction: { _id: 'txn-company-b', amount: 1900, currency: 'USD', status: 'completed', createdAt: '2026-01-02T12:00:00.000Z', metadata: { description: 'Company B private charge' } },
    total: 1900,
  },
};

function envelope(data) {
  return { success: true, data };
}

async function installApiFixtures(page) {
  let activeCompany;
  const transactionsByOrg = new Map();
  const chargeKeys = [];

  await page.route('**/socket.io/**', (route) => route.abort());
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname.replace(/\/api$/, '');

    if (pathname.endsWith('/auth/mock-users')) {
      return route.fulfill({ json: envelope({ users: [] }) });
    }
    if (pathname.endsWith('/auth/login') && request.method() === 'POST') {
      const credentials = request.postDataJSON();
      activeCompany = companies[credentials.email];
      if (!activeCompany || activeCompany.password !== credentials.password) {
        return route.fulfill({ status: 401, json: { success: false, error: { code: 'INVALID_CREDENTIALS', message: 'Invalid credentials.' } } });
      }
      if (!transactionsByOrg.has(activeCompany.orgId)) transactionsByOrg.set(activeCompany.orgId, [activeCompany.transaction]);
      return route.fulfill({ json: envelope({ token: activeCompany.token, expiresIn: 3600, user: { userId: activeCompany.userId, orgId: activeCompany.orgId, role: 'admin', email: activeCompany.email, name: activeCompany.name } }) });
    }
    if (pathname.endsWith('/crypto/public-key') && request.method() === 'POST') {
      return route.fulfill({ status: 201, json: envelope({ registered: true }) });
    }
    if (pathname.endsWith('/ledger/charge') && request.method() === 'POST') {
      chargeKeys.push(request.headers()['idempotency-key']);
      const body = JSON.parse(request.postData());
      if (request.headers()['x-simulate-failure'] === 'timeout') {
        const failedCharge = { _id: `txn-failed-${chargeKeys.length}`, amount: body.amount, currency: body.currency, status: 'failed', createdAt: new Date().toISOString(), metadata: { description: body.metadata?.description, errorCode: 'NETWORK_TIMEOUT', failureReason: 'Transaction aborted - no charge was applied' } };
        transactionsByOrg.get(activeCompany.orgId).unshift(failedCharge);
        return route.fulfill({ status: 500, json: { success: false, error: { code: 'NETWORK_TIMEOUT', message: 'Transaction aborted - no charge was applied' } } });
      }
      const transaction = { _id: `txn-created-${chargeKeys.length}`, amount: body.amount, currency: body.currency, status: 'completed', createdAt: new Date().toISOString(), metadata: body.metadata };
      transactionsByOrg.get(activeCompany.orgId).unshift(transaction);
      return route.fulfill({ json: envelope(transaction) });
    }
    if (pathname.endsWith('/ledger/transactions')) {
      const items = transactionsByOrg.get(activeCompany?.orgId) || [];
      return route.fulfill({ json: envelope({ items, total: items.length, page: Number(url.searchParams.get('page') || 1), limit: Number(url.searchParams.get('limit') || 20) }) });
    }
    if (pathname.endsWith('/analytics/usage')) {
      return route.fulfill({ json: envelope({ labels: ['Today'], datasets: [{ label: 'Usage', data: [activeCompany?.total / 100 || 0] }] }) });
    }
    if (pathname.endsWith('/analytics/by-resource')) {
      return route.fulfill({ json: envelope({ labels: [activeCompany?.name || 'Tenant'], datasets: [{ label: 'Spend', data: [activeCompany?.total / 100 || 0] }], percentages: [100] }) });
    }
    if (pathname.endsWith('/analytics/limits')) {
      return route.fulfill({ json: envelope({ spent: activeCompany?.total / 100 || 0, limit: 100, remaining: 100 - (activeCompany?.total / 100 || 0), percentUsed: activeCompany?.total / 100 || 0 }) });
    }
    if (pathname.endsWith('/analytics/summary')) {
      return route.fulfill({ json: envelope({ total: activeCompany?.total || 0, count: 1 }) });
    }

    return route.continue();
  });

  return { getChargeKeys: () => chargeKeys };
}

async function login(page, email, password) {
  await page.goto('/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/dashboard/);
  await expect(page.getByText(email)).toBeVisible();
}

async function registerSigningKey(page) {
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Set up signing key' }).click();
  await expect(page.getByText('Registered', { exact: true })).toBeVisible({ timeout: 15_000 });
}

test('login, ledger charge failure and retry, analytics, logout', async ({ page }) => {
  const fixtures = await installApiFixtures(page);
  await login(page, companies['a@example.test'].email, companies['a@example.test'].password);
  await registerSigningKey(page);

  await page.getByRole('link', { name: 'Ledger' }).click();
  await expect(page.getByText('Company A confidential charge')).toBeVisible();
  await page.getByRole('button', { name: 'New charge' }).click();
  await page.getByLabel('Amount (USD)').fill('12.34');
  await page.getByLabel('Description').fill('Simulated timeout charge');
  await page.getByLabel('Simulate backend timeout').check();
  await page.getByRole('button', { name: 'Submit charge' }).click();
  await expect(page.getByText('No charge was applied.')).toBeVisible();
  await page.getByRole('button', { name: 'View failure details' }).click();
  await expect(page.getByText('Transaction aborted - no charge was applied')).toBeVisible();
  await expect(page.getByText('Failure code: NETWORK_TIMEOUT')).toBeVisible();

  await page.getByLabel('Simulate backend timeout').uncheck();
  await page.getByLabel('Amount (USD)').fill('12.34');
  await page.getByLabel('Description').fill('Successful retry charge');
  await page.getByRole('button', { name: 'Submit charge' }).click();
  await expect(page.getByText('Successful retry charge')).toBeVisible();
  expect(fixtures.getChargeKeys()).toHaveLength(2);
  expect(fixtures.getChargeKeys()[0]).not.toBe(fixtures.getChargeKeys()[1]);

  await page.getByRole('link', { name: 'Analytics' }).click();
  await expect(page.getByRole('heading', { name: 'Usage analytics' })).toBeVisible();
  await expect(page.getByText('$84.00 of $100.00')).toBeVisible();
  await page.getByLabel('Range').selectOption('7d');
  await expect(page.getByText('Daily usage in dollars for the last 7 days')).toBeVisible();

  await page.getByRole('button', { name: 'Logout' }).first().click();
  await expect(page).toHaveURL(/login/);
});

test('tenant data and toasts are reset when switching organizations', async ({ page }) => {
  await installApiFixtures(page);
  await login(page, companies['a@example.test'].email, companies['a@example.test'].password);
  await registerSigningKey(page);
  await page.getByRole('link', { name: 'Ledger' }).click();
  await expect(page.getByText('Company A confidential charge')).toBeVisible();
  await page.getByRole('button', { name: 'New charge' }).click();
  await page.getByLabel('Amount (USD)').fill('1.00');
  await page.getByLabel('Description').fill('Company A toast trigger');
  await page.getByRole('button', { name: 'Submit charge' }).click();
  await expect(page.getByText('Charge completed.')).toBeVisible();

  await page.getByRole('button', { name: 'Logout' }).first().click();
  await expect(page).toHaveURL(/login/);
  await login(page, companies['b@example.test'].email, companies['b@example.test'].password);
  await page.getByRole('link', { name: 'Ledger' }).click();
  await expect(page.getByText('Company B private charge')).toBeVisible();
  await expect(page.getByText('Company A confidential charge')).toHaveCount(0);
  await expect(page.getByText('Company A toast trigger')).toHaveCount(0);
  await expect(page.getByText('Charge completed.')).toHaveCount(0);

  await page.getByRole('link', { name: 'Analytics' }).click();
  await expect(page.getByText('$19.00')).toBeVisible();
  await expect(page.getByText('$84.00')).toHaveCount(0);
});
