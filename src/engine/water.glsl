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

vec4 shade(vec2 p) {
#ifdef USE_SURF
  float hpx = u_res.y / u_cell * CSS;
  vec2 m = vec2(p.x, u_res.y / u_cell - p.y) * CSS * u_surfGrid.w / hpx;
  Surf s = surfAt(m);
  if (u_layer > 0.5) {
    float a = whiteLace(m, s) * mix(0.55, 0.85, u_day);
    return vec4(mix(vec3(0.30, 0.43, 0.46), vec3(0.92, 0.98, 1.0), u_day) * a, a);
  }
#else
  if (u_layer > 0.5) return vec4(0.0);
#endif

#ifdef DEPTH_NOISE
  float x = smoothstep(-0.35, 0.45, noise(p * 0.3 + u_seed).x + 0.5 * noise(p * 0.8 - u_seed.yx).y);
#else
  float x = 0.5 - dot(gl_FragCoord.xy - 0.5 * u_res, u_dir) / dot(abs(u_dir), u_res);
#endif

  vec3 day = evalRamp(u_dayCol, x);
  vec3 night = evalRamp(u_nightCol, x);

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

  vec2 q = p;
#ifdef USE_BENTHOS
  float lift = texture2D(u_benthosBump, p / u_bedView).r * u_tallest;
  q += vec2(0.6, -0.8) * 0.8 * lift / 220.0;
#endif

  float cVal = 1.0 - smoothstep(u_causticWidth.x, u_causticWidth.y, cells(q * u_causticScale + u_causticOffset, u_time * u_causticSpeed));
  float dayGain = mix(u_causticFloorDay.x, u_causticFloorDay.y, x);
  float nightGain = mix(u_causticFloorNight.x, u_causticFloorNight.y, x);
#ifdef USE_SURF
  float waveBoost = 0.15 + 0.09 * cos(s.th);
  float caustic = cVal * waveBoost * mix(nightGain, dayGain, u_day);
#else
  float caustic = cVal * mix(nightGain, dayGain, u_day);
#endif
  col += mix(u_causticNight, u_causticDay, u_day) * caustic;

#ifdef USE_SURF
  col *= 1.0 - mix(0.2, 0.14, u_day) * foamAt(surfAt(m - vec2(17.0, 24.0)));
#endif

  return vec4(col, 1.0);
}
