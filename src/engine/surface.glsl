// The composable surface layers, over any biome (the runtime draws them on the surface canvas, over
// whatever the biome drew there itself): sky sheen and sun glints on the swell's crests, a web of foam
// lace on it and bubbles riding it. Each on its own strength, all reading swell.glsl's swell along the biome's u_dir, so they
// line up with the swell water.glsl sculpts under the fish.
uniform vec4 u_sheenParams;  // [sky sheen, sun glints, swell scale, swell speed]
uniform vec3 u_sheenDay;
uniform vec3 u_sheenNight;
uniform float u_bubbles;     // bubbles all over, riding the swell (0 none)
uniform float u_foam;        // a web of foam lace on the swell (0 none)
uniform float u_veil;        // a broad veil of sky over the sun-facing slopes, half hiding what's under (0 none)
uniform float u_shore;       // 1: keep off the land, by the biome's surf grid (surfdepth.glsl)

// High-frequency intersecting capillary hill-peaks for crisp pinpoint sun-glints (2 noise() calls, zero hairlines).
vec2 oceanCapillary(vec2 p, vec2 swDir, vec2 swPerp, float scale, float tSw) {
  vec2 dA = normalize(swDir * 0.92 + swPerp * 0.39);
  vec2 pA = vec2(-dA.y, dA.x);
  vec2 dB = normalize(swDir * 0.80 - swPerp * 0.60);
  vec2 pB = vec2(-dB.y, dB.x);
  vec2 q1 = vec2(dot(p, dA) * (scale * 38.0) - tSw * 2.9, dot(p, pA) * (scale * 26.0) + tSw * 0.65);
  vec2 q2 = vec2(dot(p, dB) * (scale * 64.0) - tSw * 4.2, dot(p, pB) * (scale * 44.0) - tSw * 1.05);
  vec2 h12 = clamp(noise(q1 + u_seed) + 0.5, 0.0, 1.0);
  vec2 h34 = clamp(noise(q2 + u_seed.yx + (h12 - 0.5) * 0.9) + 0.5, 0.0, 1.0);
  // Pure 0D hill-peak products -> crisp sparkling diamond pinpoints, never 1D spidery lines.
  return vec2(h12.x * h34.y, h12.y * h34.x);
}

// A web of foam lace, as the kelp forest's white water as it thins out (water.glsl: whiteLace()): the
// edges of drifting cells, its strands thicker the more foam there is. A little all over where the sea
// is rough; most just behind each crest, more where it meets the other swell's (the foam a wave leaves
// as it passes), thinning away down its back. Alpha.
float foamWebAt(vec2 p, vec2 ph, float sea, vec2 swDir) {
  vec2 since = mod(1.5708 - ph + 0.35, 6.2832) - 0.35; // radians since each swell's crest passed (< 0 just ahead of it)
  vec2 wake = smoothstep(-0.35, -0.15, since) * exp(-max(since, 0.0) / 0.9);
  vec2 met = smoothstep(0.35, 1.0, 0.5 + 0.5 * sin(ph.yx)); // only where the other swell stands high too
  float amount = min(1.0, 1.4 * u_foam) * sea * 0.6 * max(wake.x * met.x, wake.y * met.y);
  if (amount < 0.02) return 0.0;
  float c = cells(p * 7.0 - swDir * (0.09 * u_time) + u_seed, u_time * 0.3); // ~30 CSS px cells, drifting with the bubbles
  return (1.0 - smoothstep(amount * 0.45 - 0.01, amount * 0.45 + 0.01, c)) * mix(0.55, 0.85, u_day);
}

