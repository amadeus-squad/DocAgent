import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { sample, pdfFixture, wordFixture, odtFixture, pptxFixture } from '../backend/fixtures.js';
import { extractDocument } from '../backend/extract.js';

const errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', error => errors.push(error.message));
});
test.afterEach(() => { expect(errors, 'No browser JavaScript crash').toEqual([]); });

async function register(page: Page, name: string) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Créer un compte', exact: true }).click();
  await page.getByLabel('Adresse e-mail').fill(`${name}-${Date.now()}@example.com`);
  await page.getByLabel('Mot de passe', { exact: true }).fill('browser-password-123');
  await page.locator('button.auth-submit').click();
  await expect(page.locator('.sidebar')).toBeVisible();
}
async function createDocument(page: Page) {
  await page.getByRole('textbox', { name: 'Document', exact: true }).fill(sample);
  await page.getByRole('button', { name: /Créer mon premier document/ }).click();
  await expect(page.locator('.document-editor')).toHaveValue(sample);
}
/** Download through the Export menu: Exporter → Télécharger un fichier… → format. */
async function downloadAs(page: Page, format: string) {
  await page.getByRole('button', { name: /Exporter/ }).click();
  await page.getByRole('menuitem', { name: /Télécharger un fichier/ }).click();
  await page.locator(`[role="menuitem"][data-format="${format}"]`).click();
}
async function action(page: Page, name: string) {
  const response = page.waitForResponse(response => response.url().endsWith('/run') && response.request().method() === 'POST');
  await page.locator('.action-grid').getByRole('button', { name: new RegExp(name) }).click();
  expect((await response).status()).toBe(200);
  await expect(page.locator('.result-content')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
}

test('registration, text input, editing, exports, history, imports, languages, deletion and login', async ({ page }) => {
  await register(page, 'workflow');
  await createDocument(page);
  await expect(page.getByRole('textbox', { name: 'Titre du document' })).toHaveValue('Rapport fictif : atelier numérique.');
  await expect(page.locator('.sidebar .privacy-card')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Designs' })).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Titre du document' }).fill('Mon rapport');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.locator('.version-pill')).toHaveText('v2');
  for (const format of ['txt', 'md', 'json']) {
    const downloaded = page.waitForEvent('download');
    await downloadAs(page, format);
    const file = await downloaded;
    const data = readFileSync((await file.path())!, 'utf8');
    expect(data).toContain('24 inscrits');
    expect(file.suggestedFilename()).toMatch(new RegExp(`\\.${format}$`));
  }
  await page.getByRole('button', { name: /Historique/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Version 1', { exact: true })).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await dialog.getByRole('button', { name: 'Restaurer', exact: true }).last().click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.version-pill')).toHaveText('v3');
  await expect(page.getByRole('textbox', { name: 'Titre du document' })).toHaveValue('Rapport fictif : atelier numérique.');

  for (const [name, buffer, expected] of [
    ['texte.txt', Buffer.from(sample), '24 inscrits'],
    ['rapport.pdf', pdfFixture(), '24 participants'],
    ['rapport.docx', wordFixture(sample), '24 inscrits'],
    ['rapport.odt', odtFixture(), 'Bonjour monde'],
    ['slides.pptx', pptxFixture(), 'Rapport annuel'],
    ['donnees.csv', Buffer.from('Nom,Age\nAmina,34'), 'Amina,34'],
    ['page.html', Buffer.from('<html><body><h1>Rapport annuel</h1><p>24 inscrits</p></body></html>'), '24 inscrits'],
    ['notes.rtf', Buffer.from(String.raw`{\rtf1\ansi Bonjour \b gras\b0.}`), 'Bonjour gras.'],
    ['ancien.doc', readFileSync(new URL('../backend/test-fixtures/legacy-word.doc', import.meta.url)), 'This is a test of reviewing'],
  ] as const) {
    const imported = page.waitForResponse(response => response.url().endsWith('/api/import') && response.request().method() === 'POST');
    await page.locator('input[type=file]').setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
    expect((await imported).status()).toBe(200);
    await expect(page.locator('.document-editor')).toHaveValue(new RegExp(expected));
    await expect(page.getByRole('textbox', { name: 'Titre du document' })).not.toHaveValue(name.replace(/\.[^.]+$/, ''));
    await expect(page.getByRole('alert')).toHaveCount(0);
  }
  // The imported legacy Word file can be downloaded again in a modern format,
  // with the edited content and without the original binary layout.
  const sourceDownload = page.waitForEvent('download');
  await downloadAs(page, 'doc');
  const sourceFile = await sourceDownload;
  expect(sourceFile.suggestedFilename()).toMatch(/\.docx$/);
  const roundTrip = await extractDocument(sourceFile.suggestedFilename(), readFileSync((await sourceFile.path())!));
  expect(roundTrip.content).toContain('This is a test of reviewing');

  await page.locator('input[type=file]').setInputFiles({ name: 'corrompu.doc', mimeType: 'application/msword', buffer: Buffer.from('unsupported') });
  await expect(page.getByRole('alert')).toContainText('invalide');
  await page.getByRole('button', { name: 'Fermer', exact: true }).click();
  const language = page.getByRole('combobox', { name: 'Langue / Language / اللغة', exact: true });
  await language.selectOption('en');
  await expect(page.getByRole('button', { name: /New document/ })).toBeVisible();
  await language.selectOption('ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('button', { name: /مستند جديد/ })).toBeVisible();
  await language.selectOption('fr');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Document', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Déconnexion/ }).click();
  await expect(page.locator('.auth-form')).toBeVisible();
  await page.getByLabel('Mot de passe', { exact: true }).fill('browser-password-123');
  await page.locator('button.auth-submit').click();
  await expect(page.locator('.sidebar')).toBeVisible();
});

