import assert from 'node:assert/strict';
import test from 'node:test';
import { getLocalDateKey } from './DailyMissions';
import { GameConfig } from './GameConfig';
import { GameEngine } from './GameEngine';
import {
  clipAndProjectPolygon3D,
  clipProjectedPolygonToViewport,
  computeCamera,
  computeFogFactor,
  getBlendedTheme,
  getNearPlaneZ,
  getVisibleBoxFaces,
  isProjectedPolygonOnScreen,
  NEAR_PLANE_DEPTH,
  projectPoint,
  type ProjectedPoint,
  type Vec3,
} from './Projection';
import { Spawner } from './Spawner';
import { buyOrSelectSkin, createDefaultSaveData, StorageManager, type KeyValueStore } from './Storage';

function createSeededRng(seed = 42): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createMemoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
}

test('camera calibration matches Subway Surfers close-in framing, immediate station/trains at start, and active lateral follow', () => {
  const W = 390;
  const H = 844;
  const cam = computeCamera(W, H);
  assert.ok(Math.abs(cam.horizonY - H * GameConfig.PORTRAIT_HORIZON_Y_RATIO) < 0.01);

  const feet = projectPoint(0, 0, 0, cam);
  assert.ok(Math.abs(feet.y - H * GameConfig.PLAYER_FEET_Y_RATIO) < 0.01);

  const leftEdge = projectPoint(-3, 0, 0, cam);
  const rightEdge = projectPoint(3, 0, 0, cam);
  const trackWidthRatio = (rightEdge.x - leftEdge.x) / W;
  assert.ok(Math.abs(trackWidthRatio - GameConfig.PORTRAIT_TRACK_WIDTH_RATIO) < 0.01);

  const desktopCam = computeCamera(1440, 900);
  assert.ok(Math.abs(desktopCam.horizonY - 900 * GameConfig.HORIZON_Y_RATIO) < 0.01);
  const desktopPitchDeg = (Math.atan2(desktopCam.camHeight, desktopCam.camBack) * 180) / Math.PI;
  assert.ok(desktopPitchDeg < 38, `Desktop Subway Surfers camera pitch should be close-in (<38 deg), got ${desktopPitchDeg.toFixed(1)}`);

  // When climbing onto a train roof, camera lift raises viewpoint cleanly above train roof height
  const roofCam = computeCamera(1440, 900, GameConfig.WAGON_HEIGHT * GameConfig.ROOF_CAM_LIFT_FACTOR);
  assert.ok(roofCam.camHeight > GameConfig.WAGON_HEIGHT + 1.2, 'Camera roof-lift should clear train roofs cleanly');

  const far = projectPoint(0, 0, 100, cam);
  assert.ok(far.scale < feet.scale * 0.1);
  assert.equal(computeFogFactor(0), 0);
  assert.equal(computeFogFactor(110), 1);

  // Verify immediate Metro Station arch & close left/right flanking trains at Frame 0,
  // plus active camera follow left & right across lanes
  const engine = new GameEngine({ rng: createSeededRng(11) });
  engine.startNewRun(true);
  const hasStation = engine.scenery.some((s) => s.active && s.kind === 'station_arch' && s.z > 0 && s.z < 20);
  const hasLeftStartTrain = engine.obstacles.some((o) => o.active && o.kind === 'wagon' && o.lane === -1 && o.z < 12);
  const hasRightStartTrain = engine.obstacles.some((o) => o.active && o.kind === 'wagon' && o.lane === 1 && o.z < 12);
  assert.equal(hasStation, true, 'Metro Station canopy should appear immediately at start');
  assert.equal(hasLeftStartTrain, true, 'Left flanking train should appear immediately at start');
  assert.equal(hasRightStartTrain, true, 'Right flanking train should appear immediately at start');

  // Clear nearby obstacles to test unobstructed left/right lateral camera tracking
  for (const o of engine.obstacles) o.active = false;
  engine.queueAction('left');
  for (let i = 0; i < 40; i++) engine.update(0.02);
  assert.ok(
    engine.visualCamX <= engine.playerX * 0.72 && engine.visualCamX < -1.4,
    `Camera should actively follow runner to left lane, got visualCamX=${engine.visualCamX.toFixed(2)} for playerX=${engine.playerX.toFixed(2)}`
  );

  engine.queueAction('right');
  engine.queueAction('right');
  for (let i = 0; i < 45; i++) engine.update(0.02);
  assert.ok(
    engine.visualCamX >= engine.playerX * 0.72 && engine.visualCamX > 1.4,
    `Camera should actively follow runner to right lane, got visualCamX=${engine.visualCamX.toFixed(2)} for playerX=${engine.playerX.toFixed(2)}`
  );
});

test('theme blends smoothly across Day City, Sunset Boulevard, and Night Neon every 1000m', () => {
  const day = getBlendedTheme(0);
  const sunset = getBlendedTheme(1050);
  const night = getBlendedTheme(2050);
  assert.equal(day.name, 'Day City');
  assert.equal(sunset.name, 'Sunset Boulevard');
  assert.equal(night.name, 'Night Neon');
  assert.ok(night.starAlpha > day.starAlpha);
});

test('fair spawner never blocks all 3 lanes and always keeps a lane reachable within 1 lane switch', () => {
  const spawner = new Spawner(createSeededRng(1337));
  let prevSafe: number[] = [-1, 0, 1];

  for (let i = 0; i < 300; i++) {
    const distance = i * 25;
    const plan = spawner.planNextRow(distance, []);

    const blockedLanes = Object.keys(plan.blocked);
    assert.ok(blockedLanes.length < 3, `Row ${i} blocked all 3 lanes!`);
    assert.ok(plan.safeLanes.length >= 1, `Row ${i} has no safe lanes!`);

    // At least one safe lane must be reachable in <= 1 step from a previous safe lane
    const reachable = plan.safeLanes.some((lane) =>
      prevSafe.some((prev) => Math.abs(lane - prev) <= 1)
    );
    assert.equal(reachable, true, `Row ${i} safe lanes ${plan.safeLanes} unreachable from ${prevSafe}`);

    // Oncoming trains must not appear before 500 m
    if (distance < GameConfig.ONCOMING_TRAIN_UNLOCK_DIST) {
      for (const kind of Object.values(plan.blocked)) {
        assert.notEqual(kind, 'oncoming_train');
      }
    }

    prevSafe = plan.safeLanes;
  }
});

test('jump achieves ~2.2 unit peak height and ~0.7s airtime, and airborne down swipe fast-falls into slide', () => {
  const engine = new GameEngine({ rng: createSeededRng(7) });
  engine.startNewRun(true);
  engine.queueAction('up');

  let maxY = 0;
  let airtime = 0;
  const step = 0.01;
  while (engine.isJumping && airtime < 2.0) {
    engine.update(step);
    airtime += step;
    if (engine.playerY > maxY) maxY = engine.playerY;
  }
  assert.ok(Math.abs(maxY - GameConfig.JUMP_PEAK_HEIGHT) < 0.08, `Expected peak ~2.2, got ${maxY}`);
  assert.ok(Math.abs(airtime - GameConfig.JUMP_AIRTIME) < 0.04, `Expected airtime ~0.7, got ${airtime}`);

  // Test airborne fast-fall -> automatic slide on landing (advance in 50ms steps respecting MAX_DT clamp)
  engine.queueAction('up');
  engine.update(0.05);
  engine.update(0.05);
  engine.update(0.05);
  assert.ok(engine.playerY > 1.0);
  engine.queueAction('down');
  assert.equal(engine.fastFallToSlide, true);

  for (let i = 0; i < 40 && engine.isJumping; i++) {
    engine.update(0.01);
  }
  assert.equal(engine.isJumping, false);
  assert.equal(engine.isSliding, true);
  assert.equal(engine.playerHitboxHeight, GameConfig.PLAYER_SLIDE_HEIGHT);
});

