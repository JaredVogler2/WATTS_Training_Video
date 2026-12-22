// Light for the browser: irradiance at given points, light probes, and how enclosed each prop's surface is.
#pragma once
static vector<float> slurp(const string &f) { size_t z; const float *p = (const float *)Pack::map(f, &z); return vector<float>(p, p + z / 4); }
static void spill(const string &f, const vector<float> &v) { FILE *o = fopen(f.c_str(), "wb"); fwrite(v.data(), 4, v.size(), o); fclose(o); }
// in: n × (position, normal); out: n × rgb, everything that arrives there
static void bakePoints(const string &in, const string &out, int L, int R) {
  vector<float> a = slurp(in); int n = a.size() / 6; vector<float> o(n * 3); double t0 = omp_get_wtime();
#pragma omp parallel for schedule(dynamic, 256)
  for (int i = 0; i < n; i++) { V3 p(a[i * 6], a[i * 6 + 1], a[i * 6 + 2]), m(a[i * 6 + 3], a[i * 6 + 4], a[i * 6 + 5]); Rng r(i, 5); V3 e = directE(p, m, L, r, false), s; float u = r.f(), v = r.f(); for (int k = 0; k < R; k++) s += seen(p + m * .001f, cosDir(m, fr(u + k * .75487767f), fr(v + k * .56984029f)), .001f, false, false); e = e + s * (PI / R); for (int k = 0; k < 3; k++) o[i * 3 + k] = e[k]; }
  spill(out, o); fprintf(stderr, "%d points %.0f s\n", n, omp_get_wtime() - t0);
}
// in: n × position; out: n × 9 × rgb radiance harmonics with the lamps, then n × how much of the view is the inside of something
static void bakeProbes(const string &in, const string &out, int R) {
  vector<float> a = slurp(in); int n = a.size() / 3; vector<float> o(n * 28);
#pragma omp parallel for schedule(dynamic, 16)
  for (int i = 0; i < n; i++) { V3 p(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]); Rng r(i, 9); V3 c[9]; int bad = 0; float y[9], u = r.f(), v = r.f();
    for (int k = 0; k < R; k++) { float z = 1 - 2 * fr(u + k * .75487767f), q = std::sqrt(max(0.f, 1 - z * z)), f = 2 * PI * fr(v + k * .56984029f); V3 d(q * std::cos(f), z, q * std::sin(f)); Hit h = trace(SS, p, d, .001f, 1e4f, 0, M_SOLID); if (h.ok) { const int *t = &S.t[h.p * 3]; V3 g = cross(S.P[t[1]] - S.P[t[0]], S.P[t[2]] - S.P[t[0]]); V3 m = S.N[t[0]] + S.N[t[1]] + S.N[t[2]]; if (dot(g, m) < 0) g = -g; if (dot(g, d) > 0) bad++; } V3 e = seen(p, d, .001f, false, false); shEval(d, y); for (int j = 0; j < 9; j++) c[j] += e * (y[j] * 4 * PI / R); }
    for (size_t g = 0; g < GR.size(); g++) { int K = 12; for (int k = 0; k < K; k++) { V3 q = lampPoint(g, r) - p; float l = len(q); q = q / l; float cl = -dot(q, GR[g].n); if (cl <= 0 || blocked(SS, p, q, .001f, l - .06f)) continue; shEval(q, y); float e = GR[g].I * cl / (l * l) / K; for (int j = 0; j < 9; j++) c[j] += V3(e * y[j]); } }
    for (int j = 0; j < 9; j++) for (int k = 0; k < 3; k++) o[i * 28 + j * 3 + k] = c[j][k]; o[i * 28 + 27] = bad / float(R); }
  spill(out, o);
}
static void bakeProps(const string &out) {   // for every prop vertex, the share of a 25 cm hemisphere that is open
  FILE *f = fopen(out.c_str(), "wb"); for (auto &p : PR) { Mesh &m = p.m; int n = m.nv(); auto idx = m.t; for (int t = 0; t < m.nt(); t++) if (MT[m.m[t]].kind == DECAL) idx[t * 3 + 1] = idx[t * 3 + 2] = idx[t * 3];   /* print casts nothing */ RTCScene s = rtcNewScene(DEV); RTCGeometry g = rtcNewGeometry(DEV, RTC_GEOMETRY_TYPE_TRIANGLE); m.P.reserve(n + 2); rtcSetSharedGeometryBuffer(g, RTC_BUFFER_TYPE_VERTEX, 0, RTC_FORMAT_FLOAT3, m.P.data(), 0, 12, n); rtcSetSharedGeometryBuffer(g, RTC_BUFFER_TYPE_INDEX, 0, RTC_FORMAT_UINT3, idx.data(), 0, 12, m.nt()); rtcSetGeometryMask(g, M_SOLID); rtcCommitGeometry(g); rtcAttachGeometry(s, g); rtcCommitScene(s); vector<V3> c(n); vector<float> w(n, 0), o(n); for (int t = 0; t < m.nt(); t++) { V3 q = (m.P[m.t[t * 3]] + m.P[m.t[t * 3 + 1]] + m.P[m.t[t * 3 + 2]]) / 3; for (int k = 0; k < 3; k++) { c[m.t[t * 3 + k]] += q; w[m.t[t * 3 + k]] += 1; } }
#pragma omp parallel for schedule(dynamic, 64)
    for (int i = 0; i < n; i++) { Rng r(i, 3); V3 q = m.P[i], d = c[i] / max(w[i], 1.f) - q; q += d * min(.3f, .003f / max(len(d), 1e-6f)) + m.N[i] * .0006f; int h = 0; for (int k = 0; k < 128; k++) h += !blocked(s, q, cosDir(m.N[i], r.f(), r.f()), .0003f, .25f); o[i] = h / 128.f; } int hd[1] = {n}; fwrite(hd, 4, 1, f); fwrite(o.data(), 4, n, f); rtcReleaseScene(s); } fclose(f);
}
