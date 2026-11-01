// ─── Entities: moving platforms, hazards, enemies ───
const Entities = {
  list: [],

  clear() {
    this.list = [];
  },

  // Spawn entities from a level's entity definitions
  loadFromMap(entityDefs) {
    this.clear();
    if (!entityDefs) return;
    for (const def of entityDefs) {
      if (def.type === 'platform') {
        this.list.push(new MovingPlatform(def));
      } else if (def.type === 'patrol') {
        this.list.push(new PatrolEnemy(def));
      } else if (def.type === 'oneway') {
        this.list.push(new OneWayPlatform(def));
      } else if (def.type === 'horse') {
        this.list.push(new CarouselHorse(def));
      } else if (def.type === 'ducks') {
        this.list.push(new DuckStream(def));
      } else if (def.type === 'tinduck') {
        this.list.push(new TinDuck(def));
      } else if (def.type === 'strongman') {
        this.list.push(new Strongman(def));
      } else if (def.type === 'trampoline') {
        this.list.push(new Trampoline(def));
      } else if (def.type === 'trapeze') {
        this.list.push(new Trapeze(def));
      } else if (def.type === 'lionact') {
        this.list.push(new LionAct(def));
      }
    }
  },

  update(dt) {
    for (const e of this.list) e.update(dt);
  },

  draw(ctx) {
    ctx.save();
    ctx.translate(-Camera.drawX, -Camera.drawY);
    // On a loop level, draw each copy of the map the view overlaps (see Level.draw).
    const W = Level.levelWidth;
    const k0 = Level.wrap ? Math.floor(Camera.x / W) : 0;
    const k1 = Level.wrap ? Math.floor((Camera.x + Engine.width) / W) : 0;
    for (let k = k0; k <= k1; k++) {
      ctx.save();
      ctx.translate(k * W, 0);
      for (const e of this.list) e.draw(ctx);
      ctx.restore();
    }
    ctx.restore();
  },

  // Get all solid rects the player should collide with (platforms, one-ways),
  // each at its copy nearest Poko on a loop level.
  getSolidRects() {
    const rects = [];
    for (const e of this.list) {
      if (e.getSolidRect) rects.push(Level.near(e.getSolidRect()));
      if (e.getSolidRects) for (const r of e.getSolidRects()) rects.push(Level.near(r));   // a duck stream: many rafts
    }
    return rects;
  },

  // Get all hazard rects (enemies)
  getHazardRects() {
    const rects = [];
    for (const e of this.list) {
      if (e.getHazardRect) rects.push(Level.near(e.getHazardRect()));
    }
    return rects;
  },

  // Get one-way platforms specifically (need special collision)
  getOneWayRects() {
    return this.getSolidRects().filter(r => r.oneWay);
  },

  // Kill an enemy (stomp or wheel-throw). Bursts juice and removes it.
  kill(e) {
    if (e.dead) return;
    e.dead = true;
    const at = Level.near({ x: e.x, y: e.y, w: e.w || 0, h: e.h || 0 });
    const cx = at.x + at.w / 2;
    const cy = at.y + at.h / 2;
    Particles.burst(cx, cy, 14, 160, Tokens.rgba(Tokens.color.kill, 0.85), 0.35);
    Particles.burst(cx, cy, 6, 90, Tokens.rgba(Tokens.color.white, 0.6), 0.25);
    Camera.shake(4);
    Engine.hitstop(0.04);
    Audio.bounce();
    const i = this.list.indexOf(e);
    if (i >= 0) this.list.splice(i, 1);
  }
};

// ═══════════════════════════════════════════
// MOVING PLATFORM
// Moves between two points. Player rides it.
// ═══════════════════════════════════════════
class MovingPlatform {
  constructor({ x, y, w, h, toX, toY, speed, wait }) {
    this.startX = x; this.startY = y;
    this.endX = toX ?? x; this.endY = toY ?? y;
    this.w = w || 64; this.h = h || 12;
    this.speed = speed || 60;
    this.wait = wait || 0.5;
    this.x = x; this.y = y;
    this.prevX = x; this.prevY = y;
    this.t = 0;         // 0 = at start, 1 = at end
    this.dir = 1;       // 1 = going to end, -1 = going to start
    this.waitTimer = 0;
  }

  update(dt) {
    this.prevX = this.x;
    this.prevY = this.y;

    if (this.waitTimer > 0) {
      this.waitTimer -= dt;
      return;
    }

    const dx = this.endX - this.startX;
    const dy = this.endY - this.startY;
    const dist = Math.sqrt(dx * dx + dy * dy) || 1;
    const step = (this.speed / dist) * dt;

    this.t += this.dir * step;
    if (this.t >= 1) {
      this.t = 1; this.dir = -1; this.waitTimer = this.wait;
    } else if (this.t <= 0) {
      this.t = 0; this.dir = 1; this.waitTimer = this.wait;
    }

    this.x = this.startX + dx * this.t;
    this.y = this.startY + dy * this.t;
  }

  getSolidRect() {
    return {
      x: this.x, y: this.y, w: this.w, h: this.h,
      // Delta so player can ride the platform
      dx: this.x - this.prevX,
      dy: this.y - this.prevY,
      isMoving: true
    };
  }

  draw(ctx) {
    const theme = Level.getTheme();
    ctx.fillStyle = theme.tile[1];
    ctx.fillRect(this.x, this.y, this.w, this.h);
    ctx.fillStyle = theme.tile[2];
    ctx.fillRect(this.x + 1, this.y, this.w - 2, 2);
    // Subtle edge dots to show it moves
    ctx.fillStyle = Tokens.rgba(Tokens.color.white, 0.15);
    ctx.fillRect(this.x + 4, this.y + this.h / 2 - 1, 2, 2);
    ctx.fillRect(this.x + this.w - 6, this.y + this.h / 2 - 1, 2, 2);
  }
}

// ═══════════════════════════════════════════
// ONE-WAY PLATFORM
// Player passes through from below, lands on top.
// ═══════════════════════════════════════════
class OneWayPlatform {
  constructor({ x, y, w }) {
    this.x = x; this.y = y;
    this.w = w || 64; this.h = 8;
  }

  update(dt) {}

  getSolidRect() {
    return {
      x: this.x, y: this.y, w: this.w, h: this.h,
      oneWay: true,
    };
  }

  draw(ctx) {
    const theme = Level.getTheme();
    // Dashed/thin platform to visually signal one-way
    ctx.fillStyle = theme.tile[2];
    for (let dx = 0; dx < this.w; dx += 8) {
      ctx.fillRect(this.x + dx, this.y, 5, 3);
    }
    // Faint line underneath
    ctx.fillStyle = Tokens.rgba(Tokens.color.white, 0.06);
    ctx.fillRect(this.x, this.y + 3, this.w, 1);
  }
}

// ═══════════════════════════════════════════
// PATROL ENEMY
// Walks back and forth on platforms. Lethal on side contact;
// killed by a stomp from above or a unicycle wheel-throw.
// ═══════════════════════════════════════════
class PatrolEnemy {
  constructor({ x, y, range, speed }) {
    this.startX = x;
    this.x = x; this.y = y;
    this.w = 20; this.h = 20;
    this.range = range || 128;
    this.speed = speed || 50;
    this.dir = 1;
    this.animTimer = 0;
    this.dead = false;
  }

  update(dt) {
    this.x += this.dir * this.speed * dt;
    this.animTimer += dt;

    // Reverse at range limits
    if (this.x > this.startX + this.range) {
      this.x = this.startX + this.range;
      this.dir = -1;
    } else if (this.x < this.startX) {
      this.x = this.startX;
      this.dir = 1;
    }
  }

  getHazardRect() {
    // Slightly smaller than visual for forgiveness
    return { x: this.x + 2, y: this.y + 2, w: this.w - 4, h: this.h - 4 };
  }

