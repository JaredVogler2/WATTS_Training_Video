// Drape one garment over one worker's whole performance (small-step XPBD).
//   drape <garment.bin> <body.bin> <motion.f32> <bones> <frames> <fps> <out.f32> [settle seconds [<under.bin> <under.f32>]..]
// Each last pair is a garment worn beneath this one, already draped: a vest rides over shirt and trousers.
// The cloth is woven: it hardly stretches, folds easily, is flat at rest, and slides on the body with
// friction. A leash keeps every point within reach of where the skeleton would carry it, so a
// nine-minute take cannot tangle. Output: per frame, each point's offset from plain skinning, in the
// bind pose, which the browser adds before skinning.
#include <cstdio>
#include <cstdlib>
#include <cmath>
#include <vector>
#include <cstring>
#include <algorithm>
#include <cstdint>
struct V { float x, y, z; };
static inline V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static inline V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static inline V operator*(V a, float s) { return {a.x * s, a.y * s, a.z * s}; }
static inline float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static inline float len(V a) { return std::sqrt(dot(a, a)); }
static inline V lerp(V a, V b, float t) { return a + (b - a) * t; }
struct M { float m[12]; };
static const int NW = 6;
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
struct Bend { int v[4]; float K[4]; float s; float alpha; };
struct Edge { int a, b; float l; float alpha; };

