import * as THREE from 'three';

/**
 * 언리얼 에디터식 뷰포트 조작
 *  - 우클릭 드래그: 둘러보기 / 누른 채 W A S D: 이동, Q E: 아래·위, 휠: 이동 속도, Shift: 빠르게
 *  - 좌클릭 드래그: 전후 이동 + 좌우 회전
 *  - 가운데 버튼(또는 좌+우) 드래그: 팬
 *  - Alt+좌클릭 드래그: 초점 중심 오빗 / Alt+우클릭 드래그: 돌리
 *  - 휠: 앞뒤 이동 (맥 트랙패드 두 손가락 스크롤: 위아래는 앞뒤, 좌우는 옆으로. 스크롤 양에 비례)
 *  - 방향키(마우스 없이): 앞뒤·좌우 이동, Shift: 빠르게
 *  아이패드(터치·Apple Pencil):
 *  - 한 손가락/펜슬 드래그: 둘러보기
 *  - 두 손가락 드래그: 팬 / 핀치: 앞뒤 이동
 */
const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

export class FlyNav {
  constructor(camera, dom, { getTarget, setTarget, canStart, onSpeed }) {
    Object.assign(this, { camera, dom, getTarget, setTarget, canStart, onSpeed });
    this._enabled = false;
    this.speed = 6;               // m/s
    this.keys = new Set();
    this.drag = null;             // { mode, x, y, moved }
    this.yaw = 0; this.pitch = 0;
    this.touches = new Map();      // pointerId → {x, y} (터치만)
    this._h = {
      down: (e) => this._down(e), move: (e) => this._move(e), up: (e) => this._up(e),
      wheel: (e) => this._wheel(e), ctx: (e) => { if (this.enabled) e.preventDefault(); },
      kd: (e) => this._key(e, true), ku: (e) => this._key(e, false), blur: () => { this.keys.clear(); this.drag = null; this.touches.clear(); },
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

  get enabled() { return this._enabled; }
  set enabled(v) {
    v = !!v;
    if (v === this._enabled) return;
    this._enabled = v;
    // 켜고 끌 때 남아 있던 드래그·눌린 키를 버린다(놓친 pointerup 때문에 조작이 막혀 있지 않게)
    if (this.drag) { try { this.dom.releasePointerCapture(this.drag.id); } catch { /* noop */ } }
    this.drag = null; this.keys.clear(); this.touches.clear();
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
    if (!this.enabled) return;
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size === 2 && this.drag) {   // 두 번째 손가락: 팬 + 핀치로 전환
        this.drag = { mode: 'touch2', ...this._pinch(), moved: true, dist: this._dist(), id: e.pointerId };
        try { this.dom.setPointerCapture(e.pointerId); } catch { /* noop */ }
        return;
      }
      if (this.touches.size > 1) return;
    }
    if (!this.canStart(e)) return;
    // 우클릭은 웹뷰에 키보드 포커스를 주지 않는 경우가 있다(맥 앱). 입력칸에 남은 포커스를 거두고 화면에 준다
    const ae = document.activeElement;
    if (ae && ae !== document.body && ae !== this.dom && ae.blur) ae.blur();
    try { window.focus(); } catch { /* noop */ }
    let mode = null;
    if (e.altKey && e.button === 0) mode = 'orbit';
    else if (e.altKey && e.button === 2) mode = 'dolly';
    else if (e.button === 1 || (e.buttons & 3) === 3) mode = 'pan';
    else if (e.button === 2) mode = 'look';
    else if (e.button === 0) mode = e.pointerType === 'mouse' ? 'walk' : 'look';
    if (!mode) return;
    if (e.button === 1) e.preventDefault();
    this.syncFromCamera();
    this.drag = { mode, x: e.clientX, y: e.clientY, moved: false, dist: this._dist(), id: e.pointerId };
    try { this.dom.setPointerCapture(e.pointerId); } catch { /* noop */ }
  }

