/**
 * Shading for the live view. It follows the film renderer (scripts/build/shade.h): the same material
 * records, the same light, the same display curve, so the two views look alike.
 */
export const COMMON = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D; precision highp usampler2D; precision highp isampler2D; precision highp sampler3D;
const float PI = 3.14159265;
float lum(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
vec3 toLin(vec3 c) { return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
vec3 octDecode(vec2 e) { vec3 v = vec3(e.x, 1. - abs(e.x) - abs(e.y), e.y); if (v.y < 0.) v.xz = (1. - abs(v.zx)) * vec2(v.x >= 0. ? 1. : -1., v.z >= 0. ? 1. : -1.); return normalize(v); }
vec3 shIrr(vec3 c[9], vec3 n) { return max(vec3(0), PI * .282095 * c[0] + 2.094395 * .488603 * (c[1] * n.y + c[2] * n.z + c[3] * n.x) + .785398 * (1.092548 * (c[4] * n.x * n.y + c[5] * n.y * n.z + c[7] * n.x * n.z) + .315392 * c[6] * (3. * n.z * n.z - 1.) + .546274 * c[8] * (n.x * n.x - n.y * n.y))); }
`;

/** Reflections of the hall, and how much of them each surface gives back. */
export const ENV = /* glsl */`
uniform sampler2D envA, envB; uniform float envMix; uniform vec3 envSH[9];
vec2 octUV(vec3 d) { d /= abs(d.x) + abs(d.y) + abs(d.z); vec2 e = d.xz; if (d.y < 0.) e = (1. - abs(d.zx)) * vec2(d.x >= 0. ? 1. : -1., d.z >= 0. ? 1. : -1.); return e * .5 + .5; }
#ifdef SPREAD
// The hall and the airplane pass from one set of reflections to the next without a seam.
uniform sampler2D envC; uniform vec3 envAt[3];
vec3 envP;
vec3 env(vec3 d, float rough) {
  float l = 5. * pow(clamp(rough, 0., 1.), .7), m = .5 * exp2(ceil(l)) / 512.; vec2 u = clamp(octUV(d), m, 1. - m);
  vec3 f = vec3(dot(envP - envAt[0], envP - envAt[0]), dot(envP - envAt[1], envP - envAt[1]), dot(envP - envAt[2], envP - envAt[2]));
  vec3 w = exp((min(f.x, min(f.y, f.z)) - f) / 14.); w = max(w - .02, 0.); w /= w.x + w.y + w.z;
  vec3 c = vec3(0);
  if (w.x > 0.) c += w.x * textureLod(envA, u, l).rgb;
  if (w.y > 0.) c += w.y * textureLod(envB, u, l).rgb;
  if (w.z > 0.) c += w.z * textureLod(envC, u, l).rgb;
  return c;
}
#else
vec3 env(vec3 d, float rough) { float l = 5. * pow(clamp(rough, 0., 1.), .7); vec2 u = octUV(d); float m = .5 * exp2(ceil(l)) / 512.; u = clamp(u, m, 1. - m); vec3 a = textureLod(envA, u, l).rgb; return envMix > 0. ? mix(a, textureLod(envB, u, l).rgb, envMix) : a; }
#endif
vec3 envBrdf(vec3 F0, float r, float nv) { vec4 q = vec4(-1, -.0275, -.572, .022) * r + vec4(1, .0425, 1.04, -.04); float a = min(q.x * q.x, exp2(-9.28 * nv)) * q.x + q.y; return F0 * (-1.04 * a + q.z) + 1.04 * a + q.w; }
float fres(float c, float f0) { float k = 1. - c; k = k * k * k * k * k; return f0 + (1. - f0) * k; }
`;

/** People and carried things darken what they stand on and lean over. */
export const OCCLUDE = /* glsl */`
#if CAPS > 0
uniform vec4 capA[CAPS]; uniform vec4 capB[CAPS]; uniform vec4 capBound[BODIES]; uniform ivec2 capRange[BODIES];
float occlusion(vec3 p, vec3 n) {
  float v = 1.;
  for (int b = 0; b < BODIES; b++) {
    vec3 e = p - capBound[b].xyz; if (dot(e, e) > capBound[b].w) continue;
    float s = 1.;
    for (int i = capRange[b].x; i < capRange[b].y; i++) {
      vec3 a = capA[i].xyz, ab = capB[i].xyz - a; float r = capA[i].w, L = capB[i].w;
      vec3 q = p + n * r * .5; float t = clamp(dot(q - a, ab) / max(dot(ab, ab), 1e-6), 0., 1.); vec3 d = a + ab * t - p; float d2 = dot(d, d), l = sqrt(d2), c = dot(n, d) / max(l, 1e-4);
      float k = clamp(c * .9 + .1, 0., 1.) * r * r / max(d2, r * r); k *= mix(1., clamp(L / max(l, .05), .6, 1.7), .7) * mix(.34, 1., clamp(d.y / max(l, 1e-4) * .9 + .25, 0., 1.)); s *= 1. - min(.96, k);
    }
    v *= s;
  }
  return v;
}
#else
float occlusion(vec3 p, vec3 n) { return 1.; }
#endif
`;

const BEAM = /* glsl */`
#ifdef TOOL_SHADOW
uniform vec4 toolShadows[6];
uniform int toolCount;
float toolOcclusion(vec3 p, vec3 n) {
  float vis = 1.;
  for (int i = 0; i < toolCount; ++i) {
    vec3 d = toolShadows[i].xyz - p;
    float r = toolShadows[i].w;
    float inv = inversesqrt(max(dot(d, d), r * r));
    float solid = r * inv;
    vis *= 1. - .76 * solid * solid * max(0., dot(n, d) * inv);
  }
  return vis;
}
#endif
uniform vec4 beamP; uniform vec3 beamD;
vec3 beam(vec3 p, vec3 n) { if (beamP.w < .5) return vec3(0); vec3 d = beamP.xyz - p; float r = length(d); vec3 l = d / max(r, 1e-4); float c = -dot(l, beamD), nl = dot(n, l); if (c < .9 || nl <= 0.) return vec3(0); nl *= smoothstep(.05, .16, r); float a = acos(min(c, 1.)) * 57.2958; return vec3(1., .97, .9) * (nl * (.6 * exp(-a * a / 16.) + .16 * exp(-a * a / 110.)) * (1. - smoothstep(15., 24., a)) / (r * r + .02)); }
`;

/** Vertex stage. Where the point is depends on what is drawn: hall, person or tool. */
export const VS = COMMON + /* glsl */`
uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
centroid out vec3 vP, vN, vE, vR, vRN; centroid out vec2 vUV; centroid out vec4 vC;
in vec3 position; in vec2 uv; in vec4 color;
#ifdef HALL
in vec2 aOct; in vec4 aE; uniform float emax;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; vN = octDecode(aOct); vUV = uv; vE = aE.rgb * aE.rgb * emax; vC = vec4(aE.a * 2., 1., 1., 1.); vR = vP; vRN = vN;
  gl_Position = projectionMatrix * viewMatrix * w;
#ifdef LIFT
  gl_Position.z -= LIFT * gl_Position.w;
#endif
}
#endif
#ifdef PERSON
in vec3 normal; uniform sampler2D tPos, tNrm, tLit; uniform vec3 lo, span; uniform float uvs;
void main() {
  ivec2 id = ivec2(gl_VertexID & 255, gl_VertexID >> 8); vec4 p = texelFetch(tPos, id, 0); vP = p.xyz; vN = texelFetch(tNrm, id, 0).xyz; vE = texelFetch(tLit, id, 0).rgb; vUV = uv * uvs; vC = color * (255. / 127.); vR = lo + position * span; vRN = normal;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}
#endif
#ifdef PROP
in vec3 normal; in float slot; uniform sampler2D tSlot; in vec2 aC;
void main() {
  int s = int(slot + .5); vec4 r0 = texelFetch(tSlot, ivec2(0, s), 0), r1 = texelFetch(tSlot, ivec2(1, s), 0), r2 = texelFetch(tSlot, ivec2(2, s), 0), q = texelFetch(tSlot, ivec2(3, s), 0);
  vec3 c[9]; for (int i = 0; i < 9; i++) c[i] = texelFetch(tSlot, ivec2(4 + i, s), 0).rgb;
  vec4 p = vec4(position, 1.); vP = vec3(dot(r0, p), dot(r1, p), dot(r2, p)); vN = normalize(vec3(dot(r0.xyz, normal), dot(r1.xyz, normal), dot(r2.xyz, normal))); vUV = uv; vR = position; vRN = normal;
  float open = aC.y; vE = shIrr(c, vN) * open * q.w; vC = vec4(aC.x * 2., q.x, open, 1.);
  gl_Position = q.w > 0. ? projectionMatrix * viewMatrix * vec4(vP, 1.) : vec4(2, 2, 2, 1);
}
#endif
`;

export const FS = COMMON + ENV + OCCLUDE + BEAM + /* glsl */`
centroid in vec3 vP, vN, vE, vR, vRN; centroid in vec2 vUV; centroid in vec4 vC; out vec4 o;
uniform vec3 cameraPosition, col, tint2; uniform mat4 viewMatrix;
uniform float rough, metal, clearc, spec, emit, mscale, tscale, tvar, wear, sheen, mstr, nstr, nhk, haze, stitched;
#ifdef BASE
uniform sampler2D tBase;
#endif
#ifdef TILE
uniform sampler2D tTile;
#endif
#ifdef MACRO
uniform sampler2D tMacro;
#endif
#ifdef NH
uniform sampler2D tNH;
#endif
#ifdef TROUGH
uniform sampler2D tTrough;
#endif
#ifdef NOR
uniform sampler2D tNor;
#endif
#ifdef MICRO
uniform sampler2D tMicro;
#endif
#ifdef FLOORMAP
uniform sampler2D tFloor; uniform vec4 floorRect; uniform float floorMax;
#endif
#ifdef MIRROR
uniform sampler2D tMirror; uniform vec2 screen; uniform float mirrorLod;
// Sharp where a thing touches the floor, softer the higher it stands; five samples hide the texels of the blurred copies.
vec3 cubic(vec2 u, float l) {
  vec2 s = vec2(textureSize(tMirror, int(l))), p = u * s - .5, f = fract(p), g = 1. - f; p += .5 - f;
  vec2 w0 = g * g * g / 6., w1 = (4. - 6. * f * f + 3. * f * f * f) / 6., w3 = f * f * f / 6., a = w0 + w1, b = 1. - a, h = (p + w1 / a - 1.) / s, k = (p + w3 / b + 1.) / s;
  return a.y * (a.x * textureLod(tMirror, vec2(h.x, h.y), l).rgb + b.x * textureLod(tMirror, vec2(k.x, h.y), l).rgb) + b.y * (a.x * textureLod(tMirror, vec2(h.x, k.y), l).rgb + b.x * textureLod(tMirror, vec2(k.x, k.y), l).rgb);
}
// A smooth blur: small bright lamps must stay round however soft the floor makes them.
vec3 mirror(vec2 u, float l) { l = max(0., l * mix(.35, 1., smoothstep(0., .5, textureLod(tMirror, u, l).a)) - .3); float k = floor(l); return mix(cubic(u, k), cubic(u, k + 1.), l - k); }
#endif
#ifdef PERSON
uniform vec3 bodySH[9];
#endif
vec4 base(vec2 u) {
#ifdef BASE
  vec4 t = texture(tBase, vec2(u.x, 1. - u.y));
#ifdef BASE_ENC
  t.rgb = toLin(t.rgb);
#endif
  return t;
#else
  return vec4(1);
#endif
}
#define FLIP(u) vec2((u).x, 1. - (u).y)
void main() {
#ifdef THIN
  // Without a graphics card, a triangle far thinner than a pixel gets a wrong depth and sparkles through whatever hides it.
  { float w = gl_FragCoord.w; if (max(abs(dFdx(w)), abs(dFdy(w))) > w * .3) discard; }
#endif
#ifdef SPREAD
  envP = vP;
#endif
  vec3 v = normalize(cameraPosition - vP), n = normalize(vN + 1e-6); if (dot(n, v) < 0.) { vec3 g = cross(dFdx(vP), dFdy(vP)); if (dot(g, v) < 0.) g = -g; if (dot(n, g) < 0.) n = -n; }
  float nv0 = dot(n, v); if (nv0 < .04) n = normalize(n + v * (.04 - nv0)); vec3 n0 = n;
  vec2 u = vUV;
#ifdef TRI
  { vec3 a = abs(normalize(vRN)); u = a.x > a.y && a.x > a.z ? vR.zy : a.y > a.z ? vR.xz : vR.xy; }
#endif
  // The texture's own directions on the surface.
  vec3 px = dFdx(vP), py = dFdy(vP); vec2 ux = dFdx(u), uy = dFdy(u);
#ifdef TRI
  { float j = max(dot(ux, ux), dot(uy, uy)), k = max(dot(px, px), dot(py, py)); if (j > k * 9.) { ux = vec2(dot(px, vec3(1, 0, 0)), dot(px, vec3(0, 1, 0))); uy = vec2(dot(py, vec3(1, 0, 0)), dot(py, vec3(0, 1, 0))); } }
#endif
  float det = ux.x * uy.y - uy.x * ux.y; vec3 T = (px * uy.y - py * ux.y), B = (py * ux.x - px * uy.x); float sg = det < 0. ? -1. : 1.; T = normalize(T * sg - n * dot(T * sg, n) + 1e-9); B = normalize(B * sg - n * dot(B * sg, n) + 1e-9);
  vec3 bc = col; float r = rough, m = metal, sp = spec, sh = sheen, al = 1., fz = 0.; vec2 s = vec2(0), d = vec2(0); vec3 em = vec3(0);
#ifdef BASE
  vec4 b = base(u);
  bc *= b.rgb;
#ifdef DECAL
  al = b.a;
#endif
#ifdef CLOTH
  { float tape = 1. - b.a; if (tape > .02) { r = mix(r, .42, tape); sh *= 1. - tape; sp = mix(sp, .8, tape); fz = tape; } }
#endif
#endif
#ifdef NOR
  { vec3 q = texture(tNor, FLIP(u)).rgb; s += (q.xy * 2. - 1.004) * nstr;
#ifdef SKIN
    r = clamp(q.z, .2, .9);
#else
    bc *= mix(.55, 1., clamp(q.z * 1.02, 0., 1.));
#endif
  }
#endif
#ifdef TROUGH
  r = texture(tTrough, FLIP(u)).r;
#endif
#ifdef TILE
  { vec2 k = u * tscale; vec3 q = texture(tTile, FLIP(k)).rgb;
#ifdef MACRO
    vec3 z = texture(tMacro, FLIP(k / 5.3)).rgb;
#else
    vec3 z = texture(tTile, FLIP(k / 5.3)).rgb;
#endif
    bc *= (1.6 * tvar * q.x + 1. - .8 * tvar) * (1.1 * tvar * z.x + 1. - .55 * tvar); r = clamp(r + .75 * (q.y - .5) + .5 * (z.y - .5), max(.06, r * .62), 1.);
    if (wear > 0.) bc = mix(bc, vec3(.42, .42, .4), clamp((z.z * .9 + q.z * .7) * wear * .55, 0., 1.)); }
#endif
#ifdef NH
  { vec2 k = u * tscale; s += (texture(tNH, FLIP(k)).xy - 128. / 255.) * nhk; }
#endif
  float coat = 0.;
#ifdef GLOVE
  coat = smoothstep(.4, .6, vC.x); bc = mix(vec3(.018, .035, .075), bc, smoothstep(.35, .65, vC.y)) * vC.z; bc = mix(bc, tint2, coat); r = mix(r, .46, coat); sh *= 1. - coat; sp = mix(.3, .5, coat);
#endif
#ifdef MICRO
  { vec3 q = texture(tMicro, FLIP(u * mscale)).rgb; float cv = max(coat, fz), st = mstr * (1. - .72 * cv); d = (q.xy * 2. - 1.004) * st; bc *= mix(1., clamp(q.z * 2., .4, 1.7), .8 * (1. - cv)); }
#endif
  // A cap's seams, each between two rows of stitches, and the rows that quilt the bill. Lines finer than a pixel fade, they do not break up.
  if (stitched > .5) {
    bool bill = vC.y > 1.5; float e = bill ? .0094 * (fract(vC.x * 7.) - .5) : vC.x * .012, w = .35 * max(dot(px, px), dot(py, py)), a = 1e-6, b = 1.6e-7, d = bill ? e : e - .0036;
    if (!bill) bc *= 1. - .45 * sqrt(a / (a + w)) * exp(-e * e / (a + w));
    if (!bill || (vC.x > .14 && vC.x < .98)) bc = mix(bc, tint2, sqrt(b / (b + w)) * exp(-d * d / (b + w)) * (bill ? .42 : .75));
  }
#if defined(HALL) || defined(PROP)
  bc *= vC.x;
#endif
#ifdef BARREL
  // Paired countersinks on the frames beside the splice. Use arc length
  // rather than UV coordinates so the rings survive the panel's UV seams.
  float station = .61 * (fract((vP.x + 23.5) / .61 + .5) - .5);
  float arc = 2.9 * (atan(vP.y - 3.9, vP.z) + .82 + step(0., station) * .013);
  vec2 delta = vec2(abs(station) - .014, mod(arc + .038, .076) - .038);
  float radius = length(delta), width = max(length(px), length(py));
  float visible = (1. - smoothstep(.002, .006, width)) * (1. - smoothstep(1.42, 1.46, abs(vP.x + 14.6)));
  visible *= smoothstep(.35, .37, abs(vP.y - 2.94));
  float bead = visible * (1. - smoothstep(.0004, .0014 + .6 * width, abs(radius - .0052)));
  bc *= 1. - .26 * bead - .05 * visible * (1. - smoothstep(.003, .0052, radius));
  r = mix(r, .54, bead);
  n = normalize(n + bead * vec3(sign(station) * delta.x, delta.y, 0.) * 23.);
#endif
  vec3 nd = n;
  { vec3 k = normalize(n + T * (s.x + d.x) + B * (s.y + d.y)); 
#ifdef SKIN
    nd = normalize(n + T * (s.x * .55) + B * (s.y * .55));
#endif
    float kv = dot(k, v); if (kv < .03) k = normalize(k + v * (.03 - kv)); n = k;
#ifndef SKIN
    nd = k;
#endif
  }
#ifdef SKIN
  bc = mix(bc, lum(bc) * vec3(1.06, 1., .92), .34); r = mix(r, .34, clamp(vC.x, 0., 1.) * .7); r = mix(r, .28, clamp(vC.y, 0., 1.));
  float scalp = clamp((1. - b.a) * 1.275, 0., 1.); sp = .5 * (1. - .85 * scalp); r = mix(r, .8, scalp);   // no shine on the scalp between the hairs
#endif
#ifdef EYE
  if (b.a < .5) discard; bc *= vec3(.72, .70, .68); r = .5; sp = .2; n = nd = n0;
#endif
  // Integrate subpixel changes of direction into GGX slope variance. A
  // narrow specular lobe otherwise sparkles as a tool turns in the hand.
  vec3 nx = dFdx(n0), ny = dFdy(n0);
  float bend = dot(nx, nx) + dot(ny, ny);
  float variance = min(.12, .12 * bend);
  r = sqrt(sqrt(r * r * r * r + variance));
  // Light that reaches this point, turned towards the fine surface normal.
  vec3 E = vE;
#ifdef FLOORMAP
  { vec2 q = (vP.xz - floorRect.xy) / floorRect.zw; vec2 g = min(q, 1. - q); float k = clamp(min(g.x * floorRect.z, g.y * floorRect.w) / 1.5, 0., 1.); if (k > 0.) { vec3 t = texture(tFloor, q).rgb; E = mix(E, t * t * floorMax, k); } }
#endif
#ifdef PERSON
  vec3 e0 = shIrr(bodySH, n0), e1 = shIrr(bodySH, nd); float open = clamp(lum(E) / max(lum(e0), .02), 0., 1.3);
#ifdef SKIN
  // Light travels a little under skin: shadows soften, red a trace more. A face in the shade stays the color of skin.
  { vec3 k = e1 / max(e0, vec3(.02)); E *= mix(k, vec3(1), vec3(.24, .20, .18)); vec3 back = shIrr(bodySH, v) * open; float curvature = sqrt(bend / max(dot(px, px) + dot(py, py), 1e-9));
    // The longer red scattering path matters most around small features.
    float wrap = clamp(.0021 * curvature, .02, .17) * (1. - scalp);
    E = mix(E, back, vec3(.07, .06, .055) + wrap * vec3(1., .45, .25)); }
#else
  E *= e1 / max(e0, vec3(.02));
#endif
#else
  vec3 e0 = shIrr(envSH, n0); float open = clamp(lum(E) / max(lum(e0), .02), 0., 1.25);
#ifdef HALL
  E *= clamp(shIrr(envSH, nd) / max(e0, vec3(.02)), .4, 1.8);
#endif
#endif
  float occ = 1.;
#ifdef SKIN
  occ = vC.w; E *= min(1., .1 + 3. * occ);   // One lip shades the other, and its reflections most.
#endif
#ifdef HALL
  occ = occlusion(vP, n0);
#elif defined(PROP)
  occ = mix(1., occlusion(vP, n0), .76);
#endif
#ifdef TOOL_SHADOW
  occ *= toolOcclusion(vP, n0);
#endif
#if defined(HALL) || defined(PROP) || defined(TOOL_SHADOW)
  E *= mix(vec3(occ), vec3(1), .04);
#endif
  // Monorail lights over the platform (set.py). Rebalance the diffuse
  // fill towards the overhead key, with warm return from the aircraft.
  vec3 rail = vec3(-14.4, 7.108, 4.7) - vP;
  float task = (1. - smoothstep(4., 8., abs(rail.x))) *
               (1. - smoothstep(1.6, 4.8, abs(rail.z))) * smoothstep(.2, 2., rail.y);
  vec3 key = normalize(vec3(rail.x * .35, rail.y, rail.z) + 1e-5);
  E *= 1. + task * (max(dot(nd, key), 0.) * vec3(.57, .6, .66) - vec3(.24, .24, .23));
#ifdef PERSON
#ifdef CLOTH
  // Soft return from the platform keeps folds readable on downward-facing sleeves.
  E += task * open * vec3(.18, .16, .14) * max(0., .35 - nd.y);
#endif
  E += task * open * vec3(.46, .36, .27) * max(0., -nd.z);
#endif
  E += beam(vP, nd);
#ifdef EMIT
  em = bc * emit; bc = vec3(.1);
#endif
  float nv = max(.03, dot(n, v)); vec3 F0 = mix(vec3(.08 * sp), bc, m), R = reflect(-v, n); { float k = dot(R, n0); if (k < .01) R = normalize(R + n0 * (.02 - k)); }
  float so = clamp(pow(nv + open * occ, exp2(-10. * r - 1.)) - 1. + open * occ, 0., 1.); // enclosed places reflect enclosed things
  vec3 L = bc * E * ((1. - m) / PI), q = env(R, r) * so;
#ifdef MIRROR
  vec2 suv = gl_FragCoord.xy / screen; suv += n.xz * vec2(.05, .09); q = mirror(suv, mirrorLod * clamp(r * 3.2, .25, 1.6));
#endif
  // Five strip lamps cast long, narrow highlights. Project the reflection
  // onto their plane and widen the footprints with the material lobe.
#if defined(PROP) || defined(SKIN) || defined(GLOVE)
  if (task > 0. && R.y > .05 && r < .7) {
    float reach = rail.y / R.y;
    vec2 hit = R.xz * reach - rail.xz;
    hit.x -= clamp(round(hit.x * .5), -2., 2.) * 2.;
    vec2 halfSize = vec2(.60, .1), cone = vec2(1., 1. / R.y) * reach * max(.018, r * r);
    vec2 width = halfSize + cone, delta = max(abs(hit) - halfSize, 0.) / cone;
    float area = .06 / (width.x * width.y);
    q += vec3(7., 7.3, 7.7) * (area * task * so * exp(-dot(delta, delta)) * (1. - smoothstep(.4, .7, r)));
  }
#endif
  vec3 specular = clamp(envBrdf(F0, r, nv), 0., 1.);
  L = L * (1. - specular) + q * specular;
#ifdef SKIN
  L += env(R, max(.3, sqrt(sqrt(variance)))) * so * envBrdf(F0, .3, nv) * (.25 * (1. - scalp));
#endif
  if (sh > 0.) L += (bc * 2. + .1) * E * (sh * .11 * pow(1. - nv, 3.)) + mix(vec3(1), bc * 3., .6) * E * (sh * .035);
  if (fz > 0.) L += E * (.10 * fz);
  if (clearc > 0.) {
#ifdef EYE
    vec3 g = n0; vec3 c = env(reflect(-v, g), .02);
#else
    vec3 g = normalize(mix(n0, n, .3)); float cr = clearc < .56 ? .2 : .08;
    vec3 c = env(reflect(-v, g), sqrt(sqrt(cr * cr * cr * cr + variance))) * so;
#endif
#ifdef MIRROR
    c = mirror(gl_FragCoord.xy / screen + g.xz * vec2(.03, .06), mirrorLod * .35);
#endif
    float F = fres(max(.02, dot(g, v)), .04) * clearc; L = L * (1. - F) + c * F;
  }
  if (!(lum(L) >= 0. && lum(L) < 1e4)) L = E * bc / PI; if (!(lum(L) >= 0.)) L = vec3(0);
#ifdef SKIN
  { float l = max(lum(L), 1e-5); L = l * pow(max(L, 1e-6) / l, vec3(mix(.88, 1., smoothstep(.06, .17, l)))); }   // the display curve makes dark skin too red
#endif
  float dist = length(cameraPosition - vP);
#ifdef HALL
  // Falloff across the hall, leaving the subject against a cooler, quieter background.
  float farField = smoothstep(3., 16., dist);
  L = mix(L, (L * .82 + .18 * lum(L)) * vec3(.56, .64, .70), farField);
#endif
  L += em; float f = exp(-haze * dist); L = L * f + vec3(.40, .43, .455) * (1. - f);
#ifdef DECAL
  o = vec4(L * al, al);
#else
  o = vec4(min(L, vec3(60)), clamp(vP.y * .22, 0., 1.));
#ifdef SQUASH
  o.rgb /= 1. + lum(o.rgb) * .25;
#endif
#endif
}
`;

/** Spectacle lenses and flashlight glass: a reflection over what is behind. */
export const FS_GLASS = COMMON + ENV + /* glsl */`
centroid in vec3 vP, vN, vE, vR, vRN; centroid in vec2 vUV; centroid in vec4 vC; out vec4 o; uniform vec3 cameraPosition;
#ifdef EYE
uniform sampler2D tBase;
#endif
void main() {
#ifdef SPREAD
  envP = vP;
#endif
  vec3 v = normalize(cameraPosition - vP), n = normalize(vN); if (dot(n, v) < 0.) n = -n;
#ifdef EYE
  if (texture(tBase, vec2(vUV.x, 1. - vUV.y)).a >= .5) discard;
#endif
  float c = max(.05, dot(n, v));
#ifdef PERSON
#ifdef EYE
  float F = fres(c, .025);
#else
  // Light that got caught in a lens comes out at its cut edge. The soft bridge on the nose is milky.
  if (vC.x < .5) { bool edge = vC.x < .2; float a = edge ? .45 * clamp(.002 / max(length(dFdx(vP)), length(dFdy(vP))), 0., 1.) : .58; vec3 b = edge ? vec3(.59, .63, .65) : vec3(.22, .25, .26); o = vec4((b * vE * (edge ? .5 : .32) + min(env(reflect(-v, n), edge ? .35 : .5), vec3(4)) * fres(c, .045)) * a, a); return; }
  float F = fres(c, .045);
#endif
#else
  float F = fres(c, .045);
#endif
  o = vec4(min(env(reflect(-v, n), .02), vec3(12)) * F, 1. - (1. - F) * .992); }
`;

/** Monitors: they glow with the app's own screen. */
export const FS_LIVE = COMMON + ENV + /* glsl */`
centroid in vec3 vP, vN, vE, vR, vRN; centroid in vec2 vUV; centroid in vec4 vC; out vec4 o; uniform vec3 cameraPosition; uniform sampler2D tBase; uniform float haze;
void main() {
#ifdef SPREAD
  envP = vP;
#endif
  vec3 v = normalize(cameraPosition - vP), n = normalize(vN); float nv = max(0., dot(n, v)); vec3 c = texture(tBase, vUV).rgb * (.62 * (.55 + .45 * nv)); float F = fres(max(.02, nv), .04); c = c * (1. - F) + min(env(reflect(-v, n), .05), vec3(6)) * F; o = vec4(c, 1.);
#ifdef SQUASH
  o.rgb /= 1. + lum(o.rgb) * .25;
#endif
}
`;
