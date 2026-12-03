/* Dugar Portfolio - image clean-up before OCR (pure functions on grey pixel arrays, no DOM).
 * Browser: window.OcrPrep (app.js draws the photo on a canvas, hands the pixels here, draws the result back).
 * Node: require('./js/ocrprep.js') - tests run the same code on a decoded screenshot and feed the result to tesseract.
 * 2.8.1: phone screenshots of PDFs have dark status / navigation bars, a grey viewer background around the page and
 * values printed in small light-grey italics (#aaa-#bbb). Tesseract skips such text on the raw image, so we
 *   1. crop to the document (drop dark bars and the grey surround),
 *   2. upscale small images to ~2400 px wide (tesseract wants ~30 px tall capitals),
 *   3. stretch contrast (1st-99th percentile) and
 *   4a. 'bin' mode: adaptive (local mean, Bradley) threshold, so faint grey text becomes solid black, or
 *   4b. 'gray' mode: no threshold, gamma-darken (grey 185 -> ~95) - the fallback pass. */
(function (root) {
  'use strict';
  function toGray(rgba, w, h) {
    var g = new Uint8Array(w * h);
    for (var i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
    return g;
  }
  // document box: longest run of rows that are mostly "paper" (near the bright end of the image), then the same for
  // columns inside it. Falls back to cutting only very dark bars at the top / bottom.
  function contentBox(g, w, h) {
    var hist = new Uint32Array(256), i, x, y;
    for (i = 0; i < g.length; i += 7) hist[g[i]]++;
    var tot = 0, acc = 0, p90 = 255; for (i = 0; i < 256; i++) tot += hist[i];
    for (i = 0; i < 256; i++) { acc += hist[i]; if (acc >= tot * 0.9) { p90 = i; break; } }
    var bright = Math.max(150, p90 - 22);
    function run(n, frac) { // longest run of true, allowing short gaps (table rules, logos)
      var best = [0, -1], s = -1, gap = 0, maxGap = Math.max(6, Math.round(n * 0.02)), last = -1;
      for (var k = 0; k < n; k++) {
        if (frac(k) >= 0.55) { if (s < 0) s = k; last = k; gap = 0; }
        else if (s >= 0 && ++gap > maxGap) { if (last - s > best[1] - best[0]) best = [s, last]; s = -1; gap = 0; }
      }
      if (s >= 0 && last - s > best[1] - best[0]) best = [s, last];
      return best;
    }
    var rows = run(h, function (yy) { var c = 0, o = yy * w; for (var xx = 0; xx < w; xx += 2) if (g[o + xx] >= bright) c++; return c / Math.ceil(w / 2); });
    var box = null;
    if (rows[1] - rows[0] > h * 0.25) {
      var cols = run(w, function (xx) { var c = 0, n = 0; for (var yy = rows[0]; yy <= rows[1]; yy += 2) { n++; if (g[yy * w + xx] >= bright) c++; } return c / n; });
      if (cols[1] - cols[0] > w * 0.4) box = { x: cols[0], y: rows[0], w: cols[1] - cols[0] + 1, h: rows[1] - rows[0] + 1 };
    }
    if (!box) { // dark bars only (status bar on top, navigation bar at the bottom)
      var rowMean = function (yy) { var s2 = 0, o = yy * w; for (var xx = 0; xx < w; xx += 3) s2 += g[o + xx]; return s2 / Math.ceil(w / 3); };
      var top = 0, bot = h - 1;
      while (top < h * 0.2 && rowMean(top) < 90) top++;
      while (bot > h * 0.8 && rowMean(bot) < 90) bot--;
      box = { x: 0, y: top, w: w, h: bot - top + 1 };
    }
    var pad = 6; box.x = Math.max(0, box.x - pad); box.y = Math.max(0, box.y - pad);
    box.w = Math.min(w - box.x, box.w + 2 * pad); box.h = Math.min(h - box.y, box.h + 2 * pad);
    return box;
  }
  function cropScale(g, w, h, b, sc) { // bilinear
    var W = Math.max(1, Math.round(b.w * sc)), H = Math.max(1, Math.round(b.h * sc)), o = new Uint8Array(W * H);
    for (var Y = 0; Y < H; Y++) {
      var fy = Math.min(b.h - 1, Math.max(0, (Y + 0.5) / sc - 0.5)), y0 = fy | 0, y1 = Math.min(b.h - 1, y0 + 1), dy = fy - y0;
      var r0 = (b.y + y0) * w + b.x, r1 = (b.y + y1) * w + b.x;
      for (var X = 0; X < W; X++) {
        var fx = Math.min(b.w - 1, Math.max(0, (X + 0.5) / sc - 0.5)), x0 = fx | 0, x1 = Math.min(b.w - 1, x0 + 1), dx = fx - x0;
        var a = g[r0 + x0] + (g[r0 + x1] - g[r0 + x0]) * dx, c = g[r1 + x0] + (g[r1 + x1] - g[r1 + x0]) * dx;
        o[Y * W + X] = a + (c - a) * dy + 0.5;
      }
    }
    return { g: o, w: W, h: H };
  }
  function stretch(g, gamma) {
    var hist = new Uint32Array(256), i; for (i = 0; i < g.length; i++) hist[g[i]]++;
    var lo = 0, hi = 255, acc = 0;
    for (i = 0; i < 256; i++) { acc += hist[i]; if (acc > g.length * 0.01) { lo = i; break; } }
    acc = 0; for (i = 255; i >= 0; i--) { acc += hist[i]; if (acc > g.length * 0.01) { hi = i; break; } }
    if (hi - lo < 40) { lo = Math.max(0, lo - 20); hi = Math.min(255, hi + 20); }
    var lut = new Uint8Array(256);
    for (i = 0; i < 256; i++) { var v = Math.min(1, Math.max(0, (i - lo) / (hi - lo))); lut[i] = Math.round(255 * Math.pow(v, gamma || 1)); }
    for (i = 0; i < g.length; i++) g[i] = lut[g[i]];
    return g;
  }
  // Bradley adaptive threshold: ink when darker than (1 - t) x the local mean; uniform areas (white page, grey
  // background) stay white. Light grey text on white (185 on 255) is ink.
  function adaptive(g, w, h, win, t) {
    var n1 = (w + 1) * (h + 1), I = n1 * 255 < 4.2e9 ? new Uint32Array(n1) : new Float64Array(n1), x, y; // Uint32 halves memory on phones
    for (y = 1; y <= h; y++) { var rs = 0; for (x = 1; x <= w; x++) { rs += g[(y - 1) * w + x - 1]; I[y * (w + 1) + x] = I[(y - 1) * (w + 1) + x] + rs; } }
    var r = win >> 1, o = new Uint8Array(w * h);
    for (y = 0; y < h; y++) {
      var ya = Math.max(0, y - r), yb = Math.min(h, y + r + 1);
      for (x = 0; x < w; x++) {
        var xa = Math.max(0, x - r), xb = Math.min(w, x + r + 1), n = (yb - ya) * (xb - xa);
        var s = I[yb * (w + 1) + xb] - I[ya * (w + 1) + xb] - I[yb * (w + 1) + xa] + I[ya * (w + 1) + xa];
        o[y * w + x] = g[y * w + x] * n < s * (1 - t) ? 0 : 255;
      }
    }
    return o;
  }
  // table rules: tesseract reads bold header cells inside boxes as garbage ("Et I CU wall") because the cell borders
  // touch the letters. Paint long horizontal / vertical dark runs white (no letter is that long).
  function removeLines(g, w, h, dark) {
    var minH = Math.max(80, Math.round(w / 18)), minV = Math.max(45, Math.round(w / 45)), x, y, s, k, kill = new Uint8Array(w * h);
    for (y = 0; y < h; y++) {
      s = -1;
      for (x = 0; x <= w; x++) {
        var ink = x < w && g[y * w + x] < dark;
        if (ink && s < 0) s = x; else if (!ink && s >= 0) { if (x - s >= minH) for (k = s; k < x; k++) kill[y * w + k] = 1; s = -1; }
      }
    }
    for (x = 0; x < w; x++) {
      s = -1;
      for (y = 0; y <= h; y++) {
        var ink2 = y < h && g[y * w + x] < dark;
        if (ink2 && s < 0) s = y; else if (!ink2 && s >= 0) { if (y - s >= minV) for (k = s; k < y; k++) kill[k * w + x] = 1; s = -1; }
      }
    }
    for (k = 0; k < g.length; k++) if (kill[k]) g[k] = 255;
    return g;
  }
  function otsu(g) {
    var hist = new Float64Array(256), i; for (i = 0; i < g.length; i++) hist[g[i]]++;
    var sum = 0; for (i = 0; i < 256; i++) sum += i * hist[i];
    var sB = 0, wB = 0, best = 0, th = 128;
    for (i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; var wF = g.length - wB; if (!wF) break; sB += i * hist[i]; var mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF); if (v > best) { best = v; th = i; } }
    return th;
  }
  /* prepare(gray, w, h, opts) -> { g, w, h, box, scale }
   * opts.mode 'bin' (adaptive threshold, default) | 'gray' (contrast + gamma, no threshold); opts.targetW (default 2400);
   * opts.maxScale (default 3); opts.noCrop. */
  function prepare(g, w, h, opts) {
    opts = opts || {};
    var box = opts.noCrop ? { x: 0, y: 0, w: w, h: h } : contentBox(g, w, h);
    var tw = opts.targetW || 2400, sc = Math.min(opts.maxScale || 3, Math.max(1, tw / box.w));
    if (box.w * sc > 4200) sc = 4200 / box.w; // very wide scans: shrink to keep memory sane
    var r = cropScale(g, w, h, box, sc);
    if (opts.mode === 'gray') { stretch(r.g, 2.2); if (opts.lines !== false) removeLines(r.g, r.w, r.h, 140); }
    else { stretch(r.g, 1); r.g = adaptive(r.g, r.w, r.h, Math.max(25, Math.round(r.w / 40) | 1), opts.t || 0.15); if (opts.lines !== false) removeLines(r.g, r.w, r.h, 128); }
    return { g: r.g, w: r.w, h: r.h, box: box, scale: sc };
  }
  function grayToRgba(g, out) { out = out || new Uint8ClampedArray(g.length * 4); for (var i = 0, j = 0; i < g.length; i++, j += 4) { out[j] = out[j + 1] = out[j + 2] = g[i]; out[j + 3] = 255; } return out; }
  var OcrPrep = { toGray: toGray, contentBox: contentBox, prepare: prepare, grayToRgba: grayToRgba, otsu: otsu, adaptive: adaptive, stretch: stretch };
  if (typeof module !== 'undefined' && module.exports) module.exports = OcrPrep;
  else root.OcrPrep = OcrPrep;
})(typeof window !== 'undefined' ? window : this);