  _pinch() {
    const [a, b] = [...this.touches.values()];
    return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, span: Math.hypot(a.x - b.x, a.y - b.y) };
  }

  _move(e) {
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = this.drag;
    if (!d || !this.enabled) return;
    if (d.mode === 'touch2') {
      if (this.touches.size < 2) return;
      const p = this._pinch(), cam = this.camera;
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
      const s = d.dist * 0.0016;
      cam.position.addScaledVector(right, -(p.mx - d.mx) * s).addScaledVector(up, (p.my - d.my) * s);
      if (d.span > 10 && p.span > 10) {
        const step = d.dist * Math.log(p.span / d.span) * 1.2;   // 벌리면 앞으로, 오므리면 뒤로
        cam.position.addScaledVector(f, step);
        d.dist = Math.max(0.5, d.dist - step);
      }
      Object.assign(d, p);
      this._retarget(d.dist);
      return;
    }
    if (d.mode === 'none') return;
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
    if (this.touches.delete(e.pointerId) && this.drag) {
      // 두 손가락 제스처 중 한 손가락을 떼면 나머지 손가락이 다른 동작을 시작하지 않도록 모두 뗄 때까지 멈춘다
      if (this.touches.size) { if (this.drag.mode === 'touch2') this.drag = { ...this.drag, mode: 'none' }; return; }
    }
    if (!this.drag) return;
    if (e.pointerType !== 'touch' && this.drag.id !== e.pointerId) return;   // 펜 등 다른 포인터의 up이 진행 중인 드래그를 끊지 않게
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
    // Shift + 두 손가락 스크롤: 둘러보기(우클릭 드래그와 같음). 트랙패드에서 두 손가락 클릭 드래그 없이 고개를 돌린다
    if (e.shiftKey && !e.ctrlKey && e.deltaMode === 0) {
      this.syncFromCamera();
      const dist = this._dist(), k = 0.0032;
      this.yaw -= THREE.MathUtils.clamp(e.deltaX, -120, 120) * k;
      this.pitch = THREE.MathUtils.clamp(this.pitch - THREE.MathUtils.clamp(e.deltaY, -120, 120) * k, -1.55, 1.55);
      this._apply(); this._retarget(dist);
      return;
    }
    // 마우스 휠 한 칸(약 100px)이면 예전처럼 거리의 12%. 트랙패드는 작은 값이 자주 오므로 양에 비례해야 한 번 쓸었을 때 날아가 버리지 않는다
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    const zoom = e.ctrlKey ? 4 : 1;   // 맥 트랙패드 핀치는 ctrlKey가 붙은 작은 휠 값으로 온다
    const dy = THREE.MathUtils.clamp(e.deltaY * unit * zoom, -250, 250), dx = e.ctrlKey ? 0 : THREE.MathUtils.clamp(e.deltaX * unit, -250, 250);
    const dist = this._dist(), base = Math.max(dist, 2);
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const step = -dy * base * 0.0012;
    this.camera.position.addScaledVector(f, step).addScaledVector(right, dx * base * 0.0012);
    this._retarget(Math.max(0.5, dist - step));
  }

  _key(e, down) {
    const k = e.code;
    if (ARROWS.includes(k) || ((k === 'ShiftLeft' || k === 'ShiftRight') && !this.flying)) {
      // 방향키: 오른쪽 버튼 없이도 이동(트랙패드). 입력칸에서는 원래 동작을 둔다
      if (!down) { this.keys.delete(k); return; }
      if (!this.enabled || e.metaKey || e.ctrlKey || e.altKey || e.target?.closest?.('input, textarea, select, [contenteditable]')) return;
      if (ARROWS.includes(k)) e.preventDefault();
      this.keys.add(k);
      return;
    }
    if (!this.flying) return;
    if (!['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight'].includes(k)) return;
    e.preventDefault();
    if (down) this.keys.add(k); else this.keys.delete(k);
  }

  update(dt) {
    if (!this.enabled || !this.keys.size) return;
    const K = (c) => (this.keys.has(c) ? 1 : 0);
    const fly = this.flying;
    const v = fly ? new THREE.Vector3(K('KeyD') - K('KeyA'), 0, K('KeyS') - K('KeyW')) : new THREE.Vector3();
    v.x += K('ArrowRight') - K('ArrowLeft'); v.z += K('ArrowDown') - K('ArrowUp');
    const vy = fly ? K('KeyE') - K('KeyQ') : 0;
    if (!v.lengthSq() && !vy) return;
    v.applyQuaternion(this.camera.quaternion);
    v.y += vy;
    if (v.lengthSq()) v.normalize();
    const boost = K('ShiftLeft') || K('ShiftRight') ? 3 : 1;
    this.camera.position.addScaledVector(v, this.speed * boost * Math.min(dt, 0.1));
    if (this.drag) this.drag.moved = true;
    this._retarget(this.drag ? this.drag.dist : this._dist());
  }

  dispose() {
    const d = this.dom, h = this._h;
    d.removeEventListener('pointerdown', h.down); d.removeEventListener('pointermove', h.move);
    d.removeEventListener('pointerup', h.up); d.removeEventListener('pointercancel', h.up);
    d.removeEventListener('wheel', h.wheel); d.removeEventListener('contextmenu', h.ctx);
    window.removeEventListener('keydown', h.kd); window.removeEventListener('keyup', h.ku); window.removeEventListener('blur', h.blur);
  }
}
