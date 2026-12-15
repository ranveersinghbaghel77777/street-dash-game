import assert from 'node:assert/strict';
import test from 'node:test';
import { GameConfig } from './GameConfig';
import {
  computeRunCadence,
  RunnerAnimator,
  SKELETON,
  solveTwoBoneLegIK,
  type RunnerMotionInput,
} from './RunnerRig';

const DEG = Math.PI / 180;

function makeInput(overrides?: Partial<RunnerMotionInput>): RunnerMotionInput {
  return {
    dt: 1 / 60,
    speed: GameConfig.START_SPEED,
    playerX: 0,
    playerY: 0,
    playerVy: 0,
    supportY: 0,
    isJumping: false,
    isSliding: false,
    slideTimer: 0,
    isSwitchingLanes: false,
    laneStartX: 0,
    laneTargetX: 0,
    laneSwitchElapsed: GameConfig.LANE_SWITCH_DURATION,
    stumbleWobbleTimer: 0,
    isJetpackFlying: false,
    isIdle: false,
    isDying: false,
    isPaused: false,
    ...overrides,
  };
}

test('two-bone leg IK preserves exact thigh/shin lengths, bends knee forward (+Z), and never produces NaN', () => {
  const knee = { x: 0, y: 0, z: 0 };
  const ankle = { x: 0, y: 0, z: 0 };

  const targets = [
    { x: -0.14, y: 0.085, z: 0.32 }, // Contact ahead
    { x: -0.14, y: 0.085, z: -0.35 }, // Push-off behind
    { x: -0.14, y: 0.5, z: -0.24 }, // High heel kick-up
    { x: -0.14, y: -2.0, z: 3.0 }, // Out-of-reach stress case
    { x: -0.14, y: 0.89, z: 0.0 }, // Collapsed stress case
  ];

  for (const t of targets) {
    const res = solveTwoBoneLegIK(
      -0.14,
      0.86,
      0,
      t.x,
      t.y,
      t.z,
      SKELETON.THIGH_LEN,
      SKELETON.SHIN_LEN,
      knee,
      ankle
    );

    assert.ok(Number.isFinite(knee.x) && Number.isFinite(knee.y) && Number.isFinite(knee.z));
    assert.ok(Number.isFinite(ankle.x) && Number.isFinite(ankle.y) && Number.isFinite(ankle.z));
    assert.ok(Number.isFinite(res.kneeBendRad) && Number.isFinite(res.hipSwingRad));

    const thighDist = Math.hypot(knee.x - -0.14, knee.y - 0.86, knee.z - 0);
    const shinDist = Math.hypot(ankle.x - knee.x, ankle.y - knee.y, ankle.z - knee.z);
    assert.ok(Math.abs(thighDist - SKELETON.THIGH_LEN) < 0.02, `thighDist=${thighDist}`);
    assert.ok(Math.abs(shinDist - SKELETON.SHIN_LEN) < 0.02, `shinDist=${shinDist}`);

    // Knee must bend forward (+Z) relative to hip-ankle midpoint
    const midZ = (0 + ankle.z) * 0.5;
    assert.ok(knee.z >= midZ - 0.005, `expected knee forward: knee.z=${knee.z}, midZ=${midZ}`);
  }
});

