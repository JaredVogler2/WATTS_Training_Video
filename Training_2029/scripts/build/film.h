// Small helpers for the film renderer: vectors, random numbers, packed assets, textures.
#pragma once
#include <embree4/rtcore.h>
#include <omp.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <map>
#include <sstream>
#include <string>
#include <thread>
#include <unordered_map>
#include <vector>
using std::string; using std::vector; using std::max; using std::min;
constexpr float PI = 3.14159265f;
struct V3 { float x = 0, y = 0, z = 0; V3() {} V3(float a) : x(a), y(a), z(a) {} V3(float a, float b, float c) : x(a), y(b), z(c) {} float &operator[](int i) { return (&x)[i]; } float operator[](int i) const { return (&x)[i]; } };
inline V3 operator+(V3 a, V3 b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; } inline V3 operator-(V3 a, V3 b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; } inline V3 operator*(V3 a, V3 b) { return {a.x * b.x, a.y * b.y, a.z * b.z}; } inline V3 operator*(V3 a, float s) { return {a.x * s, a.y * s, a.z * s}; } inline V3 operator*(float s, V3 a) { return a * s; } inline V3 operator/(V3 a, float s) { return a * (1 / s); } inline V3 &operator+=(V3 &a, V3 b) { a = a + b; return a; } inline V3 operator-(V3 a) { return {-a.x, -a.y, -a.z}; }
inline float dot(V3 a, V3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; } inline V3 cross(V3 a, V3 b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; } inline float len(V3 a) { return std::sqrt(dot(a, a)); } inline V3 unit(V3 a) { float l = len(a); return l > 1e-20f ? a * (1 / l) : V3(0, 1, 0); }
inline V3 mix(V3 a, V3 b, float t) { return a * (1 - t) + b * t; } inline float mix(float a, float b, float t) { return a * (1 - t) + b * t; } inline float clampf(float x, float a, float b) { return x < a ? a : x > b ? b : x; } inline float sstep(float a, float b, float x) { x = clampf((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); } inline float lum(V3 c) { return .2126f * c.x + .7152f * c.y + .0722f * c.z; }
inline void frame(V3 n, V3 &t, V3 &b) { float s = n.z >= 0 ? 1.f : -1.f, a = -1 / (s + n.z), c = n.x * n.y * a; t = {1 + s * n.x * n.x * a, s * c, -s * n.x}; b = {c, s + n.y * n.y * a, -n.y}; }
struct Rng { uint64_t s; Rng(uint64_t a, uint64_t b = 0) { s = (a * 0x9E3779B97F4A7C15ull) ^ (b * 0xD1B54A32D192ED03ull) ^ 0x853c49e6748fea9bull; next(); next(); } uint32_t next() { uint64_t o = s; s = o * 6364136223846793005ull + 1442695040888963407ull; uint32_t x = ((o >> 18) ^ o) >> 27, r = o >> 59; return (x >> r) | (x << ((-r) & 31)); } float f() { return (next() >> 8) * (1.f / 16777216.f); } };
inline float fr(float x) { return x - std::floor(x); }
// ---- packed assets
struct Arr { const uint8_t *p = nullptr; vector<int> d; string t; template <class T> const T *as() const { return (const T *)p; } int n() const { return d.empty() ? 0 : d[0]; } };
struct Pack {
  std::map<string, Arr> a; vector<string> mats, props; const uint8_t *base;
  static const uint8_t *map(const string &f, size_t *sz = nullptr) { int fd = open(f.c_str(), O_RDONLY); if (fd < 0) { fprintf(stderr, "cannot open %s\n", f.c_str()); exit(1); } struct stat st; fstat(fd, &st); void *m = mmap(nullptr, st.st_size, PROT_READ, MAP_SHARED, fd, 0); close(fd); if (sz) *sz = st.st_size; return (const uint8_t *)m; }
  void load(const string &dir) { base = map(dir + "/scene.bin"); std::ifstream f(dir + "/scene.txt"); string l; while (std::getline(f, l)) { std::stringstream s(l); string n, t, d; size_t o; s >> n; if (n == "matnames") { while (s >> d) mats.push_back(d); continue; } if (n == "props") { while (s >> d) props.push_back(d); continue; } s >> t >> d >> o; Arr r; r.t = t; r.p = base + o; std::stringstream q(d); string x; while (std::getline(q, x, ',')) r.d.push_back(atoi(x.c_str())); a[n] = r; } }
  Arr &operator[](const string &k) { auto i = a.find(k); if (i == a.end()) { fprintf(stderr, "missing %s\n", k.c_str()); exit(1); } return i->second; } bool has(const string &k) { return a.count(k); } int mat(const string &n) { for (size_t i = 0; i < mats.size(); i++) if (mats[i] == n) return i; return -1; }
};
extern float LIN[256];
struct Tex {
  int w = 0, h = 0; vector<vector<uint8_t>> own; vector<const uint8_t *> lv;
  void make(const uint8_t *p, int W, int H) { w = W; h = H; lv.push_back(p); int cw = W, ch = H; while (cw > 4 && ch > 4) { int nw = cw / 2, nh = ch / 2; own.emplace_back(nw * nh * 4); const uint8_t *s = lv.back(); uint8_t *d = own.back().data(); 
#pragma omp parallel for
      for (int y = 0; y < nh; y++) for (int x = 0; x < nw; x++) for (int c = 0; c < 4; c++) { const uint8_t *a = s + ((2 * y) * cw + 2 * x) * 4 + c, *b = a + cw * 4; d[(y * nw + x) * 4 + c] = (a[0] + a[4] + b[0] + b[4] + 2) >> 2; } lv.push_back(d); cw = nw; ch = nh; } }
  // Bilinear, one level. srgb decodes colour channels.
  void get(float u, float v, float lod, float *o, bool srgb) const { int L = clampf(lod + .5f, 0, lv.size() - 1); int W = max(1, w >> L), H = max(1, h >> L); float x = fr(u) * W - .5f, y = fr(v) * H - .5f; int x0 = std::floor(x), y0 = std::floor(y); float a = x - x0, b = y - y0; int x1 = (x0 + 1) % W, y1 = (y0 + 1) % H; x0 = (x0 + W) % W; y0 = (y0 + H) % H; const uint8_t *p = lv[L]; const uint8_t *c[4] = {p + (y0 * W + x0) * 4, p + (y0 * W + x1) * 4, p + (y1 * W + x0) * 4, p + (y1 * W + x1) * 4}; float k[4] = {(1 - a) * (1 - b), a * (1 - b), (1 - a) * b, a * b}; for (int i = 0; i < 4; i++) { o[i] = 0; for (int j = 0; j < 4; j++) o[i] += k[j] * (srgb && i < 3 ? LIN[c[j][i]] : c[j][i] * (1 / 255.f)); } }
};
struct Mat { float col[3], rough, metal, clear, spec, emit, kind, base, tile, nh, trough, nor, micro, mscale, scale, var, tri, chip, wear, sheen, mstr, nstr, tint2[3], pad[5]; };
static_assert(sizeof(Mat) == 128, "material record");
// ---- output
inline void write_ppm(const string &f, const vector<uint8_t> &b, int W, int H) { FILE *o = fopen(f.c_str(), "wb"); fprintf(o, "P6\n%d %d\n255\n", W, H); fwrite(b.data(), 1, b.size(), o); fclose(o); }
