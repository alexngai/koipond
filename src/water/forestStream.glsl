// Terrain-driven Forest Stream shader:
// Reads a precomputed 2D terrain & stream-function flow texture (u_terrainTex):
//   R = signed water depth (> 0 submerged water, <= 0 dry mossy bank or emergent boulder)
//   G, B = solved divergence-free boundary-conforming velocity (vx, vy)
//   A = rapids / whitewater turbulence intensity (0 glassy pool .. 1 churning chute)
// Combines stream.glsl pebbles/caustics/advected foam streaks with beach.glsl faceted coast crags,
// emergent moss-capped mid-stream boulders, and animated whitewater ripples in rapids.
#define MAX_STONES 32
uniform vec4 u_stones[MAX_STONES]; // x, y, radius (cells), random seed
uniform int u_stoneCount;
#define MAX_EMERGENT 12
uniform vec4 u_emergent[MAX_EMERGENT]; // x, y, radius (cells), random seed
uniform int u_emergentCount;
#define MAX_CASCADES 3
uniform vec4 u_cascades[MAX_CASCADES];    // x, y, halfW (cells), seed
uniform vec4 u_cascadeDirs[MAX_CASCADES]; // tx, ty, 0, 0
uniform int u_cascadeCount;

uniform sampler2D u_terrainTex; // R: signedDepth, G: vx, B: vy, A: rapids
uniform vec2 u_terrainView;     // world extent covered by u_terrainTex, in cells

uniform float u_debug;
uniform sampler2D u_foam;
uniform vec2 u_foamView;
uniform float u_dt;
uniform sampler2D u_bed;
uniform vec2 u_bedView;
#ifndef HEIGHT_PASS
uniform sampler2D u_bump;
#endif
uniform float u_current;
#define CURRENT u_current

#define GAP vec3(0.26, 0.33, 0.36)

vec3 hsv(float h, float s, float v) {
  return v * mix(vec3(1.0), clamp(abs(fract(h + vec3(0.0, 2.0, 1.0) / 3.0) * 6.0 - 3.0) - 1.0, 0.0, 1.0), s);
}

// Decode u_terrainTex at cell position p:
// returns vec4(signedDepth, vx, vy, rapids).
vec4 terrainAt(vec2 p) {
  vec2 uv = clamp(p / max(u_terrainView, vec2(0.001)), vec2(0.0), vec2(1.0));
  vec4 t = texture2D(u_terrainTex, uv);
  return vec4((t.r - 0.5) * 5.0, (t.g - 0.5) * 3.0, (t.b - 0.5) * 3.0, t.a);
}

float signedDepthAt(vec2 p) {
  return terrainAt(p).x;
}

vec2 flow(vec2 p) {
  return terrainAt(p).yz;
}

// Local terrain slope magnitude |grad(signedDepth)| in cells/cell.
float terrainSlopeAt(vec2 p) {
  float e = 0.08;
  float gx = signedDepthAt(p + vec2(e, 0.0)) - signedDepthAt(p - vec2(e, 0.0));
  float gy = signedDepthAt(p + vec2(0.0, e)) - signedDepthAt(p - vec2(0.0, e));
  return length(vec2(gx, gy)) / (2.0 * e);
}

vec4 pebble(vec2 p, float scale, out float dome) {
  p *= scale;
  vec2 n = floor(p), f = fract(p), id = n;
  float d1 = 8.0, d2 = 8.0;
  for (int k = 0; k < 9; k++) {
    vec2 g = vec2(float(k - k / 3 * 3 - 1), float(k / 3 - 1));
    float d = length(g + hash(n + g) - f);
    if (d < d1) { d2 = d1; d1 = d; id = n + g; } else if (d < d2) d2 = d;
  }
  vec2 h = hash(id + 31.7), k = hash(id + 77.1);
  float px = scale / u_cell;
  float cover = smoothstep(0.06, 0.06 + 2.0 * px, d2 - d1) * smoothstep(0.0, px, 0.42 + 0.16 * h.y - d1);
  float r = min(d1 / (0.42 + 0.16 * h.y), 1.0);
  dome = sqrt(1.0 - r * r) * smoothstep(0.06, 0.2, d2 - d1);
  vec3 c = fract(h.x * 13.0 + k.x * 7.0) > 0.84
    ? hsv(0.04 + 0.07 * h.x, mix(0.28, 0.50, k.x), mix(0.52, 0.76, k.y))
    : hsv(0.50 + 0.08 * h.x, mix(0.05, 0.14, k.x), mix(0.48, 0.78, k.y));
  return vec4(c, cover);
}

float stone(vec2 p, vec4 s) {
  vec2 h = hash(vec2(s.w, 7.1));
  float a = 6.2831 * h.x;
  vec2 q = mat2(cos(a), sin(a), -sin(a), cos(a)) * (p - s.xy) / s.z;
  q.x *= 0.75 + 0.5 * h.y;
  float ang = atan(q.y, q.x + 1e-5);
  return length(q) - 1.0 - 0.07 * sin(3.0 * ang + 20.0 * h.x) - 0.04 * sin(5.0 * ang + 30.0 * h.y);
}

vec3 stoneColor(vec4 s) {
  vec2 h = hash(vec2(s.w, 3.3));
  return fract(h.x * 13.0 + h.y * 7.0) > 0.84
    ? hsv(0.04 + 0.07 * h.x, mix(0.28, 0.46, h.y), mix(0.44, 0.58, h.y))
    : hsv(0.48 + 0.08 * h.x, mix(0.05, 0.14, h.y), mix(0.38, 0.55, fract(h.x * 7.0)));
}