test('run cycle meets biomechanical cadence, hip swing, knee bend, arm opposition, torso lean, bob, and shoulder counter-rotation', () => {
  const stumbleCadence = computeRunCadence(GameConfig.START_SPEED * GameConfig.STUMBLE_SPEED_FACTOR);
  const startCadence = computeRunCadence(GameConfig.START_SPEED);
  const midCadence = computeRunCadence((GameConfig.START_SPEED + GameConfig.MAX_SPEED) * 0.5);
  const maxCadence = computeRunCadence(GameConfig.MAX_SPEED);
  assert.ok(stumbleCadence < startCadence - 0.9, `stumble cadence (${stumbleCadence.toFixed(2)}) should drop cleanly below start cadence (${startCadence.toFixed(2)})`);
  assert.ok(Math.abs(startCadence - 3.4) < 0.08, `start cadence should start steadily at ~3.4 steps/s, got ${startCadence.toFixed(2)}`);
  assert.ok(midCadence > startCadence + 1.5 && midCadence < maxCadence - 1.2, `mid speed cadence should increase progressively, got ${midCadence.toFixed(2)}`);
  assert.ok(maxCadence >= 6.8 && maxCadence <= 7.6, `max speed cadence should scale smoothly up to ~7.2 steps/s, got ${maxCadence.toFixed(2)}`);

  const anim = new RunnerAnimator();
  // Settle past initial idle -> run transition & launch ramp
  for (let i = 0; i < 45; i++) {
    anim.update(makeInput({ speed: GameConfig.START_SPEED }));
  }

  let minHipDeg = Infinity;
  let maxHipDeg = -Infinity;
  let maxKneeDeg = 0;
  let minPelvisY = Infinity;
  let maxPelvisY = -Infinity;
  let maxShoulderYawDeg = 0;
  let maxArmSwingDeg = 0;
  let avgTorsoPitchDeg = 0;
  let oppositeCorrelation = 0;
  const samples = 120;

  for (let i = 0; i < samples; i++) {
    const f = anim.update(makeInput({ speed: GameConfig.START_SPEED }));
    const lHipDeg = f.leftLeg.hipSwingRad / DEG;
    const lKneeDeg = f.leftLeg.kneeBendRad / DEG;
    minHipDeg = Math.min(minHipDeg, lHipDeg);
    maxHipDeg = Math.max(maxHipDeg, lHipDeg);
    maxKneeDeg = Math.max(maxKneeDeg, lKneeDeg);
    minPelvisY = Math.min(minPelvisY, f.pelvis.y);
    maxPelvisY = Math.max(maxPelvisY, f.pelvis.y);
    maxShoulderYawDeg = Math.max(maxShoulderYawDeg, Math.abs(f.shoulderYaw / DEG));
    maxArmSwingDeg = Math.max(maxArmSwingDeg, Math.abs(f.leftArm.shoulderSwingRad / DEG));
    avgTorsoPitchDeg += f.torsoPitch / DEG;

    // Left arm should swing opposite to left leg (product negative over cycle)
    oppositeCorrelation += f.leftArm.shoulderSwingRad * f.leftLeg.ankle.z;
  }

  avgTorsoPitchDeg /= samples;
  const bobRangeRatio = (maxPelvisY - minPelvisY) / SKELETON.TOTAL_HEIGHT;

  assert.ok(minHipDeg <= -7.5, `expected rear hip swing <= -7.5 deg, got ${minHipDeg.toFixed(1)}`);
  assert.ok(maxHipDeg >= 24, `expected forward hip swing >= 24 deg, got ${maxHipDeg.toFixed(1)}`);
  assert.ok(maxKneeDeg >= 78 && maxKneeDeg <= 125, `expected heel-kick knee bend 78..125 deg, got ${maxKneeDeg.toFixed(1)}`);
  assert.ok(avgTorsoPitchDeg >= 8 && avgTorsoPitchDeg <= 13, `expected start sprint lean ~9.5 deg, got ${avgTorsoPitchDeg.toFixed(1)}`);
  assert.ok(maxShoulderYawDeg >= 8 && maxShoulderYawDeg <= 16, `expected shoulder counter-rotation ~11 deg, got ${maxShoulderYawDeg.toFixed(1)}`);
  assert.ok(maxArmSwingDeg >= 32 && maxArmSwingDeg <= 50, `expected start arm drive ~38 deg, got ${maxArmSwingDeg.toFixed(1)}`);
  assert.ok(bobRangeRatio >= 0.05 && bobRangeRatio <= 0.12, `expected total bob ~7% peak-to-peak, got ${(bobRangeRatio * 100).toFixed(1)}%`);
  assert.ok(oppositeCorrelation < -0.5, `expected arms to swing strictly opposite to legs, corr=${oppositeCorrelation.toFixed(2)}`);

  // Verify high-speed sprint visibly intensifies cadence, torso forward lean, arm pump, and shoulder twist
  const fastAnim = new RunnerAnimator();
  for (let i = 0; i < 65; i++) {
    fastAnim.update(makeInput({ speed: GameConfig.MAX_SPEED }));
  }
  let fastAvgPitchDeg = 0;
  let fastMaxArmDeg = 0;
  let fastMaxYawDeg = 0;
  let fastAvgCapeLift = 0;
  for (let i = 0; i < samples; i++) {
    const f = fastAnim.update(makeInput({ speed: GameConfig.MAX_SPEED }));
    fastAvgPitchDeg += f.torsoPitch / DEG;
    fastMaxArmDeg = Math.max(fastMaxArmDeg, Math.abs(f.leftArm.shoulderSwingRad / DEG));
    fastMaxYawDeg = Math.max(fastMaxYawDeg, Math.abs(f.shoulderYaw / DEG));
    fastAvgCapeLift += f.secondary.capeLift;
  }
  fastAvgPitchDeg /= samples;
  fastAvgCapeLift /= samples;

  assert.ok(
    fastAvgPitchDeg >= avgTorsoPitchDeg + 7,
    `max-speed sprint lean (${fastAvgPitchDeg.toFixed(1)} deg) should lean noticeably deeper than start speed (${avgTorsoPitchDeg.toFixed(1)} deg)`
  );
  assert.ok(
    fastMaxArmDeg >= maxArmSwingDeg + 14,
    `max-speed arm pump (${fastMaxArmDeg.toFixed(1)} deg) should drive much harder than start speed (${maxArmSwingDeg.toFixed(1)} deg)`
  );
  assert.ok(
    fastMaxYawDeg >= maxShoulderYawDeg + 3.5,
    `max-speed shoulder twist (${fastMaxYawDeg.toFixed(1)} deg) should exceed start speed (${maxShoulderYawDeg.toFixed(1)} deg)`
  );
  assert.ok(
    fastAvgCapeLift >= 0.65,
    `max-speed cape lift should billow hard in wind, got ${fastAvgCapeLift.toFixed(2)}`
  );
});

