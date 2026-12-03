/* Revolving pictures after the RSVP card: they travel along a shallow "U" by themselves, and a
   guest can drag, flick or use the arrow keys to spin them. The pictures come from the couple's
   private Drive (the "Slideshow photo" rows in Settings), only once a code checks out. */
(function () {
  var MIN = 5;            // with fewer pictures, they repeat until there are at least this many
  var SPEED = -0.12;      // pictures per second by themselves (negative: to the left)
  var MAX_FLICK = 7;      // fastest spin, in pictures per second
  var BASE = 240, SIDE = 268;             // sizes below are for a picture 240 wide; SIDE: how big each one looks overall
  var CARD = { w: 228, h: 290, x: 14, y: 14, pw: 200, ph: 222 };   // white frame drawn around a plain photo
  var LAND_CARD = { w: 290, h: 228, x: 14, y: 14, pw: 262, ph: 200 };   // the same frame, on its side, for a landscape photo
  var TILT = [-5, 7, -8, 6, -4];          // plain photos lean a little, alternating
  var CUT_TILT = [-2.5, 3.5, -4, 3, -2];  // cut-outs already lean in their own artwork, so only a nudge
  var STEP = 1.06;                        // air between neighbours, as a share of the widest leaning picture
  var box = document.getElementById('slideshow'), items = [];
  var ids = [], pics = {}, turn = 0;      // pics[id]: undefined (loading), null (couldn't load) or the picture
  var pos = 0, v = 0, goal = null, size = { w: 0, step: 1, rise: 0, floor: 0 };
  var dragging = false, hovering = false, keyed = false, inView = false, raf = 0, last = 0;
  var px = 0, pt = 0, flick = 0;
  var calm = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (!box) return;

  /* ---------- pictures ---------- */
  // A see-through picture (like a cut-out polaroid) is trimmed to what's visible; a plain photo gets a frame.
  function prepare(img) {
    var nw = img.naturalWidth, nh = img.naturalHeight;
    if (!nw || !nh) return null;
    var s = Math.min(1, 400 / Math.max(nw, nh)), w = Math.max(1, Math.round(nw * s)), h = Math.max(1, Math.round(nh * s));
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0, w, h);
    var a = x.getImageData(0, 0, w, h).data;
    function alpha(i, j) { return a[(j * w + i) * 4 + 3]; }
    if (Math.min(alpha(0, 0), alpha(w - 1, 0), alpha(0, h - 1), alpha(w - 1, h - 1)) > 200) {
      var card = nw >= nh ? LAND_CARD : CARD;   // a wide photo gets a wide frame instead of being cropped to portrait
      return { img: img, w: card.w, h: card.h, framed: true, card: card };
    }
    var l = w, t = h, r = -1, b = -1;
    for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) if (alpha(i, j) > 24) {
      if (i < l) l = i; if (i > r) r = i; if (j < t) t = j; if (j > b) b = j;
    }
    if (r < 0) return null;
    l = Math.max(0, l - 1) / s; t = Math.max(0, t - 1) / s;
    var sw = Math.min(nw, (r + 2) / s) - l, sh = Math.min(nh, (b + 2) / s) - t, k = SIDE / Math.sqrt(sw * sh);
    k = Math.min(k, LAND_CARD.w / sw, 360 / sh);   // a cut-out is never wider than the landscape frame
    return { img: img, w: sw * k, h: sh * k, sx: l, sy: t, sw: sw, sh: sh };
  }
  function paint(canvas, pic) {
    var card = (pic && pic.card) || CARD;
    var d = 2, w = pic ? pic.w : card.w, h = pic ? pic.h : card.h;
    canvas.width = Math.round(w * d); canvas.height = Math.round(h * d);
    var x = canvas.getContext('2d');
    x.scale(d, d); x.imageSmoothingQuality = 'high';
    if (pic && !pic.framed) { x.drawImage(pic.img, pic.sx, pic.sy, pic.sw, pic.sh, 0, 0, w, h); return; }
    x.fillStyle = '#FFFDF9'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#EFE6E2'; x.fillRect(card.x, card.y, card.pw, card.ph);   // empty frame while it loads
    if (!pic) return;
    var iw = pic.img.naturalWidth, ih = pic.img.naturalHeight, k = Math.max(card.pw / iw, card.ph / ih);
    var sw = card.pw / k, sh = card.ph / k;
    x.drawImage(pic.img, (iw - sw) / 2, (ih - sh) * 0.4, sw, sh, card.x, card.y, card.pw, card.ph);
  }
  function fill(it) {
    var pic = pics[it.id];
    it.w = pic ? pic.w : CARD.w; it.h = pic ? pic.h : CARD.h;
    paint(it.canvas, pic);
    // Every picture leans a little so the row doesn't look like a grid; cut-outs get a gentler angle.
    var deg = (pic && !pic.framed) ? CUT_TILT[it.i % CUT_TILT.length] : TILT[it.i % TILT.length];
    it.canvas.style.transform = 'rotate(' + deg + 'deg)';
  }
  function build() {
    var good = ids.filter(function (id) { return pics[id] !== null; }), list = good.slice();
    while (list.length && list.length < MIN) list = list.concat(good);
    box.innerHTML = ''; goal = null;
    items = list.map(function (id, i) {
      var it = { id: id, i: i, node: document.createElement('div'), canvas: document.createElement('canvas') };
      it.node.className = 'slide';
      it.node.appendChild(it.canvas); box.appendChild(it.node);
      fill(it);
      return it;
    });
    box.hidden = !items.length;
    layout();
  }
  function load(id, get, mine) {
    function done(pic) {
      if (mine !== turn) return;   // another code was entered meanwhile
      pics[id] = pic;
      if (!pic) { build(); return; }
      items.forEach(function (it) { if (it.id === id) fill(it); });
      layout();
    }
    get(id, function (url) {
      if (!url) return done(null);
      var img = new Image();
      img.onload = function () { var p = null; try { p = prepare(img); } catch (e) {} done(p); };
      img.onerror = function () { done(null); };
      img.src = url;
    });
  }

  /* ---------- where everything goes ---------- */
  function layout() {
    var full = box.clientWidth, n = items.length;
    if (!full || !n) return;
    // A phone sizes the pictures so a landscape one is 90% of the screen width; a desktop uses a fixed size.
    var vw = document.documentElement.clientWidth || full;
    var narrow = vw < 760;
    var w = narrow ? Math.min((0.9 * vw) * BASE / LAND_CARD.w, 348) : Math.min(400, full * 0.52);
    var k = w / BASE, tallest = 0, widest = 0;
    size.w = w; size.rise = w * (narrow ? 0.42 : 0.55);
    var level = Math.cos(8 * Math.PI / 180), lean = Math.sin(8 * Math.PI / 180);
    items.forEach(function (it) {
      it.canvas.style.width = it.w * k + 'px'; it.canvas.style.height = it.h * k + 'px';
      it.dx = -it.w * k / 2; it.dh = it.h * k;
      tallest = Math.max(tallest, it.dh);
      widest = Math.max(widest, it.w * k * level + it.dh * lean);   // how wide a leaning picture really is
    });
    // Spacing is measured from the widest leaning picture, so two landscape ones can never touch.
    size.step = Math.max(widest, w * 0.7) * STEP;
    tallest = Math.max(tallest, 320 * k);   // steady height while pictures come in
    var tiltPad = Math.round(w * 0.1);      // room for the corners of the leaning pictures
    var reach = climb(Math.min(2.3, (full / 2 + w / 2) / size.step));   // how high the pictures at the edges get
    box.style.height = Math.round(reach + tallest + tiltPad + 40) + 'px';
    size.floor = reach + tallest / 2 + tiltPad + 12;
    draw();
  }
  function climb(u) { return size.rise * (Math.sqrt(u * u + 0.16) - 0.4); }   // a rounded V
  function draw() {
    var n = items.length, edge = Math.min(2.5, n / 2);
    items.forEach(function (it, i) {
      var u = ((i - Math.floor(n / 2) + pos + n / 2) % n + n) % n - n / 2, far = Math.abs(u);
      it.node.style.transform = 'translate3d(' + (u * size.step + it.dx).toFixed(2) + 'px,' +
        (size.floor - climb(u) - it.dh / 2).toFixed(2) + 'px,0)';
      it.node.style.opacity = Math.max(0, Math.min(1, (edge - far) / 0.45)).toFixed(3);   // fades where it goes round
      it.node.style.zIndex = String(100 - Math.round(far * 10));
    });
  }
  function frame(t) {
    raf = 0;
    if (!inView || box.hidden) { last = 0; return; }
    var dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
    last = t;
    if (!dragging) {
      if (goal !== null) {
        pos += (goal - pos) * (1 - Math.exp(-dt * 7));
        if (Math.abs(goal - pos) < 0.002) { pos = goal; goal = null; }
      } else {
        var rest = calm || hovering || keyed ? 0 : SPEED;
        v += (rest - v) * (1 - Math.exp(-dt * 1.8));   // a flick slows down gently to the usual pace
        pos += v * dt;
      }
      draw();
    }
    raf = requestAnimationFrame(frame);
  }
  function wake() { if (!raf && inView && !box.hidden) { last = 0; raf = requestAnimationFrame(frame); } }

  /* ---------- spinning by hand ---------- */
  function down(e) {
    if (dragging || (e.pointerType === 'mouse' && e.button !== 0)) return;
    dragging = true; goal = null; v = 0; flick = 0; px = e.clientX; pt = e.timeStamp;
    box.classList.add('dragging');
    try { box.setPointerCapture(e.pointerId); } catch (err) {}
  }
  function move(e) {
    if (!dragging) return;
    var d = (e.clientX - px) / size.step, dt = Math.max(1, e.timeStamp - pt) / 1000;
    pos += d; flick = flick * 0.6 + (d / dt) * 0.4;
    px = e.clientX; pt = e.timeStamp;
    draw();
  }
  function up(e) {
    if (!dragging) return;
    dragging = false;
    box.classList.remove('dragging');
    v = e.type === 'pointerup' && e.timeStamp - pt < 90 ? Math.max(-MAX_FLICK, Math.min(MAX_FLICK, flick)) : 0;
    wake();
  }
  function key(e) {
    var dir = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    goal = (goal !== null ? goal : Math.round(pos)) + dir; v = 0;
    wake();
  }

  var ready = false;
  function start() {
    ready = true;
    box.addEventListener('pointerdown', down);
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerup', up);
    box.addEventListener('pointercancel', up);   // the guest is scrolling the page instead
    box.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') hovering = true; });
    box.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hovering = false; });
    box.addEventListener('keydown', key);
    box.addEventListener('focus', function () { try { keyed = box.matches(':focus-visible'); } catch (err) {} });
    box.addEventListener('blur', function () { keyed = false; });
    window.addEventListener('resize', layout);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (ents) { inView = ents[ents.length - 1].isIntersecting; wake(); }, { rootMargin: '80px' }).observe(box);
    } else inView = true;
  }
  window.WeddingSlideshow = {
    // list: photo ids in order; get(id, callback): fetches one, calling back with its data URL ('' if it can't)
    show: function (list, get) {
      var mine = ++turn;
      ids = (list || []).slice(); pics = {};
      if (!ready) start();
      build();
      ids.forEach(function (id) { load(id, get, mine); });
      wake();
    },
    hide: function () { turn++; ids = []; pics = {}; items = []; box.innerHTML = ''; box.hidden = true; }
  };
})();