// Arithmetic hash (no sin: cheap enough for every bubble on the screen); Dave Hoskins' hash22.
vec2 hash22(vec2 p) {
  vec3 p3 = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// Bubbles all over, as the beach's particles out in its deeper water (beach.ts): at each spot of a
// jittered grid 13 CSS px apart, a dot at the surface over two deeper ones (smaller and fainter, each at
// its own spot), each a light fleck in one of four tints (white, aqua, pale blue, seafoam), drifting
// slowly with the swell. Each rides oceanSwellGrad()'s two swells as beach.ts's do theirs: where it is
// in each is found from where it rests (ph, this pixel's, carried on along each swell to it); round its
// loop it goes (forward over a crest, back through a trough), as wide as the wave is tall, so where the
// two meet in step and stand tallest it swings widest; and it grows and brightens towards the top of
// it. Where the sea is rougher (patches that come and go) there are more of them, bigger and brighter,
// on wider loops. Premultiplied.
vec4 bubblesAt(vec2 p, vec2 ph, float sea, vec2 swDir, vec2 swPerp, float sc) {
  const float GAP = 13.0;       // CSS px (beach.ts: GAP)
  const float D = 220.0 / GAP;  // spots per cell
  float aa = 0.75 * 220.0 / u_cell; // a canvas px, in CSS px
  vec2 dir2 = normalize(swDir * 0.81 - swPerp * 0.59); // oceanSwellGrad()'s second swell: its way,
  vec2 k = sc * vec2(2.10, 3.45) / D;                   // and both wavenumbers (per spot)
  float R = 0.055 * D * mix(0.7, 1.25, sea);            // spots a loop spans per unit of wave height
  vec2 sn = sin(ph), cs = cos(ph);                      // here, in each swell
  vec2 loopHere = R * (0.48 * cs.x * swDir + 0.26 * cs.y * dir2); // to find whose bubbles are here
  vec4 col = vec4(0.0);
  for (int i = 2; i >= 0; i--) { // deepest first, the surface's over them
    vec3 at = vec3(equal(vec3(float(i)), vec3(0.0, 1.0, 2.0))); // this layer (beach.ts: LAYERS)
    float loop = dot(vec3(1.0, 0.62, 0.38), at); // the deeper, the smaller its loop
    vec2 q = p * D - swDir * (0.15 * u_time) + float(i) * 7.31;
    // Each spot jittered up to 0.4 of the gap (beach.ts: place()), so the bubbles here are those of the
    // 2 x 2 spots round where this pixel's own loop would have come from: the most opaque of them.
    vec2 base = floor(q - loop * loopHere - 0.5);
    float a = 0.0, tint = 0.0;
    for (int j = 0; j < 4; j++) {
      vec2 spot = base + vec2(float(j - j / 2 * 2), float(j / 2));
      vec2 h = hash22(spot + u_seed + float(i) * 13.7);
      vec2 rest = spot + 0.5 + 0.8 * (h - 0.5);
      // Its phase in each swell: here's, plus the few px on to where it rests (a small step, so its
      // sine and cosine to second order).
      vec2 dph = k * vec2(dot(rest - q, swDir), dot(rest - q, dir2));
      vec2 cd = 1.0 - 0.5 * dph * dph;
      vec2 sinP = sn * cd + cs * dph, cosP = cs * cd - sn * dph;
      float d = length(q - rest - loop * R * (0.48 * cosP.x * swDir + 0.26 * cosP.y * dir2)) * GAP;
      float up = clamp(smoothstep(-0.55, 0.6, 0.48 * sinP.x + 0.26 * sinP.y) + 0.2 * (h.x - 0.5), 0.0, 1.0); // how near the top of its loop
      float r = mix(dot(vec3(1.0, 0.9, 0.8), at), dot(vec3(3.8, 1.9, 1.4), at), up) * (0.85 + 0.3 * h.y) * mix(0.65, 1.0, sea);
      float pop = fract(h.y * 3.71); // how rough the sea must be for it to show (about half show in a calm)
      float aj = mix(dot(vec3(0.16, 0.08, 0.05), at), dot(vec3(0.9, 0.32, 0.18), at), up)
               * smoothstep(pop, pop + 0.15, 0.5 + 0.6 * sea) * (1.0 - smoothstep(r - aa, r + aa, d));
      if (aj > a) {
        a = aj;
        tint = floor(fract(h.x * 7.13) * 4.0);
      }
    }
    vec3 c = tint < 1.0 ? vec3(0.965, 0.988, 0.988) : tint < 2.0 ? vec3(0.863, 0.973, 0.957)
           : tint < 3.0 ? vec3(0.886, 0.933, 0.988) : vec3(0.933, 0.988, 0.91);
    c *= (1.0 - 0.06 * float(i)) * mix(vec3(0.5, 0.6, 0.68), vec3(1.0), u_day); // moonlit by night
    // Faint out in calm water, as the beach's offshore (the surface's most), more so in the rough;
    // fainter still on the darker night water.
    a *= dot(vec3(mix(0.2, 0.75, sea), vec2(mix(0.5, 1.0, sea))), at) * min(1.0, 1.4 * u_bubbles) * mix(0.55, 1.0, u_day);
    col = col * (1.0 - a) + vec4(c, 1.0) * a;
  }
  return col;
}

// Composable surface wave crests, sleek sky-sheen highlights, and clustered pinpoint sun-glints (usable on any biome).
vec4 surfaceSheenAt(vec2 p, float x) {
  if (max(max(max(u_sheenParams.x, u_sheenParams.y), max(u_bubbles, u_foam)), u_veil) <= 0.001) return vec4(0.0);

  vec2 sunDir = normalize(u_dir);
  vec2 swDir = normalize(sunDir * 0.88 + vec2(-sunDir.y, sunDir.x) * 0.48);
  vec2 swPerp = vec2(-swDir.y, swDir.x);
  float sc = u_sheenParams.z;
  float tSw = u_time * u_sheenParams.w;

  // Analytic 3D wave height & sunward slope in a single pass.
  vec2 ph;
  vec3 sw = oceanSwellGrad(p, swDir, swPerp, sc, tSw, ph);
  float h0 = sw.x;
  float slopeSun = sw.y;

  // Sunlit facets and crest lips (broad dark glassy troughs), the sun building toward its edge (x -> 0).
  vec3 fc = swellFacets(sw, x);
  float facetLit = fc.x, crestRidge = fc.y, sunGrad = fc.z;

  // Sleek translucent sky-sheen catching the sun-facing crest lips.
  float sheenA = (facetLit * 0.30 + crestRidge * 0.76) * u_sheenParams.x * (0.22 + 0.78 * sunGrad) * mix(0.09, 0.20, u_day);
  // The veil: the sky mirrored across whole slopes, not just the lips, thick enough to half hide what's
  // under them. Brightest on the faces tilted to the sky, clear in the troughs between, and patchy as
  // drifting cloud reflections come and go.
  float veilA = 0.0;
  if (u_veil > 0.001) {
    vec2 cl = noise(p * 0.32 + u_seed * 0.7 + vec2(tSw * 0.05, -tSw * 0.03));
    float cloud = smoothstep(-0.32, 0.28, cl.x + 0.6 * cl.y);
    float face = smoothstep(-0.35, 1.45, sw.y * 0.44 + sw.x * 0.62);
    veilA = u_veil * (0.05 + 0.95 * face * face) * mix(0.3, 1.0, cloud) * (0.45 + 0.55 * sunGrad) * mix(0.34, 0.62, u_day);
  }

  // Clustered pinpoint white specular glints riding strictly on sunlit wave crests & choppy wind patches.
  float glintA = 0.0;
  if (u_sheenParams.y > 0.001) {
    float patchN = noise(p * (sc * 2.6) - swDir * (tSw * 0.42) + u_seed.yx).x * 0.65 + sw.z * 0.35;
    float chopCluster = smoothstep(0.06, 0.56, patchN * 0.55 + facetLit * 0.72 + crestRidge * 0.52);
    float cornerPow = pow(sunGrad, 3.0);
    // Skip high-frequency capillary evaluation completely in calm dark troughs!
    if (chopCluster > 0.01 || (cornerPow > 0.08 && facetLit > 0.08)) {
      vec2 cap = oceanCapillary(p, swDir, swPerp, sc, tSw);
      float bias = chopCluster * (0.20 + 0.80 * sunGrad);
      float t1 = mix(0.75, 0.69, u_day) - bias * mix(0.11, 0.18, u_day);
      float t2 = mix(0.77, 0.71, u_day) - bias * mix(0.10, 0.16, u_day);
      float spark1 = smoothstep(t1, t1 + 0.055, cap.x);
      float spark2 = smoothstep(t2, t2 + 0.055, cap.y);
      float glitter = max(spark1, spark2 * 0.92) * chopCluster;
      float peakCap = max(cap.x, cap.y);
      float sunCorner = smoothstep(0.60 - facetLit * 0.14, 0.67 - facetLit * 0.12, peakCap)
                      * cornerPow * (0.12 + 0.88 * facetLit) * mix(0.32, 0.90, u_day);
      glintA = (glitter * (0.36 + 0.64 * sunGrad) + sunCorner) * u_sheenParams.y * mix(0.46, 0.96, u_day);
    }
  }

  vec3 sheenCol = mix(u_sheenNight, u_sheenDay, u_day) * u_sunTint;
  vec3 glintCol = mix(vec3(0.80, 0.91, 1.0), vec3(1.0, 1.0, 1.0), u_day) * u_causticTint;
  float totalA = clamp(sheenA + veilA + glintA, 0.0, 0.96);
  vec3 premul = sheenCol * (sheenA + veilA) + glintCol * glintA;

  // How rough the sea is: patches that come and go, with more foam and bubbles.
  float sea = smoothstep(-0.3, 0.3, noise(p * 0.55 - swDir * (tSw * 0.25) + u_seed * 1.7).x);
  float web = u_foam > 0.001 ? foamWebAt(p, ph, sea, swDir) : 0.0; // over the sheen
  vec4 col = vec4(mix(vec3(0.30, 0.43, 0.46), vec3(0.92, 0.98, 1.0), u_day) * u_sunTint * web + premul * (1.0 - web), web + totalA * (1.0 - web));
  vec4 bub = u_bubbles > 0.001 ? bubblesAt(p, ph, sea, swDir, swPerp, sc) : vec4(0.0); // over it all
  return bub + col * (1.0 - bub.a);
}

vec4 shade(vec2 p) {
  float x = 0.5 - dot(gl_FragCoord.xy - 0.5 * u_res, u_dir) / dot(abs(u_dir), u_res); // 0 on the sun's side
  vec4 c = surfaceSheenAt(p, x);
  return u_shore > 0.5 ? c * smoothstep(0.0, 0.4, sampleSurfDepth(p)) : c;
}
