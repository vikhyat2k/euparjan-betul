const { chromium } = require('playwright');
const LOGIN_URL = 'https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/DistrictLogin.aspx';
const TARGET_URL = 'https://mpeuparjan.mp.gov.in/euparjanmp/PPMS2026/District/Reports/frm_rpt_District_DailyPurchase.aspx';
const statePath = require('path').join(__dirname, 'output', 'state.json');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ storageState: statePath, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  
  await page.goto(TARGET_URL, { timeout: 60000, waitUntil: 'networkidle' });
  const btn = page.locator('input[value*="View Report"], button:has-text("View Report")').first();
  if (await btn.isVisible()) {
    await btn.click();
    await page.waitForTimeout(2000);
  }

  let bestFrame = null;
  let maxTrs = 0;
  for (const frame of page.frames()) {
    const trCount = await frame.$$eval('tr', trs => trs.length).catch(() => 0);
    if (trCount > maxTrs) { maxTrs = trCount; bestFrame = frame; }
  }

  if (bestFrame) {
     const rowData = await bestFrame.$$eval('table tr', rows => {
        for (const row of rows) {
          if (row.querySelector('table')) continue;
          const cells = Array.from(row.querySelectorAll('td, th'));
          if (cells.length > 10) {
             const hasPc = cells.some(c => c.textContent.match(/\b5\d{7}\b/));
             if (hasPc) {
                return cells.map((c, i) => {
                   const a = c.querySelector('a');
                   if (a) return i + ': ' + a.outerHTML;
                   return null;
                }).filter(x => x);
             }
          }
        }
        return null;
     });
     console.log('DATA ROW CELLS:', rowData);
  } else {
     console.log('No frame found');
  }
  await browser.close();
})();
