import { expect, test } from '@playwright/test';

const echoId = 'a4d48a56-20c0-4bfc-8794-7712c3fc97da';
let taskRecords: Array<Record<string, unknown>> = [];
let memoryRecords: Array<Record<string, unknown>> = [];
let documentRecords: Array<Record<string, unknown>> = [];
let knowledgeDocuments: Array<Record<string, unknown>> = [];
let conversationRecords: Array<Record<string, unknown>> = [];
let chatRequests: Array<Record<string, unknown>> = [];
let failNextChatResponse = false;
let failNextKnowledgeImport = false;

test.beforeEach(async ({ page }) => {
  taskRecords = [];
  memoryRecords = [];
  documentRecords = [];
  knowledgeDocuments = [];
  conversationRecords = [];
  chatRequests = [];
  failNextChatResponse = false;
  failNextKnowledgeImport = false;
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
    if (path.endsWith(`/studio/${echoId}/documents/import`) && request.method() === 'POST') {
      if (failNextKnowledgeImport) {
        failNextKnowledgeImport = false;
        return route.fulfill({ status: 422, json: { detail: 'Could not extract text from this file.' } });
      }
      const now = new Date().toISOString();
      const document = {
        id: `knowledge-document-${knowledgeDocuments.length + 1}`,
        echo_id: echoId,
        title: 'meeting-notes.txt',
        visibility: 'private',
        section_count: 1,
        created_at: now,
      };
      const memory = {
        id: `imported-memory-${memoryRecords.length + 1}`,
        echo_id: echoId,
        document_id: document.id,
        title: 'meeting-notes.txt',
        content: 'Team preferences and project notes.',
        visibility: 'private',
        category: 'general',
        created_at: now,
      };
      knowledgeDocuments.unshift(document);
      memoryRecords.unshift(memory);
      return route.fulfill({
        status: 201,
        json: { memory, document, sections: 1, truncated: false, notice: 'Saved 1 searchable memory section.' },
      });
    }
    if (path.endsWith(`/studio/${echoId}/documents`) && request.method() === 'GET') {
      return route.fulfill({ json: knowledgeDocuments });
    }
    if (path.includes(`/studio/${echoId}/documents/`)) {
      const documentId = path.split('/').pop() || '';
      const index = knowledgeDocuments.findIndex(document => document.id === documentId);
      if (request.method() === 'PATCH' && index >= 0) {
        knowledgeDocuments[index] = { ...knowledgeDocuments[index], ...request.postDataJSON() };
        memoryRecords = memoryRecords.map(memory => memory.document_id === documentId
          ? { ...memory, visibility: knowledgeDocuments[index].visibility }
          : memory);
        return route.fulfill({ json: knowledgeDocuments[index] });
      }
      if (request.method() === 'DELETE' && index >= 0) {
        knowledgeDocuments.splice(index, 1);
        memoryRecords = memoryRecords.filter(memory => memory.document_id !== documentId);
        return route.fulfill({ status: 204 });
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
        const memory = {
          ...request.postDataJSON(),
          id: `memory-${memoryRecords.length + 1}`,
          echo_id: echoId,
          document_id: null,
          created_at: new Date().toISOString(),
        };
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
        const [removed] = memoryRecords.splice(index, 1);
        if (removed?.document_id) {
          const documentIndex = knowledgeDocuments.findIndex(document => document.id === removed.document_id);
          if (documentIndex >= 0) {
            const remaining = memoryRecords.filter(memory => memory.document_id === removed.document_id).length;
            if (remaining) knowledgeDocuments[documentIndex].section_count = remaining;
            else knowledgeDocuments.splice(documentIndex, 1);
          }
        }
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
  await expect(page.getByText('Manage what ECHO knows about you.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your knowledge starts here.' })).toBeVisible();
  await expect(page.locator('.document-import-v11, .document-library-v14')).toHaveCount(0);
  await page.locator('.echo-add-knowledge-trigger').click();
  await expect(page.getByRole('menu', { name: 'Add knowledge' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Teach ECHO' }).click();
  await expect(page.getByRole('heading', { name: 'Teach ECHO' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Review knowledge' })).toBeVisible();
  await expect(page.getByText('Avatar Studio')).toHaveCount(0);
});

test('manual knowledge defaults to private and requires confirmation before public sharing', async ({ page }) => {
  await page.goto('/brain', { waitUntil: 'domcontentloaded' });

  await page.locator('.echo-add-knowledge-trigger').click();
  await page.getByRole('menuitem', { name: 'Add manually' }).click();
  const entryDialog = page.locator('dialog[aria-labelledby="knowledge-entry-heading"]');
  await expect(entryDialog.getByLabel('Visibility')).toHaveValue('private');
  await entryDialog.getByLabel('Title').fill('Career direction');
  await entryDialog.getByLabel('Information').fill('I want to build accessible software.');
  await entryDialog.getByLabel('Category').selectOption('career');
  await entryDialog.getByLabel('Visibility').selectOption('public');
  const approval = entryDialog.getByRole('checkbox', { name: 'I approve using this knowledge in public ECHO replies.' });
  const saveButton = entryDialog.getByRole('button', { name: 'Save knowledge' });
  await expect(saveButton).toBeDisabled();
  await approval.check();
  await saveButton.click();

  const memoryRow = page.getByRole('button', { name: 'View Career direction details' });
  await expect(memoryRow).toContainText('Career');
  await expect(memoryRow).toContainText('Public');
  expect(memoryRecords[0]?.category).toBe('career');
  expect(memoryRecords[0]?.visibility).toBe('public');
});

test('Teach ECHO reviews knowledge before saving and supports search, filtering, editing, and deletion', async ({ page }) => {
  await page.goto('/brain', { waitUntil: 'domcontentloaded' });
  await page.locator('.echo-add-knowledge-trigger').click();
  await page.getByRole('menuitem', { name: 'Teach ECHO' }).click();
  await page.getByLabel('Title').fill('Career direction');
  await page.getByLabel('Information').fill('I want to build accessible software.');
  await page.getByLabel('Category').selectOption('career');
  await page.getByRole('button', { name: 'Review knowledge' }).click();
  await expect(page.getByText('Confirm this is accurate before adding it to ECHO Brain.')).toBeVisible();
  expect(memoryRecords).toHaveLength(0);
  await page.getByRole('button', { name: 'Approve and save' }).click();

  const memoryRow = page.getByRole('button', { name: 'View Career direction details' });
  await expect(memoryRow).toContainText('Career');
  await expect(memoryRow).toContainText('Private');
  await page.getByLabel('Search your knowledge').fill('accessible software');
  await expect(memoryRow).toBeVisible();
  await page.locator('.echo-brain-categories').getByRole('button', { name: 'Career' }).click();
  await expect(memoryRow).toBeVisible();
  await page.getByLabel('Search your knowledge').fill('not found');
  await expect(page.getByText('No matching knowledge.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();

  await memoryRow.click();
  const detail = page.locator('.echo-brain-detail-dialog');
  await expect(detail.getByRole('heading', { name: 'Career direction' })).toBeVisible();
  await detail.getByRole('button', { name: 'Edit' }).click();
  await detail.getByLabel('Title').fill('Career goals');
  await detail.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'View Career goals details' })).toBeVisible();

  page.once('dialog', dialog => dialog.accept());
  await detail.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: 'Your knowledge starts here.' })).toBeVisible();
  expect(memoryRecords).toHaveLength(0);
});

test('document imports stay private by default and grouped management lives in Documents', async ({ page }) => {
  await page.goto('/brain', { waitUntil: 'domcontentloaded' });
  await page.locator('.echo-add-knowledge-trigger').click();
  await page.getByRole('menuitem', { name: 'Import from document' }).click();
  const importDialog = page.locator('.echo-brain-import-dialog');
  await expect(importDialog.getByLabel('Visibility')).toHaveValue('private');
  await page.getByLabel('Choose a document').setInputFiles({
    name: 'meeting-notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Team preferences and project notes.'),
  });
  await importDialog.getByRole('button', { name: /Import knowledge/ }).click();

  await expect(importDialog.getByRole('status')).toContainText('Saved 1 searchable memory section.');
  await importDialog.getByRole('button', { name: 'Close document import' }).click();
  expect(memoryRecords[0]?.visibility).toBe('private');
  const importedRow = page.getByRole('button', { name: /View meeting-notes.txt details/ });
  await expect(importedRow).toContainText('From meeting-notes.txt');
  await importedRow.click();
  await expect(page.locator('.echo-brain-detail-dialog')).toContainText('meeting-notes.txt');
  await page.locator('.echo-brain-detail-dialog').getByRole('button', { name: 'Close knowledge details' }).click();
  await expect(page.locator('.document-library-v14')).toHaveCount(0);

  await page.goto('/workspace?tab=documents', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Imported knowledge groups' })).toBeVisible();
  await expect(page.getByText('meeting-notes.txt')).toBeVisible();
  await expect(page.getByText('1 section')).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Share publicly' }).click();
  await expect(page.locator('.document-library-v14 [role="status"]')).toContainText('is now public');
  expect(memoryRecords[0]?.visibility).toBe('public');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Delete document' }).click();
  await expect(page.locator('.document-library-v14')).toContainText('No imported knowledge groups yet.');
  expect(memoryRecords).toHaveLength(0);
});

test('document import errors are shown without creating knowledge', async ({ page }) => {
  failNextKnowledgeImport = true;
  await page.goto('/brain', { waitUntil: 'domcontentloaded' });
  await page.locator('.echo-add-knowledge-trigger').click();
  await page.getByRole('menuitem', { name: 'Import from document' }).click();
  const importDialog = page.locator('.echo-brain-import-dialog');
  await page.getByLabel('Choose a document').setInputFiles({
    name: 'broken.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not extractable'),
  });
  await importDialog.getByRole('button', { name: /Import knowledge/ }).click();
  await expect(importDialog.getByRole('alert')).toContainText('Could not extract text from this file.');
  expect(memoryRecords).toHaveLength(0);
});

test('Brain controls fit a mobile viewport without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/brain', { waitUntil: 'domcontentloaded' });
  await expect(page.getByLabel('Search your knowledge')).toBeVisible();
  await page.locator('.echo-add-knowledge-trigger').click();
  await expect(page.getByRole('menuitem', { name: 'Import from document' })).toBeVisible();
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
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