test('stumble slows speed to 60%, brings guard for 6s, second stumble triggers caught Game Over, guard resets after 6s', () => {
  const engine = new GameEngine({ rng: createSeededRng(11) });
  engine.startNewRun(true);

  // Place a hurdle directly in front of player
  const h1 = engine.obstacles[0];
  h1.active = true;
  h1.kind = 'hurdle';
  h1.lane = 0;
  h1.z = 0.1;
  h1.length = GameConfig.HURDLE_LENGTH;
  h1.height = GameConfig.HURDLE_HEIGHT;
  h1.bottomY = 0;
  h1.hasHit = false;
  h1.speedMultiplier = 1;

  engine.update(0.016);
  assert.equal(h1.hasHit, true);
  assert.equal(engine.guardTimer, GameConfig.GUARD_DURATION);
  assert.equal(engine.invincibilityTimer, GameConfig.STUMBLE_INVINCIBILITY_DURATION);
  assert.ok(Math.abs(engine.speedMultiplier - GameConfig.STUMBLE_SPEED_FACTOR) < 0.01);

  // Advance past invincibility (1.6s) while guard is still active
  for (let i = 0; i < 60; i++) engine.update(0.03);
  assert.equal(engine.invincibilityTimer, 0);
  assert.ok(engine.guardTimer > 2.0);
  assert.ok(engine.speedMultiplier > 0.99);

  // Second stumble while guard is visible => dying -> gameover (caught)
  const h2 = engine.obstacles[1];
  h2.active = true;
  h2.kind = 'beam';
  h2.lane = 0;
  h2.z = 0.05;
  h2.length = GameConfig.BEAM_LENGTH;
  h2.height = GameConfig.BEAM_HEIGHT;
  h2.bottomY = GameConfig.BEAM_BOTTOM_Y;
  h2.hasHit = false;
  h2.speedMultiplier = 1;

  engine.update(0.016);
  assert.equal(engine.playPhase, 'dying');
  for (let i = 0; i < 30; i++) engine.update(0.03);
  assert.equal(engine.gameState, 'gameover');
  assert.equal(engine.runSummary?.cause, 'caught');
});

test('side-bumping a wagon bounces player back to previous lane with stumble; head-on wagon is instant Game Over; Shield absorbs wagon', () => {
  // 1. Side-bump bounce back
  const e1 = new GameEngine({ rng: createSeededRng(21) });
  e1.startNewRun(true);
  const w1 = e1.obstacles[0];
  w1.active = true;
  w1.kind = 'wagon';
  w1.lane = 1;
  w1.z = -1.5; // Player is alongside the wagon
  w1.length = GameConfig.WAGON_LENGTH;
  w1.height = GameConfig.WAGON_HEIGHT;
  w1.bottomY = 0;
  w1.hasHit = false;
  w1.speedMultiplier = 1;

  e1.queueAction('right'); // Switching from lane 0 -> 1
  for (let i = 0; i < 8; i++) e1.update(0.015);
  assert.equal(e1.currentLane, 0, 'Side-bump should bounce runner back to previous lane 0');
  assert.ok(e1.guardTimer > 0, 'Side-bump should trigger stumble and show guard');
  assert.equal(e1.gameState, 'playing');

  // 2. Shield absorbs head-on wagon hit and removes obstacle
  const e2 = new GameEngine({ rng: createSeededRng(22) });
  e2.startNewRun(true);
  e2.activatePowerUp('shield');
  const w2 = e2.obstacles[0];
  w2.active = true;
  w2.kind = 'wagon';
  w2.lane = 0;
  w2.z = 0.1;
  w2.length = GameConfig.WAGON_LENGTH;
  w2.height = GameConfig.WAGON_HEIGHT;
  w2.bottomY = 0;
  w2.hasHit = false;
  w2.speedMultiplier = 1;

  e2.update(0.016);
  assert.equal(e2.shieldTimer, 0, 'Shield should be consumed');
  assert.equal(w2.active, false, 'Wagon should disappear on shield absorb');
  assert.equal(e2.gameState, 'playing');
  assert.equal(e2.playPhase, 'running');

  // 3. Head-on wagon without shield => instant Game Over
  const e3 = new GameEngine({ rng: createSeededRng(23) });
  e3.startNewRun(true);
  const w3 = e3.obstacles[0];
  w3.active = true;
  w3.kind = 'wagon';
  w3.lane = 0;
  w3.z = 0.35;
  w3.length = GameConfig.WAGON_LENGTH;
  w3.height = GameConfig.WAGON_HEIGHT;
  w3.bottomY = 0;
  w3.hasHit = false;
  w3.speedMultiplier = 1;

  e3.update(0.016);
  assert.equal(e3.playPhase, 'dying');
  for (let i = 0; i < 30; i++) e3.update(0.03);
  assert.equal(e3.gameState, 'gameover');
  assert.equal(e3.runSummary?.cause, 'crash');
});

test('power-ups: Magnet pulls coins from other lanes, Score x2 doubles score, Jetpack flies and grants 1s landing invincibility', () => {
  const engine = new GameEngine({ rng: createSeededRng(31) });
  engine.startNewRun(true);

  // Magnet test
  engine.activatePowerUp('magnet');
  const c = engine.coins[0];
  c.active = true;
  c.lane = 1;
  c.worldX = 2.0;
  c.worldY = 0.85;
  c.z = 4.0;
  c.magnetized = false;

  for (let i = 0; i < 20; i++) engine.update(0.02);
  assert.ok(engine.runCoins >= 1, 'Magnet should pull and collect coin from adjacent lane');

  // Score x2 test
  const scoreBefore = engine.rawScore;
  const distBefore = engine.distance;
  engine.activatePowerUp('score2x');
  engine.update(0.05);
  const scoreGain = engine.rawScore - scoreBefore;
  const distGain = engine.distance - distBefore;
  assert.ok(Math.abs(scoreGain - distGain * 2) < 0.01, 'Score x2 should double distance score');

  // Jetpack flight + landing invincibility test
  engine.activatePowerUp('jetpack');
  for (let i = 0; i < 30; i++) engine.update(0.05);
  assert.ok(engine.playerY > 3.5, 'Jetpack should elevate runner high above obstacles');

  // Run until jetpack ends and runner lands
  let ticks = 0;
  while (engine.isJetpackFlying && ticks < 200) {
    engine.update(0.05);
    ticks++;
  }
  assert.equal(engine.playerY, 0);
  assert.ok(engine.invincibilityTimer >= 0.9, 'Jetpack landing should grant 1s invincibility');
});

