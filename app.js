/* جولة السلامة ٣٦٠ — تفتيش مخاطر في بيئة عمل
   بانوراما ٣٦٠ مرسومة مسبقًا (equirectangular) + عارض WebGL مكتوب يدويًا.
   لا اعتماد على أي مكتبة خارجية ولا على أي طلب شبكة غير ملف البانوراما المحلي. */
'use strict';

var PANO_URL = 'panorama.jpg';
var EYE = [0, 1.6, 0];           // موضع الكاميرا داخل المشهد (متر)
var FOV_Y = 72 * Math.PI / 180;  // مجال الرؤية الرأسي في وضع الشاشة العادية

var HAZARDS = [
  {
    id: 'cable', p: [0.5, 0.05, 2.45],
    title: 'كابل كهربائي ممدود في ممر المشي',
    text: 'كابل تمديد عابر لممر الحركة. أخطر ما فيه أنه غير مثبّت ولا مغطّى، فيتحول إلى حاجز تعثّر، وإذا انسحب طرفه من المقبس قد يبقى موصّلًا بالكهرباء على الأرض. المعالجة: تثبيت الكابل على الحائط أو تغطيته بجسر كابلات، وفصل الكهرباء قبل تحريكه.'
  },
  {
    id: 'spill', p: [1.55, 0.02, 3.3],
    title: 'بقعة سائل على الأرض',
    text: 'سائل مسكوب بجانب مسار الحركة. السائل يخفي حالة الأرض تحته، ويجعل الانزلاق مفاجئًا. المعالجة: وضع لافتة تحذير فورًا، تنشيف البقعة، ثم البحث عن مصدر التسريب وإصلاحه.'
  },
  {
    id: 'gas', p: [3.0, 0.7, -4.2],
    title: 'أسطوانة غاز غير مثبّتة',
    text: 'أسطوانة غاز واقفة دون سلسلة تثبيت قريبة من رفوف التخزين. أي ارتطام بعربة أو سقوطها قد يضرّ صمامها ويسبب تسريبًا. المعالجة: تثبيت الأسطوانة بسلسلة أو حامل، وإبعادها عن مسارات العربات ومصادر الحرارة.'
  },
  {
    id: 'exit', p: [-0.55, 1.0, -4.8],
    title: 'مخرج طوارئ مسدود',
    text: 'صناديق مخزّنة أمام باب الطوارئ. الباب موجود لكن لا يمكن فتحه بالكامل، وهذا يلغي الغرض من المخرج وقت الحريق أو الإخلاء. المعالجة: إخلاء مسافة الباب بالكامل، وتخطيط الأرض بمنطقة ممنوعة الوقوف أمامها.'
  },
  {
    id: 'overhang', p: [4.7, 2.05, 2.35],
    title: 'صندوق متجاوز لحافة الرف',
    text: 'صندوق على الرف العلوي يتجاوز الحافة الأمامية. مركز ثقله خارج الرف، وأي اهتزاز أو سحب لصندوق مجاور قد يُسقطه على من يقف تحته. المعالجة: إعادة الصندوق إلى الخلف بحيث لا يتجاوز الحافة، وتقليل ارتفاع التخزين في الرفوف العلوية.'
  },
  {
    id: 'pallet', p: [2.5, 1.0, 5.25],
    title: 'بالتة مسندة على الحائط',
    text: 'بالتة خشبية واقفة بانحناء على الحائط دون تثبيت. الوضع غير المستقر يجعلها تسقط عند أول لمسة، وحافتها الخشبية قد تسبب إصابة مباشرة. المعالجة: تخزين البالات أفقية في حامل مخصص، أو تثبيتها رأسية بإحكام.'
  }
];

var state = {
  running: false, found: {}, score: 0, startAt: 0, elapsed: 0,
  yaw: 0, pitch: 0, drag: null, orientation: false, orientBase: null,
  xr: null, rafId: 0
};

