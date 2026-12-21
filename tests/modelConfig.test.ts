import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

test('cattroller has its own completion threshold and model saves are versioned', async () => {
  const server = await createServer({
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, watch: { ignored: ['**'] } },
  });
  try {
    const { models, ПОРОГ_ЗАВЕРШЕНИЯ } = await server.ssrLoadModule('/src/game/models.ts');
    const camera = models.find((model: { id: string }) => model.id === 'camera');
    assert.equal(camera?.completionThreshold, 85);
    assert.equal(camera?.displayRawProgress, true);
    const cattroller = models.find((model: { id: string }) => model.id === 'cattroller');
    assert.equal(cattroller?.completionThreshold, 66);
    assert.equal(cattroller?.finishAtDisplayPercent, 64);
    assert.equal(cattroller?.defaultDirt, 'пыль');
    assert.equal(ПОРОГ_ЗАВЕРШЕНИЯ, 75);
    assert.deepEqual(models.map((model: { id: string }) => model.id), ['camera', 'cattroller']);
    assert.ok(models.every((model: { saveVersion: number }) => Number.isInteger(model.saveVersion) && model.saveVersion > 0));
    assert.ok(models.filter((model: { id: string }) => model.id !== 'cattroller' && model.id !== 'camera').every((model: { completionThreshold?: number }) => model.completionThreshold === undefined));
  } finally {
    await server.close();
  }
});
