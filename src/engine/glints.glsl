// Parameterized caustic glints falling on fauna (drawn per live biome and blended additively
// during crossfades). Replaces hardcoded per-scene branches with biome optics uniforms.
uniform float u_causticScale;
uniform vec2 u_causticWidth;   // [inner, outer] smoothstep edges
uniform float u_causticSpeed;
uniform vec2 u_causticOffset;
uniform vec4 u_causticColor;   // rgb tint, a = glint strength
uniform vec2 u_causticDrift;   // mean current velocity in cells/s (0 for still/swell)
uniform vec2 u_depthFade;      // [fullDepthM, goneDepthM]; y <= 0 disables depth fade
uniform sampler2D u_surfTex;   // optional surf grid (for depthFade > 0)
uniform vec4 u_surfGrid;
uniform vec4 u_surfSize;
uniform vec4 u_surfFrame;

#define CSS 220.0
#define SHADOW (vec2(30.0, -42.0) / CSS)

float sampleSurfDepth(vec2 p) {
  float hpx = u_res.y / u_cell * CSS;
  vec2 ms = vec2(p.x, u_res.y / u_cell - p.y) * CSS * u_surfGrid.w / hpx;
  vec2 rel = ms - u_surfFrame.xy;
  vec2 g = vec2(dot(rel, vec2(-u_surfFrame.w, u_surfFrame.z)), dot(rel, u_surfFrame.zw));
  vec2 n = u_surfSize.xy;
  vec2 uv = ((g - u_surfGrid.xy) / u_surfGrid.z + 0.5) / n;
  uv.y = clamp(uv.y, 0.5 / n.y, 1.0 - 0.5 / n.y);
  return texture2D(u_surfTex, vec2(uv.x, uv.y / 4.0)).y;
}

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
  vec4 c = u_causticColor.a * k * vec4(u_causticColor.rgb, 1.0);
  return c * mix(0.4, 1.0, u_day) * vec4(mix(vec3(0.8, 0.88, 1.0), vec3(1.0), u_day), 1.0);
}
