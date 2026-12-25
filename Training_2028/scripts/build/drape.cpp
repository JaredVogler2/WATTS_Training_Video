// Drape one garment over one worker's whole performance (small-step XPBD).
//   drape <garment.bin> <body.bin> <motion.f32> <bones> <frames> <fps> <out.f32> [settle seconds [<under.bin> <under.f32>]..]
// Each last pair is a garment worn beneath this one, already draped: a vest rides over shirt and trousers.
// FROM and TO in the environment drape only those frames, in place, in a file as long as the whole take.
//
// The cloth is work twill: it hardly stretches, has the bending stiffness measured for such fabric, and is
// flat at rest. Its weight hangs from the shoulders and the waist, not from the skeleton. What keeps clothes
// quiet on a person is modelled too: the drag of the lining and the air (against the skin it is carried by),
// the viscous and the dry friction between its yarns, and contact that lets cloth rest where it is squeezed.
// A leash keeps every point within reach of where the skeleton would carry it, so a nine-minute take cannot
// tangle. Output: per frame, each point's offset from plain skinning, in the bind pose, which the browser
// adds before skinning.
#include <cstdio>
#include <cstdlib>
#include <cmath>
#include <vector>
#include <cstring>
#include <algorithm>
#include <cstdint>
#include <chrono>
#include <fcntl.h>
#include <unistd.h>
#include <sys/mman.h>
#include <sys/stat.h>
struct V { float x, y, z; };
static inline V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static inline V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static inline V operator*(V a, float s) { return {a.x * s, a.y * s, a.z * s}; }
static inline void operator+=(V& a, V b) { a.x += b.x; a.y += b.y; a.z += b.z; }
static inline void operator-=(V& a, V b) { a.x -= b.x; a.y -= b.y; a.z -= b.z; }
static inline float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static inline float len(V a) { return std::sqrt(dot(a, a)); }
struct M { float m[12]; };
static const int NW = 6, NN = 10;      // bones per point, neighbours that make a surface
struct Skin { std::vector<int> i; std::vector<float> w; };
template <class T> std::vector<T> rd(FILE* f, size_t n) { std::vector<T> v(n); if (fread(v.data(), sizeof(T), n, f) != n) { fprintf(stderr, "short read\n"); exit(1); } return v; }

static void blend(const M* B, const int* i, const float* w, M& o) {
  std::memset(&o, 0, sizeof o);
  for (int k = 0; k < NW; k++) if (w[k] > 0) for (int c = 0; c < 12; c++) o.m[c] += B[i[k]].m[c] * w[k];
}
static inline V app(const M& a, V p) { return {a.m[0] * p.x + a.m[1] * p.y + a.m[2] * p.z + a.m[3], a.m[4] * p.x + a.m[5] * p.y + a.m[6] * p.z + a.m[7], a.m[8] * p.x + a.m[9] * p.y + a.m[10] * p.z + a.m[11]}; }
static inline V rot(const M& a, V p) { return {a.m[0] * p.x + a.m[1] * p.y + a.m[2] * p.z, a.m[4] * p.x + a.m[5] * p.y + a.m[6] * p.z, a.m[8] * p.x + a.m[9] * p.y + a.m[10] * p.z}; }
static inline V irot(const M& a, V d) { // solve A y = d
  V c0{a.m[0], a.m[4], a.m[8]}, c1{a.m[1], a.m[5], a.m[9]}, c2{a.m[2], a.m[6], a.m[10]};
  V x = cross(c1, c2); float det = dot(c0, x); if (std::fabs(det) < 1e-6f) det = 1e-6f;
  return {dot(d, x) / det, dot(d, cross(c2, c0)) / det, dot(d, cross(c0, c1)) / det};
}
struct Bend { int v[4]; float K[4]; float c; };
struct Edge { int a, b; float l; };
// A smooth surface through nearby points: their planes, blended by closeness. Moving along it there is no
// step from one plane to the next, and in a crease (elbow, crotch) opposite sides cancel instead of
// throwing the cloth to and fro.
struct Near { int c = 0; float r2 = 0; int j[NN]; };