test('storage persistence & shop hero buy/select enforce full 11-Avenger roster and coin requirements', () => {
  assert.deepEqual(
    GameConfig.SKINS.map((s) => s.id),
    [
      'iron_man',
      'captain_america',
      'black_widow',
      'hawkeye',
      'hulk',
      'thor',
      'scarlet_witch',
      'spider_man',
      'black_panther',
      'doctor_strange',
      'doomsday',
    ]
  );

  // Verify all unlockable characters start at 1,000 coins or higher
  const paidSkins = GameConfig.SKINS.filter((s) => s.id !== 'iron_man');
  assert.equal(paidSkins[0].id, 'captain_america');
  assert.equal(paidSkins[0].price, 1000);
  for (const skin of paidSkins) {
    assert.ok(skin.price >= 1000, `${skin.id} price should be >= 1000, got ${skin.price}`);
  }

  const mem = createMemoryStore();
  const storage = new StorageManager(mem);
  const initial = createDefaultSaveData();
  assert.equal(initial.selectedSkinId, 'iron_man');
  initial.totalCoins = 2600;
  storage.save(initial);

  const loaded = storage.load();
  assert.equal(loaded.totalCoins, 2600);

  // Cannot buy Thor (3000) with 2600 coins
  const failBuy = buyOrSelectSkin(loaded, 'thor');
  assert.equal(failBuy.status, 'insufficient_coins');
  assert.equal(failBuy.next.totalCoins, 2600);
  assert.equal(failBuy.next.ownedSkins.includes('thor'), false);

  // Can buy Captain America (1000) with 2600 coins
  const okBuy = buyOrSelectSkin(loaded, 'captain_america');
  assert.equal(okBuy.status, 'purchased');
  assert.equal(okBuy.next.totalCoins, 1600);
  assert.equal(okBuy.next.selectedSkinId, 'captain_america');
  assert.equal(okBuy.next.ownedSkins.includes('captain_america'), true);

  // Buying a 3rd hero (Black Widow, 1500) unlocks Squad Starter (+100 bonus coins!)
  const thirdBuy = buyOrSelectSkin(okBuy.next, 'black_widow');
  assert.equal(thirdBuy.status, 'purchased');
  assert.equal(thirdBuy.milestoneBonusCoins, 100);
  assert.equal(thirdBuy.next.totalCoins, 200);
  assert.equal(thirdBuy.next.selectedSkinId, 'black_widow');

  storage.save(thirdBuy.next);
  const reloaded = storage.load();
  assert.equal(reloaded.selectedSkinId, 'black_widow');
  assert.equal(reloaded.totalCoins, 200);
  assert.equal(reloaded.claimedAchievements.includes('heroes_3'), true);
});

test('3D near-plane clipping clips train faces straddling the camera plane cleanly without NaN or inversion', () => {
  const out: ProjectedPoint[] = Array.from({ length: 8 }, () => ({ x: 0, y: 0, scale: 1 }));

  for (const speedFovBoost of [0, 1]) {
    const cam = computeCamera(390, 844, 0, 0, 0, 0, speedFovBoost);
    const nearZ = getNearPlaneZ(cam, NEAR_PLANE_DEPTH);

    // Train roof quad straddling the near plane: front behind camera (-10), rear still visible (nearZ + 2.5)
    const straddlingRoof: Vec3[] = [
      { x: -2.82, y: 3.2, z: nearZ + 2.5 },
      { x: -1.18, y: 3.2, z: nearZ + 2.5 },
      { x: -1.18, y: 3.2, z: -10 },
      { x: -2.82, y: 3.2, z: -10 },
    ];
    const count = clipAndProjectPolygon3D(straddlingRoof, 4, cam, out, NEAR_PLANE_DEPTH);
    assert.equal(count, 4, 'Axis-aligned quad straddling near plane should clip to 4 valid vertices');
    for (let i = 0; i < count; i++) {
      assert.ok(Number.isFinite(out[i].x) && Number.isFinite(out[i].y), 'Clipped vertex must be finite');
      assert.ok(out[i].scale > 0 && out[i].scale <= cam.focal / NEAR_PLANE_DEPTH + 1e-6);
    }
    assert.equal(isProjectedPolygonOnScreen(out, count, cam, 12), true, 'Straddling roof should remain on screen');

    // 2D viewport clipping bounds huge near-plane coordinates strictly inside [-12, W+12] x [-12, H+12]
    const vpPts = Array.from({ length: 12 }, (_, idx) => (idx < count ? { ...out[idx] } : { x: 0, y: 0, scale: 1 }));
    const vpCount = clipProjectedPolygonToViewport(vpPts, count, cam, 12);
    assert.ok(vpCount >= 3, 'Viewport-clipped straddling roof must remain a valid polygon');
    for (let i = 0; i < vpCount; i++) {
      assert.ok(vpPts[i].x >= -12.01 && vpPts[i].x <= cam.width + 12.01);
      assert.ok(vpPts[i].y >= -12.01 && vpPts[i].y <= cam.height + 12.01);
    }

    // Quad completely behind near plane must be skipped cleanly (0 vertices)
    const behindQuad: Vec3[] = [
      { x: -0.82, y: 3.2, z: nearZ - 0.2 },
      { x: 0.82, y: 3.2, z: nearZ - 0.2 },
      { x: 0.82, y: 3.2, z: nearZ - 8.0 },
      { x: -0.82, y: 3.2, z: nearZ - 8.0 },
    ];
    assert.equal(clipAndProjectPolygon3D(behindQuad, 4, cam, out, NEAR_PLANE_DEPTH), 0);
  }
});

test('trains in left, middle, and right lanes stay solid past z=-4 until rear end crosses camera near plane at start & max speed', () => {
  for (const speedFovBoost of [0, 1]) {
    const groundCam = computeCamera(1440, 900, 0, 0, 0, 0, speedFovBoost);
    const roofCam = computeCamera(
      1440,
      900,
      GameConfig.WAGON_HEIGHT * GameConfig.ROOF_CAM_LIFT_FACTOR,
      0,
      0,
      0,
      speedFovBoost
    );
    const nearZ = getNearPlaneZ(groundCam, NEAR_PLANE_DEPTH);

    for (const lane of GameConfig.LANES) {
      const cx = GameConfig.LANE_WORLD_X[lane];
      // Front is way behind camera, rear is at -4.5 (previously culled early at -4!)
      const zFar = -4.5;
      const zNear = zFar - GameConfig.WAGON_LENGTH;

      // Grounded eye-level camera: side lanes stay solid via track-facing walls
      if (lane !== 0) {
        const groundFaces = getVisibleBoxFaces(cx - 0.82, cx + 0.82, 0.14, GameConfig.WAGON_HEIGHT, zNear, zFar, groundCam, NEAR_PLANE_DEPTH);
        assert.equal(groundFaces.anyVisible, true, `Lane ${lane} wagon rear at -4.5 must stay visible`);
        assert.equal(groundFaces.front, false, 'Front face behind near plane should be skipped while body stays solid');
        if (lane === -1) assert.equal(groundFaces.rightSide, true, 'Left-lane wagon must show track-facing right side');
        if (lane === 1) assert.equal(groundFaces.leftSide, true, 'Right-lane wagon must show track-facing left side');
      }

      // Roof-riding camera: all 3 lanes including middle lane keep roof visible past z=-4.5
      const roofFaces = getVisibleBoxFaces(cx - 0.82, cx + 0.82, 0.14, GameConfig.WAGON_HEIGHT, zNear, zFar, roofCam, NEAR_PLANE_DEPTH);
      assert.equal(roofFaces.anyVisible, true, `Lane ${lane} wagon rear at -4.5 must stay visible from roof cam`);
      assert.equal(roofFaces.front, false, 'Front face behind near plane should be skipped while body stays solid');
      assert.equal(roofFaces.top, true, 'Roof must remain visible when riding train rooftops');

      // Once rear crosses behind the near plane, the whole box becomes invisible
      const pastFaces = getVisibleBoxFaces(cx - 0.82, cx + 0.82, 0.14, GameConfig.WAGON_HEIGHT, nearZ - 10.2, nearZ - 0.05, groundCam, NEAR_PLANE_DEPTH);
      assert.equal(pastFaces.anyVisible, false);
    }
  }
});

