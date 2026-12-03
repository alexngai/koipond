// The open-sea swell, shared by water.glsl (sculpting the water under the fish) and surface.glsl (the
// sheen, glints and bubbles over them), so both read the same waves (and the same glare, swellFacets()): two crossing trochoidal swells and
// wind chop, along u_dir, from its own scale and speed.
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
// ph: where p is in each of the two swells (radians; crest at pi/2), for bubblesAt().
vec3 oceanSwellGrad(vec2 p, vec2 swDir, vec2 swPerp, float scale, float tSw, out vec2 ph) {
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

  ph = vec2(ph1, ph2);
  float h = w1 * 0.48 + w2 * 0.26 + gA.x * 0.34 + gB.x * 0.20;
  float slopeSun = dw1 * 0.48 + dw2 * 0.26 + dch1 * 0.34 + dch2 * 0.20;
  return vec3(h, slopeSun, modN.x * 0.55 + modN.y * 0.45);
}

// Where the swell (sw, from oceanSwellGrad) mirrors the sun: vec3(its sun-facing facets, its crest lips,
// how strongly the sun reaches across the screen, x being 0 on the sun's side). surface.glsl lights its
// sheen and glints with it; water.glsl hides the light rays under that glare, as it hides the deep.
vec3 swellFacets(vec3 sw, float x) {
  return vec3(smoothstep(0.32, 1.65, sw.y * 0.44 + sw.x * 0.62),
              smoothstep(0.82, 2.08, sw.y * 0.52 + sw.x * 0.74),
              mix(0.14, 1.0, pow(clamp(1.0 - x * 0.98, 0.0, 1.0), 1.35)));
}