struct Cloud {                       // points that move from frame to frame: skin, or the garment beneath
  int m = 0; std::vector<V> f[4], n0, n1, y, yp, nn;   // positions at the frames -1, 0, 1, 2; normals at 0 and 1; now and one step ago
  std::vector<int> head, next; float cell = 0.028f; static const int HS = 1 << 15;
  static uint32_t key(int i, int j, int k) { return ((uint32_t)i * 73856093u ^ (uint32_t)j * 19349663u ^ (uint32_t)k * 83492791u) & (HS - 1); }
  void size(int c) { m = c; for (auto& q : f) q.assign(m, V{0, 0, 0}); n0 = n1 = y = yp = nn = f[0]; head.assign(HS, -1); next.assign(m, -1); }
  void at(const float* b, float u) { y.swap(yp); const V *p = f[0].data(), *q = f[1].data(), *r = f[2].data(), *s = f[3].data(); V* o = y.data();
    for (int i = 0; i < m; i++) o[i] = p[i] * b[0] + q[i] * b[1] + r[i] * b[2] + s[i] * b[3];
    for (int i = 0; i < m; i++) nn[i] = n0[i] * (1 - u) + n1[i] * u; }
  void hash() { std::fill(head.begin(), head.end(), -1); for (int i = 0; i < m; i++) { uint32_t h = key((int)std::floor(y[i].x / cell), (int)std::floor(y[i].y / cell), (int)std::floor(y[i].z / cell)); next[i] = head[h]; head[h] = i; } }
  template <class F> void near(V q, Near& o, F use, int far = 1) const {
    o.c = 0; float best[NN]; const float R2 = cell * cell * far * far; int cx = (int)std::floor(q.x / cell), cy = (int)std::floor(q.y / cell), cz = (int)std::floor(q.z / cell);
    for (int a = -far; a <= far; a++) for (int b = -far; b <= far; b++) for (int c = -far; c <= far; c++) for (int j = head[key(cx + a, cy + b, cz + c)]; j >= 0; j = next[j]) {
      V d = q - y[j]; float r = dot(d, d); if (r >= R2 || (o.c == NN && r >= best[NN - 1]) || !use(j)) continue;
      bool twice = false; for (int k = 0; k < o.c; k++) twice |= o.j[k] == j; if (twice) continue;      // two cells may share a slot
      int k = o.c < NN ? o.c++ : NN - 1; while (k > 0 && best[k - 1] > r) { best[k] = best[k - 1]; o.j[k] = o.j[k - 1]; k--; } best[k] = r; o.j[k] = j;
    }
    o.r2 = o.c == NN ? std::max(best[NN - 1], 1.0e-4f) : R2;
  }
  // Height over the surface, its outward direction (shorter than 1 in a crease) and how far it moved in this step.
  bool height(V q, const Near& o, const float* thick, float& h, V& n, V& mv) const {
    float W = 0; h = 0; n = mv = V{0, 0, 0};
    for (int k = 0; k < o.c; k++) { int j = o.j[k]; V d = q - y[j]; float w = 1 - dot(d, d) / o.r2; if (w <= 0) continue; w *= w; W += w; h += w * (dot(d, nn[j]) - (thick ? thick[j] : 0)); n += nn[j] * w; mv += (y[j] - yp[j]) * w; }
    if (W < 1e-5f) return false; W = 1 / W; h *= W; n = n * W; mv = mv * W; return true;
  }
};

