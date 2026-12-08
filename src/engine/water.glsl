// Parameterized composable water shader for biomes without bespoke GLSL (pond, reef, kelp forest,
// pelagic, lagoons, etc.): the floor under the fish, sculpted by swell.glsl's swell and lit by light
// rays and caustics. Feature flags (#define USE_SURF, USE_BENTHOS, DEPTH_NOISE) toggle optional surf
// refraction/lace and baked benthos albedo+heightmap draping. Sky sheen, sun glints and bubbles over
// the fish are surface.glsl's, drawn over every biome by the runtime.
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
uniform vec4 u_sheenParams;       // [strength, glint, scale, speed]: the swell sculpting the water (x) and its shape
uniform float u_motes;            // marine snow: specks hanging at three depths under the surface (0 = none)
uniform float u_tallest;      // px height corresponding to 1.0 in u_benthosBump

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

// Sun shafts seen from high above: parallel rays plunging under the surface converge, in perspective, on
// the point straight down-sun (vp, the antisolar point). From this high and narrow a view it lies well off
// the screen on the side away from the sun, and the shafts sink only a little way before they fade, so
// they read as fine streaks all leaning towards it, not a burst from one point. Each is a line of the
// surface's caustic web carried down into the deep: the web (cells(), at half the caustics' speed) is
// sampled round vp, finely by angle and coarsely along the radius, so where its lines run outwards a
// streak runs with them; as it shimmers they slide, split and merge. Broad noise gathers them into
// patches under a softer glow, and light pulses along them as it sinks.
float sunShafts(vec2 p) {
  float span = min(u_res.x, u_res.y) / u_cell;
  vec2 rel = p - 0.5 * u_res / u_cell + normalize(u_dir) * (1.8 * span);
  float rho = length(rel) / span;
  vec2 dir = rel / length(rel);
  float t = u_time * u_rayParams.z;
  float sc = u_rayParams.y;
  vec2 a = noise(dir * (14.0 * sc + 1.5 * rho) + u_seed + vec2(t * 0.05, -t * 0.04));    // patches
  vec2 b = noise(dir * (40.0 * sc + 3.0 * rho) - u_seed.yx + vec2(-t * 0.09, t * 0.07)); // finer variation
  float glow = smoothstep(-0.12, 0.5, a.x + 0.55 * b.y);
  float web = cells(dir * (32.0 * sc + 5.0 * rho) + u_seed * 3.1, u_time * u_causticSpeed * 0.5);
  float beam = (1.0 - smoothstep(-0.05, 0.62, web)) * smoothstep(-0.2, 0.25, a.x + 0.4 * b.y);
  float pulse = 0.8 + 0.4 * noise(dir * 12.0 + vec2(rho * 7.0 + t * 0.6, 0.0)).y;
  return (0.45 * glow + 0.6 * beam) * pulse;
}

// Marine snow: specks hanging at three depths, ~26 CSS px apart. Seen from straight above, each deeper
// layer is drawn smaller and drifts slower about the screen's centre (perspective parallax), sinks further
// into the water's colour, and sways further under the swell's refraction (shifted along swDir by the
// surface's slope, times depth); light focused under crests (h0) brightens them. The layers drift on
// slightly different headings so they slide across each other, and each speck tumbles on its own little
// loop as it goes.
vec3 marineSnow(vec2 p, vec3 col, vec2 swDir, float slope, float h0) {
  vec2 c = 0.5 * u_res / u_cell;
  vec2 drift = vec2(-swDir.y, swDir.x) * 0.030 + swDir * 0.016; // cells per second
  vec3 lit = mix(vec3(0.30, 0.46, 0.62), vec3(0.74, 0.90, 0.96), u_day);
  float light = 0.6 + 0.6 * smoothstep(-0.3, 0.7, h0);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float d = 0.25 + 0.3 * fi;  // 0.25, 0.55, 0.85
    float f = 1.0 + 1.6 * d;    // how much more of a deeper layer fits on the screen
    vec2 dr = mat2(cos(0.4 * fi), sin(0.4 * fi), -sin(0.4 * fi), cos(0.4 * fi)) * drift;
    vec2 q = (c + (p - c) * f + swDir * (slope * 0.010 * d) - dr * (u_time * (1.0 + 0.3 * fi))) * 8.5 + fi * 37.1 + u_seed;
    vec2 spot = floor(q);
    vec2 h = hash(spot);
    if (h.x > 0.42) continue;
    vec2 h2 = hash(spot + 19.7);
    float g = f * 8.5 / u_cell;  // one canvas px, in this layer's grid
    float r = (2.1 - 1.1 * d) * mix(0.6, 1.3, h.y) * g * u_cell / 220.0;
    float soft = 0.5 * g + 0.9 * d * r; // deeper ones out of focus
    vec2 wob = 0.14 * vec2(sin(u_time * (0.4 + 0.6 * h2.y) + 6.2831 * h.y), cos(u_time * (0.3 + 0.6 * h.y) + 6.2831 * h2.x));
    float m = 1.0 - smoothstep(r - soft, r + soft, length(q - spot - 0.5 - 0.5 * (h2 - 0.5) - wob));
    float twinkle = 0.7 + 0.3 * sin(u_time * (0.6 + h2.y) + 6.2831 * h.y);
    float a = u_motes * m * (1.0 - 0.6 * d) * mix(0.5, 1.0, h2.x) * light * twinkle * mix(0.6, 1.0, u_day);
    col = mix(col, mix(lit, col, 0.6 * d), min(a, 1.0));
  }
  return col;
}