int main(int argc, char** argv) {
  if (argc < 8) return 2;
  FILE* f = fopen(argv[1], "rb"); int hdr[4]; if (!f || fread(hdr, 4, 4, f) != 4) return 3;
  int n = hdr[0], nt = hdr[1];
  auto X0 = rd<V>(f, n); auto T = rd<int>(f, nt * 3); Skin gs; gs.i = rd<int>(f, n * NW); gs.w = rd<float>(f, n * NW);
  auto leash = rd<float>(f, n), pin = rd<float>(f, n), thick = rd<float>(f, n); auto part = rd<int>(f, n); auto P = rd<float>(f, 8); fclose(f);
  const float bendK = P[0], density = P[1], fric = P[2], damp = P[3], stretchC = P[4], slack = P[5];
  f = fopen(argv[2], "rb"); int bh[2]; if (!f || fread(bh, 4, 2, f) != 2) return 3; int m = bh[0];
  auto Y0 = rd<V>(f, m); auto N0 = rd<V>(f, m); Skin bs; bs.i = rd<int>(f, m * NW); bs.w = rd<float>(f, m * NW); auto bpart = rd<int>(f, m); auto bthick = rd<float>(f, m); fclose(f);
  int nb = atoi(argv[4]), F = atoi(argv[5]); float fps = atof(argv[6]); float settle = argc > 8 ? atof(argv[8]) : 2.5f;
  f = fopen(argv[3], "rb"); auto Mo = rd<M>(f, (size_t)nb * F); fclose(f);

  // What is worn underneath: every point of it, where its own drape put it.
  int un = 0; std::vector<V> U0; std::vector<int> UT; Skin us; std::vector<V> u0, u1, k0, k1; const float over = 0.0045f;
  std::vector<int> ufrom; std::vector<std::vector<V>> UOs;
  for (int g = 9; g + 1 < argc; g += 2) {
    f = fopen(argv[g], "rb"); int uh[4]; if (!f || fread(uh, 4, 4, f) != 4) return 3; int c = uh[0];
    auto a = rd<V>(f, c); auto t = rd<int>(f, uh[1] * 3); auto si = rd<int>(f, c * NW); auto sw = rd<float>(f, c * NW); fclose(f);
    for (int& q : t) q += un;
    U0.insert(U0.end(), a.begin(), a.end()); UT.insert(UT.end(), t.begin(), t.end()); us.i.insert(us.i.end(), si.begin(), si.end()); us.w.insert(us.w.end(), sw.begin(), sw.end());
    f = fopen(argv[g + 1], "rb"); if (!f) return 3; UOs.push_back(rd<V>(f, (size_t)c * F)); fclose(f); ufrom.push_back(un); un += c;
  }
  ufrom.push_back(un); u1.resize(un); k1.resize(un);
  auto beneath = [&](int fr, std::vector<V>& Q, std::vector<V>& K) {
    const M* B = &Mo[(size_t)fr * nb]; M a; std::fill(K.begin(), K.end(), V{0, 0, 0});
    for (size_t g = 0; g < UOs.size(); g++) for (int c = ufrom[g + 1] - ufrom[g], i = ufrom[g]; i < ufrom[g + 1]; i++) { blend(B, &us.i[i * NW], &us.w[i * NW], a); Q[i] = app(a, U0[i] + UOs[g][(size_t)fr * c + i - ufrom[g]]); }
    for (size_t t = 0; t < UT.size(); t += 3) { V c = cross(Q[UT[t + 1]] - Q[UT[t]], Q[UT[t + 2]] - Q[UT[t]]); for (int k = 0; k < 3; k++) K[UT[t + k]] = K[UT[t + k]] + c; }
    for (int i = 0; i < un; i++) K[i] = K[i] * (1 / std::max(1e-12f, len(K[i])));
  };

  // Constraints
  std::vector<float> mass(n, 0.f);
  for (int t = 0; t < nt; t++) { V a = X0[T[3 * t]], b = X0[T[3 * t + 1]], c = X0[T[3 * t + 2]]; float A = 0.5f * len(cross(b - a, c - a)); for (int k = 0; k < 3; k++) mass[T[3 * t + k]] += A * density / 3; }
  std::vector<float> wi(n); for (int i = 0; i < n; i++) wi[i] = pin[i] >= 1 ? 0 : 1 / std::max(mass[i], 1e-7f);
  struct He { int a, b, t, o; }; std::vector<He> he;
  for (int t = 0; t < nt; t++) for (int k = 0; k < 3; k++) { int a = T[3 * t + k], b = T[3 * t + (k + 1) % 3], o = T[3 * t + (k + 2) % 3]; he.push_back({std::min(a, b), std::max(a, b), t, o}); }
  std::sort(he.begin(), he.end(), [](const He& p, const He& q) { return p.a != q.a ? p.a < q.a : p.b < q.b; });
  std::vector<Edge> E; std::vector<Bend> Q;
  for (size_t i = 0; i < he.size();) {
    size_t j = i; while (j < he.size() && he[j].a == he[i].a && he[j].b == he[i].b) j++;
    E.push_back({he[i].a, he[i].b, len(X0[he[i].a] - X0[he[i].b]) * slack, stretchC});
    if (j - i == 2) {
      // Isometric bending energy on a flat rest shape.
      int a = he[i].a, b = he[i].b, c = he[i].o, d = he[i + 1].o; V x0 = X0[a], x1 = X0[b], x2 = X0[c], x3 = X0[d];
      V e0 = x1 - x0, e1 = x2 - x0, e2 = x3 - x0, e3 = x2 - x1, e4 = x3 - x1;
      auto cot = [](V p, V q) { return dot(p, q) / std::max(1e-9f, len(cross(p, q))); };
      float c01 = cot(e0, e1), c02 = cot(e0, e2), c03 = cot(e0 * -1, e3), c04 = cot(e0 * -1, e4);
      float A = 0.5f * (len(cross(e0, e1)) + len(cross(e0, e2)));
      Bend B{{a, b, c, d}, {c03 + c04, c01 + c02, -c01 - c03, -c02 - c04}, 3.f / A, 0}; Q.push_back(B);
    }
    i = j;
  }
  // Shuffle the solve order so Gauss-Seidel has no preferred direction.
  uint32_t s = 12345; auto rnd = [&]() { s ^= s << 13; s ^= s >> 17; s ^= s << 5; return s; };
  for (size_t i = E.size() - 1; i > 0; i--) std::swap(E[i], E[rnd() % (i + 1)]);
  for (size_t i = Q.size() - 1; i > 0; i--) std::swap(Q[i], Q[rnd() % (i + 1)]);

  std::vector<V> x(n), v(n, V{0, 0, 0}), p(n), s0(n), s1(n), y0(m), y1(m), n0(m), n1(m), sT(n), sP(n);
  std::vector<M> A(n); std::vector<float> lb(Q.size());
  auto pose = [&](int fr, std::vector<V>& S, std::vector<V>& Yb, std::vector<V>& Nb, bool keep) {
    const M* B = &Mo[(size_t)fr * nb]; M a;
    for (int i = 0; i < n; i++) { blend(B, &gs.i[i * NW], &gs.w[i * NW], a); S[i] = app(a, X0[i]); if (keep) A[i] = a; }
    for (int i = 0; i < m; i++) { blend(B, &bs.i[i * NW], &bs.w[i * NW], a); Yb[i] = app(a, Y0[i]); V q = rot(a, N0[i]); Nb[i] = q * (1 / std::max(1e-6f, len(q))); }
  };
  const float cell = 0.03f; const int HS = 1 << 15; std::vector<int> head(HS), next(m);
  auto key = [&](int i, int j, int k) { return ((uint32_t)i * 73856093u ^ (uint32_t)j * 19349663u ^ (uint32_t)k * 83492791u) & (HS - 1); };
  std::vector<int> own(n, -1), oth(n, -1), und(n, -1), uhead(HS), unext(un);
  auto nearUnder = [&](float u) {
    std::fill(uhead.begin(), uhead.end(), -1);
    for (int i = 0; i < un; i++) { V q = lerp(u0[i], u1[i], u); int h = key((int)std::floor(q.x / cell), (int)std::floor(q.y / cell), (int)std::floor(q.z / cell)); unext[i] = uhead[h]; uhead[h] = i; }
    for (int i = 0; i < n; i++) {
      und[i] = -1; if (wi[i] == 0) continue; float b2 = 0.03f * 0.03f; V q = x[i]; int cx = (int)std::floor(q.x / cell), cy = (int)std::floor(q.y / cell), cz = (int)std::floor(q.z / cell);
      for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++) for (int j = uhead[key(cx + a, cy + b, cz + c)]; j >= 0; j = unext[j]) { V d = q - lerp(u0[j], u1[j], u); float r = dot(d, d); if (r < b2) b2 = r, und[i] = j; }
    }
  };
  auto near = [&](const std::vector<V>& Yb, const std::vector<V>& Nb) {
    std::fill(head.begin(), head.end(), -1);
    for (int i = 0; i < m; i++) { int h = key((int)std::floor(Yb[i].x / cell), (int)std::floor(Yb[i].y / cell), (int)std::floor(Yb[i].z / cell)); next[i] = head[h]; head[h] = i; }
    for (int i = 0; i < n; i++) {
      if (wi[i] == 0) continue;
      float bo = 0.055f * 0.055f, bt = 0.04f * 0.04f; int io = -1, it = -1; V q = x[i];
      int cx = (int)std::floor(q.x / cell), cy = (int)std::floor(q.y / cell), cz = (int)std::floor(q.z / cell);
      for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) for (int c = -1; c <= 1; c++)
        for (int j = head[key(cx + a, cy + b, cz + c)]; j >= 0; j = next[j]) {
          V d = q - Yb[j]; float r = dot(d, d);
          int bp = bpart[j] > 4 ? bpart[j] - 4 : bpart[j]; if (bp == part[i] || part[i] < 0) { if (r < bo) bo = r, io = j; } else if (r < bt) bt = r, it = j;
        }
      own[i] = io; oth[i] = it;
    }
  };
  const int S = 14; const float dt = 1.f / fps / S; const float dt2 = dt * dt;
  FILE* out = fopen(argv[7], "wb"); std::vector<V> off(n);
  pose(0, s1, y1, n1, true); x = s1; if (un) beneath(0, u1, k1); int pre = (int)(settle * fps); double worst = 0; 
  for (int fr = -pre; fr < F; fr++) {
    s0 = s1; y0 = y1; n0 = n1; pose(std::max(fr, 0), s1, y1, n1, true); if (un) { u0 = u1; k0 = k1; beneath(std::max(fr, 0), u1, k1); }
    if (fr == -pre) { s0 = s1; y0 = y1; n0 = n1; }
    for (int sub = 0; sub < S; sub++) {
      float u = (sub + 1.f) / S; float up = (float)sub / S;
      if (sub % 5 == 0) { std::vector<V>& yy = p; (void)yy; static std::vector<V> ym, nm; ym.resize(m); nm.resize(m); for (int j = 0; j < m; j++) { ym[j] = lerp(y0[j], y1[j], u); nm[j] = n1[j]; } near(ym, nm); if (un) nearUnder(u); }
      float kd = std::exp(-damp * dt);
      for (int i = 0; i < n; i++) {
        V st = lerp(s0[i], s1[i], u), sp = lerp(s0[i], s1[i], up); V vs = (st - sp) * (1 / dt);
        sT[i] = st; p[i] = x[i];
        if (wi[i] == 0) { x[i] = st; continue; }
        v[i] = vs + (v[i] - vs) * kd; v[i].y -= 9.81f * dt; x[i] = x[i] + v[i] * dt;
      }
      for (auto& e : E) {
        float w = wi[e.a] + wi[e.b]; if (w == 0) continue; V d = x[e.a] - x[e.b]; float l = len(d); if (l < 1e-8f) continue;
        float C = l - e.l; float al = (C < 0 ? e.alpha * 6 : e.alpha) / dt2; float lam = -C / (w + al); V g = d * (lam / l); x[e.a] = x[e.a] + g * wi[e.a]; x[e.b] = x[e.b] - g * wi[e.b];
      }
      if (sub % 2 == 0) for (auto& b : Q) {
        V g = x[b.v[0]] * b.K[0] + x[b.v[1]] * b.K[1] + x[b.v[2]] * b.K[2] + x[b.v[3]] * b.K[3];
        float C = 0.5f * b.s * dot(g, g); if (C < 1e-10f) continue; float w = 0; for (int k = 0; k < 4; k++) w += wi[b.v[k]] * b.K[k] * b.K[k];
        w *= b.s * b.s * dot(g, g); float lam = -2 * C / (w + 1 / (bendK * 4 * dt2)); lam *= b.s; // stiffness bendK (J)
        for (int k = 0; k < 4; k++) x[b.v[k]] = x[b.v[k]] + g * (lam * wi[b.v[k]] * b.K[k]);
      }
      for (int i = 0; i < n; i++) {
        if (wi[i] == 0) continue;
        V d = x[i] - sT[i]; float l = len(d); float L = leash[i];
        if (l > L * 0.6f) { float t = L * 0.6f + L * 0.4f * (1 - std::exp(-(l - L * 0.6f) / (L * 0.4f))); x[i] = sT[i] + d * (t / l); }
        for (int pass = 0; pass < 2; pass++) {
          int j = pass ? own[i] : oth[i]; if (j < 0) continue;
          V yb = lerp(y0[j], y1[j], u), nn = lerp(n0[j], n1[j], u);
          // A hand presses cloth against the body; it never lifts it from behind (a hem does not hook over a hand).
          if (!pass && bpart[j] > 4 && (own[i] < 0 || dot(nn, n1[own[i]]) > -0.25f)) continue;
          float h = dot(x[i] - yb, nn) - thick[i] - bthick[j];
          if (h >= 0 || h < (pass ? -0.07f : -0.03f)) continue;
          V r = x[i] - yb; V tg = r - nn * dot(r, nn); if (dot(tg, tg) > 0.0012f) continue;
          x[i] = x[i] - nn * h;
          V yp = lerp(y0[j], y1[j], up); V rel = (x[i] - p[i]) - (yb - yp); V tan = rel - nn * dot(rel, nn); float tl = len(tan);
          if (tl > 1e-9f) x[i] = x[i] - tan * std::min(1.f, fric * -h / tl + 0.02f);
        }
        if (int j = und[i]; j >= 0) {
          V yb = lerp(u0[j], u1[j], u), nn = lerp(k0[j], k1[j], u); float h = dot(x[i] - yb, nn) - over;
          if (h >= 0 || h < -0.045f) continue;
          V r = x[i] - yb; V tg = r - nn * dot(r, nn); if (dot(tg, tg) > 0.0006f) continue;
          x[i] = x[i] - nn * h;
          V rel = (x[i] - p[i]) - (yb - lerp(u0[j], u1[j], up)); V tan = rel - nn * dot(rel, nn); float tl = len(tan);
          if (tl > 1e-9f) x[i] = x[i] - tan * std::min(1.f, fric * -h / tl + 0.02f);
        }
      }
      for (int i = 0; i < n; i++) if (wi[i] != 0) { v[i] = (x[i] - p[i]) * (1 / dt); }
    }
    if (fr >= 0) { for (int i = 0; i < n; i++) { off[i] = irot(A[i], x[i] - s1[i]); worst = std::max(worst, (double)len(off[i])); } fwrite(off.data(), 12, n, out); }
    if (fr >= 0 && fr % 1200 == 0) { fprintf(stderr, "%s frame %d/%d\n", argv[7], fr, F); }
  }
  fclose(out); fprintf(stderr, "done %s worst offset %.3f\n", argv[7], worst);
}