test('five functions, acceptance/refusal, synthesis exports and chat (AI simulated)', async ({ page }) => {
  await register(page, 'agents');
  await createDocument(page);
  await action(page, 'Analyser');
  await expect(page.locator('.analysis-details')).toContainText('24 inscrits');
  await expect(page.locator('.document-editor')).toHaveValue(sample);
  await action(page, 'Améliorer');
  await expect(page.locator('.suggestion')).toHaveCount(2);
  await page.getByRole('button', { name: 'Refuser', exact: true }).last().click();
  await page.getByRole('button', { name: /Accepter/ }).click();
  await expect(page.locator('.document-editor')).toHaveValue(/Les participants doivent apporter leur ordinateur/);
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await action(page, 'Vérifier');
  await expect(page.locator('.issue.critical')).toContainText('Deux dates');
  await action(page, 'Structurer');
  await expect(page.locator('.report-preview')).toContainText('24 inscrits');
  await page.getByRole('button', { name: /Accepter/ }).click();
  await expect(page.locator('.document-editor')).toHaveValue(/^# Rapport/);
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await action(page, 'Synthétiser');
  await expect(page.locator('.report-preview')).toContainText('24 inscrits');
  for (const format of ['Markdown', 'JSON']) {
    const downloaded = page.waitForEvent('download');
    await page.locator('.result-export').getByRole('button', { name: format, exact: true }).click();
    expect(readFileSync((await (await downloaded).path())!, 'utf8')).toContain('24 inscrits');
  }
  await page.getByRole('textbox', { name: 'Consigne ou question (facultative)', exact: true }).fill('Quel est le budget ?');
  await page.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(page.locator('.summary-text')).toContainText('budget est à compléter');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('document conversation keeps its questions and answers after reload (AI simulated)', async ({ page }) => {
  await register(page, 'conversation');
  await createDocument(page);
  const prompt = page.getByRole('textbox', { name: 'Consigne ou question (facultative)', exact: true });
  for (const question of ['Combien de places ?', 'Et le budget ?']) {
    const response = page.waitForResponse(result => result.url().endsWith('/run') && result.request().method() === 'POST');
    await prompt.fill(question);
    await page.getByRole('button', { name: 'Envoyer', exact: true }).click();
    expect((await response).status()).toBe(200);
  }
  await expect(page.locator('.conversation-question')).toHaveText(['VousCombien de places ?', 'VousEt le budget ?']);
  await expect(page.locator('.conversation-answer')).toContainText('budget est à compléter');
  await page.reload();
  await page.locator('.sidebar .doc-link').first().click();
  await page.getByRole('tab', { name: /Résultats récents/ }).click();
  await expect(page.locator('.recent-list')).toContainText('Et le budget ?');
  await page.locator('.recent-list button').filter({ hasText: 'Et le budget ?' }).click();
  await expect(page.locator('.conversation-question')).toHaveText(['VousCombien de places ?', 'VousEt le budget ?']);
  await expect(page.locator('.conversation-answer')).toContainText('budget est à compléter');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('plain-text 429 is shown as a rate limit, not a server outage', async ({ page }) => {
  await page.goto('/');
  await page.route('**/api/auth/login', route => route.fulfill({ status: 429, contentType: 'text/plain', body: 'Too many requests' }));
  await page.getByLabel('Adresse e-mail').fill('rate-limit@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('browser-password-123');
  await page.locator('button.auth-submit').click();
  await expect(page.getByRole('alert')).toContainText('Trop de requêtes');
  await expect(page.getByRole('alert')).not.toContainText('Serveur indisponible');
});

test('missing backend at startup is visible rather than silently ignored', async ({ page }) => {
  await page.route('**/api/**', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Backend inaccessible. Lancez npm run dev depuis la racine.' }) }));
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Backend inaccessible');
  await expect(page.locator('.auth-form')).toBeVisible();
});

test('mobile layout and Arabic text entry', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await register(page, 'mobile');
  const openMenu = page.getByRole('button', { name: 'Ouvrir le menu' });
  await expect(openMenu).toBeVisible();
  await expect(page.locator('#docagent-navigation')).toBeHidden();
  await openMenu.click();
  await expect(page.locator('#docagent-navigation')).toBeVisible();
  await page.getByRole('combobox', { name: 'Langue / Language / اللغة' }).selectOption('ar');
  await page.getByRole('button', { name: 'إغلاق القائمة' }).first().click();
  await expect(page.locator('#docagent-navigation')).toBeHidden();
  await page.getByRole('textbox', { name: 'المستند', exact: true }).fill('تقرير تجريبي: ورشة قراءة تضم 24 مشاركًا.');
  await page.getByRole('button', { name: /إنشاء أول مستند/ }).click();
  await expect(page.locator('.document-editor')).toHaveValue(/24/);
  await expect(page.getByRole('textbox', { name: 'عنوان المستند' })).toHaveValue('تقرير تجريبي: ورشة قراءة تضم 24 مشاركًا.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('mobile navigation keeps the editor available at narrow and tablet widths', async ({ page }) => {
  const externalFontRequests: string[] = [];
  page.on('request', request => {
    if (/^https:\/\/fonts\.(?:googleapis|gstatic)\.com\//.test(request.url())) externalFontRequests.push(request.url());
  });
  await page.setViewportSize({ width: 320, height: 700 });
  await register(page, 'responsive');
  await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
  await expect(page.getByRole('button', { name: 'Nouveau document' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#docagent-navigation')).toBeHidden();
  await createDocument(page);
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.locator('.document-editor')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `No horizontal overflow at ${width}px`).toBe(true);
    if (width === 390) {
      const editorHeight = await page.locator('.editor-panel').evaluate(element => element.getBoundingClientRect().height);
      const assistantTop = await page.locator('.assistant-panel').evaluate(element => element.getBoundingClientRect().top);
      expect(editorHeight, 'Mobile document editor should not consume the entire screen').toBeLessThan(540);
      expect(assistantTop, 'Mobile AI assistant should be discoverable near the first screen').toBeLessThan(850);
    }
  }
  expect(externalFontRequests).toEqual([]);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
  await page.getByRole('button', { name: 'Nouveau document' }).click();
  await expect(page.locator('#docagent-navigation')).toBeHidden();
});

test('real Vite proxy returns explicit JSON when the backend port is closed', async ({ page }) => {
  const response = page.waitForResponse(response => response.url().endsWith('/api/auth/me'));
  await page.goto('http://127.0.0.1:5176');
  const unavailable = await response;
  expect(unavailable.status()).toBe(503);
  expect((await unavailable.json()).code).toBe('BACKEND_UNREACHABLE');
  await expect(page.getByRole('alert')).toContainText('Backend inaccessible');
  await expect(page.locator('.auth-form')).toBeVisible();
});

test('targeted correction and undo preserve the rest of the source (AI simulated)', async ({ page }) => {
  await register(page, 'targeted');
  await createDocument(page);
  const selection = 'Les participant doit apporter leurs ordinateur.';
  const editor = page.locator('.document-editor');
  await editor.evaluate((node, passage) => {
    const element = node as HTMLTextAreaElement;
    const start = element.value.indexOf(passage);
    element.focus();
    element.setSelectionRange(start, start);
  }, selection);
  await editor.press('Shift+End');
  await expect(page.locator('.selection-note')).toBeVisible();
  await page.getByRole('textbox', { name: 'Consigne ou question (facultative)', exact: true }).fill('Corrige seulement ce passage.');
  await action(page, 'Améliorer');
  await expect(page.locator('.suggestion')).toHaveCount(1);
  await page.getByRole('button', { name: /Accepter/ }).click();
  await expect(editor).toHaveValue(sample.replace(selection, 'Les participants doivent apporter leur ordinateur.'));
  await expect(page.locator('.selection-note')).toHaveCount(0);
  await page.getByRole('button', { name: 'Annuler la dernière modification', exact: true }).click();
  await expect(editor).toHaveValue(sample);
  await action(page, 'Analyser');
});

test('design 4 stays fixed and automatically generated titles remain editable', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', '4');
  await page.evaluate(() => localStorage.setItem('docagent-design', '9'));
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', '4');
  await register(page, 'titles');
  await page.getByRole('button', { name: 'Nouveau document' }).click();
  const title = page.getByRole('textbox', { name: 'Titre du document' });
  const editor = page.locator('.document-editor');
  await expect(title).toHaveValue('Document sans titre');
  await editor.fill('# Mon étude\n\nPremier texte.');
  await expect(title).toHaveValue('Mon étude');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.reload();
  await page.locator('.sidebar .doc-link').filter({ hasText: 'Mon étude' }).click();
  await expect(title).toHaveValue('Mon étude');
  await editor.fill('# Nouvelle étude\n\nPremier texte.');
  await expect(title).toHaveValue('Nouvelle étude');
  await title.fill('Titre choisi');
  await editor.fill('# Texte modifié\n\nDeuxième texte.');
  await expect(title).toHaveValue('Titre choisi');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.reload();
  await page.locator('.sidebar .doc-link').filter({ hasText: 'Titre choisi' }).click();
  await expect(title).toHaveValue('Titre choisi');
});