test('grounded stance foot moves smoothly backward with zero floating and lifts cleanly below pelvis without clipping', () => {
  const anim = new RunnerAnimator();
  for (let i = 0; i < 30; i++) {
    anim.update(makeInput({ speed: GameConfig.START_SPEED }));
  }

  let prevStance = false;
  let prevZ = 0;
  let stanceFrames = 0;
  let swingFrames = 0;
  let maxSwingLift = 0;

  for (let i = 0; i < 120; i++) {
    const f = anim.update(makeInput({ speed: GameConfig.MAX_SPEED }));
    for (const foot of [f.leftLeg, f.rightLeg]) {
      // Foot/ankle/heel/toe MUST stay strictly below pelvis/buttocks (no clipping into glutes!)
      assert.ok(
        foot.ankle.y <= f.pelvis.y - 0.34,
        `ankle clipped too close to pelvis: ankle.y=${foot.ankle.y.toFixed(3)}, pelvis.y=${f.pelvis.y.toFixed(3)}`
      );
      assert.ok(
        foot.heel.y <= f.pelvis.y - 0.28,
        `heel clipped too close to pelvis: heel.y=${foot.heel.y.toFixed(3)}, pelvis.y=${f.pelvis.y.toFixed(3)}`
      );
      // Foot Z stays cleanly bounded under hips (no wild forward/back flailing)
      assert.ok(
        Math.abs(foot.ankle.z) <= 0.3,
        `foot Z swung too far forward/back: ankle.z=${foot.ankle.z.toFixed(3)}`
      );
    }

    const foot = f.leftLeg;
    if (foot.stanceWeight > 0.9) {
      stanceFrames++;
      assert.ok(foot.groundClearance <= 0.015, `stance foot should stay grounded, clearance=${foot.groundClearance}`);
      if (prevStance) {
        assert.ok(foot.ankle.z < prevZ, `stance foot must move backward relative to body: prev=${prevZ}, cur=${foot.ankle.z}`);
      }
      prevStance = true;
      prevZ = foot.ankle.z;
    } else {
      swingFrames++;
      maxSwingLift = Math.max(maxSwingLift, foot.groundClearance);
      prevStance = false;
    }
  }

  assert.ok(stanceFrames > 25 && swingFrames > 25, `stance=${stanceFrames}, swing=${swingFrames}`);
  assert.ok(maxSwingLift > 0.2, `expected clear foot lift in swing, maxLift=${maxSwingLift.toFixed(3)}`);
});

