// Airport Heatmap: the accumulation buffer and its tone mapping
(function () {
  var bad = 0;
  function ok(name, cond) { if (!cond) { bad++; print('FAIL heatmap: ' + name); } }
  var f = new FC.HeatField(200, 100), out = new Uint8ClampedArray(200 * 100 * 4);
  f.line(20, 50, 0, 180, 50, 30000, 'd');
  var total = 0;
  for (var i = 3; i < f.acc.length; i += 4) total += f.acc[i];
  ok('a line adds its length', Math.abs(total - 160) < 0.5);
  f.line(-500, -10, 0, -20, 50, 0, 'a');                 // outside: no effect, no crash
  f.line(-50, 20, 5000, 250, 80, 5000, 'a');             // crosses the whole picture
  f.ref = f.measure();
  f.paint(out, null);
  var px = function (x, y) { var p = (y * 200 + x) * 4; return [out[p], out[p + 1], out[p + 2], out[p + 3]]; };
  ok('background is black and opaque', String(px(5, 95)) === '0,0,0,255');
  ok('low departure is red-orange', px(30, 50)[0] > px(30, 50)[2]);
  ok('high departure is blue', px(170, 50)[2] > px(170, 50)[0]);
  f.paint(out, [232, 228, 216]);
  ok('paper background', String(px(5, 95)) === '232,228,216,255');
  f.clear();
  ok('clear', f.acc.every(function (v) { return v === 0; }) && f.measure() === 1.5);
  var demo = FC.heatDemo(50);
  ok('sample flights', demo.length === 50 && demo.every(function (t) { return t[4].length % 3 === 0 && t[4].every(isFinite); }));
  print('heatmap: ' + (bad ? bad + ' failing' : 'ok'));
  if (bad) throw new Error('heatmap tests failed');
})();