test('multi-wagon trains and oncoming trains are not recycled until their rear end passes DESPAWN_Z behind max-speed camera', () => {
  const engine = new GameEngine({ rng: createSeededRng(99) });
  engine.startNewRun(true);
  engine.baseSpeed = GameConfig.MAX_SPEED;
  // Place player in right lane so left/middle trains pass cleanly without collision
  engine.currentLane = 1;
  engine.playerX = GameConfig.LANE_WORLD_X[1];
  engine.laneStartX = engine.playerX;
  engine.laneTargetX = engine.playerX;

  // Clear any auto-spawned obstacles and place a 3-wagon parked train in left lane + oncoming train in middle lane
  for (const o of engine.obstacles) o.active = false;
  for (let i = 0; i < 3; i++) {
    const w = engine.obstacles[i];
    w.active = true;
    w.kind = 'wagon';
    w.lane = -1;
    w.z = 2 + i * (GameConfig.WAGON_LENGTH + 0.6);
    w.length = GameConfig.WAGON_LENGTH;
    w.height = GameConfig.WAGON_HEIGHT;
    w.bottomY = 0;
    w.hasHit = false;
    w.speedMultiplier = 1;
  }
  const inc = engine.obstacles[3];
  inc.active = true;
  inc.kind = 'oncoming_train';
  inc.lane = 0;
  inc.z = 8;
  inc.length = GameConfig.ONCOMING_TRAIN_LENGTH;
  inc.height = GameConfig.ONCOMING_TRAIN_HEIGHT;
  inc.bottomY = 0;
  inc.hasHit = false;
  inc.speedMultiplier = GameConfig.ONCOMING_TRAIN_SPEED_MULT;

  const maxSpeedCam = computeCamera(390, 844, 0, 0, 0, 0, 1);
  const nearZ = getNearPlaneZ(maxSpeedCam, NEAR_PLANE_DEPTH);

  // Step through until all 4 train cars pass completely off-screen behind the camera
  for (let tick = 0; tick < 120; tick++) {
    engine.update(0.025);
    for (let i = 0; i < 4; i++) {
      const o = engine.obstacles[i];
      if (!o.active) {
        // Must NEVER be recycled while its rear end is still ahead of or near the camera plane
        assert.ok(o.z + o.length < nearZ - 4, `Train ${i} was recycled too early at rearZ=${o.z + o.length}`);
      }
    }
  }
});

test('running into a half-open ramp train smoothly climbs onto trailing train rooftops without crashing', () => {
  const engine = new GameEngine({ rng: createSeededRng(77) });
  engine.startNewRun(true);

  // Clear auto-spawned obstacles and place a ramp_wagon followed by a rooftop wagon in lane 0
  for (const o of engine.obstacles) o.active = false;

  const ramp = engine.obstacles[0];
  ramp.active = true;
  ramp.kind = 'ramp_wagon';
  ramp.lane = 0;
  ramp.z = 2.0;
  ramp.length = GameConfig.RAMP_WAGON_LENGTH;
  ramp.height = GameConfig.WAGON_HEIGHT;
  ramp.bottomY = 0;
  ramp.hasHit = false;
  ramp.speedMultiplier = 1;

  const roofCar = engine.obstacles[1];
  roofCar.active = true;
  roofCar.kind = 'wagon';
  roofCar.lane = 0;
  roofCar.z = ramp.z + ramp.length + 0.5;
  roofCar.length = GameConfig.WAGON_LENGTH;
  roofCar.height = GameConfig.WAGON_HEIGHT;
  roofCar.bottomY = 0;
  roofCar.hasHit = false;
  roofCar.speedMultiplier = 1;

  let reachedMidSlope = false;
  let reachedRoofTop = false;
  let rodeTrailingWagon = false;

  for (let tick = 0; tick < 120; tick++) {
    engine.update(0.02);
    assert.equal(engine.gameState, 'playing', 'Climbing ramp train should never crash');
    assert.equal(engine.playPhase, 'running', 'Climbing ramp train should never trigger dying');
    if (engine.playerY > 0.6 && engine.playerY < GameConfig.WAGON_HEIGHT - 0.5) {
      reachedMidSlope = true;
    }
    if (Math.abs(engine.playerY - GameConfig.WAGON_HEIGHT) < 0.05) {
      reachedRoofTop = true;
      if (roofCar.z <= 0 && roofCar.z + roofCar.length >= 0) {
        rodeTrailingWagon = true;
      }
    }
  }

  assert.equal(reachedMidSlope, true, 'Runner should smoothly ascend the ramp slope');
  assert.equal(reachedRoofTop, true, 'Runner should reach full train roof height (3.2)');
  assert.equal(rodeTrailingWagon, true, 'Runner should seamlessly continue onto the trailing train roof');
});

test('jumping from a train rooftop launches above roof height and switching off a roof falls cleanly to ground', () => {
  const engine = new GameEngine({ rng: createSeededRng(88) });
  engine.startNewRun(true);
  for (const o of engine.obstacles) o.active = false;

  // Long rooftop train directly under the player in lane 0
  const roof1 = engine.obstacles[0];
  roof1.active = true;
  roof1.kind = 'wagon';
  roof1.lane = 0;
  roof1.z = -2;
  roof1.length = 45;
  roof1.height = GameConfig.WAGON_HEIGHT;
  roof1.bottomY = 0;
  roof1.hasHit = false;
  roof1.speedMultiplier = 1;

  engine.playerY = GameConfig.WAGON_HEIGHT;
  engine.currentSupportY = GameConfig.WAGON_HEIGHT;

  // Jump from the train roof
  engine.queueAction('up');
  let maxRoofJumpY = engine.playerY;
  for (let i = 0; i < 80; i++) {
    engine.update(0.015);
    if (engine.playerY > maxRoofJumpY) maxRoofJumpY = engine.playerY;
    if (!engine.isJumping && i > 10) break;
  }

  assert.ok(
    maxRoofJumpY > GameConfig.WAGON_HEIGHT + GameConfig.JUMP_PEAK_HEIGHT - 0.15,
    `Expected rooftop jump peak ~5.4, got ${maxRoofJumpY}`
  );
  assert.ok(
    Math.abs(engine.playerY - GameConfig.WAGON_HEIGHT) < 0.05,
    `Expected landing back on roof (${GameConfig.WAGON_HEIGHT}), got ${engine.playerY}`
  );

  // Switch right to empty lane 1 -> should smoothly fall under gravity back to ground y=0
  engine.queueAction('right');
  for (let i = 0; i < 90; i++) {
    engine.update(0.02);
  }
  assert.equal(engine.currentLane, 1);
  assert.equal(engine.playerY, 0, 'Stepping off a train roof into an empty lane should fall cleanly to ground');
  assert.equal(engine.gameState, 'playing');
});

test('spawner generates climbable ramp trains while maintaining reachability invariants', () => {
  const spawner = new Spawner(createSeededRng(2026));
  let rampCount = 0;
  for (let i = 0; i < 200; i++) {
    const plan = spawner.planNextRow(i * 22, []);
    for (const kind of Object.values(plan.blocked)) {
      if (kind === 'ramp_wagon') rampCount++;
    }
    assert.ok(plan.safeLanes.length >= 1, 'Ramp rows must still preserve at least one open safe lane');
  }
  assert.ok(rampCount > 10, `Expected frequent climbable ramp trains, got ${rampCount}`);
});

test('spawner places posters sparsely on buildings only, with zero wall murals or roof sign spam', () => {
  const engine = new GameEngine({ rng: createSeededRng(505) });
  const activeProps = engine.scenery.filter((s) => s.active);
  const buildings = activeProps.filter((s) => s.kind === 'building');
  const walls = activeProps.filter((s) => s.kind === 'wall');
  const posterBuildings = buildings.filter((s) => s.hasBillboard);

  assert.ok(buildings.length >= 10, 'Initial street should contain buildings');
  assert.ok(posterBuildings.length >= 2, 'Should include at least a couple sparse readable posters');
  assert.ok(
    posterBuildings.length / buildings.length < 0.25,
    `Posters must be sparse (<25% of buildings), got ${posterBuildings.length}/${buildings.length}`
  );
  assert.equal(walls.some((w) => w.hasBillboard), false, 'Street walls must never have posters');
  assert.equal(activeProps.some((s) => s.hasRoofSign), false, 'Roof signs must be disabled to keep skyline clean');
});

