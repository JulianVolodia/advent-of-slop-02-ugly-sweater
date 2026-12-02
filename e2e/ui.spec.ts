import { expect, test, type Page } from '@playwright/test';
import { PNG } from 'pngjs';

// Counts pixels where green clearly dominates red and blue. The paint is lit, so it is darker than
// its pure colour. The knit's green cells (#0f3b2d) are too dark to count, and the other knit colours
// are red, mustard or cream, which are not green-dominant.
async function countGreenPixels(page: Page): Promise<number> {
  // Hide the control panel, whose colour swatch is green too, while the screenshot is taken.
  const panel = page.locator('#ui');
  await panel.evaluate((el) => {
    (el as HTMLElement).style.visibility = 'hidden';
  });
  const png = PNG.sync.read(await page.screenshot());
  await panel.evaluate((el) => {
    (el as HTMLElement).style.visibility = '';
  });
  let count = 0;
  for (let i = 0; i < png.data.length; i += 4) {
    const r = png.data[i] ?? 0;
    const g = png.data[i + 1] ?? 0;
    const b = png.data[i + 2] ?? 0;
    if (g > 90 && g - r > 70 && g - b > 70) count++;
  }
  return count;
}

// Drags across the middle of the sweater, which is at the centre of the screen.
async function drawAcrossSweater(page: Page): Promise<void> {
  const box = await page.locator('#app canvas').boundingBox();
  if (!box) throw new Error('The canvas has no box');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx - 80, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 80, cy, { steps: 20 });
  await page.mouse.up();
}

test.describe('page', () => {
  test('has the right title and the Advent badge for day 2', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle('Ugly sweater: paint the Voronoi knit');
    const link = page.locator('advent-badge').locator('a');
    await expect(link).toHaveText('Advent of AI Slop');
    await expect(link).toHaveAttribute('href', 'https://advent-of-slop.quesma.com/day/2/');
  });

  test('renders a WebGL canvas without page errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto('/');
    await expect(page.locator('#app canvas')).toBeVisible();
    // Give the animation loop a few frames to run.
    await page.waitForTimeout(500);
    expect(errors).toEqual([]);
  });
});

test.describe('controls', () => {
  test('start with the default colour, brush size and paint mode', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#color')).toHaveValue('#f6ecd6');
    await expect(page.locator('#size')).toHaveValue('36');
    await expect(page.locator('#size')).toHaveAttribute('min', '4');
    await expect(page.locator('#size')).toHaveAttribute('max', '140');
    await expect(page.locator('#mode')).toHaveText('Mode: paint');
  });

  test('the mode button switches between paint and orbit', async ({ page }) => {
    await page.goto('/');
    await page.locator('#mode').click();
    await expect(page.locator('#mode')).toHaveText('Mode: orbit');
    await page.locator('#mode').click();
    await expect(page.locator('#mode')).toHaveText('Mode: paint');
  });
});

test.describe('painting', () => {
  test('a stroke in paint mode puts the chosen colour on the sweater', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#app canvas')).toBeVisible();
    await page.waitForTimeout(300);
    await page.locator('#color').fill('#00ff00');
    const before = await countGreenPixels(page);

    await drawAcrossSweater(page);
    await page.waitForTimeout(200);

    const after = await countGreenPixels(page);
    expect(after - before).toBeGreaterThan(500);
  });

  test('orbit mode does not paint', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#app canvas')).toBeVisible();
    await page.waitForTimeout(300);
    await page.locator('#color').fill('#00ff00');
    await page.locator('#mode').click();
    const before = await countGreenPixels(page);

    await drawAcrossSweater(page);
    await page.waitForTimeout(200);

    const after = await countGreenPixels(page);
    expect(after - before).toBeLessThan(100);
  });

  test('Clear removes the paint', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#app canvas')).toBeVisible();
    await page.waitForTimeout(300);
    await page.locator('#color').fill('#00ff00');
    await drawAcrossSweater(page);
    await page.waitForTimeout(200);
    expect(await countGreenPixels(page)).toBeGreaterThan(500);

    await page.locator('#clear').click();
    await page.waitForTimeout(200);
    expect(await countGreenPixels(page)).toBeLessThan(100);
  });
});
