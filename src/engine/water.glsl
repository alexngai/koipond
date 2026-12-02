// Parameterized composable water shader for biomes without bespoke GLSL (pond, reef, kelp forest,
// pelagic, lagoons, etc.). Feature flags (#define USE_SURF, USE_BENTHOS, DEPTH_NOISE) toggle
// optional surf refraction/lace and baked benthos albedo+heightmap draping.
uniform vec3 u_dayCol[4];
uniform vec3 u_nightCol[4];
uniform vec3 u_rampLo;         // lower smoothstep edges for transitions 0->1, 1->2, 2->3
uniform vec3 u_rampHi;         // upper smoothstep edges for transitions 0->1, 1->2, 2->3
uniform vec3 u_absorption;     // RGB absorption multiplier at depth
uniform float u_causticScale;
uniform vec2 u_causticWidth;   // [inner, outer] smoothstep
uniform float u_causticSpeed;
uniform vec2 u_causticOffset;
uniform vec3 u_causticDay;
uniform vec3 u_causticNight;
uniform vec2 u_causticFloorDay;   // [shallow, deep] floor caustic gain by day
uniform vec2 u_causticFloorNight; // [shallow, deep] floor caustic gain by night
uniform vec3 u_rayParams;         // [strength, scale, speed] volumetric descending light rays
uniform vec3 u_rayDay;
uniform vec3 u_rayNight;
uniform vec4 u_sheenParams;       // [strength, glint, scale, speed] surface sky-sheen bands & glints
uniform vec3 u_sheenDay;
uniform vec3 u_sheenNight;
uniform float u_tallest;       // px height corresponding to 1.0 in u_benthosBump

#ifdef USE_BENTHOS
uniform sampler2D u_benthos;
uniform sampler2D u_benthosBump;
uniform vec2 u_bedView;
#endif

const vec3 LIGHT = vec3(-0.38, -0.38, 0.844);

vec3 evalRamp(vec3 c[4], float x) {
#ifdef DEPTH_NOISE
  return mix(c[0], c[1], x);
#else
  vec3 col = c[0];
  col = mix(col, c[1], smoothstep(u_rampLo.x, u_rampHi.x, x));
  col = mix(col, c[2], smoothstep(u_rampLo.y, u_rampHi.y, x));
  col = mix(col, c[3], smoothstep(u_rampLo.z, u_rampHi.z, x));
  return col;
#endif
}

#ifdef USE_SURF
float foamAt(Surf s) {
  float broken = smoothstep(0.2, 0.8, s.foam) * smoothstep(0.0, 4.0, s.run);
  float ahead = -s.th;
  float reach = min(1.1, s.run / 12.0);
  float spill = broken * smoothstep(-0.35, -0.15, ahead) * (1.0 - smoothstep(0.7 * reach, reach, ahead));
  float wake = s.foam * smoothstep(0.0, 2.0, s.run) * smoothstep(-0.35, -0.15, s.th) * exp(-max(s.th, 0.0) / 0.9);
  return 0.6 * max(spill, wake);
}

float whiteLace(vec2 m, Surf s) {
  float amount = foamAt(s);
  float c = cells(m / 6.0 + u_surfSize.w, u_time * 0.3);
  return amount < 0.02 ? 0.0 : 1.0 - smoothstep(amount * 0.45 - 0.01, amount * 0.45 + 0.01, c);
}
#endif

