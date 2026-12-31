const PCSave = (() => {
  // --- LocalStorage Persistence & Save Lifecycle ---

  const STORAGE_KEY = 'unbound-save-1';

  function loadSave() {
    let raw = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
      return { raw, data: JSON.parse(raw) };
    } catch {
      return { raw, data: null };
    }
  }

  function isValidSave(s) {
    return !!s && typeof s === 'object' && !Array.isArray(s) && s.v === 1;
  }

  function createSaveManager({ getGame, getMode, getLook, loaded, onWarning }) {
    let lastSave = loaded.raw;
    let protectedSave = lastSave !== null && !isValidSave(loaded.data);
    let backupKey;
    let warning = '';
    const conflict = 'Progress not saved. Save changed in another tab. Reload to continue.';
    const unreadable = 'Progress not saved. Unreadable or unsupported save. See Pause.';
    function warn(message) {
      if (warning === message) return !message;
      warning = message;
      onWarning(message);
      return !message;
    }
    if (protectedSave) warn(unreadable);

    function save(archive = false) {
      if (getMode() === 'title') return;
      const game = getGame();
      try {
        if (localStorage.getItem(STORAGE_KEY) !== lastSave) return warn(conflict);
        if (protectedSave) {
          // Only the explicit pause action may replace an unknown record.
          if (archive !== true) return warn(unreadable);
          // If the final write failed, reuse the verified copy on retry.
          if (!backupKey || localStorage.getItem(backupKey) !== lastSave) {
            const key = STORAGE_KEY + '-backup-' + Date.now();
            if (localStorage.getItem(key) !== null) return warn(unreadable);
            localStorage.setItem(key, lastSave);
            if (localStorage.getItem(key) !== lastSave) return warn(unreadable);
            backupKey = key;
          }
        }
        const data = game.save();
        if (!game.vehicle && !game.busted) data.look = getLook?.();
        const nextSave = JSON.stringify(data);
        if (localStorage.getItem(STORAGE_KEY) !== lastSave) return warn(conflict);
        localStorage.setItem(STORAGE_KEY, nextSave);
        lastSave = nextSave;
        game.dirty = false;
        protectedSave = false;
        return warn('');
      } catch {
        return warn('Progress not saved. Check browser storage and available space.');
      }
    }

    window.addEventListener('storage', event => {
      if ((event.key === STORAGE_KEY || event.key === null) && event.newValue !== lastSave)
        warn(conflict);
    });

    function resetOnFoot(saved) {
      const game = getGame();
      if (!isValidSave(saved)) {
        if (game.vehicle) game.vehicle.speed = 0;
        Object.assign(game.player, { car: null, x: -38, z: 48, h: 0 });
      }
      return !game.vehicle || game.toggleCar(false);
    }

    return {
      save: () => save(),
      archive: () => protectedSave && save(true),
      canArchive: () => protectedSave && warning !== conflict,
      warning: () => warning,
      resetOnFoot,
      isStorageAvailable: () => !warning,
    };
  }

  return {
    STORAGE_KEY,
    loadSave,
    isValidSave,
    createSaveManager,
  };
})();
