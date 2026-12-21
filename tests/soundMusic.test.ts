import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

test('music tracks use valid public paths and respect mute/enabled gain rules', async () => {
  const server = await createServer({
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, watch: { ignored: ['**'] } },
  });
  try {
    const mod = await server.ssrLoadModule('/src/game/soundEngine.ts');
    assert.ok(Array.isArray(mod.MUSIC_TRACKS));
    assert.equal(mod.MUSIC_TRACKS.length, 6);
    for (const track of mod.MUSIC_TRACKS) {
      assert.match(track.path, /^music\/[a-z0-9-]+\.(mp3|ogg)$/);
      assert.ok(track.volume > 0 && track.volume <= 0.35);
    }
    assert.equal(mod.getMusicTrack('ambient').path, 'music/soma-ambient.mp3');
    assert.equal(mod.getMusicTrack('workshop').path, 'music/great-so-far.ogg');
    assert.equal(mod.getMusicTrack('jazzy').path, 'music/jazzy-shop.ogg');
    assert.equal(mod.getMusicTrack('poppy').path, 'music/poppy-shop.ogg');
    assert.equal(mod.getMusicTrack('poppy-midpass').path, 'music/poppy-shop-midpass.ogg');
    assert.equal(mod.getMusicTrack('quircky').path, 'music/quircky-shop.ogg');
    assert.equal(mod.resolveMusicTargetVolume(true, true, 'ambient'), mod.getMusicTrack('ambient').volume);
    assert.equal(mod.resolveMusicTargetVolume(false, true, 'ambient'), 0);
    assert.equal(mod.resolveMusicTargetVolume(true, false, 'ambient'), 0);
  } finally {
    await server.close();
  }
});
