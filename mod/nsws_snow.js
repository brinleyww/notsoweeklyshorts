// Snow for the holidays: it falls, settles on whatever is open to the sky (deeper the longer you stay on a track) and
// melts where cars drive. Drawing only: nothing here is read by the physics, so runs are the same with it on or off.
// - The block and ground materials get a white cover in their own shader (patch), so far scenery costs no extra draws.
// - Near the camera "3d" adds a layer over the upward faces, raised to the snow's depth. Its shader follows the view ray
//   down into the snow (heights = noise minus the melt map), so tyre tracks have walls and a floor.
// - The melt map is one square texture that wraps round and moves with the camera (texel = world / size), so only the
//   strip that comes into view is ever redrawn. The marks themselves are kept in a ring buffer.
// - The open-sky map is the track's height seen from straight above, drawn once per track, with where its water is.
// - Water gets no snow under it. It freezes over instead, in its own shader (water), and a car going in breaks the ice:
//   those marks are in the melt map too, at the water's level, and freeze shut again the way tracks fill back up.
(function () {
    "use strict";
    const FULL_AFTER = 60; // seconds on a track until the snow is at its deepest
    const START_AT = 0.45; // how much of it is there at first
    const REFILL = 45; // seconds for a melted mark to fill two thirds back up
    const DEPTH = 0.27; // metres
    // How much detail the snow has. range: how far out the 3D layer goes. steps and sun: looks into the snow per pixel, for
    // its shape and for its shadows. melt and texels: the melt map's size in metres and pixels.
    const LEVELS = {
        low: { range: 18, steps: 3, sun: 0, melt: 72, texels: 1024, top: 1024, flakes: 1300, powder: false, fine: 0 },
        medium: { range: 50, steps: 5, sun: 2, melt: 96, texels: 1536, top: 1536, flakes: 2800, powder: true, fine: 1 },
        high: { range: 85, steps: 8, sun: 3, melt: 112, texels: 2048, top: 2048, flakes: 4600, powder: true, fine: 2 },
    };
    const MARKS = 16384;
    const STRIDE = 16; // ax, az, bx, bz, y, half width, strength, time, and 8 unused: a mark travels as an instance matrix
    const FRESH = 512; // most marks drawn in one frame
    const STEP = 8; // the melt map moves in steps this big

    let mode = "3d"; // "3d", "off"
    let flakesOn = true;
    let detail = "auto"; // or a level
    let level = LEVELS.high;
    let T = null; // three.js
    let manager = null;
    let gl = null;
    let clock = 0;
    let amount = START_AT;
    const THICKEST = 3, THICK_AFTER = 300; // metres of ice, after this many seconds: quick at first, then slower
    const ICE_AFTER = 50; // seconds until water is frozen right over
    let iceAge = 0;

    const U = {
        snOn: { value: 0 },
        snAmount: { value: 0 },
        snDepth: { value: 0 },
        snRange: { value: LEVELS.high.range },
        snMelt: { value: null },
        snMeltBox: { value: null }, // centre x, centre z, size, usable half size
        snTop: { value: null },
        snTopBox: { value: null }, // min x, min z, 1 / width, 1 / depth
        snTopBias: { value: 0.6 },
        snNoise: { value: null },
        snFine: { value: 1 }, // 1: small shapes up close. 2: grain, wind ripples, sparkle, and depth in the ice
        snIce: { value: 0 }, // how far the water has frozen over
        snThick: { value: 0 }, // and how deep, in metres
    };

    const COMMON = `
uniform float snOn, snAmount, snDepth, snRange, snTopBias, snIce, snThick, snFine;
uniform sampler2D snMelt, snTop, snNoise;
uniform vec4 snMeltBox, snTopBox;
varying vec3 snW;
varying float snFar;
// The slope of what is too small to be real height: crumbs, grain, and ripples across the wind. px: a pixel in metres.
vec2 snGrain(vec2 xz, vec2 dx, vec2 dy, float px, float wide) {
  vec2 t = (textureGrad(snNoise, xz.yx * 0.21, dx.yx * 0.21, dy.yx * 0.21).ba - 0.5) * 0.75;
  if (px < 0.03) t += (textureGrad(snNoise, xz * 0.83, dx * 0.83, dy * 0.83).ba - 0.5) * 0.85 * (1.0 - smoothstep(0.008, 0.03, px));
  float bend = wide * 26.0 + t.x * 0.9, where = smoothstep(0.42, 0.62, wide) * (1.0 - smoothstep(0.03, 0.12, px));
  if (where > 0.0) {
    float a = dot(xz, vec2(0.83, 0.56)) * 8.5 + bend, s = sin(a + 0.45 * sin(a));
    t += vec2(0.83, 0.56) * s * 0.3 * where;
  }
  return t;
}
// Crystals that catch the light, about as big as a pixel however far away. They come and go as you move.
float snSparkle(vec2 xz, vec3 v, float px) {
  float size = exp2(floor(log2(max(px * 2.6, 0.012)))), sum = 0.0;
  vec2 s = xz / size, c = floor(s);
  float id = fract(sin(dot(mod(c, 4096.0), vec2(12.9898, 78.233))) * 43758.5453);
  if (id > 0.982) {
    float turn = fract(id * 913.7 + dot(v, vec3(11.0, 17.0, 9.0)));
    sum = smoothstep(0.5, 0.15, length(fract(s) - 0.5)) * smoothstep(0.62, 0.95, turn);
  }
  return sum;
}
// 0 under a roof, 1 in the open. Nine squares of the height map weighed by where the point is between them, so the edge
// is smooth; the drifts push it about, so it isn't straight.
float snOpen(vec3 w, float bias, vec2 wander) {
  vec2 uv = (w.xz + wander - snTopBox.xy) * snTopBox.zw;
  if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return 1.0;
  // every fourth texel, for an edge a few metres wide
  ivec2 size = textureSize(snTop, 0);
  vec2 at = uv * vec2(size) * 0.25, f = fract(at) - 0.5;
  ivec2 c = ivec2(at) * 4;
  vec3 wx = vec3(0.5 * (0.5 - f.x) * (0.5 - f.x), 0.75 - f.x * f.x, 0.5 * (0.5 + f.x) * (0.5 + f.x));
  vec3 wy = vec3(0.5 * (0.5 - f.y) * (0.5 - f.y), 0.75 - f.y * f.y, 0.5 * (0.5 + f.y) * (0.5 + f.y));
  float sum = 0.0;
  for (int j = -1; j <= 1; j++) {
    vec3 h = vec3(texelFetch(snTop, clamp(c + ivec2(-4, 4 * j), ivec2(0), size - 1), 0).r, texelFetch(snTop, clamp(c + ivec2(0, 4 * j), ivec2(0), size - 1), 0).r,
      texelFetch(snTop, clamp(c + ivec2(4, 4 * j), ivec2(0), size - 1), 0).r) - w.y;
    // a roof far overhead lets some drift in
    sum += wy[j + 1] * dot(wx, max(1.0 - step(bias, h), smoothstep(18.0, 70.0, h)));
  }
  return sum;
}
// How far a point on the side of the water is below its surface.
float snUnder(vec3 w, vec2 inward) {
  vec2 uv = (w.xz + inward - snTopBox.xy) * snTopBox.zw;
  if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return 0.6;
  float d = textureLod(snTop, uv, 0.0).g - w.y;
  return d > -0.5 && d < 200.0 ? max(d, 0.0) : 0.6;
}
// Inside a pool or a river: the map's green and blue are the water's surface and bottom there.
bool snWet(vec3 w) {
  vec2 uv = (w.xz - snTopBox.xy) * snTopBox.zw;
  if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return false;
  vec2 h = textureLod(snTop, uv, 0.0).gb;
  return w.y < h.x + 0.03 && w.y > h.y - 0.6 && h.x > h.y;
}
// Sunlit snow is far brighter than the screen can show: the top end is bent over instead of cut off, so drifts and
// tracks still show in full sun, and some of the sky's blue goes.
vec3 snExpose(vec3 c, float k) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float to = 0.97 * (1.0 - exp(-2.1 * l));
  vec3 e = mix(c, l * mix(vec3(0.88, 1.0, 1.16), vec3(0.985, 1.0, 1.03), smoothstep(0.2, 0.75, l)), 0.7) * (to / max(l, 0.0001));
  return mix(c, e, k);
}
float snMelted(vec3 w) {
  vec2 off = abs(w.xz - snMeltBox.xy);
  float edge = snMeltBox.w - max(off.x, off.y);
  if (edge <= 0.0) return 0.0;
  vec2 uv = w.xz / snMeltBox.z;
  vec4 m = textureLod(snMelt, uv, 0.0);
  if (m.a <= 0.0 || abs(m.r - w.y) >= 1.7) return 0.0;
  if (m.a < 0.98) {
    // the side of a track: a smooth curve through the texels, whose squares show in a slope this steep
    vec2 size = vec2(textureSize(snMelt, 0)), q = fract(uv * size), c = (q * (q - 1.0) + 0.5) / size;
    m.a = 0.25 * (textureLod(snMelt, uv - c, 0.0).a + textureLod(snMelt, uv + c, 0.0).a
      + textureLod(snMelt, uv + vec2(c.x, -c.y), 0.0).a + textureLod(snMelt, uv + vec2(-c.x, c.y), 0.0).a);
  }
  return m.a * min(1.0, edge * 0.25);
}
// r the drifts, g the grain, ba the slope of the two
vec4 snRough(vec2 xz, float lod) { return textureLod(snNoise, xz * 0.03125, lod); }
// The same picture turned and seen at another size, so the drifts don't repeat across a track.
float snWide(vec2 xz) { return textureLod(snNoise, vec2(xz.x * 0.8 - xz.y * 0.6, xz.x * 0.6 + xz.y * 0.8) * 0.0083, 0.0).r; }
// Fine grain at this pixel, -0.5 to 0.5: it breaks up every soft edge below.
float snBit = 0.0;
float snBitAt(vec2 xz, float lod, float px) {
  return ((textureLod(snNoise, xz.yx * 0.21, lod + 2.7).g - 0.5) * 0.9 + (textureLod(snNoise, xz * 0.83, lod + 4.7).g - 0.5) * 1.1 * (1.0 - smoothstep(0.02, 0.07, px))) * (1.0 - smoothstep(0.06, 0.2, px)) * min(snFine, 1.0);
}
// The thin fall between the drifts: it gives out grain by grain towards a shelter.
float snDust(vec2 r, float open) { float d = r.y - 0.35 * snAmount - 1.1 * snBit; return mix(smoothstep(0.95, 0.1, d), smoothstep(0.52, 0.28, d), min(snFine, 1.0)) * smoothstep(0.7 * r.y - 0.3, 0.7 * r.y + 0.15, open) * smoothstep(0.0, 0.1, open); }
// What a wheel leaves: a thin packed layer, worn through where the grain is low.
float snPacked(vec2 r, float m) { return 1.0 - smoothstep(0.2, 0.75, m) * mix(0.8, 0.3, smoothstep(0.36, 0.64, 0.6 * r.y + 0.4 * r.x + 0.8 * snBit)); }
// How far the drifts have closed over a point: flat faces first, slopes later.
float snDrift(vec2 r, float wide, float up, float open) {
  float x = snAmount * 1.3 - 0.12 - 0.55 * (1.0 - up) - (0.46 * r.r + 0.18 * mix(0.5, r.g, up * up) + 0.36 * wide), n = 0.2 + 0.4 * r.x + 0.15 * r.y;
  x += 0.3 * snBit * (1.0 - smoothstep(0.1, 0.4, x));
  return mix(smoothstep(-0.12, 0.2, x), smoothstep(-0.03, 0.12, x), min(snFine, 1.0)) * smoothstep(n - 0.25, n + 0.25, open) * smoothstep(0.0, 0.2, open);
}
void main() {`;

    // nswsFar: 1 on a far block's simplified mesh (nsws_detail.js), whose big triangles are shaded by their normals.
    const VERT_DECL = "attribute float nswsFar;\nvarying float snFar;\nvarying vec3 snW;\nuniform float snDepth, snRange;\nvoid main() {";
    const VERT_BASE = `#include <project_vertex>
  snFar = nswsFar;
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

    const SNOW = "vec3(0.77, 0.79, 0.82)";
    // How white it gets. The rest is the surface underneath, greens with most of their colour out: a line on the road still
    // shows, and grass doesn't turn the snow mint green.
    const WHITE = "0.86";
    const DUST = "0.62"; // the first thin fall, next to the drifts
    const UNDER = "mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15))), 0.75 * snC * smoothstep(0.0, 0.12, diffuseColor.g - diffuseColor.r))";
    const FRAG_BASE = `#include <color_fragment>
  vec3 snTilt = vec3(0.0);
  float snK = 0.0;
  if (snOn > 0.0) {
    vec3 snDx = dFdx(snW), snDy = dFdy(snW), snN = normalize(cross(snDx, snDy));
    if (dot(snN, snW - cameraPosition) > 0.0) snN = -snN;
    #ifndef FLAT_SHADED
      if (snFar > 0.5) {
        vec3 snS = normalize((vec4(vNormal, 0.0) * viewMatrix).xyz);
        snN = dot(snS, snN) < 0.0 ? -snS : snS;
      }
    #endif
    float snUp = smoothstep(0.4, 0.75, snN.y);
    if (snUp > 0.0 && !snWet(snW)) {
      vec4 snR = textureGrad(snNoise, snW.xz * 0.03125, snDx.xz * 0.03125, snDy.xz * 0.03125);
      vec2 snG = (snR.ba - 0.5) * 2.0;
      snBit = snBitAt(snW.xz, log2(max(length(snDx), length(snDy)) * 30.0) , max(length(snDx), length(snDy)));
      float snM = snMelted(snW), snO = snOpen(snW, snTopBias, snG * 0.5);
      float snD = snDrift(snR.rg, snWide(snW.xz), snUp, snO);
      // a dusting everywhere, thicker where the grain is high, and the drifts over it
      float snC = snUp * max(snD, ${DUST} * snDust(snR.rg, snO));
      // wet where it has just melted
      diffuseColor.rgb *= 1.0 - 0.3 * snC * snM;
      snC *= snPacked(snR.rg, snM);
      diffuseColor.rgb = mix(${UNDER}, ${SNOW} * mix(vec3(0.74, 0.8, 0.9), vec3(1.0), smoothstep(0.25, 0.65, snR.r)), snC * ${WHITE});
      snTilt = vec3(-snG.x, 0.0, -snG.y) * (0.32 * snC * (0.3 + 0.7 * snD));
      if (snFine > 1.5) {
        float snPx = max(length(snDx), length(snDy));
        vec2 snT = snGrain(snW.xz, snDx.xz, snDy.xz, snPx, snWide(snW.xz)) * snC * (0.35 + 0.65 * snD) * snUp;
        snTilt -= vec3(snT.x, 0.0, snT.y);
        diffuseColor.rgb += 1.4 * snC * snD * snSparkle(snW.xz, normalize(snW - cameraPosition), snPx) * (1.0 - smoothstep(0.04, 0.12, snPx));
      }
      snK = snC;
    }
  }`;
    const FRAG_BASE_NORMAL = `#include <normal_fragment_maps>
  normal = normalize(normal + (viewMatrix * vec4(snTilt, 0.0)).xyz);`;

    // How deep the snow is over a point, 0 to 1. p.y is the surface under it.
    const LAYER_FUNCS = `
vec2 snJag = vec2(0.0); // makes the sides of a track crumble
float snHigh(vec3 p, float lod, float open, float wide, float up) {
  vec2 r = snRough(p.xz, max(lod, 1.0)).rg;
  float m = snMelted(p + vec3(snJag.x, 0.0, snJag.y));
  float lie = snDrift(r, wide, up, open);
  // pushed up a little beside a track
  float rim = smoothstep(0.02, 0.2, m) * (1.0 - smoothstep(0.2, 0.5, m));
  return lie * ((0.44 + 0.46 * r.r + 0.06 * r.g) * (1.0 - 0.9 * smoothstep(0.12, 0.85, m)) + (0.2 + 0.16 * r.g) * rim);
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
  if (snO <= 0.0 || snWet(snP)) discard;
  float snLod = clamp(log2(snFar * 0.03), 0.0, 7.0);
  #if SN_SUN > 2
    if (snFar < 30.0) snJag = (textureLod(snNoise, snP.xz * 0.27, snLod + 1.0).ba - 0.5) * 0.3 + (textureLod(snNoise, snP.xz * 0.9, snLod + 2.0).ba - 0.5) * 0.12;
  #endif
  snBit = snBitAt(snP.xz, log2(snFar * 0.035), snFar * 0.0012);
  // from further away the depth is under a pixel
  float snSteps = snFar < 14.0 ? float(SN_STEPS) : snFar < 30.0 ? min(5.0, float(SN_STEPS)) : 2.0;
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
    // closer in on where the ray goes into the snow
    float snLo = 0.0, snHi = 1.0, snOverHi = snA - snH, snOverLo = snWas, snTop1 = snH;
    vec3 snEnd = snQ;
    for (int i = 0; i < (snFar < 14.0 ? 3 : 1); i++) {
      float snBack = mix(snLo, snHi, snOverHi / max(0.0001, snOverHi + snOverLo));
      snQ = snEnd - snFlat * snBack;
      snH = snTop1 + snDrop * snBack;
      snA = snHigh(snQ, snLod, snO, snW2, snUp);
      if (snA >= snH) { snLo = snBack; snOverHi = snA - snH; } else { snHi = snBack; snOverLo = snH - snA; }
    }
  }
  if (!snHit || snA < 0.015) discard;
  float snE = 0.05 + snFar * 0.002;
  vec2 snG = vec2(snHigh(snQ + vec3(snE, 0.0, 0.0), snLod, snO, snW2, snUp) - snA, snHigh(snQ + vec3(0.0, 0.0, snE), snLod, snO, snW2, snUp) - snA) * (snDepth / snE);
  float snFade = 1.0 - smoothstep(0.6, 1.0, snFar / snRange);
  vec3 snUpN = normalize(vec3(snN.x / snN.y - snG.x * snFade, 1.0, snN.z / snN.y - snG.y * snFade));
  float snPx = snFar * 0.0011;
  #if SN_SUN > 2
    {
      float snRub = snMelted(snQ);
      vec2 snT = snGrain(snQ.xz, dFdx(snP.xz), dFdy(snP.xz), max(length(dFdx(snP.xz)), length(dFdy(snP.xz))), snW2 - 0.4 * smoothstep(0.0, 0.1, snRub));
      snUpN = normalize(snUpN - vec3(snT.x, 0.0, snT.y) * (0.75 + 0.5 * smoothstep(0.02, 0.3, snRub)));
    }
  #endif
  // the snow's own shadow: how far it stands over the way to the sun
  float snSun = 1.0;
  #if NUM_DIR_LIGHTS > 0 && SN_SUN > 0
    float snCut = snMelted(snQ);
    if (snFar < 26.0 && (snCut > 0.0 || snMelted(snQ + vec3(0.3, 0.0, 0.3)) + snMelted(snQ - vec3(0.3, 0.0, 0.3)) > 0.0)) {
      vec3 snL = (vec4(directionalLights[0].direction, 0.0) * viewMatrix).xyz;
      if (snL.y > 0.05) {
        vec2 snT = snL.xz / max(length(snL.xz), 0.001);
        float snRise = snL.y / max(length(snL.xz), 0.12) / snDepth, snOver = 0.0;
        for (int i = 1; i <= SN_SUN; i++) {
          float d = 0.3 * float(i) / float(SN_SUN);
          snOver = max(snOver, snHigh(snQ + vec3(snT.x * d, 0.0, snT.y * d), snLod, snO, snW2, snUp) - snA - snRise * d);
        }
        snSun = 1.0 - 0.75 * smoothstep(0.03, 0.4, snOver) * (1.0 - smoothstep(16.0, 26.0, snFar));
      }
    }
  #endif
  // blue in the hollows, a glint here and there
  vec2 snS = snQ.xz * 22.0, snAt = fract(snS) - 0.5;
  float snId = fract(sin(dot(floor(snS), vec2(12.99, 78.23))) * 43758.5);
  #if SN_SUN > 2
    float snGlint = 4.0 * snSparkle(snQ.xz, snV, snPx) * (1.0 - smoothstep(24.0, 45.0, snFar)) * smoothstep(0.3, 0.6, snA);
  #else
  float snGlint = step(0.985, snId) * smoothstep(0.3, 0.1, length(snAt)) * step(0.55, fract(snId * 911.0 + dot(snV, vec3(9.0, 13.0, 7.0)))) * (1.0 - smoothstep(4.0, 11.0, snFar));
  #endif
  // where it runs out it takes the look of the cover it ends on
  vec2 snR = snRough(snQ.xz, snLod).rg;
  float snM = snMelted(snQ), snEnd2 = smoothstep(0.02, 0.4, snA);
  float snC = mix(snUp * max(snDrift(snR, snW2, snUp, snO), ${DUST} * snDust(snR, snO)) * snPacked(snR, snM), 1.0, max(snEnd2, smoothstep(0.02, 0.2, snM) * (1.0 - smoothstep(0.3, 0.7, snM))));
  float snK = snC;
  snUpN = normalize(mix(snN, snUpN, 0.25 + 0.75 * snEnd2));
  diffuseColor.rgb = mix(${UNDER}, mix(${SNOW}, mix(vec3(0.36, 0.43, 0.55), ${SNOW}, smoothstep(0.05, 0.6, snA)), smoothstep(0.02, 0.2, snM)) * mix(vec3(0.74, 0.8, 0.9), vec3(1.0), smoothstep(0.25, 0.65, snRough(snQ.xz, snLod).r)), snC * ${WHITE}) + 0.35 * snGlint;`;
    const FRAG_LAYER_NORMAL = `#include <normal_fragment_maps>
  normal = normalize((viewMatrix * vec4(snUpN, 0.0)).xyz);`;

    const EXPOSE = "outgoingLight = snExpose(outgoingLight, snK);\n#include <opaque_fragment>";

    // ---------- ice ----------

    // Cracked plates: x how far to the nearest crack, y the plate's own random number, zw the way to its middle.
    const ICE_FUNCS = `
vec4 snPlate(vec2 p) {
  ivec2 c = ivec2(floor(p)); vec2 f = fract(p), near = vec2(9.0), next = vec2(9.0); float d1 = 99.0, d2 = 99.0, id = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec2 k = c + ivec2(i, j);
    uint h = uint(k.x) * 374761393u + uint(k.y) * 668265263u; h = (h ^ (h >> 13)) * 1274126177u; h ^= h >> 16;
    vec2 o = vec2(i, j) + vec2(h & 1023u, (h >> 10) & 1023u) / 1023.0 - f;
    float d = dot(o, o);
    if (d < d1) { d2 = d1; next = near; d1 = d; near = o; id = float(h >> 20) / 4095.0; } else if (d < d2) { d2 = d; next = o; }
  }
  return vec4((d2 - d1) / (2.0 * max(length(next - near), 0.001)), id, near);
}
vec2 snCell(vec2 p) { return snPlate(p).xy; }
// The pieces ice breaks into: all of a piece goes at once. x to its edge in metres, y its number, z how broken it is
// (from 1 it is gone), w how hard it was hit.
const float snShard = 1.05;
vec4 snPiece(vec3 w) {
  vec4 c = snPlate(w.xz * snShard);
  float b = snMelted(vec3(w.x + c.z / snShard, w.y, w.z + c.w / snShard));
  return vec4(c.x / snShard, c.y, b / (0.3 + 0.3 * c.y), b);
}
void main() {`;
    const FRAG_ICE = `#include <normal_fragment_maps>
  float snK = 0.0;
  if (snOn > 0.0 && snIce > 0.0) {
    vec3 snDx = dFdx(snW), snDy = dFdy(snW), snN = normalize(cross(snDx, snDy));
    if (dot(snN, snW - cameraPosition) > 0.0) snN = -snN;
    float snUp = smoothstep(0.75, 0.95, abs(snN.y));
    if (snUp > 0.0) {
      vec4 snR = textureGrad(snNoise, snW.xz * 0.03125, snDx.xz * 0.03125, snDy.xz * 0.03125);
      vec4 snR2 = textureGrad(snNoise, snW.zx * 0.19, snDx.zx * 0.19, snDy.zx * 0.19);
      float snRich = snFine > 1.5 ? 1.0 : 0.0;
      vec4 snR3 = snRich > 0.0 ? textureGrad(snNoise, snW.xz * 0.71, snDx.xz * 0.71, snDy.xz * 0.71) : vec4(0.5);
      vec2 snG = (snR.ba - 0.5) * 2.0;
      vec3 snRay = normalize(snW - cameraPosition);
      vec2 snSlide = snRay.xz / max(-snRay.y, 0.3); // how far a look goes sideways per metre down
      float snV = snWide(snW.xz), snFar = length(snW - cameraPosition), snPx = max(length(snDx.xz), length(snDy.xz));
      float snNear = 1.0 - smoothstep(0.02, 0.12, snPx), snDeep = min(snThick / 3.0, 1.0);
      float snBits = ((snR2.g - 0.5) * 0.9 + (snR3.g - 0.5) * 0.7) * snNear;

      // floes: each freezes in its own time, grows out from its middle, and they join up
      vec2 snBent = snW.xz + snG * 0.35 + (snR2.ba - 0.5) * 0.3;
      vec4 snFl = snPlate(snBent * 0.36);
      float snEdge = snFl.x / 0.36, snWhen = 0.55 * smoothstep(0.32, 0.68, textureLod(snNoise, (snBent + snFl.zw / 0.36) * 0.03125, 2.0).r) + 0.45 * snFl.y;
      float snGo = clamp((snIce * 1.55 - snWhen) / 0.5, 0.0, 1.0);
      float snIn = snGo > 0.0 ? snEdge - 1.25 * (1.0 - snGo) * (1.0 - snGo) + 0.03 + snBits * 0.22 * (1.0 - 0.8 * snGo) : -1.0;
      float snAA = max(snPx * 0.75, 0.004);
      float snFloe = smoothstep(-snAA, snAA, snIn);
      // the water between them: soft ice first, then clear
      float snGrow = snIce * 1.9 - 0.85 - 0.5 * snR.r - 0.2 * snV + snBits * 0.12;
      float snBetween = smoothstep(-0.02 - snPx * 0.2, 0.05 + snPx * 0.2, snGrow);
      float snWhole = max(snFloe, snBetween);

      // broken by a car: whole pieces go, the ones around them crack
      float snB = snMelted(snW), snKeep = 1.0, snCrack = 0.0, snRaft = 0.0, snTone = (snFl.y - 0.5) * 0.05 * snFloe, snGone = 0.0;
      vec2 snLean = vec2(0.0);
      vec4 snS = vec4(1.0, 0.5, 0.0, 0.0);
      if (snB > 0.0 || snMelted(snW + vec3(0.8, 0.0, 0.0)) + snMelted(snW - vec3(0.8, 0.0, 0.0)) + snMelted(snW + vec3(0.0, 0.0, 0.8)) + snMelted(snW - vec3(0.0, 0.0, 0.8)) > 0.0) {
        snS = snPiece(snW);
        float snGive = smoothstep(0.12, 0.4, snS.z), snAt = snS.x + snBits * 0.03;
        snGone = step(1.0, snS.z);
        snKeep = mix(1.0, smoothstep(-snAA, snAA, snAt - 0.012 - 0.05 * snGive), snGive);
        snCrack = snGive * (1.0 - smoothstep(0.03, 0.075 + snPx, snAt)) * (1.0 - snGone);
        float snOwn = fract(snS.y * 61.0);
        snTone += (snOwn - 0.5) * 0.16 * snGive;
        snLean = (vec2(snOwn, fract(snS.y * 17.0)) - 0.5) * (0.12 + 0.2 * snGone) * snGive;
      }
      // some of them stay afloat in the hole, fewer where the car went in (kept out of the block above: there the value came out as 0)
      float snOff = snS.x + snBits * 0.03 - 0.045 - 0.09 * fract(snS.y * 23.0);
      snRaft = snGone * step(0.45 + 0.3 * snS.w, fract(snS.y * 61.0)) * smoothstep(-snAA, snAA, snOff);
      // and crumbs between
      vec2 snC2 = snRich > 0.0 ? snCell(snW.xz * 5.2 + snG) : vec2(0.0);
      float snC3 = snGone * step(0.7, snC2.y) * smoothstep(-snAA, snAA, snC2.x / 5.2 - 0.02 - 0.03 * fract(snC2.y * 37.0)) * (1.0 - 0.6 * smoothstep(0.7, 1.0, snS.w)) * (1.0 - smoothstep(0.03, 0.06, snPx));
      snKeep = mix(snKeep, max(snRaft, snC3), snGone);
      snCrack = max(snCrack, max(snRaft * (1.0 - smoothstep(0.015, 0.05 + snPx, snOff)), snC3 * 0.7 * (1.0 - snRaft)));
      float snF = snWhole * snKeep * snUp;

      // frost: thick on young floes and along their rims, in patches later
      float snHoar = 0.35 * snR.g + 0.65 * snV + snBits * 0.3 + (snFl.y - 0.5) * 0.1 * snFloe;
      float snFrost = smoothstep(0.45, 0.6, snHoar) * (0.4 + 0.45 * smoothstep(0.35, 0.65, snR2.g + (snR3.g - 0.5) * 0.7));
      snFrost = max(snFrost, snFloe * (0.62 * (1.0 - 0.75 * snGo) * (1.0 - smoothstep(0.0, 0.2 + 0.25 * snFl.y, snIn + snBits * 0.2)) + 0.24 * (1.0 - snGo)));
      snFrost = clamp(snFrost + snRich * snNear * (snR3.r - 0.5) * 0.4 + snRaft * 0.25, 0.0, 1.0);
      // where two floes met there is a raised seam
      float snSeam = snGo * (1.0 - smoothstep(0.005, 0.012 + 0.07 * snR2.r * snR2.r + snPx, snEdge + snBits * 0.05)) * min(1.0, 0.07 / (0.05 + snPx)) * (0.15 + 0.85 * smoothstep(0.38, 0.62, 0.5 * snR.r + 0.5 * snR2.r));
      float snCover = snOpen(snW, snTopBias, snG * 0.5) * smoothstep(0.55, 0.6 + snPx, 0.55 * snR.r + 0.35 * snV + 0.1 * snFl.y + snBits * 0.22) * smoothstep(0.35, 0.9, snIce) * (1.0 - smoothstep(0.02, 0.1, snB)) * (1.0 - snRaft);

      vec3 snCol = mix(vec3(0.15, 0.31, 0.39), vec3(0.62, 0.72, 0.785), snFrost) + snTone;
      snCol = mix(snCol, snCol * vec3(0.8, 0.93, 1.0) + vec3(0.0, 0.01, 0.02), snDeep);
      if (snRich > 0.0 && snFar < 70.0 && snF > 0.0) {
        // cracks as sheets that go down into the ice, and bubbles frozen in on their way up
        float snSee = (1.0 - smoothstep(40.0, 70.0, snFar)) * (1.0 - 0.8 * snFrost), snSheet = 0.0, snAir = 0.0;
        float snTo = 0.1 + min(snThick, 2.5) * 0.35;
        // each pixel looks at slightly other depths, so the sheets have no steps
        float snDither = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584))));
        for (int i = 1; i <= 5; i++) {
          float d = (float(i) - snDither) * 0.2;
          float e = snPlate((snW.xz + snG * 0.35 + snSlide * snTo * d) * 0.21).x * 4.8;
          snSheet = max(snSheet, (1.0 - smoothstep(0.0, 0.05 + 0.1 * d + snPx, e)) * (1.0 - 0.75 * d));
          if (i > 3) continue;
          vec2 b = (snW.xz + snG * 0.35 + snSlide * snTo * float(i) * 0.28 + float(i) * 3.7) * 3.4, bc = floor(b);
          float id = fract(sin(dot(mod(bc, 2048.0), vec2(41.3, 289.1))) * 43758.5453);
          if (id > 0.62) {
            float big = 0.05 + 0.24 * fract(id * 57.0) * fract(id * 211.0), off = length(fract(b) - 0.5 - 0.2 * (vec2(fract(id * 91.0), fract(id * 137.0)) - 0.5));
            float soft = 0.03 + snPx * 2.6;
            snAir = max(snAir, (smoothstep(big + soft, big - soft, off) * 0.45 + 0.55 * smoothstep(soft * 1.6, 0.0, abs(off - big))) * (1.1 - 0.25 * float(i)));
          }
        }
        snAir *= smoothstep(0.5, 0.66, snWide(snW.xz * 5.0)) * (1.0 - smoothstep(0.06, 0.2, snPx));
        snCol = mix(snCol, vec3(0.5, 0.71, 0.8), snSheet * 0.55 * snSee * smoothstep(0.0, 0.12, snDeep));
        snCol = mix(snCol, vec3(0.72, 0.85, 0.9), snAir * 0.5 * snSee);
      } else if (snFar < 90.0) {
        float snLow = snCell((snBent + snSlide * snThick * 0.2) * 0.21).x;
        snCol = mix(snCol, vec3(0.62, 0.74, 0.82), (1.0 - smoothstep(0.02, 0.1 + snPx, snLow * 4.8)) * 0.45 * (1.0 - smoothstep(50.0, 90.0, snFar)));
      }
      snCol = mix(snCol, vec3(0.72, 0.8, 0.85), max(snSeam * 0.6, snCrack * 0.85));
      snCol = mix(snCol, ${SNOW}, snCover * 0.85);
      vec2 snT = -snG * (0.05 + 0.25 * snCover) - (snR2.ba - 0.5) * (0.06 + 0.5 * snCover + 0.25 * snFrost) * snNear + snLean;
      snT -= snRich * snNear * (snR3.ba - 0.5) * (0.03 + 0.45 * snFrost + 0.5 * snCover);
      // rims and seams stand up a little
      if (snPx < 0.1) snT += normalize(snFl.zw + 1e-5) * 0.4 * (1.0 - smoothstep(0.0, 0.12, abs(snIn - 0.06))) * snFloe * (1.0 - 0.7 * snGo);
      if (snRich > 0.0) {
        // clear ice is a mirror at a low angle
        vec3 snTo = reflect(snRay, normalize(snN + vec3(snT.x, 0.0, snT.y)));
        float snBack = 0.03 + 0.97 * pow(1.0 - clamp(-snRay.y, 0.0, 1.0), 5.0);
        vec3 snSky = mix(vec3(0.72, 0.84, 0.93), vec3(0.2, 0.45, 0.78), smoothstep(0.0, 0.55, snTo.y));
        snCol = mix(snCol, snSky, min(snBack * 1.15, 0.85) * (1.0 - 0.75 * snFrost) * (1.0 - snCover));
      }

      // open water: soft new ice in it, and the pale foot of a floe under the surface
      float snOpenW = 1.0 - snF;
      float snMush = snOpenW * smoothstep(0.0, 0.35, snIce) * (1.0 - snGone) * (0.1 + 0.32 * smoothstep(0.3, 0.8, 0.5 * snV + 0.5 * snR.r + snBits * 0.35) + 0.1 * smoothstep(0.45, 0.6, snR3.r) * snNear);
      diffuseColor = mix(diffuseColor, vec4(0.36, 0.55, 0.65, 0.85), snMush * snUp);
      float snFoot = snGo > 0.0 ? smoothstep(-0.1 - 0.25 * min(snThick, 1.0), 0.0, snIn) * (1.0 - snFloe) * (1.0 - snGone) : 0.0;
      diffuseColor = mix(diffuseColor, vec4(0.33, 0.6, 0.7, 0.9), snFoot * 0.7 * snUp);
      if (snGone > 0.5 && snKeep < 1.0 && snWhole > 0.0 && snRay.y < 0.0) {
        // through the hole, the broken side of the ice around it
        float snCut = 0.05 + min(snThick * 0.3, 0.8), snWall = 0.0, snAtD = 1.0, snCuts = snRich > 0.0 ? 7.0 : 3.0;
        for (float i = 1.0; i <= snCuts; i++) {
          float d = i / snCuts;
          if (snPiece(snW + vec3(snSlide.x, 0.0, snSlide.y) * snCut * d).z < 1.0) { snWall = 1.0; snAtD = d - 0.5 / snCuts; break; }
        }
        vec3 snSide = mix(vec3(0.6, 0.75, 0.82), vec3(0.16, 0.38, 0.5), smoothstep(0.0, 1.0, snAtD)) * (0.85 + 0.5 * (snR2.g - 0.5) + 0.35 * (snR3.g - 0.5));
        diffuseColor = mix(diffuseColor, vec4(snSide, 0.95), snWall * snWhole * snOpenW);
        snK = snWall * snWhole * snOpenW * 0.6;
      }
      diffuseColor.rgb = mix(diffuseColor.rgb, snCol, snF);
      diffuseColor.a = mix(diffuseColor.a, mix(0.86, 0.97, snDeep) + 0.02 * max(snFrost, snCover), snF);
      roughnessFactor = mix(roughnessFactor, mix(0.16, 0.08, snRich) + 0.45 * snFrost + 0.4 * snCover, snF);
      roughnessFactor = mix(roughnessFactor, 0.45, snMush);
      metalnessFactor *= 1.0 - snF;
      normal = normalize(mix(normal, (viewMatrix * vec4(normalize(snN + vec3(snT.x, 0.0, snT.y)), 0.0)).xyz, max(snF, snMush * 0.7)));
      snK = max(snK, snF * mix(1.0, 0.55 + 0.45 * max(snFrost, snCover), snRich));
    }
    else {
      // An open side of the water (the walls between joined blocks aren't drawn): frozen from the waterline down, in
      // streaks where it ran.
      // one of the two axes: the wall's own direction is never quite the same in two pixels
      vec2 snAlong = abs(snN.x) > abs(snN.z) ? vec2(0.0, 1.0) : vec2(1.0, 0.0);
      vec2 snS = vec2(dot(snW.xz, snAlong), snW.y), snSx = vec2(dot(snDx.xz, snAlong), snDx.y), snSy = vec2(dot(snDy.xz, snAlong), snDy.y);
      float snPx = max(length(snSx), length(snSy));
      vec4 snR = textureGrad(snNoise, snS * vec2(0.11, 0.018), snSx * vec2(0.11, 0.018), snSy * vec2(0.11, 0.018));
      vec4 snR2 = textureGrad(snNoise, snS * vec2(0.3, 0.07), snSx * vec2(0.3, 0.07), snSy * vec2(0.3, 0.07));
      float snDown;
      #if SN_WATER == 2
        snDown = vBeTop < 1e8 ? max(vBeTop - snW.y, 0.0) : snUnder(snW, snN.xz * -1.5);
      #else
        snDown = snUnder(snW, snN.xz * -1.5);
      #endif
      vec3 snAt = snW + vec3(0.0, snDown, 0.0);
      // down to how thick the ice is, further where the water runs
      float snGrow = min(snIce * 2.0 - 0.3 - 0.75 * snR.r, (snThick * (0.45 + 1.1 * snR.r) + (snR2.g - 0.5) * 0.5 - snDown) * 0.6);
      float snSoft = clamp(snPx * 0.4, 0.004, 0.06), snF = smoothstep(-snSoft, snSoft, snGrow);
      snF *= 1.0 - smoothstep(0.3, 0.45, snMelted(snAt) + (snR2.g - 0.5) * 0.2);
      vec2 snBig = snCell(snS * vec2(0.3, 0.2) + (snR2.ba - 0.5) * 0.2);
      float snLine = (1.0 - smoothstep(0.012, 0.03 + snPx, snBig.x * 4.0)) * min(1.0, 0.06 / (0.03 + snPx));
      float snFrost = clamp(smoothstep(0.42, 0.66, 0.6 * snR.g + 0.4 * snR2.r) * 0.65 + 0.8 * exp(-snDown * 5.0) + 0.3 * (1.0 - smoothstep(0.02, 0.2, snGrow)), 0.0, 1.0);
      vec3 snCol = mix(mix(vec3(0.24, 0.44, 0.56), vec3(0.64, 0.75, 0.82), snFrost), vec3(0.76, 0.83, 0.88), snLine * 0.6);
      diffuseColor = mix(diffuseColor, vec4(snCol, 0.86 + 0.12 * snFrost), snF);
      roughnessFactor = mix(roughnessFactor, 0.2 + 0.4 * snFrost, snF);
      metalnessFactor *= 1.0 - snF;
      vec3 snT = vec3(snAlong.x, 0.0, snAlong.y) * ((snR.b - 0.5) * 0.9 + (snR2.b - 0.5) * 0.5);
      normal = normalize(mix(normal, (viewMatrix * vec4(normalize(snN + snT), 0.0)).xyz, snF));
      snK = snF;
    }
  }`;

    // The Better Editor's water materials (tm_water.js): the rippling one, the plain ones of low water quality, and the
    // one that only says where water is.
    const waters = new Set();
    function water(material) {
        if (waters.has(material)) return;
        waters.add(material);
        if (!material.isMeshStandardMaterial) return;
        material.defines = { ...material.defines, SN_WATER: material.customProgramCacheKey?.() === "be-water" ? 2 : 1 };
        const before = material.onBeforeCompile;
        material.onBeforeCompile = function (shader, renderer) {
            before && before.call(this, shader, renderer);
            ready();
            Object.assign(shader.uniforms, U);
            shader.vertexShader = shader.vertexShader.replace("void main() {", VERT_DECL).replace("#include <project_vertex>", VERT_BASE);
            shader.fragmentShader = shader.fragmentShader
                .replace("void main() {", COMMON.replace("void main() {", ICE_FUNCS))
                .replace("#include <normal_fragment_maps>", FRAG_ICE)
                .replace("#include <opaque_fragment>", EXPOSE);
        }.bind(material);
    }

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
            shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_maps>", isLayer ? FRAG_LAYER_NORMAL : FRAG_BASE_NORMAL).replace("#include <opaque_fragment>", EXPOSE);
            if (isLayer) shader.fragmentShader = shader.fragmentShader.replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\n  reflectedLight.directDiffuse *= snSun;");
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
            anisotropy: level === LEVELS.low ? 2 : 8,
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
        const size = level.melt, res = level.texels;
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
            // The height goes on a little past the mark: next to a texel without one, blending the two would cut the edge in steps.
            defines: { SKIRT: "0.25" },
            uniforms: { tile: { value: new T.Vector2() }, size: { value: size }, now: { value: 0 } },
            vertexShader: `uniform vec2 tile; uniform float size, now;
