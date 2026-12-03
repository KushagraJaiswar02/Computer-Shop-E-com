const { chromium } = require('./node_modules/playwright');
const fs = require('fs');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 for (const width of [360,390,430]) for (const theme of ['light','dark']) {
  const page=await browser.newPage({viewport:{width,height:844},deviceScaleFactor:1});
  await page.addInitScript(t=>localStorage.setItem('compshop_theme',t),theme);
  await page.goto('http://127.0.0.1:5173/',{waitUntil:'networkidle'});
  await page.screenshot({path:`docs/mobile-screenshots/spacing-home-${width}-${theme}.png`,fullPage:false});
  await page.close();
 }
 await browser.close();
})();