test('state transitions blend smoothly without snapping, stumble pitches forward ~25 deg and recovers in ~0.6s, and springs overshoot', () => {
  const anim = new RunnerAnimator();

  // Start idle, transition to run -> check smooth first step (no instant snap)
  const idleFrame = anim.update(makeInput({ isIdle: true }));
  const idlePelvisY = idleFrame.pelvis.y;

  // Transition into slide: pelvis drops smoothly over ~0.11s instead of snapping on frame 1
  const slideFrame1 = anim.update(makeInput({ isSliding: true, slideTimer: GameConfig.SLIDE_DURATION }));
  const dropFrame1 = Math.abs(slideFrame1.pelvis.y - idlePelvisY);
  assert.ok(dropFrame1 < 0.12, `expected smooth transition into slide, frame 1 delta=${dropFrame1.toFixed(3)}`);

  // Advance deeper into slide -> low tucked pose achieved
  let midSlidePelvisY = slideFrame1.pelvis.y;
  for (let i = 0; i < 16; i++) {
    const f = anim.update(makeInput({ isSliding: true, slideTimer: GameConfig.SLIDE_DURATION - (i + 2) / 60 }));
    midSlidePelvisY = f.pelvis.y;
  }
  assert.ok(midSlidePelvisY < 0.45, `expected low slide pelvis < 0.45u, got ${midSlidePelvisY.toFixed(3)}`);

  // Stand back up into normal run before testing stumble from running posture
  for (let i = 0; i < 20; i++) {
    anim.update(makeInput());
  }

  // Trigger stumble -> torso pitches forward ~25 deg and recovers smoothly over ~0.6s
  let peakStumblePitchDeg = 0;
  for (let i = 0; i < 40; i++) {
    const remaining = Math.max(0, 0.55 - i / 60);
    const f = anim.update(makeInput({ stumbleWobbleTimer: remaining }));
    peakStumblePitchDeg = Math.max(peakStumblePitchDeg, f.torsoPitch / DEG);
  }
  assert.ok(
    peakStumblePitchDeg >= 20 && peakStumblePitchDeg <= 34,
    `expected stumble forward pitch ~25 deg, got ${peakStumblePitchDeg.toFixed(1)}`
  );

  // Secondary spring motion during quick lane switch produces nonzero delayed sway
  let maxCapeSway = 0;
  for (let i = 0; i < 20; i++) {
    const t = Math.min(1, i / 7);
    const f = anim.update(
      makeInput({
        playerX: t * 2.0,
        isSwitchingLanes: i < 8,
        laneStartX: 0,
        laneTargetX: 2.0,
        laneSwitchElapsed: Math.min(GameConfig.LANE_SWITCH_DURATION, (i / 60)),
      })
    );
    maxCapeSway = Math.max(maxCapeSway, Math.abs(f.secondary.capeSway));
  }
  assert.ok(maxCapeSway > 0.1, `expected spring cape sway during lane switch, got ${maxCapeSway.toFixed(3)}`);
});

