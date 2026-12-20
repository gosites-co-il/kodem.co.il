import { expect, test } from '@playwright/test';

test('a marketing name search starts one guest session and renders its search', async ({ page }) => {
  const businessName = 'מאו מאו';
  const setupData = { guest: true, businessSearch: { query: businessName, status: 'running' } };
  const workspace = { id: 'guest-workspace', onboardingStatus: 'IN_PROGRESS', setupData };
  const session = { user: { id: 'guest' }, role: 'owner', workspace };
  const setup = {
    workspace,
    step: 'business_discovery',
    setup: setupData,
  };
  const requests: unknown[] = [];
  await page.route('**/api/auth/refresh', (route) => route.fulfill({ status: 401 }));
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: session }));
  await page.route('**/api/workspace/setup', (route) => route.fulfill({ json: setup }));
  await page.route('**/api/workspace/setup/guest', (route) => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({
      json: { ...session, setup, accessToken: 'test-token', claimSecret: 'test-claim' },
    });
  });

  const query = new URLSearchParams({ businessName, returnTo: 'http://localhost:4321/' });
  await page.goto(`/setup/business-discovery?${query}`);
  const search = page.getByRole('heading', { name: `מחפשים את ${businessName} ברשת…` });
  await expect(search).toBeVisible();
  await expect(page).toHaveURL(/\/setup\/business-discovery$/);
  await page.reload();
  await expect(search).toBeVisible();
  expect(requests).toEqual([{ businessName }]);
});

for (const refreshStatus of [201, 400, 503]) {
  test(`idle guest search handles session renewal status ${refreshStatus}`, async ({ page }) => {
    const businessName = 'קפה הנמל';
    const setupData = { guest: true, businessSearch: { query: businessName, candidates: [], status: 'done' } };
    const workspace = { id: 'guest-workspace', onboardingStatus: 'IN_PROGRESS', setupData };
    const session = { workspace, user: { id: 'guest' }, role: 'owner' };
    const setup = { workspace, step: 'business_discovery', setup: setupData };
    const events: string[] = [];
    let guestStarted = false;
    await page.route('**/api/auth/refresh', (route) => {
      if (guestStarted) events.push('refresh');
      return guestStarted && refreshStatus === 201
        ? route.fulfill({ json: { ...session, accessToken: 'renewed-test-token' } })
        : route.fulfill({ status: guestStarted ? refreshStatus : 400 });
    });
    await page.route('**/api/auth/me', (route) => route.fulfill({ json: session }));
    await page.route('**/api/workspace/setup', (route) => route.fulfill({ json: setup }));
    await page.route('**/api/workspace/setup/guest', (route) => {
      guestStarted = true;
      return route.fulfill({ json: { ...session, setup, accessToken: 'initial-test-token', claimSecret: 'test-claim' } });
    });
    await page.route('**/api/workspace/setup/search', (route) => {
      const renewed = route.request().headers().authorization === 'Bearer renewed-test-token';
      events.push(renewed ? 'authenticated search' : 'unauthorized search');
      return renewed ? route.fulfill({ json: setup }) : route.fulfill({ status: 401 });
    });
    await page.goto(`/setup/business-discovery?${new URLSearchParams({ businessName })}`);
    await expect(page).toHaveURL(/\/setup\/business-discovery$/);
    await page.evaluate(() => {
      const expiredPayload = btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) - 1 }));
      localStorage.setItem('kodem_access_token', `test.${expiredPayload}.test`);
    });
    const corrected = 'קפה הנמל החדש';
    await page.getByRole('textbox', { name: 'שם העסק', exact: true }).fill(corrected);
    await page.getByRole('button', { name: 'חיפוש העסק' }).click();
    if (refreshStatus === 201) {
      await expect.poll(() => events).toEqual(['refresh', 'authenticated search']);
    } else if (refreshStatus === 400) {
      const restart = page.getByRole('link', { name: 'התחילו חיפוש חדש' });
      await expect(restart).toBeVisible();
      expect(events).toEqual(['refresh']);
      const newGuest = page.waitForRequest('**/api/workspace/setup/guest');
      await restart.click();
      expect((await newGuest).postDataJSON()).toEqual({ businessName: corrected });
    } else {
      await expect(page.getByRole('alert').filter({ hasText: 'החיפוש לא הושלם. נסו שוב.' })).toBeVisible();
      expect(await page.evaluate(() => localStorage.getItem('kodem_access_token') !== null)).toBe(true);
      expect(events).toEqual(['refresh']);
    }
  });
}

for (const unavailable of [false, true]) {
  test(`retry by business name after ${unavailable ? 'search is unavailable' : 'no matches'}`, async ({ page }) => {
    const businessName = 'מאו מאו';
    const setupData = {
      guest: true,
      businessSearch: {
        query: businessName, candidates: [], status: unavailable ? 'failed' : 'done',
        ...(unavailable ? { failure: 'not_configured' } : {}),
      },
    };
    const workspace = { id: 'guest-workspace', onboardingStatus: 'IN_PROGRESS', setupData };
    const session = { workspace, user: { id: 'guest' }, role: 'owner' };
    const setup = { workspace, step: 'business_discovery', setup: setupData };
    await page.route('**/api/auth/refresh', (route) => route.fulfill({ status: 401 }));
    await page.route('**/api/auth/me', (route) => route.fulfill({ json: session }));
    await page.route('**/api/workspace/setup', (route) => route.fulfill({ json: setup }));
    await page.route('**/api/workspace/setup/guest', (route) => route.fulfill({
      json: { ...session, setup, accessToken: 'test-token', claimSecret: 'test-claim' },
    }));
    await page.route('**/api/workspace/setup/search', (route) => {
      setup.setup.businessSearch = {
        ...setup.setup.businessSearch, status: 'running', query: route.request().postDataJSON().businessName,
      };
      return route.fulfill({ json: setup });
    });
    await page.goto(`/setup/business-discovery?${new URLSearchParams({ businessName })}`);
    const name = page.getByRole('textbox', { name: 'שם העסק', exact: true });
    await expect(name).toHaveValue(businessName);
    await expect(page.getByRole('textbox')).toHaveCount(1);
    await expect(page.getByText('לינק', { exact: false })).toHaveCount(0);
    await name.fill('https://instagram.com/cafe');
    await expect(page.locator('input[name="businessName"]:invalid')).toHaveCount(1);
    const corrected = 'קפה מאו מאו';
    await name.fill(` ${corrected} `);
    const request = page.waitForRequest('**/api/workspace/setup/search');
    await page.getByRole('button', { name: 'חיפוש העסק' }).click();
    expect((await request).postDataJSON()).toEqual({ businessName: corrected });
    await expect(page.getByRole('heading', { name: `מחפשים את ${corrected} ברשת…` })).toBeVisible();
  });
}