test('3D world level progression triggers Level 2 at 350m with bonus coins, banner, and level-up event', () => {
  const engine = new GameEngine({ rng: createSeededRng(404) });
  let levelUpFired = 0;
  engine.setCallbacks({
    soundEvents: {
      onLevelUp: (lv) => {
        levelUpFired = lv;
      },
    },
  });
  engine.startNewRun(true);
  // Clear obstacles so player smoothly crosses the 350m level threshold
  for (const o of engine.obstacles) o.active = false;

  engine.distance = 348.5;
  const coinsBefore = engine.runCoins;
  const scoreBefore = engine.rawScore;

  for (let i = 0; i < 4; i++) {
    engine.update(0.05);
  }

  const snap = engine.getHudSnapshot();
  assert.equal(snap.level, 2);
  assert.equal(snap.levelName, 'Midtown Rush');
  assert.equal(levelUpFired, 2);
  assert.equal(engine.runCoins, coinsBefore + 25);
  assert.ok(engine.rawScore >= scoreBefore + 200);
  assert.equal(snap.levelUpBanner?.level, 2);
  assert.equal(snap.levelUpBanner?.bonusCoins, 25);
});

test('new power-ups: 2x Coins doubles collected coins, Surfer absorbs train crashes, and Jumping Shoes clear train rooftops', () => {
  const engine = new GameEngine({ rng: createSeededRng(707) });
  engine.startNewRun(true);
  for (const o of engine.obstacles) o.active = false;

  // 1. 2x Coins test
  engine.activatePowerUp('coin2x');
  assert.equal(engine.getHudSnapshot().coinMultiplier, 2);
  const c1 = engine.coins[0];
  c1.active = true;
  c1.lane = 0;
  c1.worldX = 0;
  c1.worldY = 0.85;
  c1.z = 0.2;
  c1.magnetized = false;
  const beforeCoins = engine.runCoins;
  engine.update(0.016);
  assert.equal(engine.runCoins, beforeCoins + 2, '2x Coins should grant +2 per coin');

  // 2. Surfer Hoverboard absorbs fatal oncoming train collision
  engine.activatePowerUp('surfer');
  assert.ok(engine.getHudSnapshot().activePowerUps.some((p) => p.kind === 'surfer'));
  const train = engine.obstacles[0];
  train.active = true;
  train.kind = 'oncoming_train';
  train.lane = 0;
  train.z = 0.1;
  train.length = GameConfig.ONCOMING_TRAIN_LENGTH;
  train.height = GameConfig.ONCOMING_TRAIN_HEIGHT;
  train.bottomY = 0;
  train.hasHit = false;
  train.speedMultiplier = GameConfig.ONCOMING_TRAIN_SPEED_MULT;

  engine.update(0.016);
  assert.equal(engine.surferTimer, 0, 'Surfer hoverboard should be consumed on impact');
  assert.equal(train.active, false, 'Oncoming train should be cleared by surfer board impact');
  assert.equal(engine.gameState, 'playing');
  assert.equal(engine.playPhase, 'running');

  // 3. Jumping Shoes boost jump peak cleanly above train roof height (3.2u)
  engine.activatePowerUp('super_shoes');
  assert.ok(engine.getHudSnapshot().activePowerUps.some((p) => p.kind === 'super_shoes'));
  engine.queueAction('up');
  let maxY = 0;
  for (let i = 0; i < 120 && engine.isJumping; i++) {
    engine.update(0.01);
    if (engine.playerY > maxY) maxY = engine.playerY;
  }
  assert.ok(
    maxY > GameConfig.WAGON_HEIGHT + 0.45,
    `Expected Jumping Shoes jump peak > ${GameConfig.WAGON_HEIGHT + 0.45}, got ${maxY.toFixed(2)}`
  );
});

test('first power-up in every run is an early ground-level magnet and guard glides smoothly behind camera', () => {
  const engine = new GameEngine({ rng: createSeededRng(909) });
  engine.startNewRun(true);

  assert.ok(engine.guardVisualZ <= -4.5, `Guard should start off-screen behind camera, got ${engine.guardVisualZ}`);

  let sawMagnet = false;
  let magnetY = -1;
  for (let i = 0; i < 120; i++) {
    // Keep obstacles cleared so runner reaches the early power-up distance cleanly
    for (const o of engine.obstacles) o.active = false;
    engine.update(0.05);
    const activePu = engine.powerUps.find((p) => p.active);
    if (activePu) {
      assert.equal(activePu.kind, 'magnet', `First spawned power-up should be magnet, got ${activePu.kind}`);
      sawMagnet = true;
      magnetY = activePu.worldY;
      break;
    }
  }
  assert.equal(sawMagnet, true, 'Magnet power-up should spawn early in the run');
  assert.ok(magnetY <= 1.25, `First magnet should sit on ground track, got y=${magnetY}`);

  // Trigger a graze stumble so guard glides smoothly in from behind the camera, then back out
  engine.guardTimer = GameConfig.GUARD_DURATION;
  for (let i = 0; i < 30; i++) {
    for (const o of engine.obstacles) o.active = false;
    engine.update(0.05);
  }
  assert.ok(engine.guardVisualZ > -2.4, `Guard should glide smoothly into chase position, got ${engine.guardVisualZ}`);

  // Let guard chase wind down; verify he smoothly retreats back behind camera
  for (let i = 0; i < 180; i++) {
    for (const o of engine.obstacles) o.active = false;
    engine.update(0.05);
  }
  assert.equal(engine.guardTimer, 0);
  assert.ok(engine.guardVisualZ < -4.2, `Guard should glide smoothly back off-screen, got ${engine.guardVisualZ}`);
});

test('run action counters accurately track slides, jumps, lane switches, and power-ups into HudSnapshot and RunSummary', () => {
  const engine = new GameEngine({ rng: createSeededRng(1212) });
  engine.startNewRun(true);
  for (const o of engine.obstacles) o.active = false;

  // Perform 2 lane switches, 2 jumps, 3 slides, and 2 power-up activations
  engine.queueAction('left');
  engine.update(0.05);
  engine.queueAction('right');
  engine.update(0.05);

  engine.queueAction('up');
  for (let i = 0; i < 80 && engine.isJumping; i++) {
    for (const o of engine.obstacles) o.active = false;
    engine.update(0.015);
  }
  engine.queueAction('up');
  for (let i = 0; i < 80 && engine.isJumping; i++) {
    for (const o of engine.obstacles) o.active = false;
    engine.update(0.015);
  }

  for (let s = 0; s < 3; s++) {
    engine.queueAction('down');
    for (let i = 0; i < 30; i++) {
      for (const o of engine.obstacles) o.active = false;
      engine.update(0.03);
    }
  }

  engine.activatePowerUp('magnet');
  engine.activatePowerUp('coin2x');

  const live = engine.getHudSnapshot().liveRunMetrics;
  assert.equal(live.laneSwitches, 2);
  assert.equal(live.jumps, 2);
  assert.equal(live.slides, 3);
  assert.equal(live.powerUpsCollected, 2);

  // Trigger a crash to verify RunSummary carries the exact counts
  const wall = engine.obstacles[0];
  wall.active = true;
  wall.kind = 'wagon';
  wall.lane = 0;
  wall.z = 0.25;
  wall.length = GameConfig.WAGON_LENGTH;
  wall.height = GameConfig.WAGON_HEIGHT;
  wall.bottomY = 0;
  wall.hasHit = false;
  wall.speedMultiplier = 1;

  engine.update(0.016);
  for (let i = 0; i < 30; i++) engine.update(0.03);

  assert.equal(engine.gameState, 'gameover');
  assert.equal(engine.runSummary?.laneSwitches, 2);
  assert.equal(engine.runSummary?.jumps, 2);
  assert.equal(engine.runSummary?.slides, 3);
  assert.equal(engine.runSummary?.powerUpsCollected, 2);
});

