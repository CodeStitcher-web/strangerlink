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
  await page.waitForTimeout(2000);

  const title = await page.title();
  const hasStart = await page.locator('#start-btn').isVisible();
  await page.click('#theme-toggle');
  const theme = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));

  // Connect to Stranger AI and have a short 3-turn conversation
  const transcript = [];
  let aiConnected = false;
  try {
    const agree = page.locator('#agree-18');
    if (await agree.isVisible() && !(await agree.isChecked())) {
      await agree.check();
    }
    await page.click('#start-btn');

    const chatNowBtn = page.locator('button:has-text("Chat Now")');
    await chatNowBtn.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    if (await chatNowBtn.isVisible()) {
      await chatNowBtn.click();
    }

    await page.locator('#message-input:not([disabled])').waitFor({ state: 'visible', timeout: 15000 });
    aiConnected = true;
    await page.waitForTimeout(1500);

    const prompts = [
      'Hi! Ami StitcherBot, ami StrangerLink project inspect kortesi. Tumi kemon acho?',
      'Codestitcher er founder ke?',
      'Ami ratul'
    ];

    for (const q of prompts) {
      const beforeCount = await page.locator('#chat-messages .msg-row:not(.me) .msg-bubble').count();
      const t0 = Date.now();
      await page.fill('#message-input', q);
      await page.click('#send-btn');

      let replyText = '(No reply within 20s)';
      try {
        await page.waitForFunction(
          (prev) => document.querySelectorAll('#chat-messages .msg-row:not(.me) .msg-bubble').length > prev,
          beforeCount,
          { timeout: 20000 }
        );
        const bubbles = page.locator('#chat-messages .msg-row:not(.me) .msg-bubble');
        replyText = (await bubbles.last().innerText()).trim();
      } catch (_) {}
      const ms = Date.now() - t0;
      transcript.push(`👤 Bot: ${q}\n🤖 AI (${ms}ms): ${replyText}`);
      await page.waitForTimeout(600);
    }
  } catch (err) {
    transcript.push('⚠️ AI Chat Error: ' + err.message);
  }

  const report = [
    '🤖 StitcherBot Live QA & AI Chat Report',
    '• Title: ' + title,
    '• Start Button: ' + (hasStart ? '✅ Visible' : '❌ Missing'),
    '• Theme Toggle: ' + (theme === 'dark' ? '✅ Dark OK' : '⚠️ ' + theme),
    '• Stranger AI Connect: ' + (aiConnected ? '✅ Connected' : '❌ Failed'),
    '• JS Errors: ' + (errors.length === 0 ? '✅ 0 errors' : '❌ ' + errors.join(' | ')),
    '',
    '💬 AI Conversation Transcript:',
    ...transcript
  ].join('\n');

  console.log(report);
  fs.writeFileSync('qa-report.txt', report);
  await browser.close();
  if (!hasStart || !aiConnected || errors.length > 0) process.exitCode = 1;
})();
