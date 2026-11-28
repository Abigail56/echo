import { expect, test } from '@playwright/test';

const avatarId = 'dd73ea75-1218-4ef3-92ce-606d5f7fbc0a';
const echoId = 'a4d48a56-20c0-4bfc-8794-7712c3fc97da';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/me')) {
      return route.fulfill({ json: { id: 'user-test', email: 'test@example.com', name: 'Test User' } });
    }
    if (path.endsWith('/avatar/providers/status')) {
      return route.fulfill({ json: {
        primary_provider: 'liveavatar',
        local: { enabled: false, configured: false, available: false, message: 'Not configured' },
        liveavatar: { enabled: true, authenticated: true, message: 'Mock LiveAvatar account', credits_left: '100' },
        tavus: {
          enabled: true, configured: false, authenticated: false, pal_accessible: false,
          message: 'Mock Tavus account unavailable',
        },
        capabilities: {},
      } });
    }
    if (path.endsWith('/avatar/catalog')) {
      return route.fulfill({ json: {
        avatars: [{
          id: avatarId, provider: 'liveavatar', name: 'Wayne Sandbox', status: 'ACTIVE',
          selectable: true, preview_url: null, thumbnail_url: null,
        }],
        providers: {
          local: { id: 'local', name: 'Local', enabled: false, configured: false, available: false, message: 'Not configured' },
          liveavatar: { id: 'liveavatar', name: 'LiveAvatar', enabled: true, configured: true, available: true, sandbox: true, default_avatar_id: avatarId },
          tavus: { id: 'tavus', name: 'Tavus', enabled: true, configured: false, available: false, message: 'Not configured' },
        },
      } });
    }
    if (path.endsWith('/avatar/live/preference')) {
      return route.fulfill({ json: { avatar_id: avatarId } });
    }
    if (path.endsWith('/avatar/live/usage')) {
      return route.fulfill({ json: { credits_left: 100 } });
    }
    if (path.endsWith('/echoes')) {
      return route.fulfill({ json: [{
        id: echoId, owner_id: 'user-test', handle: 'test-echo', name: 'Test ECHO', tagline: '',
        personality: 'Helpful', private_knowledge: '', public_knowledge: '',
        avatar_color: '#111111', avatar_style: 'default', is_public: false,
      }] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Unmocked API endpoint in browser test' } });
  });
});

test('shows a concise Live Studio and exposes ECHO chat only for the ECHO voice mode', async ({ page }) => {
  await page.goto('/meeting', { waitUntil: 'domcontentloaded' });

  await expect(page.getByRole('heading', { name: 'Live Studio' })).toBeVisible();
  await expect(page.getByText('Advanced settings & diagnostics')).toBeVisible();
  await expect(page.locator('.studio-advanced-settings')).not.toHaveAttribute('open', '');

  await page.getByLabel('Speaking mode').selectOption('echo');
  await expect(page.getByRole('heading', { name: 'Talk with ECHO' })).toBeVisible();
  await expect(page.getByPlaceholder('Ask your ECHO a question…')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Start ECHO voice' })).toBeEnabled();
  await expect(page.getByText('Original microphone passthrough is off.')).toBeVisible();
});

test('keeps provider-managed FULL and Tavus conversations distinct from ECHO chat', async ({ page }) => {
  await page.goto('/meeting', { waitUntil: 'domcontentloaded' });

  await page.getByLabel('Speaking mode').selectOption('full');
  await expect(page.getByRole('heading', { name: 'Talk with ECHO' })).toHaveCount(0);
  await expect(page.getByText('LiveAvatar FULL handles speech recognition, conversation and voice.')).toBeVisible();

  await page.getByLabel('Speaking mode').selectOption('tavus');
  await expect(page.getByText("Tavus runs the configured PAL's AI conversation.")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start Tavus AI' })).toBeDisabled();
  await expect(page.getByText(/Tavus PAL is unavailable/)).toBeVisible();
});