test('corridor buildings stay completely pre-built past horizon fog with zero gaps and speed ramps smoothly', () => {
  const engine = new GameEngine({ rng: createSeededRng(2027) });
  engine.startNewRun(true);

  const assertSeamlessCorridor = (label: string) => {
    for (const side of [-1, 1] as const) {
      const sideBuildings = engine.scenery
        .filter((s) => s.active && s.kind === 'building' && s.side === side)
        .sort((a, b) => a.z - b.z);
      assert.ok(sideBuildings.length >= 12, `${label}: side ${side} should have continuous buildings`);
      assert.ok(
        sideBuildings[0].z <= -2,
        `${label}: side ${side} should cover behind/beside camera, got ${sideBuildings[0].z}`
      );
      const last = sideBuildings[sideBuildings.length - 1];
      assert.ok(
        last.z + last.depth >= GameConfig.FOG_END_Z + 8,
        `${label}: side ${side} should extend past horizon fog (${GameConfig.FOG_END_Z}), got ${last.z + last.depth}`
      );
      for (let i = 1; i < sideBuildings.length; i++) {
        const gap = sideBuildings[i].z - (sideBuildings[i - 1].z + sideBuildings[i - 1].depth);
        assert.ok(gap <= 0.05, `${label}: side ${side} has gap ${gap.toFixed(3)} between buildings ${i - 1} and ${i}`);
      }
    }
  };

  assertSeamlessCorridor('initial');
  const startSpeed = engine.currentSpeed;
  assert.equal(startSpeed, GameConfig.START_SPEED);

  // Run for 20 seconds clearing obstacles and verify both speed ramp and zero building gaps
  for (let i = 0; i < 400; i++) {
    for (const o of engine.obstacles) o.active = false;
    engine.update(0.05);
  }
  assertSeamlessCorridor('mid-run');
  assert.ok(
    engine.currentSpeed > startSpeed + 4.5,
    `Speed should ramp briskly over 20s (start=${startSpeed}, now=${engine.currentSpeed.toFixed(2)})`
  );
  assert.ok(engine.currentSpeed <= GameConfig.MAX_SPEED);
});

test('continuous obstacle-jump streak increments combo multiplier, boosts score accumulation, spawns floating callouts, and resets on expiry or stumble', () => {
  const engine = new GameEngine({ rng: createSeededRng(3030) });
  const comboEvents: Array<{ streak: number; multiplier: number }> = [];
  engine.setCallbacks({
    soundEvents: {
      onJumpCombo: (streak, multiplier) => {
        comboEvents.push({ streak, multiplier });
      },
    },
  });
  engine.startNewRun(true);

  const clearAllObstacles = () => {
    for (const o of engine.obstacles) {
      o.active = false;
      o.jumpCleared = false;
    }
  };

  // Helper: place a fresh hurdle ahead of the player and jump cleanly over it
  const jumpOverHurdle = () => {
    clearAllObstacles();
    const h = engine.obstacles[0];
    h.active = true;
    h.kind = 'hurdle';
    h.lane = 0;
    h.z = 3.0;
    h.length = GameConfig.HURDLE_LENGTH;
    h.height = GameConfig.HURDLE_HEIGHT;
    h.bottomY = 0;
    h.hasHit = false;
    h.jumpCleared = false;
    h.speedMultiplier = 1;

    engine.queueAction('up');
    for (let i = 0; i < 60; i++) {
      // Keep auto-spawned obstacles out of the way while preserving obstacle[0]
      for (let j = 1; j < engine.obstacles.length; j++) engine.obstacles[j].active = false;
      engine.update(0.015);
      if (!engine.isJumping && h.z + h.length < -1) break;
    }
    assert.equal(h.hasHit, false, 'Jumping over hurdle should not hit it');
    assert.equal(h.jumpCleared, true, 'Cleared hurdle should be marked jumpCleared once');
  };

  jumpOverHurdle();
  assert.equal(engine.jumpComboStreak, 1);
  assert.equal(engine.getHudSnapshot().jumpComboMultiplier, 2);
  assert.equal(engine.getHudSnapshot().scoreMultiplier, 2);
  assert.ok(
    engine.floatingCallouts.some((c) => c.active && c.text === '+50'),
    'First hurdle clear should spawn +50 world-space floating callout'
  );

  // Measure distance score rate at 2x combo multiplier
  clearAllObstacles();
  const distBefore2x = engine.distance;
  const scoreBefore2x = engine.rawScore;
  engine.update(0.05);
  const ratio2x = (engine.rawScore - scoreBefore2x) / (engine.distance - distBefore2x);
  assert.ok(Math.abs(ratio2x - 2) < 0.01, `Expected 2x score accumulation rate, got ${ratio2x}`);

  jumpOverHurdle();
  assert.equal(engine.jumpComboStreak, 2);
  assert.equal(engine.getHudSnapshot().jumpComboMultiplier, 3);
  assert.equal(engine.getHudSnapshot().jumpComboLabel, 'AIR COMBO');

  jumpOverHurdle();
  assert.equal(engine.jumpComboStreak, 3);
  assert.equal(engine.getHudSnapshot().jumpComboMultiplier, 4);
  assert.equal(engine.getHudSnapshot().jumpComboLabel, 'SKY STREAK');
  assert.equal(engine.maxJumpStreak, 3);
  assert.deepEqual(comboEvents, [
    { streak: 1, multiplier: 2 },
    { streak: 2, multiplier: 3 },
    { streak: 3, multiplier: 4 },
  ]);

  // Verify Score x2 power-up stacks with 4x jump streak for 8x total multiplier
  engine.activatePowerUp('score2x');
  assert.equal(engine.getHudSnapshot().scoreMultiplier, 8);
  clearAllObstacles();
  const distBefore8x = engine.distance;
  const scoreBefore8x = engine.rawScore;
  engine.update(0.05);
  const ratio8x = (engine.rawScore - scoreBefore8x) / (engine.distance - distBefore8x);
  assert.ok(Math.abs(ratio8x - 8) < 0.01, `Expected 8x stacked score accumulation rate, got ${ratio8x}`);

  // Let combo timer expire naturally without jumping another obstacle
  for (let i = 0; i < 200; i++) {
    clearAllObstacles();
    engine.update(0.05);
  }
  assert.equal(engine.jumpComboStreak, 0, 'Combo should reset cleanly after window expires');
  assert.equal(engine.getHudSnapshot().jumpComboMultiplier, 1);

  // Rebuild a 1-jump streak, then stumble into a hurdle -> combo immediately resets
  jumpOverHurdle();
  assert.equal(engine.jumpComboStreak, 1);
  clearAllObstacles();
  const stumbleHurdle = engine.obstacles[0];
  stumbleHurdle.active = true;
  stumbleHurdle.kind = 'hurdle';
  stumbleHurdle.lane = 0;
  stumbleHurdle.z = 0.1;
  stumbleHurdle.length = GameConfig.HURDLE_LENGTH;
  stumbleHurdle.height = GameConfig.HURDLE_HEIGHT;
  stumbleHurdle.bottomY = 0;
  stumbleHurdle.hasHit = false;
  stumbleHurdle.jumpCleared = false;
  stumbleHurdle.speedMultiplier = 1;
  engine.update(0.016);
  assert.equal(engine.jumpComboStreak, 0, 'Stumble should immediately break jump combo streak');

  // Let stumble invincibility expire naturally before triggering a fatal crash
  for (let i = 0; i < 40; i++) {
    clearAllObstacles();
    engine.update(0.05);
  }
  assert.equal(engine.invincibilityTimer, 0);

  // Crash into a wagon and verify RunSummary preserves maxJumpStreak = 3
  clearAllObstacles();
  const crashWagon = engine.obstacles[0];
  crashWagon.active = true;
  crashWagon.kind = 'wagon';
  crashWagon.lane = 0;
  crashWagon.z = 0.25;
  crashWagon.length = GameConfig.WAGON_LENGTH;
  crashWagon.height = GameConfig.WAGON_HEIGHT;
  crashWagon.bottomY = 0;
  crashWagon.hasHit = false;
  crashWagon.jumpCleared = false;
  crashWagon.speedMultiplier = 1;
  engine.update(0.016);
  for (let i = 0; i < 30; i++) engine.update(0.03);
  assert.equal(engine.gameState, 'gameover');
  assert.equal(engine.runSummary?.maxJumpStreak, 3);
});

