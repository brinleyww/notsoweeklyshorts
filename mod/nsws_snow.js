// Snow for the holidays: it falls, settles on whatever is open to the sky (deeper the longer you stay on a track) and
// melts where cars drive. Drawing only: nothing here is read by the physics, so runs are the same with it on or off.
// - The block and ground materials get a white cover in their own shader (patch), so far scenery costs no extra draws.
// - Near the camera "3d" adds a layer over the upward faces, raised to the snow's depth. Its shader follows the view ray
//   down into the snow (heights = noise minus the melt map), so tyre tracks have walls and a floor.
// - The melt map is one square texture that wraps round and moves with the camera (texel = world / size), so only the
//   strip that comes into view is ever redrawn. The marks themselves are kept in a ring buffer.
// - The open-sky map is the track's height seen from straight above, drawn once per track.
(function () {
    "use strict";
    const FULL_AFTER = 80; // seconds on a track until the snow is at its deepest
    const START_AT = 0.3; // how much of it is there at first
    const REFILL = 45; // seconds for a melted mark to fill two thirds back up
    const DEPTH = 0.17; // metres
    const RANGE = { high: 85, low: 55 }; // how far out the 3D layer goes
    const MARKS = 16384;
    const STRIDE = 16; // ax, az, bx, bz, y, half width, strength, time, and 8 unused: a mark travels as an instance matrix
    const FRESH = 512; // most marks drawn in one frame
    const STEP = 8; // the melt map moves in steps this big

    let mode = "3d"; // "3d", "flat", "off"
    let flakesOn = true;
    let low = false;
    let T = null; // three.js
    let manager = null;
    let gl = null;
    let clock = 0;
    let amount = START_AT;

    const U = {
        snOn: { value: 0 },
        snAmount: { value: 0 },
        snDepth: { value: 0 },
        snRange: { value: RANGE.high },
        snMelt: { value: null },
        snMeltBox: { value: null }, // centre x, centre z, size, usable half size
        snTop: { value: null },
        snTopBox: { value: null }, // min x, min z, 1 / width, 1 / depth
        snTopBias: { value: 0.6 },
        snNoise: { value: null },
    };

    const COMMON = `
uniform float snOn, snAmount, snDepth, snRange, snTopBias;
uniform sampler2D snMelt, snTop, snNoise;
uniform vec4 snMeltBox, snTopBox;
varying vec3 snW;
// 0 under a roof, 1 in the open. Nine squares of the height map weighed by where the point is between them, so the edge
// is smooth; the drifts push it about, so it isn't straight.
float snOpen(vec3 w, float bias, vec2 wander) {
  vec2 uv = (w.xz + wander - snTopBox.xy) * snTopBox.zw;
  if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return 1.0;
  ivec2 size = textureSize(snTop, 0);
  vec2 at = uv * vec2(size), f = fract(at) - 0.5;
  ivec2 c = ivec2(at);
  vec3 wx = vec3(0.5 * (0.5 - f.x) * (0.5 - f.x), 0.75 - f.x * f.x, 0.5 * (0.5 + f.x) * (0.5 + f.x));
  vec3 wy = vec3(0.5 * (0.5 - f.y) * (0.5 - f.y), 0.75 - f.y * f.y, 0.5 * (0.5 + f.y) * (0.5 + f.y));
  float sum = 0.0;
  for (int j = -1; j <= 1; j++) {
    vec3 h = vec3(texelFetch(snTop, clamp(c + ivec2(-1, j), ivec2(0), size - 1), 0).r, texelFetch(snTop, clamp(c + ivec2(0, j), ivec2(0), size - 1), 0).r,
      texelFetch(snTop, clamp(c + ivec2(1, j), ivec2(0), size - 1), 0).r) - w.y;
    // a roof far overhead lets some drift in
    sum += wy[j + 1] * dot(wx, max(1.0 - step(bias, h), smoothstep(18.0, 70.0, h)));
  }
  return sum;
}
float snMelted(vec3 w) {
  vec2 off = abs(w.xz - snMeltBox.xy);
  float edge = snMeltBox.w - max(off.x, off.y);
  if (edge <= 0.0) return 0.0;
  vec4 m = textureLod(snMelt, w.xz / snMeltBox.z, 0.0);
  return abs(m.r - w.y) < 1.7 ? m.a * min(1.0, edge * 0.25) : 0.0;
}
// r the drifts, g the grain, ba the slope of the two
vec4 snRough(vec2 xz, float lod) { return textureLod(snNoise, xz * 0.03125, lod); }
// The same picture turned and seen at another size, so the drifts don't repeat across a track.
float snWide(vec2 xz) { return textureLod(snNoise, vec2(xz.x * 0.8 - xz.y * 0.6, xz.x * 0.6 + xz.y * 0.8) * 0.0083, 0.0).r; }
// How far the drifts have closed over a point: flat faces first, slopes later.
float snDrift(vec2 r, float wide, float up) {
  float x = snAmount * 1.3 - 0.12 - 0.55 * (1.0 - up) - (0.46 * r.r + 0.18 * mix(0.5, r.g, up * up) + 0.36 * wide);
  return smoothstep(-0.07, 0.1, x);
}
void main() {`;

    const VERT_DECL = "varying vec3 snW;\nuniform float snDepth, snRange;\nvoid main() {";
    const VERT_BASE = `#include <project_vertex>
  {
    vec4 snP = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      snP = instanceMatrix * snP;
    #endif
    snW = (modelMatrix * snP).xyz;
  }`;
    const VERT_LAYER = `vec4 mvPosition = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    mvPosition = instanceMatrix * mvPosition;
  #endif
  mvPosition = modelMatrix * mvPosition;
  mvPosition.y += snDepth;
  snW = mvPosition.xyz;
  mvPosition = viewMatrix * mvPosition;
  gl_Position = projectionMatrix * mvPosition;`;

    const SNOW = "vec3(0.79, 0.785, 0.81)";
    // How white it gets. The rest is the surface underneath, greens with most of their colour out: a line on the road still
    // shows, and grass doesn't turn the snow mint green.
    const WHITE = "0.72";
    const DUST = "0.62"; // the first thin fall, next to the drifts
    const UNDER = "mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15))), 0.75 * snC * smoothstep(0.0, 0.12, diffuseColor.g - diffuseColor.r))";
    const FRAG_BASE = `#include <color_fragment>
  vec3 snTilt = vec3(0.0);
  if (snOn > 0.0) {
    vec3 snDx = dFdx(snW), snDy = dFdy(snW), snN = normalize(cross(snDx, snDy));
    if (dot(snN, snW - cameraPosition) > 0.0) snN = -snN;
    float snUp = smoothstep(0.4, 0.75, snN.y);
    if (snUp > 0.0) {
      vec4 snR = textureGrad(snNoise, snW.xz * 0.03125, snDx.xz * 0.03125, snDy.xz * 0.03125);
      vec2 snG = (snR.ba - 0.5) * 2.0;
      float snM = snMelted(snW), snO = snOpen(snW, snTopBias, snG * 0.5);
      float snD = snDrift(snR.rg, snWide(snW.xz), snUp);
      // a dusting everywhere, thicker where the grain is high, and the drifts over it
      float snC = snO * snUp * max(snD, ${DUST} * smoothstep(0.95, 0.1, snR.g - 0.35 * snAmount));
      // wet where it has just melted
      diffuseColor.rgb *= 1.0 - 0.3 * snC * snM;
      snC *= 1.0 - smoothstep(0.2, 0.75, snM);
      diffuseColor.rgb = mix(${UNDER}, ${SNOW} * (0.94 + 0.06 * snR.g), snC * ${WHITE});
      snTilt = vec3(-snG.x, 0.0, -snG.y) * (0.45 * snC * (0.3 + 0.7 * snD));
    }
  }`;
    const FRAG_BASE_NORMAL = `#include <normal_fragment_maps>
  normal = normalize(normal + (viewMatrix * vec4(snTilt, 0.0)).xyz);`;

    // How deep the snow is over a point, 0 to 1. p.y is the surface under it.
    const LAYER_FUNCS = `
float snHigh(vec3 p, float lod, float open, float wide, float up) {
  vec2 r = snRough(p.xz, lod).rg;
  float m = snMelted(p);
  float lie = snDrift(r, wide, up) * open;
  // pushed up a little beside a track
  float rim = smoothstep(0.02, 0.2, m) * (1.0 - smoothstep(0.2, 0.5, m));
  return lie * ((0.42 + 0.4 * r.r + 0.14 * r.g) * (1.0 - smoothstep(0.12, 0.85, m)) + (0.14 + 0.14 * r.g) * rim);
}
void main() {`;
    const FRAG_LAYER = `#include <color_fragment>
  vec3 snN = normalize(cross(dFdx(snW), dFdy(snW)));
  if (dot(snN, snW - cameraPosition) > 0.0) snN = -snN;
  vec3 snV = snW - cameraPosition;
  float snFar = length(snV);
  if (snN.y < 0.45 || snFar > snRange || snOn <= 0.0) discard;
  snV /= snFar;
  vec3 snP = snW - vec3(0.0, snDepth, 0.0);
  float snO = snOpen(snP, snTopBias, (snRough(snP.xz, 0.0).ba - 0.5));
  float snW2 = snWide(snP.xz), snUp = smoothstep(0.4, 0.75, snN.y);
  if (snO <= 0.0) discard;
  float snLod = clamp(log2(snFar * 0.03), 0.0, 7.0);
  // from further away the depth is under a pixel
  float snSteps = snFar < 22.0 ? float(SN_STEPS) : snFar < 45.0 ? 5.0 : 2.0;
  // height over the surface falls evenly along the ray
  float snFall = -dot(snV, snN) / snN.y;
  float snLen = min(snDepth / max(snFall, 0.001), 2.5);
  vec3 snStep = snV * (snLen / snSteps);
  float snDrop = min(1.0, snLen * snFall / snDepth) / snSteps;
  float snH = 1.0, snA = 0.0, snWas = 1.0;
  vec3 snQ = snP;
  // points on the surface under the ray
  vec3 snFlat = snStep + vec3(0.0, snFall * snLen / snSteps, 0.0);
  bool snHit = false;
  for (int i = 0; i <= SN_STEPS && float(i) <= snSteps; i++) {
    snA = snHigh(snQ, snLod, snO, snW2, snUp);
    if (snA >= snH) { snHit = true; break; }
    snWas = snH - snA;
    snH -= snDrop;
    snQ += snFlat;
  }
  if (snHit && snH < 0.999) {
    float snBack = (snA - snH) / max(0.0001, snA - snH + snWas);
    snQ -= snFlat * snBack;
    snA = snHigh(snQ, snLod, snO, snW2, snUp);
  }
  if (!snHit || snA < 0.05) discard;
  float snE = 0.05 + snFar * 0.002;
  vec2 snG = vec2(snHigh(snQ + vec3(snE, 0.0, 0.0), snLod, snO, snW2, snUp) - snA, snHigh(snQ + vec3(0.0, 0.0, snE), snLod, snO, snW2, snUp) - snA) * (snDepth / snE);
  float snFade = 1.0 - smoothstep(0.6, 1.0, snFar / snRange);
  vec3 snUpN = normalize(vec3(snN.x / snN.y - snG.x * snFade, 1.0, snN.z / snN.y - snG.y * snFade));
  // blue in the hollows, a glint here and there
  vec2 snS = snRough(snQ.xz * 6.3, 0.0).rg;
  float snGlint = step(0.84, snS.g) * step(0.6, fract(snS.r * 37.0 + dot(snV, vec3(9.0, 13.0, 7.0)))) * (1.0 - smoothstep(5.0, 18.0, snFar));
  float snC = 1.0;
  diffuseColor.rgb = mix(${UNDER}, mix(vec3(0.45, 0.53, 0.68), ${SNOW}, smoothstep(0.05, 0.5, snA)) * (0.94 + 0.06 * snRough(snQ.xz, snLod).g), ${WHITE}) + 0.35 * snGlint;`;
    const FRAG_LAYER_NORMAL = `#include <normal_fragment_maps>
  normal = normalize((viewMatrix * vec4(snUpN, 0.0)).xyz);`;

    // Before the renderer's addMaterial, which wraps onBeforeCompile and uses its text as the program's key: what differs
    // between materials has to be in their defines.
    function patch(material, layer) {
        if (!material || material.userData.nswsSnow) return material;
        material.userData.nswsSnow = true;
        material.defines = { ...material.defines, [layer ? "SN_LAYER" : "SN_BASE"]: 1 };
        const before = material.onBeforeCompile;
        material.onBeforeCompile = function (shader, renderer) {
            before && before.call(this, shader, renderer);
            if (!shader.fragmentShader.includes("#include <color_fragment>") || !shader.vertexShader.includes("#include <project_vertex>")) return;
            ready();
            Object.assign(shader.uniforms, U);
            const isLayer = !!this.defines?.SN_LAYER;
            shader.vertexShader = shader.vertexShader.replace("void main() {", VERT_DECL).replace("#include <project_vertex>", isLayer ? VERT_LAYER : VERT_BASE);
            shader.fragmentShader = shader.fragmentShader
                .replace("void main() {", isLayer ? COMMON.replace("void main() {", LAYER_FUNCS) : COMMON)
                .replace("#include <color_fragment>", isLayer ? FRAG_LAYER : FRAG_BASE);
            shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_maps>", isLayer ? FRAG_LAYER_NORMAL : FRAG_BASE_NORMAL);
        }.bind(material);
        return material;
    }
    const sources = new Set(); // the block material: its meshes get the layer
    function track(material) {
        patch(material, false);
        sources.add(material);
        return material;
    }

    // ---------- textures ----------

    // Wind-blown drifts, grain and their slopes, painted once by the graphics card into a square that repeats every 32 m.
    function paintNoise() {
        const N = 512;
        const target = new T.WebGLRenderTarget(N, N, {
            depthBuffer: false,
            wrapS: T.RepeatWrapping,
            wrapT: T.RepeatWrapping,
            magFilter: T.LinearFilter,
            minFilter: T.LinearMipmapLinearFilter,
            generateMipmaps: true,
            anisotropy: low ? 2 : 8,
        });
        const paint = new T.ShaderMaterial({
            depthTest: false,
            depthWrite: false,
            vertexShader: "varying vec2 at; void main() { at = position.xy * 0.5 + 0.5; gl_Position = vec4(position, 1.0); }",
            fragmentShader: `varying vec2 at;
vec2 turn(ivec2 c, int n, int seed) {
  c = ((c % n) + n) % n;
  uint h = uint(c.x) * 374761393u + uint(c.y) * 668265263u + uint(seed) * 2246822519u;
  h = (h ^ (h >> 13)) * 1274126177u;
  float a = float((h ^ (h >> 16)) & 65535u) / 65536.0 * 6.2831853;
  return vec2(cos(a), sin(a));
}
float wave(vec2 p, int n, int seed) {
  p *= float(n);
  ivec2 c = ivec2(floor(p));
  vec2 f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(dot(turn(c, n, seed), f), dot(turn(c + ivec2(1, 0), n, seed), f - vec2(1, 0)), u.x),
    mix(dot(turn(c + ivec2(0, 1), n, seed), f - vec2(0, 1)), dot(turn(c + ivec2(1, 1), n, seed), f - vec2(1, 1)), u.x), u.y);
}
vec2 both(vec2 p) {
  // bent by a slower noise, so the drifts have tails instead of being round
  vec2 q = p + 0.05 * vec2(wave(p, 5, 1), wave(p, 5, 2)) + 0.012 * vec2(wave(p, 17, 3), wave(p, 17, 4));
  float d = wave(q, 6, 5) + 0.55 * wave(q, 13, 6) + 0.32 * wave(q, 29, 7) + 0.17 * wave(q, 61, 8);
  float g = wave(p, 61, 9) + 0.7 * wave(p, 113, 10) + 0.55 * wave(p, 211, 11);
  return clamp(0.5 + vec2(0.85 * d, 0.6 * g), 0.0, 1.0);
}
void main() {
  float e = 1.0 / ${N}.0;
  vec2 c = both(at), x = both(at + vec2(e, 0.0)) - both(at - vec2(e, 0.0)), y = both(at + vec2(0.0, e)) - both(at - vec2(0.0, e));
  gl_FragColor = vec4(c, clamp(0.5 + vec2(2.2 * x.x + 0.16 * x.y, 2.2 * y.x + 0.16 * y.y), 0.0, 1.0));
}`,
        });
        const quad = new T.Mesh(new T.PlaneGeometry(2, 2), paint), scene = new T.Scene();
        quad.frustumCulled = false;
        scene.add(quad);
        gl.setRenderTarget(target);
        gl.render(scene, new T.OrthographicCamera());
        quad.geometry.dispose();
        paint.dispose();
        U.snNoise.value = target.texture;
        painted = true;
    }
    let painted = false;

    function ready() {
        if (U.snNoise.value || !(T ??= window.__nswsTHREE)) return;
        U.snMeltBox.value = new T.Vector4(0, 0, 1, 0);
        U.snTopBox.value = new T.Vector4(0, 0, 0, 0);
        const blank = new T.DataTexture(new Uint8Array(4), 1, 1);
        blank.needsUpdate = true;
        U.snNoise.value = U.snMelt.value = U.snTop.value = blank;
    }

    // ---------- the melt map ----------

    const marks = new Float32Array(MARKS * STRIDE);
    let head = 0, total = 0; // next slot, how many hold a mark
    let fresh = 0; // marks not drawn yet
    let melt = null;

    function makeMelt() {
        const size = low ? 96 : 144, res = low ? 1024 : 2048;
        const target = new T.WebGLRenderTarget(res, res, {
            type: T.HalfFloatType,
            format: T.RGBAFormat,
            depthBuffer: false,
            wrapS: T.RepeatWrapping,
            wrapT: T.RepeatWrapping,
            generateMipmaps: false,
        });
        // Every mark, for strips that come into view, and this frame's few in a small buffer of their own.
        const quad = new T.PlaneGeometry(2, 2);
        const stamp = new T.ShaderMaterial({
            depthTest: false,
            depthWrite: false,
            // alpha keeps the deepest melt, red the height of the newest mark
            blending: T.CustomBlending,
            blendEquation: T.AddEquation,
            blendSrc: T.OneFactor,
            blendDst: T.ZeroFactor,
            blendEquationAlpha: T.MaxEquation,
            blendSrcAlpha: T.OneFactor,
            blendDstAlpha: T.OneFactor,
            transparent: true,
            uniforms: { tile: { value: new T.Vector2() }, size: { value: size }, now: { value: 0 } },
            vertexShader: `uniform vec2 tile; uniform float size, now;
varying vec2 p; varying vec4 e; varying vec3 m;
void main() {
  vec4 ends = instanceMatrix[0], info = instanceMatrix[1];
  vec2 d = ends.zw - ends.xy; float l = length(d); d = l > 0.0001 ? d / l : vec2(1.0, 0.0);
  float w = info.y;
  p = (ends.xy + ends.zw) * 0.5 + d * position.x * (l * 0.5 + w) + vec2(-d.y, d.x) * position.y * w;
  e = ends; m = vec3(info.x, w, info.z * exp((info.w - now) / ${REFILL.toFixed(1)}));
  gl_Position = m.z < 0.01 ? vec4(2.0, 2.0, 0.0, 1.0) : vec4((p - tile) / size * 2.0 - 1.0, 0.0, 1.0);
}`,
            fragmentShader: `varying vec2 p; varying vec4 e; varying vec3 m;
void main() {
  vec2 a = p - e.xy, b = e.zw - e.xy;
  float d = length(a - b * clamp(dot(a, b) / max(dot(b, b), 0.0001), 0.0, 1.0)) / m.y;
  if (d >= 1.0) discard;
  gl_FragColor = vec4(m.x, 0.0, 0.0, m.z * (1.0 - smoothstep(0.45, 1.0, d)));
}`,
        });
        const refill = new T.ShaderMaterial({
            depthTest: false,
            depthWrite: false,
            transparent: true,
            blending: T.CustomBlending,
            blendEquation: T.AddEquation,
            blendSrc: T.ZeroFactor,
            blendDst: T.OneFactor,
            blendSrcAlpha: T.ZeroFactor,
            blendDstAlpha: T.SrcAlphaFactor,
            uniforms: { keep: { value: 1 } },
            vertexShader: "void main() { gl_Position = vec4(position, 1.0); }",
            fragmentShader: "uniform float keep; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, keep); }",
        });
        const quads = [marks, new Float32Array(FRESH * STRIDE)].map((array) => {
            const mesh = new T.InstancedMesh(quad, stamp, 1);
            mesh.instanceMatrix.array = array;
            mesh.instanceMatrix.count = array.length / STRIDE;
            mesh.instanceMatrix.setUsage(35048 /* DYNAMIC_DRAW */);
            mesh.frustumCulled = false;
            return { mesh, buffer: mesh.instanceMatrix };
        });
        const wash = new T.Mesh(new T.PlaneGeometry(2, 2), refill);
        wash.frustumCulled = false;
        const scene = new T.Scene(), washScene = new T.Scene();
        scene.add(quads[0].mesh, quads[1].mesh);
        washScene.add(wash);
        melt = { size, res, target, quads, quad, stamp, refill, scene, washScene, cx: 1e9, cz: 1e9, washedAt: clock, camera: new T.OrthographicCamera() };
        U.snMelt.value = target.texture;
        fresh = 0;
    }

    function dropMelt() {
        if (!melt) return;
        melt.target.dispose();
        melt.quad.dispose();
        melt.quads.forEach((q) => q.mesh.dispose());
        melt.stamp.dispose();
        melt.refill.dispose();
        melt = null;
    }

    // Draws `count` marks of one buffer into the part of the map that holds this world rectangle.
    function drawMarks(x0, z0, x1, z1, which, count, wipe) {
        const { size, res, target } = melt;
        for (const q of melt.quads) q.mesh.visible = q === which;
        which.mesh.count = count;
        melt.stamp.uniforms.now.value = clock;
        const k = res / size;
        for (let tx = Math.floor(x0 / size); tx * size < x1; tx++)
            for (let tz = Math.floor(z0 / size); tz * size < z1; tz++) {
                const ax = Math.max(x0 - tx * size, 0), bx = Math.min(x1 - tx * size, size);
                const az = Math.max(z0 - tz * size, 0), bz = Math.min(z1 - tz * size, size);
                if (bx <= ax || bz <= az) continue;
                const left = Math.round(ax * k), low = Math.round(az * k);
                target.scissor.set(left, low, Math.round(bx * k) - left, Math.round(bz * k) - low);
                target.scissorTest = true;
                gl.setRenderTarget(target);
                if (wipe) gl.clear(true, false, false);
                if (!count) continue;
                melt.stamp.uniforms.tile.value.set(tx * size, tz * size);
                melt.stamp.uniformsNeedUpdate = true;
                gl.render(melt.scene, melt.camera);
            }
        target.scissorTest = false;
    }

    let unsent = 0; // marks the big buffer on the GPU doesn't have yet
    function updateMelt(camera) {
        if (!melt) {
            makeMelt();
            unsent = MARKS;
        }
        const e = camera.matrixWorld.elements, { size, quads } = melt, half = size / 2;
        // a little ahead of the camera, where the player looks
        const flat = Math.hypot(e[8], e[10]) || 1, ahead = size * 0.2 * Math.min(1, flat);
        const cx = Math.round((e[12] - (e[8] / flat) * ahead) / STEP) * STEP, cz = Math.round((e[14] - (e[10] / flat) * ahead) / STEP) * STEP;
        U.snMeltBox.value.set(cx, cz, size, half);
        const newOnes = Math.min(fresh, FRESH);
        fresh = 0;
        const moved = cx !== melt.cx || cz !== melt.cz;
        const wash = clock - melt.washedAt > 0.5;
        if (!moved && !newOnes && !wash) return;
        gl.setClearColor(0x000000, 0);
        if (wash) {
            melt.refill.uniforms.keep.value = Math.exp((melt.washedAt - clock) / REFILL);
            melt.washedAt = clock;
            gl.setRenderTarget(melt.target);
            gl.render(melt.washScene, melt.camera);
        }
        if (moved) {
            const { buffer } = quads[0];
            if (unsent) {
                buffer.clearUpdateRanges();
                if (unsent < MARKS) {
                    const from = (head - unsent + MARKS) % MARKS, first = Math.min(unsent, MARKS - from);
                    buffer.addUpdateRange(from * STRIDE, first * STRIDE);
                    if (unsent > first) buffer.addUpdateRange(0, (unsent - first) * STRIDE);
                }
                buffer.needsUpdate = true;
                unsent = 0;
            }
            const dx = cx - melt.cx, dz = cz - melt.cz;
            const strip = (x0, z0, x1, z1) => drawMarks(x0, z0, x1, z1, quads[0], total, true);
            if (Math.abs(dx) >= size || Math.abs(dz) >= size) strip(cx - half, cz - half, cx + half, cz + half);
            else {
                if (dx) strip(dx > 0 ? cx + half - dx : cx - half, cz - half, dx > 0 ? cx + half : cx - half - dx, cz + half);
                if (dz) strip(cx - half, dz > 0 ? cz + half - dz : cz - half, cx + half, dz > 0 ? cz + half : cz - half - dz);
            }
            melt.cx = cx;
            melt.cz = cz;
        }
        if (newOnes) {
            const { buffer } = quads[1];
            for (let i = 0; i < newOnes; i++) {
                const from = ((head - newOnes + i + MARKS) % MARKS) * STRIDE;
                buffer.array.set(marks.subarray(from, from + STRIDE), i * STRIDE);
            }
            buffer.clearUpdateRanges();
            buffer.addUpdateRange(0, newOnes * STRIDE);
            buffer.needsUpdate = true;
            drawMarks(cx - half, cz - half, cx + half, cz + half, quads[1], newOnes, false);
        }
    }

    function mark(ax, az, bx, bz, y, width, strength) {
        const o = head * STRIDE;
        marks[o] = ax;
        marks[o + 1] = az;
        marks[o + 2] = bx;
        marks[o + 3] = bz;
        marks[o + 4] = y;
        marks[o + 5] = width;
        marks[o + 6] = strength;
        marks[o + 7] = clock;
        head = (head + 1) % MARKS;
        total = Math.min(MARKS, total + 1);
        fresh++;
        unsent = Math.min(MARKS, unsent + 1);
    }

    // Every drawn car, every frame, with its latest state. The wheels melt right through, the belly only the top.
    const TELEPORT = 12;
    function car(owner, state, dt) {
        if (!U.snOn.value || !(dt > 0) || !state.hasStarted) return;
        const p = state.position, last = (owner.__snow ??= { at: null, wheels: [null, null, null, null], belly: null, spray: 0 });
        const speed = last.at ? Math.hypot(p.x - last.at[0], p.y - last.at[1], p.z - last.at[2]) / dt : 0;
        last.at = [p.x, p.y, p.z];
        const gap = Math.max(0.35, Math.min(3, speed / 30));
        let cx = 0, cy = 0, cz = 0, touching = 0;
        for (let i = 0; i < 4; i++) {
            const c = state.wheelContact[i];
            if (!c || c.normal.y < 0.4) {
                last.wheels[i] = null;
                continue;
            }
            const { x, y, z } = c.position, was = last.wheels[i];
            cx += x;
            cy += y;
            cz += z;
            touching++;
            const far = was ? Math.hypot(x - was[0], y - was[1], z - was[2]) : 0;
            if (was && far < gap) continue;
            const from = was && far < TELEPORT ? was : [x, y, z];
            mark(from[0], from[2], x, z, (from[1] + y) / 2, 0.36, 1);
            last.wheels[i] = [x, y, z];
            if (i > 1 && speed > 7) spray(x, y, z, (x - from[0]) / (far || 1), (z - from[2]) / (far || 1), speed);
        }
        if (touching < 3) return void (last.belly = null);
        const x = cx / touching, y = cy / touching, z = cz / touching, was = last.belly;
        const far = was ? Math.hypot(x - was[0], y - was[1], z - was[2]) : 0;
        if (was && far < gap * 1.5) return;
        const from = was && far < TELEPORT ? was : [x, y, z];
        mark(from[0], from[2], x, z, (from[1] + y) / 2, 1.25, 0.34);
        last.belly = [x, y, z];
    }

    // ---------- the layer over the track's upward faces ----------

    const layers = new Map(); // track mesh -> { layer, up (its geometry) }
    const cuts = new WeakMap(); // geometry's index or positions -> directions -> index of the upward triangles
    let ground = null; // the ground's material: the first one patched
    let layerMaterial = null, groundLayer = null, scanIn = 0, todo = [];
    let bounds = "", topDirty = false, topAt = 0;

    // World "up" as the part's own frame sees it, for every way its instances are turned.
    function upsOf(mesh) {
        const a = mesh.instanceMatrix.array, seen = new Map();
        for (let i = 0; i < mesh.count * 16; i += 16) {
            const u = [a[i + 1], a[i + 5], a[i + 9]], k = u.map((v) => Math.round(v * 20)).join();
            seen.has(k) || seen.set(k, u);
        }
        return seen;
    }

    function upwardIndex(mesh, material) {
        const g = mesh.geometry, pos = g.attributes.position, index = g.index, ups = upsOf(mesh);
        const owner = index ?? pos, key = [...ups.keys()].sort().join("|");
        let byKey = cuts.get(owner);
        byKey || cuts.set(owner, (byKey = new Map()));
        if (byKey.has(key)) return byKey.get(key);
        const dirs = [...ups.values()], out = [], P = pos.array, S = pos.isInterleavedBufferAttribute ? pos.data.stride : pos.itemSize, O = pos.offset ?? 0;
        const ranges = Array.isArray(material) && g.groups.length ? g.groups.filter((r) => sources.has(material[r.materialIndex])) : [{ start: 0, count: Infinity }];
        const all = index ? index.count : pos.count, at = (i) => (index ? index.array[i] : i);
        for (const { start, count } of ranges)
            for (let i = start; i + 2 < Math.min(all, start + count) + 0; i += 3) {
                const a = at(i), b = at(i + 1), c = at(i + 2), ai = a * S + O, bi = b * S + O, ci = c * S + O;
                const ux = P[bi] - P[ai], uy = P[bi + 1] - P[ai + 1], uz = P[bi + 2] - P[ai + 2], vx = P[ci] - P[ai], vy = P[ci + 1] - P[ai + 1], vz = P[ci + 2] - P[ai + 2];
                const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.sqrt(nx * nx + ny * ny + nz * nz);
                if (l && dirs.some((d) => nx * d[0] + ny * d[1] + nz * d[2] > 0.42 * l)) out.push(a, b, c);
            }
        const result = out.length ? new T.BufferAttribute(pos.count > 65535 ? new Uint32Array(out) : new Uint16Array(out), 1) : null;
        byKey.set(key, result);
        return result;
    }

    function build(mesh) {
        const entry = { layer: null };
        layers.set(mesh, entry);
        const index = upwardIndex(mesh, mesh.material);
        if (!index) return;
        const g = new T.BufferGeometry();
        g.setAttribute("position", mesh.geometry.attributes.position);
        g.setAttribute("normal", mesh.geometry.attributes.normal);
        g.setAttribute("color", mesh.geometry.attributes.color);
        g.setIndex(index);
        const layer = new T.InstancedMesh(g, layerMaterial, 0);
        layer.instanceMatrix = mesh.instanceMatrix;
        layer.count = mesh.count;
        mesh.boundingSphere || mesh.computeBoundingSphere();
        mesh.boundingBox || mesh.computeBoundingBox();
        layer.boundingSphere = mesh.boundingSphere;
        layer.boundingBox = mesh.boundingBox;
        layer.matrixAutoUpdate = layer.matrixWorldAutoUpdate = false;
        layer.receiveShadow = true;
        layer.visible = false;
        layer.userData.nswsSnow = true;
        entry.layer = layer;
        topDirty = true;
        topAt = clock + 0.4;
    }

    function drop(mesh) {
        const { layer } = layers.get(mesh);
        layers.delete(mesh);
        layer && dispose(layer);
    }

    function dispose(layer) {
        layer.removeFromParent();
        layer.dispose();
        // the index and the attributes belong to others; only this geometry's own state goes
        layer.geometry.dispose();
    }

    function scan(scene) {
        for (const [mesh, { layer }] of layers) {
            if (mesh.parent) continue;
            // The game swaps a track's meshes for merged ones a while after it loads: the old snow stays on the same
            // surfaces until the new meshes have theirs.
            layers.delete(mesh);
            layer && old.push(layer);
            oldUntil = clock + 4;
            topDirty = true;
            topAt = clock + 0.4;
            scanIn = 0;
        }
        todo = todo.filter((m) => m.parent);
        if (--scanIn > 0) return;
        scanIn = 20;
        const waiting = new Set(todo);
        for (const o of scene.children) {
            if (!o.isInstancedMesh || o.userData.nswsSnow || layers.has(o) || waiting.has(o)) continue;
            if (Array.isArray(o.material) ? o.material.some((m) => sources.has(m)) : sources.has(o.material)) todo.push(o);
        }
        if (todo.length > waiting.size) {
            // nearest last, which is built first
            const e = lastCamera.matrixWorld.elements, far = new Map();
            for (const m of todo) {
                m.boundingSphere || m.computeBoundingSphere();
                const { center: c, radius } = m.boundingSphere;
                far.set(m, Math.hypot(c.x - e[12], c.y - e[13], c.z - e[14]) - radius);
            }
            todo.sort((a, b) => far.get(b) - far.get(a));
        }
        if (old.length && (!todo.length || clock > oldUntil)) dropOld();
    }

    let old = [], oldUntil = 0;
    function dropOld() {
        old.forEach(dispose);
        old = [];
    }

    function clearLayers() {
        dropOld();
        for (const mesh of [...layers.keys()]) drop(mesh);
        todo = [];
    }

    function groundPlane() {
        const g = new T.PlaneGeometry(2 * RANGE.high, 2 * RANGE.high);
        g.rotateX(-Math.PI / 2);
        g.setAttribute("color", new T.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
        const m = new T.Mesh(g, layerMaterial);
        m.receiveShadow = true;
        m.frustumCulled = false;
        m.userData.nswsSnow = true;
        return m;
    }

    // ---------- open sky ----------

    let topTarget = null, topMaterial = null;
    function drawTop() {
        topDirty = false;
        const box = new T.Box3(), scene = new T.Scene();
        topMaterial ??= new T.ShaderMaterial({
            vertexShader: "varying float y; void main() { vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); y = w.y; gl_Position = projectionMatrix * viewMatrix * w; }",
            fragmentShader: "varying float y; void main() { gl_FragColor = vec4(y, 0.0, 0.0, 1.0); }",
        });
        for (const { layer } of layers.values()) {
            if (!layer) continue;
            box.union(layer.boundingBox);
            // A stand-in that shares everything; it is never disposed, which would free the shared buffers.
            const m = new T.InstancedMesh(layer.geometry, topMaterial, 0);
            m.instanceMatrix = layer.instanceMatrix;
            m.count = layer.count;
            m.frustumCulled = false;
            scene.add(m);
        }
        if (box.isEmpty()) return U.snTopBox.value.set(0, 0, 0, 0);
        const key = [...box.min.toArray(), ...box.max.toArray()].map(Math.round).join();
        if (key !== bounds) {
            bounds = key;
            newTrack();
        }
        const pad = 4, w = box.max.x - box.min.x + 2 * pad, d = box.max.z - box.min.z + 2 * pad;
        const res = low ? 1024 : 2048, fit = (v) => Math.max(64, Math.min(res, Math.ceil(v * 5)));
        const rw = fit(w), rd = fit(d);
        if (topTarget?.width !== rw || topTarget?.height !== rd) {
            topTarget?.dispose();
            topTarget = new T.WebGLRenderTarget(rw, rd, { type: T.HalfFloatType, format: T.RGBAFormat, minFilter: T.NearestFilter, magFilter: T.NearestFilter, generateMipmaps: false });
        }
        // Looking down with +z up the picture, so texture coordinates are world x and z.
        const cam = new T.OrthographicCamera(-w / 2, w / 2, d / 2, -d / 2, 1, box.max.y - box.min.y + 12);
        const mx = (box.min.x + box.max.x) / 2, mz = (box.min.z + box.max.z) / 2;
        cam.position.set(mx, box.max.y + 6, mz);
        cam.up.set(0, 0, 1);
        cam.lookAt(mx, box.min.y, mz);
        cam.updateMatrixWorld();
        // seen from above with +z up, +x points left
        cam.projectionMatrix.elements[0] *= -1;
        cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
        topMaterial.side = T.DoubleSide;
        gl.setRenderTarget(topTarget);
        gl.setClearColor(0x000000, 0);
        gl.clear(true, true, false);
        gl.render(scene, cam);
        U.snTop.value = topTarget.texture;
        U.snTopBox.value.set(box.min.x - pad, box.min.z - pad, 1 / w, 1 / d);
        U.snTopBias.value = 0.5 + 1.6 * Math.max(w / rw, d / rd);
    }

    function newTrack() {
        amount = START_AT;
        head = total = fresh = 0;
        if (melt) melt.cx = 1e9;
    }

    // ---------- things in the air: flakes, spray, fireworks ----------

    const SPRAY = 900, BURSTS = 14, SPARKS = 170;
    let air = null;
    const POINT_FRAG = "varying vec4 tint; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; gl_FragColor = vec4(tint.rgb, tint.a * (1.0 - d) * (1.0 - d)); }";
    // a spark: white hot in the middle
    const SPARK_FRAG = "varying vec4 tint; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; gl_FragColor = vec4(mix(tint.rgb, vec3(1.0), 0.75 * smoothstep(0.45, 0.0, d)), tint.a * smoothstep(1.0, 0.55, d)); }";

    function points(count, attributes, uniforms, vertexShader, fragmentShader) {
        const g = new T.BufferGeometry();
        for (const [name, size, array] of attributes) g.setAttribute(name, new T.BufferAttribute(array ?? new Float32Array(count * size), size));
        g.boundingSphere = new T.Sphere(new T.Vector3(), Infinity);
        const m = new T.Points(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms, vertexShader, fragmentShader: fragmentShader ?? POINT_FRAG }));
        m.frustumCulled = false;
        m.matrixAutoUpdate = false;
        m.renderOrder = 5;
        m.userData.nswsSnow = true;
        return m;
    }

    function makeAir() {
        const px = { value: 1 }, now = { value: 0 };
        const N = low ? 1500 : 4600;
        // Flakes are little quads that stretch along the way they cross the screen, so they streak past at speed.
        const spot = new Float32Array(N * 12), seed = new Float32Array(N * 16), index = new Uint16Array(N * 6);
        for (let i = 0; i < N; i++) {
            const p = [Math.random(), Math.random(), Math.random()], a = Math.random(), b = Math.random();
            for (let k = 0; k < 4; k++) {
                spot.set(p, (i * 4 + k) * 3);
                seed.set([a, b, k & 1 ? 1 : -1, k & 2 ? 1 : -1], (i * 4 + k) * 4);
            }
            index.set([0, 1, 2, 2, 1, 3].map((k) => k + i * 4), i * 6);
        }
        const fg = new T.BufferGeometry();
        fg.setAttribute("position", new T.BufferAttribute(spot, 3));
        fg.setAttribute("seed", new T.BufferAttribute(seed, 4));
        fg.setIndex(new T.BufferAttribute(index, 1));
        const flow = { value: new T.Vector3() };
        const flakes = new T.Mesh(fg, new T.ShaderMaterial({
            transparent: true, depthWrite: false, side: T.DoubleSide,
            uniforms: { px, now, flow, snTop: U.snTop, snTopBox: U.snTopBox },
            vertexShader: `attribute vec4 seed; uniform float px, now; uniform vec3 flow; uniform sampler2D snTop; uniform vec4 snTopBox; varying vec3 q;
void main() {
  vec3 box = vec3(56.0, 34.0, 56.0);
  vec3 p = position * box + now * vec3(1.6, -2.1 - 1.7 * seed.x, 0.9) + vec3(sin(now * (0.7 + seed.y) + seed.x * 40.0), 0.0, cos(now * (0.6 + seed.x) + seed.y * 40.0)) * 0.7;
  p = mod(p - cameraPosition + box * 0.5, box) - box * 0.5 + cameraPosition;
  vec2 uv = (p.xz - snTopBox.xy) * snTopBox.zw;
  bool under = uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0 && textureLod(snTop, uv, 0.0).r > p.y;
  vec4 a = viewMatrix * vec4(p, 1.0), b = viewMatrix * vec4(p + flow, 1.0);
  float d = length(a.xyz);
  if (under || p.y < 0.0 || a.z > -0.8 || b.z > -0.4) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 sa = a.xy / -a.z, sb = b.xy / -b.z, way = sb - sa;
  float l = length(way), w = max(0.022 + 0.026 * seed.y, 1.1 * -a.z / px) / -a.z;
  vec2 u = l > 0.0001 ? way / l : vec2(1.0, 0.0);
  // a long streak is the same snow spread thinner
  float thin = 1.0 / (1.0 + 0.35 * l / w);
  q = vec3(seed.zw, 0.95 * smoothstep(1.0, 3.5, d) * (1.0 - smoothstep(20.0, 28.0, d)) * max(thin, 0.3));
  vec2 s = mix(sa, sb, seed.z * 0.5 + 0.5) + u * seed.z * w + vec2(-u.y, u.x) * seed.w * w;
  float z = seed.z > 0.0 ? b.z : a.z;
  gl_Position = projectionMatrix * vec4(s * -z, z, 1.0);
}`,
            fragmentShader: "varying vec3 q; void main() { float d = dot(q.xy, q.xy); if (d > 1.0) discard; gl_FragColor = vec4(0.95, 0.98, 1.0, q.z * (1.0 - d)); }",
        }));
        flakes.frustumCulled = false;
        flakes.matrixAutoUpdate = false;
        flakes.renderOrder = 5;
        flakes.userData.nswsSnow = true;
        const puffs = points(SPRAY, [["position", 3], ["speed", 3], ["born", 2]], { px, now, snTop: U.snTop, snTopBox: U.snTopBox, snTopBias: U.snTopBias, snAmount: U.snAmount }, `attribute vec3 speed; attribute vec2 born;
uniform float px, now, snTopBias, snAmount; uniform sampler2D snTop; uniform vec4 snTopBox; varying vec4 tint;
void main() {
  float t = now - born.x, life = 0.55 + 0.4 * born.y;
  vec2 uv = (position.xz - snTopBox.xy) * snTopBox.zw;
  bool under = uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0 && textureLod(snTop, uv, 0.0).r > position.y + snTopBias;
  vec3 p = position + speed * (1.0 - exp(-2.2 * t)) / 2.2 + vec3(0.0, -3.2 * t * t, 0.0);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  tint = vec4(0.93, 0.96, 1.0, 0.62 * snAmount * (1.0 - t / life));
  gl_Position = under || t > life || t < 0.0 || born.x <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
  gl_PointSize = clamp((0.45 + 1.7 * t + 0.1 * born.y) * px / max(0.3, -mv.z), 2.0, 110.0);
}`);
        const S = BURSTS * SPARKS, dir = new Float32Array(S * 3), which = new Float32Array(S * 2);
        for (let i = 0; i < S; i++) {
            const y = 1 - (2 * ((i % SPARKS) + 0.5)) / SPARKS, a = i * 2.39996, r = Math.sqrt(1 - y * y), k = 0.82 + 0.18 * Math.random();
            dir.set([Math.cos(a) * r * k, y * k, Math.sin(a) * r * k], i * 3);
            which.set([Math.floor(i / SPARKS), Math.random()], i * 2);
        }
        const bursts = points(S, [["position", 3, dir], ["which", 2, which]], {
            px, now,
            at: { value: Array.from({ length: BURSTS }, () => new T.Vector4(0, 0, 0, -99)) },
            look: { value: Array.from({ length: BURSTS }, () => new T.Vector4(1, 1, 1, 1)) },
        }, `attribute vec2 which; uniform float px, now; uniform vec4 at[${BURSTS}], look[${BURSTS}]; varying vec4 tint;
void main() {
  int i = int(which.x + 0.5); vec4 a = at[i], c = look[i];
  float t = now - a.w, life = 2.1 + 0.9 * which.y;
  vec3 p;
  if (t < 0.0) { // the rocket on its way up
    float up = t + 0.9;
    p = a.xyz + vec3(0.0, -t * t * 55.0, 0.0) - vec3(0.0, which.y * 3.0, 0.0);
    tint = vec4(1.0, 0.85, 0.55, up > 0.0 ? 0.6 * (1.0 - which.y) : 0.0);
  } else {
    p = a.xyz + position * c.w * (1.0 - exp(-2.4 * t)) + vec3(0.0, -2.6 * t * t, 0.0);
    float f = clamp(1.0 - t / life, 0.0, 1.0);
    float twinkle = t > 1.0 ? 0.55 + 0.45 * sin(now * 38.0 + which.y * 90.0) : 1.0;
    tint = vec4(mix(c.rgb, vec3(1.0), 0.8 * exp(-5.0 * t)), min(1.0, 1.7 * f) * twinkle);
  }
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = tint.a <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
  gl_PointSize = clamp(1.5 * px / max(1.0, -mv.z), 3.0, 34.0);
}`, SPARK_FRAG);
        bursts.visible = puffs.visible = false;
        air = { px, now, flow, was: null, flakes, puffs, bursts, next: 0, burst: 0, burstsUntil: 0, puffsUntil: 0, dirty: 0 };
    }

    function spray(x, y, z, dx, dz, speed) {
        if (!air || low) return;
        const a = air.puffs.geometry.attributes, k = Math.min(1, speed / 45);
        for (let n = 0; n < 4; n++) {
            const i = air.next, side = n & 1 ? 1 : -1, r = Math.random();
            air.next = (i + 1) % SPRAY;
            a.position.setXYZ(i, x + (r - 0.5) * 0.3, y + 0.05, z + (Math.random() - 0.5) * 0.3);
            const out = side * (0.6 + 2.2 * r) * k;
            a.speed.setXYZ(i, dx * speed * 0.25 - dz * out, 1.2 + 3.4 * k * Math.random(), dz * speed * 0.25 + dx * out);
            a.born.setXY(i, clock, Math.random());
        }
        air.dirty = 1;
        air.puffsUntil = clock + 1;
    }

    const COLORS = [[1, 0.12, 0.1], [0.1, 0.95, 0.25], [0.15, 0.35, 1], [1, 0.68, 0.08], [1, 0.2, 0.8], [0.6, 0.2, 1]];
    let lastCamera = null;
    // One firework in front of the camera, high enough to stay off the road.
    function firework() {
        if (!air || !lastCamera) return;
        const e = lastCamera.matrixWorld.elements, i = air.burst, u = air.bursts.material.uniforms;
        air.burst = (i + 1) % BURSTS;
        const a = Math.atan2(-e[8], -e[10]) + (Math.random() - 0.5) * 1.5, d = 90 + 90 * Math.random();
        u.at.value[i].set(e[12] + Math.sin(a) * d, Math.max(0, e[13]) + d * (0.22 + 0.3 * Math.random()), e[14] + Math.cos(a) * d, clock + 0.9);
        u.look.value[i].set(...COLORS[Math.floor(Math.random() * COLORS.length)], 17 + 13 * Math.random());
        air.burstsUntil = Math.max(air.burstsUntil, clock + 4.2);
    }

    // ---------- each frame ----------

    let lastAt = 0, wasLow = null, failed = false;
    const saved = { color: null };
    // Called by the renderer just before it draws the scene.
    function frame(m, renderer, scene, camera, lowPerformance) {
        if (failed || renderer.domElement?.id !== "screen") return;
        const at = performance.now(), dt = Math.min(0.1, (at - lastAt) / 1000);
        lastAt = at;
        clock += dt;
        const on = mode !== "off";
        try {
            T ??= window.__nswsTHREE;
            if (!T) return;
            ready();
            if (manager !== m) {
                manager = m;
                gl = renderer;
                clearLayers();
                layerMaterial = patch(new T.MeshLambertMaterial({ vertexColors: true }), true);
                layerMaterial.defines.SN_STEPS = 9;
                m.addMaterial(layerMaterial);
            }
            low = !!lowPerformance || !!window.__nswsSoftwareGL;
            if (low !== wasLow) {
                wasLow = low;
                dropMelt();
                if (air) for (const p of [air.flakes, air.puffs, air.bursts]) (p.removeFromParent(), p.geometry.dispose(), p.material.dispose());
                air = null;
                topDirty = true;
            }
            lastCamera = camera;
            air || makeAir();
            U.snOn.value = on ? 1 : 0;
            if (on) {
                amount = Math.min(1, amount + (dt * (1 - START_AT)) / FULL_AFTER);
                scan(scene);
                const until = performance.now() + (old.length ? 4 : 2);
                while (todo.length && performance.now() < until) build(todo.pop());
            } else if (layers.size) clearLayers();
            const deep = on && mode === "3d" && !window.__nswsSoftwareGL;
            U.snAmount.value = 0.15 + 0.95 * amount;
            U.snDepth.value = DEPTH * (0.35 + 0.65 * amount);
            const range = (U.snRange.value = low ? RANGE.low : RANGE.high);
            const e = camera.matrixWorld.elements;
            for (const [mesh, { layer }] of layers) {
                if (!layer) continue;
                if (deep && !layer.parent) scene.add(layer);
                const s = layer.boundingSphere, x = s.center.x - e[12], y = s.center.y - e[13], z = s.center.z - e[14], r = s.radius + range;
                layer.visible = deep && mesh.visible && x * x + y * y + z * z < r * r;
            }
            groundLayer ??= groundPlane();
            groundLayer.parent || scene.add(groundLayer);
            if (ground && groundLayer.visible) {
                const a = groundLayer.geometry.attributes.color, { r, g, b } = ground.color;
                if (a.array[0] !== Math.fround(r) || a.array[1] !== Math.fround(g)) {
                    for (let i = 0; i < a.count; i++) a.setXYZ(i, r, g, b);
                    a.needsUpdate = true;
                }
            }
            groundLayer.visible = deep && e[13] < range;
            groundLayer.position.set(Math.round(e[12] / 8) * 8, 0, Math.round(e[14] / 8) * 8);

            for (const p of [air.flakes, air.puffs, air.bursts]) p.parent || scene.add(p);
            air.now.value = clock;
            air.px.value = renderer.domElement.height * 0.5 * camera.projectionMatrix.elements[5];
            // how far the world moves past the camera in a sixtieth of a second; a cut to another view is no movement
            const w = air.was;
            if (dt > 0) {
                const k = w ? 1 / (60 * dt) : 0, x = w ? (w[0] - e[12]) * k : 0, y = w ? (w[1] - e[13]) * k : 0, z = w ? (w[2] - e[14]) * k : 0;
                const f = air.flow.value, jump = x * x + y * y + z * z > 9;
                jump ? f.set(0, 0, 0) : f.set(f.x + (x - f.x) * 0.25, f.y + (y - f.y) * 0.25, f.z + (z - f.z) * 0.25);
                air.was = [e[12], e[13], e[14]];
            }
            air.flakes.visible = flakesOn && !window.__nswsSoftwareGL;
            air.puffs.visible = on && clock < air.puffsUntil;
            air.bursts.visible = clock < air.burstsUntil;
            if (air.dirty) {
                for (const a of Object.values(air.puffs.geometry.attributes)) a.needsUpdate = true;
                air.dirty = 0;
            }

            if (!on) return;
            const target = renderer.getRenderTarget(), alpha = renderer.getClearAlpha(), auto = renderer.autoClear;
            renderer.getClearColor((saved.color ??= new T.Color()));
            const shadows = renderer.shadowMap.enabled;
            renderer.autoClear = false;
            renderer.shadowMap.enabled = false;
            try {
                painted || paintNoise();
                if (topDirty && !todo.length && clock > topAt) drawTop();
                updateMelt(camera);
            } finally {
                renderer.shadowMap.enabled = shadows;
                renderer.autoClear = auto;
                renderer.setClearColor(saved.color, alpha);
                renderer.setRenderTarget(target);
            }
        } catch (e) {
            // A graphics problem here must never take the race with it.
            failed = true;
            U.snOn.value = 0;
            clearLayers();
            for (const p of [groundLayer, air?.flakes, air?.puffs, air?.bursts]) p?.removeFromParent();
            console.warn("[Snow] turned off:", e);
        }
    }

    window.NswsSnow = {
        patch: (m) => patch((ground ??= m), false) && patch(m, false),
        track,
        frame,
        car,
        firework,
        set(options) {
            if (options.mode) mode = options.mode;
            if (options.flakes != null) flakesOn = options.flakes;
        },
        get amount() {
            return amount;
        },
        set amount(v) {
            amount = v;
        },
        stats: () => ({ failed, mode, low, amount, layers: layers.size, shown: [...layers.values()].filter((l) => l.layer?.visible).length, marks: total, top: topTarget && [topTarget.width, topTarget.height] }),
    };
})();