// Emergent mid-stream mossy boulder SDF (matches forestTerrain.ts stamp geometry).
float emergentStone(vec2 p, vec4 s, out vec2 qOut) {
  float a = s.w * 0.6283;
  float ca = cos(a), sa = sin(a);
  vec2 rel = (p - s.xy) / s.z;
  float stretch = 0.78 + 0.42 * fract(sin(s.w * 12.9898) * 43758.5453);
  vec2 q = vec2((ca * rel.x + sa * rel.y) * stretch, -sa * rel.x + ca * rel.y);
  qOut = q;
  float ang = atan(q.y, q.x + 1e-5);
  float rad = 1.0 + 0.08 * sin(3.0 * ang + s.w) + 0.05 * sin(5.0 * ang + s.w * 1.7);
  return length(q) / rad - 1.0;
}

// Continuous domain-warped organic moss pillow height field (0..1):
// Produces billowing, cohesive woodland moss blankets and terraced cushions (never grid dots).
float mossField(vec2 p) {
  vec2 w = p + 0.38 * (noise(p * 1.05).xy - 0.5) + 0.15 * (noise(p * 2.4 + 13.7).yx - 0.5);
  float broad = noise(w * 1.15).x;
  float pillow = noise(w * 2.35 + vec2(17.3, 9.1)).y;
  float tuft = noise(w * 4.8 + vec2(41.2, 23.6)).x;
  return clamp(0.52 * broad + 0.34 * pillow + 0.14 * tuft, 0.0, 1.0);
}

// Coast-style fractured crag rock system adapted from beach.glsl, driven by terrain slope & elevation.
const vec3 CRAG_LIGHT = vec3(-0.42, 0.42, 0.80);
#define CRAG_ZMAX 1.0
#define CRAG_SUN 1.15

vec4 crags(vec2 p, float size, out vec2 centre, out vec2 side) {
  vec2 q = p / size;
  vec2 n = floor(q), f = fract(q);
  float d1 = 8.0, d2 = 8.0, d3 = 8.0;
  vec2 toward = vec2(0.0), next = vec2(0.0), third = vec2(0.0);
  vec2 id = vec2(0.0), id2 = vec2(0.0), id3 = vec2(0.0);
  for (int k = 0; k < 9; k++) {
    vec2 g = vec2(float(k - k / 3 * 3 - 1), float(k / 3 - 1));
    vec2 r = g + 0.1 + 0.8 * hash(n + g) - f;
    float d = length(r) - 0.5 * hash(n + g + 3.1).x;
    if (d < d1) {
      d3 = d2; third = next; id3 = id2;
      d2 = d1; next = toward; id2 = id;
      d1 = d; toward = r; id = n + g;
    } else if (d < d2) {
      d3 = d2; third = next; id3 = id2;
      d2 = d; next = r; id2 = n + g;
    } else if (d < d3) {
      d3 = d; third = r; id3 = n + g;
    }
  }
  vec2 loc = -toward / max(length(toward) + 0.5 * (d2 - d1), 1e-3);
  centre = p + toward * size;
  vec2 n2 = normalize(next - toward + 1e-5);
  vec2 n3 = normalize(third - toward + 1e-5);
  vec2 corner = hash(1.7 * id + id2 + id3 + 0.37);
  float cut = step(0.5, corner.x) * (0.2 + 0.35 * corner.y);
  float w = d2 - d1;
  float cw = 0.5 * (d2 + d3 - 2.0 * d1 - cut);
  side = n2;
  if (cut > 0.0 && cw < w) {
    w = cw;
    side = normalize(n2 + n3);
  }
  return vec4(1.0 - length(loc), 1.0, hash(id + 5.7).y, w);
}

// Terrain-driven rockiness: exposed fractured granite crags form both along steep rocky stream
// banks AND as larger scattered moss-covered granite outcrops higher up the ravine slopes.
float rockAt(vec2 p) {
  float sd = signedDepthAt(p);
  float slope = terrainSlopeAt(p);
  float onLand = smoothstep(0.14, -0.05, sd);
  float steepBonus = smoothstep(0.55, 1.35, slope) * 0.32;
  vec2 np = p + u_seed * 0.6;
  // Bank-edge rocky ledges + distinct larger inland granite outcrops separated by mossy glades.
  float bankBand = smoothstep(-1.15, -0.25, sd);
  float bankPatch = (0.44 + steepBonus + 0.32 * noise(np * 0.55).x + 0.20 * noise(np * 1.25).y) * bankBand;
  float inlandZone = smoothstep(-0.18, -0.52, sd);
  float inlandOutcrop = smoothstep(0.46, 0.78, noise(np * 0.42 + vec2(19.3, 7.1)).x * 0.7 + noise(np * 0.95).y * 0.3) * inlandZone;
  return onLand * clamp(max(bankPatch, inlandOutcrop * 1.05), 0.0, 1.15);
}