#ifdef USE_SURF
float foamAt(Surf s) {
  float broken = smoothstep(0.38, 0.92, s.foam) * smoothstep(0.0, 5.0, s.run);
  float ahead = -s.th;
  float reach = min(0.65, s.run / 16.0);
  float spill = broken * smoothstep(-0.3, -0.12, ahead) * (1.0 - smoothstep(0.65 * reach, reach, ahead));
  float wake = smoothstep(0.3, 0.9, s.foam) * smoothstep(0.0, 3.0, s.run) * smoothstep(-0.3, -0.12, s.th) * exp(-max(s.th, 0.0) / 0.48);
  return 0.42 * max(spill, wake);
}

float whiteLace(vec2 m, Surf s) {
  float amount = foamAt(s);
  float c = cells(m / 6.0 + u_surfSize.w, u_time * 0.3);
  float t = amount * 0.30;
  return amount < 0.03 ? 0.0 : 1.0 - smoothstep(t - 0.015, t + 0.02, c);
}
#endif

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
    float a = whiteLace(m, s) * mix(0.32, 0.56, u_day);
    return vec4(mix(vec3(0.30, 0.43, 0.46), vec3(0.92, 0.98, 1.0), u_day) * a, a);
  }
#else
  if (u_layer > 0.5) return vec4(0.0); // nothing of its own on the surface
#endif

  // Dynamic 2D seafloor bathymetry packed in u_benthosBump.g (enabled when .b > 0.5) replaces
  // the flat linear depth ramp so drop-offs, channels, atoll lagoons, and bommie shoals sculpt
  // the water color, coral depth tinting, and caustics together.
  float liftNorm = 0.0;
