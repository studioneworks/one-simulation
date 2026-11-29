import * as THREE from 'three';

/**
 * 언리얼 에디터식 뷰포트 조작
 *  - 우클릭 드래그: 둘러보기 / 누른 채 W A S D: 이동, Q E: 아래·위, 휠: 이동 속도, Shift: 빠르게
 *  - 좌클릭 드래그: 전후 이동 + 좌우 회전
 *  - 가운데 버튼(또는 좌+우) 드래그: 팬
 *  - Alt+좌클릭 드래그: 초점 중심 오빗 / Alt+우클릭 드래그: 돌리
 *  - 휠: 앞뒤 이동
 */
export class FlyNav {
  constructor(camera, dom, { getTarget, setTarget, canStart, onSpeed }) {
    Object.assign(this, { camera, dom, getTarget, setTarget, canStart, onSpeed });
    this.enabled = false;
    this.speed = 6;               // m/s
    this.keys = new Set();
    this.drag = null;             // { mode, x, y, moved }
    this.yaw = 0; this.pitch = 0;
    this._h = {
      down: (e) => this._down(e), move: (e) => this._move(e), up: (e) => this._up(e),
      wheel: (e) => this._wheel(e), ctx: (e) => { if (this.enabled) e.preventDefault(); },
      kd: (e) => this._key(e, true), ku: (e) => this._key(e, false), blur: () => { this.keys.clear(); this.drag = null; },
    };
    dom.addEventListener('pointerdown', this._h.down);
    dom.addEventListener('pointermove', this._h.move);
    dom.addEventListener('pointerup', this._h.up);
    dom.addEventListener('pointercancel', this._h.up);
    dom.addEventListener('wheel', this._h.wheel, { passive: false });
    dom.addEventListener('contextmenu', this._h.ctx);
    window.addEventListener('keydown', this._h.kd);
    window.addEventListener('keyup', this._h.ku);
    window.addEventListener('blur', this._h.blur);
  }

  get flying() { return this.enabled && this.drag?.mode === 'look'; }
  get moved() { return !!this.drag?.moved; }

  syncFromCamera() {
    const e = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ');
    this.yaw = e.y; this.pitch = e.x;
  }
  _apply() { this.camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ')); }
  _dist() { return Math.max(0.5, this.camera.position.distanceTo(this.getTarget())); }
  _retarget(dist) {
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    this.setTarget(this.camera.position.clone().addScaledVector(f, dist));
  }

  _down(e) {
    if (!this.enabled || !this.canStart(e)) return;
    let mode = null;
    if (e.altKey && e.button === 0) mode = 'orbit';
    else if (e.altKey && e.button === 2) mode = 'dolly';
    else if (e.button === 1 || (e.buttons & 3) === 3) mode = 'pan';
    else if (e.button === 2) mode = 'look';
    else if (e.button === 0) mode = 'walk';
    if (!mode) return;
    if (e.button === 1) e.preventDefault();
    this.syncFromCamera();
    this.drag = { mode, x: e.clientX, y: e.clientY, moved: false, dist: this._dist(), id: e.pointerId };
    try { this.dom.setPointerCapture(e.pointerId); } catch { /* noop */ }
  }

  _move(e) {
    const d = this.drag;
    if (!d || !this.enabled) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    d.x = e.clientX; d.y = e.clientY;
    if (Math.abs(dx) + Math.abs(dy) > 0) d.total = (d.total || 0) + Math.abs(dx) + Math.abs(dy);
    if (d.total > 4) d.moved = true;
    if (!d.moved) return;
    const cam = this.camera, k = 0.0032;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    if (d.mode === 'look') {
      this.yaw -= dx * k; this.pitch = THREE.MathUtils.clamp(this.pitch - dy * k, -1.55, 1.55);
      this._apply(); this._retarget(d.dist);
    } else if (d.mode === 'walk') {
      this.yaw -= dx * k; this._apply();
      const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      cam.position.addScaledVector(fwd, -dy * d.dist * 0.004);
      this._retarget(d.dist);
    } else if (d.mode === 'pan') {
      const s = d.dist * 0.0016;
      cam.position.addScaledVector(right, -dx * s).addScaledVector(up, dy * s);
      this._retarget(d.dist);
    } else if (d.mode === 'orbit') {
      const t = this.getTarget().clone();
      this.yaw -= dx * k * 1.4; this.pitch = THREE.MathUtils.clamp(this.pitch - dy * k * 1.4, -1.55, 1.55);
      this._apply();
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
      cam.position.copy(t).addScaledVector(f, -d.dist);
    } else if (d.mode === 'dolly') {
      const t = this.getTarget().clone();
      d.dist = Math.max(0.2, d.dist * Math.exp((dy - dx) * 0.006));
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
      cam.position.copy(t).addScaledVector(f, -d.dist);
    }
  }

  _up(e) {
    if (!this.drag) return;
    try { this.dom.releasePointerCapture(this.drag.id); } catch { /* noop */ }
    this.lastMoved = this.drag.moved;
    this.drag = null;
    this.keys.clear();
  }

  _wheel(e) {
    if (!this.enabled) return;
    e.preventDefault();
    if (this.drag?.mode === 'look') {           // 비행 중 휠 = 속도 조절
      this.speed = THREE.MathUtils.clamp(this.speed * (e.deltaY < 0 ? 1.25 : 0.8), 0.25, 80);
      this.onSpeed?.(this.speed);
      return;
    }
    const dist = this._dist();
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const step = Math.sign(-e.deltaY) * Math.max(0.15, dist * 0.12);
    this.camera.position.addScaledVector(f, step);
    this._retarget(Math.max(0.5, dist - step));
  }

  _key(e, down) {
    if (!this.flying) return;
    const k = e.code;
    if (!['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight'].includes(k)) return;
    e.preventDefault();
    if (down) this.keys.add(k); else this.keys.delete(k);
  }

  update(dt) {
    if (!this.flying || !this.keys.size) return;
    const K = (c) => (this.keys.has(c) ? 1 : 0);
    const v = new THREE.Vector3(K('KeyD') - K('KeyA'), 0, K('KeyS') - K('KeyW'));
    const vy = K('KeyE') - K('KeyQ');
    if (!v.lengthSq() && !vy) return;
    v.applyQuaternion(this.camera.quaternion);
    v.y += vy;
    if (v.lengthSq()) v.normalize();
    const boost = K('ShiftLeft') || K('ShiftRight') ? 3 : 1;
    this.camera.position.addScaledVector(v, this.speed * boost * Math.min(dt, 0.1));
    this.drag.moved = true;
    this._retarget(this.drag.dist);
  }

  dispose() {
    const d = this.dom, h = this._h;
    d.removeEventListener('pointerdown', h.down); d.removeEventListener('pointermove', h.move);
    d.removeEventListener('pointerup', h.up); d.removeEventListener('pointercancel', h.up);
    d.removeEventListener('wheel', h.wheel); d.removeEventListener('contextmenu', h.ctx);
    window.removeEventListener('keydown', h.kd); window.removeEventListener('keyup', h.ku); window.removeEventListener('blur', h.blur);
  }
}