function $(id) { return document.getElementById(id); }
var ui = {
  gl: $('gl'), markers: $('markers'), hud: $('hud'), intro: $('intro'), result: $('result'),
  card: $('card'), cardTitle: $('card-title'), cardText: $('card-text'), cardClose: $('card-close'),
  found: $('found'), total: $('total'), score: $('score'), timer: $('timer'),
  listFound: $('list-found'), listMissed: $('list-missed'), resultScore: $('result-score'),
  resultTotal: $('result-total'), resultTitle: $('result-title'), resultNote: $('result-note'),
  controls: $('controls'), toast: $('toast'), support: $('support-note'), cardBadge: $('card-badge')
};

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function show(el) { el.classList.remove('hidden'); }
function hide(el) { el.classList.add('hidden'); }
function toast(msg, ms) {
  ui.toast.textContent = msg; show(ui.toast);
  clearTimeout(toast._t);
  toast._t = setTimeout(function () { hide(ui.toast); }, ms || 2600);
}

/* ---------- WebGL: عارض بانوراما ٣٦٠ بدون مكتبات ---------- */
var gl = ui.gl.getContext('webgl', { antialias: false, alpha: false, xrCompatible: true });
var pano = { tex: null, ready: false, w: 0, h: 0 };
var view = { right: [1, 0, 0], up: [0, 1, 0], fwd: [0, 0, -1], tanX: 1, tanY: 0.72, offX: 0, offY: 0 };

var VS = [
  'attribute vec2 aPos;',
  'varying vec2 vNdc;',
  'void main() { vNdc = aPos; gl_Position = vec4(aPos, 0.0, 1.0); }'
].join('\n');

var FS = [
  'precision highp float;',
  'varying vec2 vNdc;',
  'uniform sampler2D uTex;',
  'uniform vec3 uRight, uUp, uFwd;',
  'uniform vec2 uTan, uOff;',
  'void main() {',
  '  vec3 d = uFwd + uRight * (vNdc.x * uTan.x + uOff.x) + uUp * (vNdc.y * uTan.y + uOff.y);',
  '  d = normalize(d);',
  '  float u = atan(d.x, -d.z) / 6.28318530718 + 0.5;',
  '  float v = 0.5 - asin(clamp(d.y, -1.0, 1.0)) / 3.14159265359;',
  '  gl_FragColor = texture2D(uTex, vec2(u, v));',
  '}'
].join('\n');

function compile(src, type) {
  var s = gl.createShader(type);
  gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}

var prog = gl.createProgram();
gl.attachShader(prog, compile(VS, gl.VERTEX_SHADER));
gl.attachShader(prog, compile(FS, gl.FRAGMENT_SHADER));
gl.linkProgram(prog);
if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
gl.useProgram(prog);

var quad = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, quad);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
var aPos = gl.getAttribLocation(prog, 'aPos');
gl.enableVertexAttribArray(aPos);
gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

var U = {
  tex: gl.getUniformLocation(prog, 'uTex'), right: gl.getUniformLocation(prog, 'uRight'),
  up: gl.getUniformLocation(prog, 'uUp'), fwd: gl.getUniformLocation(prog, 'uFwd'),
  tan: gl.getUniformLocation(prog, 'uTan'), off: gl.getUniformLocation(prog, 'uOff')
};
gl.uniform1i(U.tex, 0);

function loadPano() {
  var img = new Image();
  img.onload = function () {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    pano.tex = t; pano.w = img.width; pano.h = img.height; pano.ready = true;
    draw();
  };
  img.onerror = function () { toast('لم يتم تحميل صورة البانوراما (panorama.jpg).'); };
  img.src = PANO_URL;
}

function basisFromAngles(yaw, pitch) {
  var cp = Math.cos(pitch), sp = Math.sin(pitch);
  var f = [Math.sin(yaw) * cp, sp, -Math.cos(yaw) * cp];
  var r = [Math.cos(yaw), 0, Math.sin(yaw)];
  var u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return { fwd: f, right: r, up: u };
}