varying vec2 p; varying vec4 e; varying vec3 m;
void main() {
  vec4 ends = instanceMatrix[0], info = instanceMatrix[1];
  vec2 d = ends.zw - ends.xy; float l = length(d); d = l > 0.0001 ? d / l : vec2(1.0, 0.0);
  float w = info.y + SKIRT;
  p = (ends.xy + ends.zw) * 0.5 + d * position.x * (l * 0.5 + w) + vec2(-d.y, d.x) * position.y * w;
  e = ends; m = vec3(info.x, info.y, info.z * exp((info.w - now) / ${REFILL.toFixed(1)}));
  gl_Position = m.z < 0.01 ? vec4(2.0, 2.0, 0.0, 1.0) : vec4((p - tile) / size * 2.0 - 1.0, 0.0, 1.0);
}`,
            fragmentShader: `varying vec2 p; varying vec4 e; varying vec3 m;
void main() {
  vec2 a = p - e.xy, b = e.zw - e.xy;
  float d = length(a - b * clamp(dot(a, b) / max(dot(b, b), 0.0001), 0.0, 1.0));
  if (d >= m.y + SKIRT) discard;
  d /= m.y;
  gl_FragColor = vec4(m.x, 0.0, 0.0, m.z * (1.0 - smoothstep(0.35, 1.0, d)));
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

    // The car's body as a box in its own frame (the physics' hull): how its four long edges lie in the world now.
    const HULL = { y: [0.234, 0.998], x: 0.773, z: [-1.996, 1.69] };
    const hull = { front: null, back: null, low: 0, high: 0 };
    function placeHull(p, q) {
        const end = (z) => {
            const at = [];
            for (const x of [-HULL.x, HULL.x])
                for (const y of HULL.y) {
                    const tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
                    at.push([p.x + x + q.w * tx + q.y * tz - q.z * ty, p.y + y + q.w * ty + q.z * tx - q.x * tz, p.z + z + q.w * tz + q.x * ty - q.y * tx]);
                }
            at.sort((a, b) => a[1] - b[1]);
            // the two lowest corners: the middle of what faces the ground, and half its width there
            const [a, b] = at;
            return { x: (a[0] + b[0]) / 2, z: (a[2] + b[2]) / 2, y: a[1], top: at[3][1], half: Math.hypot(a[0] - b[0], a[2] - b[2]) / 2 };
        };
        hull.back = end(HULL.z[0]);
        hull.front = end(HULL.z[1]);
        hull.low = Math.min(hull.back.y, hull.front.y);
        hull.high = Math.max(hull.back.top, hull.front.top);
    }
    const moved = (was) => (was ? Math.max(Math.hypot(hull.front.x - was[0], hull.front.z - was[1]), Math.hypot(hull.back.x - was[2], hull.back.z - was[3])) : Infinity);
    const ends = () => [hull.front.x, hull.front.z, hull.back.x, hull.back.z];

    // Marks the part of the body between its ends that is below `level(end)`: how far under, 0 to 1, at the front and back.
    function press(front, back, y, wider, strength) {
        if (front <= 0 && back <= 0) return;
        const { front: f, back: b } = hull, cut = (a, c) => (a > 0 ? 0 : Math.min(0.95, a / (a - c)));
        const width = Math.max(0.28, Math.min(HULL.x, (f.half + b.half) / 2)) + wider;
        // the mark is round at its ends, which stay inside the body
        const inset = Math.min(0.45, width / 3.7), t0 = Math.max(cut(front, back), inset), t1 = 1 - Math.max(cut(back, front), inset);
        const at = (t) => [f.x + (b.x - f.x) * t, f.z + (b.z - f.z) * t], a = at(Math.min(t0, t1)), c = at(Math.max(t0, t1));
        mark(a[0], a[1], c[0], c[1], y, width, strength);
    }

    // The ground under a car: from its wheels, or while none touch, from where the body is hitting it.
    function groundUnder(last, state, wheels, sum, fall) {
        if (wheels > 1) {
            const n = [0, 0, 0];
            for (const c of state.wheelContact) if (c && c.normal.y >= 0.4) (n[0] += c.normal.x), (n[1] += c.normal.y), (n[2] += c.normal.z);
            last.ground = { x: sum[0] / wheels, y: sum[1] / wheels, z: sum[2] / wheels, sx: -n[0] / n[1], sz: -n[2] / n[1] };
            last.hits = 0;
            return last.ground;
        }
        const end = hull.front.y < hull.back.y ? hull.front : hull.back, g = last.ground;
        const off = g ? end.y - (g.y + (end.x - g.x) * g.sx + (end.z - g.z) * g.sz) : Infinity;
        last.hits = state.collisionImpulses?.length ? (last.hits ?? 0) + 1 : 0;
        // a hit well away from the last ground may be a wall: only a body that keeps sliding on it has found new ground
        if (last.hits && Math.abs(fall) < 6 && (Math.abs(off) < 0.6 || last.hits > 5)) last.ground = { x: end.x, y: end.y, z: end.z, sx: Math.abs(off) < 0.6 ? g.sx : 0, sz: Math.abs(off) < 0.6 ? g.sz : 0 };
        return last.ground;
    }

    // Every drawn car, every frame, with its latest state. The wheels press the snow right down, the body as far as it reaches.
    const TELEPORT = 12;
    function car(owner, state, dt) {
        if (!U.snOn.value || !(dt > 0) || !state.hasStarted) return;
        const p = state.position, last = (owner.__snow ??= { at: null, wheels: [null, null, null, null], belly: null, spray: 0 });
        const speed = last.at ? Math.hypot(p.x - last.at[0], p.y - last.at[1], p.z - last.at[2]) / dt : 0;
        const fall = last.at ? (last.at[1] - p.y) / dt : 0;
        last.at = [p.x, p.y, p.z];
        placeHull(p, state.quaternion);
        if (speed * dt > TELEPORT) last.ground = last.belly = null;
        if (pools && wade(last, p, speed, fall)) {
            last.wheels.fill(null);
            last.belly = null;
            return;
        }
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
        const g = groundUnder(last, state, touching, [cx, cy, cz], fall);
        if (!g || moved(last.belly) < Math.max(0.3, Math.min(1.5, speed / 60))) return;
        const deep = U.snDepth.value * 0.8, flat = touching > 2;
        // how far each end of the body is into the snow; on its wheels, the belly brushes the top off
        const into = (end) => Math.max(flat ? 0.45 : 0, Math.min(1, (deep - (end.y - (g.y + (end.x - g.x) * g.sx + (end.z - g.z) * g.sz))) / deep));
        const front = into(hull.front), back = into(hull.back);
        if (front <= 0 && back <= 0) return void (last.belly = null);
        press(front, back, g.y + ((hull.front.x + hull.back.x) / 2 - g.x) * g.sx + ((hull.front.z + hull.back.z) / 2 - g.z) * g.sz, 0.12, 0.15 + 0.75 * Math.max(front, back));
        if (!flat && speed > 5) spray(hull.back.x, hull.low + 0.1, hull.back.z, (hull.front.x - hull.back.x) / 3.7, (hull.front.z - hull.back.z) / 3.7, speed);
        last.belly = ends();
    }

    // ---------- cars in water ----------

    // The track's water, as squares of 10 m to the boxes that touch them. Every car on the track shares it.
    let pools = null;
    const POOL = 10, poolKey = (x, z) => Math.floor(x / POOL) * 65536 + Math.floor(z / POOL);
    let poolsOf = null, poolsAt = -1e9;
    function pond(trackData) {
        // many ghosts start at once, all on the same track
        if (poolsOf === trackData && performance.now() - poolsAt < 2000) return;
        poolsOf = trackData;
        poolsAt = performance.now();
        pools = null;
        try {
            for (const q of self.TM.zones(trackData)) {
                if (q.type !== "Water" && q.type !== "Shallow") continue;
                pools ??= new Map();
                const box = { min: q.min, max: q.max, top: q.surface ?? q.max[1] };
                for (let x = Math.floor(q.min[0] / POOL); x * POOL <= q.max[0]; x++)
                    for (let z = Math.floor(q.min[2] / POOL); z * POOL <= q.max[2]; z++) {
                        const k = x * 65536 + z, list = pools.get(k);
                        list ? list.push(box) : pools.set(k, [box]);
                    }
            }
        } catch (e) {
            console.warn("[Snow] no ice to break:", e);
        }
    }

    // True while the car is in water. Going through the surface, either way, smashes a hole as big as the hit.
    function wade(last, p, speed, fall) {
        const box = pools.get(poolKey(p.x, p.z))?.find((q) => p.x >= q.min[0] && p.x <= q.max[0] && p.z >= q.min[2] && p.z <= q.max[2] && p.y >= q.min[1] - 1 && p.y <= q.max[1] + 4);
        // from its lowest point to its highest, whichever way up it is: the wheels reach below the body
        const legs = Math.max(0, hull.low - p.y + 0.14);
        if (!box || hull.low - legs > box.top + 0.15) {
            last.wet = null;
            return false;
        }
        if (hull.high < box.top - 0.7) {
            last.wet = null; // all the way under it
            return true;
        }
        const was = last.wet, far = moved(was), hit = Math.min(1, (Math.abs(fall) + speed * 0.3) / 30);
        if (speed > 400) return true; // put back somewhere else, not driven
        if (was && far < 0.6) return true;
        // the ice goes where the body is in it, a little wider than the body
        const into = (end) => box.top + 0.2 - (end.y - legs);
        press(into(hull.front), into(hull.back), box.top, 0.75, 0.95);
        const end = hull.front.y < hull.back.y ? hull.front : hull.back;
        if (was && far < TELEPORT) {
            if (speed > 9) shatter(end.x, box.top, end.z, speed, 5, 0.25);
        } else {
            if (hit > 0.12) mark(end.x, end.z, p.x, p.z, box.top, 1.4 + 4.6 * hit, 1);
            if (speed > 3) shatter(end.x, box.top, end.z, speed, 24 + Math.round(66 * hit), hit);
        }
        last.wet = ends();
        return true;
    }

    // ---------- the layer over the track's upward faces ----------

    const layers = new Map(); // track mesh -> { layer, up (its geometry) }
    const cuts = new WeakMap(); // geometry's index or positions -> directions -> index of the upward triangles
    let ground = null; // the ground's material: the first one patched
    let layerMaterial = null, groundLayer = null, scanIn = 0, todo = [];
    let topDirty = false, topAt = 0;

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
        layer.renderOrder = -1; // before the track, so what lies under the snow is never shaded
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
        const g = new T.PlaneGeometry(2 * LEVELS.high.range, 2 * LEVELS.high.range);
        g.rotateX(-Math.PI / 2);
        g.setAttribute("color", new T.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
        const m = new T.Mesh(g, layerMaterial);
        m.receiveShadow = true;
        m.frustumCulled = false;
        m.userData.nswsSnow = true;
        m.renderOrder = -1;
        return m;
    }

    // ---------- open sky ----------

    let topTarget = null, topMaterial = null;
    const waterDepth = new WeakMap(); // geometry -> its water's lowest point
    function waterBottom(g, materials) {
        if (waterDepth.has(g)) return waterDepth.get(g);
        let lo = Infinity, hi = -Infinity;
        for (const { start, count, materialIndex } of g.groups)
            if (waters.has(materials[materialIndex]))
                for (let i = start; i < start + count; i++) {
                    const y = g.attributes.position.getY(g.index ? g.index.getX(i) : i);
                    if (y < lo) lo = y;
                    if (y > hi) hi = y;
                }
        // only its surface was kept: as deep as a block
        const bottom = hi - lo < 0.05 ? hi - 5 : lo;
        waterDepth.set(g, bottom);
        return bottom;
    }

    // Water goes over the finished heights in a pass of its own: green its surface, blue its bottom.
    function addWater(world, cam) {
        const scene = new T.Scene(), used = [];
        for (const o of world.children) {
            if (!o.isInstancedMesh || !Array.isArray(o.material) || !o.material.some((m) => waters.has(m))) continue;
            const paint = new T.ShaderMaterial({
                side: T.DoubleSide, transparent: true, depthTest: false, depthWrite: false,
                blending: T.CustomBlending, blendEquation: T.MaxEquation, blendSrc: T.OneFactor, blendDst: T.OneFactor,
                uniforms: { bottom: { value: waterBottom(o.geometry, o.material) } },
                vertexShader: "uniform float bottom; varying vec2 y; void main() { mat4 m = modelMatrix * instanceMatrix; vec4 w = m * vec4(position, 1.0); y = vec2(w.y, (m * vec4(position.x, bottom, position.z, 1.0)).y); gl_Position = projectionMatrix * viewMatrix * w; }",
                fragmentShader: "varying vec2 y; void main() { gl_FragColor = vec4(-1000.0, max(y.x, y.y), min(y.x, y.y), 1.0); }",
            });
            const none = new T.ShaderMaterial({ visible: false });
            const m = new T.InstancedMesh(o.geometry, o.material.map((k) => (waters.has(k) ? paint : none)), 0);
            m.instanceMatrix = o.instanceMatrix;
            m.count = o.count;
            m.frustumCulled = false;
            scene.add(m);
            used.push(paint);
        }
        if (used.length) gl.render(scene, cam);
        for (const m of used) m.dispose();
        return used.length;
    }

    let watery = 0;
    function drawTop(world) {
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
        const pad = 4, w = box.max.x - box.min.x + 2 * pad, d = box.max.z - box.min.z + 2 * pad;
        const res = level.top, fit = (v) => Math.max(64, Math.min(res, Math.ceil(v * 5)));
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
        watery = addWater(world, cam);
        U.snTop.value = topTarget.texture;
        U.snTopBox.value.set(box.min.x - pad, box.min.z - pad, 1 / w, 1 / d);
        U.snTopBias.value = 0.5 + 1.6 * Math.max(w / rw, d / rd);
    }

    function newTrack() {
        amount = START_AT;
        iceAge = 0;
        head = total = fresh = 0;
        if (melt) melt.cx = 1e9;
    }

    // ---------- things in the air: flakes, spray, fireworks ----------

    const SPRAY = 900, CHIPS = 320, BURSTS = 14, SPARKS = 170;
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
        const N = level.flakes;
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
        // Bits of ice: flat, uneven quads that tumble.
        const ice = new T.BufferGeometry(), corner = new Float32Array(CHIPS * 12), order = new Uint16Array(CHIPS * 6);
        for (let i = 0; i < CHIPS; i++) {
            const id = Math.random();
            for (let k = 0; k < 4; k++) {
                const a = (k + 0.7 * Math.random()) * 1.571, r = 0.5 + 0.5 * Math.random();
                corner.set([Math.cos(a) * r, Math.sin(a) * r, id], (i * 4 + k) * 3);
            }
            order.set([0, 1, 2, 0, 2, 3].map((k) => k + i * 4), i * 6);
        }
        ice.setAttribute("position", new T.BufferAttribute(new Float32Array(CHIPS * 12), 3));
        ice.setAttribute("speed", new T.BufferAttribute(new Float32Array(CHIPS * 12), 3));
        ice.setAttribute("born", new T.BufferAttribute(new Float32Array(CHIPS * 8), 2));
        ice.setAttribute("corner", new T.BufferAttribute(corner, 3));
        ice.setIndex(new T.BufferAttribute(order, 1));
        const chips = new T.Mesh(ice, new T.ShaderMaterial({
            transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { now },
            vertexShader: `attribute vec3 speed, corner; attribute vec2 born; uniform float now; varying vec4 tint;
void main() {
  float t = now - born.x, a = t * (4.0 + 9.0 * corner.z) + corner.z * 40.0, b = a * 0.7 + corner.z * 90.0;
  vec3 p = position + speed * t + vec3(0.0, -11.0 * t * t, 0.0);
  vec3 u = vec3(cos(a), sin(a), 0.0), v = vec3(-sin(a) * cos(b), cos(a) * cos(b), sin(b));
  vec3 n = cross(u, v);
  p += (u * corner.x + v * corner.y) * born.y;
  tint = vec4(mix(vec3(0.5, 0.7, 0.82), vec3(0.95, 0.98, 1.0), pow(abs(dot(n, normalize(vec3(0.4, 0.8, 0.3)))), 2.0)), 0.85);
  // back in the water it came out of
  gl_Position = born.x <= 0.0 || t < 0.0 || p.y < position.y - 0.4 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
            fragmentShader: "varying vec4 tint; void main() { gl_FragColor = tint; }",
        }));
        chips.frustumCulled = chips.matrixAutoUpdate = chips.visible = false;
        chips.renderOrder = 5;
        chips.userData.nswsSnow = true;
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
        air = { px, now, flow, was: null, flakes, puffs, bursts, chips, chip: 0, chipsUntil: 0, chipped: false, next: 0, burst: 0, burstsUntil: 0, puffsUntil: 0, dirty: 0 };
    }

    function spray(x, y, z, dx, dz, speed) {
        if (!air || !level.powder) return;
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

    // Ice flying up from where a car went through it.
    function shatter(x, y, z, speed, count, hit) {
        if (!air || U.snIce.value < 0.25) return;
        const a = air.chips.geometry.attributes, k = 0.5 + hit;
        for (let n = level.powder ? count : count >> 1; n > 0; n--) {
            const i = air.chip, way = Math.random() * 6.283, out = (1 + 6 * Math.random()) * k, r = 1.8 * Math.random();
            air.chip = (i + 1) % CHIPS;
            const size = 0.09 + 0.3 * Math.random() ** 2 * k, up = (3 + 8 * Math.random()) * k;
            for (let c = i * 4; c < i * 4 + 4; c++) {
                a.position.setXYZ(c, x + Math.cos(way) * r, y, z + Math.sin(way) * r);
                a.speed.setXYZ(c, Math.cos(way) * out, up, Math.sin(way) * out);
                a.born.setXY(c, clock, size);
            }
        }
        air.chipped = true;
        air.chipsUntil = clock + 2.2;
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

    // A device that can't keep up gets the 3D layer over a shorter stretch, in two steps; the cover beyond stays.
    const touch = !!window.matchMedia?.("(pointer: coarse)").matches;
    let reach = 1, pace = 1 / 60, slowFor = 0;
    function ease(dt) {
        if (dt > 0.25) return; // a load or a hidden page
        pace += (dt - pace) * 0.05;
        slowFor = pace > 1 / 42 ? slowFor + dt : 0;
        if (slowFor < 3 || reach < 0.4) return;
        reach *= 0.6;
        slowFor = 0;
    }

    let lastAt = 0, wasLevel = null, failed = false;
    const saved = { color: null };
    // Called by the renderer just before it draws the scene.
    function frame(m, renderer, scene, camera, lowPerformance) {
        if (failed || renderer.domElement?.id !== "screen") return;
        const at = performance.now(), dt = Math.min(0.1, (at - lastAt) / 1000);
        if (mode !== "off") ease((at - lastAt) / 1000);
        lastAt = at;
        clock += dt;
        // Too much for a computer with no graphics card, and heights this big are too coarse in the maps (one track is at 4,000,000).
        const on = mode !== "off" && !window.__nswsSoftwareGL && Math.abs(camera.matrixWorld.elements[13]) < 1500;
        try {
            T ??= window.__nswsTHREE;
            if (!T) return;
            ready();
            if (manager !== m) {
                manager = m;
                gl = renderer;
                clearLayers();
                layerMaterial = patch(new T.MeshLambertMaterial({ vertexColors: true }), true);
                Object.assign(layerMaterial.defines, { SN_STEPS: level.steps, SN_SUN: level.sun });
                m.addMaterial(layerMaterial);
            }
            level = LEVELS[detail] ?? LEVELS[lowPerformance ? "low" : touch ? "medium" : "high"];
            if (level !== wasLevel) {
                wasLevel = level;
                reach = 1;
                U.snFine.value = level.fine;
                Object.assign(layerMaterial.defines, { SN_STEPS: level.steps, SN_SUN: level.sun });
                layerMaterial.needsUpdate = true;
                dropMelt();
                if (air) for (const p of [air.flakes, air.puffs, air.bursts, air.chips]) (p.removeFromParent(), p.geometry.dispose(), p.material.dispose());
                air = null;
                topDirty = true;
            }
            lastCamera = camera;
            air || makeAir();
            U.snOn.value = on ? 1 : 0;
            if (on) {
                amount = Math.min(1, amount + (dt * (1 - START_AT)) / FULL_AFTER);
                iceAge += dt;
                scan(scene);
                const until = performance.now() + (old.length ? 4 : 2);
                while (todo.length && performance.now() < until) build(todo.pop());
            } else if (layers.size) clearLayers();
                        U.snAmount.value = 0.15 + 0.95 * amount;
            U.snIce.value = Math.min(1, 0.16 + iceAge / ICE_AFTER);
            U.snThick.value = THICKEST * Math.sqrt(Math.min(1, iceAge / THICK_AFTER));
            U.snDepth.value = DEPTH * (0.35 + 0.65 * amount);
            const range = (U.snRange.value = level.range * reach);
            const e = camera.matrixWorld.elements;
            for (const [mesh, { layer }] of layers) {
                if (!layer) continue;
                if (on && !layer.parent) scene.add(layer);
                const s = layer.boundingSphere, x = s.center.x - e[12], y = s.center.y - e[13], z = s.center.z - e[14], r = s.radius + range;
                layer.visible = on && mesh.visible && x * x + y * y + z * z < r * r;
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
            groundLayer.visible = on && e[13] < range;
            groundLayer.position.set(Math.round(e[12] / 8) * 8, 0, Math.round(e[14] / 8) * 8);

            for (const p of [air.flakes, air.puffs, air.bursts, air.chips]) p.parent || scene.add(p);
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
            air.chips.visible = on && clock < air.chipsUntil;
            if (air.chipped) {
                const { position, speed, born } = air.chips.geometry.attributes;
                position.needsUpdate = speed.needsUpdate = born.needsUpdate = true;
                air.chipped = false;
            }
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
                if (topDirty && !todo.length && clock > topAt) drawTop(scene);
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
            for (const p of [groundLayer, air?.flakes, air?.puffs, air?.bursts, air?.chips]) p?.removeFromParent();
            console.warn("[Snow] turned off:", e);
        }
    }

    window.NswsSnow = {
        patch: (m) => patch((ground ??= m), false) && patch(m, false),
        track,
        water,
        pond,
        frame,
        car,
        firework,
        set(options) {
            if (options.mode) mode = options.mode;
            if (options.detail) detail = options.detail;
            if (options.flakes != null) flakesOn = options.flakes;
        },
        get amount() {
            return amount;
        },
        set amount(v) {
            amount = v;
        },
        // The snow and ice as they are when a track opens.
        reset: newTrack,
        // seconds of ice, for tests
        set iceAge(v) {
            iceAge = v;
        },
        stats: () => ({ failed, mode, level: Object.keys(LEVELS).find((k) => LEVELS[k] === level), reach, amount, ice: U.snIce.value, thick: U.snThick.value, watery, pools: pools?.size ?? 0, layers: layers.size, shown: [...layers.values()].filter((l) => l.layer?.visible).length, marks: total, top: topTarget && [topTarget.width, topTarget.height] }),
    };
})();