  draw(ctx) {
    // Body
    ctx.fillStyle = Tokens.color.enemy;
    ctx.fillRect(this.x, this.y, this.w, this.h);
    // Lighter middle
    ctx.fillStyle = Tokens.color.enemyLight;
    ctx.fillRect(this.x + 2, this.y + 2, this.w - 4, this.h - 4);

    // Googly eyes (LBP-inspired!)
    const eyeX = this.dir > 0 ? this.x + this.w * 0.6 : this.x + this.w * 0.2;
    const eyeX2 = this.dir > 0 ? this.x + this.w * 0.35 : this.x + this.w * 0.45;
    // White
    ctx.fillStyle = Tokens.color.eyeWhite;
    ctx.beginPath();
    ctx.arc(eyeX, this.y + 7, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(eyeX2, this.y + 7, 3.5, 0, Math.PI * 2);
    ctx.fill();
    // Pupils (jiggle slightly)
    const jiggle = Math.sin(this.animTimer * 6) * 1;
    ctx.fillStyle = Tokens.color.eyePupil;
    ctx.beginPath();
    ctx.arc(eyeX + this.dir * 1.5, this.y + 7 + jiggle, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(eyeX2 + this.dir * 1, this.y + 7 + jiggle * 0.8, 1.5, 0, Math.PI * 2);
    ctx.fill();

    // Little legs animation
    const legOffset = Math.sin(this.animTimer * 10) * 2;
    ctx.fillStyle = Tokens.color.enemyDark;
    ctx.fillRect(this.x + 3, this.y + this.h, 3, 4 + legOffset);
    ctx.fillRect(this.x + this.w - 6, this.y + this.h, 3, 4 - legOffset);
  }
}

// ═══════════════════════════════════════════
// CAROUSEL HORSE
// Rides the deck round a loop level at Level.deckSpeed, bobbing on its pole.
// Its back is a bouncy one-way top, like a rubber duck: jump up through it,
// land on it and it squeaks you back up with the deck's carry (a press as you
// land is a big hop).
// ═══════════════════════════════════════════
class CarouselHorse {
  constructor({ x, y, w, amp, period, phase, floorY, ring }) {
    this.x = x;
    this.lowY = y;              // its back at the bottom of the bob
    this.w = w || 80; this.h = 8;
    this.amp = amp || 80;       // px it rises at the top of the bob
    this.period = period || 2.4;
    this.phase = phase || 0;
    this.floorY = floorY ?? y + 64;   // where the pole meets the deck
    this.ringAhead = 150;       // px ahead of its middle: where a pressed bounce peaks
    this.ringRise = 187;        // px from the bottom of the bob up to the catch area's top
    this.t = 0;
    this.y = this._bobY();
    this.prevY = this.y;
    // A brass ring hung from the canopy just ahead of this horse: it turns with
    // the horse but hangs at a fixed height (bobbing with it put it out of reach
    // whenever the horse moved during the hop). Its catch area is big, so a
    // pressed bounce from any height of the bob and anywhere on its back passes
    // through it; a deck jump tops out below it.
    if (ring) {
      this.ring = { x: 0, y: 0, w: 48, h: 80, collected: false };
      Level.rings.push(this.ring);
      this._placeRing();
    }
  }

  _placeRing() {
    const W = Level.levelWidth, dir = Math.sign(Level.deckSpeed) || 1;
    this.ring.x = ((this.x + this.w / 2 - this.ring.w / 2 + dir * this.ringAhead) % W + W) % W;
    this.ring.y = this.lowY - this.ringRise;
  }

  _bobY() {
    return this.lowY - this.amp * (0.5 - 0.5 * Math.cos(2 * Math.PI * this.t / this.period + this.phase));
  }

  update(dt) {
    this.t += dt;
    this.prevY = this.y;
    this.y = this._bobY();
    // Round the loop, kept in map space (Level.near finds the copy beside Poko).
    const W = Level.levelWidth;
    this.x = (((this.x + Level.deckSpeed * dt) % W) + W) % W;
    if (this.ring) this._placeRing();
  }

  getSolidRect() {
    return {
      x: this.x, y: this.y, w: this.w, h: this.h,
      oneWay: true,
      bounce: true,
      dy: this.y - this.prevY,
      carry: Level.deckSpeed,
    };
  }

  draw(ctx) {
    const [body, saddle, mane] = Tokens.color.horse;
    const dir = Math.sign(Level.deckSpeed) || 1;
    const cx = this.x + this.w / 2, top = this.y;
    const gallop = Math.sin(2 * Math.PI * this.t / this.period + this.phase);
    // Brass pole, from above the view down to the deck: the horse slides on it.
    ctx.strokeStyle = Tokens.color.brass;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(cx, Camera.y); ctx.lineTo(cx, this.floorY); ctx.stroke();
    // Ring B's arm: from this horse's pole out to the ring's string, so it reads as this horse's ring.
    if (this.ring && !this.ring.collected) {
      const rx = this.ring.x + this.ring.w / 2, armY = this.ring.y + this.ring.h / 2 - 34;
      if (Math.abs(rx - cx) < 400) {
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(cx, armY); ctx.lineTo(rx, armY); ctx.stroke();
      }
    }
    // Legs, tucked and stretched with the bob.
    ctx.strokeStyle = body;
    ctx.lineWidth = 4;
    for (const [lx, swing] of [[-20, 1], [-12, -1], [14, 1], [22, -1]]) {
      const x0 = cx + dir * lx;
      ctx.beginPath(); ctx.moveTo(x0, top + 14); ctx.lineTo(x0 + dir * swing * gallop * 6, top + 26); ctx.stroke();
    }
    // Body: its top edge is the surface Poko lands on.
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.ellipse(cx, top + 10, this.w / 2 - 8, 10, 0, 0, Math.PI * 2); ctx.fill();
    // Neck and head, reaching the way the deck turns.
    ctx.beginPath();
    ctx.moveTo(cx + dir * 18, top + 4);
    ctx.lineTo(cx + dir * 32, top - 14);
    ctx.lineTo(cx + dir * 42, top - 10);
    ctx.lineTo(cx + dir * 30, top + 10);
    ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx + dir * 40, top - 12, 8, 5, dir * 0.4, 0, Math.PI * 2); ctx.fill();
    // Mane and tail.
    ctx.strokeStyle = mane;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(cx + dir * 18, top + 2); ctx.lineTo(cx + dir * 31, top - 15); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - dir * 30, top + 6); ctx.quadraticCurveTo(cx - dir * 42, top + 8 + gallop * 3, cx - dir * 38, top + 20); ctx.stroke();
    // Saddle, and an eye.
    ctx.fillStyle = saddle;
    ctx.fillRect(cx - 10, top, 20, 5);
    ctx.fillStyle = Tokens.color.eyePupil;
    ctx.beginPath(); ctx.arc(cx + dir * 42, top - 13, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 1;
  }
}

// ═══════════════════════════════════════════
// DUCK STREAM
// Rubber ducks floating down a river at the current's speed, from x0 to x1.
// `gaps` (px, cycled) is the spacing between ducks; since they all drift
// together it never changes, so seen from a duck the river is a fixed row of
// stepping stones. Each duck is a bouncy one-way top: landing squeaks Poko
// back up (Player.duckBounce) and hands him the current (carry). A duck with a
// big gap ahead of it is pink: that's the one to press on.
// ═══════════════════════════════════════════
class DuckStream {
  constructor({ x0, x1, y, speed, gaps }) {
    this.x0 = x0; this.x1 = x1;
    this.y = y;                     // raft top (the duck's back) on calm water
    this.speed = speed || 120;      // + = downstream to the right
    this.gaps = gaps || [192];
    this.w = 64; this.h = 8;
    this.ducks = [];                // { x, t, big } — t only staggers the bob; big = a press-sized gap ahead
    this.gi = 0;                    // next gap in the cycle
    this.sinceSpawn = 0;            // px drifted since the last duck appeared
    this.t = 0;
    // Start with the river already full: drift a whole crossing's worth.
    this._spawn(0);
    const fill = Math.abs(this.x1 - this.x0) / Math.abs(this.speed);
    for (let s = 0; s < fill; s += 0.05) this._drift(0.05);
  }

  _spawn(ahead, big) {
    const dir = Math.sign(this.speed);
    this.ducks.push({ x: (dir > 0 ? this.x0 : this.x0 - this.w) + dir * ahead, t: Math.random() * 6, big });
  }

  _drift(dt) {
    const step = this.speed * dt;
    for (const d of this.ducks) d.x += step;
    // A duck is gone once its back end passes x1 (it drifts under the bank).
    const dir = Math.sign(this.speed);
    this.ducks = this.ducks.filter(d => (dir > 0 ? d.x < this.x1 : d.x + this.w > this.x1));
    this.sinceSpawn += Math.abs(step);
    const gap = this.gaps[this.gi % this.gaps.length];
    if (this.sinceSpawn >= gap) {
      this.sinceSpawn -= gap;
      this.gi++;
      this._spawn(this.sinceSpawn, gap > 200);   // carry the leftover so spacing stays exact
    }
  }

  update(dt) {
    for (const d of this.ducks) d.prevY = this._bobY(d);
    this.t += dt;
    this._drift(dt);
  }

  _bobY(d) {
    return this.y + Math.sin((this.t + d.t) * 3) * 1.5;
  }

  getSolidRects() {
    return this.ducks.map(d => {
      const y = this._bobY(d);
      return { x: d.x, y, w: this.w, h: this.h, oneWay: true, bounce: true, carry: this.speed, dy: y - (d.prevY ?? y) };
    });
  }

