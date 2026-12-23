import { test, expect } from '@playwright/test';

test('analytics is off until allowed, optional, and revocable across tabs', async ({page, context}) => {
  const calls: string[] = [];
  await context.route(/https:\/\/[^/]*(googletagmanager|google-analytics|analytics.google|firebaseinstallations)\./, route => {
    calls.push(route.request().url());
    return route.fulfill({contentType:'application/javascript', body:'/* test tag */'});
  });
  await context.route('https://udupi-darshan-be.onrender.com/**', r => r.fulfill({json:[]}));
  await page.goto('/nature?private=example');
  const decline = page.getByRole('button',{name:'Decline analytics'});
  const allow = page.getByRole('button',{name:'Allow analytics'});
  await expect(decline).toBeVisible();
  expect(calls).toHaveLength(0);
  await decline.click();
  await page.reload();
  await expect(decline).toHaveAttribute('aria-pressed','true');
  expect(calls).toHaveLength(0);
  await allow.click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0]).toContain('googletagmanager.com/gtag/js');
  expect(await page.evaluate(() => JSON.stringify(Reflect.get(window,'dataLayer')))).not.toContain('private=example');
  await page.evaluate(() => {document.cookie='_ga=sample; Path=/';document.cookie='other=keep; Path=/';});
  const second=await context.newPage();
  await second.goto('/privacy');
  await expect(second.getByRole('button',{name:'Allow analytics'})).toHaveAttribute('aria-pressed','true');
  await second.getByRole('button',{name:'Decline analytics'}).click();
  await expect(decline).toHaveAttribute('aria-pressed','true');
  expect(await page.evaluate(()=>document.cookie)).toBe('other=keep');
  await page.reload();
  await expect(decline).toHaveAttribute('aria-pressed','true');
  expect(calls).toHaveLength(1);
});

test('privacy, deletion, terms and licenses work on mobile',async({page,request})=>{
  await page.setViewportSize({width:360,height:800});
  await page.goto('/terms');
  await expect(page.getByRole('heading',{level:1})).toHaveText('Terms and conditions');
  await page.getByRole('link',{name:'Request data deletion'}).click();
  await expect(page.locator('#requests')).toBeInViewport();
  await expect(page.getByRole('link',{name:'Email a privacy request'})).toHaveAttribute('href',/^mailto:udupidarshan88@gmail\.com/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
  await page.locator('footer').getByRole('link',{name:'Open-source licenses'}).click();
  await expect(page.locator('h1')).toHaveText('Open-source licenses');
  expect(await (await request.get('/3rdpartylicenses.txt')).text()).toContain('Package: @angular/core');
  expect(await (await request.get('/assets/fonts/Inter-OFL.txt')).text()).toMatch(/SIL OPEN FONT LICENSE/i);
});

test('a blocked preference store never implies analytics consent', async ({page}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Blocked','SecurityError');}});
  });
  await page.goto('/privacy');
  await page.getByRole('button',{name:'Decline analytics'}).click();
  await expect(page.getByText(/Browser storage unavailable/)).toBeVisible();
  await expect(page.locator('script[src*="googletagmanager"]')).toHaveCount(0);
});