function resize() {
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var w = Math.floor(ui.gl.clientWidth * dpr), h = Math.floor(ui.gl.clientHeight * dpr);
  if (ui.gl.width !== w || ui.gl.height !== h) { ui.gl.width = w; ui.gl.height = h; }
}

function setViewUniforms(b, tanX, tanY, offX, offY) {
  gl.uniform3fv(U.right, b.right);
  gl.uniform3fv(U.up, b.up);
  gl.uniform3fv(U.fwd, b.fwd);
  gl.uniform2f(U.tan, tanX, tanY);
  gl.uniform2f(U.off, offX || 0, offY || 0);
}

function draw() {
  if (state.xr) return;            // وضع XR يرسم عبر حلقة الجلسة
  resize();
  gl.viewport(0, 0, ui.gl.width, ui.gl.height);
  gl.clearColor(0.05, 0.06, 0.08, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  if (!pano.ready) return;
  var aspect = ui.gl.width / Math.max(1, ui.gl.height);
  var tanY = Math.tan(FOV_Y / 2);
  // في الوضع الرأسي نوسّع مجال الرؤية الأفقي حتى لا يبدو المشهد مكبّرًا
  if (aspect < 1) tanY = Math.max(tanY, Math.tan(33 * Math.PI / 180) / aspect);
  var tanX = tanY * aspect;
  var b = basisFromAngles(state.yaw, state.pitch);
  view.right = b.right; view.up = b.up; view.fwd = b.fwd;
  view.tanX = tanX; view.tanY = tanY; view.offX = 0; view.offY = 0;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, pano.tex);
  gl.useProgram(prog);
  setViewUniforms(b, tanX, tanY, 0, 0);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  placeMarkers();
}

/* ---------- مواضع علامات المخاطر على الشاشة ---------- */
function dirToHazard(p) {
  var d = [p[0] - EYE[0], p[1] - EYE[1], p[2] - EYE[2]];
  var len = Math.hypot(d[0], d[1], d[2]) || 1;
  return [d[0] / len, d[1] / len, d[2] / len];
}

function projectDir(d) {
  var x = d[0] * view.right[0] + d[1] * view.right[1] + d[2] * view.right[2];
  var y = d[0] * view.up[0] + d[1] * view.up[1] + d[2] * view.up[2];
  var z = d[0] * view.fwd[0] + d[1] * view.fwd[1] + d[2] * view.fwd[2];
  if (z <= 0.08) return null;
  var ndcX = (x / z - view.offX) / view.tanX;
  var ndcY = (y / z - view.offY) / view.tanY;
  if (Math.abs(ndcX) > 1.15 || Math.abs(ndcY) > 1.15) return null;
  return { x: (ndcX * 0.5 + 0.5) * ui.gl.clientWidth, y: (0.5 - ndcY * 0.5) * ui.gl.clientHeight };
}

function buildMarkers() {
  ui.markers.innerHTML = '';
  HAZARDS.forEach(function (h, i) {
    var b = document.createElement('button');
    b.className = 'marker'; b.type = 'button'; b.dataset.id = h.id;
    b.setAttribute('aria-label', 'خطر رقم ' + (i + 1));
    b.textContent = String(i + 1);
    b.addEventListener('click', function (e) { e.stopPropagation(); markFound(h.id); });
    ui.markers.appendChild(b);
    h.el = b;
  });
}

function placeMarkers() {
  if (state.xr) return;
  HAZARDS.forEach(function (h) {
    if (!h.el) return;
    if (h.el.classList.contains('found')) {
      var pf = projectDir(dirToHazard(h.p));
      if (pf) { h.el.style.left = pf.x + 'px'; h.el.style.top = pf.y + 'px'; h.el.style.display = 'grid'; }
      else h.el.style.display = 'none';
      return;
    }
    var p = projectDir(dirToHazard(h.p));
    if (p) { h.el.style.left = p.x + 'px'; h.el.style.top = p.y + 'px'; h.el.style.display = 'grid'; }
    else { h.el.style.display = 'none'; }
  });
}

