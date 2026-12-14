const PCSave = (() => {
  // --- LocalStorage Persistence & Save Lifecycle ---

  const STORAGE_KEY = 'unbound-save-1';

  function loadSave() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY));
    } catch {
      return null;
    }
  }

  function isValidSave(s) {
    return !!s && typeof s === 'object' && !Array.isArray(s) && s.v === 1;
  }

  function createSaveManager({ getGame, getMode }) {
    let storageOK = true;

    function save() {
      if (getMode() === 'title') return;
      const game = getGame();
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(game.save()));
        game.dirty = false;
      } catch {
        if (storageOK) game.notify('Saving unavailable', 'This browser is blocking local storage.');
        storageOK = false;
      }
    }

    function resetOnFoot(saved) {
      const game = getGame();
      if (!saved || (game.vehicle && !game.toggleCar())) {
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