vec4 cragAt(vec2 p, out float size, out vec2 centre, out vec2 side) {
  vec2 q = p + u_seed * 0.35;
  // Large inland mossy granite slabs (~195 px) on higher ravine outcrops, cascading cleanly down
  // into medium bank crags (0.52 -> 0.24 -> 0.11 rubble) for complete thematic consistency.
  size = 0.88;
  vec4 c = crags(q + 47.1, 0.88, centre, side);
  centre -= u_seed * 0.35 + 47.1;
  float here = rockAt(centre);
  float inland = smoothstep(-0.18, -0.45, signedDepthAt(centre));
  if (inland < 0.35 || here < 0.56 || c.z > mix(0.92, 0.48, smoothstep(0.56, 0.92, here)) || c.w < 0.16) {
    size = 0.52;
    c = crags(q, 0.52, centre, side);
    centre -= u_seed * 0.35;
    here = rockAt(centre);
    if (here < 0.50 || c.z > mix(0.95, 0.56, smoothstep(0.50, 0.88, here)) || c.w < 0.18) {
      size = 0.24;
      c = crags(q + 13.7, 0.24, centre, side);
      centre -= u_seed * 0.35 + 13.7;
      here = rockAt(centre);
      if (here < 0.44 || c.z > mix(0.88, 0.38, smoothstep(0.44, 0.85, here)) || c.w < 0.18) {
        size = 0.11;
        c = crags(q + 29.3, 0.11, centre, side);
        centre -= u_seed * 0.35 + 29.3;
        if (rockAt(centre) < 0.36 + 0.12 * c.z) size = 0.0;
      }
    }
  }
  return c;
}

vec2 cragBevel(vec4 c) {
  return vec2(0.08 + 0.17 * fract(c.z * 3.7), 0.26 + 0.28 * fract(c.z * 7.9));
}

float cragHeight(vec4 c, float size, vec2 centre) {
  float up = -signedDepthAt(centre);
  if (size == 0.0 || up < -0.02) return 0.0;
  float core = smoothstep(0.44, 0.88, rockAt(centre));
  float stack = 1.0 + 0.65 * step(0.88, fract(c.z * 13.1));
  return size * (0.42 + 0.48 * fract(c.z * 5.3)) * (0.5 + 0.7 * core) * stack * (0.35 + 0.65 * smoothstep(-0.02, 0.40, up));
}

float cragBlockZ(vec2 g, out vec4 c, out float size, out vec2 centre, out vec2 side) {
  size = 0.0;
  c = vec4(0.0);
  centre = g;
  side = vec2(0.0, 1.0);
  if (signedDepthAt(g) > 0.18) return 0.0;
  c = cragAt(g, size, centre, side);
  if (size == 0.0 || c.w < 0.02) return 0.0;
  vec2 b = cragBevel(c);
  return cragHeight(c, size, centre) * (1.0 - b.y * max(0.0, 1.0 - (c.w - 0.02) / b.x));
}

float cragShadowAt(vec2 g, float z) {
  vec2 towards = normalize(CRAG_LIGHT.xy);
  for (int i = 1; i <= 16; i++) {
    float t = float(i) * CRAG_ZMAX / CRAG_SUN / 16.0;
    float ray = z + CRAG_SUN * t;
    if (ray > CRAG_ZMAX) break;
    vec4 c;
    float size;
    vec2 centre, side;
    if (cragBlockZ(g + towards * t, c, size, centre, side) > ray) return 1.0;
  }
  return 0.0;
}

float cragFacet(vec3 n) {
  return 0.46 + 0.64 * clamp(dot(normalize(n), normalize(CRAG_LIGHT)), 0.0, 1.0);
}

vec3 cragTone(vec4 c, float up) {
  float tone = fract(c.z * 9.7);
  vec3 col = mix(vec3(0.36, 0.39, 0.37), vec3(0.54, 0.53, 0.48), tone);
  if (fract(tone * 7.0) > 0.85) col = mix(col, vec3(0.52, 0.46, 0.37), 0.38);
  col *= mix(0.56, 1.0, smoothstep(0.0, 0.05, c.w));
  col *= mix(0.60, 1.0, smoothstep(0.0, 0.28, up));
  return mix(col, vec3(0.18, 0.25, 0.19), 0.38 * (1.0 - smoothstep(0.0, 0.22, up)));
}

vec3 shadeCragTop(vec2 p, vec4 c, float size, vec2 centre, vec2 side, float z) {
  float top = cragHeight(c, size, centre);
  vec2 b = cragBevel(c);
  float rnd = fract(c.z * 11.3);
  vec3 n = vec3(0.30 * (vec2(fract(c.z * 23.17), fract(c.z * 41.3)) - 0.5), 1.0);
  bool onBevel = (c.w - 0.02) < b.x;
  if (onBevel) {
    n.xy += side * clamp(top * b.y / max(b.x * size, 1e-4), 0.35, 1.45);
  } else if (size > 0.18) {
    vec2 to = p - centre - size * 0.15 * (vec2(fract(c.z * 29.3), fract(c.z * 37.1)) - 0.5);
    float k = floor(fract(atan(to.y, to.x) / 6.2831853 - rnd) * 3.0);
    float a = 6.2831853 * (rnd + (k + 0.5) / 3.0);
    n.xy += vec2(cos(a), sin(a)) * (0.22 + 0.30 * fract(c.z * 17.9));
  } else {
    vec2 across = vec2(cos(6.2831853 * rnd), sin(6.2831853 * rnd));
    n.xy += across * sign(dot(p - centre, across)) * (0.22 + 0.30 * fract(c.z * 17.9));
  }
  float up = max(0.0, -signedDepthAt(centre));
  vec3 col = cragTone(vec4(c.xy, c.z, 1.0), up);
  // Cohesive flat-vector moss blankets draping over inland flat top facets (thicker on larger
  // inland outcrops, leaving steep granite bevels exposed).
  float mossChance = smoothstep(0.04, 0.30, up) * (onBevel ? 0.20 : 1.0);
  float mf = mossField(p + u_seed);
  float inlandBoost = 0.14 * smoothstep(0.25, 0.65, up);
  float mossAmt = mossChance * smoothstep(0.38, 0.46, mf + inlandBoost + 0.12 * fract(c.z * 19.1));
  vec3 mossCol = mix(vec3(0.25, 0.41, 0.20), vec3(0.40, 0.55, 0.23), smoothstep(0.54, 0.72, mf));
  col = mix(col, mossCol, mossAmt * 0.88);
  col *= cragFacet(n) * (1.0 - 0.34 * cragShadowAt(p, z));
  col *= mix(0.76, 1.0, smoothstep(0.02, 0.04, c.w));
  return col;
}

