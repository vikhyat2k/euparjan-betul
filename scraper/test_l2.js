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
     const clicked = await bestFrame.evaluate(() => {
        const rows = Array.from(document.querySelectorAll('table tr'));
        for (const row of rows) {
          if (row.querySelector('table')) continue;
          if (row.textContent.includes('56431065')) {
             const tds = Array.from(row.querySelectorAll('td, th'));
             if (tds[15]) {
                const a = tds[15].querySelector('a');
                if (a) {
                   a.click();
                   return true;
                }
             }
          }
        }
        return false;
     });
     
     if (clicked) {
        console.log('Clicked L1 transport link. Waiting for L2...');
        await page.waitForTimeout(4000);
        
        let l2Frame = null;
        let l2MaxTrs = 0;
        for (const frame of page.frames()) {
          const trCount = await frame.$$eval('tr', trs => trs.length).catch(() => 0);
          if (trCount > l2MaxTrs) { l2MaxTrs = trCount; l2Frame = frame; }
        }
        
        if (l2Frame) {
           const links = await l2Frame.$$eval('a', as => as.map(a => a.outerHTML));
           console.log('L2 LINKS:', links);
        } else {
           console.log('No L2 frame found');
        }
     } else {
        console.log('Failed to click L1');
     }
  } else {
     console.log('No L1 frame found');
  }
  await browser.close();
})();