/* ---------- التحكم في النظر ---------- */
var DRAG_K = 0.0038;
ui.gl.addEventListener('pointerdown', function (e) {
  if (!state.running || state.xr) return;
  state.drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
  ui.gl.classList.add('dragging');
  ui.gl.setPointerCapture(e.pointerId);
});
ui.gl.addEventListener('pointermove', function (e) {
  if (!state.drag || e.pointerId !== state.drag.id) return;
  var dx = e.clientX - state.drag.x, dy = e.clientY - state.drag.y;
  state.drag.x = e.clientX; state.drag.y = e.clientY;
  state.yaw -= dx * DRAG_K;
  state.pitch = clamp(state.pitch - dy * DRAG_K, -1.35, 1.35);
  if (state.yaw > Math.PI) state.yaw -= Math.PI * 2;
  if (state.yaw < -Math.PI) state.yaw += Math.PI * 2;
  draw();
});
function endDrag(e) {
  if (state.drag && e.pointerId === state.drag.id) { state.drag = null; ui.gl.classList.remove('dragging'); }
}
ui.gl.addEventListener('pointerup', endDrag);
ui.gl.addEventListener('pointercancel', endDrag);
ui.gl.addEventListener('pointerleave', endDrag);

window.addEventListener('keydown', function (e) {
  if (!state.running || state.xr) return;
  var k = 0.06, used = true;
  if (e.key === 'ArrowLeft') state.yaw += k;
  else if (e.key === 'ArrowRight') state.yaw -= k;
  else if (e.key === 'ArrowUp') state.pitch = clamp(state.pitch + k, -1.35, 1.35);
  else if (e.key === 'ArrowDown') state.pitch = clamp(state.pitch - k, -1.35, 1.35);
  else used = false;
  if (used) { e.preventDefault(); draw(); }
});

function onOrient(e) {
  if (!state.orientation || e.alpha === null) return;
  if (!state.orientBase) state.orientBase = { a: e.alpha, b: e.beta || 0 };
  var a = e.alpha - state.orientBase.a;
  var b = (e.beta || 0) - state.orientBase.b;
  state.yaw = -a * Math.PI / 180;
  state.pitch = clamp(b * Math.PI / 180 * 0.85, -1.1, 1.1);
  draw();
}

function toggleOrientation() {
  var btn = $('btn-orient');
  if (state.orientation) {
    state.orientation = false; state.orientBase = null;
    window.removeEventListener('deviceorientation', onOrient);
    btn.classList.remove('on');
    toast('تم إيقاف حركة الجهاز. اسحب بإصبعك للنظر.');
    return;
  }
  var start = function () {
    state.orientation = true; state.orientBase = null;
    window.addEventListener('deviceorientation', onOrient);
    btn.classList.add('on');
    toast('حرّك هاتفك لتدوير النظر.');
  };
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
    DeviceOrientationEvent.requestPermission().then(function (r) {
      if (r === 'granted') start(); else toast('لم يُسمح باستخدام حركة الجهاز.');
    }).catch(function () { toast('حركة الجهاز غير متاحة على هذا المتصفح.'); });
  } else if ('DeviceOrientationEvent' in window) {
    start();
  } else {
    toast('هذا المتصفح لا يوفّر حركة الجهاز. استخدم السحب.');
  }
}

/* ---------- النتيجة والتفسيرات ---------- */
function markFound(id) {
  if (!state.running || state.found[id]) return;
  var h = HAZARDS.filter(function (x) { return x.id === id; })[0];
  if (!h) return;
  state.found[id] = true;
  state.score += 10;
  if (h.el) { h.el.classList.add('found'); h.el.textContent = '✓'; h.el.setAttribute('aria-label', 'تم تسجيل: ' + h.title); }
  ui.found.textContent = Object.keys(state.found).length;
  ui.score.textContent = state.score;
  openCard(h);
}