// Whitewater churn source: driven by the terrain's rapids map (narrow chutes & cascades),
// emergent mossy boulder upstream collars & wakes, and submerged river stones.
float churn(vec2 p) {
  vec4 ter = terrainAt(p);
  float sd = ter.x;
  if (sd <= 0.02) return 0.0;
  vec2 v = ter.yz;
  float sp = length(v);
  vec2 lDir = sp > 0.02 ? v / sp : u_dir;
  vec2 lAcross = vec2(-lDir.y, lDir.x);

  // 1) Selective rapid streaks in pinched chutes & fast runs.
  float f = 0.26 * smoothstep(0.48, 0.90, ter.w);

  // 2) Tight frothy collars & light trailing wisps behind emergent mid-stream boulders.
  for (int i = 0; i < MAX_EMERGENT; i++) {
    if (i >= u_emergentCount) break;
    vec4 em = u_emergent[i];
    vec2 q = vec2(dot(p - em.xy, lDir), dot(p - em.xy, lAcross)) / em.z;
    if (q.x < -2.0 || q.x > 5.5 || abs(q.y) > 2.5) continue;
    float r = length(q);
    f += 0.62 * exp(-pow((r - 1.08) / 0.11, 2.0)) * (0.68 - 0.35 * q.x / max(r, 1e-3));
    f += 0.28 * exp(-q.y * q.y / 0.45) * smoothstep(0.85, 1.5, q.x) * exp(-q.x / 2.8);
  }

  // 3) Subtle rim & wake foam on submerged river stones.
  for (int i = 0; i < MAX_STONES; i++) {
    if (i >= u_stoneCount) break;
    vec4 st = u_stones[i];
    vec2 q = vec2(dot(p - st.xy, lDir), dot(p - st.xy, lAcross)) / st.z;
    if (q.x < -1.8 || q.x > 6.0 || abs(q.y) > 2.5) continue;
    float r = length(q);
    f += 0.45 * exp(-pow((r - 1.07) / 0.10, 2.0)) * (0.6 - 0.4 * q.x / max(r, 1e-3));
    f += 0.24 * exp(-q.y * q.y / 0.45) * smoothstep(0.9, 1.6, q.x) * exp(-q.x / 3.2);
  }

  // 4) Curved horseshoe/S-spline cascade rapid plumes pouring into plunge pools.
  for (int i = 0; i < MAX_CASCADES; i++) {
    if (i >= u_cascadeCount) break;
    vec4 ca = u_cascades[i];
    vec2 cd = u_cascadeDirs[i].xy;
    float archAmp = u_cascadeDirs[i].z;
    float sAmp = u_cascadeDirs[i].w;
    vec2 cn = vec2(-cd.y, cd.x);
    vec2 rel = p - ca.xy;
    float along = dot(rel, cd);
    if (along < -1.15 || along > 1.55) continue;
    float eta = dot(rel, cn) / max(ca.z * 1.15, 0.35);
    if (abs(eta) > 1.48) continue;
    float arch = archAmp * (1.0 - clamp(eta * eta, 0.0, 1.0))
               + sAmp * sin(eta * 2.5 + ca.w)
               + 0.09 * sin(eta * 5.2 - ca.w * 1.3);
    float dLip = along - arch;
    // Irregular spillway chutes along the curved rapid lip break the foam into organic tumbling streaks.
    float notch = 0.45 + 0.55 * smoothstep(-0.2, 0.8, sin(eta * 5.8 + ca.w * 1.9) + 0.45 * sin(eta * 11.3 - ca.w));
    float curtain = exp(-pow((dLip - 0.05) / 0.12, 2.0)) * notch * smoothstep(1.32, 0.30, abs(eta));
    f += 0.90 * curtain;
  }

  float waterMask = smoothstep(0.03, 0.12, sd);
  float gust = smoothstep(0.46, 0.76, 0.5 + noise(p * 2.8 + u_time * vec2(0.7, -0.5)).x + 0.5 * noise(p * 6.5 - u_time * 1.2).y);
  return f * waterMask * gust;
}

