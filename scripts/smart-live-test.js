'use strict';
const assert = require('node:assert/strict');
const values = {};
const ch = (name, id, extra = {}) => ({ name, group: 'TV', epgId: 'test', url: 'https://example.test/' + id, ...extra });
const fhd = ch('Test FHD', 1), hd = ch('Test HD', 2), sd = ch('Test SD', 3);
global.App = {
  prefs: { get: (k,d) => values[k] ?? d, set: (k,v) => { values[k] = v; } },
  lock: { visible: c => !c.locked }, manage: { visible: c => !c.hidden },
  sources: { data: { live: [sd, fhd, hd, hd, ch('Test HD', 4, {locked:true}),
    ch('Test HD', 5, {hidden:true}), ch('Test HD', 6, {epgId:'other'}),
    ch('Test 2 HD', 7), ch('Test HD', 8, {epgId:'', group:'Other'})] } },
  recorder: { active: false }, toast() {}
};
require('../js/smart-live');
const s = App.smartLive.session(fhd);
assert.deepEqual(s.urls, [fhd.url, hd.url, sd.url]);
assert.deepEqual(App.smartLive.session(hd).urls, [hd.url, sd.url]);
const p = { idx:0, attempts:s.urls.map(url => ({url})), note(){}, start(){}, video:{readyState:4} };
s.mark(p,'starts');
s.mark(p,'stalls');
assert.equal(p.idx, 0);
App.recorder.active = true;
s.mark(p,'stalls');
assert.equal(p.idx, 0);
App.recorder.active = false;
s.mark(p,'stalls');
assert.equal(p.idx, 1);
const clock = Date.now;
let now = clock();
Date.now = () => now;
s.tick(p);
now += 119999;
s.tick(p);
assert.equal(p.idx, 1);
now++;
s.tick(p);
assert.equal(p.idx, 0);
s.mark(p,'errors');
assert.equal(p.idx, 1);
s.tick(p);
now += 121000;
s.tick(p);
assert.equal(p.idx, 1);
Date.now = clock;
s.mark(p, 'errors', false);
assert.ok(!JSON.stringify(values).includes('example.test'));
assert.deepEqual(App.smartLive.session(fhd).urls, [fhd.url,sd.url,hd.url]);
console.log('Akıllı yayın testleri geçti.');

