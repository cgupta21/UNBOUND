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

  function createSaveManager({ getGame, getMode, initialSave }) {
    let storageOK = true,
      lastSave = initialSave;

    function save() {
      if (getMode() === 'title') return;
      const game = getGame();
      try {
        if (localStorage.getItem(STORAGE_KEY) !== lastSave) {
          if (storageOK)
            game.notify(
              'Saving unavailable',
              'The save changed in another tab. Reload to continue.'
            );
          storageOK = false;
          return;
        }
        const nextSave = JSON.stringify(game.save());
        localStorage.setItem(STORAGE_KEY, nextSave);
        lastSave = nextSave;
        game.dirty = false;
        storageOK = true;
      } catch {
        if (storageOK) game.notify('Saving unavailable', 'This browser is blocking local storage.');
        storageOK = false;
      }
    }

    function resetOnFoot(saved) {
      const game = getGame();
      if (!isValidSave(saved) || (game.vehicle && !game.toggleCar())) {
        if (game.vehicle) game.vehicle.speed = 0;
        Object.assign(game.player, { car: null, x: -38, z: 48, h: 0 });
      }
    }

    return {
      save,
      resetOnFoot,
      isStorageAvailable: () => storageOK,
    };
  }

  return {
    STORAGE_KEY,
    loadSave,
    isValidSave,
    createSaveManager,
  };
})();
