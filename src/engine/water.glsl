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

// Smooth C-infinity trochoidal wave crest (sharp liquid peak, broad glassy trough — zero crease artifacts).
float liquidWave(float phase, float sharp) {
  return exp((sin(phase) - 1.0) * sharp);
}

// Smooth multi-octave 3D cross-swell ocean heightfield: rolling liquid swells + gentle cross-chop.
float oceanSwell(vec2 p, vec2 swDir, vec2 swPerp, float scale, float tSw) {
  vec2 warp = noise(p * (scale * 0.38) + u_seed + vec2(tSw * 0.06, -tSw * 0.04)) * 0.90;
  // Primary rolling ocean swell.
  float a1 = dot(p + warp, swDir) * (scale * 2.05) - tSw * 1.05;
  float c1 = dot(p + warp * 0.7, swPerp) * (scale * 0.65);
  float w1 = liquidWave(a1 + 1.15 * noise(vec2(c1, tSw * 0.14) + u_seed.yx).x, 1.15) * 2.0 - 1.0;

  // Crossing secondary swell (~36 deg oblique) for organic 3D ocean topography at any heading.
  vec2 dir2 = normalize(swDir * 0.81 - swPerp * 0.59);
  vec2 perp2 = vec2(-dir2.y, dir2.x);
  float a2 = dot(p + warp * 0.5, dir2) * (scale * 3.35) - tSw * 1.42;
  float c2 = dot(p, perp2) * (scale * 1.30);
  float w2 = liquidWave(a2 + 1.3 * noise(vec2(c2, a2 * 0.22 - tSw * 0.16) + u_seed).y, 1.05) * 2.0 - 1.0;

  // Gentle smooth wind-chop ripples riding over the swells (pure C-infinity smooth liquid facets).
  vec2 dA = normalize(swDir * 0.90 + swPerp * 0.44);
  vec2 pA = vec2(-dA.y, dA.x);
  vec2 dB = normalize(swDir * 0.84 - swPerp * 0.54);
  vec2 pB = vec2(-dB.y, dB.x);
  float ch1 = noise(vec2(dot(p, dA) * (scale * 6.2) - tSw * 1.35, dot(p, pA) * (scale * 3.6) + tSw * 0.30) + u_seed).x;
  float ch2 = noise(vec2(dot(p, dB) * (scale * 9.8) - tSw * 1.85, dot(p, pB) * (scale * 5.8) - tSw * 0.40) + u_seed.yx + ch1 * 0.65).y;

  return w1 * 0.50 + w2 * 0.28 + ch1 * 0.30 + ch2 * 0.18;
}

// High-frequency intersecting capillary ripples for crisp pinpoint sun-glint clusters.
float oceanCapillary(vec2 p, vec2 swDir, vec2 swPerp, float scale, float tSw) {
  vec2 dA = normalize(swDir * 0.92 + swPerp * 0.39);
  vec2 pA = vec2(-dA.y, dA.x);
  vec2 dB = normalize(swDir * 0.80 - swPerp * 0.60);
  vec2 pB = vec2(-dB.y, dB.x);
  vec2 q1 = vec2(dot(p, dA) * (scale * 30.0) - tSw * 2.9, dot(p, pA) * (scale * 20.0) + tSw * 0.65);
  vec2 q2 = vec2(dot(p, dB) * (scale * 48.0) - tSw * 4.1, dot(p, pB) * (scale * 32.0) - tSw * 1.0);
  vec2 q3 = vec2(dot(p, swDir) * (scale * 68.0) - tSw * 5.2, dot(p, swPerp) * (scale * 50.0) + tSw * 1.3);
  float n1 = noise(q1 + u_seed).x;
  float n2 = noise(q2 + u_seed.yx + n1 * 0.85).y;
  float n3 = noise(q3 + u_seed * 1.7 + n2 * 0.7).x;
  float r1 = 1.0 - abs(n1 * 2.0);
  float r2 = 1.0 - abs(n2 * 2.0);
  float r3 = 1.0 - abs(n3 * 2.0);
  return r1 * r1 * r2 * r2 * 0.62 + r2 * r2 * r3 * r3 * 0.58;
}