  draw(ctx) {
    const dir = Math.sign(this.speed) || 1;
    for (const d of this.ducks) {
      const [body, beak, shade] = d.big ? Tokens.color.duckBig : Tokens.color.duck;
      // Fade in and out at the ends, where they slip out from under the banks.
      const into = Math.abs(d.x - this.x0), left = Math.abs(this.x1 - d.x);
      ctx.globalAlpha = Math.max(0, Math.min(1, into / 24, left / 24));
      const top = this._bobY(d), cx = d.x + this.w / 2;
      ctx.fillStyle = shade;
      ctx.beginPath(); ctx.ellipse(cx, top + 9, this.w / 2, 7, 0, 0, Math.PI); ctx.fill();
      ctx.fillStyle = body;
      ctx.beginPath(); ctx.ellipse(cx, top + 7, this.w / 2 - 2, 8, 0, Math.PI, Math.PI * 2); ctx.fill();
      ctx.fillRect(cx - this.w / 2 + 2, top + 6, this.w - 4, 4);
      // Tail flick at the back, head and beak at the front (facing downstream).
      ctx.beginPath(); ctx.moveTo(cx - dir * (this.w / 2 - 2), top + 6); ctx.lineTo(cx - dir * (this.w / 2 + 5), top - 2); ctx.lineTo(cx - dir * (this.w / 2 - 8), top + 2); ctx.fill();
      const hx = cx + dir * (this.w / 2 - 12);
      ctx.beginPath(); ctx.arc(hx, top - 6, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = beak;
      ctx.beginPath(); ctx.moveTo(hx + dir * 6, top - 8); ctx.lineTo(hx + dir * 15, top - 5); ctx.lineTo(hx + dir * 6, top - 2); ctx.fill();
      ctx.fillStyle = Tokens.color.eyePupil;
      ctx.beginPath(); ctx.arc(hx + dir * 3, top - 9, 1.5, 0, Math.PI * 2); ctx.fill();
      if (d.big) {                      // a little up-arrow over its back: press here
        const ay = top - 22 + Math.sin(this.t * 6) * 2;
        ctx.fillStyle = body;
        ctx.beginPath(); ctx.moveTo(cx - 8, ay); ctx.lineTo(cx, ay - 9); ctx.lineTo(cx + 8, ay); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
}

// ═══════════════════════════════════════════
// TIN DUCK (shooting gallery)
// Rides a rail from x0 to x1, then pops back to x0, like a gallery conveyor.
// The spray or the lunge knocks it down (Player.checkTargets); the last one
// down lowers the drawbridge (Level.targetHit). Harmless to touch.
// ═══════════════════════════════════════════
class TinDuck {
  constructor({ x0, x1, y, speed, offset }) {
    this.x0 = x0; this.x1 = x1;
    this.y = y;                     // top of the duck; the rail runs under it
    this.w = 20; this.h = 22;
    this.speed = speed || 60;
    this.x = x0 + (offset || 0) % (x1 - x0);
    this.down = false;
    this.fall = 0;                  // 0..1 tipping over once hit
  }

  update(dt) {
    if (this.down) { this.fall = Math.min(1, this.fall + dt * 4); return; }
    this.x += this.speed * dt;
    if (this.x > this.x1 - this.w) this.x -= (this.x1 - this.x0 - this.w);
  }

  getTargetRect() {
    return this.down ? null : { x: this.x, y: this.y, w: this.w, h: this.h };
  }

  knock() {
    if (this.down) return;
    this.down = true;
    const at = Level.near({ x: this.x, y: this.y, w: this.w, h: this.h });
    Particles.burst(at.x + this.w / 2, at.y + this.h / 2, 12, 140, Tokens.rgba(Tokens.color.white, 0.8), 0.3);
    Camera.shake(2);
    Engine.hitstop(0.03);
    Audio.collect();
    Level.targetHit();
  }

  draw(ctx) {
    const [face, shade, target] = Tokens.color.tin;
    // The rail (every tin duck draws it; they share one).
    ctx.fillStyle = Tokens.color.brass;
    ctx.fillRect(this.x0, this.y + this.h, this.x1 - this.x0, 3);
    if (this.fall >= 1) return;
    // Tip backwards about the foot of the duck as it falls.
    ctx.save();
    ctx.translate(this.x + this.w / 2, this.y + this.h);
    ctx.rotate(-this.fall * Math.PI / 2);
    ctx.globalAlpha = 1 - this.fall * 0.6;
    ctx.fillStyle = shade;
    ctx.fillRect(-2, -4, 4, 4);                       // peg on the rail
    ctx.fillStyle = face;
    ctx.beginPath(); ctx.ellipse(0, -9, 10, 6, 0, 0, Math.PI * 2); ctx.fill();   // body
    ctx.beginPath(); ctx.arc(5, -17, 5, 0, Math.PI * 2); ctx.fill();             // head
    ctx.fillStyle = shade;
    ctx.beginPath(); ctx.moveTo(10, -18); ctx.lineTo(15, -16); ctx.lineTo(10, -14); ctx.fill();  // beak
    ctx.strokeStyle = target;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(-2, -9, 3.5, 0, Math.PI * 2); ctx.stroke();          // bullseye
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
  }
}

// ═══════════════════════════════════════════
// STRONGMAN (the high striker)
// One machine, every part moving on its own physics, LittleBigPlanet-style:
//   hanging  the hammer hangs over the top floor; riding through takes it
//            (Player.hauling: too heavy to steer or stop, all he can do is jump)
//   carried  on along the floor and over the trampoline, then off the edge. The
//            tower wall and the pole make a tunnel at any height, so he always
//            comes down on the plate. There the hammer strikes: the lever kicks
//            and the puck launches by the highest he got over the top floor,
//            with the camera riding along (Camera.focus).
//   flight   the puck rises, rings the bell if it reaches it (that opens the
//            goal), falls back and settles on the lever
//   return   the camera comes home, then Poko lets go of the hammer
//   open     he stands by the plate: right is the exit, left at the tower wall
//   flung    throws him back up to the top floor, the hammer back on its hook.
// The bell is never needed to leave. It's the bonus: it pays out the gem over it.
// The grade is the bounce: rolling over the trampoline is a WEAKLING, jumping
// onto it scores better, and a press as he lands pumps it and rings the bell.
// ═══════════════════════════════════════════
class Strongman {
  constructor({ hammerX, hammerY, grab, plateX0, plateX1, groundY, topY, retryX, trackX, bellY }) {
    Object.assign(this, { hammerX, hammerY, grab, plateX0, plateX1, groundY, topY, retryX, trackX, bellY });
    this.rollFrac = 0.15;        // how far up the pole no height at all would send the puck
    this.ringRise = 150;         // px over the top floor he must reach to ring
    this.peakY = topY;           // the highest his feet got while he held the hammer
    this.puckGravity = 600;      // px/s^2 — floaty, so the camera can ride along
    this.state = 'hanging';
    this.t = 0;
    this.timer = 0;              // return: time until Poko lets go
    this.dingTimer = 0;          // camera holds on the bell while > 0
    this.pivotX = (plateX0 + trackX) / 2;
    this.lever = 0; this.leverV = 0;       // beam angle (− = plate end down) and its spin
    this.puckRest = groundY - 14;          // puck centre, sitting on the lever's far end
    this.puckY = this.puckRest; this.puckV = 0; this.puckTop = this.puckY;
    this.bell = 0; this.bellV = 0;         // bell swing
    this.topple = 0; this.toppleV = 0;     // the dropped hammer falling over (0 upright → π/2 lying)
    this.dropX = 0;                        // where the hammer came down
    this.cam = { x: trackX, y: this.puckY };
    this.flingTime = 1.3;        // s to fly him from the plate back to the top floor
  }

  get bellBottom() { return this.bellY + 22; }

  update(dt) {
    this.t += dt;
    // Lever and bell are damped springs; the dropped hammer topples under gravity.
    this.leverV += (-60 * this.lever - 5 * this.leverV) * dt;
    this.lever += this.leverV * dt;
    this.bellV += (-30 * this.bell - 1.2 * this.bellV) * dt;
    this.bell += this.bellV * dt;
    if (this.state === 'return' || this.state === 'open') {
      if (this.topple < Math.PI / 2 || this.toppleV < 0) {
        this.toppleV += 9 * Math.sin(this.topple + 0.05) * dt;
        this.topple += this.toppleV * dt;
        if (this.topple >= Math.PI / 2) { this.topple = Math.PI / 2; this.toppleV = -this.toppleV * 0.3; }
      }
    }

    if (this.state === 'hanging') {
      if (!Player.dead && !Player.finished && aabb(Player, this.grab)) this._grab();
    } else if (this.state === 'carried') {
      if (!Player.hauling) { this.state = 'hanging'; return; }      // a restart took it away
      this.peakY = Math.min(this.peakY, Player.y + Player.h);
      if (Player.grounded && Player.y + Player.h > this.topY + 8) this._strike();
    } else if (this.state === 'flight') {
      this._puck(dt);
      if (this.dingTimer > 0) this.dingTimer -= dt;
      this.cam.y = this.dingTimer > 0 ? this.bellY + 60 : this.puckY;
      if (this.puckV === 0 && this.dingTimer <= 0) {
        this.state = 'return';
        this.timer = 0.6;
        Camera.focus = null;
      }
    } else if (this.state === 'return') {
      this.timer -= dt;
      if (this.timer <= 0) this._release();
    } else if (this.state === 'open') {
      if (Player.y < this.groundY - 200) this.state = 'hanging';    // a restart took him back up
      else if (Player.travelDir < 0 && !Player.parked && Player.grounded && Player.x <= this.plateX0 + 10) this._fling();
    } else if (this.state === 'flung') {
      this._flyHome(dt);
    }
  }

  _fling() {
    this.state = 'flung';
    this.timer = 0;
    this.flyFrom = { x: Player.x, y: Player.y };
    this.puckTop = this.puckRest;
    Player.flung = true;
    Player.vx = Player.vy = Player.carry = 0;
    Player.squash = 1.5;
    Camera.shake(6);
    Audio.jump();
    Particles.burst(Player.x + Player.w / 2, this.groundY, 24, 260, Tokens.rgba(Tokens.color.gold, 0.8), 0.5);
  }

  // Up the drop column first, then in over the top floor (he can't cut through
  // the tower), landing a run-up short of the trampoline.
  _flyHome(dt) {
    if (!Player.flung) { this.state = 'hanging'; return; }           // a restart took him away
    this.timer += dt;
    const k = Math.min(1, this.timer / this.flingTime);
    const up = Math.min(1, k / 0.7), over = Math.max(0, (k - 0.6) / 0.4);
    const toY = this.topY - Player.h;
    Player.y = this.flyFrom.y + (toY - 80 - this.flyFrom.y) * (1 - (1 - up) * (1 - up)) + 80 * over * over;
    Player.x = this.flyFrom.x + (this.retryX - this.flyFrom.x) * over * (2 - over);
    if (k >= 1) {
      this.state = 'hanging';
      Player.spawn(this.retryX, toY, Player.respawnRampTime);
      Player.respawning = false;
      Game.objectiveTimer = 6;
      Game.objective = Game.goalLine;
    }
  }

  _grab() {
    this.state = 'carried';
    this.peakY = this.topY;
    Player.hauling = true;
    Player.haulStop = this.trackX - 10;
    Player.parked = false;
    Player.slamming = false;
    Player.travelDir = Player.desiredDir = Input.runDir = 1;
    Player.vx = Math.abs(Player.vx);
    Player.runState = 'cruise';
    Player.squash = 0.8;
    Audio.grab();
    Camera.shake(2);
  }

  _strike() {
    this.dropX = Player.x + Player.w / 2;
    Player.vx = 0;
    Player.parked = true;
    this.topple = 0; this.toppleV = 0;
    Camera.shake(10);
    Engine.hitstop(0.08);
    Audio.land();
    Particles.burst(this.dropX, this.groundY, 24, 220, Tokens.rgba(Tokens.color.dust, 0.7), 0.4);
    this.state = 'flight';
    this.leverV = -9;                                               // plate end slams down
    this.puckY = this.puckRest;
    // Only his peak counts, measured from the top floor. No ceiling: past the bell
    // it just rings harder.
    const pole = this.puckRest - this.bellBottom;
    const rise = this.topY - this.peakY;
    const frac = this.rollFrac + (1 - this.rollFrac) * rise / this.ringRise;
    this.puckV = -Math.sqrt(2 * this.puckGravity * pole * frac);
    this.puckTop = this.puckY;
    this.cam.x = this.trackX;
    this.cam.y = this.puckY;
    Camera.focus = this.cam;
    Audio.bounce();
  }

  _puck(dt) {
    this.puckV += this.puckGravity * dt;          // + = down
    this.puckY += this.puckV * dt;
    this.puckTop = Math.min(this.puckTop, this.puckY);
    if (this.puckV < 0 && this.puckY - 6 <= this.bellBottom) {   // DING
      this.puckY = this.bellBottom + 6;
      this.puckV = -this.puckV * 0.3;
      this._ring();
    }
    if (this.puckV > 0 && this.puckY >= this.puckRest) {         // back on the lever
      this.puckY = this.puckRest;
      this.leverV += this.puckV * 0.004;                          // lands on the far end: plate end kicks up
      this.puckV = this.puckV > 150 ? -this.puckV * 0.25 : 0;
    }
  }

  _ring() {
    Level.bellRung = true;
    const gem = Level.collectibles.find(g => !g.collected && Math.abs(g.x - this.trackX) < 48 && g.y < this.bellY);
    if (gem) { gem.collected = true; Level.collectedCount++; Audio.collect(); }
    this.bellV = 7;
    this.dingTimer = 1.0;
    Engine.flash('white', 0.3);
    Camera.shake(5);
    Audio.checkpoint();
    for (let i = 0; i < 36; i++) {
      const a = Math.random() * Math.PI * 2, sp = 80 + Math.random() * 220;
      Particles.emit(this.trackX, this.bellY + 10, Math.cos(a) * sp, Math.sin(a) * sp,
        Tokens.color.carnival[i % Tokens.color.carnival.length], 0.6 + Math.random() * 0.5, 4.5);
    }
  }

  _release() {
    this.state = 'open';
    if (!Player.hauling) return;
    Player.hauling = false;
    Player.haulStop = Infinity;
    Player.vx = 0;
    Player.parked = true;                // standing by the plate: the choice is his
    Game.objective = this.retryLine;
    Game.objectiveTimer = 8;
  }

  get retryLine() {
    return [Level.bellRung ? 'DING! You rang the bell!' : 'Swing again for the bell, or head out', 'retry'];
  }

  // The hammer, its head centred at (hx, hy), the handle pointing at angle a
  // from straight up (clockwise). The grip is the handle's far end.
  _drawHammer(ctx, hx, hy, a) {
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(a);
    ctx.fillStyle = Tokens.color.plank[2];
    ctx.fillRect(-2, -38, 4, 34);                         // handle
    ctx.fillStyle = Tokens.color.tentRed;
    ctx.fillRect(-16, -9, 32, 18);                        // head
    ctx.fillStyle = Tokens.color.tentCream;
    ctx.fillRect(-16, -9, 5, 18);
    ctx.fillRect(11, -9, 5, 18);
    ctx.restore();
  }

  draw(ctx) {
    const top = this.bellBottom, rest = this.puckRest;
    // Track: a striped pole from the lever up to the bell, with the classic grades.
    for (let y = rest; y > top; y -= 32) {
      ctx.fillStyle = (Math.round((rest - y) / 32) & 1) ? Tokens.color.tentCream : Tokens.color.tentRed;
      ctx.fillRect(this.trackX - 5, Math.max(top, y - 32), 10, Math.min(32, y - top));
    }
    ctx.font = Tokens.font.xs;
    ctx.textAlign = 'left';
    for (const [f, label] of [[0.2, 'WEAKLING'], [0.45, 'NOT BAD'], [0.7, 'STRONG!'], [0.92, 'STRONGMAN!']]) {
      const y = rest - (rest - top) * f;
      const passed = this.puckTop <= y;
      ctx.fillStyle = passed ? Tokens.rgba(Tokens.color.gold, 0.95) : Tokens.rgba(Tokens.color.dust, 0.45);
      ctx.fillRect(this.trackX + 6, y - 1, 8, 2);
      ctx.fillText(label, this.trackX + 18, y + 4);
    }
    // Bell, swinging from its top.
    ctx.save();
    ctx.translate(this.trackX, this.bellY - 4);
    ctx.rotate(this.bell * 0.2);
    ctx.fillStyle = Tokens.color.goldBright;
    ctx.beginPath();
    ctx.moveTo(-14, 26); ctx.quadraticCurveTo(-14, 0, 0, 0); ctx.quadraticCurveTo(14, 0, 14, 26);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = Tokens.color.goldShade;
    ctx.fillRect(-17, 24, 34, 4);
    ctx.restore();
    if (this.dingTimer > 0) {
      ctx.font = Tokens.font.heading;
      ctx.textAlign = 'center';
      ctx.fillStyle = Tokens.rgba(Tokens.color.charged, Math.min(1, this.dingTimer * 2));
      ctx.fillText('DING!', this.trackX, this.bellY - 18 - (1 - this.dingTimer) * 20);
    }
    // The way back up, on the tower wall: a spring and an arrow.
    if (this.state === 'open') {
      const sx = this.plateX0 + 4, a = 0.55 + 0.45 * Math.sin(this.t * 5);
      ctx.fillStyle = Tokens.color.brass;
      for (let i = 0; i < 4; i++) ctx.fillRect(sx, this.groundY - 14 - i * 8, 14, 3);
      ctx.fillStyle = Tokens.rgba(Tokens.color.gold, a);
      ctx.beginPath();
      ctx.moveTo(sx - 2, this.groundY - 54); ctx.lineTo(sx + 7, this.groundY - 68); ctx.lineTo(sx + 16, this.groundY - 54);
      ctx.closePath(); ctx.fill();
    }
    // Puck.
    ctx.fillStyle = Tokens.color.clownNose;
    ctx.fillRect(this.trackX - 9, this.puckY - 6, 18, 12);
    // Lever: a beam on a pivot, the plate at its near end.
    ctx.save();
    ctx.translate(this.pivotX, this.groundY - 6);
    ctx.rotate(this.lever);
    const half = this.trackX - this.pivotX + 12;
    ctx.fillStyle = Tokens.color.plank[1];
    ctx.fillRect(-half, -3, half * 2, 6);
    ctx.fillStyle = Tokens.color.brass;
    ctx.fillRect(this.plateX0 - this.pivotX, -6, this.plateX1 - this.plateX0, 6);
    ctx.restore();
    ctx.fillStyle = Tokens.color.plank[0];
    ctx.beginPath();
    ctx.moveTo(this.pivotX, this.groundY - 6); ctx.lineTo(this.pivotX - 10, this.groundY); ctx.lineTo(this.pivotX + 10, this.groundY);
    ctx.closePath(); ctx.fill();
    // Hammer.
    if (this.state === 'hanging') {
      const sway = Math.sin(this.t * 1.3) * 0.08;
      const hookY = this.hammerY - 34;
      ctx.strokeStyle = Tokens.rgba(Tokens.color.dust, 0.6);
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(this.hammerX, Camera.y); ctx.lineTo(this.hammerX, hookY); ctx.stroke();
      this._drawHammer(ctx, this.hammerX + Math.sin(sway) * 34, hookY + Math.cos(sway) * 34, -sway);
    } else if (this.state === 'carried') {
      this._drawHammer(ctx, Player.x + Player.w / 2, Player.y - 18, Math.PI + Math.sin(this.t * 20) * 0.05);
    } else {
      this._drawHammer(ctx, this.dropX, this.groundY - 15, this.topple);
    }
    ctx.textAlign = 'left';
  }
}

// ═══════════════════════════════════════════
// TRAPEZE
// A bar on ropes from (x, y), and a real pendulum: it hangs still until someone
// flies into it. Poko keeps his momentum: his speed along the swing starts it, and
// part of the rest of his speed (a fall, say) goes in too, so a faster, steeper
// catch swings bigger, and flying in the other way swings the other way. Hanging
// on costs nothing: a swing keeps its energy until he lets go. Holding left or
// right throws his weight that way, like a rope swing: in time with the swing it
// builds, against it it kills. A press lets go with the bar's real velocity plus
// a pop; DOWN just drops him.
// ═══════════════════════════════════════════
class Trapeze {
  constructor({ x, y, len, wide }) {
    this.x = x; this.y = y;
    this.len = len || 192;
    this.wide = wide || 34;          // px either side of the ropes he can catch from
    this.rideLen = this.len;         // how far down the rope he is: he slides to the bar
    this.gravity = 1300;             // px/s^2 — the rise of Poko's own jump, so a swing matches it
    this.emptyDamp = 0.8;            // 1/s — an empty bar settles back to hanging still
    this.keepShare = 0.5;            // how much of his speed across the swing goes into it anyway
    this.popSpeed = 300;             // px/s up on letting go
    this.pushAccel = 520;            // px/s^2 along the swing while he holds a direction
    this.angle = 0;                  // radians from straight down, + = forward (right)
    this.spin = 0;                   // radians/s
    this.cooldown = 0;               // after letting go, so he doesn't catch it again at once
    this._place();
  }

  _place() {
    this.barX = this.x + Math.sin(this.angle) * this.len;
    this.barY = this.y + Math.cos(this.angle) * this.len;
  }

  update(dt) {
    if (this.cooldown > 0) this.cooldown -= dt;
    this.spin -= (this.gravity / this.len) * Math.sin(this.angle) * dt;
    if (Player.swinging !== this) this.spin -= this.spin * this.emptyDamp * dt;
    const was = this.angle;
    this.angle += this.spin * dt;
    if (Player.swinging === this && this._riderInSolid()) { this.angle = was; this.spin *= -0.4; }
    this._place();
    this.rideLen = Math.min(this.len, this.rideLen + 500 * dt);
    if (this.cooldown <= 0 && !Player.swinging && !Player.grounded && !Player.dead && !Player.finished && !Player.hauling && this._touching()) this._catch();
  }

  // Throwing his weight fades out as the rope nears level: he can swing as big as
  // he likes, but his weight alone won't take the bar over the top.
  push(dir, dt) {
    if (!dir) return;
    const reach = Math.max(0, 1 - Math.pow(Math.abs(this.angle) / (Math.PI / 2), 2));
    this.spin += dir * this.pushAccel * (dir * this.angle > 0 ? reach : 1) / this.len * dt;
  }

  // A wall or ledge stops the swing: the rope never drags him through a tile.
  _riderInSolid() {
    const T = Level.tileSize, x = this.riderX, y = this.riderY - 4;
    for (const [px, py] of [[x - Player.w / 2, y], [x + Player.w / 2, y], [x - Player.w / 2, y + Player.h], [x + Player.w / 2, y + Player.h]]) {
      if (Level._isSolid(Math.floor(py / T), Math.floor(px / T))) return true;
    }
    return false;
  }

  // Anywhere on the ropes or the bar: flying in high still catches it.
  _touching() {
    const px = Player.x + Player.w / 2, py = Player.y + Player.h / 2;
    if (py < this.y || py > this.barY + 30) return false;
    return Math.abs(px - (this.x + Math.tan(this.angle) * (py - this.y))) < this.wide;
  }

  get riderX() { return this.x + Math.sin(this.angle) * this.rideLen; }
  get riderY() { return this.y + Math.cos(this.angle) * this.rideLen; }

  // He takes the bar where he meets it, so the rope is at his angle, and his
  // velocity becomes the swing.
  _catch() {
    const dx = Player.x + Player.w / 2 - this.x, dy = Player.y - this.y;
    this.rideLen = Math.min(this.len, Math.hypot(dx, dy));
    this.angle = Math.asin(Math.max(-1, Math.min(1, dx / this.rideLen)));
    const c = Math.cos(this.angle), n = Math.sin(this.angle);
    const along = Player.vx * c - Player.vy * n;              // his speed along the swing
    const whole = Math.hypot(Player.vx, Player.vy);
    const sign = Math.sign(along) || Math.sign(Player.vx) || Player.travelDir;
    this.spin = sign * (Math.abs(along) + (whole - Math.abs(along)) * this.keepShare) / this.len;
    this._place();
    Player.swinging = this;
    Player.parked = false;
    Player.slamming = false;
    Player.vx = Player.vy = Player.carry = 0;
    Player.squash = 0.8;
    Audio.grab();
  }

  // The bar's velocity (px/s).
  get barSpeed() { return Math.cos(this.angle) * this.len * this.spin; }
  get barRise() { return -Math.sin(this.angle) * this.len * this.spin; }

  letGo() {
    this.cooldown = 0.6;
    Player.swinging = null;
  }

  throwPlayer() {
    const vx = this.barSpeed;
    const dir = Math.sign(vx) || Player.travelDir;
    const vy = this.barRise - this.popSpeed;
    this.letGo();
    Input.runDir = dir;
    Object.assign(Player, {
      travelDir: dir, desiredDir: dir, runState: 'cruise', rampT: 1, turnRecover: false,
      vx, vy, coyoteTimer: 0, airTop: Player.y, squash: 1.3,
    });
    Input.consumeJump();
    Audio.jump();
  }

  draw(ctx) {
    ctx.strokeStyle = Tokens.rgba(Tokens.color.dust, 0.7);
    ctx.lineWidth = 2;
    for (const off of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(this.x + off * 8, this.y); ctx.lineTo(this.barX + off * (this.wide - 18), this.barY); ctx.stroke();
    }
    ctx.lineWidth = 1;
    ctx.fillStyle = Tokens.color.brass;
    ctx.fillRect(this.x - 14, this.y - 4, 28, 6);
    ctx.fillRect(this.barX - this.wide + 14, this.barY - 2, (this.wide - 14) * 2, 5);
    ctx.fillStyle = Tokens.color.tentRed;
    ctx.fillRect(this.barX - 6, this.barY - 2, 12, 5);
  }
}

// ═══════════════════════════════════════════
// TRAMPOLINE
// A one-way bounce pad that gives back the height Poko fell (Player.trampReturn
// of it, or trampPump with a press as he lands). In a pit it's a safety net
// that bounces him back up to the ledge he missed; pumped, it can launch him
// far higher than he started. On a floor it's a run-up (the Strongman's top).
// ═══════════════════════════════════════════
class Trampoline {
  constructor({ x, y, w, leg }) {
    this.x = x; this.y = y;
    this.w = w || 96; this.h = 8;
    this.leg = leg || 8;        // px of frame down to whatever it stands on
    this.sag = 0;               // the bed dips when he lands and springs back
  }

  update(dt) {
    if (Player.trampDrop > 0 && Player.x + Player.w > this.x && Player.x < this.x + this.w &&
        Math.abs(Player.y + Player.h - this.y) < 2) this.sag = 1;
    this.sag = Math.max(0, this.sag - dt * 5);
  }

  getSolidRect() {
    return { x: this.x, y: this.y, w: this.w, h: this.h, oneWay: true, bounce: true, elastic: true, carry: 0 };
  }

  draw(ctx) {
    const dip = Math.sin(this.sag * Math.PI) * 6;
    // Legs every few tiles down to the floor beneath.
    ctx.fillStyle = Tokens.color.plank[1];
    for (let lx = this.x + 6; lx < this.x + this.w - 4; lx += 64) ctx.fillRect(lx, this.y + 4, 4, this.leg);
    ctx.fillRect(this.x + this.w - 10, this.y + 4, 4, this.leg);
    // Striped bed (red / cream), dipping in the middle when he lands.
    for (let bx = 0; bx < this.w; bx += 16) {
      const mid = 1 - Math.abs((bx + 8) / this.w * 2 - 1);
      ctx.fillStyle = (bx / 16) & 1 ? Tokens.color.tentCream : Tokens.color.tentRed;
      ctx.fillRect(this.x + bx, this.y + dip * mid, Math.min(16, this.w - bx), 6);
    }
    ctx.fillStyle = Tokens.color.brass;
    ctx.fillRect(this.x - 2, this.y - 1, 4, 8);
    ctx.fillRect(this.x + this.w - 2, this.y - 1, 4, 8);
  }
}

// ═══════════════════════════════════════════
// LION ACT (the finale, one machine like the Strongman)
// A lion on a bouncy ball, a whip, a tamer shouting orders, his food bowl, a
// lever that doesn't work and a cage on a chain. The stages only ever go forward,
// and dying keeps them:
//   0 stun    bounce on his head once: dazed
//   1 push    roll the heavy bowl to the mark in the middle of the ring (~20s). He
//             chases up the ramps, so he can be lured away; a stomp buys more time
//   2 lever   from now on he takes breaks to eat, and only feels a stomp while eating
//   3 chain   the lever is stuck! Ride a ramp up and hit the chain
//   4 caged   the cage comes down on him, the crowd cheers, the job offer.
// The lever is a red herring: the chain works from stage 2 on. It only lets go
// when he's dazed at his bowl, right under the cage.
// ═══════════════════════════════════════════
class LionAct {
  constructor({ floorY, x0, x1, targetX, bowlX, leverX, tamerX, cageTopY }) {
    Object.assign(this, { floorY, x0, x1, targetX, leverX, tamerX, cageTopY });
    this.stage = 0;
    this.t = 0;
    // Lion: (x, y) is the ball's centre.
    this.ballR = 16;
    this.bodyH = 26;
    this.bodyW = 26;
    this.gravity = 1100;
    this.hops = [280, 280, 400];  // bounce speeds in turn: low enough that a jump clears his head; every third is big
    this.hop = 0;
    this.chaseSpeed = 120;
    this.backOffTime = 2.5;       // s after Poko respawns that he's harmless and heading home
    this.backOff = 0;
    this.state = 'chase';         // chase | toBowl | eating | dazed | caged
    this.x = (x0 + x1) / 2 + 200;
    this.y = floorY - this.ballR;
    this.vx = 0; this.vy = 0;
    this.face = -1;
    this.timer = 0;
    this.chaseFor = 6;            // s between his breaks to eat
    this.eatFor = 4;              // s a break lasts
    this.firstDaze = 4;           // s, the opening stomp
    this.bowlDaze = 10;           // s, enough to reach the chain from the bowl
    this.stompLock = 0;
    // Whip: wind up, then a lash that reaches out the way he's facing.
    this.whip = 'idle';           // idle | windup | lash
    this.whipT = 1.5;
    this.whipRange = 170;
    this.whipReach = 100;
    this.windupTime = 0.6;
    this.lashTime = 0.25;
    this.whipRest = 1.5;
    // Bowl: heavy. It creeps up to pushSpeed and stops soon after he does.
    this.bowl = { x: bowlX, y: floorY - 22, w: 56, h: 22, v: 0 };
    this.pushSpeed = 14;          // px/s: the distance from bowlX to the mark takes ~20s
    this.pushAccel = 10;
    this.pushDrag = 30;
    this.placed = false;
    this.pushing = 0;
    // Lever, chain, cage.
    this.lever = { x: leverX, y: floorY - 44, w: 24, h: 44, pulled: false };
    this.leverShake = 0;
    this.chainX = targetX;
    this.chainTimer = 0;          // rattle / cooldown after a useless hit
    this.chainShake = 0;
    this.cageW = 140;
    this.cageH = 110;
    this.cageY = cageTopY;
    this.cageVy = 0;
    this.falling = false;
    this.endT = 0;
    this.nagT = 0;
    this.said = null;
  }

  get headY() { return this.y - this.ballR - this.bodyH; }
  get rect() { return { x: this.x - this.ballR, y: this.headY, w: this.ballR * 2, h: this.ballR * 2 + this.bodyH }; }
  get bowlCentre() { return this.bowl.x + this.bowl.w / 2; }
  get chainRect() { return { x: this.chainX - 28, y: 0, w: 56, h: this.cageTopY }; }
  get underCage() { return this.placed && Math.abs(this.x - this.targetX) < this.cageW / 2; }

  // The tamer's line: it stays up (in the HUD and his bubble) until the next one.
  _say(line, hint) {
    this.said = line;
    Game.objective = Game.goalLine = [line, hint];
    Game.objectiveTimer = 1e6;
    this.nagT = 0;
  }

  // A quick aside, then back to the standing order.
  _nag(line) {
    this.said = line;
    Game.objective = [line, Game.goalLine && Game.goalLine[1]];
    Game.objectiveTimer = 1e6;
    this.nagT = 2.5;
  }

  update(dt) {
    this.t += dt;
    if (this.said === null) this._say('Bounce on his head to stun him!', 'stomp');
    if (this.nagT > 0) {
      this.nagT -= dt;
      if (this.nagT <= 0 && Game.goalLine) { this.said = Game.goalLine[0]; Game.objective = Game.goalLine; }
    }
    this.leverShake = Math.max(0, this.leverShake - dt * 2);
    this.chainShake = Math.max(0, this.chainShake - dt * 2);
    if (this.chainTimer > 0) this.chainTimer -= dt;
    if (this.stompLock > 0) this.stompLock -= dt;
    if (Player.dead) this.backOff = this.backOffTime;
    else if (this.backOff > 0) this.backOff -= dt;
    this._updateBowl(dt);
    this._updateLion(dt);
    if (this.stage < 4) {
      this._touchLion();
      this._touchLever();
      this._touchChain();
    }
    this._updateCage(dt);
  }

  // ── Bowl: Poko rolling into its side shoves it; the wheel spins against the weight.
  _updateBowl(dt) {
    const b = this.bowl;
    let dir = 0;
    if (!this.placed && !Player.dead && !Player.finished && !Player.hauling) {
      const feet = Player.y + Player.h;
      if (Player.x + Player.w > b.x && Player.x < b.x + b.w && feet > b.y + 6 && Player.y < b.y + b.h) {
        const side = Player.x + Player.w / 2 < b.x + b.w / 2 ? -1 : 1;
        Player.x = side < 0 ? b.x - Player.w : b.x + b.w;
        if (Player.vx * side < 0) {
          dir = -side;
          Player.vx = b.v;
        }
      }
    }
    this.pushing = dir;
    if (dir) {
      b.v = approach(b.v, dir * this.pushSpeed, this.pushAccel * dt);
      if (Math.random() < dt * 20) {
        Particles.emit(Player.x + Player.w / 2, this.floorY, -dir * (30 + Math.random() * 60), -(10 + Math.random() * 40), Tokens.rgba(Tokens.color.dust, 0.4), 0.25);
      }
    } else {
      b.v = approach(b.v, 0, this.pushDrag * dt);
    }
    if (this.placed) return;
    b.x = Math.max(this.x0, Math.min(this.x1 - b.w, b.x + b.v * dt));
    if (Math.abs(this.bowlCentre - this.targetX) < 2) this._bowlPlaced();
  }

  _bowlPlaced() {
    const b = this.bowl;
    this.placed = true;
    b.x = this.targetX - b.w / 2;
    b.v = 0;
    this.stage = 2;
    this.timer = this.chaseFor;
    Audio.checkpoint();
    Camera.shake(4);
    Particles.burst(this.targetX, this.floorY - 10, 24, 180, Tokens.rgba(Tokens.color.gold, 0.8), 0.4);
    this._say('That\'s the spot! Now hit the lever for his cage!', 'lever');
  }

  // ── Lion ──
  _updateLion(dt) {
    if (this.state === 'caged') {
      this.y = this.floorY - this.ballR;
      return;
    }
    if (this.state === 'dazed') {
      this.vx = 0;
      this._fall(dt, 0);
      this.timer -= dt;
      if (this.timer <= 0) this._wake();
      return;
    }
    if (this.state === 'eating') {
      this.vx = 0;
      this._fall(dt, 0);
      this.timer -= dt;
      if (this.timer <= 0) {
        this.state = 'chase';
        this.timer = this.chaseFor;
      }
      return;
    }
    if (this.state === 'toBowl') {
      const dx = this.targetX - this.bowl.w / 2 - this.ballR - this.x;
      this.face = 1;
      this.vx = Math.abs(dx) < 4 ? 0 : Math.sign(dx) * 240;
      this._fall(dt, this.vx === 0 ? 0 : 240);
      if (this.vx === 0 && this.y >= this.floorY - this.ballR - 1) {
        this.state = 'eating';
        this.timer = this.eatFor;
        this.whip = 'idle';
      }
      return;
    }
    // Poko just died: back to the middle, so the ramp he respawns on is never camped.
    if (this.backOff > 0) {
      const home = this.targetX - this.x;
      this.vx = Math.abs(home) < 8 ? 0 : Math.sign(home) * 240;
      if (this.vx) this.face = Math.sign(this.vx);
      this.whip = 'idle';
      this._fall(dt, null);
      return;
    }
    // Chase: he drifts after Poko, hop by hop, and lashes when he's in range.
    const dx = Player.x + Player.w / 2 - this.x;
    if (Math.abs(dx) > 24) this.face = Math.sign(dx);
    const slow = this.whip === 'windup' ? 0.35 : 1;
    this.vx = (Math.abs(dx) > 24 ? Math.sign(dx) : 0) * this.chaseSpeed * slow;
    this._fall(dt, null);
    this._updateWhip(dt, dx);
    if (this.placed) {
      this.timer -= dt;
      if (this.timer <= 0 && this.whip !== 'lash') {
        this.state = 'toBowl';
        this.whip = 'idle';
      }
    }
  }

  // What his ball rolls on: the ring's floor, the ramps and the ledges at their tops.
  _groundAt(x) {
    const ramp = Level.rampAt(x);
    if (ramp) return Level.rampY(ramp, x);
    const T = Level.tileSize, col = Math.floor(x / T);
    let row = Math.round(this.floorY / T);
    while (Level._isSolid(row - 1, col)) row--;
    return row * T;
  }

  // hop: the speed to bounce at (0 = settle on the floor, null = his next in turn).
  _fall(dt, hop) {
    this.vy += this.gravity * dt;
    this.y += this.vy * dt;
    const wall = Level.tileSize + this.ballR;
    this.x = Math.max(wall, Math.min(Level.levelWidth - wall, this.x + this.vx * dt));
    const rest = this._groundAt(this.x) - this.ballR;
    if (this.y >= rest) {
      this.y = rest;
      if (hop === 0) { this.vy = 0; return; }
      this.vy = -(hop !== null ? hop : this.hops[this.hop++ % this.hops.length]);
    }
  }

  _updateWhip(dt, dx) {
    this.whipT -= dt;
    if (this.whip === 'idle') {
      if (this.whipT <= 0 && !Player.dead && Math.abs(dx) < this.whipRange && Math.abs(Player.y - this.y) < 90) {
        this.whip = 'windup';
        this.whipT = this.windupTime;
      }
    } else if (this.whip === 'windup') {
      if (this.whipT <= 0) {
        this.whip = 'lash';
        this.whipT = this.lashTime;
        Audio.bounce();
      }
    } else if (this.whipT <= 0) {
      this.whip = 'idle';
      this.whipT = this.whipRest;
    }
  }

  get whipRect() {
    if (this.whip !== 'lash') return null;
    const y = this.y - this.ballR - this.bodyH / 2 - 8;
    return { x: this.face > 0 ? this.x : this.x - this.whipReach, y, w: this.whipReach, h: 28 };
  }

  _wake() {
    this.state = 'chase';
    this.timer = this.chaseFor;
    this.whip = 'idle';
    this.whipT = 1;
    this.vy = -this.hops[0];
    if (this.stage >= 2) this._nag(this.stage === 3 ? 'He\'s up! Catch him at his bowl again!' : 'He\'s up!');
  }

  _daze(time) {
    this.state = 'dazed';
    this.timer = time;
    this.whip = 'idle';
    this.vy = Math.max(this.vy, 0);
    Camera.shake(5);
    Audio.grab();
    Particles.burst(this.x, this.headY, 16, 170, Tokens.rgba(Tokens.color.goldBright, 0.9), 0.4);
  }

  // Poko against the lion: the head stomps, the rest of him (while he's up and
  // about) and the whip kill. Sprays bounce off: he's not a patrol.
  _touchLion() {
    if (Player.dead || Player.respawning || Player.finished) return;
    const r = this.rect, feet = Player.y + Player.h;
    const overX = Player.x + Player.w > r.x && Player.x < r.x + r.w;
    if (Player.vy >= 0 && overX && feet >= r.y - 6 && feet <= r.y + r.h * 0.5 && this.stompLock <= 0) {
      this.stompLock = 0.3;
      Player.vy = -340;
      Player.grounded = false;
      Player.squash = 1.3;
      Player.slamming = false;
      if (Player.parked) Player._rollOn(Player.travelDir);
      Audio.bounce();
      this._stomped();
      return;
    }
    const s = Player.hazardShrink;
    const body = { x: Player.x + s, y: Player.y + s, w: Player.w - s * 2, h: Player.h - s * 2 };
    if ((this.state === 'chase' || this.state === 'toBowl') && aabb(body, r) && this.stompLock <= 0 && this.backOff <= 0) { Player.die(); return; }
    const lash = this.whipRect;
    if (lash && aabb(body, lash)) Player.die();
  }

  _stomped() {
    if (this.state === 'eating') {
      this._daze(this.bowlDaze);
      this._say('He\'s dazed! Ride a ramp up top and hit that chain!', 'chain');
    } else if (this.stage === 0 && this.state === 'chase') {
      this._daze(this.firstDaze);
      this.stage = 1;
      this._say('Now push his bowl onto the mark in the middle!', 'push');
    } else if (this.stage === 1 && this.state === 'chase') {
      this._daze(this.firstDaze);       // buys time to push, as often as he can land it
    } else if (this.stage >= 2 && this.state !== 'dazed') {
      this._nag('He only feels it while he\'s eating!');
    }
  }

  _touchLever() {
    const l = this.lever;
    if (Player.dead || !aabb(Player, l)) return;
    if (this.stage === 2 && !l.pulled) {
      l.pulled = true;
      this.leverShake = 1;
      this.stage = 3;
      Audio.land();
      Camera.shake(3);
      this._say(this.state === 'dazed' ? 'It\'s stuck! Up top, hit the chain, quick!' : 'It\'s stuck! Stomp him eating, then hit the chain up top!', 'chain');
    } else if (this.stage >= 3 && this.leverShake <= 0) {
      this.leverShake = 1;
    }
  }

  _touchChain() {
    if (Player.dead || this.falling || this.chainTimer > 0 || !aabb(Player, this.chainRect)) return;
    this.chainShake = 1;
    this.chainTimer = 1;
    Audio.land();
    Camera.shake(3);
    if (this.state === 'dazed' && this.underCage) {
      this.falling = true;
      this.stage = 4;
      this.timer = 99;              // he stays dazed until it lands
      Audio.levelComplete();
      Engine.flash('white', 0.3);
      Particles.burst(this.chainX, this.cageTopY, 30, 240, Tokens.rgba(Tokens.color.brass, 0.9), 0.5);
      Camera.focus = { x: this.targetX, y: this.floorY - 170 };
    } else if (!this.placed) {
      this._nag('Not yet! He\'s got to be under it: get that bowl on the mark!');
    } else {
      this._nag('Not yet! Stomp him while he\'s eating, or he\'ll dodge it!');
    }
  }

  _updateCage(dt) {
    if (this.falling) {
      this.cageVy += 1800 * dt;
      this.cageY += this.cageVy * dt;
      if (this.cageY + this.cageH >= this.floorY) {
        this.cageY = this.floorY - this.cageH;
        this.falling = false;
        this.state = 'caged';
        this.endT = 0;
        Camera.shake(14);
        Engine.hitstop(0.1);
        Audio.land();
        Player.finish(false);
        this._confetti();
        this._say('You did it! You saved the crowd!');
      }
    }
    if (this.state !== 'caged') return;
    this.endT += dt;
    if (this.endT < 3 && Math.random() < dt * 30) this._confetti(1);
    if (this.endT >= 3.5 && this.said !== this._jobLine) this._say(this._jobLine);
    if (this.endT >= 8 && Game.state === 'playing') {
      Camera.focus = null;
      Game.recordLevelDone();
      Game.state = 'levelComplete';
      Game.timer = 0;
    }
  }

  get _jobLine() { return 'Thank you, Poko! How\'d you like a job? Assistant manager!'; }

  _confetti(n = 40) {
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4, sp = 120 + Math.random() * 300;
      Particles.emit(this.targetX + (Math.random() - 0.5) * 500, this.floorY - 60, Math.cos(a) * sp, Math.sin(a) * sp,
        Tokens.color.carnival[(Math.random() * Tokens.color.carnival.length) | 0], 0.7 + Math.random() * 0.6, 4.5);
    }
  }

  // The bowl's top is one-way: he can hop onto it and off.
  getSolidRect() {
    const b = this.bowl;
    return { x: b.x, y: b.y, w: b.w, h: 8, oneWay: true, carry: 0 };
  }

  // ── Drawing ──
  draw(ctx) {
    this._drawCrowd(ctx);
    // The mark on the floor, until the bowl is on it.
    if (!this.placed) {
      const a = 0.5 + 0.4 * Math.sin(this.t * 4);
      ctx.fillStyle = Tokens.rgba(Tokens.color.gold, a);
      ctx.fillRect(this.targetX - 34, this.floorY - 3, 68, 3);
      ctx.fillRect(this.targetX - 2, this.floorY - 16, 4, 13);
      ctx.beginPath();
      ctx.moveTo(this.targetX - 9, this.floorY - 14); ctx.lineTo(this.targetX + 9, this.floorY - 14); ctx.lineTo(this.targetX, this.floorY - 4);
      ctx.closePath(); ctx.fill();
    }
    this._drawLever(ctx);
    this._drawTamer(ctx);
    this._drawBowl(ctx);
    this._drawLion(ctx);
    this._drawCage(ctx);
  }

  _drawCrowd(ctx) {
    const cheering = this.state === 'caged';
    const rate = cheering ? 10 : 6;
    ctx.fillStyle = Tokens.color.plank[0];
    ctx.fillRect(this.x0 - 16, this.floorY - 190, this.x1 - this.x0 + 32, 8);
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 28; i++) {
        const x = this.x0 + 8 + i * ((this.x1 - this.x0 - 16) / 27) + (row & 1) * 12;
        const bob = Math.abs(Math.sin(this.t * rate + i * 1.7 + row)) * (cheering ? 14 : 4);
        const y = this.floorY - 170 + row * 34 - bob;
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = Tokens.color.carnival[(i + row * 2) % Tokens.color.carnival.length];
        ctx.fillRect(x - 7, y + 6, 14, 18);
        ctx.fillStyle = Tokens.color.tentCream;
        ctx.fillRect(x - 5, y - 4, 10, 10);
        if (cheering && i % 3 === 0) ctx.fillRect(x + 7, y - 8, 3, 14);
      }
    }
    ctx.globalAlpha = 1;
  }

  _drawBowl(ctx) {
    const b = this.bowl;
    ctx.fillStyle = Tokens.color.tentRed;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y + 4); ctx.lineTo(b.x + b.w, b.y + 4); ctx.lineTo(b.x + b.w - 8, b.y + b.h); ctx.lineTo(b.x + 8, b.y + b.h);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = Tokens.color.tentCream;
    ctx.fillRect(b.x - 2, b.y, b.w + 4, 5);
    ctx.fillStyle = Tokens.color.clownNose;                        // the steak
    ctx.fillRect(b.x + 14, b.y - 6, 28, 7);
    ctx.fillStyle = Tokens.color.tentCream;
    ctx.fillRect(b.x + 20, b.y - 5, 5, 3);
  }

