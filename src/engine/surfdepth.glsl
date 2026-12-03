// How deep the water is at p (m; below 0 on land), from a biome's surf grid (surf.ts), for the passes the
// runtime draws over every biome (glints.glsl, surface.glsl) to keep off the land.
uniform sampler2D u_surfTex;
uniform vec4 u_surfGrid;
uniform vec4 u_surfSize;
uniform vec4 u_surfFrame;

#define CSS 220.0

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
