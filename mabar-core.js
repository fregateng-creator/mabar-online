/**
 * mabar-core.js
 * Inti library Mabar Online: EventEmitter sederhana + utilitas bersama.
 * Dipakai di server (Node.js) maupun klien (browser). JS murni, tanpa dependency.
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.MabarCore = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** EventEmitter minimal: on, once, off, emit */
  function EventEmitter() {
    this._listeners = Object.create(null);
  }

  EventEmitter.prototype.on = function (event, fn) {
    if (typeof fn !== 'function') return this;
    (this._listeners[event] || (this._listeners[event] = [])).push(fn);
    return this;
  };

  EventEmitter.prototype.once = function (event, fn) {
    var self = this;
    function wrapper() {
      self.off(event, wrapper);
      fn.apply(null, arguments);
    }
    wrapper._original = fn;
    return this.on(event, wrapper);
  };

  EventEmitter.prototype.off = function (event, fn) {
    var list = this._listeners[event];
    if (!list) return this;
    if (!fn) {
      delete this._listeners[event];
      return this;
    }
    this._listeners[event] = list.filter(function (f) {
      return f !== fn && f._original !== fn;
    });
    return this;
  };

  EventEmitter.prototype.emit = function (event) {
    var list = this._listeners[event];
    if (!list || !list.length) return false;
    var args = Array.prototype.slice.call(arguments, 1);
    list.slice().forEach(function (fn) {
      try {
        fn.apply(null, args);
      } catch (e) {
        if (typeof console !== 'undefined') console.error('[Mabar] handler error:', e);
      }
    });
    return true;
  };

  EventEmitter.prototype.removeAllListeners = function () {
    this._listeners = Object.create(null);
    return this;
  };

  /** Sumber acak aman bila tersedia (browser / Node) */
  function _getRandomValues(arr) {
    try {
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        crypto.getRandomValues(arr);
        return arr;
      }
    } catch (e) { /* fallback di bawah */ }
    for (var i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
    return arr;
  }

  /** Membuat kode room berisi angka saja, panjang 4-9 digit */
  function buatKodeRoom(panjang) {
    var p = parseInt(panjang, 10);
    if (isNaN(p)) p = 6;
    if (p < 4) p = 4;
    if (p > 9) p = 9;
    var bytes = _getRandomValues(new Uint8Array(p));
    var kode = '';
    for (var i = 0; i < p; i++) {
      kode += String(bytes[i] % 10);
    }
    // hindari kode yang seluruh digitnya 0 (kurang enak dibaca)
    if (/^0+$/.test(kode)) kode = buatKodeRoom(p);
    return kode;
  }

  /** Membuat ID unik untuk pemain */
  function buatIdPemain() {
    var bytes = _getRandomValues(new Uint8Array(12));
    var hex = '';
    for (var i = 0; i < bytes.length; i++) {
      hex += ('0' + bytes[i].toString(16)).slice(-2);
    }
    return 'p_' + hex;
  }

  function sekarang() {
    return Date.now();
  }

  function sanitasiNama(nama) {
    var s = String(nama == null ? '' : nama).trim();
    s = s.replace(/[<>]/g, '');
    if (s.length > 20) s = s.slice(0, 20);
    return s || 'Anonim';
  }

  return {
    EventEmitter: EventEmitter,
    buatKodeRoom: buatKodeRoom,
    buatIdPemain: buatIdPemain,
    sanitasiNama: sanitasiNama,
    sekarang: sekarang
  };
});
