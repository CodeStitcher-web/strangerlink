const fs = require('fs');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on('pageerror', (e) => errors.push('PageError: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('ConsoleError: ' + m.text());
  });

  await page.goto('https://strangerlink-bd.github.io/?t=' + Date.now(), {
    waitUntil: 'domcontentloaded',
    timeout: 30000
  });
  await page.waitForTimeout(2500);

  const title = await page.title();
  const hasStart = await page.locator('#start-btn').isVisible();
  await page.click('#theme-toggle');
  const theme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));

  const report = [
    '🤖 StitcherBot Auto-QA Report',
    '• Title: ' + title,
    '• Start Button: ' + (hasStart ? '✅ Visible' : '❌ Missing'),
    '• Theme Toggle: ' + (theme === 'dark' ? '✅ Dark OK' : '⚠️ ' + theme),
    '• JS Errors: ' + (errors.length === 0 ? '✅ 0 errors' : '❌ ' + errors.join(' | '))
  ].join('\n');

  console.log(report);
  fs.writeFileSync('qa-report.txt', report);
  await browser.close();
  if (!hasStart || errors.length > 0) process.exitCode = 1;
})();