function openCard(h) {
  ui.cardBadge.textContent = 'خطر تم تسجيله';
  ui.cardTitle.textContent = h.title;
  ui.cardText.textContent = h.text;
  show(ui.card);
}
ui.cardClose.addEventListener('click', function () {
  hide(ui.card);
  if (Object.keys(state.found).length === HAZARDS.length) endRun();
  else if (state.running) draw();
});

function fmtTime(ms) {
  var s = Math.floor(ms / 1000);
  var m = Math.floor(s / 60);
  return String(m).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

function tick() {
  if (!state.running) return;
  state.elapsed = Date.now() - state.startAt;
  ui.timer.textContent = fmtTime(state.elapsed);
  setTimeout(tick, 500);
}

function startRun() {
  state.running = true;
  state.found = {}; state.score = 0; state.elapsed = 0; state.startAt = Date.now();
  state.yaw = 0; state.pitch = 0;
  ui.found.textContent = '0'; ui.score.textContent = '0'; ui.timer.textContent = '00:00';
  hide(ui.intro); hide(ui.result); hide(ui.card);
  show(ui.hud); show(ui.controls);
  buildMarkers();
  tick();
  draw();
}

function endRun() {
  state.running = false;
  var foundIds = Object.keys(state.found);
  ui.resultScore.textContent = foundIds.length;
  ui.resultTotal.textContent = HAZARDS.length;
  ui.resultTitle.textContent = foundIds.length === HAZARDS.length
    ? 'تفتيش مكتمل — التقطت كل المخاطر' : 'انتهت الجولة';
  ui.listFound.innerHTML = '';
  ui.listMissed.innerHTML = '';
  HAZARDS.forEach(function (h) {
    var li = document.createElement('li');
    var b = document.createElement('b');
    b.textContent = h.title;
    li.appendChild(b);
    li.appendChild(document.createTextNode(h.text));
    if (state.found[h.id]) ui.listFound.appendChild(li); else ui.listMissed.appendChild(li);
  });
  if (!foundIds.length) ui.listFound.innerHTML = '<li>لم تسجّل أي خطر في هذه الجولة.</li>';
  if (foundIds.length === HAZARDS.length) ui.listMissed.innerHTML = '<li>لا شيء — كل المخاطر الستة مسجّلة.</li>';
  ui.resultNote.textContent = 'الوقت المستغرق: ' + fmtTime(state.elapsed) + '. النقاط: ' + state.score + '.';
  hide(ui.hud); hide(ui.controls); hide(ui.card); hide(ui.toast);
  show(ui.result);
  ui.markers.innerHTML = '';
}

/* ---------- الواقع الافتراضي (WebXR) ---------- */
var PTS_VS = [
  'attribute vec3 aPos;',
  'attribute float aFound;',
  'uniform mat4 uVP;',
  'uniform vec3 uEye;',
  'varying float vFound;',
  'void main() {',
  '  vFound = aFound;',
  '  gl_Position = uVP * vec4(aPos, 1.0);',
  '  float d = distance(aPos, uEye);',
  '  gl_PointSize = clamp(760.0 / max(d, 0.8), 9.0, 86.0);',
  '}'
].join('\n');

var PTS_FS = [
  'precision mediump float;',
  'varying float vFound;',
  'void main() {',
  '  vec2 q = gl_PointCoord - vec2(0.5);',
  '  float r = length(q);',
  '  if (r > 0.5) discard;',
  '  vec3 col = mix(vec3(0.98, 0.75, 0.16), vec3(0.20, 0.83, 0.60), vFound);',
  '  float ring = step(0.30, r) * step(r, 0.47);',
  '  float dotc = step(r, 0.17);',
  '  float a = max(ring, dotc);',
  '  if (a < 0.5) discard;',
  '  gl_FragColor = vec4(col, 1.0);',
  '}'
].join('\n');

var ptsProg = null, ptsBuf = null, ptsData = null, ptsVP = null, ptsEye = null, ptsPos = null, ptsFound = null;

function initPoints() {
  if (ptsProg) return;
  ptsProg = gl.createProgram();
  gl.attachShader(ptsProg, compile(PTS_VS, gl.VERTEX_SHADER));
  gl.attachShader(ptsProg, compile(PTS_FS, gl.FRAGMENT_SHADER));
  gl.linkProgram(ptsProg);
  ptsVP = gl.getUniformLocation(ptsProg, 'uVP');
  ptsEye = gl.getUniformLocation(ptsProg, 'uEye');
  ptsPos = gl.getAttribLocation(ptsProg, 'aPos');
  ptsFound = gl.getAttribLocation(ptsProg, 'aFound');
  ptsBuf = gl.createBuffer();
  ptsData = new Float32Array(HAZARDS.length * 4);
}

function drawPoints(viewM, projM, eye) {
  initPoints();
  var vp = mul4(projM, viewM);
  HAZARDS.forEach(function (h, i) {
    ptsData[i * 4] = h.p[0]; ptsData[i * 4 + 1] = h.p[1]; ptsData[i * 4 + 2] = h.p[2];
    ptsData[i * 4 + 3] = state.found[h.id] ? 1 : 0;
  });
  gl.useProgram(ptsProg);
  gl.uniformMatrix4fv(ptsVP, false, vp);
  gl.uniform3fv(ptsEye, eye);
  gl.bindBuffer(gl.ARRAY_BUFFER, ptsBuf);
  gl.bufferData(gl.ARRAY_BUFFER, ptsData, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(ptsPos);
  gl.vertexAttribPointer(ptsPos, 3, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(ptsFound);
  gl.vertexAttribPointer(ptsFound, 1, gl.FLOAT, false, 16, 12);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.drawArrays(gl.POINTS, 0, HAZARDS.length);
  gl.disable(gl.BLEND);
}

function mul4(a, b) {
  var o = new Float32Array(16);
  for (var c = 0; c < 4; c++) {
    for (var r = 0; r < 4; r++) {
      var s = 0;
      for (var k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  }
  return o;
}

function viewBasisFromMatrix(m) {
  return {
    right: [m[0], m[4], m[8]],
    up: [m[1], m[5], m[9]],
    fwd: [-m[2], -m[6], -m[10]]
  };
}

function xrFrame(time, frame) {
  var session = state.xr;
  if (!session) return;
  var pose = frame.getViewerPose(state.refSpace);
  if (pose) {
    var layer = session.renderState.baseLayer;
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
    gl.clearColor(0.05, 0.06, 0.08, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    var eye = [pose.transform.position.x, pose.transform.position.y, pose.transform.position.z];
    for (var i = 0; i < pose.views.length; i++) {
      var v = pose.views[i];
      var vp = layer.getViewport(v);
      gl.viewport(vp.x, vp.y, vp.width, vp.height);
      var b = viewBasisFromMatrix(v.transform.matrix);
      var P = v.projectionMatrix;
      var tanX = 1 / P[0], tanY = 1 / P[5], offX = P[8] / P[0], offY = P[9] / P[5];
      gl.useProgram(prog);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, pano.tex);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      setViewUniforms(b, tanX, tanY, offX, offY);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      drawPoints(v.transform.inverse.matrix, P, eye);
    }
  }
  session.requestAnimationFrame(xrFrame);
}

function onXRSelect(e) {
  var session = state.xr;
  if (!session || !state.running) return;
  var src = e.inputSource;
  var pose = e.frame.getPose(src.targetRaySpace, state.refSpace);
  if (!pose) return;
  var o = pose.transform.position, d = pose.transform.orientation;
  var fwd = [2 * (d.x * d.z + d.w * d.y), 2 * (d.y * d.z - d.w * d.x), 1 - 2 * (d.x * d.x + d.y * d.y)];
  var best = null, bestDot = -1;
  HAZARDS.forEach(function (h) {
    if (state.found[h.id]) return;
    var to = [h.p[0] - o.x, h.p[1] - o.y, h.p[2] - o.z];
    var len = Math.hypot(to[0], to[1], to[2]) || 1;
    var dot = (to[0] * fwd[0] + to[1] * fwd[1] + to[2] * fwd[2]) / len;
    if (dot > 0.965 && dot > bestDot) { bestDot = dot; best = h; }
  });
  if (best) markFound(best.id);
  else toast('وجّه مؤشر اليد أو وحدة التحكم نحو الخطر واضغط من جديد.', 1800);
}

function enterVR() {
  if (!navigator.xr || !state.running) return;
  navigator.xr.requestSession('immersive-vr', {
    optionalFeatures: ['local-floor', 'bounded-floor']
  }).then(function (session) {
    state.xr = session;
    hide(ui.markers);
    return gl.makeXRCompatible().then(function () {
      session.updateRenderState({ baseLayer: new XRWebGLLayer(session, gl) });
      return session.requestReferenceSpace('local-floor').catch(function () {
        return session.requestReferenceSpace('local');
      });
    }).then(function (ref) {
      state.refSpace = ref;
      session.addEventListener('select', onXRSelect);
      session.addEventListener('end', function () {
        state.xr = null;
        show(ui.markers);
        draw();
      });
      session.requestAnimationFrame(xrFrame);
      toast('أنت داخل الواقع الافتراضي. اضغط زر التحديد على الخطر المسجّل بالنقطة.', 4000);
    });
  }).catch(function (err) {
    toast('تعذّر بدء جلسة الواقع الافتراضي: ' + (err && err.message ? err.message : 'غير مدعوم') + '.', 4000);
  });
}
/* ---------- التهيئة ---------- */
function initXRSupport() {
  var note = ui.support;
  if (!navigator.xr) {
    note.textContent = 'هذا المتصفح لا يوفّر WebXR، لذا زر الواقع الافتراضي غير متاح. الجولة تعمل بالسحب أو بحركة الجهاز على الهاتف.';
    return;
  }
  navigator.xr.isSessionSupported('immersive-vr').then(function (ok) {
    if (ok) {
      show($('btn-vr'));
      show($('btn-vr-intro'));
      note.textContent = 'هذا المتصفح يدعم الواقع الافتراضي (WebXR). يمكنك الدخول بالنظارة بعد بدء الجولة.';
    } else {
      note.textContent = 'المتصفح يوفّر WebXR لكنه لا يدعم جلسة واقع افتراضي غامر على هذا الجهاز. الجولة تعمل بالسحب أو بحركة الجهاز.';
    }
  }).catch(function () {
    note.textContent = 'تعذّر التحقق من دعم الواقع الافتراضي. الجولة تعمل بالسحب أو بحركة الجهاز.';
  });
}

$('btn-start').addEventListener('click', startRun);
$('btn-again').addEventListener('click', startRun);
$('btn-end').addEventListener('click', endRun);
$('btn-orient').addEventListener('click', toggleOrientation);
$('btn-reset').addEventListener('click', function () {
  state.yaw = 0; state.pitch = 0; state.orientBase = null; draw();
});
$('btn-vr').addEventListener('click', enterVR);
$('btn-vr-intro').addEventListener('click', function () {
  startRun();
  setTimeout(enterVR, 120);
});

window.addEventListener('resize', function () { draw(); });
window.addEventListener('orientationchange', function () { setTimeout(draw, 250); });

ui.total.textContent = String(HAZARDS.length);
ui.resultTotal.textContent = String(HAZARDS.length);
initXRSupport();
loadPano();
draw();