#ifdef USE_BENTHOS
  vec4 bumpSample = texture2D(u_benthosBump, p / u_bedView);
  liftNorm = bumpSample.r;
  x = mix(x, bumpSample.g, bumpSample.b);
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
  // Tall coral pinnacles & bommie towers rise up through the water column, so their upper tiers
  // sit under shallower water: less blue absorption, less depth haze, warmer sunlit colors.
  float benDepth = clamp(x - liftNorm * 0.78, 0.0, 1.0);
  vec3 tinted = ben.rgb * mix(vec3(1.0), u_absorption, smoothstep(0.08, 0.72, benDepth));
  day = mix(day, mix(tinted, day, 0.03 + 0.72 * smoothstep(0.1, 0.92, benDepth)), ben.a);
  night = mix(night, ben.rgb * mix(vec3(0.24, 0.34, 0.40), vec3(0.12, 0.20, 0.26), benDepth) + 0.36 * night, ben.a);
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
  vec2 sunDir = normalize(u_dir);
  vec2 swDir = normalize(sunDir * 0.88 + vec2(-sunDir.y, sunDir.x) * 0.48);
  float h0 = 0.0, slopeSun = 0.0;
  vec3 sw = vec3(0.0);
  if (u_sheenParams.x > 0.001) {
    vec2 swPerp = vec2(-swDir.y, swDir.x);
    float sc = u_sheenParams.z;
    float tSw = u_time * u_sheenParams.w;
    vec2 ph;
    sw = oceanSwellGrad(p, swDir, swPerp, sc, tSw, ph);
    h0 = sw.x;
    slopeSun = clamp(sw.y * 0.42, -1.0, 1.0);
    // Smooth, translucent 3D wave light-and-shadow sculpting (clearly legible crests, never harsh/noisy).
    float swellShade = (slopeSun * 0.70 + h0 * 0.36) * u_sheenParams.x;
    col *= 1.0 + swellShade * mix(0.09, 0.15, u_day); // faint: the surface's own light is surface.glsl's, over the fish
    // Translucent turquoise-teal subsurface glow inside sun-backlit wave crests (like reference images 1 & 2).
    if (u_rayParams.x > 0.001) {
      float crestGlow = smoothstep(0.06, 0.88, h0 * 0.55 + slopeSun * 0.55) * pow(clamp(1.0 - bgX * 0.88, 0.0, 1.0), 1.05);
      col += mix(u_rayNight, u_rayDay, u_day) * crestGlow * (0.10 * u_rayParams.x * mix(0.28, 1.0, u_day));
    }
  }

  float shaft = 0.0;
  if (u_rayParams.x > 0.001) {
    // Seen through the surface: where it mirrors the sun (towards the sun's side, on the facets that
    // catch it, as surface.glsl's sheen and glints do) the glare hides the shafts and the deep alike.
    vec3 fc = swellFacets(sw, 0.5 - dot(gl_FragCoord.xy - 0.5 * u_res, u_dir) / dot(abs(u_dir), u_res)); // surface.glsl's x
    float through = 1.0 - 0.92 * clamp(smoothstep(0.3, 0.95, fc.z) * (0.55 + 0.45 * fc.x) + 0.6 * fc.y + 0.25 * fc.x, 0.0, 1.0);
    shaft = sunShafts(p) * through;
    col += mix(u_rayNight, u_rayDay * u_causticTint, u_day) * shaft * (0.55 * u_rayParams.x * mix(0.3, 1.0, u_day));
  }

  if (u_motes > 0.001) col = marineSnow(p, col, swDir, slopeSun, h0 + 1.2 * shaft);

  float cDepth = clamp(x - liftNorm * 0.72, 0.0, 1.0);
  float dayGain = mix(u_causticFloorDay.x, u_causticFloorDay.y, cDepth);
  float nightGain = mix(u_causticFloorNight.x, u_causticFloorNight.y, cDepth);
  float floorGain = mix(nightGain, dayGain, u_day);
  if (floorGain > 0.001) {
    vec2 q = p;
    float bLit = 1.0;
    float bBoost = 1.0;
#ifdef USE_BENTHOS
    // Drape caustics over benthic relief like stream.glsl's river stones: parallax height shift
    // bends lines over coral plates & breaks them at tier edges, while height-gradient normals
    // broaden & brighten lines on sunlit slopes and thin & dim them on shadowed faces.
    float lift = liftNorm * u_tallest;
    vec2 sunShift = -u_sunDir.xy / max(u_sunDir.z, 0.42);
    q += sunShift * 0.72 * lift / 220.0;
    float e = 2.4 / u_cell;
    float hx1 = texture2D(u_benthosBump, (p + vec2(e, 0.0)) / u_bedView).r;
    float hx0 = texture2D(u_benthosBump, (p - vec2(e, 0.0)) / u_bedView).r;
    float hy1 = texture2D(u_benthosBump, (p + vec2(0.0, e)) / u_bedView).r;
    float hy0 = texture2D(u_benthosBump, (p - vec2(0.0, e)) / u_bedView).r;
    vec2 bSlope = 2.5 * vec2(hx1 - hx0, hy1 - hy0) / (2.0 * e);
    vec3 bn = normalize(vec3(-0.048 * bSlope, 1.0));
    vec3 bLight = normalize(u_sunDir);
    bLit = clamp(dot(bn, bLight) / max(bLight.z, 0.45), 0.32, 1.65);
    bBoost = 1.0 + 0.32 * liftNorm;
#endif
    vec2 cWidth = u_causticWidth * mix(0.72, 1.32, smoothstep(0.32, 1.65, bLit));
#ifdef USE_SURF
    // Passing surf waves refract the caustic web across the seabed & corals (stronger in deeper
    // water columns, slightly less on tall coral tops for differential parallax) and act like
    // travelling cylindrical lenses that swell & brighten filaments under crests and thin them in troughs.
    vec2 wSlope = vec2(grad.x, -grad.y) / (1.0 + 0.5 * length(grad));
    vec2 wDir = vec2(dS.x, -dS.y);
    float wDirLen = length(wDir);
    if (wDirLen > 1e-5) wDir /= wDirLen;
    float colDepth = mix(0.7, 1.15, x) * (1.0 - 0.3 * liftNorm);
    q += (wSlope * 0.07 + wDir * (0.02 * s.H * sin(s.th))) * colDepth;

    float wFocus = clamp(s.shape * (0.45 + 0.55 * smoothstep(0.1, 1.0, s.H)), -1.0, 1.2);
    cWidth *= mix(0.84, 1.24, smoothstep(-0.85, 1.05, wFocus));
    float cVal = 1.0 - smoothstep(cWidth.x, cWidth.y, cells(q * u_causticScale + u_causticOffset, u_time * u_causticSpeed));
    float waveBoost = (0.15 + 0.115 * max(wFocus, -0.6)) * (1.0 + 0.18 * smoothstep(0.2, 1.1, s.H));
    float caustic = cVal * waveBoost * floorGain * bLit * bBoost;
#else
    float cVal = 1.0 - smoothstep(cWidth.x, cWidth.y, cells(q * u_causticScale + u_causticOffset, u_time * u_causticSpeed));
    float caustic = cVal * floorGain * bLit * bBoost;
#endif
    col += mix(u_causticNight, u_causticDay * u_causticTint, u_day) * caustic;
  }

#ifdef USE_SURF
  col *= 1.0 - mix(0.2, 0.14, u_day) * foamAt(surfAt(m - vec2(17.0, 24.0)));
#endif

  return vec4(col * u_sunTint, 1.0);
}
