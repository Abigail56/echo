import { expect, test } from '@playwright/test';

const echoId = 'a4d48a56-20c0-4bfc-8794-7712c3fc97da';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/auth/me')) {
      return route.fulfill({ json: { id: 'user-test', email: 'test@example.com', name: 'Test User' } });
    }
    if (path.endsWith('/echoes') && request.method() === 'GET') {
      return route.fulfill({ json: [{
        id: echoId, owner_id: 'user-test', handle: 'test-echo', name: 'Test ECHO', tagline: '',
        personality: 'Helpful', private_knowledge: '', public_knowledge: '',
        avatar_color: 'cyan', avatar_style: 'orb', is_public: false,
      }] });
    }
    if (path.endsWith(`/echoes/${echoId}/chat/history`)) {
      return route.fulfill({ json: [] });
    }
    if (path.endsWith(`/echoes/${echoId}/chat`) && request.method() === 'POST') {
      return route.fulfill({ json: { reply: 'This is a private ECHO response.', demo: false, sources: [] } });
    }
    if (path.includes(`/studio/${echoId}/`)) {
      return route.fulfill({ json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Unmocked API endpoint in browser test' } });
  });
});

test('dashboard opens a private ECHO chat with the question ready for review', async ({ page }) => {
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });

  await expect(page.getByRole('heading', { name: 'Welcome back, Test.' })).toBeVisible();
  await page.getByLabel('What would you like to ask?').fill('What should I focus on today?');
  await page.getByRole('button', { name: 'Continue in chat' }).click();

  await expect(page).toHaveURL(new RegExp(`/chat\\?echoId=${echoId}`));
  const message = page.getByLabel('Message');
  await expect(message).toHaveValue('What should I focus on today?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('This is a private ECHO response.')).toBeVisible();
});

test('ECHO Brain opens owner-controlled knowledge without avatar controls', async ({ page }) => {
  await page.goto('/brain', { waitUntil: 'domcontentloaded' });

  await expect(page.getByRole('heading', { name: 'ECHO Brain' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Teach your ECHO.' })).toBeVisible();
  await expect(page.getByText('Manage previously uploaded knowledge documents')).toBeVisible();
  await expect(page.getByText('Avatar Studio')).toHaveCount(0);
});

test('legacy avatar and World URLs lead to the simplified assistant experience', async ({ page }) => {
  await page.goto('/avatar-lab', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/chat$/);

  await page.goto('/world', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto('/meeting', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/chat$/);
});