test('sound events fire for footsteps, landings, super-shoes jumps, train pass-by whooshes, power-up expiry, and lane switches bank camera roll', () => {
  const engine = new GameEngine({ rng: createSeededRng(4040) });
  let footsteps = 0;
  let lands = 0;
  let superShoesJumps = 0;
  let whooshes = 0;
  let powerUpEnds = 0;

  engine.setCallbacks({
    soundEvents: {
      onFootstep: () => {
        footsteps++;
      },
      onLand: () => {
        lands++;
      },
      onJump: (superShoes) => {
        if (superShoes) superShoesJumps++;
      },
      onTrainWhoosh: () => {
        whooshes++;
      },
      onPowerUpEnd: () => {
        powerUpEnds++;
      },
    },
  });

  engine.startNewRun(true);
  for (const o of engine.obstacles) o.active = false;

  // Run straight for 1 second -> stride-synced footsteps should fire
  for (let i = 0; i < 25; i++) {
    for (const o of engine.obstacles) o.active = false;
    engine.update(0.04);
  }
  assert.ok(footsteps >= 3, `Expected stride footsteps while running, got ${footsteps}`);

  // Switch lane -> dynamic camera roll should bank briefly then return near 0
  engine.queueAction('right');
  let maxAbsRoll = 0;
  for (let i = 0; i < 20; i++) {
    for (const o of engine.obstacles) o.active = false;
    engine.update(0.02);
    maxAbsRoll = Math.max(maxAbsRoll, Math.abs(engine.visualCamRoll));
  }
  assert.ok(maxAbsRoll > 0.006 && maxAbsRoll <= 0.03, `Expected subtle camera bank roll, got ${maxAbsRoll}`);

  // Activate super shoes, jump, land, and let timer expire
  engine.activatePowerUp('super_shoes');
  engine.superShoesTimer = 0.9;
  engine.queueAction('up');
  for (let i = 0; i < 65; i++) {
    for (const o of engine.obstacles) o.active = false;
    engine.update(0.02);
  }
  assert.equal(superShoesJumps, 1, 'Super Shoes jump flag should pass to onJump');
  assert.ok(lands >= 1, `Expected landing SFX after jump, got ${lands}`);
  assert.ok(powerUpEnds >= 1, `Expected power-up expiry SFX when timer ends, got ${powerUpEnds}`);

  // Pass closely beside a wagon in adjacent lane -> onTrainWhoosh should fire once
  for (const o of engine.obstacles) o.active = false;
  const sideTrain = engine.obstacles[0];
  sideTrain.active = true;
  sideTrain.kind = 'wagon';
  sideTrain.lane = 0; // player is in lane 1
  sideTrain.z = 4.0;
  sideTrain.length = GameConfig.WAGON_LENGTH;
  sideTrain.height = GameConfig.WAGON_HEIGHT;
  sideTrain.bottomY = 0;
  sideTrain.hasHit = false;
  sideTrain.whooshTriggered = false;
  sideTrain.speedMultiplier = 1;

  for (let i = 0; i < 20; i++) {
    for (let j = 1; j < engine.obstacles.length; j++) engine.obstacles[j].active = false;
    engine.update(0.02);
  }
  assert.equal(whooshes, 1, 'Passing closely beside a train car should trigger train whoosh SFX once');
});

test('Opening Chase surges Guard & Dog in with whistle SFX without instant 1-hit death, and Overpass Bridge + Metro Tunnel seed immediately', () => {
  let whistles = 0;
  const engine = new GameEngine({
    rng: createSeededRng(4141),
    soundEvents: {
      onGuardWhistle: () => {
        whistles++;
      },
    },
  });

  engine.startNewRun(true);
  assert.equal(whistles, 1, 'Starting a run should fire the Opening Chase guard whistle & K9 bark');
  assert.ok(engine.openingChaseTimer > 4.0);
  assert.ok(engine.scenery.some((s) => s.active && s.kind === 'overpass_bridge'), 'Initial world should seed an Overpass Bridge');
  assert.ok(engine.scenery.some((s) => s.active && s.kind === 'metro_tunnel'), 'Initial world should seed a Metro Tunnel');

  // After ~0.4s of running, Guard + Dog should surge right into visible chase frame behind runner
  for (let i = 0; i < 20; i++) {
    for (const o of engine.obstacles) o.active = false;
    engine.update(0.02);
  }
  assert.ok(engine.guardVisualZ > -2.3, `Expected Guard + Dog visible closely behind runner, got ${engine.guardVisualZ}`);

  // A first stumble during Opening Chase must NOT instantly trigger 'caught' Game Over
  const hurdle = engine.obstacles[0];
  hurdle.active = true;
  hurdle.kind = 'hurdle';
  hurdle.lane = 0;
  hurdle.z = 0.2;
  hurdle.length = GameConfig.HURDLE_LENGTH;
  hurdle.height = GameConfig.HURDLE_HEIGHT;
  hurdle.bottomY = 0;
  hurdle.hasHit = false;
  hurdle.speedMultiplier = 1;
  engine.update(0.016);
  assert.equal(engine.gameState, 'playing');
  assert.equal(engine.playPhase, 'running');
  assert.ok(engine.guardTimer > 0, 'First stumble should arm standard guard chase timer');
});

test('Pogo Stick launches sky-high with coin arc, Double-Tap Hoverboard consumes stock & saves run, and Mystery Box + Word Hunt pay out', () => {
  let pogoFired = 0;
  let boardFired = 0;
  let boxFired = 0;
  let wordCompletedFired = 0;
  let lastSavedBoards = -1;

  const engine = new GameEngine({
    rng: createSeededRng(5252),
    hoverboardCount: 3,
    wordHunt: {
      dateKey: getLocalDateKey(),
      word: 'DASH',
      collectedCount: 3,
      completed: false,
      rewardCoins: 500,
    },
    soundEvents: {
      onPogoLaunch: () => {
        pogoFired++;
      },
      onHoverboardActivate: () => {
        boardFired++;
      },
      onMysteryBox: () => {
        boxFired++;
      },
      onWordLetter: (done) => {
        if (done) wordCompletedFired++;
      },
    },
    onProgressUpdate: ({ hoverboardCount }) => {
      lastSavedBoards = hoverboardCount;
    },
  });

  engine.startNewRun(true);
  for (const o of engine.obstacles) o.active = false;
  for (const c of engine.coins) c.active = false;

  // 1. Pogo Stick launch + sky-high coin rainbow
  engine.activatePowerUp('pogo_stick');
  assert.equal(pogoFired, 1);
  const skyCoins = engine.coins.filter((c) => c.active && c.worldY > 3.5);
  assert.ok(skyCoins.length >= 6, `Expected high-altitude Pogo coin rainbow, got ${skyCoins.length}`);
  let peakY = 0;
  for (let i = 0; i < 90 && engine.isJumping; i++) {
    for (const o of engine.obstacles) o.active = false;
    engine.update(0.02);
    if (engine.playerY > peakY) peakY = engine.playerY;
  }
  assert.ok(peakY > 5.5, `Expected Pogo Stick sky-high launch > 5.5m, got ${peakY.toFixed(2)}`);

  // 2. Double-Tap Hoverboard activation
  assert.equal(engine.triggerHoverboard(), true);
  assert.equal(boardFired, 1);
  assert.equal(engine.hoverboardCount, 2);
  assert.equal(lastSavedBoards, 2);
  assert.ok(engine.surferTimer > 0);
  // Second trigger while already active returns false (doesn't waste stock)
  assert.equal(engine.triggerHoverboard(), false);
  assert.equal(engine.hoverboardCount, 2);

  // 3. Mystery Box awards coins/boards + non-blocking rewardToast
  const coinsBeforeBox = engine.runCoins;
  engine.activatePowerUp('mystery_box');
  assert.equal(boxFired, 1);
  assert.ok(engine.runCoins > coinsBeforeBox, 'Mystery Box should award bonus coins');
  assert.ok(engine.getHudSnapshot().rewardToast !== null, 'Mystery Box should populate HUD rewardToast');

  // 4. Final Word Hunt letter completes the daily word and pays +500 coins & +2 Hoverboards
  const coinsBeforeWord = engine.runCoins;
  const boardsBeforeWord = engine.hoverboardCount;
  engine.activatePowerUp('word_letter', 0, 1.2, engine.currentSpeed, 'H');
  assert.equal(wordCompletedFired, 1);
  assert.equal(engine.wordHunt.completed, true);
  assert.equal(engine.runCoins, coinsBeforeWord + 500);
  assert.equal(engine.hoverboardCount, boardsBeforeWord + 2);
});

