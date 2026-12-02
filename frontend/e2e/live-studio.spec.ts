import { expect, test } from '@playwright/test';

const echoId = 'a4d48a56-20c0-4bfc-8794-7712c3fc97da';
let taskRecords: Array<Record<string, unknown>> = [];
let memoryRecords: Array<Record<string, unknown>> = [];
let documentRecords: Array<Record<string, unknown>> = [];
let conversationRecords: Array<Record<string, unknown>> = [];
let chatRequests: Array<Record<string, unknown>> = [];
let failNextChatResponse = false;

test.beforeEach(async ({ page }) => {
  taskRecords = [];
  memoryRecords = [];
  documentRecords = [];
  conversationRecords = [];
  chatRequests = [];
  failNextChatResponse = false;
  await page.route('**/api/v1/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/auth/me')) {
      return route.fulfill({ json: { id: 'user-test', email: 'test@example.com', name: 'Test User' } });
    }
    if (path.endsWith('/auth/login') && request.method() === 'POST') {
      return route.fulfill({ json: { id: 'user-test', email: 'test@example.com', name: 'Test User' } });
    }
    if (path.endsWith('/auth/logout') && request.method() === 'POST') {
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/account/export') && request.method() === 'GET') {
      return route.fulfill({ json: { profiles: [], memories: [], chat_history: [], tasks: [] } });
    }
    if (path.endsWith('/echoes') && request.method() === 'GET') {
      return route.fulfill({ json: [{
        id: echoId, owner_id: 'user-test', handle: 'test-echo', name: 'Test ECHO', tagline: '',
        personality: 'Helpful', private_knowledge: '', public_knowledge: '',
        avatar_color: 'cyan', avatar_style: 'orb', is_public: false,
      }] });
    }
    if (path.endsWith(`/echoes/${echoId}/conversations`)) {
      if (request.method() === 'GET') return route.fulfill({ json: conversationRecords });
      if (request.method() === 'POST') {
        const now = new Date().toISOString();
        const conversation = { id: `conversation-${conversationRecords.length + 1}`, title: 'New chat', created_at: now, updated_at: now };
        conversationRecords.unshift(conversation);
        return route.fulfill({ status: 201, json: conversation });
      }
    }
    if (path.includes(`/echoes/${echoId}/conversations/`) && path.endsWith('/history')) {
      return route.fulfill({ json: [] });
    }
    if (path.includes(`/echoes/${echoId}/conversations/`) && request.method() === 'DELETE') {
      const conversationId = path.split('/').at(-1);
      conversationRecords = conversationRecords.filter(conversation => conversation.id !== conversationId);
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith(`/echoes/${echoId}/chat`) && request.method() === 'POST') {
      const body = request.postDataJSON();
      chatRequests.push(body);
      const conversation = conversationRecords.find(item => item.id === body.conversation_id);
      if (conversation?.title === 'New chat') {
        conversation.title = String(body.message).slice(0, 120);
        conversation.updated_at = new Date().toISOString();
      }
      if (request.headers().accept?.includes('text/event-stream')) {
        if (failNextChatResponse) {
          failNextChatResponse = false;
          return route.fulfill({ status: 503, json: { detail: 'The AI provider is temporarily unavailable.' } });
        }
        return route.fulfill({
          contentType: 'text/event-stream',
          body: 'data: {"token":"This is a private ECHO response.\\n\\n**Grounded in your ECHO Brain.**\\n\\n```ts\\nconst answer = 42;\\n```"}\n\ndata: {"done":true,"demo":false,"sources":[]}\n\n',
        });
      }
      return route.fulfill({ json: { reply: 'This is a private ECHO response.', demo: false, sources: [] } });
    }
    if (path.endsWith(`/studio/${echoId}/uploaded-documents`)) {
      if (request.method() === 'GET') return route.fulfill({ json: documentRecords });
      if (request.method() === 'POST') {
        const document = { id: `document-${documentRecords.length + 1}`, filename: 'resume.txt', visibility: 'private', content_type: 'text/plain', characters: 42, created_at: new Date().toISOString() };
        documentRecords.push(document);
        return route.fulfill({ status: 201, json: document });
      }
    }
    if (path.endsWith('/tasks')) {
      if (request.method() === 'GET') return route.fulfill({ json: taskRecords });
      if (request.method() === 'POST') {
        const body = request.postDataJSON();
        const task = { ...body, id: `task-${taskRecords.length + 1}`, completed: false, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
        taskRecords.push(task);
        return route.fulfill({ status: 201, json: task });
      }
    }
    if (path.includes('/tasks/')) {
      const taskId = path.split('/').pop() || '';
      const index = taskRecords.findIndex(task => task.id === taskId);
      if (request.method() === 'PATCH' && index >= 0) {
        taskRecords[index] = { ...taskRecords[index], ...request.postDataJSON(), updated_at: new Date().toISOString() };
        return route.fulfill({ json: taskRecords[index] });
      }
      if (request.method() === 'DELETE' && index >= 0) {
        taskRecords.splice(index, 1);
        return route.fulfill({ status: 204 });
      }
    }
    if (path.endsWith(`/studio/${echoId}/memories`)) {
      if (request.method() === 'GET') return route.fulfill({ json: memoryRecords });
      if (request.method() === 'POST') {
        const memory = { ...request.postDataJSON(), id: `memory-${memoryRecords.length + 1}` };
        memoryRecords.push(memory);
        return route.fulfill({ status: 201, json: memory });
      }
    }
    if (path.includes(`/studio/${echoId}/memories/`)) {
      const memoryId = path.split('/').pop() || '';
      const index = memoryRecords.findIndex(memory => memory.id === memoryId);
      if (request.method() === 'PATCH' && index >= 0) {
        memoryRecords[index] = { ...memoryRecords[index], ...request.postDataJSON() };
        return route.fulfill({ json: memoryRecords[index] });
      }
      if (request.method() === 'DELETE' && index >= 0) {
        memoryRecords.splice(index, 1);
        return route.fulfill({ status: 204 });
      }
    }
    if (path.includes(`/studio/${echoId}/`)) {
      return route.fulfill({ json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Unmocked API endpoint in browser test' } });
  });
});

test('sign-in lands directly in the chat-first workspace', async ({ page }) => {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email address').fill('test@example.com');
  await page.getByLabel('Password').fill('test-password-only');
  await page.getByRole('button', { name: /Sign in/ }).click();

  await expect(page).toHaveURL(/\/chat/);
  await expect(page.getByRole('heading', { name: 'Chat' })).toBeVisible();
});

test('dashboard opens a private ECHO chat with the question ready for review', async ({ page }) => {
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });

  await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Test\./ })).toBeVisible();
  await page.getByLabel('Message ECHO').fill('What should I focus on today?');
  await page.getByRole('button', { name: 'Start Chat' }).click();

  await expect(page).toHaveURL(new RegExp(`/chat\\?echoId=${echoId}`));
  const message = page.getByRole('textbox', { name: 'Message' });
  await expect(message).toHaveValue('What should I focus on today?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('This is a private ECHO response.')).toBeVisible();
  await expect(page.getByText('Grounded in your ECHO Brain.')).toHaveCSS('font-weight', '700');
  await expect(page.getByText('const answer = 42;')).toBeVisible();
});

