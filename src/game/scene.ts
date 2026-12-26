import * as THREE from "three";
import { GAME_CONFIG as C, COLORS } from "./config";
import { ENEMY_DEFS } from "./content";
import { lbStats } from "./stats";
import type { GameEngine } from "./engine";
import type { ClusterState, EnemyKind } from "./types";
import { SeededRng } from "./rng";

const ENEMY_RENDER_KINDS: EnemyKind[] = ["text", "video", "download", "bot", "sqli", "siege"];

function makeGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.22, "rgba(140,245,255,0.65)");
  g.addColorStop(0.55, "rgba(54,228,255,0.16)");
  g.addColorStop(1, "rgba(54,228,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

function makeFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#102238";
  ctx.fillRect(0, 0, 1024, 1024);

  ctx.strokeStyle = "rgba(64, 152, 190, 0.18)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 1024; i += 32) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 1024); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(1024, i); ctx.stroke();
  }
  ctx.strokeStyle = "rgba(54, 228, 255, 0.2)";
  ctx.lineWidth = 2;
  for (let i = 0; i <= 1024; i += 128) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 1024); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(1024, i); ctx.stroke();
  }

  const rng = new SeededRng(0x44aa99);
  for (let i = 0; i < 44; i++) {
    let x = Math.floor(rng.range(0, 32)) * 32;
    let y = Math.floor(rng.range(0, 32)) * 32;
    ctx.strokeStyle = i % 4 === 0 ? "rgba(255,181,71,0.22)" : "rgba(54,228,255,0.17)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      if (s % 2 === 0) x += rng.range(1, 4) * 32;
      else y += rng.range(-2, 2) * 32;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.fillStyle = "rgba(88,245,184,0.35)";
    ctx.fillRect(x - 4, y - 4, 8, 8);
  }

  ctx.font = "700 30px monospace";
  ctx.fillStyle = "rgba(88, 245, 184, 0.16)";
  ctx.fillText("VPC-01 // PROD", 64, 92);
  ctx.fillText("NODEPOOL-K8S", 650, 940);
  ctx.font = "700 18px monospace";
  ctx.fillStyle = "rgba(120, 205, 230, 0.13)";
  ctx.fillText("01101 01010 11001  ·  200 OK  ·  TLS 1.3  ·  RPS+  ·  01110", 80, 510);
  ctx.fillText("AVAILABILITY ZONE  RU-NORTH-1  //  EDGE ROUTE  10.0.0.0/16", 180, 680);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.4, 2.4);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeLabelSprite(text: string, color: string, scale = 1): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "rgba(7, 15, 26, 0.78)";
  ctx.beginPath();
  ctx.roundRect(10, 22, 492, 84, 14);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.font = "700 34px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.fillText(text, 256, 65);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(6.8 * scale, 1.7 * scale, 1);
  return sprite;
}