test('getVisibleBoxFaces stays 100% curve-exact across angled lanes and track curves (zero missing or inverted train sides)', () => {
  const viewports: ReadonlyArray<[number, number]> = [
    [1440, 900],
    [390, 844],
  ];
  const curves = [-0.00086, -0.00058, 0, 0.00058, 0.00086];
  const camOffsets = [-2.0, -1.2, -0.4, 0, 0.4, 1.2, 2.0];
  const lanes = [-1, 0, 1] as const;
  const halfW = 0.82;
  const segLen = 10 / 3;

  let checked = 0;
  for (const [w, h] of viewports) {
    for (const curve of curves) {
      for (const camOffsetX of camOffsets) {
        const cam = computeCamera(w, h, 0, 0, 0, camOffsetX, 0.2, curve);
        const nearZ = getNearPlaneZ(cam, NEAR_PLANE_DEPTH);
        for (const lane of lanes) {
          const cx = GameConfig.LANE_WORLD_X[lane];
          const minX = cx - halfW;
          const maxX = cx + halfW;
          for (let z = -3; z <= 95; z += 4) {
            const zNear = z;
            const zFar = z + segLen;
            if (zFar <= nearZ) continue;
            const zn = Math.max(nearZ, zNear);
            const faces = getVisibleBoxFaces(minX, maxX, 0.14, 3.2, zNear, zFar, cam, NEAR_PLANE_DEPTH);
            checked++;

            // Mutual exclusion: left and right side faces of a solid box can never both face camera
            assert.equal(
              faces.leftSide && faces.rightSide,
              false,
              `Both sides visible simultaneously at lane=${lane}, z=${z}, curve=${curve}, camX=${camOffsetX}`
            );

            // Screen-space projected delta check
            const rNear = projectPoint(maxX, 0.14, zn, cam);
            const rFar = projectPoint(maxX, 0.14, zFar, cam);
            const lNear = projectPoint(minX, 0.14, zn, cam);
            const lFar = projectPoint(minX, 0.14, zFar, cam);

            const rightVisiblePx = rFar.x - rNear.x;
            const leftVisiblePx = lNear.x - lFar.x;

            if (rightVisiblePx > 0.5) {
              assert.equal(
                faces.rightSide,
                true,
                `Missing right side (${rightVisiblePx.toFixed(1)}px wide) at lane=${lane}, z=${z}, curve=${curve}, camX=${camOffsetX}`
              );
            }
            if (leftVisiblePx > 0.5) {
              assert.equal(
                faces.leftSide,
                true,
                `Missing left side (${leftVisiblePx.toFixed(1)}px wide) at lane=${lane}, z=${z}, curve=${curve}, camX=${camOffsetX}`
              );
            }
            if (faces.rightSide) {
              assert.ok(
                rightVisiblePx >= -0.05,
                `Inverted right side (${rightVisiblePx.toFixed(1)}px) at lane=${lane}, z=${z}, curve=${curve}, camX=${camOffsetX}`
              );
            }
            if (faces.leftSide) {
              assert.ok(
                leftVisiblePx >= -0.05,
                `Inverted left side (${leftVisiblePx.toFixed(1)}px) at lane=${lane}, z=${z}, curve=${curve}, camX=${camOffsetX}`
              );
            }
          }
        }
      }
    }
  }
  assert.ok(checked > 3000, `Expected comprehensive sweep, checked ${checked} train slices`);
});

test('slim solid Overpass Bridge lets runners on train roofs & ground jumps pass cleanly underneath, while jumping high into the deck crashes solidly', () => {
  let crashes = 0;
  let shieldBreaks = 0;
  const engine = new GameEngine({
    rng: createSeededRng(42),
    hoverboardCount: 2,
    soundEvents: {
      onCrash: () => {
        crashes++;
      },
      onShieldBreak: () => {
        shieldBreaks++;
      },
    },
  });

  engine.startNewRun(true);
  for (const o of engine.obstacles) o.active = false;

  const bridge = engine.scenery.find((s) => s.active && s.kind === 'overpass_bridge');
  assert.ok(bridge, 'Overpass bridge should be seeded');
  assert.equal(bridge!.depth, GameConfig.OVERPASS_BRIDGE_DEPTH);
  assert.ok(bridge!.depth <= 3.5, `Expected slim overpass bridge depth <= 3.5m, got ${bridge!.depth}`);
  assert.ok(
    GameConfig.OVERPASS_BRIDGE_BOTTOM_Y >= GameConfig.ONCOMING_TRAIN_HEIGHT + GameConfig.PLAYER_STAND_HEIGHT + 0.5,
    'Bridge must leave generous headroom above a runner standing upright on top of the tallest train'
  );

  // 1. Running upright on top of a train (playerY = 3.3m, head = 5.1m < 5.75m) passes cleanly underneath!
  bridge!.z = 0.0;
  bridge!.hasHit = false;
  engine.playerY = GameConfig.ONCOMING_TRAIN_HEIGHT;
  engine.isJumping = false;
  engine.playerVy = 0;
  engine.update(0.016);
  assert.equal(engine.playPhase, 'running', 'Runner standing on top of a train should pass safely under the bridge');
  assert.equal(crashes, 0);

  // 2. High jump from a train roof straight into the solid bridge girder (playerY = 4.6m => headY = 6.4m > 5.75m) crashes fatally!
  bridge!.z = 0.0;
  bridge!.hasHit = false;
  engine.playerY = 4.6;
  engine.isJumping = true;
  engine.playerVy = 0;
  engine.invincibilityTimer = 0;
  engine.update(0.016);
  assert.equal(crashes, 1, 'High jump colliding with solid bridge beam should trigger crash');
  assert.equal(engine.playPhase, 'dying', 'Bridge head-on crash should end the run just like a train crash');

  // 3. With Hoverboard active, hitting the solid bridge deck absorbs the crash cleanly and saves the run
  engine.startNewRun(true);
  for (const o of engine.obstacles) o.active = false;
  const bridge2 = engine.scenery.find((s) => s.active && s.kind === 'overpass_bridge')!;
  bridge2.z = 0.0;
  bridge2.hasHit = false;
  engine.triggerHoverboard();
  engine.playerY = 4.6;
  engine.isJumping = true;
  engine.playerVy = 0;
  engine.invincibilityTimer = 0;
  engine.update(0.016);
  assert.equal(shieldBreaks, 1, 'Hoverboard should absorb a solid bridge collision');
  assert.equal(engine.playPhase, 'running', 'Player should survive when Hoverboard absorbs bridge impact');
});

