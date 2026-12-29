// Buckle a finely divided garment over the coarse simulated one, to find the small wrinkles the
// coarse mesh cannot hold. Static: springs that resist stretch and squash, plate bending and a soft
// bed under the cloth, whose balance sets how far apart the wrinkles stand.
//   wrinkle <in.bin> <out.bin> <iterations>
// in:  int nv, ne; float X[nv*3] base, N[nv*3], D[nv*3] start offset; int E[ne*2]; float L[ne]; float bed[nv], bend[nv], out[nv], in[nv]
// out: float D[nv*3]
#include <cstdio>
#include <cstdlib>
#include <cmath>
#include <vector>
using std::vector;
struct V { float x, y, z; };
static V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static V operator*(V a, float s) { return {a.x * s, a.y * s, a.z * s}; }
static float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
template <class T> static vector<T> rd(FILE *f, size_t n) { vector<T> v(n); if (fread(v.data(), sizeof(T), n, f) != n) { fprintf(stderr, "short read\n"); exit(1); } return v; }
int main(int, char **a) {
  FILE *f = fopen(a[1], "rb"); int h[2]; if (fread(h, 4, 2, f) != 2) return 1; const int nv = h[0], ne = h[1], it = atoi(a[3]);
  auto X = rd<V>(f, nv), N = rd<V>(f, nv), D = rd<V>(f, nv); auto E = rd<int>(f, ne * 2); auto L = rd<float>(f, ne), bed = rd<float>(f, nv), bend = rd<float>(f, nv), hi = rd<float>(f, nv), lo = rd<float>(f, nv); fclose(f);
  vector<int> deg(nv + 1), nb(ne * 2); for (int e = 0; e < ne * 2; e++) deg[E[e] + 1]++; for (int i = 0; i < nv; i++) deg[i + 1] += deg[i]; { vector<int> p(deg.begin(), deg.end()); for (int e = 0; e < ne; e++) { nb[p[E[e * 2]]++] = E[e * 2 + 1]; nb[p[E[e * 2 + 1]]++] = E[e * 2]; } }
  vector<V> P(nv), Q(nv), B(nv); for (int i = 0; i < nv; i++) P[i] = X[i] + D[i];
  for (int k = 0; k < it; k++) {
    const bool back = k & 1; for (int m = 0; m < ne; m++) { int e = back ? ne - 1 - m : m, i = E[e * 2], j = E[e * 2 + 1]; V d = P[j] - P[i]; float l = std::sqrt(dot(d, d)) + 1e-9f, c = (l - L[e]) / l * (l > L[e] ? .5f : .34f); P[i] = P[i] + d * (c * .5f); P[j] = P[j] - d * (c * .5f); }
    // Bending on the offset: twice the umbrella operator, so broad folds stay free and tight ones do not.
    auto umb = [&](const vector<V> &s, vector<V> &o) { for (int i = 0; i < nv; i++) { V m{0, 0, 0}; for (int q = deg[i]; q < deg[i + 1]; q++) m = m + s[nb[q]]; o[i] = m * (1.f / (deg[i + 1] - deg[i])) - s[i]; } };
    for (int i = 0; i < nv; i++) D[i] = P[i] - X[i]; umb(D, Q); umb(Q, B);
    for (int i = 0; i < nv; i++) {
      V d = D[i] - B[i] * bend[i]; float n = dot(d, N[i]); V t = d - N[i] * n; n *= 1 - bed[i]; t = t * (1 - bed[i] * .5f);
      if (n > hi[i]) n = hi[i] + (n - hi[i]) * .5f; if (n < -lo[i]) n = -lo[i] + (n + lo[i]) * .3f; float q = std::sqrt(dot(t, t)), cap = .004f; if (q > cap) t = t * (cap / q); P[i] = X[i] + N[i] * n + t; }
  }
  for (int i = 0; i < nv; i++) D[i] = P[i] - X[i]; f = fopen(a[2], "wb"); fwrite(D.data(), 12, nv, f); fclose(f); return 0;
}
