// Loopmallow toy photography. Signed distances in local coordinates, studio
// soft box, contact occlusion and a colored rim. Writes unpremultiplied RGBA.
// Optional art source only. It is never executed by the web app.
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <vector>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif
using namespace std;
using R = double;
constexpr R pi = 3.141592653589793;
struct V {
  R x = 0, y = 0, z = 0;
  V operator+(V b) const { return {x + b.x, y + b.y, z + b.z}; }
  V operator-(V b) const { return {x - b.x, y - b.y, z - b.z}; }
  V operator*(R b) const { return {x * b, y * b, z * b}; }
  V operator*(V b) const { return {x * b.x, y * b.y, z * b.z}; }
};
V rgb(int h) { return V{R(h >> 16), R((h >> 8) & 255), R(h & 255)} * (1. / 255); }
R sat(R a) { return min(1., max(0., a)); }
R dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
R len(V a) { return sqrt(dot(a, a)); }
V norm(V a) { return a * (1 / max(1.e-10, len(a))); }
R sq(R x) { return x * x; }
R len2(R a, R b) { return sqrt(a * a + b * b); }
void rot(R &x, R &y, R r) {
  R q = x * cos(r) - y * sin(r);
  y = y * cos(r) + x * sin(r);
  x = q;
}
R oval(V p, V r) {
  V u = {p.x / r.x, p.y / r.y, p.z / r.z};
  return (len(u) - 1) * min({r.x, r.y, r.z});
}
R rod(V p, V a, V b, R r) {
  V v = b - a, u = p - a;
  return len(u - v * sat(dot(u, v) / dot(v, v))) - r;
}
R block(R a, R b) { return len2(max(0., a), max(0., b)) + min(0., max(a, b)); }
R drum(V p, R r, R h, R round) {
  return block(len2(p.y, p.z) - r + round, abs(p.x) - h + round) - round;
}
R star(V p, R size) {
  R angle = atan2(p.x, p.y);
  angle = abs(remainder(angle, 2 * pi / 5));
  R rho = len2(p.x, p.y);
  V w = {.311 * size, -.572 * size, 0},
    q = {rho * sin(angle), rho * cos(angle) - size, 0};
  R m = len(q - w * sat(dot(q, w) / dot(w, w)));
  R sd = copysign(m, q.y * w.x - q.x * w.y);
  return block(sd, abs(p.z) - size * .128) - size * .172;
}
struct Hit {
  R d = 30;
  int c = 0;
  R shine = 0;
  void add(R distance, int color, R gloss = .5) {
    if (distance < d) {
      d = distance;
      c = color;
      shine = gloss;
    }
  }
};
Hit scene(V p, int object) {
  Hit s;
  // Small charms share the same light rig and materials.
  if (object == 1) {
    rot(p.x, p.z, .34);
    rot(p.x, p.y, -.22);
    s.add(star(p, 1.08), 0xffb917, .84);
    return s;
  }
  if (object == 2) {
    rot(p.x, p.z, -.32);
    rot(p.x, p.y, .21);
    s.add(oval(p - V{-.49, -.62, 0}, {.51, .38, .34}), 0xff5c96, .86);
    s.add(rod(p, {-.13, -.61, 0}, {-.13, .90, 0}, .154), 0xff5c96, .86);
    s.add(rod(p, {-.13, .88, 0}, {.63, .60, 0}, .21), 0xff5c96, .86);
    s.add(rod(p, {.63, .60, 0}, {.72, .30, 0}, .17), 0xff5c96, .86);
    return s;
  }
  if (object == 3) {
    rot(p.x, p.z, .42);
    rot(p.x, p.y, -.32);
    s.add(rod(p, {-.06, .93, 0}, {-.40, .03, 0}, .235), 0xb896ff, .81);
    s.add(rod(p, {-.4, .03, 0}, {.4, .05, 0}, .216), 0xb896ff, .81);
    s.add(rod(p, {.4, .05, 0}, {.05, -.91, 0}, .225), 0xb896ff, .81);
    return s;
  }
  if (object == 4) {
    rot(p.x, p.z, .32);
    rot(p.z, p.y, .58);
    s.add(len2(len2(p.x, p.y) - .79, p.z) - .31, 0x26dbb6, .97);
    return s;
  }
  rot(p.x, p.y, -.105);
  rot(p.y, p.z, .115);
  rot(p.x, p.z, .32);
  V u = p - V{0, -.15, 0};
  s.add(oval(u, {.92, .81, .766}), 0xffadb9, .53);
  if (p.y > .21) {
    for (R k : {-1., 1.}) {
      V a = p - V{k * .39, .856, -.025};
      rot(a.x, a.y, k < 0 ? -.32 : .14);
      s.add(oval(a, {.236, k < 0 ? .533 : .605, .228}), 0xffa7b5, .61);
      s.add(oval(a - V{0, .062, .166}, {.128, k < 0 ? .342 : .406, .071}), 0xfe648e, .46);
    }
  }
  V a = p - V{0, -.13, -.145};
  if (a.y > -.119) {
    s.add(block(abs(len2(a.x, a.y) - 1.037) - .042, abs(a.z) - .071) - .061, 0x413183, .78);
    a.z += .018;
    s.add(block(abs(len2(a.x, a.y) - 1.128) - .022, abs(a.z) - .102) - .038, 0x60f8d8, .89);
  } else
    s.add(len2(a.y + .1, abs(a.x) - 1.063) - .063 + max(0., abs(a.z) - .1), 0x423573);
  const R k = p.x < 0 ? -1 : 1;
  V h = {abs(p.x) - .919, p.y + .182, p.z - .005};
  rot(h.x, h.y, -.18);
  rot(h.x, h.z, -.115);
  s.add(drum(h, .462, .173, .116), 0x342466, .54);
  s.add(drum(h - V{.18, 0, 0}, .486, .139, .101), 0x4ee9c8, .93);
  s.add(drum(h - V{.299, 0, 0}, .367, .072, .068), 0x108a9e, .85);
  s.add(drum(h - V{.34, 0, 0}, .315, .066, .063), 0x68fce2, .9);
  if (h.x > .295) {
    V z = {h.z, h.y, h.x - .416};
    rot(z.x, z.y, .22);
    s.add(star(z, .181), 0xffc42d, .84);
  }
  // Eyes and the molded nose use surface-conforming depth.
  if (u.z > .24 && abs(u.y) < .54) {
    R fade = max(0., abs(u.y) - .214) + max(0., .52 - u.z);
    V e = {abs(u.x) - .305, u.y - .043, u.z - .712};
    rot(e.x, e.z, .275);
    s.add(oval(e, {.076, .117, .048}) + fade, 0x27173d, .94);
    s.add(oval(e - V{-.018, .045, .041}, {.022, .025, .014}) + fade, 0xfffdf5, .99);
    V c = {abs(u.x) - .509, u.y + .105, u.z - .634};
    rot(c.x, c.z, .53);
    s.add(oval(c, {.129, .069, .021}) + fade, 0xff648f, .58);
    for (int j = -1; j < 2; j++)
      s.add(rod(c, {j * .051 - .008, -.013, .023}, {j * .051 + .005, .012, .023}, .009), 0xff9e9c,
            .29);
    V m = {abs(u.x), u.y + .022, u.z - .764};
    s.add(rod(m, {0, 0, 0}, {.039, -.039, 0}, .018), 0x521838, .42);
    s.add(rod(m, {.039, -.039, 0}, {.079, -.036, -.002}, .018), 0x521838, .42);
    s.add(rod(m, {.079, -.036, -.002}, {.114, -.003, -.006}, .018), 0x521838, .42);
  }
  V paw = {abs(p.x) - .53, p.y + .762, p.z - .50};
  rot(paw.x, paw.y, k < 0 ? .43 : -.07);
  s.add(oval(paw, {.185, .191, .172}), 0xffadbd, .68);
  return s;
}
V lighting(V p, int obj) {
  const R d = .00085;
  const V x = {d, 0, 0}, y = {0, d, 0}, z = {0, 0, d};
  V n = norm(V{scene(p + x, obj).d - scene(p - x, obj).d, scene(p + y, obj).d - scene(p - y, obj).d,
               scene(p + z, obj).d - scene(p - z, obj).d});
  auto surface = scene(p, obj);
  V base = rgb(surface.c);
  const V key = norm(V{-.58, .87, .62}), soft = norm(V{.8, .21, .41}), view = {0, 0, 1};
  R ao = 0;
  for (R t : {.019, .05, .13, .28})
    ao += sat(1. - scene(p + n * t, obj).d / t);
  R visibility = 1;
  for (R t : {.03, .066, .13, .23, .41, .68, .99})
    visibility = min(visibility, sat(4.1 * scene(p + n * .02 + key * t, obj).d / t));
  R diffuse = .66 + .38 * dot(n, key) + .09 * dot(n, soft);
  R shade = .84 + .16 * visibility;
  V color = base * (diffuse * shade + .115);
  R down = sat(-n.y);
  color = color + base * V{.24, .11, .22} * down;
  color = color * (V{1, 1, 1} - V{.086, .119, .102} * ao);
  R gloss = surface.shine;
  V refl = n * (2 * dot(n, view)) - view;
  R lobe = sat(dot(n, norm(key + view)));
  R spec =
      (pow(lobe, 24) * .115 + pow(lobe, 128) * .27 + pow(lobe, 390) * .55) * gloss * visibility;
  R strip = exp(-24 * sq(refl.y - .69)) * exp(-1.8 * sq(refl.x + .23));
  spec += .33 * strip * gloss + .47 * pow(sat(dot(n, norm(soft + view))), 117) * gloss;
  R rim = pow(sat(1 - n.z), 2.6) * .52;
  return color + V{1., .956, .946} * spec + V{.56, .71, 1.} * rim +
         V{.15, .08, .29} * pow(sat(dot(n, norm(V{1, -.56, 0}))), 5);
}
int main(int argc, char **argv) {
#ifdef _WIN32
  _setmode(_fileno(stdout), _O_BINARY);
#endif
  int width = argc > 1 ? atoi(argv[1]) : 384;
  int obj = argc > 2 ? atoi(argv[2]) : 0;
  int aa = argc > 3 ? atoi(argv[3]) : 2;
  if (width < 32 || width > 1024 || obj < 0 || obj > 4 || aa < 1 || aa > 4)
    return 2;
  vector<unsigned char> pixels(width * width * 4);
#pragma omp parallel for schedule(dynamic)
  for (int j = 0; j < width; j++)
    for (int i = 0; i < width; i++) {
      V rgbOut;
      int hit = 0;
      for (int dy = 0; dy < aa; dy++)
        for (int dx = 0; dx < aa; dx++) {
          R zoom = obj ? 2.85 : 3.08;
          V p = {((i + (dx + .5) / aa) / width - .5) * zoom,
                 (.5 - (j + (dy + .5) / aa) / width) * zoom + (obj ? 0 : .212), 2.1};
          for (int step = 0; step < 200 && p.z > -2.1; step++) {
            R d = scene(p, obj).d;
            if (d < .00016) {
              rgbOut = rgbOut + lighting(p, obj);
              hit++;
              break;
            }
            p.z -= max(.00007, d * .79);
          }
        }
      auto dest = &pixels[(j * width + i) * 4];
      if (hit) {
        int k = 0;
        for (R c : {rgbOut.x, rgbOut.y, rgbOut.z})
          dest[k++] = lround(255 * sat(c / hit));
      }
      dest[3] = lround(255. * hit / (aa * aa));
    }
  return fwrite(pixels.data(), 1, pixels.size(), stdout) == pixels.size() ? 0 : 1;
}
