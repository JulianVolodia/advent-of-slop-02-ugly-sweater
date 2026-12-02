import { expect, test, type Download, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { strFromU8, unzipSync } from 'three/examples/jsm/libs/fflate.module.js';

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

test.describe('saving', () => {
  test('Save frame downloads a PNG of the whole screen', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#app canvas')).toBeVisible();
    await page.waitForTimeout(300);

    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#save-frame').click()]);
    expect(download.suggestedFilename()).toMatch(/^sweater-frame-sweater-\d{8}-\d{6}\.png$/);
    const png = PNG.sync.read(readFileSync(await download.path()));
    expect(png.width).toBe(1280);
    expect(png.height).toBe(800);
  });

  test('Save paint downloads the paint of each part, including the current strokes', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#app canvas')).toBeVisible();
    await page.waitForTimeout(300);
    await page.locator('#color').fill('#00ff00');
    await drawAcrossSweater(page);
    await page.waitForTimeout(200);

    const downloads: Download[] = [];
    page.on('download', (d) => downloads.push(d));
    await page.locator('#save-paint').click();
    await expect.poll(() => downloads.length).toBe(3);

    const names = downloads.map((d) => d.suggestedFilename());
    expect(names.some((n) => /^sweater-paint-torso-\d{8}-\d{6}\.png$/.test(n))).toBe(true);
    expect(names.some((n) => /^sweater-paint-right-sleeve-\d{8}-\d{6}\.png$/.test(n))).toBe(true);
    expect(names.some((n) => /^sweater-paint-left-sleeve-\d{8}-\d{6}\.png$/.test(n))).toBe(true);

    // The torso file is the raw paint canvas: the green stroke is there, the knit is not.
    const torso = downloads.find((d) => d.suggestedFilename().includes('-torso-'));
    if (!torso) throw new Error('No torso download');
    const png = PNG.sync.read(readFileSync(await torso.path()));
    expect(png.width).toBe(1024);
    expect(png.height).toBe(1024);
    let green = 0;
    let knit = 0;
    for (let i = 0; i < png.data.length; i += 4) {
      const r = png.data[i] ?? 0;
      const g = png.data[i + 1] ?? 0;
      const b = png.data[i + 2] ?? 0;
      const a = png.data[i + 3] ?? 0;
      if (a > 200 && g > 200 && r < 80 && b < 80) green++;
      if (a > 200 && r > 150 && g > 100 && b > 60) knit++; // a lit knit colour would be opaque
    }
    expect(green).toBeGreaterThan(500);
    expect(knit).toBe(0);
  });
});

test.describe('net', () => {
  test('Download net saves an SVG at real size with cut, fold and glue lines for each part', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#app canvas')).toBeVisible();

    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#net-svg').click()]);
    expect(download.suggestedFilename()).toMatch(/^sweater-net-\d{8}-\d{6}\.svg$/);
    const svg = readFileSync(await download.path(), 'utf8');
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toMatch(/width="[\d.]+mm" height="[\d.]+mm"/);
    expect(svg.match(/class="cut"/g)).toHaveLength(3);
    expect(svg.match(/class="fold"/g)).toHaveLength(3);
    expect(svg.match(/class="tab"/g)).toHaveLength(3);
    for (const name of ['torso', 'right-sleeve', 'left-sleeve']) {
      expect(svg).toContain(`>${name}<`);
    }
  });

  test('Print net builds one A4 page per window, and the sheet stays hidden on screen', async ({ page }) => {
    await page.addInitScript(() => {
      (window as unknown as { printCalls: number }).printCalls = 0;
      window.print = () => {
        (window as unknown as { printCalls: number }).printCalls++;
      };
    });
    await page.goto('/');
    await expect(page.locator('#app canvas')).toBeVisible();
    await expect(page.locator('#net-print')).toBeHidden();

    await page.locator('#print-net').click();

    const pages = await page.locator('#net-print').getAttribute('data-pages');
    const sections = await page.locator('#net-print .print-page').count();
    expect(Number(pages)).toBeGreaterThanOrEqual(2);
    expect(sections).toBe(Number(pages));
    await expect(page.locator('#net-print')).toBeHidden();
    expect(await page.evaluate(() => (window as unknown as { printCalls: number }).printCalls)).toBe(1);
  });
});

test.describe('generating', () => {
  test('the preview says what to do until a texture is generated', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#preview')).toBeVisible();
    await expect(page.locator('#preview-empty')).toBeVisible();
    await expect(page.locator('#preview-empty')).toContainText('Generate texture + 3MF');
    await expect(page.locator('#preview-img')).toBeHidden();
  });

  test('Generate downloads a 3MF with three textured parts and shows the texture in the preview', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#app canvas')).toBeVisible();
    await page.waitForTimeout(300);

    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#generate').click()]);
    expect(download.suggestedFilename()).toMatch(/^sweater-model-\d{8}-\d{6}\.3mf$/);
    const files = unzipSync(readFileSync(await download.path()));
    expect(Object.keys(files).filter((f) => f.startsWith('3D/Textures/')).sort()).toEqual([
      '3D/Textures/left-sleeve.png',
      '3D/Textures/right-sleeve.png',
      '3D/Textures/torso.png',
    ]);
    const model = strFromU8(files['3D/3dmodel.model'] ?? new Uint8Array());
    expect(model).toContain('unit="millimeter"');
    expect(model).toContain('name="torso"');
    expect(model).toContain('name="right-sleeve"');
    expect(model).toContain('name="left-sleeve"');
    // Each texture is a baked PNG at the paint size.
    const torsoPng = PNG.sync.read(Buffer.from(files['3D/Textures/torso.png'] ?? new Uint8Array()));
    expect(torsoPng.width).toBe(1024);
    expect(torsoPng.height).toBe(1024);

    await expect(page.locator('#preview-empty')).toBeHidden();
    await expect(page.locator('#preview-img')).toBeVisible();
    await expect(page.locator('#preview-img')).toHaveAttribute('src', /^blob:/);
  });
});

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
