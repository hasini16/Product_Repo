import { type Page, expect, test as base } from '@playwright/test'

// Every test also fails on an uncaught page error, a blocked resource or sideways scrolling.
const test = base.extend<{ page: Page }>({
  page: async ({ page }, use) => {
    const problems: string[] = []
    page.on('pageerror', e => problems.push(e.message))
    page.on('console', m => { if (m.type() === 'error' && !/status of 4\d\d/.test(m.text())) problems.push(m.text()) })
    await use(page)
    expect(problems).toEqual([])
  },
})
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-${name}.png`, fullPage: true }) : undefined)

async function demo(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try the live demo' }).click()
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
}
async function pick(page: Page, option: string) { await page.getByRole('radio', { name: option, exact: true }).click() }

test('a visitor opens the demo and sees what to do today', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('You already know enough')
  await fits(page); await shot(page, '1-landing')
  await demo(page)
  await expect(page.getByText(/re-attempts due$/)).toBeVisible()
  await expect(page.getByText('Marks in reach')).toBeVisible()
  await fits(page); await shot(page, '2-today')
})

test('mock → diagnosis → fix queue', async ({ page }) => {
  await demo(page)
  await page.getByRole('link', { name: 'Mocks', exact: true }).click()
  await page.getByRole('button', { name: 'Start JEE Quick 6' }).click()
  await expect(page.getByText('Question 1 of 6')).toBeVisible()
  await fits(page); await shot(page, '3-mock')

  await pick(page, 'A 1 s') // wrong: time to the top only
  await page.getByRole('button', { name: 'Next' }).click()
  await pick(page, 'C 1 A')
  await page.reload() // answers survive a refresh
  await expect(page.getByText('Question 2 of 6')).toBeVisible()
  await expect(page.getByRole('radio', { name: 'C 1 A', exact: true })).toBeChecked()
  for (const opt of ['B 1 mol', 'D 3', 'C 19']) { await page.getByRole('button', { name: 'Next' }).click(); await pick(page, opt) }
  await page.getByRole('button', { name: 'Next' }).click() // question 6 left blank
  await page.getByRole('button', { name: 'Finish' }).click()
  await expect(page.getByText('1 question left blank')).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Submit' }).click()

  await expect(page.getByRole('heading', { name: 'You scored 15 out of 24' })).toBeVisible()
  await fits(page); await shot(page, '4-autopsy')
  const q1 = page.getByRole('radiogroup', { name: 'Why you lost question 1' })
  await q1.getByRole('radio', { name: 'Misread it' }).click()
  await expect(page.getByText('5 more marks were in reach')).toBeVisible()
  await q1.getByRole('radio', { name: 'Concept gap' }).click()
  await expect(page.getByText('need study or pacing, not just care')).toBeVisible()
  await page.getByRole('button', { name: 'Add 2 to my fix queue' }).click()
  await expect(page.getByText('Tomorrow')).toBeVisible()
  await page.getByRole('link', { name: 'Go to fix queue' }).click()
  await expect(page.getByRole('button', { name: /^Check/ })).toBeVisible()
})

test('works through the whole fix queue', async ({ page }) => {
  await demo(page)
  await page.getByRole('link', { name: 'Start re-attempts' }).click()
  await expect(page.getByText(/^1 of \d+$/)).toBeVisible()
  await fits(page); await shot(page, '5-fix')
  for (let i = 0; i < 12; i++) {
    if (await page.getByRole('heading', { name: /Session done/ }).isVisible()) break
    const notes = page.getByRole('button', { name: 'Check my notes' })
    await expect(page.getByRole('button', { name: /^Check/ })).toBeVisible()
    if (await notes.isVisible()) { await notes.click(); await page.getByRole('button', { name: 'I got it' }).click() }
    else { await page.getByRole('radio').first().click(); await page.getByRole('button', { name: 'Check', exact: true }).click() }
    await expect(page.getByRole('status')).toContainText(/Right|Not yet|Fixed/)
    if (i === 0) await shot(page, '6-fix-result')
    await page.getByRole('button', { name: /^(Next|Finish)$/ }).click()
  }
  await expect(page.getByRole('heading', { name: /Session done/ })).toBeVisible()
  await page.getByRole('link', { name: 'Back to today' }).click()
  await expect(page.getByText('You’re done for today')).toBeVisible()
  await page.goto('/fix')
  await expect(page.getByText('The week ahead')).toBeVisible()
  await fits(page); await shot(page, '7-fix-empty')
  await page.getByRole('button', { name: 'Practise ahead' }).click()
  await expect(page.getByText(/Ahead of schedule/)).toBeVisible()
})

test('logs a paper mock with a photographed mistake', async ({ page }) => {
  await demo(page)
  await page.goto('/mocks')
  await page.getByText('Log a paper mock').click()
  await page.getByLabel('Mock name').fill('AITS 4')
  await page.getByLabel('Score').fill('152')
  await page.getByRole('button', { name: 'Save and add mistakes' }).click()
  await expect(page.getByRole('heading', { name: 'You scored 152 out of 300' })).toBeVisible()
  await page.getByLabel('Chapter').fill('Vectors')
  await page.getByLabel('The question, in short').fill('Scalar triple product sign')
  await page.getByLabel(/^Photo/).setInputFiles({ name: 'q.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') })
  await page.getByRole('button', { name: 'Add mistake' }).click()
  await expect(page.getByRole('alert')).toContainText('Choose why you lost it')
  await page.getByRole('radio', { name: 'Calculation slip' }).click()
  await page.getByRole('button', { name: 'Add mistake' }).click()
  await expect(page.getByText('Added to your fix queue.')).toBeVisible()
  await expect(page.getByRole('img', { name: 'Your photo of the question' })).toBeVisible()
  await fits(page); await shot(page, '8-paper')
  await page.goto('/notebook')
  await page.getByLabel('Subject').first().waitFor({ state: 'attached' })
  await page.getByRole('combobox', { name: 'Reason' }).selectOption('calc')
  await expect(page.getByText('Scalar triple product sign')).toBeVisible()
  await fits(page); await shot(page, '9-notebook')
})

test('shares a report that a signed-out mentor can read, then turns it off', async ({ page, browser }) => {
  await demo(page)
  await page.goto('/insights')
  await expect(page.getByRole('heading', { name: 'Where your marks go' })).toBeVisible()
  await page.getByRole('button', { name: 'Create a link' }).click()
  const url = await page.getByLabel('Report link').inputValue()
  await fits(page); await shot(page, '10-insights')
  const ctx = await browser.newContext()
  const mentor = await ctx.newPage()
  await mentor.goto(url)
  await expect(mentor.getByRole('heading', { name: 'Demo student’s JEE report' })).toBeVisible()
  await page.getByRole('button', { name: 'Turn off' }).click()
  await expect(page.getByRole('button', { name: 'Create a link' })).toBeVisible()
  await mentor.reload()
  await expect(mentor.getByText('This report link has been turned off')).toBeVisible()
  await ctx.close()
})

test('a new NEET student signs up, signs out and signs back in', async ({ page }) => {
  const email = `e2e-${Date.now()}-${test.info().project.name}@example.com`
  await page.goto('/signup')
  await page.getByLabel('Name').fill('Ravi')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('a long password')
  await page.getByText('NEET', { exact: true }).click()
  await fits(page); await shot(page, '11-signup')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome, Ravi' })).toBeVisible()
  await page.getByRole('link', { name: 'Choose a mock' }).click()
  await expect(page.getByRole('button', { name: 'Start NEET Quick 6' })).toBeVisible()
  await page.goto('/profile')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.goto('/fix')
  await expect(page).toHaveURL(/\/login$/)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('wrong password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toContainText('Wrong email or password')
  await page.getByLabel('Password').fill('a long password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome, Ravi' })).toBeVisible()
  // Leave nothing behind when this runs against a deployed site.
  await page.goto('/profile')
  page.once('dialog', d => d.accept())
  await page.getByRole('button', { name: 'Delete my account' }).click()
  await expect(page.getByRole('button', { name: 'Try the live demo' })).toBeVisible()
})

test('submits by itself when time runs out', async ({ page }) => {
  await page.clock.install()
  await demo(page)
  await page.goto('/mocks')
  await page.getByRole('button', { name: 'Start JEE Quick 6' }).click()
  await pick(page, 'B 2 s')
  await page.clock.fastForward('10:05')
  await expect(page.getByRole('heading', { name: 'You scored 4 out of 24' })).toBeVisible()
})