int main(int argc, char** argv) {
  if (argc < 8) return 2;
  FILE* f = fopen(argv[1], "rb"); int hdr[4]; if (!f || fread(hdr, 4, 4, f) != 4) return 3;
  int n = hdr[0], nt = hdr[1];
  auto X0 = rd<V>(f, n); auto T = rd<int>(f, nt * 3); Skin gs; gs.i = rd<int>(f, n * NW); gs.w = rd<float>(f, n * NW);
  auto leash = rd<float>(f, n), pin = rd<float>(f, n), thick = rd<float>(f, n); auto part = rd<int>(f, n); auto P = rd<float>(f, 8);
  auto stiff = rd<float>(f, n); struct Sym { float xx, yy, zz, xy, xz, yz; }; auto spare = rd<Sym>(f, n); auto begin = rd<V>(f, n); fclose(f);
  auto env = [](const char* k, float d) { const char* e = getenv(k); return e ? (float)atof(e) : d; };
  const float bendB = env("BEND", P[0]), density = P[1], fric = env("FRIC", P[2]), drag = env("DRAG", P[3]), squash = env("SQUASH", P[4]), slack = P[5], visc = env("VISC", P[6]), dry = env("DRY", P[7]), spareK = env("SPARE", 1.f), turn = env("TURN", 0.3f);
  f = fopen(argv[2], "rb"); int bh[2]; if (!f || fread(bh, 4, 2, f) != 2) return 3; int m = bh[0];
  auto Y0 = rd<V>(f, m); auto N0 = rd<V>(f, m); Skin bs; bs.i = rd<int>(f, m * NW); bs.w = rd<float>(f, m * NW); auto bpart = rd<int>(f, m); auto bthick = rd<float>(f, m); fclose(f);
  int nb = atoi(argv[4]), F = atoi(argv[5]); float fps = atof(argv[6]); float settle = argc > 8 ? atof(argv[8]) : 2.5f;
  f = fopen(argv[3], "rb"); auto Mo = rd<M>(f, (size_t)nb * F); fclose(f);
  const int from = (int)env("FROM", 0), to = std::min(F, (int)env("TO", F));

  // What is worn underneath: every point of it, where its own drape put it.
  int un = 0; std::vector<V> U0; std::vector<int> UT; Skin us; const float over = 0.0045f;
  std::vector<int> ufrom; std::vector<const V*> UOs;
  for (int g = 9; g + 1 < argc; g += 2) {
    f = fopen(argv[g], "rb"); int uh[4]; if (!f || fread(uh, 4, 4, f) != 4) return 3; int c = uh[0];
    auto a = rd<V>(f, c); auto t = rd<int>(f, uh[1] * 3); auto si = rd<int>(f, c * NW); auto sw = rd<float>(f, c * NW); fclose(f);
    for (int& q : t) q += un;
    U0.insert(U0.end(), a.begin(), a.end()); UT.insert(UT.end(), t.begin(), t.end()); us.i.insert(us.i.end(), si.begin(), si.end()); us.w.insert(us.w.end(), sw.begin(), sw.end());
    int fd = open(argv[g + 1], O_RDONLY); struct stat st; size_t bytes = (size_t)c * F * 12; if (fd < 0 || fstat(fd, &st) || (size_t)st.st_size != bytes) { fprintf(stderr, "%s: not %d frames\n", argv[g + 1], F); return 3; }
    void* q = mmap(nullptr, bytes, PROT_READ, MAP_SHARED, fd, 0); close(fd); if (q == MAP_FAILED) return 3; UOs.push_back((const V*)q); ufrom.push_back(un); un += c;
  }
  ufrom.push_back(un);

  // Constraints
  std::vector<float> mass(n, 0.f);
  for (int t = 0; t < nt; t++) { V a = X0[T[3 * t]], b = X0[T[3 * t + 1]], c = X0[T[3 * t + 2]]; float A = 0.5f * len(cross(b - a, c - a)); for (int k = 0; k < 3; k++) mass[T[3 * t + k]] += A * density * (0.5f + 0.5f * std::min(3.f, stiff[T[3 * t + k]])) / 3; }
  std::vector<float> wi(n); for (int i = 0; i < n; i++) wi[i] = pin[i] >= 1 ? 0 : 1 / std::max(mass[i], 1e-7f);
  const int S = (int)env("STEPS", 60); const float dt = 1.f / fps / S, dt2 = dt * dt;
  struct He { int a, b, t, o; }; std::vector<He> he;
  for (int t = 0; t < nt; t++) for (int k = 0; k < 3; k++) { int a = T[3 * t + k], b = T[3 * t + (k + 1) % 3], o = T[3 * t + (k + 2) % 3]; he.push_back({std::min(a, b), std::max(a, b), t, o}); }
  std::sort(he.begin(), he.end(), [](const He& p, const He& q) { return p.a != q.a ? p.a < q.a : p.b < q.b; });
  std::vector<Edge> E; std::vector<Bend> Q;
  for (size_t i = 0; i < he.size();) {
    size_t j = i; while (j < he.size() && he[j].a == he[i].a && he[j].b == he[i].b) j++;
    { // Cloth is cut longer and wider than the limb it covers: `spare` gives the extra share in every direction.
      int a = he[i].a, b = he[i].b; V d = X0[b] - X0[a]; float l = len(d); d = d * (1 / l); auto more = [&](const Sym& q) { return d.x * d.x * q.xx + d.y * d.y * q.yy + d.z * d.z * q.zz + 2 * (d.x * d.y * q.xy + d.x * d.z * q.xz + d.y * d.z * q.yz); };
      E.push_back({a, b, l * (slack + spareK * 0.5f * (more(spare[a]) + more(spare[b])))}); }
    if (j - i == 2) {
      // Isometric bending: E = B/2 · 3/A · |Σ K x|². It is quadratic, so one step of it has a constant gain.
      int a = he[i].a, b = he[i].b, c = he[i].o, d = he[i + 1].o; V x0 = X0[a], x1 = X0[b], x2 = X0[c], x3 = X0[d];
      V e0 = x1 - x0, e1 = x2 - x0, e2 = x3 - x0, e3 = x2 - x1, e4 = x3 - x1;
      auto cot = [](V p, V q) { return std::min(6.f, std::max(-6.f, dot(p, q) / std::max(1e-9f, len(cross(p, q))))); };
      float c01 = cot(e0, e1), c02 = cot(e0, e2), c03 = cot(e0 * -1, e3), c04 = cot(e0 * -1, e4);
      float A = 0.5f * (len(cross(e0, e1)) + len(cross(e0, e2))), s = 3.f / A;
      Bend B{{a, b, c, d}, {c03 + c04, c01 + c02, -c01 - c03, -c02 - c04}, 0}; float w = 0, k = 0; for (int q = 0; q < 4; q++) { w += wi[B.v[q]] * B.K[q] * B.K[q]; k += stiff[B.v[q]] * 0.25f; }
      B.c = s / (s * w + 1 / (bendB * k * dt2)); if (w > 0) Q.push_back(B);
    }
    i = j;
  }
  // Shuffle the solve order so Gauss-Seidel has no preferred direction.
  uint32_t s = 12345; auto rnd = [&]() { s ^= s << 13; s ^= s >> 17; s ^= s << 5; return s; };
  for (size_t i = E.size() - 1; i > 0; i--) std::swap(E[i], E[rnd() % (i + 1)]);
  for (size_t i = Q.size() - 1; i > 0; i--) std::swap(Q[i], Q[rnd() % (i + 1)]);

  std::vector<V> x(n), v(n, V{0, 0, 0}), p(n), sf[4], sT(n), sP(n), vs(n), cn(n), cv(n); std::vector<M> A(n), A2(n); std::vector<int> hold(n);
  for (auto& q : sf) q.resize(n);
  Cloud body, under; body.size(m); if (un) under.size(un);
  auto clampF = [&](int fr) { return std::min(std::max(fr, from), to - 1); };
  // Load frame fr into the newest slot; the others move down.
  auto pose = [&](int fr) {
    fr = clampF(fr); const M* B = &Mo[(size_t)fr * nb]; M a; for (int k = 0; k < 3; k++) { sf[k].swap(sf[k + 1]); body.f[k].swap(body.f[k + 1]); if (un) under.f[k].swap(under.f[k + 1]); }
    for (int i = 0; i < n; i++) { blend(B, &gs.i[i * NW], &gs.w[i * NW], a); sf[3][i] = app(a, X0[i]); }
    for (int i = 0; i < m; i++) { blend(B, &bs.i[i * NW], &bs.w[i * NW], a); body.f[3][i] = app(a, Y0[i]); }
    if (un) for (size_t g = 0; g < UOs.size(); g++) for (int c = ufrom[g + 1] - ufrom[g], i = ufrom[g]; i < ufrom[g + 1]; i++) { blend(B, &us.i[i * NW], &us.w[i * NW], a); under.f[3][i] = app(a, U0[i] + UOs[g][(size_t)fr * c + i - ufrom[g]]); }
  };
  auto normals = [&](const std::vector<V>& q, std::vector<V>& K) { std::fill(K.begin(), K.end(), V{0, 0, 0}); for (size_t t = 0; t < UT.size(); t += 3) { V c = cross(q[UT[t + 1]] - q[UT[t]], q[UT[t + 2]] - q[UT[t]]); for (int k = 0; k < 3; k++) K[UT[t + k]] += c; } for (auto& k : K) k = k * (1 / std::max(1e-12f, len(k))); };
  auto aim = [&](int fr) {     // normals and matrices of the frame that is being walked to
    fr = clampF(fr); const M* B = &Mo[(size_t)fr * nb]; M a; body.n0.swap(body.n1);
    for (int i = 0; i < m; i++) { blend(B, &bs.i[i * NW], &bs.w[i * NW], a); V q = rot(a, N0[i]); body.n1[i] = q * (1 / std::max(1e-6f, len(q))); }
    for (int i = 0; i < n; i++) blend(B, &gs.i[i * NW], &gs.w[i * NW], A[i]);
    if (un) { under.n0.swap(under.n1); normals(under.f[2], under.n1); }
  };
  std::vector<Near> own(n), far(n), oth(n), und(un ? n : 0);
  const float kc = 1 - std::exp(-dt / env("CONTACT", 0.004f)), kl = 1 - std::exp(-dt / 0.012f), kd = std::exp(-drag * dt), ki = 1 - std::exp(-visc * dt * 2), kq = squash;
  const int look = std::max(1, S / (int)env("LOOK", 3));
  double tm[6] = {0}; auto now = [] { return std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count(); }; double t0 = now(); auto lap = [&](int k) { double t = now(); tm[k] += t - t0; t0 = t; };
  int ofd = open(argv[7], O_RDWR | O_CREAT, 0644); if (ofd < 0 || ftruncate(ofd, (off_t)n * F * 12)) return 4; FILE* out = fdopen(ofd, "r+b"); fseeko(out, (off_t)from * n * 12, SEEK_SET); std::vector<V> off(n);
  // A film frame shows what happened around it: the last output is a short, symmetric average over neighbouring frames.
  std::vector<std::vector<V>> ring(5, std::vector<V>(n)); int have = 0; const float tap = env("TAP", 1.f); static const float G[3] = {6 / 16.f, 4 / 16.f, 1 / 16.f};
  // The average may cut a corner: a thigh that comes up fast would look out through the vest. What lies over other clothes stays over them.
  Cloud lay; if (un) lay.size(un); const float keep = 0.003f;
  auto flush = [&](int c, int last) {
    std::vector<V>& o = off; for (int i = 0; i < n; i++) { V q{0, 0, 0}; for (int k = -2; k <= 2; k++) { int j = std::min(std::max(c + k, 0), last); q += ring[j % 5][i] * G[std::abs(k)]; } o[i] = ring[c % 5][i] * (1 - tap) + q * tap; }
    if (un) {
      const int slot = 2 - (last - c); const M* B = &Mo[(size_t)clampF(from + c) * nb]; lay.y = lay.yp = under.f[slot]; normals(lay.y, lay.nn); lay.hash(); Near near; M a;
      for (int i = 0; i < n; i++) {
        if (wi[i] == 0) continue; blend(B, &gs.i[i * NW], &gs.w[i * NW], a); V q = sf[slot][i] + rot(a, o[i]), to{0, 0, 0}, nn, mv; float h;
        for (int k = 0; k < 2; k++) { lay.near(q + to, near, [](int) { return true; }); if (!near.c || !lay.height(q + to, near, nullptr, h, nn, mv) || h >= keep) break; to += nn * (keep - h); }
        if (dot(to, to) > 0) o[i] += irot(a, to);
      }
    }
    fwrite(o.data(), 12, n, out);
  };
  const int pre = (int)(settle * fps); double worst = 0, strain = 0; long ns = 0;
  for (int k = 0; k < 4; k++) pose(from); aim(from); aim(from); x = sf[1]; sP = x; for (int i = 0; i < n; i++) x[i] += rot(A[i], begin[i]); body.y = body.f[1]; if (un) under.y = under.f[1];
  for (int fr = from - pre; fr < to; fr++) {
    // Walk from frame fr - 1 to frame fr.
    t0 = now(); pose(fr + 1); aim(fr); lap(0);
    for (int sub = 0; sub < S; sub++) {
      const float u = (sub + 1.f) / S, u2 = u * u, u3 = u2 * u; const float b[4] = {-.5f * u3 + u2 - .5f * u, 1.5f * u3 - 2.5f * u2 + 1, -1.5f * u3 + 2 * u2 + .5f * u, .5f * u3 - .5f * u2};
      body.at(b, u); if (un) under.at(b, u);
      { const V *a = sf[0].data(), *c = sf[1].data(), *d = sf[2].data(), *e = sf[3].data(); for (int i = 0; i < n; i++) { sT[i] = a[i] * b[0] + c[i] * b[1] + d[i] * b[2] + e[i] * b[3]; vs[i] = (sT[i] - sP[i]) * (1 / dt); } sP.swap(sT); /* sP now holds the present target */ }
      lap(1);
      if (sub % look == 0) {
        body.hash(); if (un) under.hash();
        for (int i = 0; i < n; i++) { if (wi[i] == 0) continue; int pt = part[i];
          auto mine = [&](int j) { int bp = bpart[j] > 4 ? bpart[j] - 4 : bpart[j]; return bp == pt || pt < 0; };
          body.near(x[i], own[i], mine);
          // Nothing near: it hangs free, or it was pressed deep into the limb. Then bring it back out.
          if (!own[i].c) { if (sub == 0) { float h; V a, b; Near& o = far[i]; body.near(x[i], o, mine, 2); if (o.c && !(body.height(x[i], o, bthick.data(), h, a, b) && h < 0)) o.c = 0; } own[i] = far[i]; } else far[i].c = 0;
          // A hand presses cloth against the body; it never lifts it from behind (a hem does not hook over a hand).
          V no{0, 0, 0}; for (int k = 0; k < own[i].c; k++) no += body.nn[own[i].j[k]]; no = no * (1 / std::max(1e-6f, len(no))); bool any = own[i].c > 0;
          if (pt >= 0) body.near(x[i], oth[i], [&](int j) { int bp = bpart[j] > 4 ? bpart[j] - 4 : bpart[j]; if (bp == pt) return false; return bpart[j] <= 4 || (any && dot(body.nn[j], no) < -0.25f); });
          if (un) under.near(x[i], und[i], [](int) { return true; });
        }
      }
      lap(2);
      for (int i = 0; i < n; i++) {
        p[i] = x[i]; if (wi[i] == 0) { x[i] = sP[i]; continue; }
        V r = (v[i] - vs[i]) * kd; float l = len(r); r = r * std::max(0.f, 1 - dry * dt / std::max(l, 1e-9f));
        v[i] = vs[i] + r; v[i].y -= 9.81f * dt; x[i] += v[i] * dt;
      }
      for (auto& e : E) {
        float w = wi[e.a] + wi[e.b]; if (w == 0) continue; V d = x[e.a] - x[e.b]; float l = len(d); if (l < 1e-8f) continue;
        float C = l - e.l; float lam = -C / w * (C < 0 ? kq : 1.f) / l; x[e.a] += d * (lam * wi[e.a]); x[e.b] -= d * (lam * wi[e.b]);
      }
      for (auto& b : Q) {
        V g = x[b.v[0]] * b.K[0] + x[b.v[1]] * b.K[1] + x[b.v[2]] * b.K[2] + x[b.v[3]] * b.K[3]; g = g * b.c;
        for (int k = 0; k < 4; k++) x[b.v[k]] -= g * (wi[b.v[k]] * b.K[k]);
      }
      lap(3);
      // A fold may stand up but not topple over: no edge turns further than this from where the limb would carry it,
      // so the cloth never passes through itself.
      if (sub % 3 == 0) for (auto& e : E) {
        float w = wi[e.a] + wi[e.b]; if (w == 0) continue; V u = sP[e.a] - sP[e.b]; float l2 = dot(u, u); if (l2 < 0.09f * e.l * e.l) continue; float il = 1 / std::sqrt(l2), c = dot(x[e.a] - x[e.b], u) * il - turn * e.l; if (c >= 0) continue;
        float lam = -c * 0.5f / w * il; x[e.a] += u * (lam * wi[e.a]); x[e.b] -= u * (lam * wi[e.b]);
      }
      for (int i = 0; i < n; i++) {
        hold[i] = 0; if (wi[i] == 0) continue;
        V d = x[i] - sP[i]; float l = len(d), L = leash[i];
        if (l > L * 0.7f) { float t = L * 0.7f + L * 0.3f * (1 - std::exp(-(l - L * 0.7f) / (L * 0.3f))); x[i] += d * ((t / l - 1) * kl); }
        V push{0, 0, 0}, N{0, 0, 0}, mv{0, 0, 0}; float force = 0; int c = 0; float h; V nn, mm;
        auto touch = [&](const Cloud& cl, const Near& o, const float* th, float t, float deep, float give) {
          if (!o.c || !cl.height(x[i], o, th, h, nn, mm)) { h = 1; return; } float pen = t - h; if (pen <= 0 || pen > deep) return; pen *= give;
          push += nn * (pen * kc); force += pen * kc; N += nn; mv += mm; c++;
        };
        h = 1; touch(body, own[i], bthick.data(), thick[i], 0.07f, 1);
        // Where arm and chest meet, each keeps its own cloth: the other presses it on, never in. A hand may press a little deeper, as flesh gives.
        if (part[i] >= 0 && oth[i].c) { float give = std::min(1.f, std::max(0.f, (h + (bpart[oth[i].j[0]] > 4 ? 0.010f : 0.001f)) / 0.004f)); if (give > 0) touch(body, oth[i], bthick.data(), thick[i], 0.03f, give); }
        if (un) touch(under, und[i], nullptr, over, 0.045f, 1);
        if (!c) continue;
        x[i] += push; mv = mv * (1.f / c); float nl = len(N); hold[i] = nl < 0.45f ? 2 : 1; cn[i] = nl < 1e-4f ? V{0, 0, 0} : N * (1 / nl); cv[i] = mv * (1 / dt);
        V rel = (x[i] - p[i]) - mv, tan = rel - cn[i] * dot(rel, cn[i]); float tl = len(tan); if (tl > 1e-9f) x[i] -= tan * std::min(1.f, fric * force / tl);
      }
      for (int i = 0; i < n; i++) if (wi[i] != 0) {
        v[i] = (x[i] - p[i]) * (1 / dt); if (!hold[i]) continue;
        // Contact does not bounce. Cloth squeezed from two sides stays with them.
        V r = v[i] - cv[i]; if (hold[i] == 2) r = r * 0.5f; else r -= cn[i] * dot(r, cn[i]); v[i] = cv[i] + r;
      }
      lap(4);
      if (sub % 2 == 0) for (auto& e : E) { if (wi[e.a] == 0 || wi[e.b] == 0) continue; V d = ((v[e.b] - vs[e.b]) - (v[e.a] - vs[e.a])) * (ki * 0.5f); v[e.a] += d; v[e.b] -= d; }
      lap(5);
    }
    if (fr >= from) {
      std::vector<V>& o = ring[have % 5]; const auto& s1 = sf[1 + 1]; for (int i = 0; i < n; i++) { o[i] = irot(A[i], x[i] - s1[i]); worst = std::max(worst, (double)len(o[i])); }
      if (have >= 2) flush(have - 2, have); have++;
      if (fr % 240 == 0) for (auto& e : E) { strain += std::max(0.f, len(x[e.a] - x[e.b]) / e.l - 1); ns++; }
    }
    if (fr >= from && (fr - from) % 1200 == 0) { fprintf(stderr, "%s frame %d/%d\n", argv[7], fr, to); }
  }
  for (int c = std::max(0, have - 2); c < have; c++) flush(c, have - 1);
  fclose(out); { double N = to - from + pre; fprintf(stderr, "done %s worst offset %.3f mean stretch %.2f%%; ms a frame: pose %.0f surface %.0f search %.0f cloth %.0f contact %.0f friction %.0f\n", argv[7], worst, 100 * strain / std::max(1l, ns), tm[0] / N * 1e3, tm[1] / N * 1e3, tm[2] / N * 1e3, tm[3] / N * 1e3, tm[4] / N * 1e3, tm[5] / N * 1e3); }
}
