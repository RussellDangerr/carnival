// ─── Player: Poko on a unicycle — bidirectional auto-runner ───
// Poko is ALWAYS moving; the player only steers (swipe) and jumps (tap).
// Reversing direction is a weighty, momentum-based turnaround whose braking
// lunge ("the wheel kicks out the old way") doubles as the attack.

// Move `cur` toward `target` by at most `maxDelta` (frame-rate independent).
function approach(cur, target, maxDelta) {
  if (cur < target) return Math.min(cur + maxDelta, target);
  if (cur > target) return Math.max(cur - maxDelta, target);
  return cur;
}

// Axis-aligned bounding-box overlap test.
function aabb(a, b) {
  return a.x + a.w > b.x && a.x < b.x + b.w && a.y + a.h > b.y && a.y < b.y + b.h;
}

const Player = {
  // ── Hitbox (collision) ──
  x: 100, y: 300,
  w: 14, h: 28,

  // ── Sprite rendering (visual, larger than hitbox) ──
  spriteW: 32, spriteH: 32,
  spriteOffsetX: -9,   // from hitbox left to sprite left
  spriteOffsetY: -4,   // from hitbox top to sprite top

  // ── Velocity ──
  vx: 0, vy: 0,

  // ── Unicycle momentum (auto-runner) ──
  runSpeed: 400,            // cruise top speed (speed = 1)
  startRampTime: 1.5,       // level start: ramp 0 -> full over this many seconds
  accelRate: 1400,          // px/s^2 — chase target during the start ramp
  cruiseAccel: 420,         // px/s^2 — DELIBERATE eased build to top speed in cruise (~1.2s)
  reverseDecel: 2400,       // px/s^2 — braking old momentum during a turnaround
  reverseAccel: 1600,       // px/s^2 — re-earning speed after a turn (only the 'old' turn, or a spray's cost)
  turnMode: new URLSearchParams(location.search).get('turn') || 'sling',    // 'sling' | 'old'
  sprayMode: new URLSearchParams(location.search).get('spray') || 'free',   // 'free' | 'kick' | 'cost'
  pauseAtZeroTime: 0.03,    // brief commit beat at the bottom of a reversal (tightened)
  zeroEpsilon: 12,          // |vx| under this counts as "stopped"
  treadmillCap: 200,        // 0.5 * runSpeed — speed cap while on a treadmill
  treadmillDamp: 3000,      // px/s^2 — damp toward the cap (non-directional)
  boostSpeed: 680,          // px/s — a boost belt drives Poko up to this (1.7x cruise)
  boostAccel: 1600,         // px/s^2 — how hard the belt pushes (cruise → boost in ~0.18s)
  respawnRampTime: 0.4,     // s — standstill → cruise after a respawn (startRampTime is the level start)
  deckGrip: 1200,           // px/s^2 — how fast Poko's carry matches a moving surface (deck → full carry in ~0.13s)
  duckBounce: 260,          // px/s — a rubber duck squeaks Poko back up (a press as he lands adds rampJumpPop: 540)
  trampReturn: 0.9,         // a trampoline gives back this much of the height he fell (enough to make the ledge he missed)
  trampPump: 1.25,          // ...and this much if he presses as he lands: he can pump higher than he started
  brakeWindow: 0.18,        // max lifetime of the wheel-throw attack hitbox

  // ── Spin-out attack (tap your CURRENT direction with momentum) ──
  attackThreshold: 0.5,     // momentum (0..1) needed to spin out an attack
  spinAttackCost: 0.45,     // fraction of speed spent on a spin-out ('cost' spray only)
  spinAttackKick: 120,      // px/s added by a spin-out ('kick' spray only)
  slamSpeed: 420,           // px/s — pressing down in the air starts the drop at least this fast
  spinAttackWindow: 0.16,   // hitbox lifetime
  spinAttackCooldown: 0.22, // min seconds between spin-outs

  maxFallSpeed: 720,

  // ── Jump tuning (fixed-height tap jump) ──
  jumpForce: -480,
  jumpSpeedBonus: 380,       // px/s extra upward launch per jumpBonusSpan of overspeed — no ceiling
  jumpBonusSpan: 320,        // px/s over cruise that earns one full jumpSpeedBonus (720 → −860)
  rampJumpPop: 280,          // px/s a press adds on top of a ramp's own upward launch
  lipLoadSlope: 0.2,         // on a slope and not descending steeper than this (≈11°), a press loads until the lip
  lipGrace: 0.15,            // s after flying off a launcher's lip that a press still adds the pop
  gravityUp: 1300,           // gravity while rising (lighter, floaty arc)
  gravityDown: 2100,         // gravity while falling (1.6x — snappy descent)

  // ── Slopes / overspeed (the downhill bomb that powers the big jump) ──
  slopeGravity: 600,        // px/s^2 — height→speed on slopes: dropping h px gives vx² += 2·g·h
  overspeedDecay: 500,      // px/s^2 — decay back to runSpeed on flat ground (kept in the air)
  speedLimit: 1500,         // px/s — tunnelling guard only (<13px/frame for a 14px body); no ramp gets near it

  // ── Coyote time / jump buffer ──
  coyoteTime: 0.1,       // 12 frames at 120Hz (0.06 left ~1.3 tiles of grace at belt speed)
  coyoteTimer: 0,

  // ── Corner correction ──
  cornerCorrectionMax: 5, // pixels — nudge up to 5px to clear corners

  // ── Ledge assist ──
  ledgeAssist: 2,         // extra pixels for ground check width

  // ── Wall-slide / wall-jump ──
  // Poko clings to a wall he's steering into while airborne, slides down at a
  // capped speed, and can wall-jump up-and-away. The jump FLIPS travelDir away
  // from the wall, so ricocheting between two close walls climbs a shaft.
  wallSlideSpeed: 120,     // px/s — max descent while clinging (lower = stickier)
  wallJumpForceY: -440,    // px/s — launch height (just under the -480 ground jump)
  wallJumpPushX: 300,      // px/s — sideways kick away from the wall
  wallStickTime: 0.08,     // s — "wall-coyote": grace to still wall-jump after leaving
  wallJumpLockTime: 0.12,  // s — ignore steering back into the wall after a wall-jump
  revClimbSpeed: 280,      // px/s — upward pop when you slam a wall with speed (augments slide)
  revClimbThreshold: 0.4,  // momentum (0..1) needed to rev-climb; below this you just slide

  // ── Collision: don't treat flat-floor seams as walls ──
  // X-collision only blocks if a tile rises into the body by more than this.
  // Must be > max per-frame fall penetration (maxFallSpeed/120 = 6px) and < a
  // real step, so flat ground never snags momentum but real walls still stop us.
  stepTolerance: 8,

  slopeSnap: 8,           // px — stick distance to a slope surface. The tangent velocity
                          // already tracks the surface; this only covers curvature.

  // ── Unicycle visual (roll + momentum sway) ──
  wheelRadius: 8,
  cruiseLean: 0.10,       // rad — gentle lean into travel at full speed (~6°)
  brakeLean: 0.14,        // rad — extra back-sway during a reversal (~8°)
  leanRate: 10,           // lean smoothing rate (squash uses 14; lean trails a touch)

  // ── State ──
  grounded: false,
  wasGrounded: false,     // grounded on the previous frame (landing detection)
  wallDir: 0,             // internal collision state (set in resolveCollisions)
  onSlope: false,         // grounded on a slope this frame (set in resolveSlopes)
  surfaceSlope: 0,        // dy/dx of the surface under the feet (+ = downhill to the right; 45° = ±1)
  ramp: null,             // the curved ramp under the feet, if that's what he's riding
  groundY: 0,             // y when last grounded (a slope landing pays out the height lost since)
  facing: 1,              // FIXED visual facing — Poko always faces the same way

  // ── Unicycle run state ──
  travelDir: 1,           // committed direction of travel, never 0
  desiredDir: 1,          // last steer intent
  runState: 'ramp',       // 'ramp' | 'cruise' | 'brake'
  rampT: 0,               // 0..1 start-ramp progress
  rampTime: 1.5,          // seconds this start-ramp takes (level start vs respawn)
  brakeTimer: 0,          // counts down the wheel-throw window during a brake
  pausedAtZero: 0,        // commit-beat accumulator at the bottom of a reversal
  attackDir: 0,           // wheel-throw direction (= old travelDir); 0 = inactive
  turnRecover: false,     // just turned: re-earn speed at reverseAccel until back at cruise
  slingSpeed: 0,          // speed the brake stored, paid back the new way (a slingshot turn)
  parked: false,          // pressed down: the wheel holds still until the next steer (a moving deck still carries him)
  slamming: false,        // pressed down in the air, not landed yet
  slamHeld: 0,            // speed the wheel had when a slam started: a slope landing gives it back
  swinging: null,         // the Trapeze he's hanging from
  flung: false,           // being thrown back up the tower: the Strongman flies him
  lipLoaded: false,      // a jump pressed on a kicker, waiting to fire at the lip
  lipGraceTimer: 0,       // counts down after flying off a launcher's lip (a late press still pops)

  // ── Wall-slide / wall-jump state ──
  wallSliding: false,     // currently clinging to a wall this frame
  wallStickTimer: 0,      // wall-coyote countdown (can still wall-jump > 0)
  wallJumpLockTimer: 0,   // steer-back lockout after a wall-jump
  wallContactDir: 0,      // sign of the wall we're touching (+1 wall on right)

  // ── Spin-out attack state ──
  spinAttackTimer: 0,     // forward attack hitbox countdown
  spinAttackDir: 0,       // direction of the active spin-out (0 = inactive)
  _spinCooldown: 0,       // throttles repeat spin-outs

  // ── Animation state ──
  squash: 1,
  squashTarget: 1,
  trail: [],
  animState: 'idle',
  animTimer: 0,
  animFrame: 0,

  // ── Unicycle sway / roll (visual only) ──
  wheelAngle: 0,
  lean: 0,
  leanTarget: 0,

  // Animation definitions: { frames: [indices], duration: ms per frame, loop: bool, next: state }
  anims: {
    idle:      { frames: [0], duration: 0.15, loop: true },
    run:       { frames: [1, 2, 3, 4, 5, 6], duration: 0.07, loop: true },
    jump:      { frames: [7, 8], duration: 0.08, loop: false, next: 'fall' },
    fall:      { frames: [9], duration: 0.1, loop: true },
    land:      { frames: [11, 0], duration: 0.04, loop: false, next: 'idle' },
    death:     { frames: [13], duration: 0.1, loop: true },
  },

  // ── Sprite sheet (null = use rect fallback) ──
  spriteSheet: null,
  spriteColumns: 8,  // columns in spritesheet grid

  // ── Death & respawn ──
  dead: false,
  deathTimer: 0,
  deathDuration: 0.6,       // seconds before respawn
  respawning: false,
  respawnTimer: 0,
  respawnDuration: 0.3,     // brief invuln flash after respawn
  deathCount: 0,
  checkpointX: 0,
  checkpointY: 0,
  finished: false,          // reached the goal: coasting to a stop, input ignored
  hauling: false,           // holding the Strongman's hammer: too heavy to steer or stop, he can only jump
  haulStop: Infinity,       // holding the hammer: the striker's pole stops him here, at any height
  trampDrop: 0,             // height of the fall a trampoline just answered (this frame only): a press pumps it
  airTop: 0,                // highest point (min y) since last on the ground: a landing's drop height is y − airTop
  hidden: false,            // swallowed by the tent (Big Drop finale): not drawn or updated

  // ── Hazard hitbox (smaller than platform hitbox for forgiving near-misses) ──
  hazardShrink: 3,          // pixels inset on each side

  // ── Material state ──
  groundMaterial: 'solid',   // material of tile player is standing on

  // ── Moving ground (the Carousel deck and its horses) ──
  // vx is the wheel's speed over whatever it rolls on; carry is how fast that
  // surface is moving, so Poko's real speed is vx + carry. The drive, the
  // momentum gauge and the attacks all keep working on vx alone. Carry grips
  // toward the surface's speed while grounded and is kept in the air, so a
  // jump off the deck flies at deck speed too.
  carry: 0,
  surfaceSpeed: 0,           // speed of the surface under the feet (set in resolveCollisions)

  // ── Particle timers ──
  _dustTimer: 0,
  _sparkTimer: 0,
  _iceTimer: 0,
  _wallDustTimer: 0,

  // Momentum (0..1): your current speed fraction. Built by cruising along the
  // eased curve, spent by attacks and wall rev-climbs. Read by the speedometer,
  // the spin-out attack threshold, and the wall climb.
  get momentum() {
    return Math.min(1, Math.abs(this.vx) / this.runSpeed);
  },

  // Overspeed (0..1+): speed banked ABOVE the normal cap by bombing a downhill.
  // Separate from `momentum` (which stays clamped 0..1 for the HUD + attack
  // threshold) — only the speed-jump reads this.
  get overspeed() {
    return Math.max(0, (Math.abs(this.vx) - this.runSpeed) / this.runSpeed);
  },

  spawn(x, y, rampTime) {
    this.x = x;
    this.y = y;
    this.rampTime = rampTime || this.startRampTime;
    this.vx = 0;
    this.vy = 0;
    this.carry = 0;
    this.surfaceSpeed = 0;
    this.grounded = false;
    this.wasGrounded = false;
    this.coyoteTimer = 0;
    // Restart the unicycle: slowly ramp forward (right) from a standstill.
    // Reset the sticky steer too, or dying mid-leftward-turn respawns you
    // immediately braking back to the left.
    this.travelDir = 1;
    this.desiredDir = 1;
    Input.runDir = 1;
    this.runState = 'ramp';
    this.rampT = 0;
    this.brakeTimer = 0;
    this.pausedAtZero = 0;
    this.attackDir = 0;
    this.turnRecover = false;
    this.wallSliding = false;
    this.wallStickTimer = 0;
    this.wallJumpLockTimer = 0;
    this.wallContactDir = 0;
    this.wallDir = 0;          // else a wall touched before the respawn reads as a cling on frame 1
    this.lipLoaded = false;
    this.lipGraceTimer = 0;
    this.onSlope = false;
    this.surfaceSlope = 0;
    this.ramp = null;
    this.groundY = y;
    this.spinAttackTimer = 0;
    this.spinAttackDir = 0;
    this._spinCooldown = 0;
    this.facing = 1;
    this.wheelAngle = 0;
    this.lean = 0;
    this.leanTarget = 0;
    this.dead = false;
    this.finished = false;
    this.hauling = false;
    this.haulStop = Infinity;
    this.parked = false;
    this.slamming = false;
    this.slamHeld = 0;
    this.swinging = null;
    this.flung = false;
    this.airTop = y;
    this.hidden = false;
    this.deathTimer = 0;
    this.respawning = true;
    this.respawnTimer = this.respawnDuration;
    this.setAnim('fall');
  },

  die() {
    if (this.dead || this.respawning) return;
    this.dead = true;
    this.deathTimer = this.deathDuration;
    this.deathCount++;
    this.vx = 0;
    this.vy = 0;
    this.setAnim('death');
    Camera.shake(6);
    Engine.flash('red', 0.3);
    Audio.die();
    // Death burst particles
    Particles.burst(
      this.x + this.w / 2, this.y + this.h / 2,
      20, 250, Tokens.rgba(Tokens.color.danger, 0.8), 0.4
    );
    Particles.burst(
      this.x + this.w / 2, this.y + this.h / 2,
      10, 150, Tokens.rgba(Tokens.color.white, 0.6), 0.3
    );
    // Hitstop: freeze the game for a few frames
    Engine.hitstop(0.05);
  },

  respawn() {
    this.spawn(this.checkpointX, this.checkpointY, this.respawnRampTime);   // back up to speed quickly
  },

  // Called by Game on touching the goal. hide = swallowed by the tent.
  finish(hide) {
    this.finished = true;
    this.hidden = !!hide;
    this.attackDir = 0;
    this.spinAttackTimer = 0;
    if (this.hidden) this.trail.length = 0;
  },

  // Post-goal physics: no input, no hazards — brake to a stop under gravity.
  _coast(dt) {
    this.vx = approach(this.vx, 0, this.reverseDecel * dt);
    const grav = this.vy < 0 ? this.gravityUp : this.gravityDown;
    this.vy = Math.min(this.vy + grav * dt, this.maxFallSpeed);
    this.carry = approach(this.carry, 0, this.deckGrip * dt);
    this.x += (this.vx + this.carry) * dt;
    this.y += this.vy * dt;
    this.resolveCollisions();
    this.wheelAngle += (this.vx / this.wheelRadius) * dt;
    this.lean += (0 - this.lean) * this.leanRate * dt;
    this.squash += (1 - this.squash) * 14 * dt;
    for (let i = this.trail.length - 1; i >= 0; i--) {
      this.trail[i].alpha -= dt * 2;
      if (this.trail[i].alpha <= 0) this.trail.splice(i, 1);
    }
    this.updateAnim(dt);
  },

  // Hanging from a trapeze: he goes where the bar goes until he lets go.
  _swing(dt) {
    const bar = this.swinging;
    this.x = bar.riderX - this.w / 2;
    this.y = bar.riderY - 4;
    this.grounded = false;
    this.wasGrounded = false;
    this.lean = -bar.angle;
    this.wheelAngle += bar.spin * 2 * dt;
    this.squash += (1 - this.squash) * 14 * dt;
    this.setAnim('fall');
    if (Input.downPressed()) { bar.letGo(); this._stopDead(); }
    else if (Input.jumpBuffered()) bar.throwPlayer();
    else bar.push(Input.steerHeld(), dt);
  },

  // Holding the hammer: too heavy to steer or stop, so he rolls on for the edge
  // and all he can do is jump. The striker's pole stops him at any height, so
  // whatever he does he comes down on the plate. The Strongman grades his peak.
  _haul(dt) {
    this.wasGrounded = this.grounded;
    this.carry = 0;
    if (this.grounded && !this.parked) this.vx = approach(this.vx, this.travelDir * this.runSpeed, this.accelRate * dt);
    if (this.grounded) { this.coyoteTimer = this.coyoteTime; this.airTop = this.y; }
    else this.coyoteTimer -= dt;
    if (Input.jumpBuffered() && !this.parked && (this.grounded || this.coyoteTimer > 0)) this._doGroundJump();
    const grav = this.vy < 0 ? this.gravityUp : this.gravityDown;
    this.vy = Math.min(this.vy + grav * dt, this.maxFallSpeed);
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    if (this.x + this.w > this.haulStop) { this.x = this.haulStop - this.w; this.vx = 0; }
    this.resolveCollisions();
    if (!this.grounded) this.airTop = Math.min(this.airTop, this.y);
    this.lean += (0 - this.lean) * this.leanRate * dt;
    this.squash += (this.squashTarget - this.squash) * 14 * dt;
    this.squashTarget = 1;
    this.setAnim(this.grounded ? 'run' : this.vy < 0 ? 'jump' : 'fall');
    this.updateAnim(dt);
  },

  setCheckpoint(x, y) {
    this.checkpointX = x;
    this.checkpointY = y;
  },

  setAnim(state) {
    if (this.animState === state) return;
    this.animState = state;
    this.animTimer = 0;
    this.animFrame = 0;
  },

  updateAnim(dt) {
    const anim = this.anims[this.animState];
    if (!anim) return;

    this.animTimer += dt;
    if (this.animTimer >= anim.duration) {
      this.animTimer -= anim.duration;
      this.animFrame++;
      if (this.animFrame >= anim.frames.length) {
        if (anim.loop) {
          this.animFrame = 0;
        } else {
          this.animFrame = anim.frames.length - 1;
          if (anim.next) this.setAnim(anim.next);
        }
      }
    }
  },

  update(dt) {
    // ── Death state: frozen, waiting to respawn ──
    if (this.dead) {
      this.deathTimer -= dt;
      if (this.deathTimer <= 0) {
        this.respawn();
      }
      this.updateAnim(dt);
      return;
    }

    // ── Finished: the goal was reached ──
    if (this.finished) {
      if (!this.hidden) this._coast(dt);
      return;
    }

    if (this.flung) {
      this.wheelAngle += 30 * dt;
      this.setAnim('jump');
      return;
    }

    // ── Hanging from a trapeze ──
    if (this.swinging) {
      this._swing(dt);
      return;
    }

    // ── Hauling the hammer: the Strongman entity grabs and releases ──
    if (this.hauling) {
      this._haul(dt);
      return;
    }

    // ── Respawn invulnerability tick-down ──
    if (this.respawning) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        this.respawning = false;
      }
    }

    // ── Down: stop dead (the next steer rolls him on) ──
    if (this.slamming && this.grounded) this._slamLanded();
    const onBelt = this.grounded && (this.groundMaterial === 'treadmill' || this.groundMaterial === 'boost');
    if (onBelt && this.parked) this._rollOn(this.travelDir);    // a belt won't let him stand on it
    if (Input.downPressed()) {
      if (this.grounded && this.onSlope) this._tuckDownhill();
      else if (!onBelt) this._stopDead();
    } else if (this.parked) {
      const steer = Input.swipeEdge() ||
        (Input.pressed('ArrowRight') || Input.pressed('KeyD') ? 1 : Input.pressed('ArrowLeft') || Input.pressed('KeyA') ? -1 : 0);
      if (steer) this._rollOn(steer);
    }

    // ── Steer intent (sticky) + jump (tap / keyboard) ──
    const wantDir = Input.runDir;
    const jumpBuffered = Input.jumpBuffered();

    // Reversal: a steer against committed travel starts a weighty turnaround.
    // The wheel "kicks" out in the OLD direction (attackDir) as a braking
    // lunge — and that lunge is the attack hitbox (see getAttackRect).
    if (!this.parked && wantDir !== 0 && wantDir !== this.travelDir && this.runState !== 'brake' && this.wallJumpLockTimer <= 0 &&
        !(this.wallSliding && wantDir === -this.wallContactDir)) {   // steering off a wall = wall-jump, not a brake
      this.runState = 'brake';
      this.brakeTimer = this.brakeWindow;
      this.pausedAtZero = 0;
      this.slingSpeed = Math.max(Math.abs(this.vx), this.runSpeed);   // never comes out under cruise
      this.attackDir = this.travelDir;     // old direction = lunge / attack dir
      this.squash = 1.25;
      Audio.bounce();
      this._spawnBrakeDust();
      this._carnivalSpray(this.attackDir);   // multicolour spray = the visible attack
    }
    if (wantDir !== 0) this.desiredDir = wantDir;

    // ── Unicycle momentum driver (replaces free-move accel/friction) ──
    const onTreadmill = this.grounded && this.groundMaterial === 'treadmill';
    const onBoost = this.grounded && this.groundMaterial === 'boost';

    if (this.parked) {
      this.vx = 0;
    } else if (this.runState === 'ramp') {
      // Level start (slow, a beat to settle in) or respawn (quick): ease from a
      // standstill up to full speed.
      this.rampT = Math.min(1, this.rampT + dt / this.rampTime);
      const target = this.travelDir * this.runSpeed * this.rampT;
      this.vx = approach(this.vx, target, this.accelRate * dt);
      if (this.rampT >= 1) this.runState = 'cruise';
    } else if (this.runState === 'brake') {
      this.brakeTimer -= dt;
      const movingOldWay = Math.sign(this.vx) === this.travelDir && Math.abs(this.vx) > this.zeroEpsilon;
      if (movingOldWay) {
        // Phase A: brake the old momentum toward zero (the wheel kicks forward).
        this.vx = approach(this.vx, 0, this.reverseDecel * dt);
      } else {
        // Phase B: a brief commit beat at the bottom, then flip to the new way.
        this.vx = approach(this.vx, 0, this.reverseDecel * dt);
        this.pausedAtZero += dt;
        if (this.pausedAtZero >= this.pauseAtZeroTime) {
          this.travelDir = this.desiredDir;
          this.attackDir = 0;
          this.runState = 'cruise';
          if (this.turnMode === 'sling') {
            // The brake wound the speed up; let it go the new way. Turning is the
            // core move, so it costs its ~0.2s and no speed at all.
            this.vx = this.travelDir * this.slingSpeed;
            this.squash = 1.3;
          } else {
            this.turnRecover = true;
          }
        }
      }
    } else {
      // Cruise: build toward top speed along a DELIBERATE eased curve — speed is
      // something you spin up and feel, not instant. Attacks and wall rev-climbs
      // spend it and you re-earn it slowly. A turn is different: turning is the
      // core move, so the new direction comes up to speed fast (reverseAccel) —
      // a turn-then-jump flies ~7 tiles instead of hopping 2.6.
      // Faster than cruise in the air or on a slope, speed belongs to gravity, not
      // the wheel's drive: leave it alone so a drop pays out and a flight carries it.
      const coasting = this.vx * this.travelDir > this.runSpeed && (!this.grounded || this.onSlope || onBoost);
      const targetVx = this.travelDir * this.runSpeed;
      const frac = Math.min(1, Math.abs(this.vx) / this.runSpeed);
      const base = this.turnRecover ? this.reverseAccel : this.cruiseAccel;
      const accel = base * (1 - 0.5 * frac);               // eases as you near the top
      if (!coasting) this.vx = approach(this.vx, targetVx, accel * dt);
      if (this.vx * this.travelDir >= this.runSpeed) this.turnRecover = false;
    }

    // Treadmill: cap and damp speed toward 0.5, non-directional (only slows).
    if (onTreadmill && Math.abs(this.vx) > this.treadmillCap) {
      this.vx = approach(this.vx, Math.sign(this.vx) * this.treadmillCap, this.treadmillDamp * dt);
    }
    // Boost belt: drive up to boostSpeed whichever way he's rolling (never slows
    // him — already faster stays faster). Off the belt the overspeed is the usual
    // kind: kept in the air, so jumping off the end carries it.
    if (onBoost && !this.parked && this.runState !== 'brake' && this.vx * this.travelDir < this.boostSpeed) {
      this.vx = approach(this.vx, this.travelDir * this.boostSpeed, this.boostAccel * dt);
    }

    // ── Slopes trade height for speed; overspeed is perishable on flat ground ──
    // onSlope/surfaceSlope come from the previous frame's resolveSlopes (the same
    // one-frame-late model grounded/wallDir use). HEIGHT, not time: dropping h px
    // adds speed as if falling it (vx² += 2·slopeGravity·h) and climbing takes it
    // back, so a taller drop is always faster, and a long gentle ramp is as fast
    // as a short steep one of the same height. The wheel's drive never loses
    // ground to a climb (Poko keeps at least cruise), so no hill can stall him.
    // In the air overspeed is kept (see cruise), so a launch carries it.
    const s = this.surfaceSlope;
    if (this.grounded && this.onSlope && s !== 0) {
      const sign = Math.sign(this.vx) || this.travelDir;
      const drop = this.vx * s * dt;                       // px descended this frame (- = climbed)
      let v = Math.sqrt(Math.max(0, this.vx * this.vx + 2 * this.slopeGravity * drop));
      if (sign === this.travelDir) v = Math.max(v, Math.min(Math.abs(this.vx), this.runSpeed));
      this.vx = sign * Math.min(v, this.speedLimit);
    } else if (this.grounded && !onBoost && Math.abs(this.vx) > this.runSpeed) {
      this.vx = approach(this.vx, Math.sign(this.vx) * this.runSpeed, this.overspeedDecay * dt);
    }

    // ── Asymmetric gravity (floaty rise, snappy fall) ──
    const grav = this.vy < 0 ? this.gravityUp : this.gravityDown;
    this.vy += grav * dt;
    if (this.vy > this.maxFallSpeed) this.vy = this.maxFallSpeed;
    // On a slope the velocity runs ALONG the surface. That's what makes a ramp a
    // ramp: rolling off a lip keeps the upward part and launches Poko, and
    // rolling off the bottom keeps the downward part instead of floating.
    if (this.grounded && this.onSlope) this.vy = this.vx * s;

    // ── Coyote time (a jump still counts for a moment after rolling off a ledge) ──
    if (this.grounded) {
      this.coyoteTimer = this.coyoteTime;
      this.lipGraceTimer = 0;
      this.groundY = this.y;                 // takeoff height, for a landing's payout
      this.airTop = this.y;
    } else {
      this.airTop = Math.min(this.airTop, this.y);
      this.coyoteTimer -= dt;
      if (this.lipGraceTimer > 0) this.lipGraceTimer -= dt;
    }

    // ── Wall-slide detection ──
    // wallDir/grounded here are from LAST frame's resolveCollisions (the same
    // one-frame-late model coyote uses). Cling when airborne, touching a wall,
    // and steering INTO it (travelDir === wallDir).
    const onWall = !this.parked && !this.grounded && this.wallDir !== 0 && this.travelDir === this.wallDir;
    if (onWall) {
      this.wallStickTimer = this.wallStickTime;   // refresh wall-coyote
      this.wallContactDir = this.wallDir;
    } else if (this.wallStickTimer > 0) {
      this.wallStickTimer -= dt;
    }
    this.wallSliding = onWall;
    if (this.wallJumpLockTimer > 0) this.wallJumpLockTimer -= dt;
    // Cap descent while clinging — rising (a jump's ascent) is left untouched.
    if (onWall && this.vy > this.wallSlideSpeed) this.vy = this.wallSlideSpeed;

    // ── Spin-out attack ──
    // Tap your CURRENT direction (re-press the key / swipe the way you're going)
    // with momentum >= threshold to spit the wheel out forward and kill what's
    // ahead — no reversing needed, works on the ground OR mid-air. Costs no
    // speed: an attack shouldn't punish you. (Clinging a wall zeroes vx, dropping
    // momentum below the threshold, so it won't fire while you're wall-stuck.)
    if (this._spinCooldown > 0) this._spinCooldown -= dt;
    if (this.spinAttackTimer > 0) this.spinAttackTimer -= dt;
    const sameDirTap =
      (Input.swipeEdge() === this.travelDir) ||
      (this.travelDir > 0 && (Input.pressed('ArrowRight') || Input.pressed('KeyD'))) ||
      (this.travelDir < 0 && (Input.pressed('ArrowLeft')  || Input.pressed('KeyA')));
    if (sameDirTap && this.runState !== 'brake' &&
        this.momentum >= this.attackThreshold && this._spinCooldown <= 0) {
      this._doSpinAttack();
    }

    // A wall-jump can also be triggered by HITTING AWAY from the wall (steer off).
    const awayDir = -this.wallContactDir;
    const steerOff = awayDir !== 0 && (
      Input.swipeEdge() === awayDir ||
      (awayDir > 0 && (Input.pressed('ArrowRight') || Input.pressed('KeyD'))) ||
      (awayDir < 0 && (Input.pressed('ArrowLeft')  || Input.pressed('KeyA')))
    );

    // ── Loaded jump on a kicker ──
    // Anywhere on a ramp that launches the way he's going (or on any slope that
    // isn't heading downhill), a press loads the jump (Poko crouches) and fires
    // the moment that stops being true — normally as he leaves the lip. So on a
    // launcher, jump always means "spring at the lip": early or mashed presses
    // still get the full launch instead of a hop off the drop.
    const onLauncher = this.ramp && this.ramp.lip === this.travelDir;
    const climbing = !this.parked && this.grounded && this.onSlope &&
      (Math.sign(this.vx) * this.surfaceSlope < this.lipLoadSlope || onLauncher);
    if (this.lipLoaded && !climbing) {
      this.lipLoaded = false;
      if (this.grounded || this.coyoteTimer > 0) this._doGroundJump();
    }
    if (this.lipLoaded) this.squashTarget = 0.8;

    // ── Jump: ground / coyote, else a wall-jump (from a jump input OR steering off) ──
    if (jumpBuffered) {
      // coyoteTimer alone is the guard: both jumps zero it, so it can't double-jump.
      // (An extra `wasGrounded` test here cut the window to a single frame.)
      if (climbing) {
        this.lipLoaded = true;
        Input.consumeJump();
      } else if (this.grounded || this.coyoteTimer > 0 || this.lipGraceTimer > 0) {
        this._doGroundJump();
      } else if (onWall || this.wallStickTimer > 0) {
        this._doWallJump();
      }
    } else if ((onWall || this.wallStickTimer > 0) && steerOff) {
      this._doWallJump();
    }

    // ── Apply velocity ──
    this.wasGrounded = this.grounded;
    const prevWallDir = this.wallDir;            // wall contact from LAST frame
    const prevRamp = this.ramp;                  // ramp ridden LAST frame
    const speedAtContact = Math.abs(this.vx);    // speed we may slam a wall with this frame
    if (this.grounded) this.carry = approach(this.carry, this.surfaceSpeed, this.deckGrip * dt);
    this.x += (this.vx + this.carry) * dt;
    this.y += this.vy * dt;

    // ── Resolve collisions (with corner correction) ──
    this.resolveCollisions();
    // A wall stops Poko outright in the air: the carry goes with vx.
    if (!this.grounded && this.wallDir !== 0) this.carry = 0;

    // Flew off a launcher's lip without jumping (coyote untouched): a press in the
    // next lipGrace seconds still adds the pop — being a beat late isn't a miss.
    if (prevRamp && prevRamp.lip === this.travelDir && !this.grounded && this.vy < 0 && this.coyoteTimer > 0) {
      const cx = this.x + this.w / 2;
      if (prevRamp.lip > 0 ? cx > prevRamp.x1 : cx < prevRamp.x0) this.lipGraceTimer = this.lipGrace;
    }

    // ── Speed → wall rev-climb (augments wall-slide / wall-jump) ──
    // A NEW head-on wall contact while airborne, arriving with momentum, revs
    // the wheel and pops you a small amount UP the wall (height ∝ arrival speed).
    // The collision already zeroed vx, so that horizontal speed is "spent" here.
    if (!this.grounded && this.wallDir !== 0 && prevWallDir === 0 && this.travelDir === this.wallDir) {
      const m = Math.min(1, speedAtContact / this.runSpeed);
      if (m >= this.revClimbThreshold) {
        this.vy = Math.min(this.vy, -this.revClimbSpeed * m);   // upward pop (keep the more-upward)
        this.wallContactDir = this.wallDir;
        this.wallSliding = true;
        this._carnivalSpray(-this.wallDir);     // spray flings off the wall
        Camera.shake(2);
      }
    }

    // ── Check hazard collisions (with smaller hitbox) ──
    this.checkHazards();

    // ── Update animation state ──
    if (this.grounded) {
      if (!this.wasGrounded) this.setAnim('land');
      else this.setAnim('run');            // Poko is always rolling on the ground
    } else if (this.vy < 0) {
      if (this.animState !== 'jump') this.setAnim('jump');
    } else {
      this.setAnim('fall');
    }
    this.updateAnim(dt);

    // ── Squash & stretch ──
    this.squash += (this.squashTarget - this.squash) * 14 * dt;
    if (Math.abs(this.squash - this.squashTarget) < 0.01) this.squash = this.squashTarget;
    this.squashTarget = 1;

    // ── Unicycle roll + momentum sway ──
    // Wheel rolls by arc length (clockwise-positive canvas rotation, so vx>0 spins +).
    this.wheelAngle += (this.vx / this.wheelRadius) * dt;
    // Lean into travel; during a reversal the body rocks back as the wheel kicks
    // out the OLD way (attackDir). The smoothing is what reads as a sway.
    const speedFrac = Math.max(-1, Math.min(1, this.vx / this.runSpeed));
    let leanT = speedFrac * this.cruiseLean;
    if (this.runState === 'brake' && this.attackDir !== 0) {
      leanT += -this.attackDir * this.brakeLean;
    }
    if (!this.grounded) leanT *= 0.5;   // softer in the air
    if (this.wallSliding) leanT = this.wallContactDir * this.brakeLean;  // hug the wall
    this.leanTarget = leanT;
    this.lean += (this.leanTarget - this.lean) * this.leanRate * dt;

    // ── Movement trail (speed dots) ──
    if (Math.abs(this.vx) > 100 || Math.abs(this.vy) > 100) {
      this.trail.push({ x: this.x + this.w / 2, y: this.y + this.h / 2, alpha: 0.3, type: 'dot' });
    }
    for (let i = this.trail.length - 1; i >= 0; i--) {
      this.trail[i].alpha -= dt * 2;
      if (this.trail[i].alpha <= 0) this.trail.splice(i, 1);
    }

    // ── Run dust (kicked out behind the wheel) ──
    if (this.grounded && Math.abs(this.vx) > 150) {
      const dir = Math.sign(this.vx) || 1;
      this._dustTimer = (this._dustTimer || 0) + dt;
      if (this._dustTimer > 0.06) {
        this._dustTimer = 0;
        Particles.emit(
          this.x + (dir < 0 ? this.w : 0), this.y + this.h,
          -dir * (20 + Math.random() * 40), -(10 + Math.random() * 30),
          Tokens.rgba(Tokens.color.dust, 0.3), 0.15 + Math.random() * 0.1
        );
      }
    }

    // ── Wall-slide dust (trickles down the wall face) ──
    if (this.wallSliding && this.vy > 20) {
      this._wallDustTimer += dt;
      if (this._wallDustTimer > 0.05) {
        this._wallDustTimer = 0;
        const wx = this.x + (this.wallContactDir > 0 ? this.w : 0);
        Particles.emit(
          wx, this.y + Math.random() * this.h,
          -this.wallContactDir * (10 + Math.random() * 20), 20 + Math.random() * 30,
          Tokens.rgba(Tokens.color.dust, 0.3), 0.15 + Math.random() * 0.1
        );
      }
    }

    // ── Treadmill belt dust ──
    if (onTreadmill && Math.abs(this.vx) > 30) {
      this._iceTimer = (this._iceTimer || 0) + dt;
      if (this._iceTimer > 0.05) {
        this._iceTimer = 0;
        Particles.emit(
          this.x + Math.random() * this.w, this.y + this.h,
          (Math.random() - 0.5) * 40, -(15 + Math.random() * 25),
          Tokens.rgba(Tokens.color.belt, 0.35), 0.15 + Math.random() * 0.1
        );
      }
    }

    // ── Boost-belt sparks (flung back off the wheel) ──
    if (onBoost) {
      this._sparkTimer += dt;
      if (this._sparkTimer > 0.025) {
        this._sparkTimer = 0;
        const dir = this.travelDir;
        Particles.emit(
          this.x + this.w / 2 - dir * 4, this.y + this.h,
          -dir * (120 + Math.random() * 160), -(40 + Math.random() * 90),
          Tokens.rgba(Tokens.color.boostGlow, 0.8), 0.2 + Math.random() * 0.15
        );
      }
    }
  },

  _doGroundJump() {
    const overFrac = Math.max(0, (Math.abs(this.vx) - this.runSpeed) / this.jumpBonusSpan);
    const jump = this.jumpForce - this.jumpSpeedBonus * overFrac;
    // Already rising (riding up a ramp, or just off its lip): the press pops on
    // top of that launch instead of replacing it. Late off a lip, the pop also
    // makes up the height it missed (pop × time late), so the arc peaks exactly
    // where a press AT the lip would have.
    let vy = this.vy - this.rampJumpPop;
    if (this.lipGraceTimer > 0) {
      const lateBy = this.lipGrace - this.lipGraceTimer;
      vy = -Math.sqrt(vy * vy + 2 * this.gravityUp * this.rampJumpPop * lateBy);
    }
    // Pressed as a trampoline bounces him: pump it to trampPump of the fall.
    if (this.trampDrop > 0) vy = Math.min(vy, -Math.sqrt(2 * this.gravityUp * this.trampPump * this.trampDrop));
    this.vy = this.vy < 0 ? Math.min(jump, vy) : jump;
    this.lipGraceTimer = 0;
    this.trampDrop = 0;
    if (overFrac > 0.4) {
      this.squash = 1.5;
      Camera.shake(3 + Math.min(1, overFrac) * 4);
      this._carnivalSpray(this.travelDir);   // charged launch throws confetti
    } else {
      this.squash = 1.4;
    }
    this.coyoteTimer = 0;
    this.grounded = false;
    this.setAnim('jump');
    Audio.jump();
    Input.consumeJump();
    for (let i = 0; i < 5; i++) {
      Particles.emit(
        this.x + Math.random() * this.w, this.y + this.h,
        (Math.random() - 0.5) * 80, 40 + Math.random() * 40,
        Tokens.rgba(Tokens.color.white, 0.4), 0.15 + Math.random() * 0.1
      );
    }
  },

  // Wall-jump: launch up-and-away from the wall, and FLIP travelDir away so the
  // auto-runner rides off the wall (and aims at the opposite wall of a shaft).
  _doWallJump() {
    const away = -(this.wallContactDir || this.wallDir) || -this.travelDir || 1;
    this.vy = this.wallJumpForceY;
    this.vx = away * this.wallJumpPushX;
    this.travelDir = away;
    this.desiredDir = away;
    // The kick IS a steer: sync the sticky intent, or once wallJumpLockTime
    // expires the brake check sees runDir still pointing at the old wall and
    // U-turns Poko mid-air (a tap wall-jump could never climb a shaft).
    Input.runDir = away;
    this.runState = 'cruise';
    this.rampT = 1;
    this.attackDir = 0;
    this.turnRecover = false;
    this.wallJumpLockTimer = this.wallJumpLockTime;
    this.wallStickTimer = 0;
    this.wallSliding = false;
    this.grounded = false;
    this.coyoteTimer = 0;
    this.lipGraceTimer = 0;
    this.squash = 1.4;
    this.setAnim('jump');
    Audio.jump();
    Input.consumeJump();
    Camera.shake(3);
    // Kick burst off the wall, particles flying out in the away direction.
    const wx = this.x + (this.wallContactDir > 0 ? this.w : 0);
    for (let i = 0; i < 7; i++) {
      Particles.emit(
        wx, this.y + this.h * (0.3 + Math.random() * 0.5),
        away * (80 + Math.random() * 120), -(20 + Math.random() * 60),
        Tokens.rgba(Tokens.color.white, 0.5), 0.15 + Math.random() * 0.12
      );
    }
  },

  // Dust + a little kick when the wheel lunges out to brake (the attack motion).
  _spawnBrakeDust() {
    const dir = this.attackDir || this.travelDir || 1;
    Camera.shake(2);
    for (let i = 0; i < 6; i++) {
      Particles.emit(
        this.x + (dir > 0 ? this.w : 0), this.y + this.h * (0.5 + Math.random() * 0.5),
        dir * (60 + Math.random() * 120), -(10 + Math.random() * 40),
        'rgba(220,220,235,0.5)', 0.15 + Math.random() * 0.1
      );
    }
  },

  resolveCollisions() {
    this.grounded = false;
    this.wallDir = 0;
    this.groundMaterial = 'solid';
    this.surfaceSpeed = 0;
    this.trampDrop = 0;

    const tiles = Level.getTilesNear(this.x, this.y, this.w, this.h);

    // ── Pass 1: Resolve X axis ──
    for (const tile of tiles) {
      const overlapX = Math.min(this.x + this.w, tile.x + tile.w) - Math.max(this.x, tile.x);
      const overlapY = Math.min(this.y + this.h, tile.y + tile.h) - Math.max(this.y, tile.y);
      if (overlapX <= 0 || overlapY <= 0) continue;

      // Only resolve as a wall if the tile rises into the body by more than
      // stepTolerance. On flat ground the next tile's top is level with the
      // floor we rest on, so gravity penetration alone (<6px) must NOT count as
      // a wall — otherwise momentum snags at every tile seam. Real walls (and
      // the full-height level edges) overlap the body far more, so still block.
      if (overlapX < overlapY && overlapY > this.stepTolerance) {
        const pushDir = (this.x + this.w / 2) < (tile.x + tile.w / 2) ? -1 : 1;
        this.x += pushDir * overlapX;
        this.vx = 0;
        this.wallDir = -pushDir;
      }
    }

    // ── Pass 2: Resolve Y axis with corner correction ──
    for (const tile of tiles) {
      const overlapX = Math.min(this.x + this.w, tile.x + tile.w) - Math.max(this.x, tile.x);
      const overlapY = Math.min(this.y + this.h, tile.y + tile.h) - Math.max(this.y, tile.y);
      if (overlapX <= 0 || overlapY <= 0) continue;

      // Vertical collision
      if (overlapY <= overlapX) {
        const pushDir = (this.y + this.h / 2) < (tile.y + tile.h / 2) ? -1 : 1;

        // Ceiling corner correction: on a ceiling bonk with small horizontal
        // overlap, slide past the corner instead of hard-stopping. Must be
        // gated to pushDir === 1 — running it on ground collisions nudges the
        // player horizontally every frame while walking along flat ground.
        if (pushDir === 1 && overlapX <= this.cornerCorrectionMax && overlapX > 0) {
          const nudgeDir = (this.x + this.w / 2) < (tile.x + tile.w / 2) ? -1 : 1;
          this.x += nudgeDir * overlapX;
          continue;
        }

        this.y += pushDir * overlapY;

        if (pushDir === -1) {
          // Track ground material (drives the treadmill speed cap)
          this.groundMaterial = tile.material || 'solid';
          this.surfaceSpeed = this.groundMaterial === 'deck' ? Level.deckSpeed : 0;

          // Landed
          if (this.vy > 200) {
            this.squash = 0.6;
            Audio.land();
            for (let i = 0; i < 4; i++) {
              Particles.emit(
                this.x + Math.random() * this.w, this.y + this.h,
                (Math.random() - 0.5) * 120, -(20 + Math.random() * 40),
                Tokens.rgba(Tokens.color.white, 0.3), 0.2 + Math.random() * 0.1
              );
            }
          }
          this.grounded = true;
          this.vy = 0;
        } else {
          // ── Ceiling corner correction ──
          // If we bonk a ceiling and are close to the edge, nudge sideways
          if (overlapX <= this.cornerCorrectionMax && overlapX > 0) {
            const nudgeDir = (this.x + this.w / 2) < (tile.x + tile.w / 2) ? -1 : 1;
            this.x += nudgeDir * overlapX;
          } else {
            this.vy = 0;
          }
        }
      }
    }

    // ── Ledge assist: extended ground check ──
    // Check 1-2px wider than hitbox for ground, so near-misses still land
    if (!this.grounded) {
      const footY = this.y + this.h;
      const extL = this.x - this.ledgeAssist;
      const extR = this.x + this.w + this.ledgeAssist;

      for (const tile of tiles) {
        // Check if foot is right at the top of a tile (within 2px)
        if (Math.abs(footY - tile.y) < 2) {
          // Only grab a tile whose TOP is exposed to air — i.e. a REAL ledge.
          // A wall is a vertical stack of tiles, so every interior tile's "top"
          // is buried under the tile above it. Without this check, ledge-assist
          // happily snapped Poko onto a wall tile (grounded=true, vy=0) and
          // pinned him mid-air — which also let him jump off the wall. Reject
          // any tile that has a solid tile directly above (not a standable lip).
          const col = Math.floor(tile.x / Level.tileSize);
          const row = Math.floor(tile.y / Level.tileSize);
          if (Level._isSolid(row - 1, col)) continue;
          // Check if the extended foot overlaps the tile horizontally
          if (extR > tile.x && extL < tile.x + tile.w) {
            // Check if the actual hitbox doesn't overlap (meaning only the assist does)
            const actualOverlapX = Math.min(this.x + this.w, tile.x + tile.w) - Math.max(this.x, tile.x);
            if (actualOverlapX <= 0) {
              // Nudge player onto the platform
              if (this.x + this.w / 2 < tile.x + tile.w / 2) {
                this.x = tile.x - this.w;
              } else {
                this.x = tile.x + tile.w;
              }
              this.y = tile.y - this.h;
              this.grounded = true;
              this.vy = 0;
              this.groundMaterial = tile.material || 'solid';
              this.surfaceSpeed = this.groundMaterial === 'deck' ? Level.deckSpeed : 0;
              break;
            }
          }
        }
      }
    }

    // ── Entity collisions: moving platforms ──
    const entitySolids = Entities.getSolidRects();
    for (const rect of entitySolids) {
      if (rect.oneWay) continue; // handle one-ways separately
      const overlapX = Math.min(this.x + this.w, rect.x + rect.w) - Math.max(this.x, rect.x);
      const overlapY = Math.min(this.y + this.h, rect.y + rect.h) - Math.max(this.y, rect.y);
      if (overlapX <= 0 || overlapY <= 0) continue;

      if (overlapY <= overlapX) {
        const pushDir = (this.y + this.h / 2) < (rect.y + rect.h / 2) ? -1 : 1;
        this.y += pushDir * overlapY;
        if (pushDir === -1) {
          this.grounded = true;
          if (this.vy > 0) this.vy = 0;
          // Ride the platform
          if (rect.isMoving) {
            this.x += rect.dx;
            this.y += rect.dy;
          }
        } else {
          this.vy = 0;
        }
      } else if (overlapX < overlapY && overlapY > this.stepTolerance) {
        const pushDir = (this.x + this.w / 2) < (rect.x + rect.w / 2) ? -1 : 1;
        this.x += pushDir * overlapX;
        this.vx = 0;
      }
    }

    // ── One-way platforms: only land on top ──
    const oneWays = Entities.getOneWayRects();
    for (const rect of oneWays) {
      const overlapX = Math.min(this.x + this.w, rect.x + rect.w) - Math.max(this.x, rect.x);
      if (overlapX <= 0) continue;
      // Only collide if player's feet are near the top of the platform and falling
      const footY = this.y + this.h;
      const prevFootY = footY - this.vy * Engine.fixedDt;
      // A top that drops away (a horse on the way down) falls faster than gravity
      // catches Poko up on the first frame; reaching down by its drop keeps him seated.
      const reach = rect.dy > 0 ? rect.dy + 1 : 0;
      // A trampoline on a floor is level with the wheel, so it catches a roll too.
      if (this.vy >= 0 && footY >= rect.y - reach && prevFootY <= rect.y + (rect.elastic ? rect.h : 6)) {
        this.y = rect.y - this.h;
        this.grounded = true;
        this.vy = 0;
        this.surfaceSpeed = rect.carry || 0;
        if (rect.bounce) {
          // A rubber duck: Poko only touches it for this frame, squeaking straight
          // back up, so he takes the current at once rather than gripping into it.
          // Grounded stays true, so a jump pressed as he lands (buffer) or just
          // after (coyote) pops on top of the bounce (see _doGroundJump).
          this.vy = -this.duckBounce;
          if (rect.elastic) {
            // A trampoline gives back the HEIGHT he fell (from the top of his arc,
            // never his speed, which caps at 720): trampReturn of it, or trampPump
            // with a press as he lands (_doGroundJump). A bigger fall, a bigger bounce.
            const drop = Math.max(0, rect.y - this.h - this.airTop);
            this.vy = -Math.max(this.duckBounce, Math.sqrt(2 * this.gravityUp * this.trampReturn * drop));
            this.trampDrop = drop;
          }
          this.carry = this.surfaceSpeed;
          this.squash = 0.7;
          Audio.bounce();
        }
      }
    }

    // ── Slopes: seat the player on the diagonal surface (own pass) ──
    this.resolveSlopes();
  },

  // Seat the player on a slope surface — a 45° slope tile or a curved ramp.
  // Runs AFTER the square-tile passes; neither is in the square grid, so they
  // never trigger wall logic.
  resolveSlopes() {
    const footX = this.x + this.w / 2;
    let bestTop = Infinity, bestSlope = 0, bestRamp = null;
    for (const sl of Level.getSlopesNear(this.x, this.y, this.w, this.h)) {
      if (footX < sl.x || footX > sl.x + sl.w) continue;   // foot column over it
      const top = Level.slopeSurfaceY(sl, footX);
      if (top < bestTop) { bestTop = top; bestSlope = -sl.slopeDir; }   // highest surface wins
    }
    const ramp = Level.rampAt(footX);
    if (ramp) {
      const top = Level.rampY(ramp, footX);
      if (top < bestTop) { bestTop = top; bestSlope = Level.rampSlope(ramp, footX); bestRamp = ramp; }
    }
    this.ramp = null;
    if (bestTop === Infinity) { this.onSlope = false; this.surfaceSlope = 0; return; }

    const feetY = this.y + this.h;
    // Rising, and faster than the surface rises (a jump) → let it punch out.
    // Measured against the surface's own climb, so riding UP a ramp (vy < 0
    // but tangent) still counts as riding; rolling onto a downhill never lifts.
    if (this.vy < Math.min(0, this.vx * bestSlope) - 60 && feetY < bestTop + 1) { this.onSlope = false; this.surfaceSlope = 0; return; }

    // Within stick range (a little above the surface, or penetrating) → seat.
    if (feetY >= bestTop - this.slopeSnap) {
      // Landing on a slope pays out the height lost since leaving the ground, by
      // the same rule as riding it (vx² += 2·slopeGravity·drop) — like a skater
      // landing in a transition, jumping into a ramp is never a bail. A hop that
      // lands where it took off gains nothing, and landing never takes speed away.
      const drop = bestTop - this.h - this.groundY;
      if (this.slamming) {
        this._slamOntoSlope(bestSlope, bestTop - this.h - this.airTop);
      } else if (!this.wasGrounded && drop > 0 && Math.sign(this.vx) === this.travelDir) {
        const v = Math.sqrt(this.vx * this.vx + 2 * this.slopeGravity * drop);
        this.vx = this.travelDir * Math.min(v, this.speedLimit);
      }
      this.y = bestTop - this.h;
      this.vy = this.vx * bestSlope;        // move along the surface (see update)
      this.grounded = true;
      this.groundMaterial = 'solid';
      this.surfaceSpeed = 0;
      this.onSlope = true;
      this.surfaceSlope = bestSlope;
      this.ramp = bestRamp;
    } else {
      this.onSlope = false;
      this.surfaceSlope = 0;
    }
  },

  // A lunge hitbox extending from Poko's center outward in `dir` by `reach`.
  _lungeRect(dir) {
    const reach = 22;
    const hh = this.h * 0.9;                // most of the body, not just the low wheel
    const y = this.y + this.h - hh;
    const half = this.w / 2;
    const x = dir > 0 ? this.x + half : this.x + half - (half + reach);
    return { x, y, w: half + reach, h: hh };
  },

  // The attack hitbox — live during EITHER a spin-out (forward) or the braking
  // phase of a reversal (the wheel kicks out the OLD way). Both ARE the attack.
  getAttackRect() {
    if (this.spinAttackTimer > 0 && this.spinAttackDir !== 0) return this._lungeRect(this.spinAttackDir);
    if (this.runState === 'brake' && this.brakeTimer > 0 && this.attackDir !== 0) return this._lungeRect(this.attackDir);
    return null;
  },

  // Stop dead: all the wheel's speed goes into a spray of confetti. In the air
  // that's a slam, straight down from here.
  _stopDead() {
    const held = Math.abs(this.vx);
    this.parked = true;
    this.vx = 0;
    this.runState = 'cruise';
    this.turnRecover = false;
    this.attackDir = 0;
    this.lipLoaded = false;
    this.squash = 1.3;
    if (!this.grounded) {
      if (!this.slamming) this.slamHeld = held;
      this.slamming = true;
      this.vy = Math.max(this.vy, this.slamSpeed);
    }
    if (this._spinCooldown <= 0) {
      this._spinCooldown = this.spinAttackCooldown;
      Camera.shake(2);
      Audio.bounce();
      this._downSpray();
    }
  },

  // On a slope DOWN can't stop him: all his speed goes downhill instead.
  _tuckDownhill() {
    this._sendDownhill(Math.abs(this.vx));
    this.squash = 1.3;
    if (this._spinCooldown <= 0) {
      this._spinCooldown = this.spinAttackCooldown;
      Audio.bounce();
      this._downSpray();
    }
  },

  // A slam that lands on a slope isn't a stop: the speed he had plus the height
  // he came down (vx² += 2·slopeGravity·fall, the slope rule) go downhill.
  _slamOntoSlope(slope, fall) {
    this._sendDownhill(Math.sqrt(this.slamHeld * this.slamHeld + 2 * this.slopeGravity * Math.max(0, fall)), slope);
    this.slamming = false;
    this.squash = 0.7;
    Camera.shake(4);
  },

  _sendDownhill(speed, slope = this.surfaceSlope) {
    const dir = Math.sign(slope) || this.travelDir;
    this.parked = false;
    this.travelDir = dir;
    this.desiredDir = dir;
    Input.runDir = dir;
    this.vx = dir * Math.min(Math.max(speed, this.runSpeed), this.speedLimit);
    this.runState = 'cruise';
    this.rampT = 1;
    this.turnRecover = false;
    this.attackDir = 0;
    this.lipLoaded = false;
  },

  _rollOn(dir) {
    this.parked = false;
    this.slamming = false;
    this.travelDir = dir;
    this.desiredDir = dir;
    Input.runDir = dir;
    this.runState = 'ramp';
    this.rampT = 0;
    this.rampTime = this.respawnRampTime;
  },

  _slamLanded() {
    this.slamming = false;
    this.squash = 0.7;
    Camera.shake(4);
    Particles.burst(this.x + this.w / 2, this.y + this.h, 10, 160, Tokens.rgba(Tokens.color.dust, 0.6), 0.3);
  },

  // Spin-out: spit the wheel forward and spray.
  _doSpinAttack() {
    this.spinAttackDir = this.travelDir;
    this.spinAttackTimer = this.spinAttackWindow;
    this._spinCooldown = this.spinAttackCooldown;
    if (this.sprayMode === 'cost') {
      this.vx *= (1 - this.spinAttackCost);
      this.turnRecover = false;             // the spray's cost is re-earned the slow way
    } else if (this.sprayMode === 'kick') {
      this.vx += this.travelDir * this.spinAttackKick;
    }
    this.squash = 1.2;
    Camera.shake(2);
    Audio.bounce();
    this._carnivalSpray(this.spinAttackDir);
  },

  // Multicolour carnival sand spray flung in `dir` — the wheel spinning out.
  _carnivalSpray(dir) {
    const pal = Tokens.color.carnival;
    const ox = dir > 0 ? this.x + this.w : this.x;
    const oy = this.y + this.h - this.wheelRadius;
    for (let i = 0; i < 28; i++) {
      // Fan from near-horizontal (direct hits on what's right ahead) up to a
      // high arc (rains back down onto enemies). Every particle is LETHAL —
      // the confetti is the hitbox (see checkHazards._sprayHits).
      Particles.emit(
        ox, oy + (Math.random() - 0.5) * this.h,
        dir * (170 + Math.random() * 340), -(10 + Math.random() * 260),
        pal[i % pal.length], 0.4 + Math.random() * 0.35, 4.5, true
      );
    }
  },

  // The down spray, every piece as lethal as the forward one: on the ground it
  // splashes out low both ways; in the air it rains straight down.
  _downSpray() {
    const pal = Tokens.color.carnival;
    const ox = this.x + this.w / 2, oy = this.y + this.h - this.wheelRadius;
    for (let i = 0; i < 28; i++) {
      const side = i % 2 ? 1 : -1;
      const vx = this.grounded ? side * (120 + Math.random() * 280) : side * Math.random() * 160;
      const vy = this.grounded ? -(20 + Math.random() * 180) : 200 + Math.random() * 300;
      Particles.emit(ox, oy, vx, vy, pal[i % pal.length], 0.4 + Math.random() * 0.35, 4.5, true);
    }
  },

  // True if any LETHAL carnival-spray particle is currently overlapping `r`
  // (small padding for forgiveness). The visible confetti IS the hitbox, so a
  // wide fan reliably catches what's ahead and rains down onto enemies.
  _sprayHits(r) {
    const pool = Particles.pool;
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      if (!p.lethal) continue;
      if (p.x >= r.x - 2 && p.x <= r.x + r.w + 2 && p.y >= r.y - 2 && p.y <= r.y + r.h + 2) return true;
    }
    return false;
  },

  checkHazards() {
    if (this.dead || this.respawning) return;

    const attack = this.getAttackRect();

    // Gallery targets: the spray or the lunge knocks them down. Touching is harmless.
    for (const e of Entities.list) {
      const t = e.getTargetRect && e.getTargetRect();
      if (!t) continue;
      const r = Level.near(t);
      if (this._sprayHits(r) || (attack && aabb(attack, r))) e.knock();
    }

    const px = this.x + this.hazardShrink;
    const py = this.y + this.hazardShrink;
    const pw = this.w - this.hazardShrink * 2;
    const ph = this.h - this.hazardShrink * 2;
    const body = { x: px, y: py, w: pw, h: ph };

    // Enemies: killable by wheel-throw or stomp; lethal on any other contact.
    // Iterate backwards so kills (which splice the list) are safe.
    for (let i = Entities.list.length - 1; i >= 0; i--) {
      const e = Entities.list[i];
      if (!e.getHazardRect || e.dead) continue;
      const r = Level.near(e.getHazardRect());

      // (0) Lethal carnival spray — the confetti itself kills what it lands on.
      if (this._sprayHits(r)) { Entities.kill(e); continue; }

      // (a) Wheel-throw lunge connects.
      if (attack && aabb(attack, r)) { Entities.kill(e); continue; }

      // (b) Stomp from above (feet crossing the enemy's top while falling).
      const feet = this.y + this.h;
      const overlapH = (px + pw) > r.x && px < (r.x + r.w);
      if (this.vy >= 0 && overlapH && feet >= r.y - 6 && feet <= r.y + r.h * 0.6) {
        Entities.kill(e);
        this.vy = -260;          // bounce off
        this.squash = 1.3;
        continue;
      }

      // (c) Otherwise the enemy is lethal.
      if (aabb(body, r)) { this.die(); return; }
    }

    // Static tile hazards (none on a lean track, but kept for safety/future).
    for (const h of Level.getHazards()) {
      const haz = Level.near(h);
      if (aabb(body, haz)) {
        if (haz.water) Particles.burst(this.x + this.w / 2, haz.y, 16, 180, Tokens.rgba(Tokens.color.foam, 0.8), 0.45);
        this.die();
        return;
      }
    }
  },

  draw(ctx) {
    // Don't draw during death (particles handle the visual) or once swallowed by the tent
    if (this.dead || this.hidden) return;

    // Trail + afterimages
    for (const t of this.trail) {
      if (t.type === 'ghost') {
        ctx.fillStyle = Tokens.rgba(Tokens.color.trailGhost, t.alpha * 0.25);
        ctx.fillRect(t.x, t.y, t.w, t.h);
      } else {
        ctx.fillStyle = Tokens.rgba(Tokens.color.trailDot, t.alpha * 0.3);
        ctx.fillRect(t.x - 3, t.y - 3, 6, 6);
      }
    }

    // Squash & stretch transform origin = bottom center of hitbox (feet planted)
    const cx = this.x + this.w / 2;
    const bottomY = this.y + this.h;
    const stretchX = 1 / this.squash;
    const stretchY = this.squash;

    // Respawn invuln flash
    if (this.respawning) {
      const flash = Math.sin(this.respawnTimer * 30) > 0;
      if (flash) return; // blink invisible every other frame
    }

    ctx.save();
    ctx.translate(cx, bottomY);
    ctx.rotate(this.lean); // momentum sway about the ground-contact point
    ctx.scale(this.facing, 1); // flip horizontally based on facing
    ctx.scale(stretchX, stretchY);
    ctx.translate(-cx, -bottomY);

    if (this.spriteSheet) {
      // ── Sprite rendering ──
      const anim = this.anims[this.animState];
      const frameIdx = anim ? anim.frames[this.animFrame] : 0;
      const col = frameIdx % this.spriteColumns;
      const row = Math.floor(frameIdx / this.spriteColumns);
      const sx = col * this.spriteW;
      const sy = row * this.spriteH;
      const dx = this.x + this.spriteOffsetX;
      const dy = this.y + this.spriteOffsetY;

      ctx.drawImage(
        this.spriteSheet,
        sx, sy, this.spriteW, this.spriteH,
        Math.round(dx), Math.round(dy), this.spriteW, this.spriteH
      );
    } else {
      // ── Rect fallback (no spritesheet loaded) ──
      this._drawRectFallback(ctx);
    }

    ctx.restore();
  },

  _drawRectFallback(ctx) {
    // Procedural unicycle (no sprite sheet). Drawn in the leaned/squashed frame
    // set up by draw(), pivoting at the ground-contact point. Subtle & grounded:
    // a small wheel, a short frame, Poko perched just above. Hitbox is unchanged.
    const footX = this.x + this.w / 2;     // ground contact (pivot x)
    const footY = this.y + this.h;         // ground contact (pivot y)
    const r = this.wheelRadius;            // 8
    const hubY = footY - r;                // wheel centre

    // Body box: compact, perched a couple px above the hitbox top.
    const bw = 12, bh = 16;
    const bodyX = footX - bw / 2;
    const bodyBottom = hubY - 5;           // short frame gap above the wheel
    const bodyTop = bodyBottom - bh;

    // ── Frame / seat-post ──
    ctx.fillStyle = Tokens.color.frame;
    ctx.fillRect(footX - 1.5, bodyBottom, 3, hubY - bodyBottom);  // post
    ctx.fillRect(footX - 4, bodyBottom - 1, 8, 2);                // saddle

    // ── Wheel (spins with wheelAngle) ──
    ctx.fillStyle = Tokens.color.wheel;
    ctx.beginPath();
    ctx.arc(footX, hubY, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = Tokens.color.frame;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(footX, hubY, r - 0.75, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      const a = this.wheelAngle + i * (Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(footX, hubY);
      ctx.lineTo(footX + Math.cos(a) * (r - 1), hubY + Math.sin(a) * (r - 1));
      ctx.stroke();
    }
    ctx.fillStyle = Tokens.color.frame;
    ctx.beginPath();
    ctx.arc(footX, hubY, 1.5, 0, Math.PI * 2);
    ctx.fill();

    // ── Body ──
    ctx.fillStyle = Tokens.color.playerBody;
    ctx.fillRect(bodyX, bodyTop, bw, bh);

    // Eyes
    const eyeY = bodyTop + bh * 0.3;
    ctx.fillStyle = Tokens.color.playerEye;
    ctx.fillRect(footX - 4, eyeY, 3, 4);
    ctx.fillRect(footX + 1, eyeY, 3, 4);

    // Clown nose (clear red accent)
    ctx.fillStyle = Tokens.color.clownNose;
    ctx.beginPath();
    ctx.arc(footX, bodyTop + bh * 0.58, 2.4, 0, Math.PI * 2);
    ctx.fill();

    // ── Blue party hat: cone + 3 dots + pom-pom (sits on the crown) ──
    const hatBaseY = bodyTop + 1;
    const hatH = 11, hatHW = 6, apexX = footX + 1;   // slight tilt for a jaunty look
    ctx.fillStyle = Tokens.color.partyHat;
    ctx.beginPath();
    ctx.moveTo(footX - hatHW, hatBaseY);
    ctx.lineTo(footX + hatHW, hatBaseY);
    ctx.lineTo(apexX, hatBaseY - hatH);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = Tokens.color.partyHatDot;
    for (let i = 1; i <= 3; i++) {                   // 3 dots up the centerline
      const t = i / 4;
      ctx.beginPath();
      ctx.arc(footX + (apexX - footX) * t, hatBaseY - hatH * t, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();                                 // pom-pom at the apex
    ctx.arc(apexX, hatBaseY - hatH, 1.7, 0, Math.PI * 2);
    ctx.fill();

    // Speed lines when moving fast (anchored to the torso; tilt with the lean)
    if (Math.abs(this.vx) > 200) {
      const alpha = Math.min(0.5, (Math.abs(this.vx) - 200) / 300);
      const dir = Math.sign(this.vx) || 1;
      ctx.fillStyle = Tokens.rgba(Tokens.color.trailDot, alpha);
      for (let i = 0; i < 3; i++) {
        const ly = bodyTop + 3 + i * 5;
        ctx.fillRect(footX - dir * (bw / 2 + 4 + i * 3), ly, 6, 1);
      }
    }
  },

  // Load a spritesheet image. Call with an Image element or a URL string.
  loadSprite(src) {
    if (typeof src === 'string') {
      const img = new Image();
      img.onload = () => { this.spriteSheet = img; };
      img.src = src;
    } else {
      this.spriteSheet = src;
    }
  }
};