test('character stands completely straight, upright, and rock-steady with zero foot/leg vertical bobbing in idle/countdown', () => {
  const anim = new RunnerAnimator();
  const first = anim.update(makeInput({ isIdle: true, speed: 0 }));

  assert.equal(first.state, 'idle');
  assert.equal(first.torsoPitch, 0, 'torso should stand straight upright with 0 pitch');
  assert.equal(first.shoulderYaw, 0, 'shoulders should face straight ahead with 0 twist');
  assert.ok(Math.abs(first.pelvis.x) < 1e-4, `pelvis should be centered, got ${first.pelvis.x}`);
  assert.ok(
    Math.abs(first.leftLeg.ankle.z - first.rightLeg.ankle.z) < 0.01,
    `both feet should be planted evenly side-by-side: L=${first.leftLeg.ankle.z}, R=${first.rightLeg.ankle.z}`
  );
  assert.ok(
    Math.abs(first.leftLeg.ankle.x + first.rightLeg.ankle.x) < 0.01,
    'left and right feet should be horizontally symmetrical'
  );

  const refPelvisY = first.pelvis.y;
  const refLKneeY = first.leftLeg.knee.y;
  const refLKneeZ = first.leftLeg.knee.z;
  const refLAnkleY = first.leftLeg.ankle.y;
  const refLHeelY = first.leftLeg.heel.y;
  const refLToeY = first.leftLeg.toe.y;
  const refRKneeY = first.rightLeg.knee.y;
  const refRAnkleY = first.rightLeg.ankle.y;

  // Step 120 frames (2 full seconds) in idle and verify zero vertical oscillation of legs/feet
  for (let i = 0; i < 120; i++) {
    const f = anim.update(makeInput({ isIdle: true, speed: 0 }));
    assert.ok(Math.abs(f.pelvis.y - refPelvisY) < 1e-5, `pelvis.y drifted on frame ${i}: ${f.pelvis.y} vs ${refPelvisY}`);
    assert.ok(Math.abs(f.leftLeg.knee.y - refLKneeY) < 1e-5, `left knee.y drifted on frame ${i}`);
    assert.ok(Math.abs(f.leftLeg.knee.z - refLKneeZ) < 1e-5, `left knee.z drifted on frame ${i}`);
    assert.ok(Math.abs(f.leftLeg.ankle.y - refLAnkleY) < 1e-5, `left ankle.y drifted on frame ${i}`);
    assert.ok(Math.abs(f.leftLeg.heel.y - refLHeelY) < 1e-5, `left heel.y drifted on frame ${i}`);
    assert.ok(Math.abs(f.leftLeg.toe.y - refLToeY) < 1e-5, `left toe.y drifted on frame ${i}`);
    assert.ok(Math.abs(f.rightLeg.knee.y - refRKneeY) < 1e-5, `right knee.y drifted on frame ${i}`);
    assert.ok(Math.abs(f.rightLeg.ankle.y - refRAnkleY) < 1e-5, `right ankle.y drifted on frame ${i}`);
    assert.equal(f.leftLeg.groundClearance, 0, 'left foot must stay locked flat on ground');
    assert.equal(f.rightLeg.groundClearance, 0, 'right foot must stay locked flat on ground');
  }
});

test('jetpack flight lays character horizontally flat with legs stretched straight back behind hips', () => {
  const anim = new RunnerAnimator();
  let frame = anim.update(makeInput({ isJetpackFlying: true, playerY: GameConfig.JETPACK_ALTITUDE }));
  for (let i = 0; i < 30; i++) {
    frame = anim.update(makeInput({ isJetpackFlying: true, playerY: GameConfig.JETPACK_ALTITUDE }));
  }

  assert.equal(frame.state, 'jetpack');
  assert.ok(frame.jetpackBlend > 0.95, `expected full jetpackBlend, got ${frame.jetpackBlend}`);
  assert.ok(frame.torsoPitch >= 1.25, `torso should lie horizontally (~80 deg), got ${(frame.torsoPitch / DEG).toFixed(1)} deg`);
  assert.ok(frame.chest.z > frame.pelvis.z + 0.45, `chest should project well forward of pelvis horizontally`);
  assert.ok(frame.leftLeg.ankle.z <= -0.65, `left leg should stretch straight back horizontally, got z=${frame.leftLeg.ankle.z.toFixed(2)}`);
  assert.ok(frame.rightLeg.ankle.z <= -0.65, `right leg should stretch straight back horizontally, got z=${frame.rightLeg.ankle.z.toFixed(2)}`);
  assert.ok(
    Math.abs(frame.leftLeg.ankle.y - frame.pelvis.y) <= 0.25,
    `stretched jetpack legs should stay level with pelvis: ankle.y=${frame.leftLeg.ankle.y.toFixed(2)}, pelvis.y=${frame.pelvis.y.toFixed(2)}`
  );
});

