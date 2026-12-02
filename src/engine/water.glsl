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

// Minimalist graphic surface sky-sheen bands & subtle crest glints (usable on any biome via optics.surfaceSheen).
vec4 surfaceSheenAt(vec2 p, float x) {
  if (u_sheenParams.x <= 0.001 && u_sheenParams.y <= 0.001) return vec4(0.0);

  vec2 d = normalize(u_dir);
  // Swell crests cross gently oblique to the light axis so sky sheen ribbons glide cleanly over the water.
  vec2 swDir = normalize(d * 0.84 + vec2(-d.y, d.x) * 0.54);
  vec2 swPerp = vec2(-swDir.y, swDir.x);
  float tSw = u_time * u_sheenParams.w;

  // Lazy organic swell warp so ribbons curve gently like living ocean waves.
  vec2 warp = noise(p * 0.30 + u_seed + vec2(tSw * 0.09, -tSw * 0.06)) * 1.15;
  float along = dot(p + warp, swDir);
  float across = dot(p + warp * 0.55, swPerp);

  float phase = along * u_sheenParams.z * 6.2831853 - tSw * 1.15;
  float wave1 = 0.5 + 0.5 * sin(phase + 0.8 * noise(vec2(across * 0.38, tSw * 0.14) + u_seed.yx).x);
  float wave2 = 0.5 + 0.5 * sin(phase * 1.85 + 2.1 + 0.55 * noise(p * 0.36 - tSw * 0.09).y);

  // Sleek, broken graphic sky-reflection ribbons along the sunlit swell slopes.
  float env = 0.38 + 0.62 * smoothstep(-0.24, 0.32, noise(p * 0.24 - tSw * 0.06 + u_seed).x);
  float ribbon = smoothstep(0.68, 0.94, wave1 * 0.80 + wave2 * 0.20) * env;
  float fineRibbon = smoothstep(0.82, 0.97, wave2) * env * 0.45;
  float sunWeight = mix(0.42, 1.0, clamp(1.0 - x * 0.92, 0.0, 1.0));
  float sheenA = (ribbon + fineRibbon) * u_sheenParams.x * sunWeight * mix(0.11, 0.19, u_day);

  // Crisp, delicate elongated specular glints dancing along the sunlit swell crests.
  float glintA = 0.0;
  if (u_sheenParams.y > 0.001) {
    float crestMask = smoothstep(0.78, 0.96, wave1) * env;
    vec2 gCoord = vec2(along * 7.4 - tSw * 1.05, across * 2.3 + tSw * 0.24);
    float f1 = noise(gCoord + u_seed).x;
    float f2 = noise(gCoord * 2.15 - tSw * 0.52 + u_seed.yx).y;
    float spark = smoothstep(0.19, 0.34, f1 * 0.60 + f2 * 0.40) * crestMask;
    glintA = spark * u_sheenParams.y * sunWeight * mix(0.24, 0.46, u_day);
  }

  vec3 sheenCol = mix(u_sheenNight, u_sheenDay, u_day);
  vec3 glintCol = mix(vec3(0.74, 0.88, 1.0), vec3(0.98, 1.0, 1.0), u_day);
  float totalA = clamp(sheenA + glintA, 0.0, 0.88);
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

  // For bottomless ray-marched water (pelagic), shift the base abyss gradient to a top-down
  // radial + gentle directional sun-bloom rather than a side-on wall gradient.
  float bgX = x;
  if (u_rayParams.x > 0.001) {
    vec2 uv = (gl_FragCoord.xy - 0.5 * u_res) / min(u_res.x, u_res.y);
    float rad = clamp(length(uv - normalize(u_dir) * 0.18) * 0.95, 0.0, 1.0);
    bgX = clamp(mix(rad, x, 0.28), 0.0, 1.0);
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

  // Top-down 3D volumetric plunging light shafts: integrates 5 perspective-converging depth slices
  // of refracted surface light plunging AWAY from the camera into the dark abyss (antisolar convergence).
  if (u_rayParams.x > 0.001) {
    vec2 center = 0.5 * u_res / u_cell;
    vec2 sunDir = normalize(u_dir);
    // Antisolar vanishing point sits gently offset from screen center so shafts plunge down & away.
    vec2 rel = p - (center - sunDir * 0.35);
    float tRay = u_time * u_rayParams.z;
    float sc = u_rayParams.y * 0.92;
    vec3 rayCol = mix(u_rayNight, u_rayDay, u_day);
    vec3 accum = vec3(0.0);

    for (int k = 0; k < 5; k++) {
      float fk = float(k) / 4.0; // 0 (near-surface) .. 1 (deep abyss)
      // Perspective convergence: deeper slices project closer to the vanishing point & shift along sun angle.
      float persp = 1.0 + fk * 0.85;
      vec2 sp = rel * persp + sunDir * (fk * 0.48) + center;
      // Soft organic wave-refracted light ridges -> converging 3D light tunnels plunging into depth.
      vec2 w1 = noise(sp * (sc * 0.65) + u_seed + vec2(tRay * 0.13, -tRay * 0.09));
      vec2 w2 = noise(sp * (sc * 1.45) - u_seed.yx + vec2(-tRay * 0.16, tRay * 0.14) + w1 * 0.8);
      float ridge = 1.0 - abs(w1.x * 0.52 + w2.y * 0.48) * 1.95;
      // Deeper slices diffuse broader & softer while shallow slices stay brighter & crisper.
      float beam = smoothstep(0.30 - fk * 0.20, 0.96 - fk * 0.08, ridge);
      float wDepth = pow(1.0 - fk * 0.76, 1.4);
      // Beer-Lambert color shift with depth: turquoise-cyan near surface -> deep cobalt-sapphire below.
      vec3 depthTint = pow(u_absorption, vec3(fk * 2.2));
      accum += rayCol * depthTint * beam * wDepth;
    }

    float radFade = 1.0 - smoothstep(0.32, 1.38, length((gl_FragCoord.xy - 0.5 * u_res) / min(u_res.x, u_res.y)));
    col += accum * (0.17 * u_rayParams.x * (0.52 + 0.48 * radFade) * mix(0.36, 1.0, u_day));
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