test('new chat creates an isolated conversation and sends its conversation id', async ({ page }) => {
  await page.goto(`/chat?echoId=${echoId}&new=1`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Conversations' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Saved conversations' }).getByRole('button')).toHaveCount(1);

  await page.getByRole('textbox', { name: 'Message' }).fill('What do you know about my experience?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('This is a private ECHO response.')).toBeVisible();
  expect(chatRequests).toHaveLength(1);
  expect(chatRequests[0]?.conversation_id).toBe(conversationRecords[0]?.id);
  await expect(page.getByRole('navigation', { name: 'Saved conversations' }).getByRole('button').first())
    .toContainText('What do you know about my experience?');

  await page.getByRole('button', { name: 'Start a new chat' }).click();
  await expect(page).toHaveURL(/conversationId=conversation-2/);
  await expect(page.getByRole('navigation', { name: 'Saved conversations' }).getByRole('button')).toHaveCount(2);
});

test('natural-language task requests require confirmation and save through the task API', async ({ page }) => {
  await page.goto(`/chat?echoId=${echoId}`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('textbox', { name: 'Message' }).fill('Remind me to submit my application tomorrow.');
  await page.getByRole('button', { name: 'Send' }).click();

  await expect(page.getByRole('region', { name: 'Task proposal' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Task proposal' })).toContainText('Reminder notifications are unavailable');
  expect(taskRecords).toHaveLength(0);
  expect(chatRequests).toHaveLength(0);
  await page.getByRole('button', { name: 'Confirm and create task' }).click();

  await expect(page.getByText(/Task saved: submit my application/)).toBeVisible();
  expect(taskRecords).toHaveLength(1);
  expect(taskRecords[0]?.title).toBe('submit my application');
  expect(taskRecords[0]?.due_at).toBeTruthy();
});

test('chat uploads documents as private ECHO Brain knowledge', async ({ page }) => {
  await page.goto(`/chat?echoId=${echoId}`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Choose a private document to upload').setInputFiles({
    name: 'resume.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Professional experience and skills.'),
  });

  await expect(page.getByRole('status')).toContainText('Added "resume.txt" to your private ECHO Brain');
  expect(documentRecords[0]?.visibility).toBe('private');
});

test('chat reports failures and retries without duplicating the user message', async ({ page }) => {
  failNextChatResponse = true;
  await page.goto(`/chat?echoId=${echoId}`, { waitUntil: 'domcontentloaded' });
  const message = page.getByRole('textbox', { name: 'Message' });
  await message.fill('Help me think this through.');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('.echo-chat-page .error')).toContainText('temporarily unavailable');
  await page.getByRole('button', { name: 'Retry response' }).click();
  await expect(page.getByText('This is a private ECHO response.')).toBeVisible();
  await expect(page.locator('.echo-chat-message.user')).toHaveCount(1);
});

test('ECHO Brain opens owner-controlled knowledge without avatar controls', async ({ page }) => {
  await page.goto('/brain', { waitUntil: 'domcontentloaded' });

  await expect(page.getByRole('heading', { name: 'ECHO Brain' })).toBeVisible();
  await page.getByRole('button', { name: 'Teach ECHO' }).click();
  await expect(page.getByRole('heading', { name: 'Teach your ECHO' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Review and organize' })).toBeVisible();
  await expect(page.getByText('Avatar Studio')).toHaveCount(0);
});

test('knowledge is saved with its category and can be searched', async ({ page }) => {
  await page.goto('/brain', { waitUntil: 'domcontentloaded' });

  await page.getByRole('button', { name: 'Teach ECHO' }).click();
  await page.getByLabel('Memory title').fill('Career direction');
  await page.getByLabel('Information').fill('I want to build accessible software.');
  await page.locator('.echo-memory-create select').first().selectOption('career');
  await page.getByRole('button', { name: 'Save knowledge' }).click();

  await expect(page.getByText('Career direction')).toBeVisible();
  const memoryCard = page.locator('.echo-memory-item').filter({ hasText: 'Career direction' });
  await expect(memoryCard).toContainText('Career');
  await page.getByLabel('Search knowledge').fill('accessible software');
  await expect(page.getByText('Career direction')).toBeVisible();
  expect(memoryRecords[0]?.category).toBe('career');
});

test('tasks are created and completed through the persistent API workflow', async ({ page }) => {
  await page.goto('/tasks', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Task', { exact: true }).fill('Review the project brief');
  await page.getByLabel('Priority').selectOption('high');
  await page.getByRole('button', { name: 'Add task' }).click();

  await expect(page.getByText('Review the project brief')).toBeVisible();
  expect(taskRecords[0]?.priority).toBe('high');
  await page.getByRole('button', { name: 'Complete Review the project brief' }).click();
  await page.getByRole('button', { name: 'Completed' }).click();
  await expect(page.getByText('Review the project brief')).toBeVisible();
  expect(taskRecords[0]?.completed).toBe(true);
});

test('workspace integrations show an unavailable state when APIs are absent', async ({ page }) => {
  await page.goto('/workspace?tab=email', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Email' })).toBeVisible();
  await expect(page.getByText('No live actions available')).toBeVisible();
  await expect(page.getByText('No account is shown as connected.')).toBeVisible();
});

test('core pages fit mobile, tablet, and desktop widths; mobile navigation is keyboard-dismissible', async ({ page }) => {
  for (const width of [390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of ['/dashboard', '/chat', '/brain', '/tasks', '/workspace']) {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
  const menuButton = page.getByRole('button', { name: 'Open menu' });
  await menuButton.click();
  await expect(page.getByRole('dialog', { name: 'Application sidebar' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Open menu' })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeFocused();
});

test('theme preference persists after navigating to another workspace page', async ({ page }) => {
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => page.locator('html').getAttribute('data-theme')).toBe('light');
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await expect.poll(() => page.locator('html').getAttribute('data-theme')).toBe('dark');
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await expect.poll(() => page.locator('html').getAttribute('data-theme')).toBe('light');
  await page.goto('/tasks', { waitUntil: 'domcontentloaded' });
  await expect.poll(() => page.locator('html').getAttribute('data-theme')).toBe('light');
});

test('main shell exposes Home, Documents, Integrations, and Notifications without avatar navigation', async ({ page }) => {
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
  const navigation = page.getByRole('navigation', { name: 'Workspace navigation' });
  await expect(navigation.getByRole('link', { name: 'Home' })).toBeVisible();
  const navLabels = await navigation.getByRole('link').allTextContents();
  expect(navLabels.indexOf('Chat')).toBeLessThan(navLabels.indexOf('ECHO Brain'));
  await expect(navigation.getByRole('link', { name: 'Documents' })).toBeVisible();
  await expect(navigation.getByRole('link', { name: 'Integrations' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Notifications' })).toBeVisible();
  await expect(navigation.getByText(/Avatar|Studio/i)).toHaveCount(0);
});

test('settings account export and sign-out controls use their real API workflows', async ({ page }) => {
  await page.goto('/settings', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await page.getByRole('button', { name: 'Download account data' }).click();
  await expect(page.getByRole('status')).toContainText('Your account export was downloaded.');

  await page.locator('.echo-account-menu summary').click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('legacy avatar and World URLs lead to the simplified assistant experience', async ({ page }) => {
  await page.goto('/avatar-lab', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto('/world', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto('/meeting', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveURL(/\/dashboard$/);
});