float bedHeight(vec2 p) {
  vec2 b = p + u_seed;
  float small, big;
  float cover = pebble(b + 40.0, 8.0, small).a;
  float h = 0.45 * small * cover;
  cover = pebble(b, 3.5, big).a;
  h = mix(h, 0.3 + 0.7 * big, cover);
  for (int i = 0; i < MAX_STONES; i++) {
    if (i >= u_stoneCount) break;
    vec4 s = u_stones[i];
    vec2 o = p - s.xy;
    if (dot(o, o) > 2.0 * s.z * s.z) continue;
    float d = stone(p, s);
    if (d < 0.0) h = max(h, 1.2 + 1.3 * sqrt(max(0.0, 1.0 - (1.0 + d) * (1.0 + d))));
  }
  if (signedDepthAt(p) < 0.22) {
    float cSize;
    vec2 cCentre, cSide;
    vec4 c = cragAt(p, cSize, cCentre, cSide);
    if (cSize > 0.0 && c.w > 0.02) {
      h = max(h, 0.8 + 0.9 * smoothstep(0.02, 0.16, c.w));
    }
  }
  return h;
}

#define BEND 0.85
#define PARALLAX 0.1
#define RELIEF 0.06
#define DRIFT_T 600.0
#define FADE 4.0
float flowingCaustics(vec2 p, vec2 v, float width) {
  vec2 mean = u_dir * u_current;
  vec2 q = p - (v - mean) * BEND;
  float t = mod(u_time, DRIFT_T);
  float c = caustics(q - mean * t, width);
  float w = smoothstep(DRIFT_T - FADE, DRIFT_T, t);
  if (w > 0.0) c = mix(c, caustics(q - mean * (t - DRIFT_T), width), w);
  return c;
}

// Directional rapid surface ripples advected steadily along the mean stream axis and gently
// bent by local velocity variation (constant drift speed avoids spatial phase-shearing artifacts).
float rapidRipples(vec2 p, vec2 v) {
  vec2 mean = u_dir * u_current;
  vec2 across = vec2(-u_dir.y, u_dir.x);
  vec2 q = p - (v - mean) * 0.65;
  float t = mod(u_time, DRIFT_T);
  float drift = u_current * 1.45;
  vec2 s1 = vec2(dot(q, u_dir) * 1.2 - t * drift, dot(q, across) * 3.6);
  float n1 = noise(s1 * 1.7).x;
  float n2 = noise(s1 * 3.2 + vec2(0.0, 7.3) - vec2(t * 0.35, 0.0)).y;
  return smoothstep(0.58, 0.88, 0.52 + 0.45 * n1 + 0.35 * n2);
}

float segment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0));
}

float arrows(vec2 p) {
  float g = 0.22, px = 1.0 / u_cell;
  vec2 c = (floor(p / g) + 0.5) * g;
  vec2 v = flow(c) / max(CURRENT, 0.1) * g * 0.38;
  if (length(v) < 1e-4) return 0.0;
  float d = min(segment(p, c - v, c + v) - 0.5 * px, length(p - c - v) - 2.5 * px);
  return smoothstep(px, 0.0, d);
}

