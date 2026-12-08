// Parameterized caustic glints falling on fauna (drawn per live biome and blended additively
// during crossfades). Replaces hardcoded per-scene branches with biome optics uniforms.
uniform float u_causticScale;
uniform vec2 u_causticWidth;   // [inner, outer] smoothstep edges
uniform float u_causticSpeed;
uniform vec2 u_causticOffset;
uniform vec4 u_causticColor;   // rgb tint, a = glint strength
uniform vec2 u_causticDrift;   // mean current velocity in cells/s (0 for still/swell)
uniform vec2 u_depthFade;      // [fullDepthM, goneDepthM]; y <= 0 disables depth fade
#define SHADOW (vec2(30.0, -42.0) / CSS)

float causticPattern(vec2 q) {
  return 1.0 - smoothstep(u_causticWidth.x, u_causticWidth.y, cells(q * u_causticScale + u_causticOffset, u_time * u_causticSpeed));
}

vec4 shade(vec2 p) {
  vec2 q = p + SHADOW;
  float k;
  if (dot(u_causticDrift, u_causticDrift) > 1e-6) {
    // Seamless periodic advection for flowing water (matches stream.glsl DRIFT_T = 600s).
    float t = mod(u_time, 600.0);
    k = causticPattern(q - u_causticDrift * t);
    float w = smoothstep(596.0, 600.0, t);
    if (w > 0.0) k = mix(k, causticPattern(q - u_causticDrift * (t - 600.0)), w);
  } else {
    k = causticPattern(q);
  }
  if (u_depthFade.y > 0.0) {
    k *= 1.0 - smoothstep(u_depthFade.x, u_depthFade.y, sampleSurfDepth(p));
  }
  vec4 c = u_causticColor.a * k * vec4(u_causticColor.rgb * u_causticTint, 1.0);
  return c * mix(0.4, 1.0, u_day) * vec4(mix(vec3(0.8, 0.88, 1.0), vec3(1.0), u_day), 1.0);
}
