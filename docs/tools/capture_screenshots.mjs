#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const playwrightPath = process.env.PLAYWRIGHT_MODULE || '/tmp/pw-tools/node_modules/playwright-core';
const { chromium } = require(playwrightPath);

const BASE_URL = process.env.FRONTEND_URL || 'http://localhost:5175';
const OUT_DIR = path.resolve(process.cwd(), 'docs/screenshots');
const SAMPLE_SCAN_FILE = process.env.SAMPLE_SCAN_FILE || '/tmp/demo-docs/aurelia_passport_valid.jpg';

const FORBIDDEN_TEXT_PATTERNS = [
  /\bundefined\b/,
  /\bNaN\b/,
  /Dhruvil/i,
  /WhatsApp Image/i,
];

async function settle(page, extraMs = 1500) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  // Wait for any visible spinner to finish
  await page
    .waitForFunction(
      () => {
        const spinners = Array.from(document.querySelectorAll('.animate-spin'));
        return spinners.every((el) => {
          const style = window.getComputedStyle(el);
          return style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0';
        });
      },
      { timeout: 15000 }
    )
    .catch(() => {});
  await page.waitForTimeout(extraMs);
}

async function assertCleanPage(page, name) {
  const text = await page.evaluate(() => document.body.innerText || '');
  for (const pat of FORBIDDEN_TEXT_PATTERNS) {
    if (pat.test(text)) {
      throw new Error(`Screenshot "${name}" failed hygiene check: matched ${pat}`);
    }
  }
}

async function loginThroughUI(page, email, password) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
  await settle(page, 800);
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 15000 }),
    page.click('button[type="submit"]'),
  ]);
  await settle(page, 1200);
}

