// Layout and accessibility checks for the redesign. No LLM call: facts are entered by hand.
import { test, expect, type Page } from '@playwright/test';

async function toResults(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Enter facts by hand' }).click();
  await page.getByLabel('age', { exact: true }).fill('64');
  await page.getByLabel('state where you live').fill('Sample State');
  await page.getByRole('button', { name: 'Check eligibility' }).click();
  await expect(page.getByRole('article')).toHaveCount(3);
}

test.describe('at 360px wide', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('nothing scrolls sideways, and every control is at least 44px tall', async ({ page }) => {
    await toResults(page);
    await page.getByRole('article').first().getByRole('button', { name: 'Show how this was worked out' }).click();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);

    const small = await page.evaluate(() => {
      const sel = 'button, select, input[type="text"], input[type="number"], textarea, .seg label';
      return [...document.querySelectorAll<HTMLElement>(sel)]
        .filter((el) => el.offsetParent !== null)
        .map((el) => ({ name: (el.textContent || el.id || el.tagName).trim().slice(0, 40), h: el.getBoundingClientRect().height }))
        .filter((x) => x.h < 43.5);
    });
    expect(small, JSON.stringify(small)).toEqual([]);
  });

  test('the stepper shows all four steps and marks the current one', async ({ page }) => {
    await toResults(page);
    const nav = page.getByRole('navigation', { name: 'Progress' });
    await expect(nav.getByRole('button')).toHaveText([/Describe/, /Review facts/, /Results/, /Refine/]);
    await expect(nav.locator('[aria-current="step"]')).toContainText('Results');
    await nav.getByRole('button', { name: /Review facts/ }).click();
    await expect(page.locator('#facts-heading')).toBeFocused();
  });
});

test('keyboard focus is clearly visible', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab'); // skip link
  await page.keyboard.press('Tab');
  const outline = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const s = getComputedStyle(el);
    return { tag: el.tagName, style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
  });
  expect(outline.style).not.toBe('none');
  expect(outline.width).toBeGreaterThanOrEqual(2);
});

test('the upload zone takes a dropped file', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText(/Covers one state/)).toBeVisible(); // settings loaded
  const zone = page.locator('.dropzone');
  test.skip((await zone.count()) === 0, 'document upload is not configured on this server');
  // A wrong file type is refused in the browser, before anything is sent.
  const dt = await page.evaluateHandle(() => {
    const d = new DataTransfer();
    d.items.add(new File(['hello'], 'notes.txt', { type: 'text/plain' }));
    return d;
  });
  await zone.dispatchEvent('drop', { dataTransfer: dt });
  await expect(page.getByRole('alert')).toContainText('PNG, JPEG, WebP or PDF');
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('animations are turned off', async ({ page }) => {
    await toResults(page);
    const anim = await page.evaluate(() => {
      const el = document.createElement('span');
      el.className = 'sk';
      document.body.appendChild(el);
      return getComputedStyle(el).animationName;
    });
    expect(anim).toBe('none');
  });
});

test('dark theme switches colours and is not stored', async ({ page }) => {
  await page.goto('/');
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const before = await bg();
  const toggle = page.getByRole('button', { name: 'Dark theme' });
  const wasDark = (await toggle.getAttribute('aria-pressed')) === 'true';
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', wasDark ? 'false' : 'true');
  expect(await bg()).not.toBe(before);
  const stored = await page.evaluate(() => localStorage.length + sessionStorage.length + document.cookie.length);
  expect(stored).toBe(0);
});

test('an open tooltip never blocks the buttons below it, and Escape closes it', async ({ page }) => {
  await toResults(page);
  const card = page.getByRole('article').first();
  const badge = card.locator('.verify-line .badge-unverified');
  await badge.focus();
  const tip = card.getByRole('tooltip');
  await expect(tip).toBeVisible();
  await card.getByRole('button', { name: 'Show how this was worked out' }).click({ timeout: 5000 });
  await expect(card.getByRole('tree')).toBeVisible();
  await badge.focus();
  await expect(tip).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
});

test('results show icon and words, not colour alone, and the summary counts them', async ({ page }) => {
  await toResults(page);
  for (const card of await page.getByRole('article').all()) {
    await expect(card.locator('.result-icon svg')).toBeVisible();
    await expect(card.locator('.heading')).toHaveText(/Likely eligible|Likely not eligible|We need more information/);
  }
  const strip = page.getByRole('list', { name: 'Summary' });
  await expect(strip.getByRole('listitem')).toHaveCount(3);
});
