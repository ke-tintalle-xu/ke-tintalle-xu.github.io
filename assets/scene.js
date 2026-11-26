// A full-window scene for one recording, and the few controls that play it.
// <body data-image="..." data-light="..."> lays the living light named by data-light over a picture;
// data-swell, data-video and data-video-offset are described where they are used.
(function () {
  "use strict";

  var canvas = document.getElementById("scene");
  var ctx = canvas.getContext("2d");
  var audio = document.querySelector("audio");
  var still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var W = 0, H = 0, dpr = 1;
  var time = 0;        // seconds the scene has been alive
  var progress = 0;    // how far the music has come, from 0 to 1
  var held = null;     // a chosen value of progress, when looking at one moment of the scene

  // ------------------------------------------------------------ small tools

  function seeded(seed) {
    return function () {
      seed = (seed + 0x6d2b79f5) | 0;
      var x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }
  function lerp(a, b, u) { return a + (b - a) * u; }
  function mix(c1, c2, u) { return [lerp(c1[0], c2[0], u), lerp(c1[1], c2[1], u), lerp(c1[2], c2[2], u)]; }
  function rgba(c, a) { return "rgba(" + Math.round(c[0]) + "," + Math.round(c[1]) + "," + Math.round(c[2]) + "," + (a === undefined ? 1 : a) + ")"; }
  function smooth(u) { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); }
  function sheet(w, h) {
    var c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  }

  // A soft white disc, drawn once and reused for every flake and every veil of mist.
  function softDisc(size, core) {
    var c = sheet(size, size), g = c.getContext("2d");
    var grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(core, "rgba(255,255,255,0.85)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }
  var flakeSprite = softDisc(32, 0.25);
  var bokehSprite = softDisc(96, 0.55);
  var mistSprite = softDisc(256, 0.0);

  // A sprite in one colour, keeping its shape and softness.
  function tinted(sprite, colour) {
    var c = sheet(sprite.width, sprite.height), g = c.getContext("2d");
    g.drawImage(sprite, 0, 0);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = colour;
    g.fillRect(0, 0, c.width, c.height);
    return c;
  }

  // The window darkened a little toward its edges.
  function drawVignette(strength) {
    var v = ctx.createRadialGradient(W / 2, H * 0.52, Math.min(W, H) * 0.35, W / 2, H * 0.52, Math.max(W, H) * 0.78);
    v.addColorStop(0, "rgba(24,30,66,0)");
    v.addColorStop(1, "rgba(24,30,66," + strength + ")");
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
  }
  // ------------------------------------------------------------ falling snow

  // Three depths: fine and far, nearer, and a few large soft flakes close to the eye.
  var DEPTHS = [
    { count: 150, size: [0.6, 1.4], fall: [12, 22], sway: [5, 10], alpha: [0.35, 0.8], parallax: 0.2, sprite: flakeSprite },
    { count: 70, size: [1.4, 2.7], fall: [22, 36], sway: [10, 20], alpha: [0.55, 0.95], parallax: 0.55, sprite: flakeSprite },
    { count: 8, size: [7, 19], fall: [42, 70], sway: [18, 34], alpha: [0.07, 0.2], parallax: 1.5, sprite: bokehSprite },
  ];
  var flakes = [];
  var density = 1;

  function makeFlakes() {
    var random = seeded(20261126);
    flakes = DEPTHS.map(function (d) {
      var list = [];
      for (var i = 0; i < d.count; i++) {
        list.push({
          x: random(), y: random(),
          size: lerp(d.size[0], d.size[1], Math.pow(random(), 1.6)),
          fall: lerp(d.fall[0], d.fall[1], random()),
          sway: lerp(d.sway[0], d.sway[1], random()),
          pace: 0.5 + random() * 0.9,
          phase: random() * 6.28,
          alpha: lerp(d.alpha[0], d.alpha[1], random()),
        });
      }
      return list;
    });
  }

  function stepFlakes(dt) {
    var wind = 7 * Math.sin(time / 11) + 4 * Math.sin(time / 4.7 + 1.3);
    for (var k = 0; k < flakes.length; k++) {
      var d = DEPTHS[k], list = flakes[k];
      var margin = 40 / Math.max(W, 1);
      for (var i = 0; i < list.length; i++) {
        var f = list[i];
        f.y += (f.fall * dt) / H;
        f.x += (wind * d.parallax * 0.6 * dt) / W;
        if (f.y > 1.04) { f.y -= 1.08; f.x = (f.x * 7.31 + 0.137) % 1; }
        if (f.x < -margin) f.x += 1 + 2 * margin;
        if (f.x > 1 + margin) f.x -= 1 + 2 * margin;
      }
    }
  }

  function drawFlakes(k) {
    var d = DEPTHS[k], list = flakes[k];
    var shown = Math.round(list.length * density);
    for (var i = 0; i < shown; i++) {
      var f = list[i];
      var x = f.x * W + Math.sin(time * f.pace + f.phase) * f.sway;
      var y = f.y * H;
      ctx.globalAlpha = Math.min(1, f.alpha);
      var s = f.size * (k === 2 ? 1 : 2.2);
      ctx.drawImage(d.sprite, x - s, y - s, s * 2, s * 2);
    }
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------ the painting

  // <body data-scene="painting" data-image="..." data-light="...">: the picture fills the window and
  // moves very slowly over the whole length of the music, while the light named by data-light lives
  // over it. Each light below gives its approach as stops [progress, u, v, size]: at that point of the
  // music the window is centred on the point (u, v) of the picture, in fractions of its width and
  // height, at that size, 1 being just large enough to fill the window; between stops it eases from
  // one to the next. It may give a second path, tall, for a window taller than wide. It may prepare
  // itself once the picture has loaded, follow the window's size (resize, called after prepare), and
  // step itself on with time; and it draws itself over the picture, given the view: where the picture
  // lies (x, y, w, h), and view.at(u, v), where its point (u, v) falls in the window.
  var LIGHTS = {};

  // How loud the music is at this moment, from 0 to 1. <body data-swell> gives one digit for each
  // second of the recording: its loudness, measured beforehand and smoothed over a few seconds.
  var swellData = (document.body.dataset.swell || "").split("").map(Number);
  function swell() {
    if (!swellData.length) return 0.5;
    var at = Math.max(0, Math.min(swellData.length - 1, progress * swellData.length - 0.5));
    var i = Math.floor(at);
    return lerp(swellData[i], swellData[Math.min(i + 1, swellData.length - 1)], at - i) / 9;
  }

  // A value that wanders smoothly between -1 and 1 and never repeats: wander(time / 9, 3) changes
  // its mind about every nine seconds; another seed gives another path.
  function wander(t, seed) {
    var i = Math.floor(t);
    return lerp(hash(i + seed * 7919), hash(i + 1 + seed * 7919), smooth(t - i));
  }
  function hash(n) {
    var x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return (x - Math.floor(x)) * 2 - 1;
  }

  // Where the middle of the caption is, for a light that lays a soft shade beneath it; and whether the
  // caption is showing, for a still scene (it fades five seconds after the music starts).
  function captionMiddle() {
    var caption = document.querySelector(".caption"), box = caption && caption.getBoundingClientRect();
    return box && box.height ? box.top + box.height / 2 : H - 99;
  }
  function captionShown() { return document.body.classList.contains("playing") ? 0 : 1; }

  // The picture's own pixels, read once, at a given width: for finding where it is bright, warm or blue.
  function pixelsOf(picture, width) {
    var height = Math.round(width * picture.naturalHeight / picture.naturalWidth);
    var c = sheet(width, height), g = c.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingQuality = "high";
    g.drawImage(picture, 0, 0, width, height);
    return { width: width, height: height, data: g.getImageData(0, 0, width, height).data };
  }

  var shadowSprite = (function () {
    var size = 256, c = sheet(size, size), g = c.getContext("2d");
    var grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, "rgba(120,138,190,0.42)");
    grad.addColorStop(0.5, "rgba(120,138,190,0.2)");
    grad.addColorStop(1, "rgba(120,138,190,0)");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, size, size);
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  })();

  // Monet's La Pie: toward the gate where the magpie sits, with the shadows of slow clouds passing
  // over the snow, a sun that warms and pales by turns, and a little falling snow.
  LIGHTS.pie = {
    ground: "#cfd3dc",
    approach: [[0, 0.5, 0.5, 1.05], [1, 0.36, 0.47, 1.15]],
    tall: [[0, 0.3, 0.5, 1.0], [1, 0.22, 0.47, 1.08]],
    prepare: function () { makeFlakes(); },
    step: stepFlakes,
    draw: function () {
      ctx.globalCompositeOperation = "multiply";
      var random = seeded(99);
      for (var i = 0; i < 4; i++) {
        var cw = W * (0.7 + 0.5 * random()), ch = H * (0.5 + 0.5 * random());
        var span = W + cw;
        var cx = ((random() * span + time * (5 + 5 * random())) % span) - cw;
        var cy = H * (0.1 + 0.7 * random()) - ch / 2;
        ctx.globalAlpha = 0.5 + 0.2 * Math.sin(time / (9 + 6 * random()) + i);
        ctx.drawImage(shadowSprite, cx, cy, cw, ch);
      }
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;

      var warm = 0.07 + 0.05 * Math.sin(time / 13) + 0.03 * Math.sin(time / 5.7 + 2);
      var sun = ctx.createRadialGradient(W * 0.72, H * 0.22, 0, W * 0.72, H * 0.22, Math.max(W, H) * 0.9);
      sun.addColorStop(0, "rgba(255,236,200," + warm + ")");
      sun.addColorStop(1, "rgba(255,236,200,0)");
      ctx.globalCompositeOperation = "screen";
      ctx.fillStyle = sun;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = "source-over";

      drawFlakes(0);
      drawFlakes(1);
      drawFlakes(2);
      drawVignette(0.22);
    },
  };

  // ---- each new light is written between here and the line "end of the lights" below

  // The creek, for Op. 109: a clear creek winding through a sunlit wood, relit and never redrawn.
  // Two slow signals drive everything. The sun: veils of thin cloud come and go, the painted shafts
  // breathe between them, and the light lifts a little as the music swells. The wind: gusts set the
  // reflections wavering and the sunlit leaves trembling, and reach each part of the picture a
  // moment apart. Each effect is masked to where the picture itself already shows that light or that
  // water; the masks are found once, from its pixels, within the places measured by eye below.
  // Places are fractions of the picture's width and height, from the top left.

  var CREEK_SECONDS = 227.7;   // the length of the recording
  // The two Adagio espressivo passages, in seconds of the recording, read from its loudness and its
  // note onsets: the sun veils a little there and comes back with the Vivace.
  var CREEK_ADAGIOS = [[10, 51], [141, 171]];
  // The water's outline, from the far stream down through the rapids to the pool and the bottom edge,
  // and the two stones in the pool that must not waver.
  var CREEK_WATER = [[0.6, 0.425], [0.665, 0.425], [0.665, 0.445], [0.63, 0.465], [0.6, 0.49], [0.585, 0.505],
    [0.64, 0.535], [0.66, 0.555], [0.72, 0.572], [0.75, 0.585], [0.8, 0.612], [0.86, 0.615], [0.905, 0.635],
    [0.93, 0.68], [1, 0.7], [1, 1], [0.25, 1], [0.25, 0.9], [0.29, 0.87], [0.3, 0.8], [0.27, 0.77], [0.245, 0.74],
    [0.24, 0.64], [0.27, 0.585], [0.31, 0.55], [0.36, 0.53], [0.42, 0.51], [0.47, 0.495], [0.52, 0.47], [0.57, 0.445]];
  var CREEK_STONES = [[0.32, 0.41, 0.79, 0.835], [0.31, 0.425, 0.92, 1.02]];   // u0, u1, v0, v1
  var CREEK_GLINTS = [[0.3, 0.42, 0.6, 0.8], [0.38, 0.5, 0.55, 0.62], [0.84, 0.92, 0.82, 0.86]];
  var CREEK_POOL = 0.5;       // the water below this line wavers; above it lie the rapids, almost still
  var CREEK_BANDS = 20;       // vertical bands, so that a veil or a gust crosses the picture

  var creek = null;           // what the creek prepares once from the picture
  var creekRandom = seeded(109);

  // Veils of thin cloud over the sun, laid out once: each gathers over 6 to 10 seconds, holds 5 to 15
  // and lifts over 8 to 12, taking a tenth to a quarter of the sunlight, with clear spells between.
  var creekVeilsEnd = 0;      // the veils are laid out for an hour, then begin again
  var creekVeils = (function () {
    var random = seeded(1092), list = [], t = 22 + 14 * random();
    while (t < 3600) {
      var c = { start: t, gather: 6 + 4 * random(), hold: 5 + 10 * random(), lift: 8 + 4 * random(), depth: 0.1 + 0.15 * random() };
      list.push(c);
      t += c.gather + c.hold + c.lift + 16 + 30 * random();
    }
    creekVeilsEnd = t;
    return list;
  })();
  function creekVeil(t) {
    t %= creekVeilsEnd;
    var deepest = 0;
    for (var i = 0; i < creekVeils.length && creekVeils[i].start < t; i++) {
      var c = creekVeils[i], s = t - c.start;
      if (s >= c.gather + c.hold + c.lift) continue;
      var level = s < c.gather ? smooth(s / c.gather) : s < c.gather + c.hold ? 1 : 1 - smooth((s - c.gather - c.hold) / c.lift);
      deepest = Math.max(deepest, level * c.depth);
    }
    return deepest;
  }

  // How far the music is inside an Adagio passage, from 0 to 1, gathering and lifting over some seconds.
  function creekAdagio() {
    var s = progress * CREEK_SECONDS, level = 0;
    for (var i = 0; i < CREEK_ADAGIOS.length; i++) {
      var a = CREEK_ADAGIOS[i];
      level = Math.max(level, smooth((s - a[0]) / 7) * (1 - smooth((s - a[1] + 3) / 9)));
    }
    return level;
  }
  // From an Adagio until some twenty seconds into the Vivace that follows it, the passing veils keep
  // away: the Adagio has its own, and the sun comes back with the Vivace.
  function creekClear() {
    var s = progress * CREEK_SECONDS, level = 0;
    for (var i = 0; i < CREEK_ADAGIOS.length; i++) {
      var a = CREEK_ADAGIOS[i];
      level = Math.max(level, smooth((s - a[0]) / 6) * (1 - smooth((s - a[1] - 20) / 6)));
    }
    return level;
  }

  // The sun at moment t, 1 being the light as painted: the shafts breathing a tenth either way on a
  // scale of 12 to 25 seconds, lifting a little with the music, and dimmed under a veil.
  function creekSun(t) {
    var breath = 0.1 * wander(t / 17, 31) + 0.03 * wander(t / 6.3, 33);
    var lift = 0.08 * smooth((swell() - 0.4) / 0.5);
    return Math.max(0.8, 1 + breath + lift - Math.max(creekVeil(t) * (1 - creekClear()), 0.13 * creekAdagio()));
  }

  // The wind at moment t, from 0 to 1: a slow wandering, with now and then a gust.
  function creekWind(t) {
    var gust = Math.max(0, wander(t / 7.3, 45) - 0.35) / 0.65;
    return Math.max(0, Math.min(1, 0.4 + 0.25 * wander(t / 13, 41) + 0.08 * wander(t / 3.1, 43) + 0.6 * gust * gust));
  }

  // How far a row of the pool is shifted sideways, in pixels of the picture: up to about 2.3 at the
  // bottom, fading to nothing at the rapids. The waves are spaced by perspective, closer far off, and
  // travel down the picture, toward us, at about 9 pixels a second near the bottom.
  function creekRipple(v, t, wind) {
    var reach = 2.3 * Math.pow(smooth((v - CREEK_POOL) / (1 - CREEK_POOL)), 1.2) * (0.6 + 0.4 * wind);
    var s = Math.log(v - 0.37);
    return reach * (0.55 * Math.sin(113 * s - 1.6 * t) + 0.3 * Math.sin(71 * s - 1.1 * t + 2.1) + 0.15 * Math.sin(190 * s - 2.3 * t + 4.2));
  }

  // Small tools for the masks, all used once, while preparing.
  function creekStep(e0, e1, x) { return smooth((x - e0) / (e1 - e0)); }
  function creekBox(f, w, h, r) {   // a box blur of radius r; twice gives a soft blur
    var tmp = new Float32Array(f.length), out = new Float32Array(f.length), x, y, s, span = 2 * r + 1;
    for (y = 0; y < h; y++) {
      var row = y * w;
      for (s = 0, x = -r - 1; x < r; x++) s += f[row + Math.min(w - 1, Math.max(0, x))];
      for (x = 0; x < w; x++) {
        s += f[row + Math.min(w - 1, x + r)] - f[row + Math.max(0, x - r - 1)];
        tmp[row + x] = s / span;
      }
    }
    for (x = 0; x < w; x++) {
      for (s = 0, y = -r - 1; y < r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (y = 0; y < h; y++) {
        s += tmp[Math.min(h - 1, y + r) * w + x] - tmp[Math.max(0, y - r - 1) * w + x];
        out[y * w + x] = s / span;
      }
    }
    return out;
  }
  function creekBlur(f, w, h, r) { return creekBox(creekBox(f, w, h, r), w, h, r); }
  function creekAt(f, w, h, x, y) {   // a field read between its pixels
    x = Math.max(0, Math.min(w - 1.001, x));
    y = Math.max(0, Math.min(h - 1.001, y));
    var i = Math.floor(x), j = Math.floor(y), k = j * w + i, fx = x - i, fy = y - j;
    return lerp(lerp(f[k], f[k + 1], fx), lerp(f[k + w], f[k + w + 1], fx), fy);
  }
  // A sheet showing part of a field (x0, y0, cw, ch, in the field's pixels) as the alpha of white.
  function creekMask(f, w, x0, y0, cw, ch) {
    var c = sheet(cw, ch), g = c.getContext("2d"), img = g.createImageData(cw, ch);
    for (var y = 0; y < ch; y++) for (var x = 0; x < cw; x++) {
      var o = (y * cw + x) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = 255;
      img.data[o + 3] = Math.round(255 * Math.max(0, Math.min(1, f[(y + y0) * w + x + x0])));
    }
    g.putImageData(img, 0, 0);
    return c;
  }
  // An opaque sheet of the picture's size in the field, coloured pixel by pixel by colour(k, out).
  function creekLayer(w, h, colour) {
    var c = sheet(w, h), g = c.getContext("2d"), img = g.createImageData(w, h), rgb = [0, 0, 0];
    for (var k = 0; k < w * h; k++) {
      colour(k, rgb);
      img.data[k * 4] = rgb[0];
      img.data[k * 4 + 1] = rgb[1];
      img.data[k * 4 + 2] = rgb[2];
      img.data[k * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  }
  // Soft noise that tiles, as a grey sheet (for trembling light) and as the alpha of white (for mist).
  function creekNoise(size, cells, seed) {
    var random = seeded(seed), lattice = [], value = new Float32Array(size * size), i, x, y;
    for (i = 0; i < 5 * cells * cells; i++) lattice.push(random());   // one octave, then one twice as fine
    function at(x, y, n, base) {
      var fx = (x / size) * n, fy = (y / size) * n, ix = Math.floor(fx), iy = Math.floor(fy);
      var tx = smooth(fx - ix), ty = smooth(fy - iy), x1 = (ix + 1) % n, y1 = (iy + 1) % n;
      return lerp(lerp(lattice[base + iy * n + ix], lattice[base + iy * n + x1], tx),
                  lerp(lattice[base + y1 * n + ix], lattice[base + y1 * n + x1], tx), ty);
    }
    var low = 1, high = 0;
    for (y = 0; y < size; y++) for (x = 0; x < size; x++) {
      var v = 0.65 * at(x, y, cells, 0) + 0.35 * at(x, y, cells * 2, cells * cells);
      value[y * size + x] = v;
      low = Math.min(low, v);
      high = Math.max(high, v);
    }
    var grey = sheet(size, size), mist = sheet(size, size);
    var gi = grey.getContext("2d").createImageData(size, size), mi = mist.getContext("2d").createImageData(size, size);
    for (i = 0; i < size * size; i++) {
      var u = (value[i] - low) / (high - low);
      gi.data[i * 4] = gi.data[i * 4 + 1] = gi.data[i * 4 + 2] = Math.round(64 + 128 * u);
      gi.data[i * 4 + 3] = 255;
      mi.data[i * 4] = mi.data[i * 4 + 1] = mi.data[i * 4 + 2] = 255;
      mi.data[i * 4 + 3] = Math.round(255 * smooth(u));
    }
    grey.getContext("2d").putImageData(gi, 0, 0);
    mist.getContext("2d").putImageData(mi, 0, 0);
    return { grey: grey, mist: mist };
  }
  // A small sheet for one effect over the box (u0, v0)-(u1, v1) of the picture, at a scale of its pixels.
  function creekScratch(picture, box, scale) {
    var c = sheet((box[1] - box[0]) * picture.naturalWidth * scale, (box[3] - box[2]) * picture.naturalHeight * scale);
    return { sheet: c, g: c.getContext("2d"), box: box };
  }
  // Fill a scratch sheet with a pattern moved to (x, y) and scaled, turned by angle, composited by op.
  function creekPattern(s, pattern, x, y, sx, sy, angle, op, alpha) {
    pattern.setTransform(new DOMMatrix().translate(x, y).rotate(angle || 0).scale(sx, sy));
    s.g.globalCompositeOperation = op;
    s.g.globalAlpha = alpha === undefined ? 1 : alpha;
    s.g.fillStyle = pattern;
    s.g.fillRect(0, 0, s.sheet.width, s.sheet.height);
    s.g.globalAlpha = 1;
  }
  function creekMaskOff(s, mask) {   // keep a scratch sheet only where its mask is
    s.g.globalCompositeOperation = "destination-in";
    s.g.drawImage(mask, 0, 0, s.sheet.width, s.sheet.height);
    s.g.globalCompositeOperation = "source-over";
  }
  function creekPut(s, view, op, alpha) {   // lay a scratch sheet over its box of the picture
    var b = s.box;
    ctx.globalCompositeOperation = op;
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.drawImage(s.sheet, view.x + b[0] * view.w, view.y + b[2] * view.h, (b[1] - b[0]) * view.w, (b[3] - b[2]) * view.h);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  function creekPrepare(picture) {
    var px = pixelsOf(picture, 480), w = px.width, h = px.height, n = w * h, d = px.data;
    var PW = picture.naturalWidth, PH = picture.naturalHeight;
    var R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n);
    var lum = new Float32Array(n), sat = new Float32Array(n), U = new Float32Array(n), V = new Float32Array(n);
    var k;
    for (k = 0; k < n; k++) {
      R[k] = d[k * 4]; G[k] = d[k * 4 + 1]; B[k] = d[k * 4 + 2];
      lum[k] = 0.299 * R[k] + 0.587 * G[k] + 0.114 * B[k];
      var top = Math.max(R[k], G[k], B[k]);
      sat[k] = (top - Math.min(R[k], G[k], B[k])) / (top + 1);
      U[k] = ((k % w) + 0.5) / w;
      V[k] = (Math.floor(k / w) + 0.5) / h;
    }
    // the walker, kept out of every effect near him
    function walker(k) {
      var dx = (U[k] - 0.75) / 0.024, dy = (V[k] - 0.395) / 0.058;
      return creekStep(1, 1.6, Math.sqrt(dx * dx + dy * dy));
    }

    // The water: the outline, less the stones, drawn once and read back; then kept to the colours of
    // water (pale, blue, or the gold of reflections), which leaves out moss, ferns and flowers.
    var outline = sheet(w, h), og = outline.getContext("2d", { willReadFrequently: true });
    og.fillStyle = "#fff";
    og.beginPath();
    CREEK_WATER.forEach(function (p, i) { if (i) og.lineTo(p[0] * w, p[1] * h); else og.moveTo(p[0] * w, p[1] * h); });
    og.closePath();
    og.fill();
    og.globalCompositeOperation = "destination-out";
    CREEK_STONES.forEach(function (s) {
      og.beginPath();
      og.ellipse(((s[0] + s[1]) / 2) * w, ((s[2] + s[3]) / 2) * h, ((s[1] - s[0]) / 2) * w, ((s[3] - s[2]) / 2) * h, 0, 0, 6.2832);
      og.fill();
    });
    var od = og.getImageData(0, 0, w, h).data, outlined = new Float32Array(n);
    for (k = 0; k < n; k++) outlined[k] = od[k * 4 + 3] / 255;
    var water = creekBlur(outlined, w, h, 1);
    for (k = 0; k < n; k++) water[k] *= creekStep(0.55, 0.45, sat[k]);
    water = creekBlur(water, w, h, 1);

    // The sunlit places: bright and warm; below the trees, not the white flowers nor the bluebells.
    var sunlit = new Float32Array(n);
    for (k = 0; k < n; k++) {
      sunlit[k] = creekStep(160, 205, lum[k]) * creekStep(0, 25, R[k] - B[k]) * (V[k] < 0.45 ? 1 : creekStep(0.12, 0.2, sat[k]));
    }
    sunlit = creekBlur(sunlit, w, h, 1);

    // The shafts: a band about 44 degrees from the vertical, from (0.62, 0.05) down to (0.33, 0.50),
    // and within it the painted streaks, found by smoothing the haze along the shafts and keeping what
    // stands brighter than its surroundings.
    var ax = 0.62 * PW, ay = 0.05 * PH, bx = 0.33 * PW, by = 0.5 * PH, len = Math.hypot(bx - ax, by - ay);
    var dx = (bx - ax) / len, dy = (by - ay) / len;
    var band = new Float32Array(n), haze = new Float32Array(n), along = new Float32Array(n);
    for (k = 0; k < n; k++) {
      var X = U[k] * PW - ax, Y = V[k] * PH - ay, a = X * dx + Y * dy, c = Math.abs(X * dy - Y * dx);
      band[k] = creekStep(-80, 40, a) * creekStep(len + 120, len - 60, a) * creekStep(260, 140, c) * creekStep(0.5, 0.44, V[k]);
      haze[k] = lum[k] * creekStep(0.45, 0.25, sat[k]);
    }
    for (k = 0; k < n; k++) {
      if (V[k] > 0.56) { along[k] = haze[k]; continue; }   // below the shafts, nothing to smooth
      var sum = 0, kx = k % w, ky = Math.floor(k / w);
      for (var t = -18; t <= 18; t += 3) sum += creekAt(haze, w, h, kx + t * dx, ky + t * dy);
      along[k] = sum / 13;
    }
    var around = creekBlur(along, w, h, 8), streak = new Float32Array(n), broad = new Float32Array(n), most = 0;
    for (k = 0; k < n; k++) {
      streak[k] = band[k] * creekStep(0, 14, along[k] - around[k]) * creekStep(150, 190, lum[k]);
      broad[k] = band[k] * creekStep(160, 205, lum[k]) * creekStep(0.42, 0.22, sat[k]);
    }
    streak = creekBlur(streak, w, h, 1);
    for (k = 0; k < n; k++) most = Math.max(most, streak[k]);
    for (k = 0; k < n; k++) streak[k] = Math.min(1, (1.4 * streak[k]) / Math.max(most, 1e-6));
    broad = creekBlur(broad, w, h, 3);
    var beam = new Float32Array(n);
    for (k = 0; k < n; k++) beam[k] = Math.min(1, 0.75 * streak[k] + 0.45 * broad[k]);

    // The sunlit leaves of the canopy: bright yellow-greens above the banks.
    var leaf = new Float32Array(n);
    for (k = 0; k < n; k++) {
      leaf[k] = creekStep(0.4, 0.33, V[k]) * creekStep(125, 170, lum[k]) * creekStep(0.18, 0.3, sat[k]) *
        creekStep(8, 30, G[k] - B[k]) * creekStep(-40, -10, G[k] - R[k]) * walker(k);
    }
    leaf = creekBlur(leaf, w, h, 1);

    // The far haze where the creek dissolves, without the walker; and its colour.
    var mist = new Float32Array(n), mr = 0, mg = 0, mb = 0, mw = 0;
    for (k = 0; k < n; k++) {
      var ex = (U[k] - 0.665) / 0.09, ey = (V[k] - 0.345) / 0.1;
      mist[k] = creekStep(1, 0.55, Math.sqrt(ex * ex + ey * ey)) * creekStep(170, 215, lum[k]) * creekStep(0.24, 0.1, sat[k]) * walker(k);
      mr += mist[k] * R[k]; mg += mist[k] * G[k]; mb += mist[k] * B[k]; mw += mist[k];
    }
    mist = creekBlur(mist, w, h, 2);

    // The white water of the rapids.
    var rapids = new Float32Array(n);
    for (k = 0; k < n; k++) {
      rapids[k] = outlined[k] * creekStep(0.38, 0.42, V[k]) * creekStep(0.56, 0.52, V[k]) * creekStep(175, 215, lum[k]) * creekStep(0.26, 0.12, sat[k]);
    }
    rapids = creekBlur(rapids, w, h, 1);

    // Where glints may come: the warm, bright reflections, with the colour beneath each.
    var spots = [];
    for (k = 0; k < n; k++) {
      var inside = CREEK_GLINTS.some(function (b) { return U[k] > b[0] && U[k] < b[1] && V[k] > b[2] && V[k] < b[3]; });
      if (inside && water[k] * creekStep(150, 185, lum[k]) * creekStep(10, 35, (R[k] + G[k]) / 2 - B[k]) > 0.5) {
        spots.push({ u: U[k], v: V[k], warmth: R[k] - B[k], colour: [R[k], G[k], B[k]] });
      }
    }
    // glints take one of four tints, from the coolest reflections to the warmest
    spots.sort(function (p, q) { return p.warmth - q.warmth; });
    var tints = [];
    for (var q = 0; q < 4; q++) {
      var part = spots.slice(Math.floor((q * spots.length) / 4), Math.floor(((q + 1) * spots.length) / 4)), avg = [0, 0, 0];
      part.forEach(function (p) { avg[0] += p.colour[0]; avg[1] += p.colour[1]; avg[2] += p.colour[2]; });
      avg = avg.map(function (c) { return c / Math.max(1, part.length); });
      tints.push(tinted(flakeSprite, rgba(mix(avg, [255, 250, 236], 0.35))));
      part.forEach(function (p) { p.tint = q; });
    }

    // The two layers of the sun. Under a veil the sunlit places and the shafts take on a cooler, dimmer
    // colour while the shade keeps its own; in a brighter spell the shafts, and a little the sunlit
    // places, lighten in their own warm colours.
    var veil = creekLayer(w, h, function (k, out) {
      var m = Math.min(1, sunlit[k] + 0.7 * beam[k]);
      out[0] = 252 - m * 88; out[1] = 253 - m * 82; out[2] = 254 - m * 56;
    });
    var glow = creekLayer(w, h, function (k, out) {
      var m = Math.min(1, 0.9 * beam[k] + 0.25 * sunlit[k]);
      out[0] = m * lerp(R[k], 255, 0.55); out[1] = m * lerp(G[k], 240, 0.55); out[2] = m * lerp(B[k], 200, 0.55);
    });

    var noise = creekNoise(256, 16, 1093);
    var top = Math.round(CREEK_POOL * h);
    creek = {
      picture: picture,
      water: creekMask(water, w, 0, top, w, h - top),
      veil: veil,
      glow: glow,
      beam: broad, w: w, h: h,
      spots: spots, tints: tints,
      mistColour: rgba([mr / mw, mg / mw, mb / mw]),
      // a sheet as large as the pool in the picture's own pixels, for the wavering reflections
      pool: sheet(PW, PH - Math.round(CREEK_POOL * PH)),
      leaves: creekScratch(picture, [0, 1, 0, 0.4], 1 / 6),
      haze: creekScratch(picture, [0.56, 0.78, 0.22, 0.46], 1 / 4),
      rapids: creekScratch(picture, [0.4, 0.7, 0.41, 0.55], 1 / 2),
      glints: [], due: 0, motes: [],
    };
    creek.leafMask = creekMask(leaf, w, 0, 0, w, Math.round(0.4 * h));
    creek.mistMask = creekMask(mist, w, Math.round(0.56 * w), Math.round(0.22 * h), Math.round(0.22 * w), Math.round(0.24 * h));
    creek.rapidsMask = creekMask(rapids, w, Math.round(0.4 * w), Math.round(0.41 * h), Math.round(0.3 * w), Math.round(0.14 * h));
    creek.leaves.pattern = [creek.leaves.g.createPattern(noise.grey, "repeat"), creek.leaves.g.createPattern(noise.grey, "repeat")];
    creek.haze.pattern = [creek.haze.g.createPattern(noise.mist, "repeat"), creek.haze.g.createPattern(noise.mist, "repeat")];
    creek.rapids.pattern = [creek.rapids.g.createPattern(noise.mist, "repeat"), creek.rapids.g.createPattern(noise.mist, "repeat")];
    creek.poolG = creek.pool.getContext("2d");

    // Glints already shining and motes already drifting, so that the first frame, and a still one, is whole.
    for (var i = 0; i < 40; i++) creek.glints.push({ age: 1, life: 0 });
    for (i = 0; i < 16; i++) creekGlint(creekRandom() * 0.9);
    for (i = 0; i < 26; i++) creek.motes.push(creekMote({}, creekRandom()));
  }

  function creekGlint(age) {
    for (var i = 0; i < creek.glints.length; i++) {
      var g = creek.glints[i];
      if (g.age < g.life) continue;
      var spot = creek.spots[Math.floor(creekRandom() * creek.spots.length)];
      g.u = spot.u + (creekRandom() - 0.5) / 480;
      g.v = spot.v + (creekRandom() - 0.5) / 320;
      g.tint = spot.tint;
      g.life = 0.6 + 0.6 * creekRandom();
      g.age = age * g.life;
      g.size = 0.8 + 0.7 * creekRandom();
      g.peak = 0.6 + 0.4 * creekRandom();
      return;
    }
  }

  // A mote placed somewhere in the shafts; old is how far it is through its first appearance.
  function creekMote(m, old) {
    for (var tries = 0; tries < 30; tries++) {   // somewhere the shafts are, more often where they are brighter
      m.u = 0.3 + 0.4 * creekRandom();
      m.v = 0.08 + 0.42 * creekRandom();
      if (creekRandom() < creekAt(creek.beam, creek.w, creek.h, m.u * creek.w - 0.5, m.v * creek.h - 0.5)) break;
    }
    m.size = 1.6 + 2.2 * Math.pow(creekRandom(), 2);     // radius, in pixels of the picture
    m.rise = 2 + 3 * creekRandom();                       // pixels of the picture a second
    m.drift = (creekRandom() - 0.5) * 3;
    m.phase = creekRandom() * 6.28;
    m.pace = 0.15 + 0.2 * creekRandom();
    m.age = old * 20;
    return m;
  }

  LIGHTS.creek = {
    ground: "#8e977c",
    // up the creek toward the walker and the haze; on a phone held upright, a third of the width shows
    approach: [[0, 0.5, 0.52, 1.03], [1, 0.62, 0.44, 1.15]],
    tall: [[0, 0.4, 0.52, 1.0], [1, 0.66, 0.46, 1.06]],
    prepare: creekPrepare,
    resize: function () {
      // the soft darkening at the edges, made once for this size of window
      creek.vignette = ctx.createRadialGradient(W / 2, H * 0.5, Math.min(W, H) * 0.42, W / 2, H * 0.5, Math.max(W, H) * 0.8);
      creek.vignette.addColorStop(0, "rgba(24,40,52,0)");
      creek.vignette.addColorStop(1, "rgba(24,40,52,0.12)");
    },
    step: function (dt) {
      if (!creek) return;
      var sun = creekSun(time), i;
      // glints: ten to thirty at once, more when the sun is out, each lasting 0.6 to 1.2 seconds
      for (i = 0; i < creek.glints.length; i++) creek.glints[i].age += dt;
      creek.due += ((10 + 20 * creekStep(0.82, 1.12, sun)) / 0.9) * dt;
      while (creek.due >= 1) { creekGlint(0); creek.due -= 1; }
      // motes rise slowly and drift with the wind; one that leaves the shafts comes back elsewhere
      var wind = creekWind(time);
      for (i = 0; i < creek.motes.length; i++) {
        var m = creek.motes[i];
        m.age += dt;
        m.v -= (m.rise * dt) / creek.picture.naturalHeight;
        m.u += ((m.drift + 3 * (wind - 0.4)) * dt) / creek.picture.naturalWidth;
        if (m.v < 0.04 || m.u < 0.26 || m.u > 0.74) creekMote(m, 0);
      }
    },
    draw: function (view) {
      var picture = creek.picture, PW = picture.naturalWidth, PH = picture.naturalHeight, scale = view.w / PW;
      var k, u, a, s;

      // The pool: its rows redrawn from the picture, each shifted sideways by a little, then kept to
      // the water, so that the reflections waver and the stones and banks stay where they are.
      var top = Math.round(CREEK_POOL * PH), pg = creek.poolG;
      pg.clearRect(0, 0, PW, PH - top);
      for (var row = top; row < PH; row += 2) {
        var v = (row + 1) / PH;
        pg.drawImage(picture, 0, row, PW, 2, creekRipple(v, time, creekWind(time - (v - CREEK_POOL) * 6)), row - top, PW, 2);
      }
      pg.globalCompositeOperation = "destination-in";
      pg.drawImage(creek.water, 0, 0, PW, PH - top);
      pg.globalCompositeOperation = "source-over";
      ctx.drawImage(creek.pool, view.x, view.y + view.h * (top / PH), view.w, view.h * (1 - top / PH));

      // The rapids: a soft shimmer of white water moving down the stream.
      var r = creek.rapids;
      r.g.globalCompositeOperation = "source-over";
      r.g.fillStyle = "rgb(246,248,252)";
      r.g.fillRect(0, 0, r.sheet.width, r.sheet.height);
      creekPattern(r, r.pattern[0], -time * 9, time * 2, 0.9, 0.22, 13, "destination-in");
      creekPattern(r, r.pattern[1], 40 - time * 6, 20 + time * 1.4, 0.6, 0.18, 13, "destination-in");
      creekMaskOff(r, creek.rapidsMask);
      creekPut(r, view, "screen", 0.55 + 0.25 * creekWind(time));

      // The sunlit leaves tremble a little in the wind: their brightness, never their place. The
      // wind spreads from the far end of the creek outward.
      var l = creek.leaves;
      var sway = 12 * wander(time / 9, 61);   // so that the drift of the trembling never settles into a beat
      creekPattern(l, l.pattern[0], time * 5 + sway, time * 1.5, 0.22, 0.22, 0, "copy");
      creekPattern(l, l.pattern[1], 30 - time * 4 - sway, 60 + time * 2.5, 0.17, 0.17, 0, "source-over", 0.5);
      creekMaskOff(l, creek.leafMask);
      ctx.globalCompositeOperation = "soft-light";
      for (k = 0; k < CREEK_BANDS; k++) {
        u = (k + 0.5) / CREEK_BANDS;
        ctx.globalAlpha = 0.1 + 0.5 * creekWind(time - Math.abs(u - 0.65) * 6);
        s = l.sheet.width / CREEK_BANDS;
        ctx.drawImage(l.sheet, k * s, 0, s, l.sheet.height, view.x + (k / CREEK_BANDS) * view.w, view.y, view.w / CREEK_BANDS, 0.4 * view.h);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";

      // The far haze breathes and drifts, and gathers a little toward the end of the music.
      var hz = creek.haze;
      hz.g.globalCompositeOperation = "source-over";
      hz.g.fillStyle = creek.mistColour;
      hz.g.fillRect(0, 0, hz.sheet.width, hz.sheet.height);
      creekPattern(hz, hz.pattern[0], time * 1.2, 10, 0.5, 0.35, 0, "destination-in");
      creekPattern(hz, hz.pattern[1], 50 - time * 0.7, 30 + time * 0.3, 0.7, 0.45, 0, "destination-in");
      creekMaskOff(hz, creek.mistMask);
      creekPut(hz, view, "screen", 0.4 + 0.2 * wander(time / 15, 51) + 0.25 * smooth((progress - 0.7) / 0.3));

      // The sun, band by band across the picture, so that a veil can be seen to cross it from the
      // right: under a veil the cool layer multiplies the sunlit places; in a bright spell the warm
      // layer lightens the shafts.
      var lw = creek.veil.width / CREEK_BANDS;
      for (k = 0; k < CREEK_BANDS; k++) {
        u = (k + 0.5) / CREEK_BANDS;
        s = creekSun(time - (1 - u) * 4);
        a = s < 1 ? (1 - s) * 2.4 : (s - 1) * 2;
        if (a < 0.004) continue;
        ctx.globalCompositeOperation = s < 1 ? "multiply" : "screen";
        ctx.globalAlpha = Math.min(1, a);
        ctx.drawImage(s < 1 ? creek.veil : creek.glow, k * lw, 0, lw, creek.veil.height, view.x + (k / CREEK_BANDS) * view.w, view.y, view.w / CREEK_BANDS, view.h);
      }
      ctx.globalAlpha = 1;

      // Glints on the warm reflections, each in the colour of the water beneath it, a little larger nearer.
      var sun = creekSun(time);
      ctx.globalCompositeOperation = "screen";
      for (k = 0; k < creek.glints.length; k++) {
        var g = creek.glints[k];
        if (g.age >= g.life) continue;
        a = Math.sin((Math.PI * g.age) / g.life);
        ctx.globalAlpha = g.peak * a * a * creekStep(0.7, 1.05, sun);
        var p = view.at(g.u, g.v), gw = (2.6 + 4 * (g.v - 0.5)) * g.size * scale, gh = gw * 0.38;
        ctx.drawImage(creek.tints[g.tint], p[0] - gw, p[1] - gh, gw * 2, gh * 2);
      }

      // Motes in the shafts, each showing only as much as the shaft where it is, and the sun.
      for (k = 0; k < creek.motes.length; k++) {
        var m = creek.motes[k];
        var mu = m.u + (6 * Math.sin(time * m.pace + m.phase)) / PW, mv = m.v + (3 * Math.sin(time * m.pace * 0.7 + m.phase * 2)) / PH;
        a = creekAt(creek.beam, creek.w, creek.h, mu * creek.w - 0.5, mv * creek.h - 0.5) * creekStep(0.75, 1.1, sun) * smooth(m.age / 4);
        if (a < 0.01) continue;
        ctx.globalAlpha = Math.min(1, 0.9 * a);
        var mp = view.at(mu, mv), ms = m.size * 2.2 * scale;
        ctx.drawImage(flakeSprite, mp[0] - ms, mp[1] - ms, ms * 2, ms * 2);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";

      ctx.fillStyle = creek.vignette;
      ctx.fillRect(0, 0, W, H);
    },
  };


  // The lane in the old village: early sun on timber walls and stone paving,
  // a young woman resting in a doorway beside a shaft of light. The picture is relit, never redrawn.
  // Two slow signals make its weather: the sun, which breathes, and the wind, which now and then
  // gusts down the lane from left to right. The wind sets the sunflecks on the walls and the paving
  // and the sunlit leaves flickering; the sun breathes in the shaft by the doorway, where motes rise.
  // Over the music the morning warms to its fullest gold at the return of the opening theme, and
  // settles to a softer warmth for the close.
  //
  // All the light is worked out once, from the picture's own pixels, as layers at a modest size
  // (LANE_W across). Each frame then makes two small sheets from them, one of light added and one of
  // shade, and lays each over the picture in a single pass.

  var LANE_W = 768;                    // the size of the light layers, in pixels across the picture
  var LANE_GW = 48, LANE_GH = 32;      // the flicker of the sunflecks is set cell by cell on this grid
  var LANE_FLECK = 0.12;               // how much a sunfleck brightens or dims at the most

  // What must never flicker or glow: the doves and the bird on the ridge, the rooster, the hens and
  // the chick. Centre and radii, in fractions of the picture.
  var LANE_SPARE = [
    [0.272, 0.566, 0.024, 0.034], [0.330, 0.548, 0.026, 0.036], [0.470, 0.766, 0.026, 0.036],
    [0.280, 0.205, 0.015, 0.02], [0.527, 0.840, 0.034, 0.036], [0.448, 0.858, 0.027, 0.04],
    [0.506, 0.885, 0.025, 0.036], [0.463, 0.906, 0.017, 0.022],
  ];
  // The lanterns: centre and radius, in fractions of the picture's width.
  var LANE_LANTERNS = [
    [0.106, 0.235, 0.042], [0.865, 0.345, 0.028], [0.735, 0.405, 0.023], [0.378, 0.415, 0.015],
    [0.398, 0.515, 0.017], [0.688, 0.545, 0.016], [0.622, 0.555, 0.014], [0.499, 0.545, 0.011],
    [0.412, 0.49, 0.008], [0.458, 0.55, 0.008], [0.437, 0.545, 0.008], [0.417, 0.557, 0.008],
  ];
  // Where the sunflecks are flickered, and where shade may fall on them: walls, paving, leaves, shrub.
  var LANE_FLECK_BOXES = [[0.76, 1.0, 0.22, 0.78], [0.38, 0.82, 0.66, 1.0], [0.20, 0.50, 0.0, 0.11], [0.08, 0.23, 0.55, 0.88]];

  var lane = null;                     // the layers and sheets, once the picture has come
  var laneTrail = [], laneLeaves = 0;  // how far the leaves have stirred, kept for the last seconds
  var laneShade = 1, lanePlayed = 0;   // how much of the soft shade beneath the caption is shown

  // 1 inside the box (u0..u1, v0..v1), falling softly to 0 over a margin `soft` at its edges.
  function laneBox(u, v, u0, u1, v0, v1, soft) {
    return smooth((u - u0) / soft) * smooth((u1 - u) / soft) * smooth((v - v0) / soft) * smooth((v1 - v) / soft);
  }
  // 0 on the birds (and, when asked, on the lanterns and their tassels), 1 away from them.
  function laneSpare(u, v, lanterns) {
    var keep = 1;
    for (var k = 0; k < LANE_SPARE.length; k++) {
      var s = LANE_SPARE[k], du = (u - s[0]) / s[2], dv = (v - s[1]) / s[3];
      keep *= smooth((Math.sqrt(du * du + dv * dv) - 1) / 0.6);
    }
    for (k = 0; lanterns && k < LANE_LANTERNS.length; k++) {
      var l = LANE_LANTERNS[k], lu = (u - l[0]) / (1.2 * l[2]), lv = (v - l[1] - 0.9 * l[2]) / (3.6 * l[2]);
      keep *= smooth((Math.sqrt(lu * lu + lv * lv) - 1) / 0.4);
    }
    return keep;
  }
  // A soft blur of a field of numbers (two rounds of a box of half-width r, along rows, then columns).
  function laneBlur(src, w, h, r) {
    var a = new Float32Array(src), b = new Float32Array(w * h);
    for (var round = 0; round < 2; round++) {
      laneBoxPass(a, b, w, h, r, true);
      laneBoxPass(b, a, w, h, r, false);
    }
    return a;
  }
  function laneBoxPass(src, dst, w, h, r, rows) {
    var lines = rows ? h : w, len = rows ? w : h, step = rows ? 1 : w, stride = rows ? w : 1;
    for (var l = 0; l < lines; l++) {
      var base = l * stride, sum = 0;
      for (var k = -r; k <= r; k++) sum += src[base + Math.min(len - 1, Math.max(0, k)) * step];
      for (var j = 0; j < len; j++) {
        dst[base + j * step] = sum / (2 * r + 1);
        sum += src[base + Math.min(len - 1, j + r + 1) * step] - src[base + Math.max(0, j - r) * step];
      }
    }
  }
  function laneCanvas(w, h, rgba) {
    var c = sheet(w, h), g = c.getContext("2d"), img = g.createImageData(w, h);
    img.data.set(rgba);
    g.putImageData(img, 0, 0);
    return c;
  }

  // The weather. The wind is mostly light, with now and then a gust; the sun breathes slowly.
  function laneWind(t) {
    var gust = Math.max(0, wander(t / 4.3, 62));
    return 0.3 + 0.15 * wander(t / 13, 61) + 1.1 * gust * gust * gust;
  }
  function laneSun(t) { return 0.6 * wander(t / 19, 71) + 0.4 * wander(t / 7.7, 72); }

  // How far the leaves had stirred at an earlier moment, so that a gust reaches the right side of
  // the lane a little after the left.
  function laneLeavesAt(t) {
    var k = laneTrail.length - 1;
    if (k < 0) return 0.5 * t;
    while (k > 0 && laneTrail[k - 1][0] > t) k--;
    var a = laneTrail[Math.max(0, k - 1)], b = laneTrail[k];
    if (t <= a[0]) return a[1] - 0.5 * (a[0] - t);
    if (t >= b[0]) return b[1];
    return lerp(a[1], b[1], (t - a[0]) / (b[0] - a[0]));
  }

  // The morning over the music. It warms through the opening and the development, is fullest gold
  // from the return of the opening theme (about 3:05) through the climax that follows it (about
  // 4:55), and settles through the hush near 5:40 into a softer warmth for the close.
  function laneGold(p) {
    if (p < 0.46) return smooth(p / 0.46);
    if (p < 0.74) return 1;
    return lerp(1, 0.55, smooth((p - 0.74) / 0.14));
  }
  // The music's loudness averaged over about nine seconds, so that the light follows the larger
  // swells and never the phrases.
  function laneSwell() {
    var n = swellData.length;
    if (!n) return 0.5;
    var sum = 0;
    for (var k = -4; k <= 4; k += 2) {
      var at = Math.max(0, Math.min(n - 1, progress * n - 0.5 + k)), i = Math.floor(at);
      sum += lerp(swellData[i], swellData[Math.min(i + 1, n - 1)], at - i) / 9;
    }
    return sum / 5;
  }

  function lanePrepare(picture) {
    var px = pixelsOf(picture, LANE_W), w = px.width, h = px.height, d = px.data, n = w * h;
    var lum = new Float32Array(n);
    for (var i = 0; i < n; i++) lum[i] = (0.3 * d[4 * i] + 0.59 * d[4 * i + 1] + 0.11 * d[4 * i + 2]) / 255;
    var near = laneBlur(lum, w, h, 6);    // the sunflecks are what stands out from this
    var wide = laneBlur(lum, w, h, 18);   // and the rays of the shaft from this
    var up = new Uint8ClampedArray(4 * n), down = new Uint8ClampedArray(4 * n);
    var sunlit = new Uint8ClampedArray(4 * n), shaft = new Uint8ClampedArray(4 * n);
    var beam = new Float32Array(n), flecked = new Float32Array(n), land = new Uint8ClampedArray(4 * n);

    // Light is added in the colour already there, tinted, and never so much that a channel reaches
    // white: `tint` writes that colour into a layer, scaled down evenly where the picture is too
    // bright to take the full amount `most` (the layer's greatest strength) without clipping.
    function tint(layer, i, r, g, b, most, alpha) {
      var room = Math.min(1, 0.9 * (255 - Math.max(r, g, b)) / (most * Math.max(r, g, b, 1)));
      layer[4 * i] = r * room; layer[4 * i + 1] = g * room; layer[4 * i + 2] = b * room;
      layer[4 * i + 3] = 255 * alpha;
    }

    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        i = y * w + x;
        var u = (x + 0.5) / w, v = (y + 0.5) / h;
        var r = d[4 * i], g = d[4 * i + 1], b = d[4 * i + 2];
        var warm = (r - b) / 255, leafy = (Math.min(r, g) - b) / 255;
        var spare = laneSpare(u, v);

        // Sunflecks: where the picture is brighter than its surroundings, warm on the walls and the
        // paving, yellow-green on the leaves and the shrub, which flicker more faintly.
        var stands = smooth((lum[i] - near[i] - 0.008) / 0.08);
        var stone = Math.max(laneBox(u, v, 0.77, 1.01, 0.23, 0.77, 0.03), laneBox(u, v, 0.39, 0.81, 0.67, 1.01, 0.04));
        var leaf = Math.max(laneBox(u, v, 0.21, 0.49, -0.01, 0.10, 0.02), laneBox(u, v, 0.09, 0.22, 0.56, 0.87, 0.02));
        var fleck = spare * laneSpare(u, v, true) * stands * (stone * smooth((warm - 0.05) / 0.15) +
          0.6 * leaf * smooth((leafy - 0.1) / 0.15) * smooth((lum[i] - 0.35) / 0.25));
        flecked[i] = fleck;
        tint(up, i, r, g, b, LANE_FLECK, fleck);
        down[4 * i + 3] = 255 * fleck;

        // The sunlit surfaces, warm and bright, which the sun and the morning's gold lift.
        var lit = smooth((lum[i] - 0.38) / 0.4) * smooth((warm - 0.03) / 0.2);
        tint(sunlit, i, r, g * 0.88, b * 0.66, 0.25, lit);

        // The shaft beside the doorway: its warm rays and painted motes, against the dark door.
        beam[i] = laneBox(u, v, 0.285, 0.39, 0.50, 0.71, 0.025) * spare *
          smooth((lum[i] - wide[i]) / 0.12) * smooth((warm - 0.03) / 0.15);
        tint(shaft, i, r, g * 0.92, b * 0.76, 0.25, beam[i]);

        // Everything but the sky, which the colour of the morning leaves as it is.
        var sky = laneBox(u, v, 0.36, 0.87, -0.1, 0.47, 0.02) * smooth(((b - r) / 255 - 0.06) / 0.12);
        land[4 * i] = land[4 * i + 1] = land[4 * i + 2] = 255;
        land[4 * i + 3] = 255 * (1 - sky);
      }
    }

    // The lanterns: a warmth deep in the red paper, strongest at the middle of each.
    var glow = new Uint8ClampedArray(4 * n);
    LANE_LANTERNS.forEach(function (l) {
      var rx = l[2] * w, cx = l[0] * w, cy = l[1] * h;
      for (var y = Math.max(0, Math.floor(cy - rx)); y < Math.min(h, Math.ceil(cy + rx)); y++) {
        for (var x = Math.max(0, Math.floor(cx - rx)); x < Math.min(w, Math.ceil(cx + rx)); x++) {
          var i = y * w + x, dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / rx;
          var red = smooth(((d[4 * i] - d[4 * i + 1]) / 255 - 0.15) / 0.2);
          var a = red * Math.pow(smooth(1 - dist), 1.5);
          if (a * 255 <= glow[4 * i + 3]) continue;
          // toward orange, as a light deep inside red paper would turn it
          glow[4 * i] = Math.min(d[4 * i], 0.9 * (255 - d[4 * i]) / 0.12);
          glow[4 * i + 1] = Math.min(d[4 * i + 1] * 0.6 + 60, 0.9 * (255 - d[4 * i + 1]) / 0.12);
          glow[4 * i + 2] = d[4 * i + 2] * 0.3; glow[4 * i + 3] = 255 * a;
        }
      }
    });

    lane = {
      w: w, h: h,
      up: laneCanvas(w, h, up), down: laneCanvas(w, h, down), sunlit: laneCanvas(w, h, sunlit),
      shaft: laneCanvas(w, h, shaft), glow: laneCanvas(w, h, glow), land: laneCanvas(w, h, land),
      beam: laneBlur(beam, w, h, 3),            // for the motes: how much light there is where each one is
      // this frame's flicker, one cell for each part of the grid: how much each fleck brightens, and dims
      flickUp: sheet(LANE_GW, LANE_GH), flickDown: sheet(LANE_GW, LANE_GH),
      light: sheet(w, h), shade: sheet(w, h), flecks: sheet(w, h), tone: sheet(w / 2, h / 2),   // this frame's sheets
      cells: [], motes: [], sprite: tinted(flakeSprite, "rgb(255,226,168)"),
    };
    // The cells of the grid that lie on sunflecks, with a margin, each with its own seeds.
    var fleckTotal = laneBlur(flecked, w, h, 12);
    for (var cy = 0; cy < LANE_GH; cy++) {
      for (var cx = 0; cx < LANE_GW; cx++) {
        var at = Math.floor((cy + 0.5) / LANE_GH * h) * w + Math.floor((cx + 0.5) / LANE_GW * w);
        if (fleckTotal[at] > 0.002) lane.cells.push({ x: cx, y: cy, seed: 1000 + cy * LANE_GW + cx, broad: 9000 + Math.floor(cy / 4) * 16 + Math.floor(cx / 4) });
      }
    }
    var random = seeded(110);
    for (var m = 0; m < 26; m++) lane.motes.push(laneMote(random, true));
  }

  // How much light there is at (u, v) in the shaft, from 0 to 1.
  function laneBeamAt(u, v) {
    var x = Math.max(0, Math.min(lane.w - 1, Math.floor(u * lane.w)));
    var y = Math.max(0, Math.min(lane.h - 1, Math.floor(v * lane.h)));
    return lane.beam[y * lane.w + x];
  }
  // A mote, somewhere in the shaft (or anywhere in its lower part, when one has risen out of it).
  // Its place is kept in pixels of the picture's own width (1536), its speeds in those pixels a second.
  function laneMote(random, anywhere) {
    var u, v;
    for (var k = 0; k < 60; k++) {
      u = lerp(0.29, 0.385, random());
      v = lerp(anywhere ? 0.5 : 0.62, 0.71, random());
      if (laneBeamAt(u, v) > random() * 0.7) break;
    }
    return {
      x: u * 1536, y: v * 1024, random: random,
      rise: lerp(2, 6, random()), curl: lerp(2, 6, random()), pace: 6.283 / lerp(7, 15, random()),
      phase: random() * 6.283, glint: 6.283 / lerp(2.5, 6, random()), glintPhase: random() * 6.283,
      size: lerp(1.0, 2.2, Math.pow(random(), 1.5)),
    };
  }

  // The flicker of this frame, into the two grids: how much each fleck brightens, and how much it
  // dims, from 0 (as painted) to 1 (by LANE_FLECK). Each column reads the wind of a moment ago, up to
  // 1.6 s earlier at the right, so a gust crosses the lane from left to right.
  function laneFlicker() {
    var g = lane.flickUp.getContext("2d"), s = lane.flickDown.getContext("2d"), cells = lane.cells;
    g.clearRect(0, 0, LANE_GW, LANE_GH);
    s.clearRect(0, 0, LANE_GW, LANE_GH);
    g.fillStyle = s.fillStyle = "#fff";
    var stirs = [], strengths = [];
    for (var x = 0; x < LANE_GW; x++) {
      var then = time - 1.6 * Math.max(0, Math.min(1, ((x + 0.5) / LANE_GW - 0.1) / 0.9));
      stirs.push(laneLeavesAt(then));
      strengths.push(0.45 + 0.55 * Math.min(1, laneWind(then)));
    }
    for (var k = 0; k < cells.length; k++) {
      var c = cells[k], stir = stirs[c.x];
      var n = 0.5 * wander(stir, c.seed) + 0.25 * wander(stir * 2.1, c.seed + 77777) + 0.45 * wander(stir * 0.6, c.broad);
      n = strengths[c.x] * Math.max(-1, Math.min(1, n / 0.7));   // most of the time within about two-thirds of the most
      if (n > 0) { g.globalAlpha = n; g.fillRect(c.x, c.y, 1, 1); }
      else { s.globalAlpha = -n; s.fillRect(c.x, c.y, 1, 1); }
    }
    g.globalAlpha = s.globalAlpha = 1;
  }

  LIGHTS.lane = {
    ground: "#8a7668",
    approach: [[0, 0.50, 0.55, 1.03], [1, 0.34, 0.60, 1.13]],
    tall: [[0, 0.36, 0.60, 1.0], [1, 0.29, 0.60, 1.05]],
    prepare: lanePrepare,
    resize: function () {
      // a vignette of warm dusk, and a soft shade to keep the caption readable over the bright paving
      var v = ctx.createRadialGradient(W / 2, H * 0.5, Math.min(W, H) * 0.38, W / 2, H * 0.5, Math.max(W, H) * 0.8);
      v.addColorStop(0, "rgba(46,30,24,0)");
      v.addColorStop(1, "rgba(46,30,24,1)");
      var cy = captionMiddle(), s = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      s.addColorStop(0, "rgba(40,28,24,1)");
      s.addColorStop(1, "rgba(40,28,24,0)");
      lane.vignette = v;
      lane.under = s;
      lane.captionY = cy;
    },
    step: function (dt) {
      // the leaves stir faster as the wind rises; remember the last few seconds of it
      laneLeaves += (0.25 + 0.8 * laneWind(time)) * dt;
      laneTrail.push([time, laneLeaves]);
      while (laneTrail.length > 2 && laneTrail[1][0] < time - 2.5) laneTrail.shift();
      // the caption's shade goes when the caption does, five seconds after the music starts
      var playing = document.body.classList.contains("playing");
      lanePlayed = playing ? lanePlayed + dt : 0;
      laneShade = Math.max(0, Math.min(1, laneShade + (lanePlayed > 5 ? -dt : dt) / 1.6));
      if (!lane) return;
      // the motes rise slowly with a lazy curl, nudged by the wind; one that leaves the shaft starts again below
      var drift = (laneWind(time) - 0.35) * 1.5;
      for (var k = 0; k < lane.motes.length; k++) {
        var m = lane.motes[k];
        m.y -= m.rise * dt;
        m.x += drift * dt;
        if (m.y < 0.49 * 1024 || m.x > 0.40 * 1536) lane.motes[k] = laneMote(m.random, false);
      }
    },
    draw: function (view) {
      var gold = laneGold(progress), loud = laneSwell(), sun = laneSun(time);
      var late = smooth((progress - 0.8) / 0.2), early = 1 - smooth(progress / 0.32);
      var w = lane.w, h = lane.h;
      ctx.imageSmoothingQuality = "low";

      // The sunflecks, brightened by this frame's flicker.
      laneFlicker();
      var f = lane.flecks.getContext("2d");
      f.globalCompositeOperation = "copy";
      f.drawImage(lane.up, 0, 0);
      f.globalCompositeOperation = "destination-in";
      f.drawImage(lane.flickUp, 0, 0, w, h);

      // All the light added this frame, in one sheet: the sun on lit surfaces, the shaft breathing
      // with the sun, the lanterns' late warmth, and the flecks.
      var g = lane.light.getContext("2d");
      g.globalCompositeOperation = "source-over";
      g.clearRect(0, 0, w, h);
      g.globalAlpha = Math.max(0, (0.02 + 0.10 * gold + 0.05 * loud) * (1 + 0.25 * sun));
      g.drawImage(lane.sunlit, 0, 0);
      g.globalCompositeOperation = "lighter";
      g.globalAlpha = Math.max(0, 0.10 + 0.09 * sun + 0.04 * gold);
      g.drawImage(lane.shaft, 0, 0);
      g.globalAlpha = 0.10 * smooth((progress - 0.62) / 0.3);
      if (g.globalAlpha > 0.002) g.drawImage(lane.glow, 0, 0);
      g.globalAlpha = LANE_FLECK;
      g.drawImage(lane.flecks, 0, 0);
      g.globalAlpha = 1;
      ctx.globalCompositeOperation = "lighter";
      ctx.drawImage(lane.light, view.x, view.y, view.w, view.h);

      // The shade on the flecks where this frame's flicker dims them, laid only over their boxes.
      var s = lane.shade.getContext("2d");
      s.globalCompositeOperation = "copy";
      s.drawImage(lane.down, 0, 0);
      s.globalCompositeOperation = "destination-in";
      s.drawImage(lane.flickDown, 0, 0, w, h);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = LANE_FLECK;
      LANE_FLECK_BOXES.forEach(function (box) {
        var u0 = box[0], v0 = box[2], du = box[1] - box[0], dv = box[3] - box[2];
        ctx.drawImage(lane.shade, u0 * w, v0 * h, du * w, dv * h,
          view.x + u0 * view.w, view.y + v0 * view.h, du * view.w, dv * view.h);
      });

      // The colour of the morning, in one soft-light pass over everything but the sky (grey would
      // leave the picture as it is): paler and cooler at first, gold at the return, a little dimmer
      // and softer at the close.
      var t = lane.tone.getContext("2d");
      t.globalCompositeOperation = "copy";
      t.drawImage(lane.land, 0, 0, w / 2, h / 2);
      t.globalCompositeOperation = "source-in";
      t.fillStyle = rgba([128 + 6 * early + 14 * gold - 5 * late, 128 + 9 * early + 4 * gold - 6 * late, 128 + 18 * early - 14 * gold - 7 * late]);
      t.fillRect(0, 0, w / 2, h / 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "soft-light";
      ctx.drawImage(lane.tone, view.x, view.y, view.w, view.h);

      // Motes in the shaft, glinting as they turn, seen only where the light is.
      ctx.globalCompositeOperation = "screen";
      var scale = view.w / 1536, breathe = 0.8 + 0.2 * sun;
      for (var k = 0; k < lane.motes.length; k++) {
        var m = lane.motes[k];
        var x = m.x + m.curl * Math.sin(time * m.pace + m.phase), y = m.y + 0.4 * m.curl * Math.cos(time * m.pace * 1.3 + m.phase);
        var lit = laneBeamAt(x / 1536, y / 1024);
        var glint = Math.pow(0.5 + 0.5 * Math.sin(time * m.glint + m.glintPhase), 4);
        var a = (0.12 + 0.88 * smooth(lit / 0.5)) * (0.15 + 0.85 * glint) * breathe *
          smooth((y / 1024 - 0.49) / 0.03) * smooth((0.71 - y / 1024) / 0.03);
        if (a < 0.01) continue;
        ctx.globalAlpha = Math.min(1, a);
        var r = m.size * 2.6 * scale;
        ctx.drawImage(lane.sprite, view.x + x * scale - r, view.y + y * scale - r, 2 * r, 2 * r);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";

      ctx.globalAlpha = 0.16;
      ctx.fillStyle = lane.vignette;
      ctx.fillRect(0, 0, W, H);
      var shade = still ? captionShown() : laneShade;
      if (shade > 0.01) {
        // the caption's shade: the unit gradient stretched into a wide, low ellipse
        ctx.globalAlpha = 0.16 * shade;
        ctx.setTransform(dpr * 300, 0, 0, dpr * 70, dpr * W / 2, dpr * lane.captionY);
        ctx.fillStyle = lane.under;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      ctx.globalAlpha = 1;
    },
  };


  // The picture for Op. 109's third movement: a small train crossing a long bridge over still
  // water under the Milky Way, relit and nothing more. Its stars twinkle one by one; the fire in the
  // locomotive flickers, warms the foot of its smoke and sends a few sparks up toward the Milky Way;
  // light slides now and then down the painted streaks of falling starlight; the water breathes without
  // breaking its mirror; and the Milky Way gathers light through the variations, warms toward rose at
  // the climax and settles when the theme returns. Each light is taken from where the picture shows it.
  // Places are fractions of the picture's width and height.
  var BRIDGE = {
    length: 881.3,                          // seconds of the recording, to place the music's events
    band: [[0.95, 0.03], [0.47, 0.66]],     // the Milky Way's axis as painted, from the top right down to the train
    waterline: 0.775,
    cab: [0.457, 0.672],                    // the firebox, at the cab's lit window
    cabMirror: [0.457, 0.884],              // and its reflection
    smoke: [[0.443, 0.655], [0.455, 0.632], [0.476, 0.607], [0.500, 0.575], [0.522, 0.540], [0.545, 0.500]],
    windows: [0.435, 0.655, 0.575, 0.692],  // the lit windows, as [left, top, right, bottom]
    mirror: [0.435, 0.855, 0.580, 0.935],   // and their reflection
    fume: [0.420, 0.560, 0.525, 0.668],     // the foot of the smoke, which the fire lights from below
  };
  var bridge = null;   // what prepare finds in the picture
  var bridgeStarAt = null;   // when the falling star set off, on the page's own time
  var bridgeCaptionY = 0;    // the middle of the caption, found again whenever the window changes

  // How bright each pixel is, from its colour.
  function bridgeLuma(px) {
    var n = px.width * px.height, d = px.data, y = new Float32Array(n);
    for (var i = 0; i < n; i++) y[i] = 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2];
    return y;
  }
  function bridgeStep(a, b, x) { return smooth((x - a) / (b - a)); }

  // The painted streaks of falling starlight: thin vertical lines of dots. A pixel lies on one when it
  // is brighter than the sky a few pixels to either side of it, steadily, down a long stretch.
  function bridgeFindStreaks(px, luma) {
    var w = px.width, h = px.height, top = Math.round(0.655 * h);   // the sky above the bridge
    var x, y, i, rise = new Float32Array(w * top), row = new Float64Array(w + 1);
    for (y = 0; y < top; y++) {
      for (x = 0; x < w; x++) row[x + 1] = row[x] + luma[y * w + x];
      for (x = 6; x < w - 6; x++) {
        var sides = (row[x - 1] - row[x - 6] + row[x + 7] - row[x + 2]) / 10;
        rise[y * w + x] = Math.max(0, luma[y * w + x] - sides);
      }
    }
    // that rise, averaged down 81 rows
    var reach = 40, steady = new Float32Array(w * top);
    for (x = 0; x < w; x++) {
      var sum = 0;
      for (y = 0; y < reach; y++) sum += rise[y * w + x];
      for (y = 0; y < top; y++) {
        if (y + reach < top) sum += rise[(y + reach) * w + x];
        if (y - reach - 1 >= 0) sum -= rise[(y - reach - 1) * w + x];
        steady[y * w + x] = sum / (2 * reach + 1);
      }
    }
    // runs down each column where that average is strong and the strongest of its row nearby
    var runs = [];
    for (x = 10; x < w - 10; x++) {
      var start = -1, last = -1, total = 0;
      for (y = 0; y <= top; y++) {
        var on = false;
        if (y < top) {
          i = y * w + x;
          var s = steady[i];
          on = s >= 9;
          for (var k = 1; on && k <= 3; k++) on = s >= steady[i - k] && s >= steady[i + k];
        }
        if (on) {
          if (start < 0) { start = y; total = 0; }
          last = y;
          total += steady[i];
        } else if (start >= 0 && (y - last > 6 || y === top)) {
          if (last - start > 60) runs.push({ x: x, top: start, bottom: last, strength: total / (last - start + 1) });
          start = -1;
        }
      }
    }
    // a streak a pixel wide may be found in two neighbouring columns: keep one
    var streaks = [];
    runs.forEach(function (r) {
      for (var j = 0; j < streaks.length; j++) {
        var m = streaks[j];
        if (Math.abs(m.x - r.x) <= 2 && r.top <= m.bottom && r.bottom >= m.top) {
          if (r.strength > m.strength) { m.x = r.x; m.strength = r.strength; }
          m.top = Math.min(m.top, r.top);
          m.bottom = Math.max(m.bottom, r.bottom);
          return;
        }
      }
      streaks.push({ x: r.x, top: r.top, bottom: r.bottom, strength: r.strength });
    });
    // the average reaches 40 rows past each end; trim that, and keep the clearest streaks
    streaks = streaks.filter(function (s) {
      s.top += 25;
      s.bottom -= 25;
      s.length = s.bottom - s.top;
      return s.length > 40 && s.strength >= 10;
    });
    streaks.sort(function (a, b) { return b.strength * Math.sqrt(b.length) - a.strength * Math.sqrt(a.length); });
    return streaks.slice(0, 36);
  }

  // The streaks' own light, each a strip seven pixels wide side by side in one sheet: how much brighter
  // each pixel is than the sky beside it, so that adding it lights the dots and nothing between them.
  var BRIDGE_BEAD = 64;   // the length of a bead of light, in pixels of the picture
  function bridgeStreakSheet(px, streaks) {
    var w = px.width, d = px.data, tallest = 0;
    streaks.forEach(function (s) { tallest = Math.max(tallest, s.length); });
    var c = sheet(streaks.length * 7, tallest + 1), g = c.getContext("2d");
    var out = g.createImageData(c.width, c.height), o = out.data;
    var weight = [0, 0.5, 1, 1, 1, 0.5, 0];
    streaks.forEach(function (s, j) {
      for (var y = s.top; y <= s.bottom; y++) {
        for (var k = 0; k < 7; k++) {
          var x = s.x + k - 3, at = (y * w + x) * 4, to = ((y - s.top) * c.width + j * 7 + k) * 4;
          for (var ch = 0; ch < 3; ch++) {
            var side = 0;
            for (var m = 2; m <= 6; m++) side += d[at - m * 4 + ch] + d[at + m * 4 + ch];
            o[to + ch] = Math.max(0, d[at + ch] - side / 10) * weight[k];
          }
          o[to + 3] = 255;
        }
      }
    });
    g.putImageData(out, 0, 0);
    return c;
  }

  // The isolated stars: points brighter than the sky in a ring around them, the brightest within a few
  // pixels, on a sky that is dark and not crowded with other points. The Milky Way's speckle, bright
  // and crowded, is left alone, and so are the dots of the streaks, which have their own light.
  function bridgeFindStars(px, luma, streaks) {
    var w = px.width, h = px.height, d = px.data, x, y, i;
    var sat = new Float64Array((w + 1) * (h + 1));
    for (y = 0; y < h; y++) {
      var line = 0;
      for (x = 0; x < w; x++) {
        line += luma[y * w + x];
        sat[(y + 1) * (w + 1) + x + 1] = sat[y * (w + 1) + x + 1] + line;
      }
    }
    function box(x, y, r) {
      var x0 = x - r, y0 = y - r, x1 = x + r + 1, y1 = y + r + 1;
      return sat[y1 * (w + 1) + x1] - sat[y0 * (w + 1) + x1] - sat[y1 * (w + 1) + x0] + sat[y0 * (w + 1) + x0];
    }
    var peaks = [], bottom = Math.round(0.655 * h);
    for (y = 11; y < bottom; y++) {
      for (x = 14; x < w - 14; x++) {
        i = y * w + x;
        var l = luma[i];
        if (l < 60) continue;
        var ring = (box(x, y, 10) - box(x, y, 3)) / 392;
        if (l - ring <= 55) continue;
        var top = true;
        for (var dy = -4; top && dy <= 4; dy++) {
          for (var dx = -4; dx <= 4; dx++) {
            var o = luma[i + dy * w + dx];
            if (o > l || (o === l && (dy < 0 || (dy === 0 && dx < 0)))) { top = false; break; }
          }
        }
        if (top) peaks.push({ x: x, y: y, lift: l - ring, ring: ring });
      }
    }
    var stars = [];
    peaks.forEach(function (p) {
      var crowd = 0;
      for (var j = 0; j < peaks.length; j++) {
        var q = peaks[j];
        if (Math.abs(q.x - p.x) < 18 && Math.abs(q.y - p.y) < 18 && (q.x - p.x) * (q.x - p.x) + (q.y - p.y) * (q.y - p.y) < 324) crowd++;
      }
      if (p.ring >= 135 || crowd > 5) return;
      var size = 0;
      for (var dy = -6; dy <= 6; dy++) {
        for (var dx = -6; dx <= 6; dx++) if (luma[(p.y + dy) * w + p.x + dx] - p.ring > p.lift * 0.5) size++;
      }
      p.score = p.lift * Math.sqrt(size);
      p.r = Math.sqrt(size / Math.PI);
      var onStreak = streaks.some(function (s) { return Math.abs(s.x - p.x) <= 2 && p.y > s.top - 30 && p.y < s.bottom + 30; });
      if (onStreak && p.score < 600) return;
      stars.push(p);
    });
    stars.sort(function (a, b) { return b.score - a.score; });
    stars = stars.slice(0, 200);
    // each star's colour, and the colour of the sky around it
    var random = seeded(109);
    stars.forEach(function (s, k) {
      var c = [0, 0, 0], n = 0, dx, dy;
      for (dy = -2; dy <= 2; dy++) {
        for (dx = -2; dx <= 2; dx++) {
          var at = ((s.y + dy) * w + s.x + dx) * 4;
          c[0] += d[at]; c[1] += d[at + 1]; c[2] += d[at + 2]; n++;
        }
      }
      var top = Math.max(c[0], c[1], c[2]) / 255;
      s.colour = [c[0] / top, c[1] / top, c[2] / top];
      var around = [[], [], []];
      for (var a = 0; a < 16; a++) {
        var at2 = ((s.y + Math.round(9 * Math.sin(a * 0.3927))) * w + s.x + Math.round(9 * Math.cos(a * 0.3927))) * 4;
        for (var ch = 0; ch < 3; ch++) around[ch].push(d[at2 + ch]);
      }
      s.sky = around.map(function (list) { list.sort(function (p, q) { return p - q; }); return (list[7] + list[8]) / 2; });
      // larger stars twinkle less, and stars low in the sky more
      s.amp = Math.max(0.2, Math.min(0.35, 0.22 + 0.13 * smooth(s.y / h / 0.62) - 0.07 * smooth((s.r - 1.5) / 2.5)));
      s.rate = 0.3 + 0.9 * random();     // how often its mind changes, each second: twinkles of 0.15 to 0.6 Hz
      s.seed = 200 + k * 3.7;
      s.cross = k < 10;                   // the brightest throw a faint cross of light now and then
    });
    return stars;
  }

  // For each star, a soft disc of its own colour, to brighten it, and one of the sky's, to dim it.
  function bridgeStarSheets(stars) {
    var cell = 32, cols = 16, rows = Math.ceil(stars.length / cols);
    var lift = sheet(cols * cell, rows * cell), cover = sheet(cols * cell, rows * cell), cross = sheet(10 * 64, 64);
    var gl = lift.getContext("2d"), gc = cover.getContext("2d"), gx = cross.getContext("2d");
    stars.forEach(function (s, k) {
      var x = (k % cols) * cell + cell / 2, y = Math.floor(k / cols) * cell + cell / 2;
      var grad = gl.createRadialGradient(x, y, 0, x, y, cell / 2);
      grad.addColorStop(0, rgba(s.colour, 1));
      grad.addColorStop(0.18, rgba(s.colour, 0.6));
      grad.addColorStop(0.45, rgba(s.colour, 0.16));
      grad.addColorStop(1, rgba(s.colour, 0));
      gl.fillStyle = grad;
      gl.fillRect(x - cell / 2, y - cell / 2, cell, cell);
      grad = gc.createRadialGradient(x, y, 0, x, y, cell / 2);
      grad.addColorStop(0, rgba(s.sky, 1));
      grad.addColorStop(0.4, rgba(s.sky, 0.75));
      grad.addColorStop(1, rgba(s.sky, 0));
      gc.fillStyle = grad;
      gc.fillRect(x - cell / 2, y - cell / 2, cell, cell);
      if (s.cross) {
        var cx = k * 64 + 32;
        var ray = gx.createLinearGradient(cx - 32, 0, cx + 32, 0);
        ray.addColorStop(0, rgba(s.colour, 0));
        ray.addColorStop(0.5, rgba(s.colour, 1));
        ray.addColorStop(1, rgba(s.colour, 0));
        gx.fillStyle = ray;
        gx.fillRect(cx - 32, 31.4, 64, 1.2);
        ray = gx.createLinearGradient(0, 0, 0, 64);
        ray.addColorStop(0, rgba(s.colour, 0));
        ray.addColorStop(0.5, rgba(s.colour, 1));
        ray.addColorStop(1, rgba(s.colour, 0));
        gx.fillStyle = ray;
        gx.fillRect(cx - 0.6, 0, 1.2, 64);
      }
    });
    return { lift: lift, cover: cover, cross: cross, cell: cell, cols: cols };
  }

  // The Milky Way's light, small and so soft: the picture's own colours where it is bright along the
  // band, and in the band's reflection on the water.
  function bridgeBandLayer(picture) {
    var px = pixelsOf(picture, 480), w = px.width, h = px.height, d = px.data, aspect = picture.naturalWidth / picture.naturalHeight;
    var c = sheet(w, h), g = c.getContext("2d"), out = g.createImageData(w, h), o = out.data;
    var A = BRIDGE.band[0], B = BRIDGE.band[1];
    var ax = A[0] * aspect, ay = A[1], bx = B[0] * aspect - ax, by = B[1] - ay, span = bx * bx + by * by;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var u = (x + 0.5) / w, v = (y + 0.5) / h, at = (y * w + x) * 4;
        var px0 = u * aspect - ax, py0 = v - ay;
        var t = (px0 * bx + py0 * by) / span, off = Math.abs(px0 * by - py0 * bx) / Math.sqrt(span);
        var weight = v < BRIDGE.waterline
          ? Math.exp(-(off / 0.21) * (off / 0.21)) * bridgeStep(-0.25, 0, t) * (1 - bridgeStep(1.1, 1.3, t))
          : Math.exp(-((u - 0.51) / 0.085) * ((u - 0.51) / 0.085)) * bridgeStep(BRIDGE.waterline, BRIDGE.waterline + 0.03, v);
        var l = 0.3 * d[at] + 0.59 * d[at + 1] + 0.11 * d[at + 2];
        o[at] = d[at]; o[at + 1] = d[at + 1]; o[at + 2] = d[at + 2];
        o[at + 3] = 255 * weight * bridgeStep(70, 190, l);
      }
    }
    g.putImageData(out, 0, 0);
    return c;
  }

  // A warm light cut from the picture: the pixels in a box that are lit warm, as they are, and the
  // same small, to lay over them as a soft bloom.
  function bridgeWarmLayer(px, box) {
    var w = px.width, h = px.height, d = px.data;
    var x0 = Math.round(box[0] * w), y0 = Math.round(box[1] * h), x1 = Math.round(box[2] * w), y1 = Math.round(box[3] * h);
    var c = sheet(x1 - x0, y1 - y0), g = c.getContext("2d"), out = g.createImageData(c.width, c.height), o = out.data;
    for (var y = y0; y < y1; y++) {
      for (var x = x0; x < x1; x++) {
        var at = (y * w + x) * 4, to = ((y - y0) * c.width + x - x0) * 4;
        o[to] = d[at]; o[to + 1] = d[at + 1]; o[to + 2] = d[at + 2];
        o[to + 3] = 255 * bridgeStep(40, 100, d[at] - d[at + 2]) * bridgeStep(150, 230, d[at]);
      }
    }
    g.putImageData(out, 0, 0);
    var bloom = sheet(c.width / 5, c.height / 5), gb = bloom.getContext("2d");
    gb.imageSmoothingQuality = "high";
    gb.drawImage(c, 0, 0, bloom.width, bloom.height);
    return { image: c, bloom: bloom, x: x0, y: y0 };
  }

  // The foot of the smoke, where the firelight from below would catch it: its pale pixels near the
  // chimney, in the warm colour of the fire.
  function bridgeFumeLayer(px) {
    var w = px.width, h = px.height, d = px.data, box = BRIDGE.fume;
    var x0 = Math.round(box[0] * w), y0 = Math.round(box[1] * h), x1 = Math.round(box[2] * w), y1 = Math.round(box[3] * h);
    var cx = BRIDGE.smoke[0][0] * w, cy = BRIDGE.smoke[0][1] * h;
    var c = sheet(x1 - x0, y1 - y0), g = c.getContext("2d"), out = g.createImageData(c.width, c.height), o = out.data;
    for (var y = y0; y < y1; y++) {
      for (var x = x0; x < x1; x++) {
        var at = (y * w + x) * 4, to = ((y - y0) * c.width + x - x0) * 4;
        var near = Math.exp(-Math.hypot(x - cx, (y - cy) * 1.3) / 34);
        var low = Math.min(d[at], d[at + 1], d[at + 2]), high = Math.max(d[at], d[at + 1], d[at + 2]);
        var white = bridgeStep(170, 215, low) * (1 - bridgeStep(0.1, 0.17, (high - low) / high));   // smoke, not the pink sky
        o[to] = 255; o[to + 1] = 198; o[to + 2] = 178;
        o[to + 3] = 255 * near * white * bridgeStep(cy + 6, cy - 4, y);
      }
    }
    g.putImageData(out, 0, 0);
    return { image: c, x: x0, y: y0 };
  }

  // Small sprites, drawn once: a warm glow for the firebox; sparks cooling from orange to the blue-white
  // of the stars; the trail of a falling star; a soft shade.
  function bridgeSprites() {
    var glow = sheet(64, 64), g = glow.getContext("2d");
    var grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,190,120,1)");
    grad.addColorStop(0.3, "rgba(255,150,80,0.5)");
    grad.addColorStop(1, "rgba(255,130,70,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    var cooling = [[255, 128, 40], [255, 176, 96], [240, 214, 222], [200, 216, 255]];
    var sparks = [];
    for (var k = 0; k < 8; k++) {
      var u = k / 7 * 3, i = Math.min(2, Math.floor(u));
      var col = mix(cooling[i], cooling[i + 1], u - i);
      var s = sheet(32, 32), gs = s.getContext("2d");
      grad = gs.createRadialGradient(16, 16, 0, 16, 16, 16);
      grad.addColorStop(0, rgba(mix(col, [255, 246, 220], 0.6), 1));
      grad.addColorStop(0.14, rgba(col, 1));
      grad.addColorStop(0.3, rgba(col, 0.45));
      grad.addColorStop(0.6, rgba(col, 0.1));
      grad.addColorStop(1, rgba(col, 0));
      gs.fillStyle = grad;
      gs.fillRect(0, 0, 32, 32);
      sparks.push(s);
    }
    var trail = sheet(256, 8), gt = trail.getContext("2d");
    grad = gt.createLinearGradient(0, 0, 256, 0);
    grad.addColorStop(0, "rgba(220,230,255,0)");
    grad.addColorStop(0.85, "rgba(230,236,255,0.5)");
    grad.addColorStop(1, "rgba(255,255,255,1)");
    gt.fillStyle = grad;
    gt.fillRect(0, 3.1, 256, 1.8);
    gt.globalAlpha = 0.35;
    gt.fillRect(0, 1.8, 256, 4.4);
    var dusk = sheet(128, 128), gd = dusk.getContext("2d");
    grad = gd.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(14,20,58,1)");
    grad.addColorStop(0.5, "rgba(14,20,58,0.6)");
    grad.addColorStop(1, "rgba(14,20,58,0)");
    gd.fillStyle = grad;
    gd.fillRect(0, 0, 128, 128);
    return { glow: glow, sparks: sparks, trail: trail, dusk: dusk };
  }

  // The music's large arc, from the seconds of the recording: the variations gather light, the sixth
  // variation's trills (from about 11:40 to 12:50) carry it to its height, and when the theme returns
  // at about 13:00 it settles almost to where it began. The rose comes only toward the climax.
  function bridgeArc(sec) {
    var gather = 0.55 * smooth(sec / 640) + 0.45 * smooth((sec - 590) / 120);
    return gather * lerp(1, 0.08, smooth((sec - 768) / 40));
  }
  function bridgeRose(sec) { return smooth((sec - 620) / 100) * (1 - smooth((sec - 768) / 40)); }
  function bridgeHeat(sec) { return smooth((sec - 690) / 30) * (1 - smooth((sec - 768) / 15)); }

  // A point on the painted plume of smoke, from its foot (0) to where it reaches the Milky Way (1).
  function bridgeOnSmoke(s) {
    var path = BRIDGE.smoke, at = Math.max(0, Math.min(0.9999, s)) * (path.length - 1), i = Math.floor(at), f = at - i;
    return [lerp(path[i][0], path[i + 1][0], f), lerp(path[i][1], path[i + 1][1], f)];
  }

  // Sparks are born at the chimney about one every four seconds, a little more often at the climax,
  // and never more than five at once (six at the climax); each lives six to nine seconds.
  function bridgeStepSparks(dt) {
    var list = bridge.sparks, random = bridge.random;
    for (var i = list.length - 1; i >= 0; i--) {
      list[i].age += dt;
      if (list[i].age >= list[i].life) list.splice(i, 1);
    }
    var heat = bridgeHeat(progress * BRIDGE.length);
    bridge.due += dt * (0.25 + 0.12 * heat);
    if (bridge.due >= bridge.next && list.length < 5 + Math.round(heat)) {
      bridge.due = 0;
      bridge.next = 0.35 + 1.3 * random();
      list.push({ age: 0, life: 6 + 3 * random(), reach: 0.65 + 0.35 * random(), lean: random() - 0.5, pace: 0.5 + 0.8 * random(), phase: random() * 6.28, size: 0.8 + 0.5 * random() });
    }
  }

  function bridgeDrawWater(view) {
    // The water as thin strips of the picture, each moved sideways by a long slow swell: nothing at the
    // waterline, at most about one pixel of the picture at the bottom edge.
    var pw = painting.naturalWidth, ph = painting.naturalHeight, scale = view.w / pw;
    var from = Math.round(BRIDGE.waterline * ph), strip = 2;
    var calm = 0.8 + 0.2 * wander(time / 20, 71);
    for (var sy = from; sy < ph; sy += strip) {
      var depth = (sy + strip / 2 - from) / (ph - from);
      var far = 1 / (depth + 0.08);   // rows near the waterline are far away, so the swell is finer there
      var shift = Math.pow(depth, 1.4) * calm *
        (0.65 * Math.sin(6.2832 * time / 9.1 - far * 0.9) + 0.35 * Math.sin(6.2832 * time / 11.7 - far * 0.55 + 1.3));
      var top = view.y + sy * scale;
      if (top > H) break;
      ctx.drawImage(painting, 0, sy, pw, strip, view.x + shift * scale, top, view.w, strip * scale);
    }
  }

  function bridgeDrawBand(view, lift, rose) {
    // The Milky Way's light, laid over it by screen: an even lift along the band that follows the
    // music, and two soft swellings of light drifting slowly along it, mirrored on the water.
    var g = bridge.bandG, w = bridge.bandMask.width, h = bridge.bandMask.height;
    var A = BRIDGE.band[0], B = BRIDGE.band[1];
    g.globalCompositeOperation = "copy";
    g.globalAlpha = 0.08 + 0.5 * lift;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = "lighter";
    for (var k = 0; k < 2; k++) {
      var t = 0.5 + 0.55 * wander(time / 47 + k * 3.1, 81 + k);
      var u = lerp(A[0], B[0], t), v = lerp(A[1], B[1], t), size = w * 0.5;
      g.globalAlpha = 0.14 * (0.6 + 0.4 * wander(time / 13, 90 + k));
      g.drawImage(mistSprite, u * w - size / 2, v * h - size / 2, size, size);
      var mv = 2 * BRIDGE.waterline - v;   // its reflection, where the band meets the water
      if (mv < 1.1) g.drawImage(mistSprite, u * w - size / 2, mv * h - size / 2, size, size);
    }
    g.globalCompositeOperation = "source-in";
    g.globalAlpha = 1;
    g.drawImage(bridge.band, 0, 0);
    if (rose > 0.005) {
      g.globalCompositeOperation = "source-atop";
      g.globalAlpha = 0.4 * rose;
      g.fillStyle = "rgb(255,150,196)";
      g.fillRect(0, 0, w, h);
    }
    ctx.globalCompositeOperation = "screen";
    ctx.drawImage(bridge.bandMask, view.x, view.y, view.w, view.h);
  }

  function bridgeDrawStars(view) {
    // Each star twinkles as a whole: dimmed toward the sky around it with a disc of the sky's colour,
    // brightened with a disc of its own; the brightest now and then throw a faint cross.
    var stars = bridge.stars, sheets = bridge.starSheets, cell = sheets.cell, scale = view.w / bridge.pw;
    var i, s, size, cx, cy;
    ctx.globalCompositeOperation = "source-over";
    for (i = 0; i < stars.length; i++) {
      s = stars[i];
      var turn = 1.3 * (0.7 * wander(time * s.rate, s.seed) + 0.3 * wander(time * s.rate * 2.3, s.seed + 1.7));
      s.now = s.amp * Math.max(-1, Math.min(1, turn));
      if (s.now >= 0) continue;
      size = (s.r * 1.6 + 2) * 2 * scale;
      cx = (i % sheets.cols) * cell; cy = Math.floor(i / sheets.cols) * cell;
      ctx.globalAlpha = Math.min(1, -s.now * 1.5);
      ctx.drawImage(sheets.cover, cx, cy, cell, cell, view.x + (s.x + 0.5) * scale - size / 2, view.y + (s.y + 0.5) * scale - size / 2, size, size);
    }
    ctx.globalCompositeOperation = "screen";
    for (i = 0; i < stars.length; i++) {
      s = stars[i];
      var x = view.x + (s.x + 0.5) * scale, y = view.y + (s.y + 0.5) * scale;
      if (s.now > 0) {
        size = (s.r * 2.6 + 3) * 2 * scale;
        cx = (i % sheets.cols) * cell; cy = Math.floor(i / sheets.cols) * cell;
        ctx.globalAlpha = Math.min(1, s.now * 1.8);
        ctx.drawImage(sheets.lift, cx, cy, cell, cell, x - size / 2, y - size / 2, size, size);
      }
      if (s.cross) {
        var flare = bridgeStep(0.45, 0.85, wander(time / 6, s.seed + 5)) * bridgeStep(0, 0.3, s.now);
        if (flare > 0.01) {
          size = (s.r * 9 + 14) * 2 * scale;
          ctx.globalAlpha = 0.5 * flare;
          ctx.drawImage(sheets.cross, i * 64, 0, 64, 64, x - size / 2, y - size / 2, size, size);
        }
      }
    }
  }

  function bridgeDrawBeads(view) {
    // Now and then a soft bead of light slides down a streak, lighting its dots in turn. Each streak
    // keeps its own rhythm of ten to twenty seconds, and in some of its turns no bead comes. The bead
    // is the streak's own light, added in short slices whose strength falls away from its centre.
    var streaks = bridge.streaks, scale = view.w / bridge.pw, slice = 4;
    ctx.globalCompositeOperation = "lighter";
    for (var j = 0; j < streaks.length; j++) {
      var s = streaks[j], local = time + s.offset, turn = Math.floor(local / s.period), t = local - turn * s.period;
      var key = turn * 13.1 + j * 101.7;
      if (hash(key) < -0.15) continue;
      var span = 5 + 3 * (0.5 + 0.5 * hash(key + 1));                         // seconds it shows
      var start = (s.period - span) * (0.5 + 0.5 * hash(key + 2));
      var u = (t - start) / span;
      if (u <= 0 || u >= 1) continue;
      var speed = 0.03 * bridge.ph * (0.8 + 0.4 * (0.5 + 0.5 * hash(key + 3)));  // pixels of the picture each second
      var travel = speed * span;
      var from = s.top + Math.max(0, s.length - travel) * (0.5 + 0.5 * hash(key + 4)) - Math.max(0, travel - s.length) / 2;
      var at = from + speed * (t - start) - s.top;                             // the bead's centre, down the streak
      var strength = s.gain * bridgeStep(0, 0.3, u) * (1 - bridgeStep(0.6, 1, u));
      var first = Math.max(0, Math.floor((at - BRIDGE_BEAD) / slice) * slice), last = Math.min(s.length, at + BRIDGE_BEAD);
      for (var r = first; r < last; r += slice) {
        var off = (r + slice / 2 - at) / (0.2 * BRIDGE_BEAD);
        ctx.globalAlpha = strength * Math.exp(-off * off);
        if (ctx.globalAlpha < 0.02) continue;
        ctx.drawImage(bridge.streakSheet, j * 7, r, 7, slice, view.x + (s.x - 3) * scale, view.y + (s.top + r) * scale, 7 * scale, slice * scale);
      }
    }
  }


  function bridgeDrawFire(view) {
    // The lit windows breathe; the firebox flickers, at the cab and in the water, and warms the foot
    // of the smoke. The reflected windows lengthen and shiver very slightly.
    var scale = view.w / bridge.pw, sprites = bridge.sprites;
    var breath = wander(time / 10, 41);                                            // about twenty seconds
    var flame = Math.max(-1, Math.min(1, 1.3 * (0.6 * wander(time * 1.2, 51) + 0.4 * wander(time * 2.1, 52))));
    var fire = 1 + 0.15 * flame;
    var win = bridge.windows, mir = bridge.mirror, fume = bridge.fume;
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = 0.3 * (1 + 0.05 * breath);
    ctx.drawImage(win.bloom, view.x + win.x * scale, view.y + win.y * scale, win.image.width * scale, win.image.height * scale);
    var stretch = 1 + 0.05 * (0.5 + 0.5 * wander(time / 7, 63)), shiver = 0.4 * wander(time * 0.9, 64);
    ctx.globalAlpha = 0.25 * (1 + 0.05 * breath);
    ctx.drawImage(mir.bloom, view.x + (mir.x + shiver) * scale, view.y + mir.y * scale, mir.image.width * scale, mir.image.height * scale * stretch);
    ctx.globalCompositeOperation = "multiply";   // warmer, by taking a little of the smoke's blue away
    ctx.globalAlpha = 0.6 * fire;
    ctx.drawImage(fume.image, view.x + fume.x * scale, view.y + fume.y * scale, fume.image.width * scale, fume.image.height * scale);
    ctx.globalCompositeOperation = "screen";
    var c = view.at(BRIDGE.cab[0], BRIDGE.cab[1]), m = view.at(BRIDGE.cabMirror[0], BRIDGE.cabMirror[1]), r = 15 * scale;
    ctx.globalAlpha = 0.5 * fire;
    ctx.drawImage(sprites.glow, c[0] - r, c[1] - r, 2 * r, 2 * r);
    ctx.globalAlpha = 0.12 * fire;
    ctx.drawImage(sprites.glow, m[0] - r, m[1] - r * 2 * stretch, 2 * r, 4 * r * stretch);
    r = 48 * scale;
    ctx.globalAlpha = 0.12 * fire;
    ctx.drawImage(sprites.glow, c[0] - r, c[1] - r, 2 * r, 2 * r);
    ctx.globalAlpha = 0.06 * fire;
    ctx.drawImage(sprites.glow, m[0] - r, m[1] - r * 1.5, 2 * r, 3 * r);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.07 + 0.05 * breath;
    ctx.drawImage(win.image, view.x + win.x * scale, view.y + win.y * scale, win.image.width * scale, win.image.height * scale);
    ctx.drawImage(mir.image, view.x + (mir.x + shiver) * scale, view.y + mir.y * scale, mir.image.width * scale, mir.image.height * scale * stretch);
    // the cab's own window, and its reflection, with the fire
    var cx = Math.round(0.452 * bridge.pw), cw = Math.round(0.014 * bridge.pw);
    ctx.globalAlpha = 0.22 * fire;
    ctx.drawImage(win.image, cx - win.x, 0, cw, win.image.height, view.x + cx * scale, view.y + win.y * scale, cw * scale, win.image.height * scale);
    ctx.globalAlpha = 0.05 * fire;
    ctx.drawImage(mir.image, cx - mir.x, 0, cw, mir.image.height, view.x + (cx + shiver) * scale, view.y + mir.y * scale, cw * scale, mir.image.height * scale * stretch);
  }

  function bridgeDrawSparks(view) {
    // Each spark climbs the plume, slowing as it goes, swaying a little, cooling from orange to the
    // blue-white of the stars, and fading.
    // Over the pale smoke a spark shows by its colour more than by its light, so each is laid on
    // once as colour and once as light.
    var list = bridge.sparks, sprites = bridge.sprites, scale = view.w / bridge.pw;
    for (var i = 0; i < list.length; i++) {
      var s = list[i], u = s.age / s.life;
      var along = s.reach * (1 - Math.pow(1 - u, 1.7));
      var p = bridgeOnSmoke(along);
      var aside = along * (0.012 * s.lean + 0.006 * Math.sin(s.age * s.pace + s.phase));   // across the plume, up and to the left
      var x = view.x + (p[0] - aside * 0.7) * view.w, y = view.y + (p[1] - aside) * view.h;
      var size = s.size * (1 - 0.3 * u) * 11 * scale, sprite = sprites.sparks[Math.min(7, Math.floor(u * 8))];
      var a = Math.min(1, s.age / 0.4) * (1 - bridgeStep(0.55, 1, u)) * lerp(1, 0.6, u);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 0.7 * a;
      ctx.drawImage(sprite, x - size / 2, y - size / 2, size, size);
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = 0.5 * a;
      ctx.drawImage(sprite, x - size / 2, y - size / 2, size, size);
    }
  }

  function bridgeDrawFallingStar(view, sec) {
    // Exactly one falling star, in the dark sky at the upper left of the window, as the theme returns.
    // The music sets it off, and it then flies on its own time, so that a pause or a stall in the music
    // cannot hold it still in the sky; going back before that moment lets it fall again.
    if (sec < 783) bridgeStarAt = null;
    else if (bridgeStarAt === null && sec < 784.1) bridgeStarAt = time;
    if (bridgeStarAt === null) return;
    var u = (time - bridgeStarAt) / 1.1;
    if (u <= 0 || u >= 1) return;
    var a = [W * 0.3, H * 0.08], b = [W * 0.22, H * 0.3];
    var head = [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];
    var length = Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.min(0.45, 0.2 + u);
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = 0.85 * Math.sin(Math.PI * Math.pow(u, 0.8));
    ctx.translate(head[0], head[1]);
    ctx.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
    var thick = Math.max(5, 6 * view.w / bridge.pw);
    ctx.drawImage(bridge.sprites.trail, -length, -thick / 2, length, thick);
    ctx.restore();
  }

  // The caption sits low over the bright reflection of the Milky Way and the train's windows, so while
  // it shows, a very soft shade lies under it; the shade leaves as the caption fades, five seconds
  // after the music starts.
  function bridgeStepShade(dt) {
    var playing = document.body.classList.contains("playing");
    bridge.playedFor = playing ? bridge.playedFor + dt : 0;
    var target = bridge.playedFor > 5 ? 0 : 1;
    bridge.shade += Math.max(-dt / 1.6, Math.min(dt / 1.6, target - bridge.shade));
  }
  function bridgeDrawShade() {
    var shade = still ? captionShown() : bridge.shade;
    if (shade < 0.01) return;
    var w = Math.min(W * 0.96, 780), h = 170, y = bridgeCaptionY;
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 0.36 * shade;
    ctx.drawImage(bridge.sprites.dusk, W / 2 - w / 2, y - h / 2, w, h);
  }

  LIGHTS.bridge = {
    ground: "#263c7c",
    approach: [[0, 0.50, 0.50, 1.02], [0.85, 0.52, 0.60, 1.12], [1, 0.50, 0.52, 1.03]],
    tall: [[0, 0.53, 0.50, 1.0], [0.85, 0.53, 0.58, 1.05], [1, 0.53, 0.52, 1.0]],
    resize: function () { bridgeCaptionY = captionMiddle(); },
    prepare: function (picture) {
      var full = pixelsOf(picture, picture.naturalWidth), luma = bridgeLuma(full);
      var streaks = bridgeFindStreaks(full, luma), random = seeded(1822);
      streaks.forEach(function (s) {
        s.period = 10 + 10 * random();
        s.offset = random() * 40;
        s.gain = Math.min(1, 0.55 + s.strength / 40);
      });
      var stars = bridgeFindStars(full, luma, streaks);
      var mask = sheet(480, Math.round(480 * full.height / full.width));
      bridge = {
        pw: full.width, ph: full.height,
        streaks: streaks, streakSheet: bridgeStreakSheet(full, streaks),
        stars: stars, starSheets: bridgeStarSheets(stars),
        band: bridgeBandLayer(picture), bandMask: mask, bandG: mask.getContext("2d"),
        windows: bridgeWarmLayer(full, BRIDGE.windows), mirror: bridgeWarmLayer(full, BRIDGE.mirror), fume: bridgeFumeLayer(full),
        sprites: bridgeSprites(),
        sparks: [], random: seeded(1093), due: 0, next: 0.5, shade: 1, playedFor: 0,
      };
      // let the fire run for a while, so that a still frame has its sparks already rising
      for (var i = 0; i < 300; i++) bridgeStepSparks(1 / 30);
    },
    step: function (dt) {
      if (!bridge) return;
      bridgeStepSparks(dt);
      bridgeStepShade(dt);
    },
    draw: function (view) {
      var sec = progress * BRIDGE.length;
      var lift = 0.75 * bridgeArc(sec) + 0.25 * swell();
      bridgeDrawWater(view);
      bridgeDrawBand(view, lift, bridgeRose(sec));
      bridgeDrawStars(view);
      bridgeDrawBeads(view);
      bridgeDrawFire(view);
      bridgeDrawSparks(view);
      bridgeDrawFallingStar(view, sec);
      bridgeDrawShade();
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
    },
  };

  // ---- end of the lights

  var light = LIGHTS[document.body.dataset.light || "pie"], prepared = false, shownAt = 0;
  var painting = new Image();
  painting.onload = function () {
    if (light.prepare) light.prepare(painting);
    prepared = true;
    if (light.resize) light.resize();
    shownAt = time;
    draw();
  };
  painting.src = document.body.dataset.image;

  // Where the picture lies at this moment: centred as near as it can be on the point the light's path
  // has reached, at the size it gives, breathing very slightly, and never leaving an edge of the
  // window bare.
  function place() {
    var stops = H > W && light.tall ? light.tall : light.approach;
    var k = 1;
    while (k < stops.length - 1 && progress > stops[k][0]) k++;
    var a = stops[k - 1], b = stops[k];
    var late = smooth((progress - a[0]) / Math.max(1e-6, b[0] - a[0]));
    var zoom = lerp(a[3], b[3], late) + 0.006 * Math.sin(time / 23);
    var fit = Math.max(W / painting.naturalWidth, H / painting.naturalHeight) * zoom;
    var w = painting.naturalWidth * fit, h = painting.naturalHeight * fit;
    var x = Math.min(0, Math.max(W - w, W / 2 - w * lerp(a[1], b[1], late) + 5 * Math.sin(time / 31)));
    var y = Math.min(0, Math.max(H - h, H / 2 - h * lerp(a[2], b[2], late)));
    return { x: x, y: y, w: w, h: h, at: function (u, v) { return [x + u * w, y + v * h]; } };
  }

  function drawPainting() {
    if (!prepared) {
      ctx.fillStyle = light.ground;
      ctx.fillRect(0, 0, W, H);
      return;
    }
    var view = place();
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(painting, view.x, view.y, view.w, view.h);
    light.draw(view);
    // the scene comes up out of its ground colour when the picture has arrived
    var shown = still ? 1 : smooth((time - shownAt) / 1.8);
    if (shown < 1) {
      ctx.globalAlpha = 1 - shown;
      ctx.fillStyle = light.ground;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
  }


  // ------------------------------------------------------------ time

  function step(dt) {
    time += dt;
    if (light.step) light.step(dt);
    if (held !== null) progress = held;
    else if (audio && audio.duration) progress = audio.currentTime / audio.duration;
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawPainting();
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    density = Math.max(0.45, Math.min(1.25, (W * H) / (1440 * 900)));
    if (prepared && light.resize) light.resize();
    draw();
  }

  var last = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    step(dt);
    draw();
  }

  resize();
  var resizing;
  window.addEventListener("resize", function () { clearTimeout(resizing); resizing = setTimeout(resize, 150); });
  if (still) draw(); else requestAnimationFrame(frame);

  // For looking at the scene at a chosen moment: scene.at(seconds, progress), once scene.ready().
  window.scene = {
    ready: function () { return prepared; },
    at: function (seconds, howFar) {
      var target = seconds, dt = 1 / 30;
      while (time < target) step(dt);
      if (howFar !== undefined) progress = held = howFar;
      var began = performance.now();
      for (var i = 0; i < 20; i++) draw();
      return { time: time, progress: progress, msPerFrame: (performance.now() - began) / 20, pixels: canvas.width + "x" + canvas.height };
    },
  };

  // ------------------------------------------------------------ the controls

  if (!audio) return;
  var body = document.body;
  var button = document.querySelector(".play");
  var bar = document.querySelector(".progress");
  var fill = bar.querySelector("span");
  var idle;

  function wake() {
    body.classList.remove("idle");
    clearTimeout(idle);
    idle = setTimeout(function () { if (!audio.paused) body.classList.add("idle"); }, 3200);
  }
  function toggle() { if (audio.paused) audio.play(); else audio.pause(); }

  button.addEventListener("click", function (event) { event.stopPropagation(); toggle(); });
  canvas.addEventListener("click", toggle);
  document.addEventListener("keydown", function (event) {
    if (event.code === "Space" && event.target === body) { event.preventDefault(); toggle(); }
  });
  bar.addEventListener("click", function (event) {
    if (!audio.duration) return;
    var box = bar.getBoundingClientRect();
    audio.currentTime = ((event.clientX - box.left) / box.width) * audio.duration;
  });
  audio.addEventListener("play", function () { body.classList.add("playing", "begun"); button.setAttribute("aria-label", "Pause"); wake(); });
  audio.addEventListener("pause", function () { body.classList.remove("playing", "idle"); button.setAttribute("aria-label", "Play"); });
  if (still) {
    audio.addEventListener("play", function () { setTimeout(draw, 6700); });
    audio.addEventListener("pause", draw);
  }
  audio.addEventListener("timeupdate", function () {
    if (audio.duration) fill.style.transform = "scaleX(" + audio.currentTime / audio.duration + ")";
  });
  ["pointermove", "pointerdown", "keydown"].forEach(function (name) { document.addEventListener(name, wake); });

  // The performance itself, on YouTube: <body data-video="its id" data-video-offset="seconds before the music">.
  // Nothing is asked of YouTube until the reader clicks; the film then starts where the music had come to.
  var video = body.dataset.video;
  if (!video) return;
  var watch = document.createElement("button");
  watch.className = "watch";
  watch.textContent = "Watch me play!";
  body.appendChild(watch);
  watch.addEventListener("click", function () {
    var heard = audio.ended ? 0 : audio.currentTime;
    audio.pause();
    var veil = document.createElement("div");
    veil.className = "veil";
    var player = document.createElement("iframe");
    player.src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(video) + "?autoplay=1&rel=0&start=" + Math.floor((parseFloat(body.dataset.videoOffset) || 0) + heard);
    player.title = "The performance, on YouTube";
    player.allow = "autoplay; fullscreen; picture-in-picture";
    player.allowFullscreen = true;
    var close = document.createElement("button");
    close.className = "close";
    close.textContent = "Back to the scene";
    veil.appendChild(player);
    veil.appendChild(close);
    body.appendChild(veil);
    function onKey(event) { if (event.code === "Escape") leave(); }
    function leave() { veil.remove(); document.removeEventListener("keydown", onKey); watch.focus(); }
    close.addEventListener("click", leave);
    veil.addEventListener("click", function (event) { if (event.target === veil) leave(); });
    document.addEventListener("keydown", onKey);
    close.focus();
  });
})();
