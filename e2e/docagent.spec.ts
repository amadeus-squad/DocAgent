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
  await expect(page.getByRole('textbox', { name: 'Titre du document' })).toHaveValue('Document sans titre');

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
    await page.locator('input[type=file]').setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
    await expect(page.getByRole('textbox', { name: 'Titre du document' })).toHaveValue(name.replace(/\.[^.]+$/, ''));
    await expect(page.locator('.document-editor')).toHaveValue(new RegExp(expected));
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
  await page.getByRole('combobox', { name: 'Langue / Language / اللغة' }).selectOption('ar');
  await page.getByRole('textbox', { name: 'المستند', exact: true }).fill('تقرير تجريبي: ورشة قراءة تضم 24 مشاركًا.');
  await page.getByRole('button', { name: /إنشاء أول مستند/ }).click();
  await expect(page.locator('.document-editor')).toHaveValue(/24/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'التصاميم' }).click();
  await expect(page.getByRole('dialog').locator('.design-card')).toHaveCount(10);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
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
  await page.getByRole('button', { name: 'Annuler la dernière modification', exact: true }).click();
  await expect(editor).toHaveValue(sample);
});

test('ten designs can be chosen with /1…/10 and persist across login, reload and RTL', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', '5');
  await page.getByRole('button', { name: 'Designs' }).click();
  const gallery = page.getByRole('dialog', { name: 'Choisissez un design' });
  await expect(gallery.locator('.design-card')).toHaveCount(10);
  await expect(gallery.getByRole('button', { name: '/5 · Quicky' })).toHaveAttribute('aria-pressed', 'true');
  await gallery.getByLabel('Commande de design').fill('/9');
  await gallery.getByRole('button', { name: 'Appliquer' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', '9');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', '9');

  await register(page, 'designs');
  await page.getByRole('button', { name: 'Designs' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '/2 · Minuit' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', '2');
  await createDocument(page);
  const instruction = page.getByRole('textbox', { name: 'Consigne ou question (facultative)' });
  await instruction.fill('/10');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', '10');
  await expect(instruction).toBeEmpty();
  await expect(page.locator('.result-content')).toHaveCount(0);
  await instruction.fill('/11');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByRole('alert')).toContainText('/1 à /10');
  await expect(page.locator('html')).toHaveAttribute('data-theme', '10');
  await page.getByRole('combobox', { name: 'Langue / Language / اللغة' }).selectOption('ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.getByRole('button', { name: 'التصاميم' }).click();
  await expect(page.getByRole('dialog').locator('.design-card')).toHaveCount(10);
  await page.getByRole('dialog').getByRole('button', { name: '/5 · كويكي' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', '5');
});
