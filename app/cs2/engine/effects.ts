import * as THREE from "three";

interface TracerItem {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
}

interface ParticleItem {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  gravity: number;
  startScale: number;
  endScale: number;
}

interface ShellItem {
  active: boolean;
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  age: number;
  maxAge: number;
}

interface ExplosionItem {
  active: boolean;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  core: THREE.Mesh;
  coreMat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  maxRadius: number;
}

interface LightningItem {
  active: boolean;
  line: THREE.Line;
  mat: THREE.LineBasicMaterial;
  positions: Float32Array;
  age: number;
  maxAge: number;
}

interface FloatingTextItem {
  active: boolean;
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  baseScale: number;
}

const DECAL_COUNT = 80;
const TRACER_COUNT = 32;
const PARTICLE_COUNT = 160;
const SHELL_COUNT = 28;
const EXPLOSION_COUNT = 10;
const LIGHTNING_COUNT = 12;
const LIGHTNING_SEGS = 7;
const TEXT_COUNT = 24;

export class EffectsPool {
  private readonly scene: THREE.Scene;
  private readonly root: THREE.Group;

  // Shared geometries & materials
  private readonly tracerGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly particleGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly decalGeo = new THREE.PlaneGeometry(0.11, 0.11);
  private readonly decalMat = new THREE.MeshBasicMaterial({
    color: 0x161412,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  private readonly shellGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.044, 6);
  private readonly shellMat = new THREE.MeshStandardMaterial({
    color: 0xd4a93a,
    metalness: 0.85,
    roughness: 0.25,
  });
  private readonly ringGeo = new THREE.RingGeometry(0.7, 1.0, 28);
  private readonly coreGeo = new THREE.SphereGeometry(0.55, 12, 10);

  // Muzzle flash
  private readonly muzzleGroup: THREE.Group;
  private readonly muzzleLight: THREE.PointLight;
  private readonly muzzleMat: THREE.MeshBasicMaterial;
  private muzzleTimer = 0;

  // Pools
  private readonly tracers: TracerItem[] = [];
  private readonly particles: ParticleItem[] = [];
  private readonly decals: THREE.Mesh[] = [];
  private decalCursor = 0;
  private readonly shells: ShellItem[] = [];
  private readonly explosions: ExplosionItem[] = [];
  private readonly lightnings: LightningItem[] = [];
  private readonly texts: FloatingTextItem[] = [];

  // Pre-allocated scratch vectors for zero GC in hot paths / update(dt).
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpVecC = new THREE.Vector3();
  private readonly zAxis = new THREE.Vector3(0, 0, 1);
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private readonly tmpQuat = new THREE.Quaternion();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = "cs2_effects_pool";
    this.scene.add(this.root);

    // Muzzle flash cross-quads + transient point light
    this.muzzleGroup = new THREE.Group();
    this.muzzleGroup.visible = false;
    this.muzzleMat = new THREE.MeshBasicMaterial({
      color: 0xffe29a,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const qGeo = new THREE.PlaneGeometry(0.28, 0.28);
    const q1 = new THREE.Mesh(qGeo, this.muzzleMat);
    const q2 = new THREE.Mesh(qGeo, this.muzzleMat);
    q2.rotation.y = Math.PI / 2;
    const q3 = new THREE.Mesh(qGeo, this.muzzleMat);
    q3.rotation.x = Math.PI / 2;
    this.muzzleGroup.add(q1, q2, q3);
    this.muzzleLight = new THREE.PointLight(0xffb84d, 0, 9, 2);
    this.root.add(this.muzzleGroup, this.muzzleLight);

    // Tracers
    for (let i = 0; i < TRACER_COUNT; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffe8a6,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.tracerGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.tracers.push({ active: false, mesh, mat, age: 0, maxAge: 0.08 });
    }

    // Impact / spark / blood particles
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.particles.push({
        active: false,
        mesh,
        mat,
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.35,
        gravity: 10,
        startScale: 0.08,
        endScale: 0.01,
      });
    }

    // Bullet hole decals (ring buffer)
    for (let i = 0; i < DECAL_COUNT; i++) {
      const mesh = new THREE.Mesh(this.decalGeo, this.decalMat);
      mesh.visible = false;
      this.root.add(mesh);
      this.decals.push(mesh);
    }

    // Shell casings
    for (let i = 0; i < SHELL_COUNT; i++) {
      const mesh = new THREE.Mesh(this.shellGeo, this.shellMat);
      mesh.visible = false;
      this.root.add(mesh);
      this.shells.push({
        active: false,
        mesh,
        vel: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
        age: 0,
        maxAge: 2.2,
      });
    }

    // Explosions
    for (let i = 0; i < EXPLOSION_COUNT; i++) {
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xff9b2f,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(this.ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.visible = false;

      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xff5a1f,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const core = new THREE.Mesh(this.coreGeo, coreMat);
      core.visible = false;

      this.root.add(ring, core);
      this.explosions.push({
        active: false,
        ring,
        ringMat,
        core,
        coreMat,
        age: 0,
        maxAge: 0.45,
        maxRadius: 4,
      });
    }

    // Chain lightning arcs
    for (let i = 0; i < LIGHTNING_COUNT; i++) {
      const positions = new Float32Array((LIGHTNING_SEGS + 1) * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
      });
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      this.root.add(line);
      this.lightnings.push({
        active: false,
        line,
        mat,
        positions,
        age: 0,
        maxAge: 0.18,
      });
    }

    // Floating damage / headshot text sprites
    for (let i = 0; i < TEXT_COUNT; i++) {
      const canvas = document.createElement("canvas");
      canvas.width = 256;
      canvas.height = 64;
      const ctx = canvas.getContext("2d")!;
      const texture = new THREE.CanvasTexture(canvas);
      const mat = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        opacity: 0,
        depthTest: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 30;
      this.root.add(sprite);
      this.texts.push({
        active: false,
        sprite,
        mat,
        canvas,
        ctx,
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.65,
        baseScale: 1.0,
      });
    }
  }

  public spawnMuzzleFlash(pos: THREE.Vector3, dir: THREE.Vector3): void {
    this.muzzleGroup.position.copy(pos);
    this.muzzleGroup.rotation.set(
      Math.random() * Math.PI,
      Math.random() * Math.PI,
      Math.random() * Math.PI,
    );
    const s = 0.28 + Math.random() * 0.18;
    this.muzzleGroup.scale.setScalar(s);
    this.muzzleGroup.visible = true;
    this.muzzleMat.opacity = 0.88;

    this.muzzleLight.position.copy(pos).addScaledVector(dir, 0.2);
    this.muzzleLight.intensity = 4.5;
    this.muzzleTimer = 0.038;
  }

  public spawnTracer(
    start: THREE.Vector3,
    end: THREE.Vector3,
    color = 0xffe49e,
    width = 0.022,
  ): void {
    let slot: TracerItem | undefined;
    for (let i = 0; i < this.tracers.length; i++) {
      if (!this.tracers[i].active) {
        slot = this.tracers[i];
        break;
      }
    }
    if (!slot) slot = this.tracers[0];

    this.tmpVecA.subVectors(end, start);
    const len = this.tmpVecA.length();
    if (len < 0.05) return;

    slot.active = true;
    slot.age = 0;
    slot.maxAge = 0.075;
    slot.mat.color.setHex(color);
    slot.mat.opacity = 0.85;
    slot.mesh.visible = true;
    slot.mesh.position.copy(start).addScaledVector(this.tmpVecA, 0.5);
    slot.mesh.scale.set(width, width, len);
    this.tmpVecA.divideScalar(len);
    this.tmpQuat.setFromUnitVectors(this.zAxis, this.tmpVecA);
    slot.mesh.quaternion.copy(this.tmpQuat);
  }

  public spawnImpact(
    pos: THREE.Vector3,
    normal: THREE.Vector3,
    isBlood: boolean,
    isHeadshot = false,
  ): void {
    const count = isHeadshot ? 12 : isBlood ? 7 : 6;
    for (let i = 0; i < count; i++) {
      let slot: ParticleItem | undefined;
      for (let j = 0; j < this.particles.length; j++) {
        if (!this.particles[j].active) {
          slot = this.particles[j];
          break;
        }
      }
      if (!slot) break;

      slot.active = true;
      slot.age = 0;
      slot.maxAge = isHeadshot ? 0.42 : 0.28 + Math.random() * 0.16;
      slot.gravity = isBlood ? 11.5 : 8.5;
      slot.mesh.visible = true;
      slot.mesh.position.copy(pos);

      const speed = isHeadshot
        ? 2.8 + Math.random() * 4.5
        : 1.6 + Math.random() * 3.4;
      slot.vel.set(
        normal.x * speed + (Math.random() - 0.5) * 3.8,
        normal.y * speed + Math.random() * 2.6,
        normal.z * speed + (Math.random() - 0.5) * 3.8,
      );

      if (isHeadshot && i % 2 === 0) {
        slot.mat.color.setHex(0xfacc15);
        slot.startScale = 0.11;
        slot.endScale = 0.02;
      } else if (isBlood) {
        slot.mat.color.setHex(i % 2 === 0 ? 0x991b1b : 0xdc2626);
        slot.startScale = 0.095;
        slot.endScale = 0.025;
      } else {
        slot.mat.color.setHex(i % 3 === 0 ? 0xffd166 : 0xc8b594);
        slot.startScale = 0.07;
        slot.endScale = 0.015;
      }
      slot.mat.opacity = 0.92;
      slot.mesh.scale.setScalar(slot.startScale);
    }
  }

  public spawnBulletDecal(pos: THREE.Vector3, normal: THREE.Vector3): void {
    const mesh = this.decals[this.decalCursor];
    this.decalCursor = (this.decalCursor + 1) % DECAL_COUNT;
    mesh.visible = true;
    mesh.position.copy(pos).addScaledVector(normal, 0.012);
    this.tmpQuat.setFromUnitVectors(this.zAxis, normal);
    mesh.quaternion.copy(this.tmpQuat);
    mesh.rotateZ(Math.random() * Math.PI * 2);
    const s = 0.75 + Math.random() * 0.55;
    mesh.scale.setScalar(s);
  }

  public spawnShellCasing(
    pos: THREE.Vector3,
    rightDir: THREE.Vector3,
    upDir: THREE.Vector3,
  ): void {
    let slot: ShellItem | undefined;
    for (let i = 0; i < this.shells.length; i++) {
      if (!this.shells[i].active) {
        slot = this.shells[i];
        break;
      }
    }
    if (!slot) slot = this.shells[0];

    slot.active = true;
    slot.age = 0;
    slot.maxAge = 2.0;
    slot.mesh.visible = true;
    slot.mesh.position.copy(pos);
    slot.mesh.rotation.set(
      Math.random() * Math.PI,
      Math.random() * Math.PI,
      Math.random() * Math.PI,
    );
    slot.vel
      .copy(rightDir)
      .multiplyScalar(2.4 + Math.random() * 1.1)
      .addScaledVector(upDir, 1.5 + Math.random() * 0.8);
    slot.angVel.set(
      (Math.random() - 0.5) * 18,
      (Math.random() - 0.5) * 18,
      (Math.random() - 0.5) * 18,
    );
  }

  public spawnExplosion(
    pos: THREE.Vector3,
    radius: number,
    color = 0xff7a1a,
  ): void {
    let slot: ExplosionItem | undefined;
    for (let i = 0; i < this.explosions.length; i++) {
      if (!this.explosions[i].active) {
        slot = this.explosions[i];
        break;
      }
    }
    if (!slot) slot = this.explosions[0];

    slot.active = true;
    slot.age = 0;
    slot.maxAge = 0.48;
    slot.maxRadius = Math.max(1.2, radius);
    slot.ring.visible = true;
    slot.core.visible = true;
    slot.ring.position.set(pos.x, Math.max(0.08, pos.y + 0.1), pos.z);
    slot.core.position.copy(pos);
    slot.ring.scale.setScalar(0.25);
    slot.core.scale.setScalar(0.35);
    slot.ringMat.color.setHex(color);
    slot.coreMat.color.setHex(color);
    slot.ringMat.opacity = 0.9;
    slot.coreMat.opacity = 0.85;

    this.spawnImpact(pos, this.upAxis, false, true);
  }

  public spawnLightningArc(start: THREE.Vector3, end: THREE.Vector3): void {
    let slot: LightningItem | undefined;
    for (let i = 0; i < this.lightnings.length; i++) {
      if (!this.lightnings[i].active) {
        slot = this.lightnings[i];
        break;
      }
    }
    if (!slot) slot = this.lightnings[0];

    slot.active = true;
    slot.age = 0;
    slot.maxAge = 0.16;
    slot.mat.opacity = 1.0;
    slot.line.visible = true;

    const p = slot.positions;
    for (let i = 0; i <= LIGHTNING_SEGS; i++) {
      const t = i / LIGHTNING_SEGS;
      this.tmpVecB.lerpVectors(start, end, t);
      if (i > 0 && i < LIGHTNING_SEGS) {
        const jitter = 0.36;
        this.tmpVecB.x += (Math.random() - 0.5) * jitter;
        this.tmpVecB.y += (Math.random() - 0.5) * jitter;
        this.tmpVecB.z += (Math.random() - 0.5) * jitter;
      }
      const idx = i * 3;
      p[idx] = this.tmpVecB.x;
      p[idx + 1] = this.tmpVecB.y;
      p[idx + 2] = this.tmpVecB.z;
    }
    const attr = slot.line.geometry.getAttribute("position") as THREE.BufferAttribute;
    attr.needsUpdate = true;
  }

  public spawnFloatingText(
    pos: THREE.Vector3,
    text: string,
    color = "#ffffff",
  ): void {
    let slot: FloatingTextItem | undefined;
    for (let i = 0; i < this.texts.length; i++) {
      if (!this.texts[i].active) {
        slot = this.texts[i];
        break;
      }
    }
    if (!slot) slot = this.texts[0];

    const ctx = slot.ctx;
    ctx.clearRect(0, 0, slot.canvas.width, slot.canvas.height);
    ctx.font = "900 34px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 6;
    ctx.strokeStyle = "rgba(0,0,0,0.85)";
    ctx.strokeText(text, slot.canvas.width / 2, slot.canvas.height / 2);
    ctx.fillStyle = color;
    ctx.fillText(text, slot.canvas.width / 2, slot.canvas.height / 2);
    if (slot.mat.map) slot.mat.map.needsUpdate = true;

    slot.active = true;
    slot.age = 0;
    slot.maxAge = text.includes("HEADSHOT") ? 0.62 : 0.45;
    slot.baseScale = text.includes("HEADSHOT") ? 0.52 : 0.36;
    slot.mat.opacity = 1;
    slot.sprite.visible = true;
    slot.sprite.position.set(
      pos.x + (Math.random() - 0.5) * 0.2,
      pos.y + 0.22,
      pos.z + (Math.random() - 0.5) * 0.2,
    );
    slot.sprite.scale.set(slot.baseScale * 1.65, slot.baseScale * 0.42, 1);
    slot.vel.set((Math.random() - 0.5) * 0.35, 1.15, (Math.random() - 0.5) * 0.35);
  }

  public update(dt: number): void {
    const safeDt = Math.min(0.05, Math.max(0, dt));

    // Muzzle flash
    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= safeDt;
      if (this.muzzleTimer <= 0) {
        this.muzzleGroup.visible = false;
        this.muzzleLight.intensity = 0;
      } else {
        const k = this.muzzleTimer / 0.045;
        this.muzzleMat.opacity = k * 0.95;
        this.muzzleLight.intensity = k * 6.5;
      }
    }

    // Tracers
    for (let i = 0; i < this.tracers.length; i++) {
      const t = this.tracers[i];
      if (!t.active) continue;
      t.age += safeDt;
      if (t.age >= t.maxAge) {
        t.active = false;
        t.mesh.visible = false;
      } else {
        t.mat.opacity = (1 - t.age / t.maxAge) * 0.85;
      }
    }

    // Particles
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.age += safeDt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.mesh.visible = false;
      } else {
        const k = p.age / p.maxAge;
        p.vel.y -= p.gravity * safeDt;
        this.tmpVecC.copy(p.vel).multiplyScalar(safeDt);
        p.mesh.position.add(this.tmpVecC);
        const s = p.startScale + (p.endScale - p.startScale) * k;
        p.mesh.scale.setScalar(s);
        p.mat.opacity = 1 - k;
      }
    }

    // Shell casings
    for (let i = 0; i < this.shells.length; i++) {
      const sh = this.shells[i];
      if (!sh.active) continue;
      sh.age += safeDt;
      if (sh.age >= sh.maxAge) {
        sh.active = false;
        sh.mesh.visible = false;
      } else {
        sh.vel.y -= 13.5 * safeDt;
        sh.mesh.position.x += sh.vel.x * safeDt;
        sh.mesh.position.y += sh.vel.y * safeDt;
        sh.mesh.position.z += sh.vel.z * safeDt;
        if (sh.mesh.position.y < 0.03 && sh.vel.y < 0) {
          sh.mesh.position.y = 0.03;
          sh.vel.y *= -0.35;
          sh.vel.x *= 0.65;
          sh.vel.z *= 0.65;
          sh.angVel.multiplyScalar(0.6);
        }
        sh.mesh.rotation.x += sh.angVel.x * safeDt;
        sh.mesh.rotation.y += sh.angVel.y * safeDt;
        sh.mesh.rotation.z += sh.angVel.z * safeDt;
      }
    }

    // Explosions
    for (let i = 0; i < this.explosions.length; i++) {
      const e = this.explosions[i];
      if (!e.active) continue;
      e.age += safeDt;
      if (e.age >= e.maxAge) {
        e.active = false;
        e.ring.visible = false;
        e.core.visible = false;
      } else {
        const k = e.age / e.maxAge;
        const ease = 1 - (1 - k) * (1 - k);
        e.ring.scale.setScalar(0.25 + e.maxRadius * ease);
        e.ringMat.opacity = (1 - k) * 0.9;
        e.core.scale.setScalar(0.35 + e.maxRadius * 0.65 * ease);
        e.coreMat.opacity = (1 - k) * 0.78;
      }
    }

    // Lightning arcs
    for (let i = 0; i < this.lightnings.length; i++) {
      const l = this.lightnings[i];
      if (!l.active) continue;
      l.age += safeDt;
      if (l.age >= l.maxAge) {
        l.active = false;
        l.line.visible = false;
      } else {
        l.mat.opacity = 1 - l.age / l.maxAge;
      }
    }

    // Floating text sprites
    for (let i = 0; i < this.texts.length; i++) {
      const txt = this.texts[i];
      if (!txt.active) continue;
      txt.age += safeDt;
      if (txt.age >= txt.maxAge) {
        txt.active = false;
        txt.sprite.visible = false;
      } else {
        const k = txt.age / txt.maxAge;
        txt.sprite.position.x += txt.vel.x * safeDt;
        txt.sprite.position.y += txt.vel.y * safeDt;
        txt.sprite.position.z += txt.vel.z * safeDt;
        txt.vel.y *= 0.96;
        txt.mat.opacity = k < 0.65 ? 1 : (1 - k) / 0.35;
      }
    }
  }

  public dispose(): void {
    this.scene.remove(this.root);
    this.tracerGeo.dispose();
    this.particleGeo.dispose();
    this.decalGeo.dispose();
    this.decalMat.dispose();
    this.shellGeo.dispose();
    this.shellMat.dispose();
    this.ringGeo.dispose();
    this.coreGeo.dispose();
    this.muzzleMat.dispose();
    for (const c of this.muzzleGroup.children) {
      if (c instanceof THREE.Mesh) c.geometry.dispose();
    }
    for (const t of this.tracers) t.mat.dispose();
    for (const p of this.particles) p.mat.dispose();
    for (const e of this.explosions) {
      e.ringMat.dispose();
      e.coreMat.dispose();
    }
    for (const l of this.lightnings) {
      l.line.geometry.dispose();
      l.mat.dispose();
    }
    for (const txt of this.texts) {
      if (txt.mat.map) txt.mat.map.dispose();
      txt.mat.dispose();
    }
  }
}
