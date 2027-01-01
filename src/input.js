function createInput({
  world,
  stick,
  panel,
  clamp,
  isPlaying,
  getDialog,
  isBusted,
  getVehicle,
  onCommand,
  onCloseDialog,
  onLookDelta,
  onBlurPause,
  onHiddenPause,
}) {
  // --- Input State & Key Mappings ---

  const pressed = new Map(),
    touchInput = {},
    held = new Map();

  const actions = {
      KeyW: 'up',
      ArrowUp: 'up',
      KeyS: 'down',
      ArrowDown: 'down',
      KeyA: 'left',
      ArrowLeft: 'left',
      KeyD: 'right',
      ArrowRight: 'right',
      KeyC: 'descend',
      Space: 'brake',
      ShiftLeft: 'brake',
      ShiftRight: 'brake',
      KeyQ: 'lookLeft',
      KeyR: 'lookRight',
    },
    commands = {
      Enter: 'car',
      KeyF: 'car',
      KeyE: 'act',
      KeyM: 'map',
      KeyJ: 'jobs',
      KeyH: 'help',
      KeyL: 'lights',
      Escape: 'pause',
    };

  // --- Touch Joystick & Hold Buttons ---

  let stickPointer = null;

  function centerStick() {
    stickPointer = null;
    stick.style.setProperty('--dx', '0px');
    stick.style.setProperty('--dy', '0px');
    for (const key of ['up', 'down', 'left', 'right']) delete touchInput[key];
  }

  function moveStick(e) {
    if (e.pointerId !== stickPointer) return;
    const box = stick.getBoundingClientRect(),
      radius = box.width / 2;
    const x = (e.clientX - box.left - radius) / radius,
      y = (e.clientY - box.top - radius) / radius;
    const scale = (radius * 0.57) / Math.max(1, Math.hypot(x, y));
    stick.style.setProperty('--dx', x * scale + 'px');
    stick.style.setProperty('--dy', y * scale + 'px');
    for (const [key, value] of Object.entries({ right: x, left: -x, down: y, up: -y })) {
      if (value > 0.22) touchInput[key] = true;
      else delete touchInput[key];
    }
  }

  stick.onpointerdown = e => {
    if (stickPointer !== null || !isPlaying() || getDialog() || isBusted()) return;
    e.preventDefault();
    stickPointer = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    moveStick(e);
  };
  stick.onpointermove = moveStick;
  stick.onlostpointercapture =
    stick.onpointerup =
    stick.onpointercancel =
      e => {
        if (e.pointerId === stickPointer) centerStick();
      };

  document.querySelectorAll('[data-hold]').forEach(button => {
    const key = button.dataset.hold;
    button.onpointerdown = e => {
      if (!isPlaying() || getDialog() || isBusted()) return;
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      held.set(e.pointerId, key);
      touchInput[key] = true;
    };
    button.onpointerup =
      button.onpointercancel =
      button.onlostpointercapture =
        e => {
          held.delete(e.pointerId);
          if (![...held.values()].includes(key)) delete touchInput[key];
        };
  });

  document
    .querySelectorAll('[data-cmd]')
    .forEach(b => (b.onclick = () => onCommand(b.dataset.cmd)));
  // Trigger on contact even with the other thumb holding the stick.
  // Screen readers and keyboard activation send a click without a pointer.
  const jump = document.getElementById('touchJump');
  jump.onpointerdown = e => {
    if (e.button === 0) onCommand('jump');
  };
  jump.onclick = e => {
    if (e.detail === 0) onCommand('jump');
  };

  // --- Optional Mouse Drag Steering & On-Foot Pointer Look ---

  let drag = null,
    mouseSteer = 0;

  function updateMouseSteer(clientX) {
    const bounds = world.getBoundingClientRect();
    if (!bounds.width) {
      mouseSteer = 0;
      return;
    }
    const offset = ((clientX - bounds.left) / bounds.width) * 2 - 1;
    mouseSteer = Math.sign(offset) * clamp((Math.abs(offset) - 0.06) / 0.55, 0, 1);
  }

  function endDrag() {
    const id = drag?.id;
    drag = null;
    mouseSteer = 0;
    if (id != null && world.hasPointerCapture(id)) world.releasePointerCapture(id);
  }

  function clearPointers() {
    endDrag();
    centerStick();
    held.clear();
    for (const key of Object.keys(touchInput)) delete touchInput[key];
  }

  function clear() {
    clearPointers();
    pressed.clear();
  }

  // Captured touches may survive rotation at the old controls' coordinates.
  const orientation = matchMedia('(orientation: landscape)');
  orientation.addEventListener('change', clearPointers);
  document.addEventListener('fullscreenchange', clearPointers);

  world.onpointerdown = e => {
    if (drag || !isPlaying() || getDialog() || isBusted() || e.button !== 0) return;
    if (getVehicle() && e.pointerType !== 'mouse') return;
    drag = { id: e.pointerId, x: e.clientX };
    world.setPointerCapture(e.pointerId);
    if (getVehicle()) updateMouseSteer(e.clientX);
  };

  world.onpointermove = e => {
    if (!isPlaying() || getDialog() || isBusted() || drag?.id !== e.pointerId) return;
    if (getVehicle() && e.pointerType === 'mouse') {
      updateMouseSteer(e.clientX);
    } else if (!getVehicle()) {
      onLookDelta((e.clientX - drag.x) * 0.009);
      drag.x = e.clientX;
    }
  };

  world.onpointerleave = e => {
    if (e.pointerType === 'mouse' && !drag) mouseSteer = 0;
  };

  world.onpointerup =
    world.onpointercancel =
    world.onlostpointercapture =
      e => {
        if (drag?.id === e.pointerId) endDrag();
        else if (e.pointerType === 'mouse') mouseSteer = 0;
      };

  // --- Keyboard, Blur & Visibility Handling ---

  window.addEventListener('keydown', e => {
    const dialog = getDialog();
    if (dialog && e.key === 'Tab') {
      const bs = [...panel.querySelectorAll('button:enabled')];
      if (!bs.length) return;
      if (e.shiftKey && (document.activeElement === bs[0] || document.activeElement === panel)) {
        e.preventDefault();
        bs.at(-1).focus();
      } else if (!e.shiftKey && document.activeElement === bs.at(-1)) {
        e.preventDefault();
        bs[0].focus();
      }
      return;
    }
    if (dialog && e.code === 'Escape') {
      e.preventDefault();
      if (!e.repeat) onCloseDialog();
      return;
    }
    if (!isPlaying() || isBusted()) return;
    if (e.code === 'Enter' && dialog) return;
    if (commands[e.code]) {
      e.preventDefault();
      if (!e.repeat) onCommand(commands[e.code]);
      return;
    }
    if (!dialog && actions[e.code]) {
      e.preventDefault();
      if (e.code === 'Space' && !getVehicle()) {
        if (!e.repeat) onCommand('jump');
        return;
      }
      if (!e.repeat && !pressed.has(e.code))
        pressed.set(e.code, e.code === 'Space' && getVehicle()?.heli ? 'rise' : actions[e.code]);
    }
  });

  window.addEventListener('keyup', e => {
    pressed.delete(e.code);
  });

  window.addEventListener('blur', () => {
    clear();
    onBlurPause();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clear();
      onHiddenPause();
    }
  });

  function keyHeld(action) {
    for (const value of pressed.values()) if (value === action) return true;
    return false;
  }

  return {
    clear,
    endDrag,
    getState() {
      const state = { ...touchInput, mouseSteer };
      for (const action of pressed.values()) state[action] = true;
      return state;
    },
    isSprinting: () => keyHeld('brake') || !!touchInput.brake,
    lookTurn: () => +keyHeld('lookRight') - +keyHeld('lookLeft'),
  };
}
