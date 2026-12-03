// Definition of done, in a real browser with the real LLM (task 9.3).
// A user types a messy paragraph, gets a three-valued result with a clickable proof,
// and answers a follow-up question for a missing fact. MADE-UP text only.
import { test, expect, type Page } from '@playwright/test';

const PARAGRAPH =
  'My aunt (made-up example) is 64 and a widow. She has lived in Sample State for 12 years. ' +
  'She earns maybe 2500 a month from sewing, not sure. She has an age certificate.';
const DISCLAIMER = 'Informational tool. Confirm with the issuing office.';
const BADGE = 'UNVERIFIED RULE';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console error: ${m.text()}`);
  });
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${new URL(r.url()).pathname}`);
  });
  return errors;
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `test-results/screens/${name}.png`, fullPage: true });
}

test('messy paragraph -> facts -> unverified three-valued results -> proof -> follow-up -> updated result', async ({ page }) => {
  const errors = watchErrors(page);

  // 0. The page opens
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Prolog Necromancer' })).toBeVisible();
  await expect(page.getByText(/Covers one state:/)).toBeVisible();
  await expect(page.getByText(DISCLAIMER).first()).toBeVisible();
  await expect(page.getByText(/third-party language model/).first()).toBeVisible();
  await shot(page, '0-start');

  // 1. Paragraph -> facts (real LLM)
  await page.getByLabel('Your text').fill(PARAGRAPH);
  await page.getByRole('button', { name: 'Read the facts from my text' }).click();
  const age = page.getByLabel('age', { exact: true });
  await expect(age, 'the facts table appears after extraction').toBeVisible();
  const facts = {
    age: await age.inputValue(),
    years: await page.getByLabel('years you have lived in that state').inputValue(),
    income: await page.getByLabel('yearly income (in rupees)').inputValue(),
    state: await page.getByLabel('state where you live').inputValue(),
    marital: await page.getByLabel('marital status').inputValue(),
  };
  console.log(`extracted: ${JSON.stringify(facts)}`);
  expect(facts.age).toBe('64');
  expect(facts.years).toBe('12');
  expect(facts.income, '"maybe 2500 a month, not sure" is hedged, so income must be unknown').toBe('');
  expect(facts.marital).toBe('widowed');
  await shot(page, '1-facts');

  // 2. Check eligibility -> three schemes, all needs_info, all flagged as sample rules
  await page.getByRole('button', { name: 'Check eligibility' }).click();
  const cards = page.getByRole('article');
  await expect(cards).toHaveCount(3);
  for (const card of await cards.all()) {
    await expect(card).toHaveAttribute('data-tone', 'unverified');
    await expect(card.locator('.result-head ~ .verify-line .badge')).toHaveText(BADGE); // once, small, with a tooltip
    await expect(card.getByText('Sample rules. Not an official result.')).toBeVisible();
    await expect(card.getByText(DISCLAIMER)).toBeVisible();
  }
  const widow = page.getByRole('article', { name: /Widow/ });
  const elderly = page.getByRole('article', { name: /Elderly/ });
  const disability = page.getByRole('article', { name: /Disability/ });
  await expect(widow).toHaveAttribute('data-outcome', 'needs_info');
  await expect(widow.getByRole('list', { name: 'Still needed:' }).getByText('yearly income (in rupees)')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Summary' })).toContainText('3need more information');
  await shot(page, '2-results');

  // 3. Open the proof, use it by mouse and keyboard
  await widow.getByRole('button', { name: 'Show how this was worked out' }).click();
  const tree = widow.getByRole('tree');
  await expect(tree).toBeVisible();
  const items = tree.getByRole('treeitem');
  const before = await items.count();
  expect(before).toBeGreaterThan(1);
  await expect(tree.getByText(BADGE).first()).toBeVisible();
  await expect(tree.getByText('Source: Source not provided')).toHaveCount(0); // under Details until opened

  await items.first().focus();
  await page.keyboard.press('ArrowDown');
  const firstRule = items.nth(1);
  await expect(firstRule).toBeFocused();
  await expect(firstRule).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('ArrowRight');
  await expect(firstRule).toHaveAttribute('aria-expanded', 'true');
  expect(await items.count()).toBeGreaterThan(before);
  await page.keyboard.press('Enter');
  await expect(firstRule).toHaveAttribute('aria-expanded', 'false');

  await widow.getByRole('button', { name: 'Expand all' }).click();
  await expect(tree.getByText(/We need to know: yearly income/)).toBeVisible();
  await expect(tree.getByText('Source: Source not provided').first()).toBeVisible();
  // Plain language in the proof: no Prolog terms or operators, and the scheme name, not its id.
  const proofText = (await tree.textContent()) ?? '';
  expect(proofText).not.toMatch(/configured_state\(|==|>=|=<|sample_widow:/);
  await expect(tree.getByText(/Check: 64 is at least \d+\. Yes\./)).toBeVisible();
  await expect(tree.getByText(/^Sample Widow Pension/).first()).toBeVisible();
  await shot(page, '3-proof');

  // Documents: only "age certificate" was mentioned, so the disability certificate is unknown, not "does not have".
  const checklist = page.getByRole('region', { name: 'Documents to have ready' });
  await expect(checklist.locator('li', { hasText: 'disability certificate' })).toContainText('Not known yet');
  await expect(page.getByRole('radiogroup', { name: 'disability certificate' }).getByLabel('Unknown')).toBeChecked();
  await expect(page.getByRole('radiogroup', { name: 'age proof' }).getByLabel('Has it')).toBeChecked();

  // 4. Follow-up questions come only from the missing facts
  const follow = page.getByRole('region', { name: 'A few more questions' });
  await expect(follow).toBeVisible();
  const incomeQ = follow.getByLabel('What is your total income for one year, in rupees?');
  await expect(incomeQ).toBeVisible();
  await expect(follow.getByText('How old are you? (in whole years)')).toHaveCount(0); // age is known

  // an invalid answer is refused
  await incomeQ.fill('-5');
  await expect(follow.getByRole('alert')).toContainText('number');
  await expect(follow.getByRole('button', { name: 'Update my result' })).toBeDisabled();

  // the unknown document gets a yes/no question
  const docQ = follow.getByRole('group', { name: /^Do you have a disability certificate\?/ });
  await expect(docQ).toBeVisible();

  // 5. Valid answers update the result (re-evaluated by the rules, no LLM call)
  await docQ.getByLabel('No').check();
  await incomeQ.fill('30000');
  await follow.getByRole('button', { name: 'Update my result' }).click();
  await expect(widow).toHaveAttribute('data-outcome', 'eligible');
  await expect(elderly).toHaveAttribute('data-outcome', 'eligible');
  await expect(disability).toHaveAttribute('data-outcome', 'needs_info');
  await expect(widow).toHaveAttribute('data-tone', 'unverified'); // still a sample result
  await expect(widow.getByText('Likely eligible (sample rules)')).toBeVisible();
  // the "No" answer is now a known fact: the checklist says so and the question is gone
  await expect(checklist.locator('li', { hasText: 'disability certificate' })).toContainText('You said you do not have this');
  await expect(page.getByRole('radiogroup', { name: 'disability certificate' }).getByLabel("Doesn't have")).toBeChecked();
  await expect(page.getByRole('heading', { name: 'What changed' })).toBeVisible();
  await expect(page.locator('.changes')).toContainText('Sample Widow Pension (UNVERIFIED SAMPLE): We need more information');
  await expect(widow).toHaveClass(/is-changed/);
  await expect(follow.getByRole('group', { name: /^Do you have a disability certificate\?/ })).toHaveCount(0);
  await shot(page, '4-updated');

  // 6. Nothing stored in the browser
  const stored = await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length, cookie: document.cookie }));
  expect(stored).toEqual({ local: 0, session: 0, cookie: '' });

  // 7. No errors anywhere on the way
  expect(errors, errors.join('\n')).toEqual([]);
});
