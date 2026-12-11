/* Neon Tunnel 3D — Pure WebGL + Custom GLSL Shaders GPU-Accelerated 3D Runner */

(() => {
  const TUNNEL_R = 4.2;
  const SHIP_R = 3.15;
  const SHIP_Z = -5.2;
  const TUNNEL_LEN = 120;
  const STORAGE_BEST = 'neon_tunnel_3d_best_v1';

  // DOM
  const canvas = document.getElementById('glCanvas');
  const scoreVal = document.getElementById('scoreVal');
  const bestVal = document.getElementById('bestVal');
  const speedBadge = document.getElementById('speedBadge');
  const gpuBadge = document.getElementById('gpuBadge');
  const gpuDetail = document.getElementById('gpuDetail');
  const calloutLayer = document.getElementById('calloutLayer');

  const btnBoost = document.getElementById('btnBoost');
  const boostFill = document.getElementById('boostFill');
  const boostLabel = document.getElementById('boostLabel');

  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlayTitle');
  const overlayDesc = document.getElementById('overlayDesc');
  const resultBox = document.getElementById('resultBox');
  const resScore = document.getElementById('resScore');
  const resSpeed = document.getElementById('resSpeed');
  const resBest = document.getElementById('resBest');

  const btnPlay = document.getElementById('btnPlay');
  const btnMusic = document.getElementById('btnMusic');
  const btnSound = document.getElementById('btnSound');

  const audio = new window.TunnelAudio();

  // Initialize WebGL Context
  const gl = canvas.getContext('webgl', {
    antialias: true,
    alpha: false,
    depth: true,
    powerPreference: 'high-performance'
  });

  if (!gl) {
    gpuDetail.textContent = '⚠️ 此瀏覽器未啟用 WebGL';
    overlayDesc.textContent = '很抱歉，您的瀏覽器目前不支援 WebGL 3D 渲染。';
    return;
  }

  // Detect GPU Renderer Info for user display
  let gpuName = 'WebGL GPU';
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const raw = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      if (raw) gpuName = String(raw).replace(/^ANGLE \((.*)\)$/, '$1');
    }
  } catch (_) {}
  gpuDetail.textContent = `已連線硬體 GPU：${gpuName}`;

  /* ==================== Minimal 4x4 Matrix Math ==================== */
  function mat4Identity() {
    return new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1
    ]);
  }

  function mat4Perspective(fovRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovRad / 2);
    const nf = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, (2 * far * near) * nf, 0
    ]);
  }

  function mat4Mul(a, b) {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        out[c * 4 + r] =
          a[0 * 4 + r] * b[c * 4 + 0] +
          a[1 * 4 + r] * b[c * 4 + 1] +
          a[2 * 4 + r] * b[c * 4 + 2] +
          a[3 * 4 + r] * b[c * 4 + 3];
      }
    }
    return out;
  }

  function mat4Translate(x, y, z) {
    const m = mat4Identity();
    m[12] = x; m[13] = y; m[14] = z;
    return m;
  }

  function mat4RotateZ(rad) {
    const c = Math.cos(rad), s = Math.sin(rad);
    return new Float32Array([
      c, s, 0, 0,
      -s, c, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1
    ]);
  }

  function mat4RotateY(rad) {
    const c = Math.cos(rad), s = Math.sin(rad);
    return new Float32Array([
      c, 0, -s, 0,
      0, 1, 0, 0,
      s, 0, c, 0,
      0, 0, 0, 1
    ]);
  }

  function mat4RotateX(rad) {
    const c = Math.cos(rad), s = Math.sin(rad);
    return new Float32Array([
      1, 0, 0, 0,
      0, c, s, 0,
      0, -s, c, 0,
      0, 0, 0, 1
    ]);
  }

  function mat4Scale(sx, sy, sz) {
    const m = mat4Identity();
    m[0] = sx; m[5] = sy; m[10] = sz;
    return m;
  }

  /* ==================== GLSL Shaders ==================== */

  function compileShader(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error(gl.getShaderInfoLog(sh));
    }
    return sh;
  }

  function createProgram(vsSrc, fsSrc) {
    const p = gl.createProgram();
    gl.attachShader(p, compileShader(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, compileShader(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.error(gl.getProgramInfoLog(p));
    }
    return p;
  }

  // Program 1: Curving Procedural Neon Cyber-Grid Tunnel Shader
  const tunnelVS = `
    precision highp float;
    attribute vec3 aPos;
    attribute vec2 aUv;
    uniform mat4 uProj;
    uniform mat4 uView;
    uniform vec2 uCurve;
    varying vec2 vUv;
    varying float vDepth;
    void main() {
      vec4 wp = uView * vec4(aPos, 1.0);
      float zDist = max(0.0, -wp.z);
      wp.xy += uCurve * (zDist * zDist * 0.00115);
      vUv = aUv;
      vDepth = zDist;
      gl_Position = uProj * wp;
    }
  `;

  const tunnelFS = `
    precision highp float;
    varying vec2 vUv;
    varying float vDepth;
    uniform float uScroll;
    uniform float uTime;
    uniform float uHyper;
    uniform vec3 uColorA;
    uniform vec3 uColorB;

    void main() {
      // 16 longitudinal laser rails + scrolling neon rings
      float lanes = 16.0;
      float uGrid = abs(fract(vUv.x * lanes) - 0.5) * 2.0;
      float vCoord = vUv.y * 0.28 - uScroll * 0.28;
      float vGrid = abs(fract(vCoord) - 0.5) * 2.0;

      float lineU = smoothstep(0.90, 0.99, uGrid);
      float lineV = smoothstep(0.86, 0.985, vGrid);

      // Subtle glowing hexagonal/cyber panel shimmer
      float pulse = 0.72 + 0.28 * sin(vCoord * 3.14159 - uTime * 3.5);
      vec3 gridCol = mix(uColorA, uColorB, 0.5 + 0.5 * sin(vUv.x * 6.28318 + uTime * 0.9));

      // Hyper Boost turns grid dazzling golden-white!
      gridCol = mix(gridCol, vec3(1.0, 0.88, 0.35), uHyper * 0.75);

      // Deep dark glossy tunnel panels + crisp neon grid lines
      vec3 panelCol = mix(vec3(0.02, 0.015, 0.07), gridCol * 0.16, pulse);
      float lineGlow = max(lineU * 0.88, lineV * 1.15);
      vec3 col = panelCol + gridCol * lineGlow * (1.25 + uHyper * 0.7);

      // Hyperspace glowing core fog in the distance
      float fog = exp(-vDepth * 0.025);
      vec3 horizonCol = mix(uColorA * 0.55 + uColorB * 0.35, vec3(1.0, 0.9, 0.65), uHyper * 0.65);
      col = mix(horizonCol, col, clamp(fog, 0.0, 1.0));

      gl_FragColor = vec4(col, 1.0);
    }
  `;

  // Program 2: 3D Lit Emissive Mesh Shader (Obstacles, Crystals, Cyber Ship, Explosion Shards)
  const meshVS = `
    precision highp float;
    attribute vec3 aPos;
    attribute vec3 aNormal;
    uniform mat4 uProj;
    uniform mat4 uView;
    uniform mat4 uModel;
    uniform vec2 uCurve;
    uniform float uApplyCurve;
    varying vec3 vNormal;
    varying float vDepth;
    void main() {
      vec4 worldPos = uModel * vec4(aPos, 1.0);
      vec4 viewPos = uView * worldPos;
      float zDist = max(0.0, -viewPos.z);
      viewPos.xy += uCurve * (zDist * zDist * 0.00115) * uApplyCurve;
      vNormal = normalize((uModel * vec4(aNormal, 0.0)).xyz);
      vDepth = zDist;
      gl_Position = uProj * viewPos;
    }
  `;

  const meshFS = `
    precision highp float;
    varying vec3 vNormal;
    varying float vDepth;
    uniform vec3 uColor;
    uniform vec3 uEmissive;
    uniform vec3 uFogColor;
    uniform float uAlpha;

    void main() {
      vec3 n = normalize(vNormal);
      vec3 lightDir = normalize(vec3(0.25, 0.65, 0.72));
      float diff = max(dot(n, lightDir), 0.0);
      float rim = pow(max(0.001, 1.0 - abs(n.z)), 2.2);
      vec3 lit = uColor * (0.34 + 0.72 * diff) + uEmissive * (0.45 + 0.85 * rim);
      float fog = exp(-vDepth * 0.024);
      vec3 finalCol = mix(uFogColor, lit, clamp(fog, 0.0, 1.0));
      gl_FragColor = vec4(finalCol, uAlpha);
    }
  `;

  const tunnelProg = createProgram(tunnelVS, tunnelFS);
  const meshProg = createProgram(meshVS, meshFS);

  /* ==================== Procedural 3D GPU Geometry Builders ==================== */

  function makeBuffer(data) {
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    return buf;
  }

  // 1. Cylindrical 3D Tunnel Mesh (32 radial segments x 64 depth rings)
  function buildTunnelMesh() {
    const radSegs = 32;
    const zSegs = 64;
    const verts = [];
    const zStart = 4;
    const zEnd = -TUNNEL_LEN;

    for (let zi = 0; zi < zSegs; zi++) {
      const z0 = zStart + (zEnd - zStart) * (zi / zSegs);
      const z1 = zStart + (zEnd - zStart) * ((zi + 1) / zSegs);
      for (let ri = 0; ri < radSegs; ri++) {
        const u0 = ri / radSegs;
        const u1 = (ri + 1) / radSegs;
        const a0 = u0 * Math.PI * 2;
        const a1 = u1 * Math.PI * 2;

        const x0 = Math.cos(a0) * TUNNEL_R, y0 = Math.sin(a0) * TUNNEL_R;
        const x1 = Math.cos(a1) * TUNNEL_R, y1 = Math.sin(a1) * TUNNEL_R;

        // 2 triangles per quad
        verts.push(
          x0, y0, z0, u0, -z0,
          x1, y1, z0, u1, -z0,
          x1, y1, z1, u1, -z1,

          x0, y0, z0, u0, -z0,
          x1, y1, z1, u1, -z1,
          x0, y0, z1, u0, -z1
        );
      }
    }
    return { vbo: makeBuffer(verts), count: verts.length / 5 };
  }

  // Helper to push a flat-shaded triangle (pos + computed normal)
  function pushTri(arr, a, b, c) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    arr.push(
      a[0], a[1], a[2], nx, ny, nz,
      b[0], b[1], b[2], nx, ny, nz,
      c[0], c[1], c[2], nx, ny, nz
    );
  }

  function pushQuad(arr, a, b, c, d) {
    pushTri(arr, a, b, c);
    pushTri(arr, a, c, d);
  }

  // 2. 3D Curved Barrier Sector Wedge Mesh (unit span from -span/2 to +span/2)
  function buildArcBarrierMesh(spanRad, rInner = 1.35, rOuter = TUNNEL_R + 0.05, depth = 0.72) {
    const segs = Math.max(4, Math.ceil(spanRad / 0.22));
    const verts = [];
    const zF = depth * 0.5;
    const zB = -depth * 0.5;

    for (let i = 0; i < segs; i++) {
      const a0 = -spanRad / 2 + (spanRad * i) / segs;
      const a1 = -spanRad / 2 + (spanRad * (i + 1)) / segs;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);

      const i0F = [c0 * rInner, s0 * rInner, zF];
      const i1F = [c1 * rInner, s1 * rInner, zF];
      const o0F = [c0 * rOuter, s0 * rOuter, zF];
      const o1F = [c1 * rOuter, s1 * rOuter, zF];

      const i0B = [c0 * rInner, s0 * rInner, zB];
      const i1B = [c1 * rInner, s1 * rInner, zB];
      const o0B = [c0 * rOuter, s0 * rOuter, zB];
      const o1B = [c1 * rOuter, s1 * rOuter, zB];

      // Front face (facing camera +Z)
      pushQuad(verts, i0F, o0F, o1F, i1F);
      // Inner lip face (facing tunnel center)
      pushQuad(verts, i0B, i0F, i1F, i1B);
      // Back face
      pushQuad(verts, o0B, i0B, i1B, o1B);

      if (i === 0) pushQuad(verts, o0B, o0F, i0F, i0B);
      if (i === segs - 1) pushQuad(verts, i1B, i1F, o1F, o1B);
    }
    return { vbo: makeBuffer(verts), count: verts.length / 6 };
  }

  // 3. 3D Faceted Octahedron Crystal Orb Mesh
  function buildCrystalMesh(sz = 0.44) {
    const v = [];
    const top = [0, sz * 1.3, 0];
    const bot = [0, -sz * 1.3, 0];
    const p0 = [sz, 0, 0];
    const p1 = [0, 0, sz];
    const p2 = [-sz, 0, 0];
    const p3 = [0, 0, -sz];
    pushTri(v, top, p0, p1);
    pushTri(v, top, p1, p2);
    pushTri(v, top, p2, p3);
    pushTri(v, top, p3, p0);
    pushTri(v, bot, p1, p0);
    pushTri(v, bot, p2, p1);
    pushTri(v, bot, p3, p2);
    pushTri(v, bot, p0, p3);
    return { vbo: makeBuffer(v), count: v.length / 6 };
  }

  // 4. Sleek 3D Cyber-Starfighter Ship Mesh
  function buildShipMesh() {
    const v = [];
    const nose = [0, 0.02, -1.25];
    const tailTop = [0, 0.24, 0.55];
    const tailBot = [0, -0.14, 0.55];
    const wingL = [-0.92, -0.06, 0.62];
    const wingR = [0.92, -0.06, 0.62];
    const midL = [-0.28, 0.08, 0.2];
    const midR = [0.28, 0.08, 0.2];
    const finTop = [0, 0.48, 0.64];

    // Main sleek fuselage & swept wings
    pushTri(v, nose, tailTop, midL);
    pushTri(v, nose, midR, tailTop);
    pushTri(v, nose, midL, wingL);
    pushTri(v, nose, wingR, midR);
    pushTri(v, midL, tailTop, wingL);
    pushTri(v, midR, wingR, tailTop);
    // Underside
    pushTri(v, nose, wingL, tailBot);
    pushTri(v, nose, tailBot, wingR);
    // Back engine plate
    pushTri(v, tailTop, wingL, tailBot);
    pushTri(v, tailTop, tailBot, wingR);
    // Vertical stabilizer fin
    pushTri(v, [0, 0.14, -0.1], finTop, tailTop);
    pushTri(v, tailTop, finTop, [0, 0.14, -0.1]);

    return { vbo: makeBuffer(v), count: v.length / 6 };
  }

  // 5. Unit 3D Cube Mesh (for GPU explosion shards & thruster trails)
  function buildCubeMesh(s = 0.22) {
    const v = [];
    const a = [-s, -s, s], b = [s, -s, s], c = [s, s, s], d = [-s, s, s];
    const e = [-s, -s, -s], f = [s, -s, -s], g = [s, s, -s], h = [-s, s, -s];
    pushQuad(v, a, b, c, d);
    pushQuad(v, f, e, h, g);
    pushQuad(v, e, a, d, h);
    pushQuad(v, b, f, g, c);
    pushQuad(v, d, c, g, h);
    pushQuad(v, e, f, b, a);
    return { vbo: makeBuffer(v), count: v.length / 6 };
  }

  const tunnelMesh = buildTunnelMesh();
  const barrierQuarter = buildArcBarrierMesh(Math.PI * 0.56);
  const barrierHalf = buildArcBarrierMesh(Math.PI * 0.92);
  const barrierNarrow = buildArcBarrierMesh(Math.PI * 0.38);
  const crystalMesh = buildCrystalMesh(0.42);
  const shipMesh = buildShipMesh();
  const cubeMesh = buildCubeMesh(0.2);

  /* ==================== Color Themes Cycling as Speed Climbs ==================== */
  const THEMES = [
    { a: [0.05, 0.85, 1.0], b: [0.78, 0.25, 1.0] },  // Cyan / Violet
    { a: [1.0, 0.2, 0.58],  b: [0.15, 0.92, 0.96] }, // Magenta / Aqua
    { a: [0.1, 0.95, 0.55], b: [0.25, 0.55, 1.0] },  // Emerald / Azure
    { a: [1.0, 0.62, 0.1],  b: [1.0, 0.18, 0.45] }   // Solar Gold / Crimson
  ];

  function lerpVec3(u, v, t) {
    return [
      u[0] + (v[0] - u[0]) * t,
      u[1] + (v[1] - u[1]) * t,
      u[2] + (v[2] - u[2]) * t
    ];
  }

  /* ==================== Game State ==================== */
  let state = 'idle'; // 'idle' | 'playing' | 'gameover'
  let score = 0;
  let bestScore = Number(localStorage.getItem(STORAGE_BEST) || 0);
  let speed = 28; // units / sec
  let maxMach = 1.0;
  let scrollDist = 0;

  let playerAngle = -Math.PI / 2;
  let targetAngle = -Math.PI / 2;
  let shipBank = 0;

  let boostCharge = 0; // 0..100
  let hyperTimer = 0;
  let orbStreak = 0;

  let obstacles = []; // { z, rot, rotSpeed, sectors: [{ offset, span, mesh }], passed, smashed }
  let orbs = [];      // { z, angle, collected, phase }
  let shards = [];    // 3D GPU explosion / spark cubes { x, y, z, vx, vy, vz, color, life, scale }
  let nextSpawnZ = -34;
  let camShake = 0;
  let clock = 0;

  // Input state
  let dragPointer = null;
  let keys = { left: false, right: false };
  let prevPadBoost = false;

  // FPS counter
  let fpsFrames = 0;
  let fpsAccum = 0;
  let displayFps = 60;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function syncAudioButtons() {
    btnMusic.classList.toggle('active', audio.musicEnabled);
    btnMusic.classList.toggle('muted', !audio.musicEnabled);
    btnSound.textContent = audio.sfxEnabled ? '🔊' : '🔇';
    btnSound.classList.toggle('active', audio.sfxEnabled);
    btnSound.classList.toggle('muted', !audio.sfxEnabled);
  }

  function showCallout(text, color = '#67e8f9') {
    const el = document.createElement('div');
    el.className = 'callout';
    el.textContent = text;
    el.style.color = color;
    calloutLayer.appendChild(el);
    setTimeout(() => el.remove(), 980);
  }

  function updateHUD() {
    scoreVal.textContent = Math.floor(score).toLocaleString();
    if (Math.floor(score) > bestScore) {
      bestScore = Math.floor(score);
      try { localStorage.setItem(STORAGE_BEST, String(bestScore)); } catch (_) {}
    }
    bestVal.textContent = bestScore.toLocaleString();

    const mach = (speed / 26).toFixed(1);
    if (Number(mach) > maxMach) maxMach = Number(mach);
    speedBadge.textContent = hyperTimer > 0 ? '⚡ HYPERDRIVE!' : `MACH ${mach}`;

    if (hyperTimer > 0) {
      const pct = Math.min(100, (hyperTimer / 4.2) * 100);
      boostFill.style.width = `${pct.toFixed(0)}%`;
      boostLabel.textContent = `⚡ 無敵護盾衝刺 ${hyperTimer.toFixed(1)}s`;
      btnBoost.classList.add('ready');
      btnBoost.disabled = true;
    } else {
      boostFill.style.width = `${Math.min(100, boostCharge).toFixed(0)}%`;
      const ready = boostCharge >= 100;
      btnBoost.classList.toggle('ready', ready);
      btnBoost.disabled = !ready || state !== 'playing';
      boostLabel.textContent = ready ? '⚡ 點此啟動超光速護盾！' : `⚡ 充能中 ${Math.floor(boostCharge)}%`;
    }
  }

  function angleDiff(a, b) {
    let d = (a - b) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  function spawnObstacleWave(zPos) {
    const difficulty = Math.min(1, scrollDist / 2600);
    const patternRoll = Math.random();
    const baseAngle = Math.random() * Math.PI * 2;
    const spinChance = 0.25 + difficulty * 0.45;
    const rotSpeed = Math.random() < spinChance
      ? (Math.random() < 0.5 ? 1 : -1) * (0.45 + difficulty * 0.85)
      : 0;

    let sectors = [];
    let safeAngle = baseAngle + Math.PI;

    if (patternRoll < 0.34) {
      // Half-tunnel energy wall (clear 180° escape!)
      sectors = [{ offset: 0, span: Math.PI * 0.92, mesh: barrierHalf }];
      safeAngle = baseAngle + Math.PI;
    } else if (patternRoll < 0.68) {
      // Twin opposing laser blades (2 wide escape corridors!)
      sectors = [
        { offset: 0, span: Math.PI * 0.56, mesh: barrierQuarter },
        { offset: Math.PI, span: Math.PI * 0.56, mesh: barrierQuarter }
      ];
      safeAngle = baseAngle + Math.PI * 0.5;
    } else {
      // Triple narrow turbine fins (3 spinning escape gaps!)
      sectors = [
        { offset: 0, span: Math.PI * 0.38, mesh: barrierNarrow },
        { offset: (Math.PI * 2) / 3, span: Math.PI * 0.38, mesh: barrierNarrow },
        { offset: (Math.PI * 4) / 3, span: Math.PI * 0.38, mesh: barrierNarrow }
      ];
      safeAngle = baseAngle + Math.PI / 3;
    }

    obstacles.push({
      z: zPos,
      rot: baseAngle,
      rotSpeed,
      sectors,
      passed: false,
      smashed: false
    });

    // Place a tempting glowing 3D energy crystal in the safe gap (or slightly ahead)
    if (Math.random() < 0.72) {
      orbs.push({
        z: zPos + 5.5,
        angle: safeAngle,
        collected: false,
        phase: Math.random() * Math.PI * 2
      });
    }
  }

  function spawn3DExplosion(x, y, z, color, count = 24) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const elev = (Math.random() - 0.5) * Math.PI;
      const spd = 4 + Math.random() * 14;
      shards.push({
        x, y, z,
        vx: Math.cos(a) * Math.cos(elev) * spd,
        vy: Math.sin(elev) * spd,
        vz: Math.sin(a) * Math.cos(elev) * spd + 5,
        rot: Math.random() * 6,
        color,
        scale: 0.7 + Math.random() * 1.1,
        life: 1
      });
    }
  }

  function activateBoost() {
    if (state !== 'playing' || boostCharge < 100 || hyperTimer > 0) return;
    boostCharge = 0;
    hyperTimer = 4.2;
    camShake = 0.35;
    audio.hyperBoost();
    showCallout('⚡ HYPERDRIVE BOOST!', '#fde047');
    updateHUD();
  }

  function startGame() {
    audio.unlock();
    audio.startMusic();
    score = 0;
    speed = 28;
    maxMach = 1.0;
    scrollDist = 0;
    playerAngle = -Math.PI / 2;
    targetAngle = -Math.PI / 2;
    shipBank = 0;
    boostCharge = 30;
    hyperTimer = 0;
    orbStreak = 0;
    camShake = 0;

    obstacles = [];
    orbs = [];
    shards = [];
    nextSpawnZ = -38;
    for (let i = 0; i < 6; i++) {
      spawnObstacleWave(nextSpawnZ);
      nextSpawnZ -= 21;
    }

    state = 'playing';
    overlay.classList.remove('visible');
    updateHUD();
  }

  function triggerCrash() {
    state = 'gameover';
    camShake = 0.6;
    audio.crash();
    spawn3DExplosion(0, -SHIP_R, SHIP_Z, [1.0, 0.3, 0.55], 36);
    spawn3DExplosion(0, -SHIP_R, SHIP_Z, [0.4, 0.95, 1.0], 24);
    updateHUD();

    setTimeout(() => {
      if (state !== 'gameover') return;
      overlayTitle.textContent = '護盾破裂！';
      overlayDesc.textContent = '高速穿越霓虹隧道的極限挑戰，再飛一次刷新極速！';
      resScore.textContent = Math.floor(score).toLocaleString();
      resSpeed.textContent = `MACH ${maxMach.toFixed(1)}`;
      resBest.textContent = bestScore.toLocaleString();
      resultBox.classList.remove('hidden');
      btnPlay.textContent = '重新起飛';
      overlay.classList.add('visible');
    }, 520);
  }

  function pollGamepad(dt) {
    if (!navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    let pad = null;
    for (let i = 0; i < pads.length; i++) {
      if (pads[i] && pads[i].connected) { pad = pads[i]; break; }
    }
    if (!pad) return;

    const axisX = Math.abs(pad.axes[0] || 0) > 0.2 ? pad.axes[0] : 0;
    const dLeft = pad.buttons[14]?.pressed ? -1 : 0;
    const dRight = pad.buttons[15]?.pressed ? 1 : 0;
    const steer = axisX || (dLeft + dRight);
    if (steer !== 0 && state === 'playing') {
      targetAngle += steer * 3.8 * dt;
    }

    const boostBtn = Boolean(pad.buttons[0]?.pressed || pad.buttons[2]?.pressed || pad.buttons[5]?.pressed);
    if (boostBtn && !prevPadBoost) {
      if (state === 'playing') activateBoost();
      else if (state === 'idle' || state === 'gameover') startGame();
    }
    prevPadBoost = boostBtn;
  }

  function update(dt) {
    clock += dt;

    // Live FPS Counter
    fpsFrames++;
    fpsAccum += dt;
    if (fpsAccum >= 0.45) {
      displayFps = Math.round(fpsFrames / fpsAccum);
      gpuBadge.textContent = `GPU WebGL • ${displayFps} FPS`;
      fpsFrames = 0;
      fpsAccum = 0;
    }

    pollGamepad(dt);

    if (camShake > 0) camShake = Math.max(0, camShake - dt * 1.8);

    // Update 3D GPU Explosion Shards
    for (let i = shards.length - 1; i >= 0; i--) {
      const sh = shards[i];
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.z += sh.vz * dt;
      sh.rot += 7 * dt;
      sh.life -= dt * 1.6;
      if (sh.life <= 0) shards.splice(i, 1);
    }

    // Idle background autopilot cruise
    if (state !== 'playing') {
      scrollDist += 18 * dt;
      playerAngle += 0.35 * dt;
      return;
    }

    // Keyboard steering
    if (keys.left) targetAngle -= 3.6 * dt;
    if (keys.right) targetAngle += 3.6 * dt;

    const prevAngle = playerAngle;
    playerAngle += (targetAngle - playerAngle) * Math.min(1, dt * 15);
    const angularVel = (playerAngle - prevAngle) / Math.max(0.001, dt);
    shipBank += (Math.max(-0.7, Math.min(0.7, -angularVel * 0.14)) - shipBank) * Math.min(1, dt * 12);

    // Speed & Hyperdrive
    if (hyperTimer > 0) {
      hyperTimer = Math.max(0, hyperTimer - dt);
    }
    const baseSpeed = Math.min(62, 28 + scrollDist * 0.0085);
    speed = hyperTimer > 0 ? baseSpeed * 1.52 : baseSpeed;
    const dz = speed * dt;
    scrollDist += dz;
    score += dz * (hyperTimer > 0 ? 3.5 : 1.5);
    audio.setIntensity(baseSpeed / 28, hyperTimer > 0);

    // Passive tiny boost trickle
    if (hyperTimer <= 0) {
      boostCharge = Math.min(100, boostCharge + dt * 2.5);
    }

    // Move & Check Obstacles
    let furthestZ = 0;
    for (let i = obstacles.length - 1; i >= 0; i--) {
      const ob = obstacles[i];
      ob.z += dz;
      ob.rot += ob.rotSpeed * dt;
      if (ob.z < furthestZ) furthestZ = ob.z;

      if (!ob.smashed && Math.abs(ob.z - SHIP_Z) <= 0.65) {
        let hit = false;
        let minEdgeGap = 99;
        for (const sec of ob.sectors) {
          const secCenter = ob.rot + sec.offset;
          const d = Math.abs(angleDiff(playerAngle, secCenter));
          const halfSpan = sec.span * 0.5 - 0.08; // slightly forgiving hitbox
          if (d <= halfSpan) {
            hit = true;
            break;
          } else {
            minEdgeGap = Math.min(minEdgeGap, d - halfSpan);
          }
        }

        if (hit) {
          if (hyperTimer > 0) {
            // SMASH THROUGH BARRIER!
            ob.smashed = true;
            ob.passed = true;
            score += 250;
            camShake = 0.25;
            audio.smashBarrier();
            spawn3DExplosion(0, -SHIP_R, SHIP_Z - 0.5, [1.0, 0.85, 0.25], 20);
            showCallout('💥 SMASH! +250', '#fde047');
          } else {
            triggerCrash();
            return;
          }
        } else if (minEdgeGap < 0.16 && !ob.passed) {
          ob.closeCall = true;
        }
      }

      if (!ob.passed && ob.z > SHIP_Z + 0.8) {
        ob.passed = true;
        if (ob.closeCall && !ob.smashed) {
          score += 60;
          boostCharge = Math.min(100, boostCharge + 8);
          audio.closeCall();
          showCallout('⚡ CLOSE CALL! +60', '#67e8f9');
        }
      }

      if (ob.z > 6) obstacles.splice(i, 1);
    }

    // Spawn new waves far ahead
    const spacing = Math.max(15.5, 22 - (speed - 28) * 0.14);
    while (furthestZ > -TUNNEL_LEN + 18) {
      furthestZ -= spacing;
      spawnObstacleWave(furthestZ);
    }

    // Move & Collect 3D Energy Crystals
    for (let i = orbs.length - 1; i >= 0; i--) {
      const o = orbs[i];
      o.z += dz;
      if (!o.collected && Math.abs(o.z - SHIP_Z) <= 0.95) {
        if (Math.abs(angleDiff(playerAngle, o.angle)) <= 0.36) {
          o.collected = true;
          orbStreak++;
          score += 120 + orbStreak * 15;
          if (hyperTimer <= 0) boostCharge = Math.min(100, boostCharge + 22);
          audio.pickup(orbStreak);
          spawn3DExplosion(0, -SHIP_R, SHIP_Z, [0.4, 0.95, 1.0], 12);
          if (boostCharge >= 100) {
            showCallout('⚡ 護盾充能完畢！', '#fde047');
          }
        }
      }
      if (o.z > 6 || o.collected) {
        if (!o.collected && o.z > SHIP_Z + 1.5) orbStreak = 0;
        orbs.splice(i, 1);
      }
    }

    // Subtle ship thruster trail cubes
    if (Math.random() < (hyperTimer > 0 ? 0.95 : 0.45)) {
      shards.push({
        x: (Math.random() - 0.5) * 0.35,
        y: -SHIP_R - 0.05,
        z: SHIP_Z + 0.65,
        vx: (Math.random() - 0.5) * 0.6,
        vy: (Math.random() - 0.5) * 0.6,
        vz: 14,
        rot: Math.random() * 6,
        color: hyperTimer > 0 ? [1.0, 0.88, 0.25] : [0.3, 0.92, 1.0],
        scale: hyperTimer > 0 ? 0.55 : 0.34,
        life: 0.45
      });
    }

    updateHUD();
  }

  /* ==================== WebGL 3D Render Pipeline ==================== */

  function bindMeshAttribs(prog, vbo) {
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    const locPos = gl.getAttribLocation(prog, 'aPos');
    const locNorm = gl.getAttribLocation(prog, 'aNormal');
    if (locPos >= 0) {
      gl.enableVertexAttribArray(locPos);
      gl.vertexAttribPointer(locPos, 3, gl.FLOAT, false, 24, 0);
    }
    if (locNorm >= 0) {
      gl.enableVertexAttribArray(locNorm);
      gl.vertexAttribPointer(locNorm, 3, gl.FLOAT, false, 24, 12);
    }
  }

  function render() {
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    // Smoothly cycle theme colors over distance (always non-negative index)
    const themeFloat = (((scrollDist * 0.0022) % THEMES.length) + THEMES.length) % THEMES.length;
    const tIdx = Math.floor(themeFloat) % THEMES.length;
    const tNext = (tIdx + 1) % THEMES.length;
    const tFrac = themeFloat - Math.floor(themeFloat);
    const colA = lerpVec3(THEMES[tIdx].a, THEMES[tNext].a, tFrac);
    const colB = lerpVec3(THEMES[tIdx].b, THEMES[tNext].b, tFrac);
    const hyperAmt = hyperTimer > 0 ? Math.min(1, hyperTimer) : 0;
    const fogCol = [
      colA[0] * 0.55 + colB[0] * 0.35,
      colA[1] * 0.55 + colB[1] * 0.35,
      colA[2] * 0.55 + colB[2] * 0.35
    ];

    gl.clearColor(fogCol[0] * 0.12, fogCol[1] * 0.12, fogCol[2] * 0.16, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const aspect = canvas.width / Math.max(1, canvas.height);
    // Dynamic Warp FOV widens as speed / Hyper Boost climbs!
    const fovDeg = 64 + Math.min(18, (speed - 28) * 0.45) + hyperAmt * 12;
    const proj = mat4Perspective((fovDeg * Math.PI) / 180, aspect, 0.2, 130);

    // Smoothly curving rollercoaster tunnel vector
    const curveX = Math.sin(clock * 0.52) * 1.45;
    const curveY = Math.cos(clock * 0.37) * 1.15;

    // Camera Shake + World Rotation so player's angle sits cleanly at bottom (-PI/2)
    const sx = camShake > 0 ? (Math.random() - 0.5) * camShake * 0.45 : 0;
    const sy = camShake > 0 ? (Math.random() - 0.5) * camShake * 0.45 : 0;
    const worldRotZ = -Math.PI / 2 - playerAngle;
    const viewWorld = mat4Mul(mat4Translate(sx, 0.95 + sy, 0), mat4RotateZ(worldRotZ));
    const viewCamOnly = mat4Translate(sx, 0.95 + sy, 0);

    // 1. Render Infinite Neon Cyber-Grid Tunnel
    gl.useProgram(tunnelProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, tunnelMesh.vbo);
    const tPos = gl.getAttribLocation(tunnelProg, 'aPos');
    const tUv = gl.getAttribLocation(tunnelProg, 'aUv');
    if (tPos >= 0) {
      gl.enableVertexAttribArray(tPos);
      gl.vertexAttribPointer(tPos, 3, gl.FLOAT, false, 20, 0);
    }
    if (tUv >= 0) {
      gl.enableVertexAttribArray(tUv);
      gl.vertexAttribPointer(tUv, 2, gl.FLOAT, false, 20, 12);
    }

    gl.uniformMatrix4fv(gl.getUniformLocation(tunnelProg, 'uProj'), false, proj);
    gl.uniformMatrix4fv(gl.getUniformLocation(tunnelProg, 'uView'), false, viewWorld);
    gl.uniform2f(gl.getUniformLocation(tunnelProg, 'uCurve'), curveX, curveY);
    gl.uniform1f(gl.getUniformLocation(tunnelProg, 'uScroll'), scrollDist);
    gl.uniform1f(gl.getUniformLocation(tunnelProg, 'uTime'), clock);
    gl.uniform1f(gl.getUniformLocation(tunnelProg, 'uHyper'), hyperAmt);
    gl.uniform3fv(gl.getUniformLocation(tunnelProg, 'uColorA'), colA);
    gl.uniform3fv(gl.getUniformLocation(tunnelProg, 'uColorB'), colB);
    gl.drawArrays(gl.TRIANGLES, 0, tunnelMesh.count);

    // 2. Render 3D Obstacles, Energy Crystals, Ship & Shards
    gl.useProgram(meshProg);
    const uProj = gl.getUniformLocation(meshProg, 'uProj');
    const uView = gl.getUniformLocation(meshProg, 'uView');
    const uModel = gl.getUniformLocation(meshProg, 'uModel');
    const uCurve = gl.getUniformLocation(meshProg, 'uCurve');
    const uApplyCurve = gl.getUniformLocation(meshProg, 'uApplyCurve');
    const uColor = gl.getUniformLocation(meshProg, 'uColor');
    const uEmissive = gl.getUniformLocation(meshProg, 'uEmissive');
    const uFogColor = gl.getUniformLocation(meshProg, 'uFogColor');
    const uAlpha = gl.getUniformLocation(meshProg, 'uAlpha');

    gl.uniformMatrix4fv(uProj, false, proj);
    gl.uniform2f(uCurve, curveX, curveY);
    gl.uniform3fv(uFogColor, fogCol);

    // 2a. Rotating 3D Barrier Walls (world-rotated & curved)
    gl.uniformMatrix4fv(uView, false, viewWorld);
    gl.uniform1f(uApplyCurve, 1.0);
    gl.uniform1f(uAlpha, 0.94);

    for (const ob of obstacles) {
      if (ob.smashed) continue;
      for (const sec of ob.sectors) {
        bindMeshAttribs(meshProg, sec.mesh.vbo);
        const model = mat4Mul(mat4Translate(0, 0, ob.z), mat4RotateZ(ob.rot + sec.offset));
        gl.uniformMatrix4fv(uModel, false, model);
        gl.uniform3f(uColor, 1.0, 0.14, 0.42);
        gl.uniform3f(uEmissive, 1.0, 0.35, 0.62);
        gl.drawArrays(gl.TRIANGLES, 0, sec.mesh.count);
      }
    }

    // 2b. Spinning 3D Energy Crystals
    bindMeshAttribs(meshProg, crystalMesh.vbo);
    gl.uniform1f(uAlpha, 0.96);
    for (const o of orbs) {
      if (o.collected) continue;
      const cx = Math.cos(o.angle) * SHIP_R;
      const cy = Math.sin(o.angle) * SHIP_R;
      const spin = mat4Mul(mat4RotateY(clock * 3.2 + o.phase), mat4RotateX(clock * 1.8));
      const model = mat4Mul(mat4Translate(cx, cy, o.z), spin);
      gl.uniformMatrix4fv(uModel, false, model);
      gl.uniform3f(uColor, 0.35, 0.95, 1.0);
      gl.uniform3f(uEmissive, 1.0, 0.92, 0.35);
      gl.drawArrays(gl.TRIANGLES, 0, crystalMesh.count);
    }

    // 2c. Player 3D Cyber-Fighter Ship (camera-locked bottom center, banking dynamically)
    gl.uniformMatrix4fv(uView, false, viewCamOnly);
    gl.uniform1f(uApplyCurve, 0.0);

    if (state !== 'gameover') {
      bindMeshAttribs(meshProg, shipMesh.vbo);
      const hoverY = -SHIP_R + Math.sin(clock * 7) * 0.07;
      const shipModel = mat4Mul(
        mat4Translate(0, hoverY, SHIP_Z),
        mat4Mul(mat4RotateZ(shipBank), mat4RotateX(0.08))
      );
      gl.uniformMatrix4fv(uModel, false, shipModel);
      gl.uniform1f(uAlpha, 1.0);
      if (hyperAmt > 0) {
        gl.uniform3f(uColor, 1.0, 0.92, 0.45);
        gl.uniform3f(uEmissive, 1.0, 0.72, 0.15);
      } else {
        gl.uniform3f(uColor, 0.45, 0.92, 1.0);
        gl.uniform3f(uEmissive, 0.25, 0.65, 1.0);
      }
      gl.drawArrays(gl.TRIANGLES, 0, shipMesh.count);
    }

    // 2d. 3D GPU Explosion Shards & Thruster Sparks
    bindMeshAttribs(meshProg, cubeMesh.vbo);
    for (const sh of shards) {
      const m = mat4Mul(
        mat4Translate(sh.x, sh.y, sh.z),
        mat4Mul(mat4RotateX(sh.rot), mat4Mul(mat4RotateY(sh.rot * 0.7), mat4Scale(sh.scale, sh.scale, sh.scale)))
      );
      gl.uniformMatrix4fv(uModel, false, m);
      gl.uniform3fv(uColor, sh.color);
      gl.uniform3fv(uEmissive, sh.color);
      gl.uniform1f(uAlpha, Math.max(0, Math.min(1, sh.life)));
      gl.drawArrays(gl.TRIANGLES, 0, cubeMesh.count);
    }
  }

  /* ==================== Smooth 1:1 Touch Slide + Keyboard Input ==================== */

  canvas.addEventListener('pointerdown', (e) => {
    if (state !== 'playing') return;
    e.preventDefault();
    audio.unlock();
    canvas.setPointerCapture?.(e.pointerId);
    dragPointer = { id: e.pointerId, lastX: e.clientX };
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!dragPointer || dragPointer.id !== e.pointerId || state !== 'playing') return;
    e.preventDefault();
    const dx = e.clientX - dragPointer.lastX;
    dragPointer.lastX = e.clientX;
    // Direct responsive 360° orbit control
    targetAngle += dx * 0.0115;
  });

  canvas.addEventListener('pointerup', (e) => {
    if (dragPointer && dragPointer.id === e.pointerId) dragPointer = null;
  });
  canvas.addEventListener('pointercancel', () => { dragPointer = null; });
  canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = true;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = true;
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      if (state === 'idle' || state === 'gameover') startGame();
      else if (state === 'playing') activateBoost();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = false;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = false;
  });

  btnPlay.addEventListener('click', startGame);
  btnBoost.addEventListener('click', activateBoost);
  btnMusic.addEventListener('click', () => { audio.toggleMusic(); syncAudioButtons(); });
  btnSound.addEventListener('click', () => { audio.toggleSfx(); syncAudioButtons(); });

  // Init
  resize();
  syncAudioButtons();
  updateHUD();
  window.addEventListener('resize', resize);

  let last = null;
  function loop(now) {
    requestAnimationFrame(loop);
    if (last === null) last = now;
    const dt = Math.max(0, Math.min(0.033, (now - last) / 1000));
    last = now;
    update(dt);
    render();
  }

  requestAnimationFrame(loop);
})();