// Scalar 1-sin hash so noiseGrad costs half of 2-channel noise().
float hash1(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

// Single-channel value noise + exact analytic gradient in ONE 4-sin pass (half the cost of 1 noise() call!).
vec3 noiseGrad(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec2 du = 6.0 * f * (1.0 - f);
  float a = hash1(i);
  float b = hash1(i + vec2(1.0, 0.0));
  float c = hash1(i + vec2(0.0, 1.0));
  float d = hash1(i + vec2(1.0, 1.0));
  float k1 = b - a;
  float k2 = c - a;
  float k3 = a - b - c + d;
  float val = a + k1 * u.x + k2 * u.y + k3 * u.x * u.y - 0.5;
  vec2 grad = vec2(k1 + k3 * u.y, k2 + k3 * u.x) * du;
  return vec3(val, grad);
}

// Analytic 3D liquid cross-swell ocean heightfield: returns vec3(height, slopeSun, breakup) in ~3.5 noise-equiv calls
// (down from 15 on surface / 10 on floor). Zero finite differences, zero periodic plaid crosshatch.
vec3 oceanSwellGrad(vec2 p, vec2 swDir, vec2 swPerp, float scale, float tSw) {
  vec2 warp = noise(p * (scale * 0.38) + u_seed + vec2(tSw * 0.06, -tSw * 0.04)) * 0.90;
  float al = dot(p + warp, swDir);
  float ac = dot(p + warp * 0.7, swPerp);
  vec2 modN = noise(vec2(ac * (scale * 0.85), al * (scale * 0.55) - tSw * 0.14) + u_seed.yx);

  // Primary rolling trochoidal swell (sharp liquid crests, broad glassy troughs).
  float k1 = scale * 2.10;
  float ph1 = al * k1 - tSw * 1.05 + 1.35 * modN.x;
  float e1 = exp((sin(ph1) - 1.0) * 1.15);
  float w1 = e1 * 2.0 - 1.0;
  float dw1 = e1 * cos(ph1) * (2.30 * k1);

  // Crossing secondary swell (~36 deg oblique) for organic 3D ocean topography at any heading.
  vec2 dir2 = normalize(swDir * 0.81 - swPerp * 0.59);
  float k2 = scale * 3.45;
  float ph2 = dot(p + warp * 0.55, dir2) * k2 - tSw * 1.42 + 1.45 * modN.y;
  float e2 = exp((sin(ph2) - 1.0) * 1.05);
  float w2 = e2 * 2.0 - 1.0;
  float dw2 = e2 * cos(ph2) * (2.10 * k2 * 0.81);

  // Organic wind-chop wavelets with exact analytic gradient (100% aperiodic, zero plaid grid).
  vec2 dA = normalize(swDir * 0.90 + swPerp * 0.44);
  vec2 pA = vec2(-dA.y, dA.x);
  vec2 dB = normalize(swDir * 0.84 - swPerp * 0.54);
  vec2 pB = vec2(-dB.y, dB.x);
  vec2 sA = vec2(scale * 6.0, scale * 3.5);
  vec2 sB = vec2(scale * 9.5, scale * 5.6);
  vec3 gA = noiseGrad(vec2(dot(p, dA) * sA.x - tSw * 1.35, dot(p, pA) * sA.y + tSw * 0.30) + u_seed);
  vec3 gB = noiseGrad(vec2(dot(p, dB) * sB.x - tSw * 1.85, dot(p, pB) * sB.y - tSw * 0.40) + u_seed.yx + gA.x * 0.65);
  // Project analytic gradients onto swDir: d(dot(p,dA))/d(swDir) = 0.90, d(dot(p,pA))/d(swDir) = -0.44.
  float dch1 = gA.y * (sA.x * 0.90) + gA.z * (sA.y * -0.44);
  float dch2 = gB.y * (sB.x * 0.84) + gB.z * (sB.y * 0.54);

  float h = w1 * 0.48 + w2 * 0.26 + gA.x * 0.34 + gB.x * 0.20;
  float slopeSun = dw1 * 0.48 + dw2 * 0.26 + dch1 * 0.34 + dch2 * 0.20;
  return vec3(h, slopeSun, modN.x * 0.55 + modN.y * 0.45);
}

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

// Composable surface wave crests, sleek sky-sheen highlights, and clustered pinpoint sun-glints (usable on any biome).
vec4 surfaceSheenAt(vec2 p, float x) {
  if (u_sheenParams.x <= 0.001 && u_sheenParams.y <= 0.001) return vec4(0.0);

  vec2 sunDir = normalize(u_dir);
  vec2 swDir = normalize(sunDir * 0.88 + vec2(-sunDir.y, sunDir.x) * 0.48);
  vec2 swPerp = vec2(-swDir.y, swDir.x);
  float sc = u_sheenParams.z;
  float tSw = u_time * u_sheenParams.w;

  // Analytic 3D wave height & sunward slope in a single pass.
  vec3 sw = oceanSwellGrad(p, swDir, swPerp, sc, tSw);
  float h0 = sw.x;
  float slopeSun = sw.y;

  // Sleek, crisp sunlit wave-crest highlights (broad dark glassy troughs, luminous narrow crest lips).
  float facetLit = smoothstep(0.32, 1.65, slopeSun * 0.44 + h0 * 0.62);
  float crestRidge = smoothstep(0.82, 2.08, slopeSun * 0.52 + h0 * 0.74);
  // Sunlight builds smoothly toward the sunward edge (x -> 0) and recedes cleanly into the deep shaded side.
  float sunGrad = mix(0.14, 1.0, pow(clamp(1.0 - x * 0.98, 0.0, 1.0), 1.35));

  // Sleek translucent sky-sheen catching the sun-facing crest lips.
  float sheenA = (facetLit * 0.30 + crestRidge * 0.76) * u_sheenParams.x * (0.22 + 0.78 * sunGrad) * mix(0.09, 0.20, u_day);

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

  vec3 sheenCol = mix(u_sheenNight, u_sheenDay, u_day);
  vec3 glintCol = mix(vec3(0.80, 0.91, 1.0), vec3(1.0, 1.0, 1.0), u_day);
  float totalA = clamp(sheenA + glintA, 0.0, 0.96);
  vec3 premul = sheenCol * sheenA + glintCol * glintA;
  return vec4(premul, totalA);
}

vec4 shade(vec2 p) {
#ifdef DEPTH_NOISE
  float x = smoothstep(-0.35, 0.45, noise(p * 0.3 + u_seed).x + 0.5 * noise(p * 0.8 - u_seed.yx).y);
#else
  float x = 0.5 - dot(gl_FragCoord.xy - 0.5 * u_res, u_dir) / dot(abs(u_dir), u_res);
#endif

#ifdef USE_SURF
  float hpx = u_res.y / u_cell * CSS;
  vec2 m = vec2(p.x, u_res.y / u_cell - p.y) * CSS * u_surfGrid.w / hpx;
  Surf s = surfAt(m);
  if (u_layer > 0.5) {
    float a = whiteLace(m, s) * mix(0.55, 0.85, u_day);
    vec3 foamCol = mix(vec3(0.30, 0.43, 0.46), vec3(0.92, 0.98, 1.0), u_day) * a;
    vec4 sh = surfaceSheenAt(p, x);
    return vec4(foamCol + sh.rgb * (1.0 - a), a + sh.a * (1.0 - a));
  }
#else
  if (u_layer > 0.5) return surfaceSheenAt(p, x);
#endif

  // Subtle organic underwater depth-column gradient (smooth luminous teal-cobalt -> deep abyssal navy).
  float bgX = x;
  float deepVol = 0.0;
  if (u_rayParams.x > 0.001) {
    float tBg = u_time * u_rayParams.z * 0.30;
    vec2 dn = noise(p * 0.25 + u_seed + vec2(tBg * 0.11, -tBg * 0.07));
    bgX = clamp(x + (dn.x * 0.24 + dn.y * 0.12) * u_rayParams.x, 0.0, 1.0);
    // Soft luminous subsurface teal depth-volume patches peeking gently beneath the surface.
    deepVol = smoothstep(-0.08, 0.45, dn.x * 0.72 + dn.y * 0.38) * (0.24 + 0.76 * pow(clamp(1.0 - bgX * 0.85, 0.0, 1.0), 1.15));
  }

  vec3 day = evalRamp(u_dayCol, bgX);
  vec3 night = evalRamp(u_nightCol, bgX);

#ifdef USE_BENTHOS
  vec4 ben = texture2D(u_benthos, p / u_bedView);
  vec3 tinted = ben.rgb * mix(vec3(1.0), u_absorption, smoothstep(0.1, 0.7, x));
  day = mix(day, mix(tinted, day, 0.05 + 0.7 * smoothstep(0.1, 0.9, x)), ben.a);
  night = mix(night, ben.rgb * vec3(0.16, 0.24, 0.30) + 0.4 * night, ben.a);
#endif

  vec3 col = mix(night, day, u_day);

  // Subtle glowing depth-volume tint before surface wave sculpting.
  if (u_rayParams.x > 0.001) {
    col += mix(u_rayNight, u_rayDay, u_day) * deepVol * (0.14 * u_rayParams.x * mix(0.24, 1.0, u_day));
  }

#ifdef USE_SURF
  float v = smoothstep(0.1, 0.9, s.H);
  col *= mix(vec3(1.0), s.shape > 0.0 ? vec3(0.9, 0.95, 1.0) : vec3(1.05, 1.04, 1.02), 0.5 * v * abs(s.shape));
  float slope = (profile(s.th + 0.25, s.ratio) - profile(s.th - 0.25, s.ratio)) / 0.5;
  vec2 dS = vec2(tile(shore(m + vec2(2.0, 0.0)), 0.0).x - tile(shore(m - vec2(2.0, 0.0)), 0.0).x,
                 tile(shore(m + vec2(0.0, 2.0)), 0.0).x - tile(shore(m - vec2(0.0, 2.0)), 0.0).x) / 4.0;
  vec2 grad = -LIFT * 0.5 * s.H * slope * 6.2831853 * dS;
  float lit = dot(normalize(vec3(-grad, 1.0)), LIGHT) - LIGHT.z;
  col *= 1.0 + (lit > 0.0 ? 0.5 : 0.3) * lit;
#endif

  // Sleek liquid 3D ocean swell topography in the water body (analytic gradient, 2 noise() calls total).
  if (u_sheenParams.x > 0.001) {
    vec2 sunDir = normalize(u_dir);
    vec2 swDir = normalize(sunDir * 0.88 + vec2(-sunDir.y, sunDir.x) * 0.48);
    vec2 swPerp = vec2(-swDir.y, swDir.x);
    float sc = u_sheenParams.z;
    float tSw = u_time * u_sheenParams.w;
    vec3 sw = oceanSwellGrad(p, swDir, swPerp, sc, tSw);
    float h0 = sw.x;
    float slopeSun = clamp(sw.y * 0.42, -1.0, 1.0);
    // Smooth, translucent 3D wave light-and-shadow sculpting (clearly legible crests, never harsh/noisy).
    float swellShade = (slopeSun * 0.70 + h0 * 0.36) * u_sheenParams.x;
    col *= 1.0 + swellShade * mix(0.22, 0.36, u_day);
    // Translucent turquoise-teal subsurface glow inside sun-backlit wave crests (like reference images 1 & 2).
    if (u_rayParams.x > 0.001) {
      float crestGlow = smoothstep(0.06, 0.88, h0 * 0.55 + slopeSun * 0.55) * pow(clamp(1.0 - bgX * 0.88, 0.0, 1.0), 1.05);
      col += mix(u_rayNight, u_rayDay, u_day) * crestGlow * (0.22 * u_rayParams.x * mix(0.28, 1.0, u_day));
    }
  }

  float dayGain = mix(u_causticFloorDay.x, u_causticFloorDay.y, x);
  float nightGain = mix(u_causticFloorNight.x, u_causticFloorNight.y, x);
  float floorGain = mix(nightGain, dayGain, u_day);
  if (floorGain > 0.001) {
    vec2 q = p;
#ifdef USE_BENTHOS
    float lift = texture2D(u_benthosBump, p / u_bedView).r * u_tallest;
    q += vec2(0.6, -0.8) * 0.8 * lift / 220.0;
#endif
    float cVal = 1.0 - smoothstep(u_causticWidth.x, u_causticWidth.y, cells(q * u_causticScale + u_causticOffset, u_time * u_causticSpeed));
#ifdef USE_SURF
    float waveBoost = 0.15 + 0.09 * cos(s.th);
    float caustic = cVal * waveBoost * floorGain;
#else
    float caustic = cVal * floorGain;
#endif
    col += mix(u_causticNight, u_causticDay, u_day) * caustic;
  }

#ifdef USE_SURF
  col *= 1.0 - mix(0.2, 0.14, u_day) * foamAt(surfAt(m - vec2(17.0, 24.0)));
#endif

  return vec4(col, 1.0);
}