  _drawLever(ctx) {
    const l = this.lever, cx = l.x + l.w / 2;
    ctx.fillStyle = Tokens.color.plank[1];
    ctx.fillRect(l.x - 4, this.floorY - 10, l.w + 8, 10);
    const wobble = Math.sin(this.t * 30) * 0.15 * this.leverShake;
    const lean = (l.pulled ? 0.25 : -0.45) + wobble;
    ctx.save();
    ctx.translate(cx, this.floorY - 8);
    ctx.rotate(lean);
    ctx.fillStyle = Tokens.color.brass;
    ctx.fillRect(-2, -36, 4, 36);
    ctx.fillStyle = Tokens.color.tentRed;
    ctx.beginPath(); ctx.arc(0, -38, 6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    if (this.stage === 2) {
      const a = 0.55 + 0.45 * Math.sin(this.t * 5);
      ctx.fillStyle = Tokens.rgba(Tokens.color.gold, a);
      ctx.beginPath();
      ctx.moveTo(cx - 8, l.y - 20); ctx.lineTo(cx + 8, l.y - 20); ctx.lineTo(cx, l.y - 8);
      ctx.closePath(); ctx.fill();
    }
  }

  _drawTamer(ctx) {
    const x = this.tamerX, y = this.floorY, shout = Math.abs(Math.sin(this.t * 7)) > 0.5;
    ctx.fillStyle = Tokens.color.plank[2];
    ctx.fillRect(x - 18, y - 12, 36, 12);                          // his crate
    ctx.fillStyle = Tokens.rgba(Tokens.color.panel, 1);
    ctx.fillRect(x - 8, y - 30, 7, 18); ctx.fillRect(x + 1, y - 30, 7, 18);   // boots
    ctx.fillStyle = Tokens.color.tentRed;
    ctx.fillRect(x - 11, y - 56, 22, 28);                          // coat
    ctx.fillStyle = Tokens.rgba(Tokens.color.gold, 1);
    ctx.fillRect(x - 2, y - 54, 4, 24);
    ctx.fillStyle = Tokens.color.tentCream;
    ctx.fillRect(x - 8, y - 72, 16, 16);                           // head
    ctx.fillStyle = Tokens.color.plank[0];
    ctx.fillRect(x - 9, y - 62, 18, 3);                            // moustache
    if (shout) { ctx.fillStyle = Tokens.color.clownNose; ctx.fillRect(x - 3, y - 59, 6, 3); }
    ctx.fillStyle = Tokens.rgba(Tokens.color.panel, 1);
    ctx.fillRect(x - 12, y - 75, 24, 4);                           // hat
    ctx.fillRect(x - 8, y - 90, 16, 16);
    ctx.fillStyle = Tokens.color.tentRed;
    ctx.fillRect(x - 8, y - 78, 16, 3);
    ctx.fillStyle = Tokens.color.tentCream;
    ctx.save();
    ctx.translate(x - 11, y - 50);
    ctx.rotate(Math.PI + 0.9 + Math.sin(this.t * 7) * 0.25);
    ctx.fillRect(-3, 0, 6, 20);                                    // pointing arm
    ctx.restore();
    if (this.said) this._drawBubble(ctx, x, y - 100, this.said);
  }

  _drawBubble(ctx, x, y, text) {
    ctx.font = Tokens.font.xs;
    const words = text.split(' '), lines = [];
    let line = '';
    for (const w of words) {
      const next = line ? line + ' ' + w : w;
      if (ctx.measureText(next).width > 190 && line) { lines.push(line); line = w; } else line = next;
    }
    lines.push(line);
    const h = lines.length * 14 + 12, bw = 210;
    const bx = Math.min(x - bw + 30, this.x1 + 120 - bw);
    const by = y - h;
    ctx.fillStyle = Tokens.rgba(Tokens.color.panel, 0.9);
    ctx.fillRect(bx, by, bw, h);
    ctx.strokeStyle = Tokens.rgba(Tokens.color.gold, 0.6);
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, bw, h);
    ctx.fillStyle = Tokens.rgba(Tokens.color.panel, 0.9);
    ctx.beginPath(); ctx.moveTo(x - 8, by + h); ctx.lineTo(x + 6, by + h); ctx.lineTo(x, by + h + 9); ctx.closePath(); ctx.fill();
    ctx.fillStyle = Tokens.color.tentCream;
    ctx.textAlign = 'left';
    lines.forEach((l, i) => ctx.fillText(l, bx + 10, by + 17 + i * 14));
  }