// Composable surface wave crests, sleek sky-sheen highlights, and clustered pinpoint sun-glints (usable on any biome).
vec4 surfaceSheenAt(vec2 p, float x) {
  if (u_sheenParams.x <= 0.001 && u_sheenParams.y <= 0.001) return vec4(0.0);

  vec2 sunDir = normalize(u_dir);
  vec2 swDir = normalize(sunDir * 0.88 + vec2(-sunDir.y, sunDir.x) * 0.48);
  vec2 swPerp = vec2(-swDir.y, swDir.x);
  float sc = u_sheenParams.z;
  float tSw = u_time * u_sheenParams.w;

  // Smooth 3D wave slope from the liquid trochoidal heightfield.
  float eps = 0.026 / max(sc, 0.25);
  float h0 = oceanSwell(p, swDir, swPerp, sc, tSw);
  float hx = oceanSwell(p + swDir * eps, swDir, swPerp, sc, tSw);
  float hy = oceanSwell(p + swPerp * eps, swDir, swPerp, sc, tSw);
  float slopeSun = (hx - h0) / eps;
  float slopeSide = (hy - h0) / eps;

  // Sleek, crisp sunlit wave-crest highlights (broad dark glassy troughs, luminous narrow crest lips).
  float facetLit = smoothstep(0.55, 2.35, slopeSun * 0.62 + h0 * 0.55 - abs(slopeSide) * 0.08);
  float crestRidge = smoothstep(1.15, 2.75, slopeSun * 0.78 + h0 * 0.65);
  // Sunlight builds smoothly toward the sunward edge (x -> 0) and recedes cleanly into the deep shaded side.
  float sunGrad = mix(0.14, 1.0, pow(clamp(1.0 - x * 0.98, 0.0, 1.0), 1.35));

  // Sleek translucent sky-sheen catching the sun-facing crest lips.
  float sheenA = (facetLit * 0.30 + crestRidge * 0.74) * u_sheenParams.x * (0.20 + 0.80 * sunGrad) * mix(0.08, 0.18, u_day);

  // Clustered pinpoint white specular glints riding strictly on sunlit wave crests & choppy wind patches.
  float glintA = 0.0;
  if (u_sheenParams.y > 0.001) {
    float cap1 = oceanCapillary(p, swDir, swPerp, sc, tSw);
    float cap2 = oceanCapillary(p * 1.37 + vec2(3.7, -2.1), swDir, swPerp, sc, tSw * 1.22);
    // Organic chop-patch envelope: sparkling clusters on sunlit crests, clean calm glass in deep troughs.
    float patchN = noise(p * (sc * 2.5) - swDir * (tSw * 0.42) + u_seed.yx).x * 0.65
                 + noise(p * (sc * 5.6) + swPerp * (tSw * 0.25) + u_seed).y * 0.35;
    float chopCluster = smoothstep(0.04, 0.52, patchN * 0.65 + facetLit * 0.65 + crestRidge * 0.45);
    float bias = chopCluster * (0.18 + 0.82 * sunGrad);

    // Crisp pinpoint diamond sparkles — calmer at night, bright & clustered by day.
    float t1 = mix(0.91, 0.88, u_day) - bias * mix(0.14, 0.21, u_day);
    float t2 = mix(0.93, 0.90, u_day) - bias * mix(0.12, 0.19, u_day);
    float spark1 = smoothstep(t1, t1 + 0.045, cap1);
    float spark2 = smoothstep(t2, t2 + 0.045, cap2);
    float glitter = max(spark1, spark2 * 0.90) * chopCluster;

    // Shimmering sun-path glitter build-up in the brightest sunward corner (like reference image 1 top-right).
    float cornerPow = pow(sunGrad, 3.0);
    float sunCorner = smoothstep(0.62 - facetLit * 0.14, 0.72 - facetLit * 0.12, cap1 * 0.58 + cap2 * 0.48)
                    * cornerPow * (0.35 + 0.65 * facetLit) * mix(0.32, 0.85, u_day);
    glintA = (glitter * (0.28 + 0.72 * sunGrad) + sunCorner) * u_sheenParams.y * mix(0.46, 0.95, u_day);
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
    float d1 = noise(p * 0.22 + u_seed + vec2(tBg * 0.11, -tBg * 0.07)).x;
    float d2 = noise(p * 0.48 - u_seed.yx - vec2(tBg * 0.08, tBg * 0.10)).y;
    bgX = clamp(x + (d1 * 0.24 + d2 * 0.10) * u_rayParams.x, 0.0, 1.0);
    // Soft luminous subsurface teal depth-volume patches peeking gently beneath the surface.
    deepVol = smoothstep(-0.08, 0.45, d1 * 0.72 + d2 * 0.38) * (0.24 + 0.76 * pow(clamp(1.0 - bgX * 0.85, 0.0, 1.0), 1.15));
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

  // Sleek liquid 3D ocean swell topography in the water body (sunlit teal-blue crests vs deep glassy troughs).
  if (u_sheenParams.x > 0.001) {
    vec2 sunDir = normalize(u_dir);
    vec2 swDir = normalize(sunDir * 0.88 + vec2(-sunDir.y, sunDir.x) * 0.48);
    vec2 swPerp = vec2(-swDir.y, swDir.x);
    float sc = u_sheenParams.z;
    float tSw = u_time * u_sheenParams.w;
    float eps = 0.026 / max(sc, 0.25);
    float h0 = oceanSwell(p, swDir, swPerp, sc, tSw);
    float hx = oceanSwell(p + swDir * eps, swDir, swPerp, sc, tSw);
    float slopeSun = clamp((hx - h0) / eps * 0.30, -1.0, 1.0);
    // Smooth, translucent 3D wave light-and-shadow sculpting (clearly legible crests, never harsh/noisy).
    float swellShade = (slopeSun * 0.68 + h0 * 0.32) * u_sheenParams.x;
    col *= 1.0 + swellShade * mix(0.18, 0.30, u_day);
    // Translucent turquoise-teal subsurface glow inside sun-backlit wave crests (like reference images 1 & 2).
    if (u_rayParams.x > 0.001) {
      float crestGlow = smoothstep(0.12, 0.92, h0 * 0.52 + slopeSun * 0.52) * pow(clamp(1.0 - bgX * 0.88, 0.0, 1.0), 1.05);
      col += mix(u_rayNight, u_rayDay, u_day) * crestGlow * (0.20 * u_rayParams.x * mix(0.28, 1.0, u_day));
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