async function logoutThroughUI(page) {
  // Open user menu button in header and click Sign Out
  const signOutBtn = page.locator('button:has-text("Sign Out")');
  if (!(await signOutBtn.isVisible().catch(() => false))) {
    const profileTrigger = page.locator('header button').filter({ has: page.locator('svg') }).nth(1);
    await profileTrigger.click().catch(() => {});
    await page.waitForTimeout(250);
  }
  if (await signOutBtn.isVisible().catch(() => false)) {
    await signOutBtn.click();
    await settle(page, 800);
  } else {
    await page.evaluate(() => {
      sessionStorage.clear();
    });
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
    await settle(page, 600);
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const executablePath =
    process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: [
      '--no-sandbox',
      '--enable-webgl',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
    ],
  });

  const consoleErrors = [];
  const pageErrors = [];

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });

    // Enforce light theme matching README captures before any script executes
    await context.addInitScript(() => {
      localStorage.setItem('docshield-theme', 'light');
    });

    const page = await context.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(`[${page.url()}] ${msg.text()}`);
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(`[${page.url()}] ${err.message}`);
    });

    // 1. Login as fictional demo officer
    await loginThroughUI(page, 'officer@docshield.ai', 'OfficerPassword123!');

    // 2. Capture Home Hero (wait for CyberTextScramble ~1.2s + entrance animations to settle)
    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded' });
    await settle(page, 2500);
    await page.waitForFunction(() => document.body.innerText.includes('built for AI threats'), { timeout: 10000 });
    await assertCleanPage(page, '01_landing_hero.png');
    await page.screenshot({ path: path.join(OUT_DIR, '01_landing_hero.png') });

    // 3. Capture Screening Capabilities (Six screening tools grid)
    await page.evaluate(() => {
      const heading = Array.from(document.querySelectorAll('h2')).find((el) =>
        el.textContent?.includes('Six screening tools')
      );
      if (heading) {
        const section = heading.closest('section');
        if (section) window.scrollTo(0, section.offsetTop + 40);
      }
    });
    await settle(page, 1200);
    await assertCleanPage(page, '02_security_engines.png');
    await page.screenshot({ path: path.join(OUT_DIR, '02_security_engines.png') });

    // 4. Capture Interactive Preview (Four documents. One scanner + Interactive3DScanHero)
    await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Passport'
      );
      if (btn) btn.click();
    });
    await page.waitForSelector('svg[role="img"][aria-label*="Passport specimen"]', { timeout: 5000 }).catch(() => {});
    await page.evaluate(() => {
      const heading = Array.from(document.querySelectorAll('h1, h2')).find((el) =>
        el.textContent?.includes('Four documents')
      );
      if (heading) {
        const section = heading.closest('section');
        if (section) window.scrollTo(0, section.offsetTop - 56);
      }
    });
    await settle(page, 800);
    await assertCleanPage(page, '03_3d_enclave_sandbox.png');
    await page.screenshot({ path: path.join(OUT_DIR, '03_3d_enclave_sandbox.png') });

    // 5. Capture Scanner with a completed scan result
    await page.goto(`${BASE_URL}/scanner`, { waitUntil: 'domcontentloaded' });
    await settle(page, 1000);
    await page.setInputFiles('input[type="file"]', SAMPLE_SCAN_FILE);
    await page.waitForTimeout(400);
    await page.click('button:has-text("Initiate")');
    await page.waitForSelector('button:has-text("View in Vault")', { timeout: 30000 });
    // Dismiss top inline banner if present so the verdict card & breakdown are unobstructed
    const dismissBtn = page.locator('button:has-text("Dismiss")');
    if (await dismissBtn.isVisible().catch(() => false)) {
      await dismissBtn.click();
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle(page, 1200);
    await assertCleanPage(page, '04_screening_dashboard.png');
    await page.screenshot({ path: path.join(OUT_DIR, '04_screening_dashboard.png') });

    // 6. Capture Reports
    await page.goto(`${BASE_URL}/reports`, { waitUntil: 'domcontentloaded' });
    await settle(page, 1500);
    await assertCleanPage(page, '05_compliance_reports.png');
    await page.screenshot({ path: path.join(OUT_DIR, '05_compliance_reports.png') });

    // 7. Capture Intelligence
    await page.goto(`${BASE_URL}/intelligence`, { waitUntil: 'domcontentloaded' });
    await settle(page, 1200);
    await assertCleanPage(page, '06_intelligence_stack.png');
    await page.screenshot({ path: path.join(OUT_DIR, '06_intelligence_stack.png') });

    // 8. Capture Threats
    await page.goto(`${BASE_URL}/threats`, { waitUntil: 'domcontentloaded' });
    await settle(page, 1500);
    await assertCleanPage(page, '07_threat_matrix.png');
    await page.screenshot({ path: path.join(OUT_DIR, '07_threat_matrix.png') });

    // 9. Capture Vault with an opened record
    await page.goto(`${BASE_URL}/vault`, { waitUntil: 'domcontentloaded' });
    await settle(page, 1500);
    await assertCleanPage(page, '08_document_vault.png');
    await page.screenshot({ path: path.join(OUT_DIR, '08_document_vault.png') });

    // 10. Switch to Admin account and capture Admin Overview + Review Queue
    await logoutThroughUI(page);
    await loginThroughUI(page, 'admin@docshield.ai', 'AdminPassword123!');

    await page.goto(`${BASE_URL}/admin`, { waitUntil: 'domcontentloaded' });
    await settle(page, 1500);
    await assertCleanPage(page, '09_admin_overview.png');
    await page.screenshot({ path: path.join(OUT_DIR, '09_admin_overview.png') });

    await page.locator('aside button:has-text("Review Queue")').click();
    await page.mouse.move(0, 0);
    await settle(page, 1200);
    await assertCleanPage(page, '10_review_queue.png');
    await page.screenshot({ path: path.join(OUT_DIR, '10_review_queue.png') });

    console.log('Captured all 10 screenshots successfully.');
    console.log('Console errors:', consoleErrors.length);
    console.log('Page errors:', pageErrors.length);
    if (consoleErrors.length) console.error(consoleErrors.join('\n'));
    if (pageErrors.length) console.error(pageErrors.join('\n'));
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