  _drawLion(ctx) {
    const x = this.x, y = this.y, r = this.ballR, f = this.face;
    ctx.globalAlpha = this.backOff > 0 && Math.sin(this.t * 24) > 0 ? 0.5 : 1;   // the blink: harmless for now
    const spin = this.x * 0.05;
    // Ball: striped.
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(spin);
    ctx.fillStyle = Tokens.color.tentRed;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = Tokens.color.tentCream;
    ctx.fillRect(-r, -4, r * 2, 8);
    ctx.restore();
    const dazed = this.state === 'dazed' || this.state === 'caged';
    const eating = this.state === 'eating';
    const by = y - r, hy = by - this.bodyH + 4 + (eating ? 10 + Math.sin(this.t * 14) * 3 : 0);
    // Body.
    ctx.fillStyle = Tokens.color.goldShade;
    ctx.fillRect(x - this.bodyW / 2, by - this.bodyH + 8, this.bodyW, this.bodyH - 6);
    // Mane and face.
    const hx = x + f * (eating ? 10 : 2);
    ctx.fillStyle = Tokens.color.plank[1];
    ctx.beginPath(); ctx.arc(hx, hy, 15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = Tokens.color.goldBright;
    ctx.beginPath(); ctx.arc(hx, hy, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = Tokens.color.plank[0];
    if (dazed) {
      for (const ex of [-5, 3]) {
        ctx.fillRect(hx + ex, hy - 3, 4, 1.5); ctx.fillRect(hx + ex + 1, hy - 5, 1.5, 5);
      }
    } else {
      ctx.fillRect(hx - 5 + f, hy - 4, 3, 3); ctx.fillRect(hx + 3 + f, hy - 4, 3, 3);
    }
    ctx.fillStyle = Tokens.color.clownNose;
    ctx.fillRect(hx - 2 + f * 2, hy + 1, 5, 3);
    // Stars over a dazed head.
    if (this.state === 'dazed') {
      ctx.fillStyle = Tokens.color.goldBright;
      for (let i = 0; i < 4; i++) {
        const a = this.t * 5 + i * Math.PI / 2;
        ctx.fillRect(hx + Math.cos(a) * 20 - 2, hy - 22 + Math.sin(a) * 5 - 2, 4, 4);
      }
    }
    // Whip.
    if (this.state === 'chase' || this.state === 'toBowl') this._drawWhip(ctx, x, by - this.bodyH / 2, f);
    ctx.globalAlpha = 1;
  }

  _drawWhip(ctx, x, y, f) {
    ctx.strokeStyle = Tokens.color.plank[2];
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x + f * 10, y);
    if (this.whip === 'lash') {
      const k = 1 - this.whipT / this.lashTime;
      ctx.quadraticCurveTo(x + f * this.whipReach * 0.5, y - 26 + k * 34, x + f * this.whipReach, y + 2);
    } else if (this.whip === 'windup') {
      const shake = Math.sin(this.t * 40) * 3;
      ctx.quadraticCurveTo(x - f * 16, y - 50, x - f * 42 + shake, y - 24);
    } else {
      ctx.quadraticCurveTo(x + f * 22, y + 8, x + f * 30, y + 24 + Math.sin(this.t * 6) * 4);
    }
    ctx.stroke();
    ctx.lineWidth = 1;
    if (this.whip === 'windup') {                                 // the tell
      ctx.fillStyle = Tokens.rgba(Tokens.color.danger, 1);
      ctx.font = Tokens.font.heading;
      ctx.textAlign = 'center';
      ctx.fillText('!', x, this.headY - 22);
      ctx.textAlign = 'left';
    }
  }

  _drawCage(ctx) {
    const x = this.targetX - this.cageW / 2, y = this.cageY, w = this.cageW, h = this.cageH;
    // Chain up to the rafters, until it's knocked down.
    if (this.stage < 4) {
      const sway = Math.sin(this.t * 30) * 6 * this.chainShake;
      for (let cy = y - 8, i = 0; cy > Camera.y - 40 && cy > 0; cy -= 12, i++) {
        ctx.fillStyle = (i & 1) ? Tokens.color.brass : Tokens.color.goldShade;
        ctx.fillRect(this.chainX - 4 + sway * (1 - cy / y) , cy, (i & 1) ? 8 : 4, 10);
      }
      if (this.stage >= 2) {
        const a = 0.55 + 0.45 * Math.sin(this.t * 5);
        ctx.fillStyle = Tokens.rgba(Tokens.color.gold, a);
        ctx.fillRect(this.chainX - 18, y - 60, 6, 6);
        ctx.fillRect(this.chainX + 12, y - 60, 6, 6);
      }
    }
    ctx.fillStyle = Tokens.color.plank[0];
    ctx.fillRect(x - 4, y, w + 8, 8);
    ctx.fillRect(x - 4, y + h - 6, w + 8, 6);
    ctx.fillStyle = Tokens.color.brass;
    for (let bx = x; bx <= x + w; bx += 20) ctx.fillRect(bx - 1.5, y + 6, 3, h - 12);
    ctx.fillStyle = Tokens.color.goldShade;
    ctx.fillRect(this.chainX - 8, y - 8, 16, 8);
  }
}