#if defined(FOAM_STEP)
vec4 shade(vec2 p) {
  vec4 ter = terrainAt(p);
  float sd = ter.x;
  if (sd <= 0.01) return vec4(0.0, 0.0, 0.0, 1.0);
  vec2 from = (p - ter.yz * u_dt) / u_foamView;
  float inside = step(0.0, from.x) * step(from.x, 1.0) * step(0.0, from.y) * step(from.y, 1.0);
  float f = texture2D(u_foam, from).r * inside;
  // Crisp short-lived streaks so foam hugs boulders & tight chutes while pools stay clear.
  float decayT = mix(2.6, 4.2, ter.w);
  f = f * exp(-u_dt / decayT) + u_dt * 0.66 * churn(p);
  f *= smoothstep(0.01, 0.07, sd);
  f += (hash(gl_FragCoord.xy + fract(u_time * 7.3) * vec2(57.0, 113.0)).x - 0.5) / 255.0;
  return vec4(clamp(f, 0.0, 1.0), 0.0, 0.0, 1.0);
}
#elif defined(HEIGHT_PASS)
vec4 shade(vec2 p) {
  return vec4(bedHeight(p) / 3.0, 0.0, 0.0, 1.0);
}
#elif defined(BED_PASS)
vec4 shade(vec2 p) {
  vec4 ter = terrainAt(p);
  float sd = ter.x;
  float px = 1.0 / u_cell;

  // 1) Wet pebbly stream bed + submerged stones + submerged lower bases of emergent boulders
  //    (matching beach.glsl: submerged rock is drawn onto the bed first so the water tint washes
  //    naturally over the submerged shelf, with zero pale halo around the emergent crown).
  vec2 b = p + u_seed;
  float dome;
  vec4 peb = pebble(b + 40.0, 8.0, dome);
  vec3 waterCol = mix(GAP, peb.rgb * 0.8, peb.a);
  peb = pebble(b, 3.5, dome);
  waterCol = mix(waterCol, peb.rgb, peb.a);

  // Natural stream-bed depth variation (smooth broad pools & shallow gravel bars, zero circular rings).
  float poolVar = 0.24 * (noise(b * 0.55).x - 0.5) + 0.14 * (noise(b * 1.15 + 17.3).y - 0.5);
  float normDepth = clamp(sd / 1.05 + poolVar * smoothstep(0.05, 0.35, sd), 0.0, 1.0);

  float onSubStone = 0.0;
  for (int i = 0; i < MAX_STONES; i++) {
    if (i >= u_stoneCount) break;
    vec4 st = u_stones[i];
    vec2 o = p - st.xy;
    if (dot(o, o) > 3.0 * st.z * st.z) continue;
    float spx = 1.0 / (u_cell * st.z);
    waterCol *= 1.0 - 0.4 * smoothstep(spx, -spx, stone(p + vec2(-0.3, 0.3) * st.z, st));
    float stMask = smoothstep(spx, -spx, stone(p, st));
    waterCol = mix(waterCol, stoneColor(st), stMask);
    onSubStone = max(onSubStone, stMask);
  }

  // Wider submerged lower skirts of emergent boulders (exact organic rock shape, no circular halo).
  float onSubmergedBoulder = 0.0;
  for (int i = 0; i < MAX_EMERGENT; i++) {
    if (i >= u_emergentCount) break;
    vec4 em = u_emergent[i];
    vec2 o = p - em.xy;
    if (dot(o, o) > 4.2 * em.z * em.z) continue;
    vec4 emSub = vec4(em.xy, em.z * 1.22, em.w);
    float epx = 1.0 / (u_cell * emSub.z);
    vec2 qSh, qSub;
    float dSh = emergentStone(p + vec2(-0.28, 0.30) * emSub.z, emSub, qSh);
    float dSub = emergentStone(p, emSub, qSub);
    waterCol *= 1.0 - 0.34 * smoothstep(epx, -epx, dSh);
    float subMask = smoothstep(epx, -epx, dSub);
    waterCol = mix(waterCol, stoneColor(em) * 1.02, subMask);
    onSubmergedBoulder = max(onSubmergedBoulder, subMask);
  }

  // Submerged fractured rock ledges under the shallow bank waterline.
  if (sd > -0.02 && sd < 0.20 && onSubmergedBoulder < 0.5) {
    float subSize;
    vec2 subCentre, subSide;
    vec4 subC = cragAt(p, subSize, subCentre, subSide);
    if (subSize > 0.0 && subC.w > 0.02) {
      waterCol = mix(waterCol, cragTone(subC, 0.0), smoothstep(0.02, 0.05, subC.w));
    }
  }

  // Curved horseshoe/S-spline cascade rapid elevation: raised shallow pebbly crest with a soft
  // curved step-down shadow into the deeper plunge pool below.
  float onCascadeLip = 0.0;
  for (int i = 0; i < MAX_CASCADES; i++) {
    if (i >= u_cascadeCount) break;
    vec4 ca = u_cascades[i];
    vec2 cd = u_cascadeDirs[i].xy;
    float archAmp = u_cascadeDirs[i].z;
    float sAmp = u_cascadeDirs[i].w;
    vec2 cn = vec2(-cd.y, cd.x);
    vec2 rel = p - ca.xy;
    float along = dot(rel, cd);
    if (along < -1.15 || along > 1.55) continue;
    float eta = dot(rel, cn) / max(ca.z * 1.15, 0.35);
    if (abs(eta) > 1.50) continue;
    float arch = archAmp * (1.0 - clamp(eta * eta, 0.0, 1.0))
               + sAmp * sin(eta * 2.5 + ca.w)
               + 0.09 * sin(eta * 5.2 - ca.w * 1.3);
    float dLip = along - arch;
    float acrossMask = smoothstep(1.42, 0.68, abs(eta));
    // Soft, gradual step-down shading into the deeper plunge pool below (no harsh line).
    float dropShadow = smoothstep(-0.02, 0.16, dLip) * smoothstep(0.48, 0.18, dLip);
    waterCol *= 1.0 - 0.10 * dropShadow * acrossMask;
    // Gently raised shallow crest easing smoothly into the plunge pool.
    float sillRise = smoothstep(-0.50, -0.10, dLip) * smoothstep(0.22, -0.08, dLip);
    onCascadeLip = max(onCascadeLip, sillRise * acrossMask);
  }

  // Water tint: boulder surfaces and raised cascade crests read shallower & clearer over the
  // natural pebbly bed, easing smoothly into the deeper plunge pool below.
  float bankWet = mix(smoothstep(0.0, 0.14, sd), 1.0, onSubmergedBoulder);
  waterCol *= mix(0.72, 1.0, bankWet);
  float rockLift = max(max(onSubmergedBoulder * 0.82, onSubStone * 0.45), onCascadeLip * 0.30);
  float effDepth = mix(normDepth, 0.14, rockLift);
  float tint = 1.0 - (1.0 - effDepth) * (1.0 - effDepth);
  float waterFade = max(smoothstep(0.0, 0.07, sd), onSubmergedBoulder);
  float rockClarity = 1.0 - 0.48 * onSubmergedBoulder - 0.18 * onSubStone - 0.10 * onCascadeLip;
  waterCol = mix(waterCol, mix(vec3(0.44, 0.70, 0.70), vec3(0.05, 0.34, 0.42), tint), (0.18 + 0.64 * tint) * waterFade * rockClarity);

  // Soft ravine bank shadow cast into the water from top-left raised ground.
  float upLeftDepth = signedDepthAt(p + vec2(-0.20, 0.22));
  float bankShadow = smoothstep(0.04, -0.14, upLeftDepth) * smoothstep(0.0, 0.05, sd) * (1.0 - onSubmergedBoulder);
  waterCol *= 1.0 - 0.28 * bankShadow;

  // 2) Mossy forest ravine banks (sd <= 0): terraced ravine terrain with billowing moss blankets,
  //    warm woodland leaf-duff/earth pockets, and large moss-draped forest boulders.
  float elev = clamp(-sd, 0.0, 3.0);
  vec3 soil = mix(waterCol * 0.72, vec3(0.16, 0.19, 0.13), smoothstep(0.0, 0.14, elev));
  vec3 landCol = soil;

  // Slope-aware ravine sunlight & subtle stepped elevation terraces rising away from the stream.
  float eSlope = 0.08;
  vec2 elevGrad = vec2(
    signedDepthAt(p - vec2(eSlope, 0.0)) - signedDepthAt(p + vec2(eSlope, 0.0)),
    signedDepthAt(p - vec2(0.0, eSlope)) - signedDepthAt(p + vec2(0.0, eSlope))
  ) / (2.0 * eSlope);
  float slopeSun = clamp(dot(normalize(vec3(-elevGrad, 0.85)), normalize(CRAG_LIGHT)), 0.35, 1.0);
  // Subtle organic ravine terrace contours (softly stepped earth banks rising inland).
  float warpElev = elev + 0.12 * (noise(b * 0.95).x - 0.5);
  float terraceStep = smoothstep(0.42, 0.52, fract(warpElev * 1.45));
  float terraceShade = mix(0.93, 1.05, terraceStep) * mix(0.88, 1.08, slopeSun);

  // Warm forest duff / pine-needle & dark humus pockets breaking up the green moss carpet.
  float duffNoise = noise(b * 0.72 + vec2(29.4, 11.8)).x * 0.65 + noise(b * 1.85).y * 0.35;
  float duffZone = smoothstep(0.56, 0.72, duffNoise) * smoothstep(0.20, 0.55, elev);

  float mf = mossField(b) + 0.12 * (slopeSun - 0.68) + 0.05 * smoothstep(0.15, 0.75, elev) - 0.22 * duffZone;
  float mfUpLeft = mossField(b + vec2(-0.045, 0.05)) + 0.12 * (slopeSun - 0.68) + 0.05 * smoothstep(0.15, 0.75, elev) - 0.22 * duffZone;
  float shoreIn = smoothstep(0.02, 0.18, elev);
  float crisp = 0.022;

  // Base woodland duff / pine-needle litter in sheltered dry clearings.
  vec3 duffCol = mix(vec3(0.19, 0.17, 0.12), vec3(0.27, 0.21, 0.14), smoothstep(0.35, 0.75, noise(b * 3.2).x));
  landCol = mix(landCol, duffCol, duffZone * 0.85);

  // Cool shade-moss vs warm sunlit-moss tint variation across the ravine.
  float warmZone = smoothstep(0.30, 0.75, noise(b * 0.55 + vec2(5.2, 41.7)).y);

  // Layer 1: Fresh emerald woodland moss carpet covering most of the bank.
  float l1 = smoothstep(0.22 - crisp, 0.22 + crisp, mf) * shoreIn;
  vec3 c1 = mix(vec3(0.17, 0.32, 0.19), vec3(0.22, 0.35, 0.17), warmZone);
  landCol = mix(landCol, c1, l1);

  // Layer 2: Lush mid-green billowing moss pillows + subtle shadow cast down-right onto Layer 1.
  float l2 = smoothstep(0.44 - crisp, 0.44 + crisp, mf) * smoothstep(0.04, 0.22, elev);
  float l2Sh = smoothstep(0.44 - crisp, 0.44 + crisp, mfUpLeft) * (1.0 - l2) * l1;
  landCol *= 1.0 - 0.18 * l2Sh;
  vec3 c2 = mix(vec3(0.25, 0.43, 0.22), vec3(0.31, 0.46, 0.20), warmZone);
  landCol = mix(landCol, c2, l2);

  // Layer 3: Warm olive-chartreuse sunlit moss mounds + subtle shadow onto Layer 2.
  float l3 = smoothstep(0.64 - crisp, 0.64 + crisp, mf) * smoothstep(0.08, 0.28, elev);
  float l3Sh = smoothstep(0.64 - crisp, 0.64 + crisp, mfUpLeft) * (1.0 - l3) * l2;
  landCol *= 1.0 - 0.14 * l3Sh;
  landCol = mix(landCol, vec3(0.38, 0.54, 0.23), l3);

  // Layer 4: Sunlit velvety chartreuse highlights on the highest sunlit pillow crowns.
  float l4 = smoothstep(0.79 - crisp, 0.79 + crisp, mf) * smoothstep(0.12, 0.34, elev);
  landCol = mix(landCol, vec3(0.48, 0.61, 0.25), l4);

  // Apply ravine terrace & slope shading + subtle darkening deeper under the outer forest canopy.
  landCol *= terraceShade * mix(1.0, 0.82, smoothstep(0.85, 2.4, elev));

  // Blend cleanly across the real shoreline (never bleed mossy bank soil onto submerged boulder skirts).
  float waterMask = max(smoothstep(-px * 1.5, px * 1.5, sd), onSubmergedBoulder);
  vec3 col = mix(landCol, waterCol, waterMask);

  // 3) Emergent faceted bank crags & raymarched cast shadows (from beach.glsl).
  vec4 cragC;
  float cragSize;
  vec2 cragCentre, cragSide;
  float bz = onSubmergedBoulder > 0.5 ? 0.0 : cragBlockZ(p, cragC, cragSize, cragCentre, cragSide);
  bool onDryRock = bz > 0.0;
  if (onDryRock) {
    col = shadeCragTop(p, cragC, cragSize, cragCentre, cragSide, bz);
  } else {
    float sh = cragShadowAt(p, 0.0);
    col *= 1.0 - (waterMask > 0.5 ? 0.28 : 0.36) * sh;
  }

  // 4) Emergent dry crowns of partially submerged stream boulders: match the underlying submerged
  //    river-stone tone naturally so dryness reads primarily through the absence of caustics and
  //    the water/foam parting around the rock rather than an abrupt value/color jump.
  for (int i = 0; i < MAX_EMERGENT; i++) {
    if (i >= u_emergentCount) break;
    vec4 em = u_emergent[i];
    vec2 o = p - em.xy;
    if (dot(o, o) > 4.2 * em.z * em.z) continue;
    vec4 emDry = vec4(em.xy, em.z * 0.94, em.w);
    float epx = 1.0 / (u_cell * emDry.z);
    vec2 q;
    float d = emergentStone(p, emDry, q);
    if (d >= 0.0) continue;
    onDryRock = true;
    // Match the submerged stone's shallow-water tone closely, easing gently to dry stone inland.
    vec3 dryStone = stoneColor(em);
    vec3 edgeStone = mix(dryStone * 1.02, vec3(0.44, 0.70, 0.70), 0.14);
    vec3 rockCol = mix(edgeStone, dryStone * 1.03, smoothstep(0.0, -0.35, d));
    col = mix(col, rockCol, smoothstep(epx, -epx, d));
  }

  // Pack alpha: 0.0 on dry land/crags/emergent crowns, 0.06..1.0 in open water.
  float packedDepth = (!onDryRock && waterMask > 0.5) ? mix(0.06, 1.0, effDepth) : 0.0;
  return vec4(col, packedDepth);
}
#else
vec4 shade(vec2 p) {
  if (u_layer > 0.5) {
    // Surface: advected whitewater foam streaks & boulder collars strictly over open water.
    vec4 ter = terrainAt(p);
    float sd = ter.x;
    if (sd <= 0.0) return vec4(0.0);
    vec2 uv = p / u_foamView;
    float edgeMask = smoothstep(0.0, 0.05, sd);
    float fVal = texture2D(u_foam, uv).r;
    float a = smoothstep(0.28, 0.30, fVal) * mix(0.55, 0.9, u_day) * edgeMask;
    float sh = smoothstep(0.28, 0.30, texture2D(u_foam, uv - vec2(0.1, -0.14) / u_foamView).r) * (1.0 - a) * 0.22 * edgeMask;
    vec3 white = mix(vec3(0.5, 0.58, 0.66), vec3(0.95, 0.98, 1.0), u_day) * u_sunTint;
    return vec4(white * a + vec3(0.02, 0.07, 0.09) * sh, a + sh);
  }

  vec4 bed = texture2D(u_bed, p / u_bedView);
  vec3 col = bed.rgb;

  // Water caustics + rapid whitewater ripples strictly inside open water (bed.a >= 0.06).
  float isWater = smoothstep(0.02, 0.06, bed.a);
  if (isWater > 0.001) {
    float depth = clamp((bed.a - 0.06) / 0.94, 0.0, 1.0);
    vec4 ter = terrainAt(p);
    vec2 v = ter.yz;
    float e = 1.5 / u_cell;
    float h = 3.0 * texture2D(u_bump, p / u_bedView).r;
    vec2 slope = 3.0 * vec2(
      texture2D(u_bump, (p + vec2(e, 0.0)) / u_bedView).r - texture2D(u_bump, (p - vec2(e, 0.0)) / u_bedView).r,
      texture2D(u_bump, (p + vec2(0.0, e)) / u_bedView).r - texture2D(u_bump, (p - vec2(0.0, e)) / u_bedView).r
    ) / (2.0 * e);
    vec3 n = normalize(vec3(-RELIEF * slope, 1.0));
    vec3 sunL = normalize(u_sunDir);
    float lit = clamp(dot(n, sunL) / max(sunL.z, 0.45), 0.35, 1.6);
    float light = flowingCaustics(p - sunL.xy * (PARALLAX * 1.15) * h, v, 0.024 * mix(0.75, 1.3, smoothstep(0.35, 1.6, lit)));
    col += mix(vec3(0.85, 0.96, 0.88) * 0.22, vec3(1.0, 0.92, 0.65) * 0.22 * u_causticTint, u_day)
         * light * lit * mix(1.35, 0.55, depth) * isWater;

    // Subtle directional surface ripples in the fastest rapid chutes.
    float rap = smoothstep(0.38, 0.92, ter.w);
    if (rap > 0.001) {
      float rip = rapidRipples(p, v);
      col += mix(vec3(0.45, 0.58, 0.66), vec3(0.92, 0.98, 1.0) * u_causticTint, u_day) * rip * rap * 0.14 * isWater;
    }
  }

  // Gentle swaying dappled woodland sunlight filtering through the forest canopy.
  vec2 breeze = vec2(sin(u_time * 0.35), cos(u_time * 0.28)) * 0.08;
  float dapple = smoothstep(0.42, 0.78, noise(p * 1.15 + u_seed * 0.3 + breeze).x);
  float bankLight = mix(1.0, 0.24, isWater);
  col += mix(vec3(0.06, 0.11, 0.14), vec3(0.13, 0.14, 0.05) * u_causticTint, u_day) * dapple * bankLight * 0.48;

  col *= mix(vec3(0.22, 0.29, 0.36), vec3(1.0), u_day) * u_sunTint;
  if (u_debug > 0.5) col = mix(col, vec3(1.0, 0.25, 0.2), arrows(p));
  return vec4(col, 1.0);
}
#endif