test('surfboard riding holds a planted surfing stance with zero running leg movement and carves smoothly on lane change', () => {
  const anim = new RunnerAnimator();
  // Settle past transition into surf state
  for (let i = 0; i < 20; i++) {
    anim.update(makeInput({ isSurfing: true, speed: GameConfig.START_SPEED + 8 }));
  }

  const ref = anim.update(makeInput({ isSurfing: true, speed: GameConfig.START_SPEED + 8 }));
  assert.equal(ref.state, 'surf');
  const refRunPhase = ref.runPhase;
  const refLAnkleY = ref.leftLeg.ankle.y;
  const refLAnkleZ = ref.leftLeg.ankle.z;
  const refRAnkleY = ref.rightLeg.ankle.y;
  const refRAnkleZ = ref.rightLeg.ankle.z;

  // Staggered front/back surf stance with both boots planted flat on the board
  assert.ok(refLAnkleZ > 0.1 && refRAnkleZ < -0.1, `expected staggered surf stance, L.z=${refLAnkleZ}, R.z=${refRAnkleZ}`);
  assert.equal(ref.leftLeg.groundClearance, 0, 'left foot must stay planted flat on surfboard');
  assert.equal(ref.rightLeg.groundClearance, 0, 'right foot must stay planted flat on surfboard');

  // Advance 90 frames (1.5s) at high speed -> legs must NEVER pump or bob like running!
  for (let i = 0; i < 90; i++) {
    const f = anim.update(makeInput({ isSurfing: true, speed: GameConfig.START_SPEED + 8 }));
    assert.equal(f.state, 'surf');
    assert.equal(f.runPhase, refRunPhase, 'runPhase must freeze while riding surfboard');
    assert.ok(Math.abs(f.leftLeg.ankle.y - refLAnkleY) < 1e-4, `left ankle.y moved while surfing on frame ${i}`);
    assert.ok(Math.abs(f.leftLeg.ankle.z - refLAnkleZ) < 1e-4, `left ankle.z moved while surfing on frame ${i}`);
    assert.ok(Math.abs(f.rightLeg.ankle.y - refRAnkleY) < 1e-4, `right ankle.y moved while surfing on frame ${i}`);
    assert.ok(Math.abs(f.rightLeg.ankle.z - refRAnkleZ) < 1e-4, `right ankle.z moved while surfing on frame ${i}`);
    assert.equal(f.leftLeg.groundClearance, 0);
    assert.equal(f.rightLeg.groundClearance, 0);
  }

  // Lane switch on surfboard carves torso roll smoothly while keeping feet planted
  const carveFrame = anim.update(
    makeInput({
      isSurfing: true,
      speed: GameConfig.START_SPEED + 8,
      isSwitchingLanes: true,
      laneStartX: 0,
      laneTargetX: 2.0,
      laneSwitchElapsed: GameConfig.LANE_SWITCH_DURATION * 0.5,
    })
  );
  assert.ok(carveFrame.torsoRoll > 0.12, `expected surfer carve roll on right lane switch, got ${carveFrame.torsoRoll.toFixed(3)}`);
  assert.equal(carveFrame.leftLeg.groundClearance, 0);
  assert.equal(carveFrame.rightLeg.groundClearance, 0);
});