export class WorldView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 220);
  readonly softwareRenderer: boolean;
  readonly rendererName: string;

  private floorTexture: THREE.CanvasTexture;
  private glowTexture: THREE.CanvasTexture;
  private coreCrystal!: THREE.Mesh;
  private coreRings: THREE.Mesh[] = [];
  private coreStatusRing!: THREE.Mesh;
  private coreLight: THREE.PointLight;
  private playerLight: THREE.PointLight;
  private coreHalo!: THREE.Sprite;
  private lbRangeRing!: THREE.Mesh;
  private floatSprites: THREE.Sprite[] = [];
  private floatCanvases: HTMLCanvasElement[] = [];
  private floatTextures: THREE.CanvasTexture[] = [];
  private floatDrawnText: string[] = [];
  private prodLabel!: THREE.Sprite;
  private coreRigs: Array<{ group: THREE.Group; crystal: THREE.Mesh; rings: THREE.Mesh[]; statusRing: THREE.Mesh; halo: THREE.Sprite; label: THREE.Sprite; labelMat: THREE.SpriteMaterial }> = [];
  private strikeMesh!: THREE.InstancedMesh;
  private laneMaterials: THREE.MeshBasicMaterial[] = [];
  private portalRings: THREE.Mesh[] = [];

  private playerGroup = new THREE.Group();
  private leftLeg!: THREE.Mesh;
  private rightLeg!: THREE.Mesh;
  private playerRing!: THREE.Mesh;
  private playerShieldRing!: THREE.Mesh;
  private lbRig = new THREE.Group();
  private lbDish!: THREE.Mesh;
  private fwRig = new THREE.Group();
  private rlRig = new THREE.Group();

  private enemyMeshes = new Map<EnemyKind, { body: THREE.InstancedMesh; accent: THREE.InstancedMesh }>();
  private enemyShadows: THREE.InstancedMesh;
  private bossGroup = new THREE.Group();
  private bossCrown!: THREE.Mesh;
  private bossRing!: THREE.Mesh;
  private bossRigs: Array<{ group: THREE.Group; crown: THREE.Mesh; ring: THREE.Mesh }> = [];
  private hazardRingMesh!: THREE.InstancedMesh;
  private hazardDiscMesh!: THREE.InstancedMesh;
  private beaconRigs: Array<{ group: THREE.Group; ring: THREE.Mesh; progressRing: THREE.Mesh; crystal: THREE.Mesh; beam: THREE.Mesh }> = [];

  private projMesh: THREE.InstancedMesh;
  private partMesh: THREE.InstancedMesh;
  private xpMesh: THREE.InstancedMesh;
  private specialMesh: THREE.InstancedMesh;
  private cacheMesh: THREE.InstancedMesh;
  private debrisMesh: THREE.InstancedMesh;

  private ssdFrames: THREE.InstancedMesh;
  private ssdCells: THREE.InstancedMesh;
  private clusterRigs: Array<{ group: THREE.Group; ring: THREE.Mesh; fan: THREE.Mesh; turret: THREE.Group; glow: THREE.Mesh }> = [];

  private zoneGroups: Array<{ group: THREE.Group; outer: THREE.Mesh; inner: THREE.Mesh; mat: THREE.MeshBasicMaterial }> = [];
  private pulseMeshes: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }> = [];
  private beamMeshes: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }> = [];

  private dummy = new THREE.Object3D();
  private partDummy = new THREE.Object3D();
  private tmpMatrix = new THREE.Matrix4();
  private tmpColor = new THREE.Color();
  private tmpColor2 = new THREE.Color();
  private camTarget = new THREE.Vector3();
  private camPos = new THREE.Vector3(0, 32, 30);
  private prevCoreHp = 100;
  private prevPlayerHp = 100;
  private prevFailFlash = 0;
  private shakeEnergy = 0;
  private visualTime = 0;
  private lastFrameNow = performance.now();
  private fpsSmooth = 60;
  private demoCluster: ClusterState = {
    id: 0, active: true, x: -7.5, z: -4.5, deployAnim: 1, cooldown: 0, angle: 0,
    disks: [100, 100, 100, 100, 100, 100, 100, 100], activeDisk: 0,
    provisioning: 0, provisionMax: 4.5, failFlash: 0, muzzle: 0, moveCd: 0, hop: 0,
  };
  private onDispose: Array<() => void> = [];

  constructor(private canvas: HTMLCanvasElement, private engine: GameEngine) {
    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    const gl = this.renderer.getContext();
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    this.rendererName = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    this.softwareRenderer = /swiftshader|llvmpipe|software/i.test(this.rendererName);

    this.scene.background = new THREE.Color(COLORS.background);
    this.scene.fog = new THREE.FogExp2(COLORS.background, 0.0105);

    const hemi = new THREE.HemisphereLight(0x9adfff, 0x122338, 2.0);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xe9f7ff, 2.35);
    sun.position.set(16, 34, 20);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -36; sun.shadow.camera.right = 36;
    sun.shadow.camera.top = 36; sun.shadow.camera.bottom = -36;
    sun.shadow.camera.near = 5; sun.shadow.camera.far = 90;
    sun.shadow.bias = -0.0008;
    this.scene.add(sun);
    this.sunLight = sun;

    this.coreLight = new THREE.PointLight(COLORS.cyan, 34, 32, 1.7);
    this.coreLight.position.set(0, 6.5, 0);
    this.scene.add(this.coreLight);
    this.playerLight = new THREE.PointLight(COLORS.amber, 9, 16, 1.7);
    this.scene.add(this.playerLight);

    this.floorTexture = makeFloorTexture();
    this.floorTexture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.glowTexture = makeGlowTexture();
    this.onDispose.push(() => { this.floorTexture.dispose(); this.glowTexture.dispose(); });

    this.buildArena();
    this.buildCore();
    this.buildLbRangeRing();
    this.buildFloatTextPool();
    this.buildPlayer();

    this.enemyShadows = new THREE.InstancedMesh(
      new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.36, depthWrite: false }),
      C.maxEnemies,
    );
    this.enemyShadows.frustumCulled = false;
    this.scene.add(this.enemyShadows);

    this.buildEnemies();
    this.buildBoss();

    this.projMesh = this.makeInstanced(new THREE.BoxGeometry(0.3, 0.3, 1.25), new THREE.MeshBasicMaterial({
      color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false,
    }), C.maxProjectiles);
    this.partMesh = this.makeInstanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({
      color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false,
    }), C.maxParticles);
    this.xpMesh = this.makeInstanced(new THREE.OctahedronGeometry(0.42, 0).scale(1, 1.6, 1), new THREE.MeshBasicMaterial({
      color: 0xffffff, toneMapped: false,
    }), C.maxPickups);
    this.specialMesh = this.makeInstanced(new THREE.BoxGeometry(0.78, 0.5, 1.05), new THREE.MeshStandardMaterial({
      color: 0xffffff, emissive: 0x225544, emissiveIntensity: 0.8, roughness: 0.35, metalness: 0.4,
    }), C.maxPickups);
    this.cacheMesh = this.makeInstanced(new THREE.BoxGeometry(0.44, 0.44, 0.44), new THREE.MeshBasicMaterial({
      color: COLORS.cyan, toneMapped: false,
    }), 8);
    this.debrisMesh = this.makeInstanced(new THREE.BoxGeometry(0.3, 0.14, 0.68), new THREE.MeshStandardMaterial({
      color: 0xffa34d, emissive: 0xff4411, emissiveIntensity: 0.8, metalness: 0.6, roughness: 0.3,
    }), C.maxDebris);

    this.ssdFrames = this.makeInstanced(new THREE.BoxGeometry(0.5, 1.12, 0.62), new THREE.MeshStandardMaterial({
      color: 0x31516e, roughness: 0.5, metalness: 0.5,
    }), 24);
    this.ssdCells = this.makeInstanced(new THREE.BoxGeometry(0.32, 0.88, 0.44), new THREE.MeshBasicMaterial({
      color: 0xffffff, toneMapped: false,
    }), 24);

    this.buildClusters();
    this.buildEffects();
    this.applyQuality(this.engine.quality);

    const onResize = () => this.resize();
    window.addEventListener("resize", onResize);
    this.onDispose.push(() => window.removeEventListener("resize", onResize));
    this.resize();
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(0, 0, 0);
  }

  private sunLight: THREE.DirectionalLight;

  private makeInstanced(geo: THREE.BufferGeometry, mat: THREE.Material, capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    // Initialize instanceColor buffer once so per-instance updates are allocation-free.
    this.dummy.position.set(0, -100, 0);
    this.dummy.scale.setScalar(0.001);
    this.dummy.updateMatrix();
    for (let i = 0; i < capacity; i++) {
      mesh.setMatrixAt(i, this.dummy.matrix);
      mesh.setColorAt(i, this.tmpColor.setHex(0xffffff));
    }
    mesh.count = 0;
    this.scene.add(mesh);
    return mesh;
  }

  private metalMat(color: number, roughness = 0.55, metalness = 0.55): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({ color, roughness, metalness });
  }

  private neonMat(color: number, opacity = 1): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({
      color, transparent: opacity < 1, opacity, toneMapped: false,
      blending: opacity < 0.8 ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: opacity >= 0.8,
    });
  }

  private buildArena(): void {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(160, 160).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: this.floorTexture, roughness: 0.82, metalness: 0.28, color: 0xa8d5e8 }),
    );
    floor.receiveShadow = true;
    this.scene.add(floor);

    const boundary = new THREE.Mesh(new THREE.TorusGeometry(C.arenaRadius, 0.16, 8, 128).rotateX(Math.PI / 2), this.neonMat(COLORS.cyan, 0.65));
    boundary.position.y = 0.12;
    this.scene.add(boundary);
    const midRing = new THREE.Mesh(new THREE.TorusGeometry(19, 0.06, 6, 96).rotateX(Math.PI / 2), this.neonMat(COLORS.cyan, 0.24));
    midRing.position.y = 0.08;
    this.scene.add(midRing);

    const rackGeo = new THREE.BoxGeometry(3, 1, 2.1);
    const rackMesh = new THREE.InstancedMesh(rackGeo, this.metalMat(0x16253a, 0.52, 0.65), 64);
    const ledMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 0.1, 1.5), new THREE.MeshBasicMaterial({ color: 0xffffff }), 64);
    const rng = new SeededRng(0x77aacc);
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const r = 45.5 + (i % 2) * 2.6;
      const h = 4.2 + rng.range(0, 3.5);
      this.dummy.position.set(Math.cos(a) * r, h / 2, Math.sin(a) * r);
      this.dummy.rotation.set(0, -a + Math.PI / 2, 0);
      this.dummy.scale.set(1, h, 1);
      this.dummy.updateMatrix();
      rackMesh.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(Math.cos(a) * r, h + 0.08, Math.sin(a) * r);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      ledMesh.setMatrixAt(i, this.dummy.matrix);
      ledMesh.setColorAt(i, this.tmpColor.setHex(i % 7 === 0 ? COLORS.amber : i % 3 === 0 ? COLORS.mint : COLORS.cyan));
    }
    rackMesh.castShadow = false;
    rackMesh.receiveShadow = true;
    this.scene.add(rackMesh, ledMesh);

    // Six glowing ingress fiber lanes and gateway arches.
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + (0.52 / 2) * 0;
      const cos = Math.cos(a), sin = Math.sin(a);
      const laneMat = this.neonMat(i % 2 === 0 ? COLORS.cyan : COLORS.mint, 0.14);
      const lane = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.025, 30), laneMat);
      lane.position.set(cos * 19.5, 0.04, sin * 19.5);
      lane.rotation.y = Math.atan2(cos, sin);
      this.scene.add(lane);
      this.laneMaterials.push(laneMat);

      const portal = new THREE.Group();
      portal.position.set(cos * 31.5, 0, sin * 31.5);
      portal.rotation.y = -a + Math.PI / 2;
      const pylonGeo = new THREE.BoxGeometry(0.85, 6.5, 1.3);
      const pMat = this.metalMat(0x1c2c44, 0.45, 0.7);
      const left = new THREE.Mesh(pylonGeo, pMat);
      left.position.set(-3.3, 3.25, 0);
      const right = new THREE.Mesh(pylonGeo, pMat);
      right.position.set(3.3, 3.25, 0);
      const stripMat = this.neonMat(i % 3 === 0 ? COLORS.red : COLORS.cyan);
      const stripL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 5.6, 1.34), stripMat);
      stripL.position.copy(left.position); stripL.position.y = 3.3;
      const stripR = stripL.clone(); stripR.position.x = 3.3;
      const arch = new THREE.Mesh(new THREE.TorusGeometry(3.3, 0.14, 8, 40), stripMat);
      arch.position.y = 3.5;
      portal.add(left, right, stripL, stripR, arch);
      const label = makeLabelSprite(`INGRESS-0${i + 1}`, i % 3 === 0 ? "#ff7a90" : "#62ecff", 0.78);
      label.position.set(0, 7.4, 0);
      portal.add(label);
      this.scene.add(portal);
      this.portalRings.push(arch);
    }
  }

  private buildCore(): void {
    for (let i = 0; i < 3; i++) {
      const group = new THREE.Group();
      this.scene.add(group);

      const base = new THREE.Mesh(new THREE.CylinderGeometry(4.9, 5.5, 0.72, 12), this.metalMat(0x1a2c43, 0.45, 0.72));
      base.position.y = 0.36;
      base.castShadow = true;
      base.receiveShadow = true;
      group.add(base);

      const statusRing = new THREE.Mesh(new THREE.TorusGeometry(5.05, 0.14, 8, 64).rotateX(Math.PI / 2), this.neonMat(COLORS.cyan));
      statusRing.position.y = 0.78;
      group.add(statusRing);

      const deckMat = this.metalMat(0x203651, 0.4, 0.75);
      const trimMat = this.neonMat(COLORS.cyan, 0.72);
      for (let tier = 0; tier < 3; tier++) {
        const r = 3.1 - tier * 0.36;
        const deck = new THREE.Mesh(new THREE.CylinderGeometry(r, r + 0.18, 1.05, 8), deckMat);
        deck.position.y = 1.22 + tier * 1.16;
        deck.castShadow = true;
        group.add(deck);
        const trim = new THREE.Mesh(new THREE.TorusGeometry(r + 0.03, 0.055, 6, 8).rotateX(Math.PI / 2), trimMat);
        trim.position.y = deck.position.y + 0.48;
        group.add(trim);
      }

      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(1.48, 0),
        new THREE.MeshStandardMaterial({ color: 0x1ac8e8, emissive: 0x0b9ec2, emissiveIntensity: 0.85, roughness: 0.2, metalness: 0.2, flatShading: true }),
      );
      crystal.position.y = 5.65;
      group.add(crystal);

      const rings: THREE.Mesh[] = [];
      for (let k = 0; k < 3; k++) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(2.25 + k * 0.55, 0.065, 8, 64),
          this.neonMat(k === 1 ? COLORS.mint : COLORS.cyan, 0.82),
        );
        ring.position.y = 5.65;
        ring.rotation.set(k * 0.6, k * 0.4, k * 0.5);
        group.add(ring);
        rings.push(ring);
      }

      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.glowTexture, color: COLORS.cyan, transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.7,
      }));
      halo.position.y = 5.65;
      halo.scale.set(11, 11, 1);
      group.add(halo);

      const labelText = i === 0 ? "PROD CORE // SLA" : i === 1 ? "PROD-2 // SLA" : "PROD-3 // SLA";
      const label = makeLabelSprite(labelText, i === 0 ? "#74f6ff" : "#58f5b8", i === 0 ? 0.95 : 0.82);
      label.position.set(0, 11.5, 0);
      group.add(label);

      group.visible = i === 0;
      this.coreRigs.push({ group, crystal, rings, statusRing, halo, label, labelMat: label.material as THREE.SpriteMaterial });
    }
    this.coreStatusRing = this.coreRigs[0].statusRing;
    this.coreRings = this.coreRigs[0].rings;
    this.coreCrystal = this.coreRigs[0].crystal;
    this.coreHalo = this.coreRigs[0].halo;
    this.prodLabel = this.coreRigs[0].label;

    // Lambda Storm sky-strikes: single instanced mesh for all light pillars.
    this.strikeMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.7, 1.0, 1, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      48,
    );
    this.strikeMesh.count = 0;
    this.strikeMesh.frustumCulled = false;
    this.scene.add(this.strikeMesh);

    // Telegraph rings (shrinking inner timer rings) and burning ground discs.
    this.hazardRingMesh = new THREE.InstancedMesh(
      new THREE.RingGeometry(0.9, 1.0, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
      72,
    );
    this.hazardDiscMesh = new THREE.InstancedMesh(
      new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
      36,
    );
    for (const m of [this.hazardRingMesh, this.hazardDiscMesh]) {
      m.count = 0;
      m.frustumCulled = false;
      m.renderOrder = 2;
      this.scene.add(m);
    }

    // Field Patch Cache beacons.
    for (let i = 0; i < 3; i++) {
      const group = new THREE.Group();
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(3.8, 0.11, 8, 56).rotateX(Math.PI / 2),
        this.neonMat(0x58f5b8, 0.85),
      );
      ring.position.y = 0.14;
      const progressRing = new THREE.Mesh(
        new THREE.TorusGeometry(3.45, 0.07, 6, 48).rotateX(Math.PI / 2),
        this.neonMat(0x36e4ff, 0.9),
      );
      progressRing.position.y = 0.16;
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.85, 0), this.neonMat(0x36e4ff));
      crystal.position.y = 2.1;
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.55, 11, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: 0x58f5b8, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      );
      beam.position.y = 5.5;
      const label = makeLabelSprite("PATCH CACHE", "#58f5b8", 0.95);
      label.position.y = 4.1;
      group.add(ring, progressRing, crystal, beam, label);
      group.visible = false;
      this.scene.add(group);
      this.beaconRigs.push({ group, ring, progressRing, crystal, beam });
    }
  }

  private buildLbRangeRing(): void {
    this.lbRangeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.988, 1, 96).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: COLORS.cyan, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.lbRangeRing.position.y = 0.05;
    this.lbRangeRing.visible = false;
    this.scene.add(this.lbRangeRing);
  }

  private buildFloatTextPool(): void {
    for (let i = 0; i < 32; i++) {
      const canvas = document.createElement("canvas");
      canvas.width = 256; canvas.height = 80;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
      sprite.visible = false;
      sprite.renderOrder = 20;
      sprite.scale.set(3.2, 1.0, 1);
      this.scene.add(sprite);
      this.floatSprites.push(sprite);
      this.floatCanvases.push(canvas);
      this.floatTextures.push(tex);
      this.floatDrawnText.push("");
    }
  }

  private updateFloatTexts(): void {
    const list = this.engine.floatTexts;
    for (let i = 0; i < this.floatSprites.length; i++) {
      const sp = this.floatSprites[i];
      const ft = list[i];
      if (!ft || !ft.active || this.engine.phase === "title") { sp.visible = false; continue; }
      const ratio = ft.life / ft.maxLife;
      sp.visible = ratio > 0.04;
      sp.position.set(ft.x, ft.y, ft.z);
      const w = (ft.text.length > 14 ? 4.9 : ft.text.length > 9 ? 4.2 : 2.5) * ft.scale;
      sp.scale.set(w, w * 0.3125, 1);
      sp.material.opacity = Math.min(1, ratio * 2.4);
      const key = `${ft.color}|${ft.text}`;
      if (this.floatDrawnText[i] !== key) {
        const canvas = this.floatCanvases[i];
        const ctx = canvas.getContext("2d")!;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        let fontPx = ft.text.length > 20 ? 26 : ft.text.length > 14 ? 32 : 37;
        ctx.font = `900 ${fontPx}px 'Russo One', 'Arial Black', sans-serif`;
        const measured = ctx.measureText(ft.text).width;
        if (measured > canvas.width - 24) {
          fontPx = Math.max(13, Math.floor(fontPx * (canvas.width - 24) / measured));
          ctx.font = `900 ${fontPx}px 'Russo One', 'Arial Black', sans-serif`;
        }
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineJoin = "round";
        ctx.lineWidth = 9;
        ctx.strokeStyle = "rgba(4, 10, 20, 0.92)";
        ctx.strokeText(ft.text, canvas.width / 2, canvas.height / 2 + 2);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, canvas.width / 2, canvas.height / 2 + 2);
        this.floatTextures[i].needsUpdate = true;
        this.floatDrawnText[i] = key;
      }
    }
  }

  private buildPlayer(): void {
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(1.1, 20).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }),
    );
    shadow.position.y = 0.03;
    this.playerGroup.add(shadow);

    const pants = this.metalMat(0x1b2840, 0.75, 0.15);
    this.leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.72, 0.34), pants);
    this.leftLeg.position.set(-0.23, 0.38, 0);
    this.rightLeg = this.leftLeg.clone();
    this.rightLeg.position.x = 0.23;
    this.leftLeg.castShadow = true;
    this.rightLeg.castShadow = true;

    const hoodie = new THREE.MeshStandardMaterial({ color: 0xffc247, emissive: 0x5a3105, emissiveIntensity: 0.25, roughness: 0.68 });
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.96, 1.08, 0.64), hoodie);
    torso.position.y = 1.24;
    torso.castShadow = true;

    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.2, 0.05), this.neonMat(COLORS.cyan));
    badge.position.set(0, 1.35, 0.34);

    const skin = new THREE.MeshStandardMaterial({ color: 0xffd5ae, roughness: 0.7 });
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 10), skin);
    head.position.y = 2.08;
    head.castShadow = true;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.42, 0.26, 14), this.metalMat(0x10203a, 0.5, 0.3));
    const hoodRim = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.09, 8, 24).rotateX(Math.PI / 2), this.neonMat(COLORS.mint, 0.9));
    hoodRim.position.y = 1.76;
    this.playerGroup.add(hoodRim);
    cap.position.y = 2.35;
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.07, 0.32), this.metalMat(0x17263c));
    brim.position.set(0, 2.31, 0.3);
    const headset = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.04, 6, 20, Math.PI), this.neonMat(COLORS.cyan));
    headset.position.y = 2.1;
    headset.rotation.z = 0;

    const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.95, 0.36), this.metalMat(0x24374f, 0.45, 0.7));
    backpack.position.set(0, 1.28, -0.48);
    backpack.castShadow = true;
    for (let i = 0; i < 3; i++) {
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.055, 0.04), this.neonMat(i === 1 ? COLORS.mint : COLORS.cyan));
      led.position.set(0, 1.52 - i * 0.22, -0.68);
      this.playerGroup.add(led);
    }

    const laptop = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.06, 0.52), this.metalMat(0x2a3a50, 0.35, 0.8));
    laptop.position.set(0, 1.2, 0.62);
    const screen = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.5, 0.05), this.neonMat(COLORS.mint));
    screen.position.set(0, 1.46, 0.85);
    screen.rotation.x = -0.2;

    this.playerRing = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.085, 8, 44).rotateX(Math.PI / 2), this.neonMat(COLORS.cyan, 0.95));
    this.playerRing.position.y = 0.07;
    this.playerShieldRing = new THREE.Mesh(new THREE.TorusGeometry(1.48, 0.065, 6, 40).rotateX(Math.PI / 2), this.neonMat(COLORS.cyan, 0.65));
    this.playerShieldRing.position.y = 0.09;

    // Auto-targeting Load Balancer drone over the shoulder.
    const droneBody = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.3, 8), this.metalMat(0x243d5c, 0.4, 0.5));
    this.lbDish = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.1, 0.2, 12), new THREE.MeshStandardMaterial({ color: 0x1c4d70, emissive: COLORS.cyan, emissiveIntensity: 0.25, roughness: 0.4, metalness: 0.5 }));
    this.lbDish.position.y = 0.26;
    this.lbDish.rotation.x = 0.5;
    const dishRim = new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.028, 6, 20), this.neonMat(COLORS.cyan, 0.9));
    dishRim.position.set(0, 0.36, -0.08);
    dishRim.rotation.x = Math.PI / 2 + 0.5;
    this.lbRig.add(droneBody, this.lbDish, dishRim);
    this.lbRig.position.set(1.3, 2.45, 0.2);
    this.playerGroup.add(this.lbRig);

    // Firewall emitters orbit visibly once unlocked.
    for (const side of [-1, 1]) {
      const plate = new THREE.Group();
      const block = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.85, 0.65), this.metalMat(0x3c2b28, 0.4, 0.6));
      const flame = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.62, 0.42), this.neonMat(COLORS.orange));
      plate.add(block, flame);
      plate.position.set(side * 1.85, 0.8, 0);
      this.fwRig.add(plate);
    }
    this.playerGroup.add(this.fwRig);

    const rlHalo = new THREE.Mesh(new THREE.TorusGeometry(1.85, 0.04, 6, 32).rotateX(Math.PI / 2), this.neonMat(COLORS.amber, 0.7));
    rlHalo.position.y = 0.32;
    this.rlRig.add(rlHalo);
    this.playerGroup.add(this.rlRig);

    this.playerGroup.add(this.leftLeg, this.rightLeg, torso, badge, head, cap, brim, headset, backpack, laptop, screen, this.playerRing, this.playerShieldRing);
    this.scene.add(this.playerGroup);
  }

  private buildEnemies(): void {
    for (const kind of ENEMY_RENDER_KINDS) {
      let bodyGeo: THREE.BufferGeometry;
      let accentGeo: THREE.BufferGeometry;
      switch (kind) {
        case "video":
          bodyGeo = new THREE.CapsuleGeometry(0.56, 1.0, 4, 12);
          accentGeo = new THREE.TorusGeometry(0.6, 0.1, 6, 18).rotateX(Math.PI / 2);
          break;
        case "download":
          bodyGeo = new THREE.CylinderGeometry(0.88, 0.88, 1.55, 10);
          accentGeo = new THREE.CylinderGeometry(0.94, 0.94, 0.24, 10);
          break;
        case "bot":
          bodyGeo = new THREE.IcosahedronGeometry(0.8, 0);
          accentGeo = new THREE.OctahedronGeometry(0.46, 0);
          break;
        case "sqli":
          bodyGeo = new THREE.OctahedronGeometry(0.92, 0);
          accentGeo = new THREE.BoxGeometry(0.2, 1.65, 0.2);
          break;
        case "siege":
          bodyGeo = new THREE.CylinderGeometry(0.68, 1.08, 2.5, 6);
          accentGeo = new THREE.TorusGeometry(1.16, 0.09, 6, 20).rotateX(Math.PI / 2);
          break;
        default:
          bodyGeo = new THREE.BoxGeometry(0.95, 0.62, 1.15);
          accentGeo = new THREE.BoxGeometry(1.02, 0.16, 0.34);
          break;
      }
      const bodyMat = new THREE.MeshStandardMaterial({
        color: 0xffffff, emissive: ENEMY_DEFS[kind].color, emissiveIntensity: 0.2,
        roughness: 0.45, metalness: 0.12, flatShading: kind === "bot" || kind === "sqli",
      });
      const accentMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
      const body = new THREE.InstancedMesh(bodyGeo, bodyMat, C.maxEnemies);
      const accent = new THREE.InstancedMesh(accentGeo, accentMat, C.maxEnemies);
      for (const m of [body, accent]) {
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.frustumCulled = false;
        m.count = 0;
        for (let i = 0; i < 4; i++) m.setColorAt(i, this.tmpColor.setHex(ENEMY_DEFS[kind].color));
      }
      this.scene.add(body, accent);
      this.enemyMeshes.set(kind, { body, accent });
    }
  }

  private buildBoss(): void {
    this.bossRigs = [];
    for (let rigIdx = 0; rigIdx < 3; rigIdx++) {
      const group = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 5.4, 4.2), this.metalMat(0x43253a, 0.42, 0.65));
      body.position.y = 2.8;
      body.castShadow = true;
      group.add(body);
      const redMat = this.neonMat(COLORS.red);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.34, 4.2, 0.18), redMat);
        strip.position.set(Math.sin(a) * 2.12, 2.8, Math.cos(a) * 2.12);
        strip.rotation.y = a;
        group.add(strip);
        const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.65, 6.3, 0.65), this.metalMat(0x2c3950));
        pylon.position.set(Math.cos(a + 0.78) * 2.35, 3.15, Math.sin(a + 0.78) * 2.35);
        group.add(pylon);
      }
      const crown = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.16, 8, 32), this.neonMat(COLORS.red, 0.85));
      crown.position.y = 6.2;
      group.add(crown);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(4.4, 0.12, 6, 48).rotateX(Math.PI / 2), this.neonMat(COLORS.red, 0.55));
      ring.position.y = 0.12;
      group.add(ring);
      const label = makeLabelSprite("P0 // MONOLITH", "#ff607a", 1.1);
      label.position.y = 8.2;
      group.add(label);
      group.visible = false;
      this.scene.add(group);
      this.bossRigs.push({ group, crown, ring });
    }
    this.bossGroup = this.bossRigs[0].group;
    this.bossCrown = this.bossRigs[0].crown;
    this.bossRing = this.bossRigs[0].ring;
  }

  private buildClusters(): void {
    const platformMat = this.metalMat(0x3d7099, 0.4, 0.45);
    const cabinetMat = this.metalMat(0x4d86b5, 0.42, 0.42);
    for (let i = 0; i < C.maxClusters; i++) {
      const group = new THREE.Group();
      const platform = new THREE.Mesh(new THREE.CylinderGeometry(1.85, 2.1, 0.32, 8), platformMat);
      platform.position.y = 0.16;
      platform.castShadow = true;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.92, 0.075, 6, 40).rotateX(Math.PI / 2), this.neonMat(COLORS.mint, 0.85));
      ring.position.y = 0.36;
      const hub = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.1, 1.5), cabinetMat);
      hub.position.y = 0.88;
      hub.castShadow = true;

      const turret = new THREE.Group();
      const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, 0.26, 8), this.metalMat(0x37536f, 0.4, 0.7));
      fan.position.y = 1.52;
      const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 1.65), this.metalMat(0x4a6b8a, 0.35, 0.8));
      barrel.position.set(0, 1.66, 0.65);
      const glow = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), this.neonMat(COLORS.mint));
      glow.position.set(0, 1.66, 1.52);
      turret.add(fan, barrel, glow);
      const trimBar = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.1, 1.56), this.neonMat(COLORS.cyan, 0.85));
      trimBar.position.y = 1.42;
      group.add(platform, ring, hub, turret, trimBar);
      group.visible = false;
      this.scene.add(group);
      this.clusterRigs.push({ group, ring, fan, turret, glow });
    }
  }

  private buildEffects(): void {
    for (let i = 0; i < C.maxZones; i++) {
      const group = new THREE.Group();
      const mat = this.neonMat(COLORS.amber, 0.5);
      const outer = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 48).rotateX(-Math.PI / 2), mat);
      outer.position.y = 0.06;
      const fill = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), this.neonMat(COLORS.amber, 0.075));
      fill.position.y = 0.045;
      const innerMat = this.neonMat(COLORS.amber, 0.34);
      const inner = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.59, 36).rotateX(-Math.PI / 2), innerMat);
      inner.position.y = 0.065;
      group.add(fill, outer, inner);
      group.visible = false;
      this.scene.add(group);
      this.zoneGroups.push({ group, outer, inner, mat });
    }
    for (let i = 0; i < C.maxPulses; i++) {
      const mat = this.neonMat(COLORS.cyan, 0.8);
      mat.blending = THREE.AdditiveBlending;
      mat.depthWrite = false;
      const mesh = new THREE.Mesh(new THREE.TorusGeometry(1, 0.032, 6, 64).rotateX(Math.PI / 2), mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.pulseMeshes.push({ mesh, mat });
    }
    for (let i = 0; i < C.maxBeams; i++) {
      const mat = this.neonMat(COLORS.cyan, 0.85);
      mat.blending = THREE.AdditiveBlending;
      mat.depthWrite = false;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.beamMeshes.push({ mesh, mat });
    }
  }

  applyQuality(q: "high" | "low"): void {
    const low = q === "low" || this.softwareRenderer;
    this.renderer.setPixelRatio(this.softwareRenderer ? 0.72 : low ? 1 : Math.min(window.devicePixelRatio || 1, 1.6));
    this.renderer.shadowMap.enabled = !low;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.sunLight.castShadow = !low;
    this.resize();
  }

  resize(): void {
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = this.camera.aspect < 0.75 ? 52 : 45;
    this.camera.updateProjectionMatrix();
  }

  private setPart(mesh: THREE.InstancedMesh, index: number, parent: THREE.Matrix4, lx: number, ly: number, lz: number, rx: number, ry: number, rz: number, sx = 1, sy = 1, sz = 1, color?: number): void {
    this.partDummy.position.set(lx, ly, lz);
    this.partDummy.rotation.set(rx, ry, rz);
    this.partDummy.scale.set(sx, sy, sz);
    this.partDummy.updateMatrix();
    this.tmpMatrix.multiplyMatrices(parent, this.partDummy.matrix);
    mesh.setMatrixAt(index, this.tmpMatrix);
    if (color !== undefined) mesh.setColorAt(index, this.tmpColor.setHex(color));
  }

  render(dtReal: number): void {
    const now = performance.now();
    const frameDt = Math.min(0.25, Math.max(0.001, (now - this.lastFrameNow) / 1000));
    this.lastFrameNow = now;
    this.fpsSmooth += (1 / frameDt - this.fpsSmooth) * 0.05;
    this.visualTime += dtReal;
    const t = this.engine.phase === "title" ? this.engine.demoTime : this.engine.time;
    this.engine.fps = this.fpsSmooth;

    if (this.engine.coreHp < this.prevCoreHp - 0.4) this.shakeEnergy = Math.min(0.8, this.shakeEnergy + 0.3);
    if (this.engine.playerHp < this.prevPlayerHp - 0.5) this.shakeEnergy = Math.min(0.8, this.shakeEnergy + 0.5);
    this.prevCoreHp = this.engine.coreHp;
    this.prevPlayerHp = this.engine.playerHp;

    this.updateWorldAnimation(t);
    this.updatePlayerVisual(t);
    this.updateEnemyVisuals(t);
    this.updateProjectilesAndLoot(t);
    this.updateClusterVisuals(t);
    this.updateEffectVisuals(t);
    this.updateIncidentVisuals(t);
    this.updateFloatTexts();
    this.updateCamera(dtReal);

    this.renderer.render(this.scene, this.camera);
    this.engine.drawCalls = this.renderer.info.render.calls;
    this.engine.triangles = this.renderer.info.render.triangles;
  }

  private updateWorldAnimation(t: number): void {
    const ratio = this.engine.coreHp / this.engine.coreMax;
    const coreColor = ratio > 0.6 ? COLORS.cyan : ratio > 0.3 ? COLORS.amber : COLORS.red;
    const demoMode = this.engine.phase === "title";
    for (let i = 0; i < this.coreRigs.length; i++) {
      const rig = this.coreRigs[i];
      const node = this.engine.cores[i];
      const active = demoMode ? i === 0 : Boolean(node && node.active);
      rig.group.visible = active;
      if (!active) continue;
      const px = demoMode ? 0 : node.x;
      const pz = demoMode ? 0 : node.z;
      rig.group.position.set(px, 0, pz);
      rig.crystal.rotation.y = t * 0.9 + i;
      rig.crystal.rotation.x = Math.sin(t * 0.7 + i) * 0.2;
      rig.crystal.position.y = 5.65 + Math.sin(t * 2.2 + i) * 0.18;
      for (let k = 0; k < rig.rings.length; k++) {
        const r = rig.rings[k];
        r.rotation.x += 0.006 * (k + 1);
        r.rotation.y += 0.009 * (k % 2 ? -1 : 1);
      }
      const statusColor = !demoMode && this.engine.coreShield > 0 ? 0x58f5b8 : coreColor;
      (rig.statusRing.material as THREE.MeshBasicMaterial).color.setHex(statusColor);
      (rig.halo.material as THREE.SpriteMaterial).color.setHex(statusColor);
      rig.statusRing.scale.setScalar(1 + Math.sin(t * 3 + i) * 0.015);
      rig.label.visible = demoMode ? i === 0 : true;
      rig.label.position.y = demoMode ? 11.5 : 9.8;
      const labelScale = demoMode ? 1 : 0.72;
      rig.label.scale.set(6.8 * labelScale, 1.7 * labelScale, 1);
    }

    // Move the single core point light to the active core nearest the player (no extra shader lights).
    let lx = 0, lz = 0, ld = Infinity;
    for (const node of this.engine.cores) {
      if (!node.active) continue;
      const d = Math.hypot(node.x - this.engine.playerX, node.z - this.engine.playerZ);
      if (d < ld) { ld = d; lx = node.x; lz = node.z; }
    }
    this.coreLight.position.set(lx, 6.5, lz);
    this.coreLight.color.setHex(coreColor);
    this.coreLight.intensity = 30 + Math.sin(t * 4) * 5 + (ratio < 0.3 ? Math.sin(t * 16) * 12 : 0);

    for (let i = 0; i < this.portalRings.length; i++) {
      const ring = this.portalRings[i];
      ring.rotation.z = t * (0.6 + i * 0.08);
      this.laneMaterials[i].opacity = 0.1 + (Math.sin(t * 3 - i) * 0.5 + 0.5) * 0.12;
    }
  }

  private updatePlayerVisual(t: number): void {
    const e = this.engine;
    this.playerGroup.position.set(e.playerX, 0, e.playerZ);
    this.playerGroup.scale.setScalar(1.48);
    this.playerGroup.rotation.y = e.playerAngle;
    const bob = Math.abs(Math.sin(t * 12)) * 0.12 * e.playerMoving;
    this.playerGroup.position.y = bob;
    this.leftLeg.rotation.x = Math.sin(t * 13) * 0.7 * e.playerMoving;
    this.rightLeg.rotation.x = -this.leftLeg.rotation.x;
    this.playerRing.rotation.z = t;
    this.playerShieldRing.visible = e.playerInvuln > 0;
    this.playerShieldRing.scale.setScalar(1 + Math.sin(t * 30) * 0.1);
    this.playerGroup.visible = !(e.playerInvuln > 0 && e.dashTime <= 0 && Math.floor(t * 24) % 3 === 0 && e.phase !== "title");

    this.lbRig.visible = Boolean(e.weapons.lb);
    if (this.lbRig.visible) {
      this.lbDish.rotation.y = t * 4;
      this.lbRig.position.y = 2.45 + Math.sin(t * 3.5) * 0.1;
    }
    const fwLv = e.weapons.fw?.level ?? 0;
    this.fwRig.visible = fwLv > 0;
    this.fwRig.rotation.y = t * (1.4 + fwLv * 0.12);
    this.rlRig.visible = Boolean(e.weapons.rl);
    this.rlRig.rotation.y = -t * 1.8;
    this.playerLight.position.set(e.playerX, 3, e.playerZ);

    // CDN orbiting cache shards.
    if (this.lbRangeRing) {
      const lbLv = e.weapons.lb?.level ?? 0;
      this.lbRangeRing.visible = lbLv > 0 && e.phase !== "title";
      if (this.lbRangeRing.visible) {
        const rng = lbStats(lbLv).range;
        this.lbRangeRing.position.set(e.playerX, 0.055, e.playerZ);
        this.lbRangeRing.scale.set(rng, 1, rng);
        (this.lbRangeRing.material as THREE.MeshBasicMaterial).opacity = 0.08 + (e.weapons.lb ? Math.min(0.08, (1 - e.weapons.lb.timer / lbStats(lbLv).cooldown) * 0.08) : 0);
      }
    }
    const cdn = e.passives.cdn ?? 0;
    const shards = cdn > 0 ? Math.min(7, 1 + cdn) : 0;
    this.cacheMesh.count = shards;
    for (let i = 0; i < shards; i++) {
      const a = e.demoTime * 2.3 + (i / shards) * Math.PI * 2;
      this.dummy.position.set(e.playerX + Math.cos(a) * (2.5 + cdn * 0.14), 0.9, e.playerZ + Math.sin(a) * (2.5 + cdn * 0.14));
      this.dummy.rotation.set(t * 2, t * 3 + i, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.cacheMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.cacheMesh.instanceMatrix.needsUpdate = true;
  }

  private updateEnemyVisuals(t: number): void {
    const counts: Record<string, number> = { text: 0, video: 0, download: 0, bot: 0, sqli: 0, siege: 0 };
    const list = this.engine.enemiesPool.active;
    let shadowCount = 0;
    const bosses: (typeof list)[number][] = [];

    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.dead) continue;
      if (e.kind === "boss") { if (bosses.length < this.bossRigs.length) bosses.push(e); continue; }
      const pair = this.enemyMeshes.get(e.kind);
      if (!pair) continue;
      const idx = counts[e.kind]++;
      if (idx >= C.maxEnemies) continue;
      const def = ENEMY_DEFS[e.kind];
      const hitScale = e.hitFlash > 0 ? 1.22 : 1;
      const spawnScale = Math.min(1, e.age * 3);
      const s = def.scale * hitScale * spawnScale;
      const baseHover = e.kind === "text" ? 0.5 : e.kind === "video" ? 1.1 : e.kind === "siege" ? 1.25 : 0.85;
      const hover = e.kind === "siege" ? baseHover : baseHover + Math.sin(t * 5 + e.uid * 0.37) * 0.09;

      this.dummy.position.set(e.x, hover, e.z);
      const spin = e.kind === "text" || e.kind === "download" ? 0 : e.spin * 0.45;
      this.dummy.rotation.set(e.kind === "sqli" ? 0.3 : 0, e.kind === "siege" ? e.spin * 0.8 : e.angle + spin, 0);
      this.dummy.scale.set(s, s, s);
      this.dummy.updateMatrix();
      pair.body.setMatrixAt(idx, this.dummy.matrix);
      const bodyColor = e.stun > 0 ? 0x3a6b8c : e.burn > 0 && Math.floor(t * 20) % 2 === 0 ? COLORS.orange : def.color;
      pair.body.setColorAt(idx, this.tmpColor.setHex(bodyColor));

      const accentColor = e.stun > 0 ? 0x36e4ff : e.slow > 0.15 ? COLORS.amber : def.accent;
      if (e.kind === "siege") {
        const channeling = e.stun <= 0 && Math.hypot(e.x - e.anchorX, e.z - e.anchorZ) < 1.6;
        const pulse = channeling ? 1 + Math.sin(t * 9 + e.uid) * 0.16 : 0.9;
        this.setPart(pair.accent, idx, this.dummy.matrix, 0, 1.45, 0, 0.12, t * (channeling ? 3.4 : 1.2), 0, pulse, 1, pulse, accentColor);
      } else if (e.kind === "sqli") {
        this.setPart(pair.accent, idx, this.dummy.matrix, 0, 0, 0, Math.PI / 2, e.spin, 0, 1, 1, 1, accentColor);
      } else if (e.kind === "bot") {
        this.setPart(pair.accent, idx, this.dummy.matrix, 0, 0.52, 0, t * 3, e.spin * 2, 0, 1, 1, 1, accentColor);
      } else if (e.kind === "video") {
        this.setPart(pair.accent, idx, this.dummy.matrix, 0, 0.42, 0, 0, 0, 0, 1, 1, 1, accentColor);
      } else if (e.kind === "download") {
        this.setPart(pair.accent, idx, this.dummy.matrix, 0, 0.42, 0, 0, 0, 0, 1, 1, 1, accentColor);
      } else {
        this.setPart(pair.accent, idx, this.dummy.matrix, 0, 0.32, 0.22, 0, 0, 0, 1, 1, 1, accentColor);
      }

      this.dummy.position.set(e.x, 0.035, e.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(e.radius * 1.25);
      this.dummy.updateMatrix();
      this.enemyShadows.setMatrixAt(shadowCount++, this.dummy.matrix);
    }

    for (const kind of ENEMY_RENDER_KINDS) {
      const pair = this.enemyMeshes.get(kind)!;
      pair.body.count = pair.accent.count = counts[kind];
      pair.body.instanceMatrix.needsUpdate = pair.accent.instanceMatrix.needsUpdate = true;
      if (pair.body.instanceColor) pair.body.instanceColor.needsUpdate = true;
      if (pair.accent.instanceColor) pair.accent.instanceColor.needsUpdate = true;
    }
    this.enemyShadows.count = shadowCount;
    this.enemyShadows.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.bossRigs.length; i++) {
      const rig = this.bossRigs[i];
      const boss = bosses[i];
      rig.group.visible = Boolean(boss);
      if (!boss) continue;
      rig.group.position.set(boss.x, Math.sin(t * 2 + i) * 0.12, boss.z);
      rig.group.rotation.y = boss.angle + t * 0.25;
      rig.crown.rotation.z = t * (boss.stun > 0 ? 0.3 : boss.castTime > 0 ? 4.5 : 1.8);
      rig.ring.scale.setScalar(1 + Math.sin(t * 6) * 0.06);
      const rmat = rig.ring.material as THREE.MeshBasicMaterial;
      rmat.color.setHex(boss.stun > 0 ? COLORS.cyan : boss.castTime > 0 ? 0xe85dff : COLORS.red);
    }
  }

  private updateProjectilesAndLoot(t: number): void {
    const projectiles = this.engine.projPool.active;
    this.projMesh.count = projectiles.length;
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      this.dummy.position.set(p.x, p.team === 1 ? 0.95 : 1.05, p.z);
      this.dummy.rotation.set(0, p.angle, p.team === 1 ? t * 8 : 0);
      if (p.team === 1) this.dummy.scale.set(1.5, 1.5, 1.2);
      else if (p.kind === "pod") this.dummy.scale.set(0.95, 0.95, 0.85);
      else this.dummy.scale.set(0.85, 0.85, 1.15);
      this.dummy.updateMatrix();
      this.projMesh.setMatrixAt(i, this.dummy.matrix);
      this.projMesh.setColorAt(i, this.tmpColor.setHex(p.color));
    }
    this.projMesh.instanceMatrix.needsUpdate = true;
    if (this.projMesh.instanceColor) this.projMesh.instanceColor.needsUpdate = true;

    const particles = this.engine.partPool.active;
    this.partMesh.count = particles.length;
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const lifeRatio = Math.max(0.01, p.life / p.maxLife);
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(t * 5 + i, t * 7, 0);
      this.dummy.scale.setScalar(p.size * lifeRatio);
      this.dummy.updateMatrix();
      this.partMesh.setMatrixAt(i, this.dummy.matrix);
      this.partMesh.setColorAt(i, this.tmpColor.setHex(p.color));
    }
    this.partMesh.instanceMatrix.needsUpdate = true;
    if (this.partMesh.instanceColor) this.partMesh.instanceColor.needsUpdate = true;

    let xpCount = 0, specialCount = 0;
    const pickups = this.engine.pickupPool.active;
    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i];
      if (p.kind === "xp") {
        this.dummy.position.set(p.x, 0.85 + Math.sin(p.age * 5) * 0.15, p.z);
        this.dummy.rotation.set(0, p.age * 2.5, 0);
        const s = 1 + Math.min(0.85, Math.log2(p.value + 1) * 0.26);
        this.dummy.scale.setScalar(s);
        this.dummy.updateMatrix();
        this.xpMesh.setMatrixAt(xpCount, this.dummy.matrix);
        this.xpMesh.setColorAt(xpCount, this.tmpColor.setHex(p.value >= 8 ? 0xffe259 : p.value >= 4 ? 0x7dff5a : 0x2bff88));
        xpCount++;
      } else {
        this.dummy.position.set(p.x, 0.8 + Math.sin(p.age * 4) * 0.2, p.z);
        this.dummy.rotation.set(0.15, p.age * 2, 0.12);
        this.dummy.scale.setScalar(p.kind === "ssd" ? 1.12 : 0.95);
        this.dummy.updateMatrix();
        this.specialMesh.setMatrixAt(specialCount, this.dummy.matrix);
        this.specialMesh.setColorAt(specialCount, this.tmpColor.setHex(p.kind === "ssd" ? 0x4effb0 : 0xff5d73));
        specialCount++;
      }
    }
    this.xpMesh.count = xpCount;
    this.specialMesh.count = specialCount;
    this.xpMesh.instanceMatrix.needsUpdate = true;
    this.specialMesh.instanceMatrix.needsUpdate = true;
    if (this.xpMesh.instanceColor) this.xpMesh.instanceColor.needsUpdate = true;
    if (this.specialMesh.instanceColor) this.specialMesh.instanceColor.needsUpdate = true;

    const debris = this.engine.debrisPool.active;
    this.debrisMesh.count = debris.length;
    for (let i = 0; i < debris.length; i++) {
      const d = debris[i];
      this.dummy.position.set(d.x, d.y, d.z);
      this.dummy.rotation.set(d.rx, d.ry, 0);
      this.dummy.scale.setScalar(Math.min(1, d.life * 1.5));
      this.dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;
  }

  private updateClusterVisuals(t: number): void {
    let slotIndex = 0;
    const demoMode = this.engine.phase === "title";

    for (let i = 0; i < C.maxClusters; i++) {
      let c = this.engine.clusters[i];
      let useDemo = false;
      if (demoMode && i === 0) {
        c = this.demoCluster;
        useDemo = true;
        const cycle = t % 18;
        const active = Math.min(7, Math.floor(cycle / 2));
        c.activeDisk = active;
        for (let d = 0; d < 8; d++) {
          c.disks[d] = d < active ? 0 : d === active ? 100 - ((cycle % 2) / 2) * 100 : 100;
        }
        c.provisioning = 0;
        c.angle = t * 0.8;
        c.deployAnim = 1;
      }

      const rig = this.clusterRigs[i];
      const show = demoMode ? useDemo : c.active;
      rig.group.visible = show;
      if (!show) continue;

      const hopLift = demoMode ? 0 : Math.sin(Math.min(1, Math.max(0, (c.hop ?? 0))) * Math.PI) * 2.4;
      rig.group.position.set(c.x, hopLift, c.z);
      const deployScale = Math.max(0.05, c.deployAnim);
      rig.group.scale.set(deployScale, deployScale, deployScale);
      rig.fan.rotation.y = c.angle * 2;
      rig.turret.rotation.y = c.angle;
      rig.glow.scale.setScalar(0.6 + c.muzzle * 1.4);

      const ringMat = rig.ring.material as THREE.MeshBasicMaterial;
      ringMat.color.setHex(c.provisioning > 0 ? COLORS.red : c.failFlash > 0 ? COLORS.orange : COLORS.mint);
      if (c.provisioning > 0) {
        const progress = 1 - c.provisioning / Math.max(0.1, c.provisionMax);
        rig.ring.scale.setScalar(0.85 + progress * 0.2);
      } else rig.ring.scale.setScalar(1);

      for (let d = 0; d < 8; d++) {
        const hp = Math.max(0, Math.min(100, c.disks[d]));
        const a = c.angle * 0.35 + (d / 8) * Math.PI * 2;
        const radius = 1.92;
        const px = c.x + Math.cos(a) * radius;
        const pz = c.z + Math.sin(a) * radius;
        const hScale = Math.max(0.02, hp / 100);
        const baseY = 0.34 + hopLift;

        this.dummy.position.set(px, baseY + 0.5, pz);
        this.dummy.rotation.set(0, -a + Math.PI / 2, 0);
        this.dummy.scale.set(deployScale, deployScale, deployScale);
        this.dummy.updateMatrix();
        this.ssdFrames.setMatrixAt(slotIndex, this.dummy.matrix);

        if (hp <= 0.1) {
          this.dummy.scale.setScalar(0);
        } else {
          this.dummy.position.set(px, baseY + 0.44 * hScale + 0.03, pz);
          this.dummy.scale.set(deployScale, hScale * deployScale, deployScale);
        }
        this.dummy.updateMatrix();
        this.ssdCells.setMatrixAt(slotIndex, this.dummy.matrix);
        let col: number = COLORS.mint;
        if (hp < 25) col = Math.floor(t * 12) % 2 === 0 ? COLORS.red : 0x8a2030;
        else if (hp < 55) col = COLORS.amber;
        else if (d === c.activeDisk) col = 0xa8fff0;
        this.ssdCells.setColorAt(slotIndex, this.tmpColor.setHex(col));
        slotIndex++;
      }
    }

    this.ssdFrames.count = this.ssdCells.count = slotIndex;
    this.ssdFrames.instanceMatrix.needsUpdate = true;
    this.ssdCells.instanceMatrix.needsUpdate = true;
    if (this.ssdCells.instanceColor) this.ssdCells.instanceColor.needsUpdate = true;
  }

  private updateEffectVisuals(t: number): void {
    const zones = this.engine.zonePool.active;
    for (let i = 0; i < this.zoneGroups.length; i++) {
      const rig = this.zoneGroups[i];
      const z = zones[i];
      rig.group.visible = Boolean(z);
      if (!z) continue;
      const fade = Math.min(1, z.life * 1.4) * Math.min(1, (z.maxLife - z.life) * 5 + 0.1);
      rig.group.position.set(z.x, 0, z.z);
      rig.group.scale.set(z.radius, 1, z.radius);
      rig.outer.rotation.z = t * 1.4;
      rig.inner.rotation.z = -t * 2.1;
      rig.mat.opacity = (0.42 + Math.sin(t * 8) * 0.15) * fade;
    }

    const pulses = this.engine.pulsePool.active;
    for (let i = 0; i < this.pulseMeshes.length; i++) {
      const pItem = this.pulseMeshes[i];
      const p = pulses[i];
      pItem.mesh.visible = Boolean(p);
      if (!p) continue;
      const progress = 1 - p.life / p.maxLife;
      const r = p.fromR + (p.toR - p.fromR) * (1 - Math.pow(1 - progress, 2));
      pItem.mesh.position.set(p.x, 0.18, p.z);
      pItem.mesh.scale.setScalar(Math.max(0.05, r));
      pItem.mat.color.setHex(p.color);
      pItem.mat.opacity = Math.max(0, 1 - progress) * 0.85;
    }

    const beams = this.engine.beamPool.active;
    for (let i = 0; i < this.beamMeshes.length; i++) {
      const bItem = this.beamMeshes[i];
      const b = beams[i];
      bItem.mesh.visible = Boolean(b);
      if (!b) continue;
      const dx = b.x2 - b.x1, dz = b.z2 - b.z1;
      const len = Math.hypot(dx, dz);
      bItem.mesh.position.set((b.x1 + b.x2) / 2, 1.25, (b.z1 + b.z2) / 2);
      bItem.mesh.rotation.set(0, Math.atan2(dx, dz), 0);
      const w = (b.width || 0.16) * (0.45 + 0.55 * (b.life / b.maxLife));
      bItem.mesh.scale.set(w, w, Math.max(0.05, len));
      bItem.mat.color.setHex(b.color);
      bItem.mat.opacity = (b.life / b.maxLife) * 0.9;
    }

    if (this.strikeMesh) {
      const strikes = this.engine.strikePool.active;
      let sc = 0;
      for (let i = 0; i < strikes.length && sc < 48; i++) {
        const st = strikes[i];
        const ratio = Math.max(0, st.life / st.maxLife);
        const r = st.radius * 0.95 * (0.55 + 0.45 * ratio);
        this.dummy.position.set(st.x, 13, st.z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.set(r, 26, r);
        this.dummy.updateMatrix();
        this.strikeMesh.setMatrixAt(sc, this.dummy.matrix);
        this.strikeMesh.setColorAt(sc, this.tmpColor.setHex(st.color));
        sc++;
      }
      this.strikeMesh.count = sc;
      this.strikeMesh.instanceMatrix.needsUpdate = true;
      if (this.strikeMesh.instanceColor) this.strikeMesh.instanceColor.needsUpdate = true;
    }
  }

  private updateIncidentVisuals(t: number): void {
    let ringCount = 0;
    let discCount = 0;
    const pushRing = (x: number, z: number, r: number, color: number) => {
      if (ringCount >= 72 || r <= 0.05) return;
      this.dummy.position.set(x, 0.09, z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(r, 1, r);
      this.dummy.updateMatrix();
      this.hazardRingMesh.setMatrixAt(ringCount, this.dummy.matrix);
      this.hazardRingMesh.setColorAt(ringCount, this.tmpColor.setHex(color));
      ringCount++;
    };
    const pushDisc = (x: number, z: number, r: number, color: number) => {
      if (discCount >= 36 || r <= 0.05) return;
      this.dummy.position.set(x, 0.07, z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(r, 1, r);
      this.dummy.updateMatrix();
      this.hazardDiscMesh.setMatrixAt(discCount, this.dummy.matrix);
      this.hazardDiscMesh.setColorAt(discCount, this.tmpColor.setHex(color));
      discCount++;
    };

    for (const h of this.engine.hazardPool.active) {
      if (h.warnLeft > 0) {
        const ratio = Math.max(0, Math.min(1, 1 - h.warnLeft / h.warnTotal));
        pushRing(h.x, h.z, h.radius, 0xff3355);
        pushRing(h.x, h.z, h.radius * ratio, 0xffaa33);
        pushDisc(h.x, h.z, h.radius * (0.35 + 0.65 * ratio), 0xff2244);
      } else {
        pushRing(h.x, h.z, h.radius, Math.floor(t * 10) % 2 === 0 ? 0xff5522 : 0xffaa33);
        pushDisc(h.x, h.z, h.radius, 0xff3a11);
      }
    }

    // Boss cast ground telegraph on the targeted Prod Core.
    for (const e of this.engine.enemiesPool.active) {
      if (e.dead || e.kind !== "boss" || e.castTime <= 0) continue;
      const ratio = Math.max(0, Math.min(1, 1 - e.castTime / Math.max(0.1, e.castDuration)));
      pushRing(e.castTargetX, e.castTargetZ, 10.5, 0xe85dff);
      pushRing(e.castTargetX, e.castTargetZ, 10.5 * ratio, 0xff2e63);
      pushDisc(e.castTargetX, e.castTargetZ, 10.5, 0xd92662);
    }

    this.hazardRingMesh.count = ringCount;
    this.hazardDiscMesh.count = discCount;
    this.hazardRingMesh.instanceMatrix.needsUpdate = true;
    this.hazardDiscMesh.instanceMatrix.needsUpdate = true;
    if (this.hazardRingMesh.instanceColor) this.hazardRingMesh.instanceColor.needsUpdate = true;
    if (this.hazardDiscMesh.instanceColor) this.hazardDiscMesh.instanceColor.needsUpdate = true;

    for (let i = 0; i < this.beaconRigs.length; i++) {
      const rig = this.beaconRigs[i];
      const b = this.engine.beacons[i];
      rig.group.visible = Boolean(b) && this.engine.phase !== "title";
      if (!b || !rig.group.visible) continue;
      rig.group.position.set(b.x, 0, b.z);
      rig.crystal.rotation.y = t * 2.4;
      rig.crystal.position.y = 2.1 + Math.sin(t * 3) * 0.25;
      rig.progressRing.rotation.z = t * 1.5;
      const progScale = 0.45 + 0.55 * Math.min(1, b.progress / b.required);
      rig.progressRing.scale.set(progScale, 1, progScale);
      rig.ring.scale.setScalar(1 + Math.sin(t * 4) * 0.02);
      const fade = b.life < 4 ? 0.6 + 0.4 * Math.sin(t * 12) : 1;
      (rig.beam.material as THREE.MeshBasicMaterial).opacity = 0.18 * fade;
    }
  }

  screenToGround(clientX: number, clientY: number): { x: number; z: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, this.camera);
    this.camera.updateMatrixWorld();
    const point = new THREE.Vector3();
    const hit = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), point);
    if (!hit) return null;
    return { x: point.x, z: point.z };
  }

  private updateCamera(dtReal: number): void {
    const aspect = this.camera.aspect;
    const zoom = aspect < 0.75 ? 1.38 : aspect < 1.1 ? 1.16 : 1;
    const e = this.engine;

    if (e.phase === "title") {
      const t = e.demoTime * 0.09;
      const desiredX = Math.sin(t) * 28;
      const desiredZ = Math.cos(t) * 28;
      this.camPos.x += (desiredX - this.camPos.x) * Math.min(1, dtReal * 2.2);
      this.camPos.y += (25 - this.camPos.y) * Math.min(1, dtReal * 2.2);
      this.camPos.z += (desiredZ - this.camPos.z) * Math.min(1, dtReal * 2.2);
      this.camTarget.lerp(this.dummy.position.set(0, 1.8, 0), Math.min(1, dtReal * 3));
    } else {
      const tx = e.playerX * 0.66;
      const tz = e.playerZ * 0.62 - 0.8;
      this.camTarget.x += (tx - this.camTarget.x) * Math.min(1, dtReal * 8);
      this.camTarget.y = 0;
      this.camTarget.z += (tz - this.camTarget.z) * Math.min(1, dtReal * 8);
      const desiredX = this.camTarget.x;
      const desiredY = 32 * zoom;
      const desiredZ = this.camTarget.z + 27 * zoom;
      this.camPos.x += (desiredX - this.camPos.x) * Math.min(1, dtReal * 8);
      this.camPos.y += (desiredY - this.camPos.y) * Math.min(1, dtReal * 6);
      this.camPos.z += (desiredZ - this.camPos.z) * Math.min(1, dtReal * 8);
    }

    this.shakeEnergy = Math.max(0, this.shakeEnergy - dtReal * 1.8);
    const shake = e.shake && this.phaseAllowsShake() ? this.shakeEnergy : 0;
    this.camera.position.set(
      this.camPos.x + Math.sin(this.visualTime * 67) * shake * 0.7,
      this.camPos.y + Math.cos(this.visualTime * 53) * shake * 0.35,
      this.camPos.z + Math.sin(this.visualTime * 59) * shake * 0.7,
    );
    this.camera.lookAt(this.camTarget.x, this.camTarget.y, this.camTarget.z - (e.phase === "title" ? 0 : 1.5));
  }

  private phaseAllowsShake(): boolean {
    return this.engine.phase === "playing";
  }

  dispose(): void {
    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) {
        for (const m of mat) {
          const sm = m as THREE.SpriteMaterial;
          if (sm.map && sm.map !== this.floorTexture && sm.map !== this.glowTexture) sm.map.dispose();
          m.dispose();
        }
      } else if (mat) {
        mat.dispose();
      }
    });
    for (const off of this.onDispose) off();
    this.renderer.dispose();
  }
}
