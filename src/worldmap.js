/**
 * ============================================================================
 * AVENTURA EN BARCELONA HD - Mapa General (Overworld Map) estilo Super Mario World
 * ============================================================================
 * Contiene:
 * - WorldProgress: guardado de ciudades desbloqueadas / completadas / niveles
 *   alcanzados en localStorage (con respaldo en memoria si no hay storage).
 * - MapScreen: escena del mapa con jerarquía de 2 niveles:
 *     * Nivel 1: Mapa Mundi (España disponible, América del Sur "???" bloqueada)
 *     * Nivel 2: Mapa de España (Barcelona -> Madrid -> Palma de Mallorca)
 *   Incluye zoom Mundi <-> España, animación del camino de puntitos, efecto
 *   'Unlock' del nodo, y a la Tina en miniatura como cursor que camina por el
 *   camino punteado (teclado, joystick táctil o toque directo sobre un nodo).
 */
(function (global) {
  'use strict';

  const W = 960;
  const H = 540;
  const SLOT_STORAGE_KEYS = {
    1: 'aventura_world_slot_1',
    2: 'aventura_world_slot_2',
    3: 'aventura_world_slot_3'
  };
  const DOT_SPACING = 13; // separación entre puntitos del camino (px lógicos)
  const WALK_SPEED = 135; // velocidad de la Tina por el camino (px/s)
  const DOTS_PER_SECOND = 24; // velocidad de dibujado del camino en la animación
  const MAP_SNAP_RADIUS = 24; // radio magnético (imán) alrededor de cada nodo desbloqueado

  const CITY_TAGS = [
    'barcelona',
    'madrid',
    'mallorca',
    'canarias',
    'buenosaires',
    'rosario',
    'cordoba',
    'ushuaia',
    'chile_santiago',
    'chile_vina',
    'chile_atacama',
    'chile_pascua'
  ];

  const SPAIN_RELIC_KEYS = ['barcelona', 'madrid', 'palma', 'canarias'];
  const ARGENTINA_RELIC_KEYS = ['buenosaires', 'rosario', 'cordoba', 'ushuaia'];
  const CHILE_RELIC_KEYS = ['chile_santiago', 'chile_vina', 'chile_atacama', 'chile_pascua'];
  const RELIC_CITY_KEYS = SPAIN_RELIC_KEYS.concat(ARGENTINA_RELIC_KEYS, CHILE_RELIC_KEYS);
  const SECRET_LEVEL_KEYS = ['secret_spain', 'secret_argentina', 'secret_chile'];

  function normalizeRelicCityKey(cityKey) {
    const raw = String(cityKey || '').trim().toLowerCase();
    const k = raw === 'mallorca' ? 'palma' : raw;
    return RELIC_CITY_KEYS.includes(k) ? k : null;
  }

  function normalizeSecretKey(secretKey) {
    const k = String(secretKey || '').trim().toLowerCase();
    return SECRET_LEVEL_KEYS.includes(k) ? k : null;
  }

  function createDefaultRelicsMap() {
    const out = {};
    RELIC_CITY_KEYS.forEach((k) => {
      out[k] = false;
    });
    return out;
  }

  function createDefaultSecretsFlagMap() {
    return {
      secret_spain: false,
      secret_argentina: false,
      secret_chile: false
    };
  }

  function createDefaultSecretScoresMap() {
    return {
      secret_spain: 0,
      secret_argentina: 0,
      secret_chile: 0
    };
  }

  function isChileCityTag(tagOrKey) {
    const tag = toSlotCityTag(tagOrKey);
    return (
      tag === 'chile_santiago' ||
      tag === 'chile_vina' ||
      tag === 'chile_atacama' ||
      tag === 'chile_pascua'
    );
  }

  function isCountryTempLocked(countryOrCityKey) {
    if (typeof global.isCountryLocked === 'function') {
      return global.isCountryLocked(countryOrCityKey);
    }
    const flags = global.LOCKED_COUNTRIES || {};
    const k = String(countryOrCityKey || '').trim().toLowerCase();
    if (k === 'chile' || isChileCityTag(k)) return !!flags.chile;
    if (k === 'venezuela') return !!flags.venezuela;
    return false;
  }

  function isSouthAmericaCityTag(tagOrKey) {
    const tag = toSlotCityTag(tagOrKey);
    return (
      tag === 'buenosaires' ||
      tag === 'rosario' ||
      tag === 'cordoba' ||
      tag === 'ushuaia' ||
      isChileCityTag(tag)
    );
  }

  function toSlotCityTag(cityKey) {
    if (cityKey === 'palma' || cityKey === 'mallorca') return 'mallorca';
    return cityKey || 'barcelona';
  }

  function fromSlotCityTag(tag) {
    if (tag === 'mallorca') return 'palma';
    return tag || 'barcelona';
  }

  function getContinentForCity(cityOrTag) {
    if (isSouthAmericaCityTag(cityOrTag)) return 'sudamerica';
    return 'europa';
  }

  function normalizeSlotContinent(continent, fallbackCityTag = 'barcelona') {
    if (continent === 'sudamerica' || continent === 'southamerica') return 'sudamerica';
    if (continent === 'europa' || continent === 'spain') return 'europa';
    return getContinentForCity(fallbackCityTag);
  }

  function toMapContinentKey(slotContinent) {
    return normalizeSlotContinent(slotContinent) === 'sudamerica' ? 'southamerica' : 'spain';
  }

  // ==========================================================================
  // ARQUITECTURA DE 3 RANURAS DE GUARDADO INDEPENDIENTES (LOCALSTORAGE)
  // ==========================================================================
  const SaveSlots = {
    KEYS: SLOT_STORAGE_KEYS,

    getStorageKey(slotId) {
      return SLOT_STORAGE_KEYS[slotId] || SLOT_STORAGE_KEYS[1];
    },

    createEmptyData(slotId = 1) {
      const defs = global.CITY_DEFS || {};
      const cities = {};
      Object.keys(defs).forEach((key) => {
        cities[key] = {
          unlocked: key === 'barcelona' || !!defs[key].defaultUnlocked,
          completed: false,
          maxLevel: 0
        };
      });
      if (!cities.barcelona) {
        cities.barcelona = { unlocked: true, completed: false, maxLevel: 0 };
      }
      const unlockedZones = {};
      const completedZones = {};
      CITY_TAGS.forEach((tag) => {
        unlockedZones[tag] = tag === 'barcelona' ? [1] : [];
        completedZones[tag] = [];
      });
      return {
        version: 2,
        slotId,
        unlockedCities: ['barcelona'],
        unlockedContinents: ['spain'],
        unlockedZones,
        completedZones,
        spainCompleted: false,
        postGameOver: false,
        highScores: {},
        totalCoins: 0,
        lastPlayedContinent: 'europa',
        lastPlayedCity: 'barcelona',
        lastPlayedZone: 1,
        highScore: 0,
        lives: 3,
        hearts: 3,
        barcelonaFirstEntryDone: false,
        animatedPaths: {
          pathAnimated_barcelona_1: true
        },
        cities,
        relics: createDefaultRelicsMap(),
        chileRelicsCompleted: false,
        chileBonusStandby: false,
        unlockedSecrets: createDefaultSecretsFlagMap(),
        completedSecrets: createDefaultSecretsFlagMap(),
        secretHighScores: createDefaultSecretScoresMap(),
        tinaUltimateUnlocked: false
      };
    },

    normalizeData(raw, slotId = 1) {
      const base = this.createEmptyData(slotId);
      if (!raw || typeof raw !== 'object') return base;

      const unlockedSet = new Set(['barcelona']);
      if (Array.isArray(raw.unlockedCities)) {
        raw.unlockedCities.forEach((tag) => {
          if (typeof tag === 'string' && tag.trim()) {
            unlockedSet.add(toSlotCityTag(tag.trim()));
          }
        });
      }

      if (raw.cities && typeof raw.cities === 'object') {
        Object.keys(base.cities).forEach((key) => {
          const saved = raw.cities[key] || (key === 'palma' ? raw.cities.mallorca : null);
          if (!saved) return;
          if (saved.unlocked) unlockedSet.add(toSlotCityTag(key));
          base.cities[key].unlocked = base.cities[key].unlocked || !!saved.unlocked;
          base.cities[key].completed = !!saved.completed;
          base.cities[key].maxLevel = Math.max(0, saved.maxLevel | 0);
        });
      }

      // Sincronizar unlockedCities -> cities[key].unlocked (barcelona, madrid, palma/mallorca, canarias)
      unlockedSet.forEach((tag) => {
        const cityKey = fromSlotCityTag(tag);
        if (base.cities[cityKey]) {
          base.cities[cityKey].unlocked = true;
        }
      });

      // Desbloqueo retroactivo si la ciudad anterior está completada
      const defs = global.CITY_DEFS || {};
      Object.keys(defs).forEach((key) => {
        const nextKey = defs[key].next;
        if (nextKey && base.cities[key] && base.cities[key].completed && base.cities[nextKey]) {
          base.cities[nextKey].unlocked = true;
          unlockedSet.add(toSlotCityTag(nextKey));
        }
      });

      base.unlockedCities = CITY_TAGS.filter((t) => unlockedSet.has(t));
      unlockedSet.forEach((t) => {
        if (!base.unlockedCities.includes(t)) base.unlockedCities.push(t);
      });

      // Sincronizar unlockedZones y completedZones por ciudad (retrocompatible con slots antiguos)
      const normZoneList = (arr, maxZone = 4) => {
        const s = new Set();
        if (Array.isArray(arr)) {
          arr.forEach((z) => {
            const n = Math.floor(Number(z) || 0);
            if (n >= 1 && n <= maxZone) s.add(n);
          });
        }
        return Array.from(s).sort((a, b) => a - b);
      };
      const rawUnlockedZones = (raw.unlockedZones && typeof raw.unlockedZones === 'object') ? raw.unlockedZones : {};
      const rawCompletedZones = (raw.completedZones && typeof raw.completedZones === 'object') ? raw.completedZones : {};
      CITY_TAGS.forEach((tag) => {
        const cityKey = fromSlotCityTag(tag);
        const cityMeta = base.cities[cityKey] || { unlocked: tag === 'barcelona', completed: false, maxLevel: 0 };
        const maxZone = (defs[cityKey] && Array.isArray(defs[cityKey].levels)) ? defs[cityKey].levels.length : 4;
        const uSet = new Set(normZoneList(rawUnlockedZones[tag] || rawUnlockedZones[cityKey], maxZone));
        const cSet = new Set(normZoneList(rawCompletedZones[tag] || rawCompletedZones[cityKey], maxZone));

        if (cityMeta.unlocked || tag === 'barcelona') uSet.add(1);
        if (cityMeta.maxLevel > 0) {
          for (let z = 1; z <= Math.min(maxZone, cityMeta.maxLevel); z++) uSet.add(z);
          if (cityMeta.maxLevel > 1) {
            for (let z = 1; z < Math.min(maxZone + 1, cityMeta.maxLevel); z++) cSet.add(z);
          }
        }
        if (cityMeta.completed) {
          for (let z = 1; z <= maxZone; z++) {
            uSet.add(z);
            cSet.add(z);
          }
        }
        // Si la zona z está completada, asegurar z+1 desbloqueada
        Array.from(cSet).forEach((z) => {
          uSet.add(z);
          if (z + 1 <= maxZone) uSet.add(z + 1);
        });
        base.unlockedZones[tag] = Array.from(uSet).sort((a, b) => a - b);
        base.completedZones[tag] = Array.from(cSet).sort((a, b) => a - b);
        const highestU = base.unlockedZones[tag].length ? base.unlockedZones[tag][base.unlockedZones[tag].length - 1] : 0;
        if (highestU > cityMeta.maxLevel) cityMeta.maxLevel = highestU;
      });

      const continentSet = new Set(['spain']);
      if (Array.isArray(raw.unlockedContinents)) {
        raw.unlockedContinents.forEach((c) => {
          if (typeof c === 'string' && c.trim()) continentSet.add(c.trim());
        });
      }
      const allSpainCitiesDone = ['barcelona', 'madrid', 'palma', 'canarias'].every(
        (k) => base.cities[k] && base.cities[k].completed
      );
      base.spainCompleted = !!(raw.spainCompleted || allSpainCitiesDone || (base.cities.canarias && base.cities.canarias.completed));
      if (base.spainCompleted) {
        continentSet.add('southamerica');
        continentSet.add('argentina');
      }
      if (
        (base.cities.ushuaia && base.cities.ushuaia.completed) ||
        (base.cities.chile_santiago && base.cities.chile_santiago.unlocked) ||
        continentSet.has('chile')
      ) {
        continentSet.add('chile');
      }
      base.unlockedContinents = Array.from(continentSet);
      if (continentSet.has('southamerica') || continentSet.has('argentina')) {
        if (!continentSet.has('southamerica')) base.unlockedContinents.push('southamerica');
        if (!base.cities.buenosaires) base.cities.buenosaires = { unlocked: true, completed: false, maxLevel: 0 };
        base.cities.buenosaires.unlocked = true;
        if (!Array.isArray(base.unlockedZones.buenosaires) || !base.unlockedZones.buenosaires.length) {
          base.unlockedZones.buenosaires = [1];
        }
      }
      if (base.cities.rosario && base.cities.rosario.completed) {
        if (!base.cities.cordoba) base.cities.cordoba = { unlocked: true, completed: false, maxLevel: 0 };
        base.cities.cordoba.unlocked = true;
        if (!base.unlockedCities.includes('cordoba')) base.unlockedCities.push('cordoba');
        if (!Array.isArray(base.unlockedZones.cordoba) || !base.unlockedZones.cordoba.length) {
          base.unlockedZones.cordoba = [1];
        }
      }
      if (base.cities.cordoba && base.cities.cordoba.completed) {
        if (!base.cities.ushuaia) base.cities.ushuaia = { unlocked: true, completed: false, maxLevel: 0 };
        base.cities.ushuaia.unlocked = true;
        if (!base.unlockedCities.includes('ushuaia')) base.unlockedCities.push('ushuaia');
        if (!Array.isArray(base.unlockedZones.ushuaia) || !base.unlockedZones.ushuaia.length) {
          base.unlockedZones.ushuaia = [1];
        }
      }
      const chileChain = ['ushuaia', 'chile_santiago', 'chile_vina', 'chile_atacama', 'chile_pascua'];
      for (let i = 0; i < chileChain.length - 1; i++) {
        const prevC = chileChain[i];
        const nextC = chileChain[i + 1];
        if (base.cities[prevC] && base.cities[prevC].completed) {
          if (!base.cities[nextC]) base.cities[nextC] = { unlocked: true, completed: false, maxLevel: 0 };
          base.cities[nextC].unlocked = true;
          if (!base.unlockedCities.includes(nextC)) base.unlockedCities.push(nextC);
          if (!Array.isArray(base.unlockedZones[nextC]) || !base.unlockedZones[nextC].length) {
            base.unlockedZones[nextC] = [1];
          }
        }
      }
      if (!base.cities.chile) {
        base.cities.chile = { unlocked: false, completed: false, maxLevel: 0 };
      }
      if (base.cities.chile_santiago && base.cities.chile_santiago.unlocked) {
        base.cities.chile.unlocked = true;
      }
      if (base.cities.chile_pascua && base.cities.chile_pascua.completed) {
        base.cities.chile.completed = true;
      }

      if (raw.highScores && typeof raw.highScores === 'object') {
        Object.keys(raw.highScores).forEach((k) => {
          const val = Number(raw.highScores[k]) || 0;
          if (val > 0) base.highScores[k] = Math.floor(val);
        });
      }

      base.totalCoins = Math.max(0, Math.floor(Number(raw.totalCoins) || 0));
      base.highScore = Math.max(0, Math.floor(Number(raw.highScore) || 0));
      base.postGameOver = false;
      if (raw.goldenBones !== undefined) {
        base.goldenBones = Array.isArray(raw.goldenBones)
          ? raw.goldenBones.slice()
          : (raw.goldenBones && typeof raw.goldenBones === 'object' ? Object.assign({}, raw.goldenBones) : raw.goldenBones);
      }

      // Backfill y consistencia de Reliquias, Niveles Secretos y Definitiva de La Tina
      const rawRelics = raw.relics && typeof raw.relics === 'object' ? raw.relics : {};
      RELIC_CITY_KEYS.forEach((ck) => {
        base.relics[ck] = !!(rawRelics[ck] || (ck === 'palma' && rawRelics.mallorca));
      });
      const rawUnlockedSecrets =
        raw.unlockedSecrets && typeof raw.unlockedSecrets === 'object' ? raw.unlockedSecrets : {};
      const rawCompletedSecrets =
        raw.completedSecrets && typeof raw.completedSecrets === 'object' ? raw.completedSecrets : {};
      const rawSecretHighScores =
        raw.secretHighScores && typeof raw.secretHighScores === 'object' ? raw.secretHighScores : {};
      SECRET_LEVEL_KEYS.forEach((sk) => {
        base.completedSecrets[sk] = !!rawCompletedSecrets[sk];
        base.unlockedSecrets[sk] = !!(rawUnlockedSecrets[sk] || base.completedSecrets[sk]);
        base.secretHighScores[sk] = Math.max(0, Math.floor(Number(rawSecretHighScores[sk]) || 0));
      });
      const spainCitiesCompleteForSecret = ['barcelona', 'madrid', 'palma', 'canarias'].every(
        (k) => !!(base.cities[k] && base.cities[k].completed) || (Array.isArray(base.completedZones[k]) && base.completedZones[k].length >= 4)
      );
      const argCitiesCompleteForSecret = ['buenosaires', 'rosario', 'cordoba', 'ushuaia'].every(
        (k) => !!(base.cities[k] && base.cities[k].completed) || (Array.isArray(base.completedZones[k]) && base.completedZones[k].length >= 4)
      );
      const chileCitiesCompleteForSecret = CHILE_RELIC_KEYS.every(
        (k) => !!(base.cities[k] && base.cities[k].completed) || (Array.isArray(base.completedZones[k]) && base.completedZones[k].length >= 4)
      );
      const allSpainRelics = SPAIN_RELIC_KEYS.every((k) => !!base.relics[k]);
      const allArgentinaRelics = ARGENTINA_RELIC_KEYS.every((k) => !!base.relics[k]);
      const allChileRelics = CHILE_RELIC_KEYS.every((k) => !!base.relics[k]);
      const devAllUnlocked = !!raw.devAllUnlocked;
      base.devAllUnlocked = devAllUnlocked;
      base.unlockedSecrets.secret_spain = !!(
        base.completedSecrets.secret_spain ||
        (devAllUnlocked && raw.unlockedSecrets && raw.unlockedSecrets.secret_spain) ||
        (allSpainRelics && (base.spainCompleted || spainCitiesCompleteForSecret))
      );
      base.unlockedSecrets.secret_argentina = !!(
        base.completedSecrets.secret_argentina ||
        (devAllUnlocked && raw.unlockedSecrets && raw.unlockedSecrets.secret_argentina) ||
        (allArgentinaRelics && argCitiesCompleteForSecret)
      );
      base.unlockedSecrets.secret_chile = !!(
        base.completedSecrets.secret_chile ||
        (devAllUnlocked && raw.unlockedSecrets && raw.unlockedSecrets.secret_chile) ||
        (allChileRelics && chileCitiesCompleteForSecret)
      );
      base.chileRelicsCompleted = !!(raw.chileRelicsCompleted || allChileRelics);
      base.chileBonusStandby = false;
      base.tinaUltimateUnlocked = !!(raw.tinaUltimateUnlocked || (allSpainRelics && allArgentinaRelics));

      const hasAnyProgress =
        base.spainCompleted ||
        base.unlockedCities.length > 1 ||
        base.highScore > 0 ||
        base.totalCoins > 0 ||
        Object.keys(base.highScores).length > 0 ||
        (base.cities.barcelona && (base.cities.barcelona.maxLevel || 0) > 0) ||
        CITY_TAGS.some((t) => Array.isArray(base.completedZones[t]) && base.completedZones[t].length > 0) ||
        RELIC_CITY_KEYS.some((k) => !!base.relics[k]) ||
        SECRET_LEVEL_KEYS.some((sk) => !!base.completedSecrets[sk] || base.secretHighScores[sk] > 0);
      base.barcelonaFirstEntryDone = !!(raw.barcelonaFirstEntryDone || hasAnyProgress);
      const rawLives = Number(raw.lives);
      base.lives = Number.isFinite(rawLives) && rawLives >= 1 ? Math.min(99, Math.floor(rawLives)) : 3;
      const rawHearts = Number(raw.hearts);
      base.hearts = Number.isFinite(rawHearts) && rawHearts >= 1 ? Math.max(1, Math.min(3, Math.floor(rawHearts))) : 3;
      const rawCityTag = toSlotCityTag(raw.lastPlayedCity || 'barcelona');
      if (base.unlockedCities.includes(rawCityTag)) {
        base.lastPlayedCity = rawCityTag;
        base.lastPlayedContinent = normalizeSlotContinent(raw.lastPlayedContinent, rawCityTag);
        base.lastPlayedZone = Math.max(1, Math.min(4, Math.floor(Number(raw.lastPlayedZone) || 1)));
      } else {
        base.lastPlayedContinent = 'europa';
        base.lastPlayedCity = 'barcelona';
        base.lastPlayedZone = 1;
      }

      const animMap = {};
      if (raw.animatedPaths && typeof raw.animatedPaths === 'object') {
        Object.keys(raw.animatedPaths).forEach((k) => {
          animMap[k] = raw.animatedPaths[k] !== false;
        });
      }
      Object.keys(raw).forEach((k) => {
        if (k.indexOf('pathAnimated_') === 0) {
          animMap[k] = raw[k] !== false;
          base[k] = raw[k] !== false;
        }
      });
      if (!raw.animatedPaths) {
        CITY_TAGS.forEach((tag) => {
          const cKey = fromSlotCityTag(tag);
          const list = Array.isArray(base.unlockedZones[tag]) ? base.unlockedZones[tag] : [];
          list.forEach((z) => {
            const flag = `pathAnimated_${cKey}_${z}`;
            if (animMap[flag] === undefined) animMap[flag] = true;
          });
        });
      }
      base.animatedPaths = animMap;
      return base;
    },

    syncUnlockedCitiesArray(data) {
      if (!data) return data;
      const set = new Set(['barcelona']);
      if (Array.isArray(data.unlockedCities)) {
        data.unlockedCities.forEach((t) => set.add(toSlotCityTag(t)));
      }
      if (data.cities) {
        Object.keys(data.cities).forEach((k) => {
          if (data.cities[k] && data.cities[k].unlocked) {
            set.add(toSlotCityTag(k));
          }
        });
      }
      data.unlockedCities = CITY_TAGS.filter((t) => set.has(t));
      set.forEach((t) => {
        if (!data.unlockedCities.includes(t)) data.unlockedCities.push(t);
      });
      if (!data.unlockedZones || typeof data.unlockedZones !== 'object') {
        data.unlockedZones = {};
      }
      if (!data.completedZones || typeof data.completedZones !== 'object') {
        data.completedZones = {};
      }
      CITY_TAGS.forEach((t) => {
        if (!Array.isArray(data.unlockedZones[t])) {
          data.unlockedZones[t] = set.has(t) ? [1] : [];
        } else if (set.has(t) && !data.unlockedZones[t].includes(1)) {
          data.unlockedZones[t].unshift(1);
        }
        if (!Array.isArray(data.completedZones[t])) {
          data.completedZones[t] = [];
        }
      });
      return data;
    },

    getSlot(slotId) {
      const key = this.getStorageKey(slotId);
      try {
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        return this.normalizeData(JSON.parse(raw), slotId);
      } catch (e) {
        return null;
      }
    },

    saveSlot(slotId, data) {
      const key = this.getStorageKey(slotId);
      const clean = this.syncUnlockedCitiesArray(this.normalizeData(data, slotId));
      try {
        localStorage.setItem(key, JSON.stringify(clean));
      } catch (e) {
        /* Sin localStorage disponible */
      }
      return clean;
    },

    deleteSlot(slotId) {
      const key = this.getStorageKey(slotId);
      try {
        localStorage.removeItem(key);
      } catch (e) {}
    },

    resetSlot(slotId) {
      const fresh = this.createEmptyData(slotId);
      return this.saveSlot(slotId, fresh);
    },

    getTotalScore(data) {
      if (!data) return 0;
      const levelSum = Object.values(data.highScores || {}).reduce(
        (acc, v) => acc + Math.max(0, Math.floor(Number(v) || 0)),
        0
      );
      return Math.max(Math.floor(Number(data.highScore) || 0), levelSum);
    },

    getCityDisplayName(cityKeyOrTag) {
      const k = fromSlotCityTag(cityKeyOrTag);
      const defs = global.CITY_DEFS || {};
      if (defs[k] && defs[k].name) return defs[k].name;
      if (k === 'buenosaires') return 'Buenos Aires';
      if (k === 'rosario') return 'Rosario';
      if (k === 'cordoba') return 'Córdoba';
      if (k === 'ushuaia') return 'Ushuaia';
      if (k === 'chile') return 'Chile';
      if (k === 'chile_santiago') return 'Santiago de Chile';
      if (k === 'chile_vina') return 'Viña y Valparaíso';
      if (k === 'chile_atacama') return 'Desierto de Atacama';
      if (k === 'chile_pascua') return 'Isla de Pascua';
      if (k === 'palma') return 'Palma de Mallorca';
      if (k === 'madrid') return 'Madrid';
      if (k === 'canarias') return 'Islas Canarias';
      return 'Barcelona';
    },

    getSummary(slotId) {
      const data = this.getSlot(slotId);
      if (!data) return null;
      const cityKey = fromSlotCityTag(data.lastPlayedCity);
      const totalScore = this.getTotalScore(data);
      return {
        slotId,
        data,
        cityKey,
        cityName: this.getCityDisplayName(cityKey),
        lastPlayedContinent: normalizeSlotContinent(data.lastPlayedContinent, data.lastPlayedCity),
        lastPlayedZone: data.lastPlayedZone || 1,
        unlockedCities: data.unlockedCities.slice(),
        unlockedCount: data.unlockedCities.length,
        relicCount: RELIC_CITY_KEYS.filter((k) => !!(data.relics && data.relics[k])).length,
        tinaUltimateUnlocked: !!data.tinaUltimateUnlocked,
        totalScore,
        totalCoins: data.totalCoins || 0
      };
    },

    getGlobalBestScore() {
      let best = 0;
      for (let i = 1; i <= 3; i++) {
        const s = this.getSummary(i);
        if (s && s.totalScore > best) best = s.totalScore;
      }
      return best;
    },

    isZoneUnlockedInData(data, cityKey, zoneNum) {
      if (!data) return false;
      const key = fromSlotCityTag(cityKey);
      const tag = toSlotCityTag(key);
      const z = Math.max(1, Math.min(4, Math.floor(Number(zoneNum) || 1)));
      const list = data.unlockedZones && (data.unlockedZones[tag] || data.unlockedZones[key]);
      if (Array.isArray(list) && list.includes(z)) return true;
      const cMeta = data.cities && data.cities[key];
      if (cMeta && cMeta.completed) return true;
      if (cMeta && cMeta.unlocked && z === 1) return true;
      if (cMeta && (cMeta.maxLevel | 0) >= z) return true;
      return false;
    },

    isZoneUnlockedAnywhere(cityKey, zoneNum, activeData = null) {
      if (this.isZoneUnlockedInData(activeData, cityKey, zoneNum)) return true;
      for (let i = 1; i <= 3; i++) {
        const slot = this.getSlot(i);
        if (this.isZoneUnlockedInData(slot, cityKey, zoneNum)) return true;
      }
      return false;
    }
  };

  // ==========================================================================
  // PROGRESO GUARDADO (vinculado por slot independiente + respaldo en memoria)
  // ==========================================================================
  const WorldProgress = {
    activeSlotId: null,
    data: null,
    RELIC_CITY_KEYS: RELIC_CITY_KEYS.slice(),
    SPAIN_RELIC_KEYS: SPAIN_RELIC_KEYS.slice(),
    ARGENTINA_RELIC_KEYS: ARGENTINA_RELIC_KEYS.slice(),
    CHILE_RELIC_KEYS: CHILE_RELIC_KEYS.slice(),

    defaults() {
      return SaveSlots.createEmptyData(this.activeSlotId || 1);
    },

    setActiveSlot(slotId, { createIfMissing = false } = {}) {
      this.activeSlotId = slotId;
      let loaded = SaveSlots.getSlot(slotId);
      if (!loaded) {
        loaded = SaveSlots.createEmptyData(slotId);
        if (createIfMissing) {
          SaveSlots.saveSlot(slotId, loaded);
        }
      }
      this.data = loaded;
      return loaded;
    },

    clearActiveSlot() {
      this.activeSlotId = null;
      this.data = this.defaults();
    },

    load() {
      if (this.activeSlotId) {
        return this.setActiveSlot(this.activeSlotId);
      }
      const base = this.defaults();
      this.data = base;
      return base;
    },

    ensure() {
      if (!this.data) this.load();
      return this.data;
    },

    save() {
      const d = SaveSlots.syncUnlockedCitiesArray(this.ensure());
      if (this.activeSlotId) {
        this.data = SaveSlots.saveSlot(this.activeSlotId, d);
      }
    },

    isUnlocked(city) {
      if (isCountryTempLocked(city)) return false;
      const d = this.ensure();
      if (city === 'chile') {
        const ch = d.cities.chile;
        const st = d.cities.chile_santiago;
        const ushDone = d.cities.ushuaia && d.cities.ushuaia.completed;
        return !!((ch && ch.unlocked) || (st && st.unlocked) || ushDone);
      }
      const c = d.cities[city];
      return !!(c && c.unlocked);
    },

    isCityCompleted(city) {
      if (city === 'chile') {
        return this.isCityCompleted('chile_pascua');
      }
      const cityKey = fromSlotCityTag(city);
      const d = this.ensure();
      const c = d.cities[cityKey];
      if (c && c.completed) return true;
      const maxZone = typeof global.getCityZoneCount === 'function' ? global.getCityZoneCount(cityKey) : 4;
      return this.isZoneCompleted(cityKey, maxZone);
    },

    isCompleted(city) {
      return this.isCityCompleted(city);
    },

    isZoneInRiskMode(_city, _zoneNum) {
      return false;
    },

    getMaxLevel(city) {
      const c = this.ensure().cities[city];
      return c ? c.maxLevel : 0;
    },

    unlock(city) {
      if (isCountryTempLocked(city)) return false;
      const defs = global.CITY_DEFS || {};
      const d = this.ensure();
      const c = d.cities[city];
      if (!c || !defs[city]) return false;
      const tag = toSlotCityTag(city);
      if (!d.unlockedZones) d.unlockedZones = {};
      if (!Array.isArray(d.unlockedZones[tag])) d.unlockedZones[tag] = [];
      if (!d.unlockedZones[tag].includes(1)) {
        d.unlockedZones[tag].push(1);
        d.unlockedZones[tag].sort((a, b) => a - b);
      }
      const unlocked = c.unlocked;
      c.unlocked = true;
      if (isChileCityTag(city) && d.cities.chile) {
        d.cities.chile.unlocked = true;
      }
      if (unlocked) {
        this.save();
        return false;
      }
      SaveSlots.syncUnlockedCitiesArray(d);
      this.save();
      return !!defs[city].playable;
    },

    getUnlockedZones(city) {
      const d = this.ensure();
      const tag = toSlotCityTag(city);
      const arr = d.unlockedZones && Array.isArray(d.unlockedZones[tag]) ? d.unlockedZones[tag] : [];
      if (!arr.length && this.isUnlocked(fromSlotCityTag(tag))) return [1];
      return arr.slice().sort((a, b) => a - b);
    },

    getCompletedZones(city) {
      const d = this.ensure();
      const tag = toSlotCityTag(city);
      const arr = d.completedZones && Array.isArray(d.completedZones[tag]) ? d.completedZones[tag] : [];
      return arr.slice().sort((a, b) => a - b);
    },

    isZoneUnlocked(city, zoneNum) {
      return this.getUnlockedZones(city).includes(Math.floor(Number(zoneNum) || 0));
    },

    isZoneCompleted(city, zoneNum) {
      return this.getCompletedZones(city).includes(Math.floor(Number(zoneNum) || 0));
    },

    getHighestUnlockedZone(city) {
      const list = this.getUnlockedZones(city);
      return list.length ? list[list.length - 1] : 1;
    },

    getZoneHighScore(city, zoneNum) {
      const d = this.ensure();
      const key = `${toSlotCityTag(city)}_${Math.floor(Number(zoneNum) || 1)}`;
      return (d.highScores && d.highScores[key]) ? d.highScores[key] : 0;
    },

    unlockZone(city, zoneNum) {
      const defs = global.CITY_DEFS || {};
      const cityKey = fromSlotCityTag(city);
      const maxZone = (defs[cityKey] && Array.isArray(defs[cityKey].levels)) ? defs[cityKey].levels.length : 4;
      const z = Math.floor(Number(zoneNum) || 0);
      if (z < 1 || z > maxZone) return false;
      const d = this.ensure();
      const tag = toSlotCityTag(cityKey);
      if (!d.unlockedZones) d.unlockedZones = {};
      if (!Array.isArray(d.unlockedZones[tag])) d.unlockedZones[tag] = [1];
      const already = d.unlockedZones[tag].includes(z);
      if (!already) {
        d.unlockedZones[tag].push(z);
        d.unlockedZones[tag].sort((a, b) => a - b);
      }
      if (d.cities[cityKey]) {
        d.cities[cityKey].unlocked = true;
        if (z > (d.cities[cityKey].maxLevel || 0)) d.cities[cityKey].maxLevel = z;
      }
      SaveSlots.syncUnlockedCitiesArray(d);
      this.save();
      return !already;
    },

    isZonePathAnimated(city, zoneNum) {
      const cityKey = fromSlotCityTag(city);
      const z = Math.max(1, Math.min(4, Math.floor(Number(zoneNum) || 1)));
      if (z <= 1) return true;
      const d = this.ensure();
      const flag = `pathAnimated_${cityKey}_${z}`;
      if (d.animatedPaths && typeof d.animatedPaths[flag] === 'boolean') {
        return d.animatedPaths[flag];
      }
      if (typeof d[flag] === 'boolean') return d[flag];
      return true;
    },

    markZonePathAnimated(city, zoneNum) {
      const cityKey = fromSlotCityTag(city);
      const z = Math.max(1, Math.min(4, Math.floor(Number(zoneNum) || 1)));
      const d = this.ensure();
      if (!d.animatedPaths || typeof d.animatedPaths !== 'object') d.animatedPaths = {};
      const flag = `pathAnimated_${cityKey}_${z}`;
      d.animatedPaths[flag] = true;
      d[flag] = true;
      this.save();
    },

    isAnySlotZoneUnlocked(cityKey, zoneNum) {
      return SaveSlots.isZoneUnlockedAnywhere(cityKey, zoneNum, this.data);
    },

    completeZone(city, zoneNum) {
      const defs = global.CITY_DEFS || {};
      const cityKey = fromSlotCityTag(city);
      const maxZone = (defs[cityKey] && Array.isArray(defs[cityKey].levels)) ? defs[cityKey].levels.length : 4;
      const z = Math.max(1, Math.min(maxZone, Math.floor(Number(zoneNum) || 1)));
      const d = this.ensure();
      const tag = toSlotCityTag(cityKey);
      if (!d.unlockedZones) d.unlockedZones = {};
      if (!d.completedZones) d.completedZones = {};
      if (!d.animatedPaths || typeof d.animatedPaths !== 'object') d.animatedPaths = {};
      if (!Array.isArray(d.unlockedZones[tag])) d.unlockedZones[tag] = [1];
      if (!Array.isArray(d.completedZones[tag])) d.completedZones[tag] = [];
      const wasZoneCompleted = d.completedZones[tag].includes(z);
      if (!d.unlockedZones[tag].includes(z)) d.unlockedZones[tag].push(z);
      if (!wasZoneCompleted) d.completedZones[tag].push(z);
      d.unlockedZones[tag].sort((a, b) => a - b);
      d.completedZones[tag].sort((a, b) => a - b);

      let newlyUnlockedZone = null;
      if (z < maxZone && (!wasZoneCompleted || !d.unlockedZones[tag].includes(z + 1))) {
        if (!d.unlockedZones[tag].includes(z + 1)) {
          d.unlockedZones[tag].push(z + 1);
          d.unlockedZones[tag].sort((a, b) => a - b);
        }
        newlyUnlockedZone = z + 1;
        const flag = `pathAnimated_${cityKey}_${newlyUnlockedZone}`;
        d.animatedPaths[flag] = false;
        d[flag] = false;
      }
      if (d.cities[cityKey]) {
        d.cities[cityKey].unlocked = true;
        const top = d.unlockedZones[tag][d.unlockedZones[tag].length - 1] || z;
        if (top > (d.cities[cityKey].maxLevel || 0)) d.cities[cityKey].maxLevel = top;
        if (z >= maxZone) d.cities[cityKey].completed = true;
      }
      d.lastPlayedContinent = getContinentForCity(tag);
      d.lastPlayedCity = tag;
      d.lastPlayedZone = z;
      SaveSlots.syncUnlockedCitiesArray(d);
      this.save();
      return { newlyUnlockedZone, isLastZone: z >= maxZone };
    },

    complete(city) {
      const d = this.ensure();
      const c = d.cities[city];
      if (!c) return;
      c.completed = true;
      const defs = global.CITY_DEFS || {};
      const maxZone = (defs[city] && Array.isArray(defs[city].levels)) ? defs[city].levels.length : 4;
      const tag = toSlotCityTag(city);
      if (!d.unlockedZones) d.unlockedZones = {};
      if (!d.completedZones) d.completedZones = {};
      d.unlockedZones[tag] = Array.from({ length: maxZone }, (_, i) => i + 1);
      d.completedZones[tag] = Array.from({ length: maxZone }, (_, i) => i + 1);
      c.maxLevel = Math.max(c.maxLevel || 0, maxZone);
      const nextKey = defs[city] ? defs[city].next : null;
      if (nextKey && d.cities[nextKey]) {
        d.cities[nextKey].unlocked = true;
        const nextTag = toSlotCityTag(nextKey);
        if (!Array.isArray(d.unlockedZones[nextTag]) || !d.unlockedZones[nextTag].length) {
          d.unlockedZones[nextTag] = [1];
        }
      }
      const allDone = ['barcelona', 'madrid', 'palma', 'canarias'].every(
        (k) => d.cities[k] && d.cities[k].completed
      );
      if (city === 'canarias' || allDone) {
        d.spainCompleted = true;
        if (!Array.isArray(d.unlockedContinents)) d.unlockedContinents = ['spain'];
        if (!d.unlockedContinents.includes('southamerica')) d.unlockedContinents.push('southamerica');
        if (!d.unlockedContinents.includes('argentina')) d.unlockedContinents.push('argentina');
        if (d.cities.buenosaires) d.cities.buenosaires.unlocked = true;
        if (!Array.isArray(d.unlockedZones.buenosaires) || !d.unlockedZones.buenosaires.length) {
          d.unlockedZones.buenosaires = [1];
        }
      }
      if (city === 'ushuaia' && !isCountryTempLocked('chile')) {
        if (!Array.isArray(d.unlockedContinents)) d.unlockedContinents = ['spain'];
        if (!d.unlockedContinents.includes('chile')) d.unlockedContinents.push('chile');
        if (d.cities.chile) d.cities.chile.unlocked = true;
        if (d.cities.chile_santiago) d.cities.chile_santiago.unlocked = true;
        if (!Array.isArray(d.unlockedZones.chile_santiago) || !d.unlockedZones.chile_santiago.length) {
          d.unlockedZones.chile_santiago = [1];
        }
      }
      if (!d.unlockedSecrets || typeof d.unlockedSecrets !== 'object') {
        d.unlockedSecrets = createDefaultSecretsFlagMap();
      }
      if (
        SPAIN_RELIC_KEYS.includes(city) &&
        SPAIN_RELIC_KEYS.every((k) => !!(d.relics && d.relics[k])) &&
        SPAIN_RELIC_KEYS.every((k) => !!(d.cities[k] && d.cities[k].completed))
      ) {
        d.unlockedSecrets.secret_spain = true;
      }
      if (
        ARGENTINA_RELIC_KEYS.includes(city) &&
        ARGENTINA_RELIC_KEYS.every((k) => !!(d.relics && d.relics[k])) &&
        ARGENTINA_RELIC_KEYS.every((k) => !!(d.cities[k] && d.cities[k].completed))
      ) {
        d.unlockedSecrets.secret_argentina = true;
      }
      if (
        CHILE_RELIC_KEYS.includes(city) &&
        CHILE_RELIC_KEYS.every((k) => !!(d.relics && d.relics[k])) &&
        CHILE_RELIC_KEYS.every((k) => !!(d.cities[k] && d.cities[k].completed))
      ) {
        d.unlockedSecrets.secret_chile = true;
      }
      SaveSlots.syncUnlockedCitiesArray(d);
      this.save();
    },

    isSpainCompleted() {
      const d = this.ensure();
      if (d.spainCompleted) return true;
      return ['barcelona', 'madrid', 'palma', 'canarias'].every(
        (k) => d.cities[k] && d.cities[k].completed
      );
    },

    isContinentUnlocked(continent = 'spain') {
      const norm = continent === 'southamerica' ? 'argentina' : continent;
      if (norm === 'spain') return true;
      if (norm === 'venezuela' || isCountryTempLocked(norm)) return false;
      const d = this.ensure();
      const arr = Array.isArray(d.unlockedContinents) ? d.unlockedContinents : [];
      if (norm === 'argentina') {
        return arr.includes('southamerica') || arr.includes('argentina') || this.isSpainCompleted();
      }
      if (norm === 'chile') {
        return (
          arr.includes('chile') ||
          !!(d.cities.ushuaia && d.cities.ushuaia.completed) ||
          !!(d.cities.chile_santiago && d.cities.chile_santiago.unlocked)
        );
      }
      return arr.includes(continent);
    },

    unlockContinent(continent) {
      const d = this.ensure();
      if (!Array.isArray(d.unlockedContinents)) d.unlockedContinents = ['spain'];
      const norm = continent === 'southamerica' ? 'argentina' : continent;
      if (isCountryTempLocked(norm)) return false;
      const already = this.isContinentUnlocked(norm);
      if (norm === 'argentina') {
        if (!d.unlockedContinents.includes('southamerica')) d.unlockedContinents.push('southamerica');
        if (!d.unlockedContinents.includes('argentina')) d.unlockedContinents.push('argentina');
        d.spainCompleted = true;
        if (d.cities.buenosaires) d.cities.buenosaires.unlocked = true;
        if (!d.unlockedZones) d.unlockedZones = {};
        if (!Array.isArray(d.unlockedZones.buenosaires) || !d.unlockedZones.buenosaires.length) {
          d.unlockedZones.buenosaires = [1];
        }
      } else if (norm === 'chile') {
        if (!d.unlockedContinents.includes('chile')) d.unlockedContinents.push('chile');
        if (d.cities.chile) d.cities.chile.unlocked = true;
        if (d.cities.chile_santiago) d.cities.chile_santiago.unlocked = true;
        if (!d.unlockedZones) d.unlockedZones = {};
        if (!Array.isArray(d.unlockedZones.chile_santiago) || !d.unlockedZones.chile_santiago.length) {
          d.unlockedZones.chile_santiago = [1];
        }
      } else if (!d.unlockedContinents.includes(continent)) {
        d.unlockedContinents.push(continent);
      }
      SaveSlots.syncUnlockedCitiesArray(d);
      this.save();
      return !already;
    },

    setMaxLevel(city, level) {
      const d = this.ensure();
      const c = d.cities[city];
      if (!c) return;
      const lvl = Math.max(1, Math.floor(Number(level) || 1));
      const tag = toSlotCityTag(city);
      if (!d.unlockedZones) d.unlockedZones = {};
      if (!Array.isArray(d.unlockedZones[tag])) d.unlockedZones[tag] = [1];
      let changed = false;
      for (let z = 1; z <= lvl; z++) {
        if (!d.unlockedZones[tag].includes(z)) {
          d.unlockedZones[tag].push(z);
          changed = true;
        }
      }
      if (changed) d.unlockedZones[tag].sort((a, b) => a - b);
      if (lvl > c.maxLevel) {
        c.maxLevel = lvl;
        changed = true;
      }
      if (changed) this.save();
    },

    /** Verifica si la ranura activa es nueva/virgen (0 zonas/niveles completados y 0 puntos). */
    isFreshZeroSlot() {
      const d = this.ensure();
      let completedCount = 0;
      for (let i = 0; i < CITY_TAGS.length; i++) {
        const tag = CITY_TAGS[i];
        const comp = d.completedZones && Array.isArray(d.completedZones[tag]) ? d.completedZones[tag] : [];
        completedCount += comp.length;
      }
      const cities = d.cities || {};
      const cityKeys = Object.keys(cities);
      for (let i = 0; i < cityKeys.length; i++) {
        const meta = cities[cityKeys[i]];
        if (meta && meta.completed) completedCount += 1;
      }
      if (d.spainCompleted) completedCount += 1;
      if (d.relics && RELIC_CITY_KEYS.some((k) => !!d.relics[k])) completedCount += 1;
      if (d.completedSecrets && SECRET_LEVEL_KEYS.some((sk) => !!d.completedSecrets[sk])) completedCount += 1;

      const scoreMap = d.highScores && typeof d.highScores === 'object' ? d.highScores : {};
      let mapPoints = 0;
      const scoreKeys = Object.keys(scoreMap);
      for (let i = 0; i < scoreKeys.length; i++) {
        mapPoints += Math.max(0, Number(scoreMap[scoreKeys[i]]) || 0);
      }
      const points = Math.max(0, Number(d.highScore) || 0) + mapPoints;
      return completedCount === 0 && points === 0;
    },

    markBarcelonaFirstEntry() {
      const d = this.ensure();
      if (!d.barcelonaFirstEntryDone) {
        d.barcelonaFirstEntryDone = true;
        this.save();
      }
    },

    /** Desbloquea todos los países jugables (España, Argentina, y Chile cuando no esté bloqueado temporalmente). */
    unlockAllProgress() {
      const defs = global.CITY_DEFS || {};
      const d = this.ensure();
      const chileLocked = isCountryTempLocked('chile');
      d.barcelonaFirstEntryDone = true;
      d.spainCompleted = true;
      d.unlockedContinents = chileLocked
        ? ['spain', 'southamerica', 'argentina']
        : ['spain', 'southamerica', 'argentina', 'chile'];
      if (!d.cities) d.cities = {};
      if (!d.unlockedZones) d.unlockedZones = {};
      if (!d.completedZones) d.completedZones = {};
      if (!d.animatedPaths || typeof d.animatedPaths !== 'object') d.animatedPaths = {};

      if (!d.cities.chile) d.cities.chile = { unlocked: false, completed: false, maxLevel: 0 };
      if (!chileLocked) d.cities.chile.unlocked = true;

      CITY_TAGS.forEach((tag) => {
        const cityKey = fromSlotCityTag(tag);
        if (isCountryTempLocked(cityKey)) return;
        const def = defs[cityKey];
        const maxZone = def && Array.isArray(def.levels) ? def.levels.length : 4;
        const allZones = Array.from({ length: maxZone }, (_, idx) => idx + 1);
        d.unlockedZones[tag] = allZones;
        if (!Array.isArray(d.completedZones[tag])) d.completedZones[tag] = [];
        if (!d.cities[cityKey]) d.cities[cityKey] = { unlocked: true, completed: false, maxLevel: maxZone };
        d.cities[cityKey].unlocked = true;
        d.cities[cityKey].maxLevel = Math.max(d.cities[cityKey].maxLevel || 0, maxZone);
        allZones.forEach((z) => {
          const flag = `pathAnimated_${cityKey}_${z}`;
          d.animatedPaths[flag] = true;
          d[flag] = true;
        });
      });

      Object.keys(defs).forEach((cityKey) => {
        if (cityKey === 'venezuela' || isCountryTempLocked(cityKey)) return;
        const maxZone = Array.isArray(defs[cityKey].levels) ? defs[cityKey].levels.length : 4;
        if (!d.cities[cityKey]) d.cities[cityKey] = { unlocked: true, completed: false, maxLevel: maxZone };
        d.cities[cityKey].unlocked = true;
        d.cities[cityKey].maxLevel = Math.max(d.cities[cityKey].maxLevel || 0, maxZone);
      });

      d.unlockedCities = chileLocked
        ? CITY_TAGS.filter((t) => !isChileCityTag(t))
        : CITY_TAGS.slice();
      if (!d.relics || typeof d.relics !== 'object') d.relics = createDefaultRelicsMap();
      RELIC_CITY_KEYS.forEach((ck) => {
        d.relics[ck] = true;
      });
      d.chileRelicsCompleted = true;
      d.chileBonusStandby = false;
      if (!d.unlockedSecrets || typeof d.unlockedSecrets !== 'object') {
        d.unlockedSecrets = createDefaultSecretsFlagMap();
      }
      d.unlockedSecrets.secret_spain = true;
      d.unlockedSecrets.secret_argentina = true;
      if (!chileLocked) d.unlockedSecrets.secret_chile = true;
      if (!d.completedSecrets || typeof d.completedSecrets !== 'object') {
        d.completedSecrets = createDefaultSecretsFlagMap();
      }
      if (!d.secretHighScores || typeof d.secretHighScores !== 'object') {
        d.secretHighScores = createDefaultSecretScoresMap();
      }
      d.devAllUnlocked = true;
      d.tinaUltimateUnlocked = true;
      SaveSlots.syncUnlockedCitiesArray(d);
      this.save();
      return d;
    },

    setLastPlayedCity(city) {
      const d = this.ensure();
      const tag = toSlotCityTag(city);
      const cont = getContinentForCity(tag);
      if (d.lastPlayedCity !== tag || d.lastPlayedContinent !== cont) {
        d.lastPlayedCity = tag;
        d.lastPlayedContinent = cont;
        this.save();
      }
    },

    getLastPlayedContinent() {
      const d = this.ensure();
      return normalizeSlotContinent(d.lastPlayedContinent, d.lastPlayedCity || 'barcelona');
    },

    getLastPlayedCityKey() {
      const d = this.ensure();
      return fromSlotCityTag(d.lastPlayedCity || 'barcelona');
    },

    setLastPlayedLocation(city, zoneNum, continent = null) {
      const d = this.ensure();
      const tag = toSlotCityTag(city || d.lastPlayedCity || 'barcelona');
      const cont = normalizeSlotContinent(continent, tag);
      const z = Math.max(1, Math.min(4, Math.floor(Number(zoneNum) || 1)));
      if (d.lastPlayedContinent !== cont || d.lastPlayedCity !== tag || d.lastPlayedZone !== z) {
        d.lastPlayedContinent = cont;
        d.lastPlayedCity = tag;
        d.lastPlayedZone = z;
        this.save();
      }
    },

    setLastPlayedZone(city, zoneNum) {
      this.setLastPlayedLocation(city, zoneNum);
    },

    getLastPlayedZone(city) {
      const d = this.ensure();
      const cityKey = fromSlotCityTag(city || d.lastPlayedCity || 'barcelona');
      const unlocked = this.getUnlockedZones(cityKey);
      const saved = Math.floor(Number(d.lastPlayedZone) || 0);
      if (toSlotCityTag(cityKey) === d.lastPlayedCity && unlocked.includes(saved)) {
        return saved;
      }
      return unlocked.length ? unlocked[unlocked.length - 1] : 1;
    },

    getLastPlayedTarget() {
      const d = this.ensure();
      const rawCityKey = fromSlotCityTag(d.lastPlayedCity || 'barcelona');
      const validCity = CITY_SUBMAPS[rawCityKey] && this.isUnlocked(rawCityKey) ? rawCityKey : 'barcelona';
      const unlockedZones = this.getUnlockedZones(validCity);
      const savedZ = Math.floor(Number(d.lastPlayedZone) || 1);
      const zoneNum = unlockedZones.includes(savedZ)
        ? savedZ
        : (unlockedZones.includes(1) ? 1 : (unlockedZones[0] || 1));
      const rawSlotContinent =
        validCity === rawCityKey
          ? normalizeSlotContinent(d.lastPlayedContinent, validCity)
          : getContinentForCity(validCity);
      const mapContinent = toMapContinentKey(rawSlotContinent);
      const saUnlocked = this.isContinentUnlocked('argentina');
      const chileUnlocked = this.isContinentUnlocked('chile');
      const baseContinent = mapContinent === 'southamerica' && !saUnlocked ? 'spain' : mapContinent;
      const finalCity = baseContinent === 'spain' && getContinentForCity(validCity) === 'sudamerica'
        ? 'barcelona'
        : validCity;
      const finalZone = finalCity === validCity ? zoneNum : 1;
      const worldContinent =
        isChileCityTag(finalCity) && chileUnlocked
          ? 'chile'
          : (baseContinent === 'southamerica' ? 'argentina' : 'spain');
      return {
        lastPlayedContinent: getContinentForCity(finalCity),
        continent: worldContinent,
        cityKey: finalCity,
        zoneNum: finalZone,
        mapLevel: 'city'
      };
    },

    getFurthestUnlockedTarget() {
      if (this.isContinentUnlocked('chile')) {
        const chileOrder = ['chile_pascua', 'chile_atacama', 'chile_vina', 'chile_santiago'];
        for (const k of chileOrder) {
          if (this.isUnlocked(k)) {
            return {
              continent: 'chile',
              cityKey: k,
              zoneNum: this.getHighestUnlockedZone(k),
              mapLevel: 'city'
            };
          }
        }
      }
      const saUnlocked = this.isContinentUnlocked('argentina');
      if (saUnlocked) {
        const saOrder = ['ushuaia', 'cordoba', 'rosario', 'buenosaires'];
        for (const k of saOrder) {
          if (this.isUnlocked(k)) {
            return {
              continent: 'argentina',
              cityKey: k,
              zoneNum: this.getHighestUnlockedZone(k),
              mapLevel: 'city'
            };
          }
        }
      }
      const spainOrder = ['canarias', 'palma', 'madrid', 'barcelona'];
      let furthestCity = 'barcelona';
      for (const k of spainOrder) {
        if (this.isUnlocked(k)) {
          furthestCity = k;
          break;
        }
      }
      return {
        continent: 'spain',
        cityKey: furthestCity,
        zoneNum: this.getHighestUnlockedZone(furthestCity),
        mapLevel: 'city'
      };
    },

    isPostGameOver() {
      return false;
    },

    setPostGameOver(_flag) {
      const d = this.ensure();
      if (d.postGameOver) {
        d.postGameOver = false;
        this.save();
      }
    },

    getLives() {
      const raw = Number(this.ensure().lives);
      return Number.isFinite(raw) && raw >= 1 ? Math.min(99, Math.floor(raw)) : 3;
    },

    setLives(val) {
      const d = this.ensure();
      const raw = Number(val);
      const clean = Number.isFinite(raw) && raw >= 1 ? Math.min(99, Math.floor(raw)) : 3;
      d.lives = clean;
      this.save();
      return clean;
    },

    getHearts() {
      const raw = Number(this.ensure().hearts);
      return Number.isFinite(raw) && raw >= 1 ? Math.max(1, Math.min(3, Math.floor(raw))) : 3;
    },

    setHearts(val) {
      const d = this.ensure();
      const raw = Number(val);
      const clean = Number.isFinite(raw) && raw >= 1 ? Math.max(1, Math.min(3, Math.floor(raw))) : 3;
      d.hearts = clean;
      this.save();
      return clean;
    },

    recordLevelScore(city, levelNum, levelScore) {
      const d = this.ensure();
      const clean = Math.max(0, Math.floor(Number(levelScore) || 0));
      if (!d.highScores) d.highScores = {};
      const key = `${toSlotCityTag(city)}_${levelNum}`;
      if (clean > (d.highScores[key] || 0)) {
        d.highScores[key] = clean;
        this.save();
      }
    },

    updateSlotHighScore(score) {
      const d = this.ensure();
      const clean = Math.max(0, Math.floor(Number(score) || 0));
      if (clean > (d.highScore || 0)) {
        d.highScore = clean;
        this.save();
      }
    },

    setTotalCoins(coins) {
      const d = this.ensure();
      const clean = Math.max(0, Math.floor(Number(coins) || 0));
      if (clean !== d.totalCoins) {
        d.totalCoins = clean;
        this.save();
      }
    },

    resetRunScoreAndCoinsOnGameOver() {
      const d = this.ensure();
      d.totalCoins = 0;
      d.lives = 3;
      d.hearts = 3;
      this.save();
      return d;
    },

    getSlotMaxDisplayScore() {
      return SaveSlots.getTotalScore(this.ensure());
    },

    hasRelic(cityKey) {
      const k = normalizeRelicCityKey(cityKey);
      if (!k) return false;
      const d = this.ensure();
      return !!(d.relics && d.relics[k]);
    },

    getRelicCount(country = null) {
      const d = this.ensure();
      const relics = (d && d.relics) || {};
      const norm = country === null || country === undefined ? null : String(country).trim().toLowerCase();
      let keys = RELIC_CITY_KEYS;
      if (norm === 'spain' || norm === 'europa') {
        keys = SPAIN_RELIC_KEYS;
      } else if (norm === 'argentina' || norm === 'southamerica' || norm === 'sudamerica') {
        keys = ARGENTINA_RELIC_KEYS;
      } else if (norm === 'chile') {
        keys = CHILE_RELIC_KEYS;
      }
      let count = 0;
      for (let i = 0; i < keys.length; i++) {
        if (relics[keys[i]]) count++;
      }
      return count;
    },

    isChileRelicsCompleted() {
      const d = this.ensure();
      return !!(d.chileRelicsCompleted || this.getRelicCount('chile') >= CHILE_RELIC_KEYS.length);
    },

    getCollectedRelics() {
      const d = this.ensure();
      const relics = (d && d.relics) || {};
      const copy = {};
      for (let i = 0; i < RELIC_CITY_KEYS.length; i++) {
        const k = RELIC_CITY_KEYS[i];
        copy[k] = !!relics[k];
      }
      return copy;
    },

    isCountryZonesCompleted(country) {
      const list =
        country === 'argentina'
          ? ARGENTINA_RELIC_KEYS
          : country === 'chile'
          ? CHILE_RELIC_KEYS
          : SPAIN_RELIC_KEYS;
      const d = this.ensure();
      return list.every((cityKey) => {
        const tag = toSlotCityTag(cityKey);
        const def = (global.CITY_DEFS || {})[cityKey];
        const maxZone = def && Array.isArray(def.levels) ? def.levels.length : 4;
        const comp = d.completedZones && Array.isArray(d.completedZones[tag]) ? d.completedZones[tag] : [];
        return !!(d.cities && d.cities[cityKey] && d.cities[cityKey].completed) || comp.length >= maxZone;
      });
    },

    collectRelic(cityKey) {
      const k = normalizeRelicCityKey(cityKey);
      const d = this.ensure();
      if (!d.relics || typeof d.relics !== 'object') d.relics = createDefaultRelicsMap();
      if (!d.unlockedSecrets || typeof d.unlockedSecrets !== 'object') {
        d.unlockedSecrets = createDefaultSecretsFlagMap();
      }
      if (!k) {
        const spainCount = this.getRelicCount('spain');
        const argentinaCount = this.getRelicCount('argentina');
        const chileCount = this.getRelicCount('chile');
        return {
          newlyCollected: false,
          totalCount: spainCount + argentinaCount + chileCount,
          totalGoal: RELIC_CITY_KEYS.length,
          spainCount,
          argentinaCount,
          chileCount,
          unlockedSpainSecret: false,
          unlockedArgentinaSecret: false,
          unlockedChileSecret: false,
          unlockedChileRelicsComplete: false,
          chileBonusStandby: false,
          unlockedTinaUltimate: false
        };
      }
      const newlyCollected = !d.relics[k];
      d.relics[k] = true;

      const spainCount = SPAIN_RELIC_KEYS.filter((rk) => !!d.relics[rk]).length;
      const argentinaCount = ARGENTINA_RELIC_KEYS.filter((rk) => !!d.relics[rk]).length;
      const chileCount = CHILE_RELIC_KEYS.filter((rk) => !!d.relics[rk]).length;
      const totalCount = spainCount + argentinaCount + chileCount;

      const wasSpainSecret = this.isSecretUnlocked('secret_spain');
      const wasArgSecret = this.isSecretUnlocked('secret_argentina');
      const wasChileSecret = this.isSecretUnlocked('secret_chile');
      const wasChileRelicsComplete = !!d.chileRelicsCompleted;
      const wasUltimate = !!d.tinaUltimateUnlocked;

      if (spainCount >= SPAIN_RELIC_KEYS.length && this.isCountryZonesCompleted('spain')) {
        d.unlockedSecrets.secret_spain = true;
      }
      if (argentinaCount >= ARGENTINA_RELIC_KEYS.length && this.isCountryZonesCompleted('argentina')) {
        d.unlockedSecrets.secret_argentina = true;
      }
      if (chileCount >= CHILE_RELIC_KEYS.length) {
        d.chileRelicsCompleted = true;
        d.chileBonusStandby = false;
        if (this.isCountryZonesCompleted('chile')) {
          d.unlockedSecrets.secret_chile = true;
        }
      }
      if (
        (spainCount >= SPAIN_RELIC_KEYS.length && argentinaCount >= ARGENTINA_RELIC_KEYS.length) ||
        totalCount >= RELIC_CITY_KEYS.length
      ) {
        d.tinaUltimateUnlocked = true;
      }

      const unlockedSpainSecret = !wasSpainSecret && this.isSecretUnlocked('secret_spain');
      const unlockedArgentinaSecret = !wasArgSecret && this.isSecretUnlocked('secret_argentina');
      const unlockedChileSecret = !wasChileSecret && this.isSecretUnlocked('secret_chile');
      const unlockedChileRelicsComplete = !wasChileRelicsComplete && !!d.chileRelicsCompleted;
      const unlockedTinaUltimate = !wasUltimate && !!d.tinaUltimateUnlocked;

      this.save();
      return {
        newlyCollected,
        totalCount,
        totalGoal: RELIC_CITY_KEYS.length,
        spainCount,
        argentinaCount,
        chileCount,
        unlockedSpainSecret,
        unlockedArgentinaSecret,
        unlockedChileSecret,
        unlockedChileRelicsComplete,
        chileBonusStandby: false,
        unlockedTinaUltimate
      };
    },

    unlockAllRelicsAndUltimate() {
      const d = this.ensure();
      if (!d.relics || typeof d.relics !== 'object') d.relics = createDefaultRelicsMap();
      RELIC_CITY_KEYS.forEach((rk) => {
        d.relics[rk] = true;
      });
      d.chileRelicsCompleted = true;
      d.chileBonusStandby = false;
      d.tinaUltimateUnlocked = true;
      if (!d.unlockedSecrets || typeof d.unlockedSecrets !== 'object') {
        d.unlockedSecrets = createDefaultSecretsFlagMap();
      }
      if (this.isCountryZonesCompleted('spain')) {
        d.unlockedSecrets.secret_spain = true;
      }
      if (this.isCountryZonesCompleted('argentina')) {
        d.unlockedSecrets.secret_argentina = true;
      }
      if (this.isCountryZonesCompleted('chile')) {
        d.unlockedSecrets.secret_chile = true;
      }
      this.save();
      return d;
    },

    isSecretUnlocked(secretKey) {
      const sk = normalizeSecretKey(secretKey);
      if (!sk) return false;
      if (this.isSecretCompleted(sk)) return true;
      const d = this.ensure();
      if (d.devAllUnlocked && d.unlockedSecrets && d.unlockedSecrets[sk]) return true;
      if (sk === 'secret_spain') {
        return this.getRelicCount('spain') >= SPAIN_RELIC_KEYS.length && this.isCountryZonesCompleted('spain');
      }
      if (sk === 'secret_argentina') {
        return this.getRelicCount('argentina') >= ARGENTINA_RELIC_KEYS.length && this.isCountryZonesCompleted('argentina');
      }
      if (sk === 'secret_chile') {
        return this.getRelicCount('chile') >= CHILE_RELIC_KEYS.length && this.isCountryZonesCompleted('chile');
      }
      return false;
    },

    isSpainSecretUnlocked() {
      return this.isSecretUnlocked('secret_spain');
    },

    isArgentinaSecretUnlocked() {
      return this.isSecretUnlocked('secret_argentina');
    },

    isChileSecretUnlocked() {
      return this.isSecretUnlocked('secret_chile');
    },

    isSecretCompleted(secretKey) {
      const sk = normalizeSecretKey(secretKey);
      if (!sk) return false;
      const d = this.ensure();
      return !!(d.completedSecrets && d.completedSecrets[sk]);
    },

    getSecretHighScore(secretKey) {
      const sk = normalizeSecretKey(secretKey);
      if (!sk) return 0;
      const d = this.ensure();
      const raw = d.secretHighScores ? d.secretHighScores[sk] : 0;
      return Math.max(0, Math.floor(Number(raw) || 0));
    },

    completeSecretLevel(secretKey, score = 0) {
      const sk = normalizeSecretKey(secretKey);
      const cleanScore = Math.max(0, Math.floor(Number(score) || 0));
      if (!sk) return { isNewRecord: false, highScore: 0 };
      const d = this.ensure();
      if (!d.unlockedSecrets || typeof d.unlockedSecrets !== 'object') {
        d.unlockedSecrets = createDefaultSecretsFlagMap();
      }
      if (!d.completedSecrets || typeof d.completedSecrets !== 'object') {
        d.completedSecrets = createDefaultSecretsFlagMap();
      }
      if (!d.secretHighScores || typeof d.secretHighScores !== 'object') {
        d.secretHighScores = createDefaultSecretScoresMap();
      }
      d.unlockedSecrets[sk] = true;
      d.completedSecrets[sk] = true;
      const prevBest = Math.max(0, Math.floor(Number(d.secretHighScores[sk]) || 0));
      const isNewRecord = cleanScore > prevBest;
      const highScore = isNewRecord ? cleanScore : prevBest;
      d.secretHighScores[sk] = highScore;
      this.save();
      return { isNewRecord, highScore };
    },

    isTinaUltimateUnlocked() {
      const d = this.ensure();
      return !!(
        d.tinaUltimateUnlocked ||
        (this.getRelicCount('spain') >= SPAIN_RELIC_KEYS.length &&
          this.getRelicCount('argentina') >= ARGENTINA_RELIC_KEYS.length) ||
        this.getRelicCount() >= RELIC_CITY_KEYS.length
      );
    },

    reset() {
      if (this.activeSlotId) {
        this.data = SaveSlots.resetSlot(this.activeSlotId);
      } else {
        this.data = this.defaults();
      }
    }
  };

  // ==========================================================================
  // GEOGRAFÍA (coordenadas lógicas 960x540)
  // ==========================================================================
  const P = (arr) => arr.map(([x, y]) => ({ x, y }));

  // --- Mapa Mundi ---
  const WORLD_NODES = {
    spain: { x: 522, y: 200, label: 'Europa', hidden: false },
    argentina: { x: 334, y: 392, label: 'Argentina', hidden: true },
    chile: { x: 294, y: 388, label: 'Chile', hidden: true },
    venezuela: { x: 312, y: 292, label: '?????', locked: true, hidden: true }
  };

  // Strictly sequential world flight graph: España ↔ Argentina ↔ Chile ↔ Venezuela
  const WORLD_EDGES = [
    { a: 'spain', b: 'argentina', arcHeight: 68 },
    { a: 'argentina', b: 'chile', arcHeight: 26 },
    { a: 'chile', b: 'venezuela', arcHeight: 22 }
  ];

  function getWorldNeighbors(key) {
    const out = [];
    for (let i = 0; i < WORLD_EDGES.length; i++) {
      const e = WORLD_EDGES[i];
      if (e.a === key) out.push(e.b);
      else if (e.b === key) out.push(e.a);
    }
    return out;
  }

  function areWorldNeighbors(a, b) {
    for (let i = 0; i < WORLD_EDGES.length; i++) {
      const e = WORLD_EDGES[i];
      if ((e.a === a && e.b === b) || (e.a === b && e.b === a)) return true;
    }
    return false;
  }

  function nextWorldHop(fromKey, targetKey) {
    if (!fromKey || !targetKey || fromKey === targetKey) return null;
    const queue = [[fromKey, null]];
    const visited = { [fromKey]: true };
    while (queue.length > 0) {
      const [cur, firstHop] = queue.shift();
      const neighbors = getWorldNeighbors(cur);
      for (let i = 0; i < neighbors.length; i++) {
        const nb = neighbors[i];
        if (visited[nb]) continue;
        const node = WORLD_NODES[nb];
        if (!node || node.locked) continue;
        const hop = firstHop || nb;
        if (nb === targetKey) return hop;
        visited[nb] = true;
        queue.push([nb, hop]);
      }
    }
    return null;
  }

  const WORLD_SHAPES = {
    northAmerica: P([[80, 140], [180, 118], [262, 148], [284, 202], [240, 252], [190, 242], [150, 202], [100, 192]]),
    southAmerica: P([[250, 300], [310, 284], [352, 310], [382, 342], [366, 386], [336, 426], [316, 472], [294, 456], [284, 400], [254, 360], [234, 326]]),
    europe: P([[500, 165], [540, 140], [600, 130], [680, 140], [732, 172], [702, 212], [640, 226], [590, 216], [556, 226], [520, 216]]),
    africa: P([[500, 258], [560, 242], [622, 256], [662, 302], [642, 372], [602, 432], [566, 422], [546, 352], [510, 300]]),
    iberia: P([[492, 190], [520, 180], [548, 184], [558, 200], [540, 220], [506, 224], [488, 208]])
  };

  // --- Mapa de España ---
  // Silueta fiel de la Península Ibérica, Baleares y recuadro cartográfico de Canarias.
  const SPAIN_NODES = {
    barcelona: { x: 760, y: 148, number: 1 },
    madrid: { x: 544, y: 208, number: 2 },
    palma: { x: 830, y: 214, number: 3 },
    canarias: { x: 138, y: 386, number: 4 }
  };

  const SPAIN_EDGES = [
    { a: 'barcelona', b: 'madrid', ctrl: { x: 646, y: 152 } },
    {
      a: 'madrid',
      b: 'palma',
      waypoints: [
        SPAIN_NODES.madrid,
        { x: 646, y: 232 },
        { x: 734, y: 200 },
        { x: 792, y: 174 },
        { x: 826, y: 174 },
        SPAIN_NODES.palma
      ]
    },
    {
      a: 'palma',
      b: 'canarias',
      waypoints: [
        SPAIN_NODES.palma,
        { x: 802, y: 264 },
        { x: 776, y: 326 },
        { x: 706, y: 348 },
        { x: 600, y: 356 },
        { x: 480, y: 358 },
        { x: 356, y: 356 },
        { x: 248, y: 342 },
        { x: 172, y: 360 },
        SPAIN_NODES.canarias
      ]
    }
  ];

  const SPAIN_SHAPES = {
    spain: P([
      [302, 108], [332, 96], [380, 94], [426, 90], [474, 91], [514, 92], [546, 94],
      [576, 96], [646, 104], [724, 110], [784, 114], [792, 126], [778, 138], [772, 148],
      [756, 162], [742, 174], [726, 188], [718, 202], [714, 234], [724, 254], [704, 278],
      [672, 304], [648, 310], [624, 316], [596, 320], [568, 326], [542, 336], [520, 344],
      [486, 336], [466, 324], [446, 316], [430, 286], [422, 248], [414, 206], [408, 174],
      [386, 152], [322, 150], [310, 146], [294, 128]
    ]),
    portugal: P([
      [322, 150], [386, 152], [408, 174], [414, 206], [422, 248], [430, 286], [446, 316],
      [402, 326], [366, 328], [348, 318], [356, 294], [354, 268], [334, 250], [338, 224],
      [342, 198], [334, 172]
    ]),
    france: P([
      [478, 0], [960, 0], [960, 72], [902, 82], [848, 86], [804, 94], [784, 114],
      [724, 110], [646, 104], [576, 96], [562, 74], [550, 42], [508, 22]
    ]),
    africa: P([
      [250, 545], [266, 502], [312, 464], [368, 424], [426, 392], [468, 376],
      [496, 372], [540, 368], [588, 374], [660, 382], [760, 384], [880, 380],
      [960, 376], [960, 545]
    ])
  };

  const BALEARIC_ISLES = [
    { x: 830, y: 214, rx: 28, ry: 16, rot: -0.35 },
    { x: 876, y: 192, rx: 12, ry: 6.5, rot: -0.18 },
    { x: 768, y: 246, rx: 11, ry: 6.5, rot: -0.25 },
    { x: 766, y: 260, rx: 5.5, ry: 3, rot: -0.1 }
  ];

  const CANARIAS_ISLES = [
    { x: 66, y: 416, rx: 5.5, ry: 4.5, rot: -0.2 },    // El Hierro
    { x: 74, y: 380, rx: 6.5, ry: 9, rot: 0.12 },      // La Palma
    { x: 100, y: 404, rx: 6, ry: 5, rot: 0 },          // La Gomera
    { x: 138, y: 386, rx: 16, ry: 9.5, rot: -0.34 },   // Tenerife
    { x: 174, y: 406, rx: 11, ry: 10.5, rot: 0.1 },    // Gran Canaria
    { x: 208, y: 392, rx: 12, ry: 6, rot: 0.42 },      // Fuerteventura
    { x: 224, y: 368, rx: 9, ry: 5, rot: 0.48 }        // Lanzarote
  ];

  // Países vecinos de Europa preparados para futuras expansiones (sin alterar SPAIN_NODES)
  const EUROPE_FUTURE_NODES = {
    france: { x: 676, y: 58, number: 5, anchor: 'barcelona', ctrl: { x: 744, y: 76 } },
    portugal: { x: 368, y: 222, number: 6, anchor: 'madrid', ctrl: { x: 454, y: 218 } }
  };

  // Nodos secretos de Bonus Frenético (separados de SPAIN_NODES y SA_NODES)
  const SPAIN_SECRET_NODE = {
    key: 'secret_spain',
    id: 1,
    country: 'spain',
    anchor: 'palma',
    x: 768,
    y: 246,
    title: '✨ Bonus Frenético: Atardecer en Ibiza',
    label: 'IBIZA BONUS',
    color: '#fbbf24',
    radius: 22
  };

  // --- Mapa de Argentina y Litoral ---
  const SA_NODES = {
    buenosaires: { x: 528, y: 266, number: 1 },
    rosario: { x: 498, y: 234, number: 2 },
    cordoba: { x: 432, y: 226, number: 3 },
    ushuaia: { x: 422, y: 462, number: 4 }
  };

  const SA_SECRET_NODE = {
    key: 'secret_argentina',
    id: 1,
    country: 'argentina',
    anchor: 'rosario',
    x: 598,
    y: 124,
    title: '✨ Bonus Frenético: Cataratas del Iguazú',
    label: 'IGUAZÚ BONUS',
    color: '#fbbf24',
    radius: 22
  };

  const SA_EDGES = [
    {
      a: 'buenosaires',
      b: 'rosario',
      waypoints: [
        SA_NODES.buenosaires,
        { x: 516, y: 252 },
        { x: 506, y: 242 },
        SA_NODES.rosario
      ]
    },
    {
      a: 'rosario',
      b: 'cordoba',
      waypoints: [
        SA_NODES.rosario,
        { x: 466, y: 230 },
        SA_NODES.cordoba
      ]
    },
    {
      a: 'cordoba',
      b: 'ushuaia',
      waypoints: [
        SA_NODES.cordoba,
        { x: 414, y: 290 },
        { x: 410, y: 356 },
        { x: 416, y: 418 },
        SA_NODES.ushuaia
      ]
    }
  ];

  const SA_SHAPES = {
    southAmericaNorth: P([
      [300, 96], [326, 68], [468, 62], [612, 68], [652, 92], [622, 114],
      [612, 116], [586, 112], [548, 126], [478, 114], [418, 98], [366, 98], [336, 94]
    ]),
    venezuela: P([
      [354, 72], [392, 60], [452, 60], [496, 72], [488, 94], [422, 96], [366, 90]
    ]),
    chile: P([
      [336, 94], [366, 98], [356, 152], [350, 206], [352, 256], [356, 300],
      [364, 344], [374, 386], [384, 424], [396, 454], [406, 470], [390, 476],
      [368, 442], [348, 392], [332, 336], [324, 268], [322, 202], [324, 138]
    ]),
    argentina: P([
      [366, 98], [418, 98], [478, 114], [548, 126], [586, 112], [612, 116],
      [614, 136], [588, 162], [564, 192], [556, 226], [552, 248], [542, 262],
      [564, 286], [532, 312], [494, 318], [472, 336], [486, 356], [456, 376],
      [466, 404], [444, 434], [432, 448], [452, 464], [438, 476], [406, 470],
      [396, 454], [384, 424], [374, 386], [364, 344], [356, 300], [352, 256],
      [350, 206], [356, 152]
    ]),
    uruguay: P([
      [570, 204], [616, 194], [654, 218], [644, 258], [594, 264], [566, 242]
    ]),
    parana: P([
      [580, 126], [590, 126], [578, 156], [556, 186], [536, 214], [536, 236],
      [548, 252], [556, 260], [542, 256], [524, 236], [524, 212], [546, 182], [568, 152]
    ])
  };

  function isSouthAmericaWater(x, y) {
    if (pointInPolygon(x, y, SA_SHAPES.parana)) return true;
    return (
      !pointInPolygon(x, y, SA_SHAPES.argentina) &&
      !pointInPolygon(x, y, SA_SHAPES.uruguay) &&
      !pointInPolygon(x, y, SA_SHAPES.chile) &&
      !pointInPolygon(x, y, SA_SHAPES.venezuela) &&
      !pointInPolygon(x, y, SA_SHAPES.southAmericaNorth)
    );
  }

  // ==========================================================================
  // UTILIDADES GEOMÉTRICAS
  // ==========================================================================
  function smoothClosedPath(ctx, pts) {
    const n = pts.length;
    const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    ctx.beginPath();
    const start = mid(pts[n - 1], pts[0]);
    ctx.moveTo(start.x, start.y);
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const m = mid(p, pts[(i + 1) % n]);
      ctx.quadraticCurveTo(p.x, p.y, m.x, m.y);
    }
    ctx.closePath();
  }

  function pointInPolygon(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x;
      const yi = poly[i].y;
      const xj = poly[j].x;
      const yj = poly[j].y;
      const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function pointInEllipse(x, y, e) {
    const dx = x - e.x;
    const dy = y - e.y;
    const c = Math.cos(-e.rot);
    const s = Math.sin(-e.rot);
    const rx = dx * c - dy * s;
    const ry = dx * s + dy * c;
    return (rx * rx) / (e.rx * e.rx) + (ry * ry) / (e.ry * e.ry) <= 1.0;
  }

  function isSpainMapLand(x, y) {
    if (
      pointInPolygon(x, y, SPAIN_SHAPES.spain) ||
      pointInPolygon(x, y, SPAIN_SHAPES.portugal) ||
      pointInPolygon(x, y, SPAIN_SHAPES.france) ||
      pointInPolygon(x, y, SPAIN_SHAPES.africa)
    ) {
      return true;
    }
    for (let i = 0; i < BALEARIC_ISLES.length; i++) {
      if (pointInEllipse(x, y, BALEARIC_ISLES[i])) return true;
    }
    for (let i = 0; i < CANARIAS_ISLES.length; i++) {
      if (pointInEllipse(x, y, CANARIAS_ISLES[i])) return true;
    }
    return false;
  }

  function isSpainMapWater(x, y) {
    return !isSpainMapLand(x, y);
  }

  // ==========================================================================
  // NIVEL 3: SUBMAPAS LOCALES DE ZONAS POR CIUDAD
  // ==========================================================================
  const CITY_SUBMAPS = {
    barcelona: {
      title: 'BARCELONA · MAR, EIXAMPLE Y COLLSEROLA',
      seaColorTop: '#38bdf8',
      seaColorBottom: '#0369a1',
      seaGrad: [460, 140, 960, 540],
      coastStroke: '#e6c37a',
      bgFill: '#e8dcc0',
      accentLabel: 'COSTA DE BARCELONA',
      coastLabel: 'MAR MEDITERRÁNEO',
      coastLabelX: 792,
      coastLabelY: 404,
      coastLabelAlign: 'center',
      coastPoly: P([
        [975, 118], [975, 555], [220, 555], [262, 474], [344, 444], [430, 424],
        [498, 412], [532, 384], [556, 376], [590, 396], [626, 376], [622, 344],
        [664, 314], [728, 274], [794, 228], [866, 178], [928, 140]
      ]),
      collserolaPoly: P([
        [-15, 52], [656, 52], [596, 118], [492, 134], [392, 148], [292, 186],
        [192, 232], [110, 266], [-15, 294]
      ]),
      montjuicPoly: P([
        [258, 356], [336, 336], [394, 354], [412, 398], [362, 426], [286, 422], [244, 392]
      ]),
      parkPolys: [],
      gridColor: 'rgba(180, 130, 70, 0.18)',
      nodes: {
        1: { x: 592, y: 366, icon: '🏖️', fallback: '1. La Barceloneta' },
        2: { x: 454, y: 308, icon: '🏰', fallback: '2. El Gòtic' },
        3: { x: 424, y: 158, icon: '🦎', fallback: '3. Park Güell' },
        4: { x: 616, y: 224, icon: '⛪', fallback: '4. Sagrada Familia' }
      },
      edges: [
        { a: 1, b: 2, ctrl: { x: 534, y: 316 } },
        { a: 2, b: 3, ctrl: { x: 406, y: 232 } },
        { a: 3, b: 4, ctrl: { x: 540, y: 156 } }
      ],
      isWater: (x, y, polyCheck) => polyCheck(x, y, CITY_SUBMAPS.barcelona.coastPoly)
    },
    madrid: {
      title: 'MADRID · CAPITAL Y RÍO MANZANARES',
      bgFill: '#e8d8b5',
      accentLabel: 'COMUNIDAD DE MADRID',
      casaDeCampoPoly: P([
        [24, 172], [168, 162], [202, 214], [196, 312], [218, 376], [136, 404], [46, 378], [18, 276]
      ]),
      retiroPoly: P([
        [644, 214], [834, 210], [842, 386], [652, 392]
      ]),
      urbanPoly: P([
        [246, 118], [520, 108], [670, 118], [862, 136], [898, 250], [886, 408],
        [720, 444], [520, 452], [354, 442], [278, 394], [228, 310], [226, 206]
      ]),
      riverWaypoints: [],
      parkPolys: [],
      pondEllipse: { x: 722, y: 244, rx: 30, ry: 13, rot: -0.04 },
      gridColor: 'rgba(161, 98, 7, 0.16)',
      nodes: {
        1: { x: 468, y: 256, icon: '☀️', fallback: '1. Puerta del Sol' },
        2: { x: 364, y: 342, icon: '🏛️', fallback: '2. Plaza Mayor' },
        3: { x: 726, y: 286, icon: '🌳', fallback: '3. Parque del Retiro' },
        4: { x: 282, y: 178, icon: '👑', fallback: '4. Palacio Real y Almudena' }
      },
      edges: [
        { a: 1, b: 2, ctrl: { x: 386, y: 274 } },
        { a: 2, b: 3, ctrl: { x: 556, y: 376 } },
        { a: 3, b: 4, ctrl: { x: 538, y: 120 } }
      ],
      isWater: (x, y) => pointInEllipse(x, y, CITY_SUBMAPS.madrid.pondEllipse)
    },
    palma: {
      title: 'MALLORCA · BAHÍA DE PALMA Y TRAMUNTANA',
      seaColorTop: '#22d3ee',
      seaColorBottom: '#0369a1',
      islandPoly: P([
        [154, 286], [202, 204], [298, 152], [434, 126], [588, 116], [704, 108],
        [768, 104], [748, 134], [692, 148], [732, 168], [782, 188], [798, 224],
        [756, 256], [726, 294], [684, 336], [628, 384], [556, 408], [492, 392],
        [454, 354], [422, 312], [364, 296], [308, 308], [262, 342], [204, 348],
        [156, 326]
      ]),
      tramuntanaPoly: P([
        [168, 276], [224, 198], [326, 152], [462, 128], [614, 118], [742, 112],
        [684, 152], [534, 174], [386, 196], [282, 232], [218, 282]
      ]),
      cabreraPoly: P([
        [562, 434], [602, 426], [624, 444], [596, 458], [558, 450]
      ]),
      dragoneraPoly: P([
        [114, 276], [138, 266], [142, 288], [116, 294]
      ]),
      parkPolys: [],
      nodes: {
        1: { x: 364, y: 274, icon: '⛪', fallback: '1. La Seu y Paseo Marítimo' },
        2: { x: 244, y: 198, icon: '🏰', fallback: '2. Castell de Bellver' },
        3: { x: 668, y: 224, icon: '🌊', fallback: '3. Calas y Acantilados' },
        4: { x: 478, y: 374, icon: '🗼', fallback: '4. Puerto de Palma y Faro' }
      },
      edges: [
        { a: 1, b: 2, ctrl: { x: 278, y: 256 } },
        { a: 2, b: 3, ctrl: { x: 458, y: 158 } },
        { a: 3, b: 4, ctrl: { x: 620, y: 344 } }
      ],
      isWater: (x, y, polyCheck) => !polyCheck(x, y, CITY_SUBMAPS.palma.islandPoly)
    },
    canarias: {
      title: 'ISLAS CANARIAS · ARCHIPIÉLAGO VOLCÁNICO',
      seaColorTop: '#0ea5e9',
      seaColorBottom: '#082f49',
      islands: [
        { x: 606, y: 344, rx: 66, ry: 60, rot: -0.08, fill: '#eab308', stroke: '#854d0e', label: 'GRAN CANARIA' },
        { x: 234, y: 296, rx: 56, ry: 48, rot: 0.12, fill: '#4ade80', stroke: '#166534', label: 'LA GOMERA' },
        { x: 806, y: 174, rx: 66, ry: 46, rot: -0.45, fill: '#78716c', stroke: '#292524', label: 'LANZAROTE' },
        { x: 456, y: 224, rx: 74, ry: 48, rot: -0.34, fill: '#a8a29e', stroke: '#44403c', label: 'TENERIFE' }
      ],
      nodes: {
        1: { x: 604, y: 366, icon: '🏜️', fallback: '1. Dunas de Maspalomas' },
        2: { x: 234, y: 296, icon: '🌲', fallback: '2. Bosque de Garajonay' },
        3: { x: 806, y: 174, icon: '🌋', fallback: '3. Timanfaya y Volcanes' },
        4: { x: 456, y: 218, icon: '🏔️', fallback: '4. Pico del Teide' }
      },
      edges: [
        { a: 1, b: 2, ctrl: { x: 408, y: 428 } },
        { a: 2, b: 3, ctrl: { x: 482, y: 46 } },
        { a: 3, b: 4, ctrl: { x: 676, y: 274 } }
      ],
      isWater: (x, y) => {
        const isles = CITY_SUBMAPS.canarias.islands;
        for (let i = 0; i < isles.length; i++) {
          if (pointInEllipse(x, y, isles[i])) return false;
        }
        return true;
      }
    },
    buenosaires: {
      title: 'BUENOS AIRES · CIUDAD AUTÓNOMA (CABA)',
      seaColorTop: '#5b92ad',
      seaColorBottom: '#1d4d73',
      coastStroke: '#9c8259',
      bgFill: '#d8d2bc',
      coastLabel: 'RÍO DE LA PLATA',
      coastLabelX: 808,
      coastLabelY: 204,
      coastLabelAlign: 'center',
      coastPoly: P([
        [356, -15], [975, -15], [975, 555], [705, 555], [648, 412], [630, 382],
        [702, 344], [716, 286], [692, 238], [646, 224], [596, 174], [516, 134],
        [430, 108], [362, 82]
      ]),
      cabaPoly: P([
        [360, 92], [436, 114], [514, 140], [588, 178], [622, 224], [626, 354],
        [622, 384], [580, 398], [526, 414], [472, 418], [418, 434], [358, 438],
        [312, 430], [262, 396], [220, 348], [198, 290], [206, 228], [234, 174],
        [282, 128], [326, 102]
      ]),
      parkPolys: [
        P([[368, 128], [456, 132], [468, 184], [380, 188]]), // Bosques de Palermo
        P([[644, 236], [688, 246], [706, 288], [694, 336], [646, 350]]) // Reserva Ecológica Costanera Sur
      ],
      gridColor: 'rgba(120, 80, 40, 0.14)',
      nodes: {
        1: { x: 562, y: 374, icon: '🎭', fallback: '1. Caminito (La Boca)' },
        2: { x: 432, y: 266, icon: '🌃', fallback: '2. Avenida Corrientes' },
        3: { x: 612, y: 274, icon: '🚢', fallback: '3. Puerto Madero' },
        4: { x: 478, y: 152, icon: '🚆', fallback: '4. Tren Mitre a Retiro' }
      },
      edges: [
        { a: 1, b: 2, ctrl: { x: 478, y: 332 } },
        { a: 2, b: 3, ctrl: { x: 522, y: 256 } },
        { a: 3, b: 4, ctrl: { x: 564, y: 192 } }
      ],
      isWater: (x, y, polyCheck) => {
        const ba = CITY_SUBMAPS.buenosaires;
        if (!polyCheck(x, y, ba.coastPoly)) return false;
        if (ba.parkPolys && ba.parkPolys[1] && polyCheck(x, y, ba.parkPolys[1])) return false;
        return true;
      }
    },
    rosario: {
      title: 'ROSARIO · BALCÓN AL PARANÁ',
      fluvialRiver: true,
      seaColorTop: '#459ea8',
      seaColorMid: '#5f9a86',
      seaColorBottom: '#85855c',
      coastStroke: '#a6895b',
      bgFill: '#dfd9c4',
      accentLabel: 'RÍO PARANÁ E ISLAS DEL DELTA',
      coastLabel: 'RÍO PARANÁ',
      coastLabelX: 734,
      coastLabelY: 288,
      coastLabelAlign: 'center',
      coastPoly: P([
        [592, -15], [985, -15], [985, 555], [735, 555], [712, 472],
        [684, 405], [662, 344], [658, 282], [666, 222], [652, 166],
        [634, 114], [612, 56]
      ]),
      deltaIslands: [
        {
          label: 'ISLAS DEL DELTA',
          labelX: 846,
          labelY: 146,
          fillTop: '#4ade80',
          fillBottom: '#15803d',
          stroke: '#8a6d3b',
          poly: P([[756, 86], [848, 72], [918, 108], [932, 174], [892, 214], [818, 202], [758, 148]])
        },
        {
          label: 'BANQUITO SAN ANDRÉS',
          labelX: 870,
          labelY: 344,
          fillTop: '#65a30d',
          fillBottom: '#166534',
          stroke: '#a38654',
          poly: P([[804, 266], [888, 252], [936, 298], [938, 386], [898, 438], [832, 418], [798, 344]])
        }
      ],
      parkPolys: [
        P([[282, 294], [428, 294], [436, 392], [288, 396]]), // Parque de la Independencia & Laguito
        P([[560, 326], [648, 320], [654, 404], [568, 410]])  // Parque Nacional a la Bandera
      ],
      gridColor: 'rgba(56, 112, 136, 0.14)',
      nodes: {
        1: { x: 598, y: 368, icon: '🏛️', fallback: '1. Monumento a la Bandera', labelDx: -10, labelDy: 4 },
        2: { x: 574, y: 138, icon: '🌉', fallback: '2. La Florida y Puente', labelDx: -176, labelDy: -64 },
        3: { x: 344, y: 356, icon: '🦢', fallback: '3. Parque Independencia', labelDx: 6, labelDy: 8 },
        4: { x: 316, y: 218, icon: '🏟️', fallback: '4. Arroyito (El Gigante)', labelDx: -12, labelDy: -88 }
      },
      edges: [
        { a: 1, b: 2, ctrl: { x: 626, y: 254 } },
        { a: 2, b: 3, ctrl: { x: 472, y: 248 } },
        { a: 3, b: 4, ctrl: { x: 262, y: 288 } }
      ],
      isWater: (x, y, polyCheck) => {
        const ro = CITY_SUBMAPS.rosario;
        if (!polyCheck(x, y, ro.coastPoly)) return false;
        if (Array.isArray(ro.deltaIslands)) {
          for (let i = 0; i < ro.deltaIslands.length; i++) {
            if (polyCheck(x, y, ro.deltaIslands[i].poly)) return false;
          }
        }
        return true;
      }
    },
    cordoba: {
      title: 'CÓRDOBA · SIERRAS Y VALLES',
      bgFill: '#d6cca8',
      accentLabel: 'PROVINCIA DE CÓRDOBA · SIERRAS Y LLANURA',
      gridColor: 'rgba(133, 77, 14, 0.10)',
      provincePoly: P([
        [356, 92], [442, 86], [525, 96], [620, 102], [658, 128], [674, 174],
        [666, 250], [658, 338], [648, 422], [626, 466], [486, 468], [392, 468],
        [392, 408], [362, 368], [344, 318], [326, 252], [312, 186], [326, 132]
      ]),
      parkPolys: [],
      pondEllipse: { x: 454, y: 234, rx: 28, ry: 15, rot: -0.20 },
      riverWaypoints: [],
      nodes: {
        1: { x: 604, y: 266, icon: '🏛️', fallback: '1. Córdoba Capital', labelDx: 102, labelDy: -34 },
        2: { x: 468, y: 298, icon: '🕰️', fallback: '2. Villa Carlos Paz', labelDx: 78, labelDy: 2 },
        3: { x: 422, y: 406, icon: '🍺', fallback: '3. Villa General Belgrano', labelDx: 14, labelDy: 2 },
        4: { x: 404, y: 158, icon: '🛸', fallback: '4. Cerro Uritorco', labelDx: 98, labelDy: -34 }
      },
      edges: [
        { a: 1, b: 2, ctrl: { x: 544, y: 304 } },
        { a: 2, b: 3, ctrl: { x: 462, y: 360 } },
        { a: 3, b: 4, ctrl: { x: 304, y: 274 } }
      ],
      isWater: (x, y) => pointInEllipse(x, y, CITY_SUBMAPS.cordoba.pondEllipse)
    },
    ushuaia: {
      title: 'USHUAIA · TIERRA DEL FUEGO · FIN DEL MUNDO',
      bgFill: '#d8e6f4',
      accentLabel: 'CANAL BEAGLE Y ANDES FUEGUINOS',
      gridColor: 'rgba(71, 85, 105, 0.10)',
      coastPoly: P([
        [0, 352], [68, 344], [110, 368], [164, 346], [234, 344], [268, 398],
        [338, 404], [368, 376], [322, 354], [362, 326], [438, 318], [516, 336],
        [584, 342], [666, 322], [780, 294], [960, 268], [960, 540], [0, 540]
      ]),
      coastStroke: '#cbd5e1',
      seaColorTop: '#0284c7',
      seaColorBottom: '#082f49',
      coastLabel: 'CANAL BEAGLE · FIN DEL MUNDO',
      coastLabelAlign: 'center',
      coastLabelX: 472,
      coastLabelY: 446,
      islands: [
        { x: 598, y: 396, rx: 22, ry: 9, rot: 0.12, fill: '#94a3b8', stroke: '#334155', label: '' },
        { x: 752, y: 348, rx: 56, ry: 22, rot: -0.06, fill: '#94a3b8', stroke: '#334155', label: '' }
      ],
      nodes: {
        1: { x: 422, y: 312, icon: '🪵', fallback: '1. Ushuaia Centro' },
        2: { x: 162, y: 256, icon: '🚂', fallback: '2. Tren del Fin del Mundo' },
        3: { x: 454, y: 162, icon: '🏔️', fallback: '3. Glaciar Martial' },
        4: { x: 752, y: 344, icon: '🗼', fallback: '4. Faro Les Éclaireurs' }
      },
      edges: [
        { a: 1, b: 2, ctrl: { x: 276, y: 294 } },
        { a: 2, b: 3, ctrl: { x: 282, y: 168 } },
        { a: 3, b: 4, ctrl: { x: 646, y: 196 } }
      ],
      isWater: (x, y, polyCheck) =>
        polyCheck(x, y, CITY_SUBMAPS.ushuaia.coastPoly) &&
        Math.hypot((x - 752) / 56, (y - 348) / 22) > 1
    },
    chile_santiago: {
      title: 'SANTIAGO DE CHILE · VALLE CENTRAL Y CORDILLERA',
      customTerrain: 'chile_santiago',
      bgFill: '#e8d7b4',
      gridColor: 'rgba(120, 80, 40, 0.14)',
      valleyPoly: P([
        [152, 92], [442, 86], [718, 94], [792, 166], [786, 294], [768, 422],
        [596, 460], [344, 456], [164, 426], [134, 310], [136, 186]
      ]),
      nodes: {
        1: { x: 248, y: 336, icon: '🏛️', fallback: '1. Plaza de Armas y La Moneda' },
        2: { x: 438, y: 164, icon: '🚡', fallback: '2. Cerro San Cristóbal' },
        3: { x: 526, y: 314, icon: '🎨', fallback: '3. Barrio Lastarria y Bellavista' },
        4: { x: 732, y: 224, icon: '🏔️', fallback: '4. Costanera Center y Cordillera de los Andes' }
      },
      edges: [
        { a: 1, b: 2, ctrl: { x: 306, y: 204 } },
        { a: 2, b: 3, ctrl: { x: 518, y: 230 } },
        { a: 3, b: 4, ctrl: { x: 660, y: 306 } }
      ],
      isWater: () => false
    },
    chile_vina: {
      title: 'VIÑA DEL MAR Y VALPARAÍSO · BAHÍA PACÍFICA',
      customTerrain: 'chile_vina',
      seaColorTop: '#0284c7',
      seaColorBottom: '#38bdf8',
      seaGrad: [0, 270, 415, 270],
      coastStroke: '#e6c37a',
      bgFill: '#eadcc0',
      coastLabel: 'OCÉANO PACÍFICO',
      coastLabelX: 148,
      coastLabelY: 286,
      coastLabelAlign: 'center',
      coastPoly: P([
        [-15, -15], [336, -15], [308, 118], [322, 188], [344, 248],
        [398, 308], [348, 354], [320, 398], [372, 448], [412, 555], [-15, 555]
      ]),
      nodes: {
        1: { x: 362, y: 134, icon: '🌺', fallback: '1. Reloj de Flores y Reñaca' },
        2: { x: 644, y: 174, icon: '🎤', fallback: '2. Quinta Vergara' },
        3: { x: 736, y: 302, icon: '🚋', fallback: '3. Cerros y Ascensores de Valparaíso' },
        4: { x: 442, y: 388, icon: '⚓', fallback: '4. Puerto de Valparaíso' }
      },
      edges: [
        { a: 1, b: 2, ctrl: { x: 506, y: 122 } },
        { a: 2, b: 3, ctrl: { x: 730, y: 230 } },
        { a: 3, b: 4, ctrl: { x: 604, y: 392 } }
      ],
      isWater: (x, y, polyCheck) => polyCheck(x, y, CITY_SUBMAPS.chile_vina.coastPoly)
    },
    chile_atacama: {
      title: 'DESIERTO DE ATACAMA · ALTIPLANO Y VOLCÁN LICANCABUR',
      customTerrain: 'chile_atacama',
      bgFill: '#e8c493',
      nodes: {
        1: { x: 228, y: 272, icon: '🌙', fallback: '1. Valle de la Luna' },
        2: { x: 462, y: 148, icon: '🌋', fallback: '2. Géiseres del Tatio' },
        3: { x: 508, y: 362, icon: '🧂', fallback: '3. Salar de Atacama' },
        4: { x: 748, y: 226, icon: '🔭', fallback: '4. Observatorio Astronómico ALMA' }
      },
      edges: [
        { a: 1, b: 2, ctrl: { x: 302, y: 166 } },
        { a: 2, b: 3, ctrl: { x: 442, y: 260 } },
        { a: 3, b: 4, ctrl: { x: 674, y: 348 } }
      ],
      isWater: () => false
    },
    chile_pascua: {
      title: 'ISLA DE PASCUA (RAPA NUI) · OMBLIGO DEL MUNDO',
      customTerrain: 'chile_pascua',
      seaColorTop: '#0284c7',
      seaColorBottom: '#1e3a8a',
      bgFill: '#0c4a6e',
      islandPoly: P([
        [194, 376], [212, 326], [246, 266], [312, 206], [404, 134], [482, 118],
        [558, 138], [668, 174], [774, 212], [826, 256], [814, 294], [756, 336],
        [642, 362], [486, 384], [334, 396], [242, 398]
      ]),
      nodes: {
        1: { x: 736, y: 292, icon: '🌅', fallback: '1. Ahu Tongariki' },
        2: { x: 562, y: 250, icon: '🗿', fallback: '2. Volcán Rano Raraku' },
        3: { x: 482, y: 154, icon: '🏝️', fallback: '3. Playa Anakena' },
        4: { x: 266, y: 344, icon: '🌋', fallback: '4. Volcán Rano Kau' }
      },
      edges: [
        { a: 1, b: 2, ctrl: { x: 652, y: 252 } },
        { a: 2, b: 3, ctrl: { x: 536, y: 190 } },
        { a: 3, b: 4, ctrl: { x: 356, y: 232 } }
      ],
      isWater: (x, y, polyCheck) => !polyCheck(x, y, CITY_SUBMAPS.chile_pascua.islandPoly)
    }
  };

  // --- Mapa Nacional de Chile (Continente angosto N-S + Sudamérica al Este + Rapa Nui en el Pacífico) ---
  const CHILE_NODES = {
    chile_santiago: { x: 572, y: 278, number: 1 },
    chile_vina: { x: 512, y: 234, number: 2 },
    chile_atacama: { x: 568, y: 112, number: 3 },
    chile_pascua: { x: 166, y: 306, number: 4 }
  };

  // Nodo secreto Bonus Frenético de Chile en la Patagonia Austral (separado de CHILE_NODES)
  const CHILE_SECRET_NODE = {
    key: 'secret_chile',
    id: 1,
    country: 'chile',
    anchor: 'chile_santiago',
    x: 504,
    y: 454,
    title: '✨ Bonus Frenético: Torres del Paine',
    label: 'TORRES DEL PAINE',
    color: '#fbbf24',
    radius: 22
  };

  const CHILE_EDGES = [
    {
      a: 'chile_santiago',
      b: 'chile_vina',
      waypoints: [
        CHILE_NODES.chile_santiago,
        { x: 540, y: 256 },
        CHILE_NODES.chile_vina
      ]
    },
    {
      a: 'chile_vina',
      b: 'chile_atacama',
      waypoints: [
        CHILE_NODES.chile_vina,
        { x: 526, y: 175 },
        CHILE_NODES.chile_atacama
      ]
    },
    {
      a: 'chile_atacama',
      b: 'chile_pascua',
      waypoints: [
        CHILE_NODES.chile_atacama,
        { x: 472, y: 168 },
        { x: 318, y: 236 },
        CHILE_NODES.chile_pascua
      ]
    }
  ];

  const CHILE_SHAPES = {
    continentEast: P([
      [604, 48], [985, 48], [985, 555], [520, 555], [516, 496],
      [526, 442], [546, 384], [568, 326], [586, 268], [598, 200], [610, 128]
    ]),
    mainland: P([
      [542, 56], [604, 48], [610, 128], [598, 200], [586, 268],
      [568, 326], [546, 384], [526, 442], [516, 496], [478, 500],
      [472, 456], [488, 412], [498, 360], [508, 302], [502, 236],
      [520, 174], [534, 114]
    ]),
    pascuaIsland: P([
      [118, 314], [164, 276], [216, 316], [190, 336], [134, 334]
    ])
  };

  function isChileMapWater(x, y, polyCheck) {
    return (
      !polyCheck(x, y, CHILE_SHAPES.mainland) &&
      !polyCheck(x, y, CHILE_SHAPES.continentEast) &&
      !polyCheck(x, y, CHILE_SHAPES.pascuaIsland)
    );
  }

  function sampleCatmullRomChain(waypoints, samplesPerSeg = 36) {
    const pts = waypoints;
    const n = pts.length;
    const raw = [];
    const getPt = (idx) => {
      if (idx < 0) return { x: 2 * pts[0].x - pts[1].x, y: 2 * pts[0].y - pts[1].y };
      if (idx >= n) return { x: 2 * pts[n - 1].x - pts[n - 2].x, y: 2 * pts[n - 1].y - pts[n - 2].y };
      return pts[idx];
    };
    for (let i = 0; i < n - 1; i++) {
      const p0 = getPt(i - 1);
      const p1 = getPt(i);
      const p2 = getPt(i + 1);
      const p3 = getPt(i + 2);
      const steps = i === n - 2 ? samplesPerSeg : samplesPerSeg - 1;
      for (let s = 0; s <= steps; s++) {
        const t = s / samplesPerSeg;
        const t2 = t * t;
        const t3 = t2 * t;
        const x =
          0.5 *
          (2 * p1.x +
            (-p0.x + p2.x) * t +
            (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
            (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
        const y =
          0.5 *
          (2 * p1.y +
            (-p0.y + p2.y) * t +
            (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
            (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
        raw.push({ x, y });
      }
    }
    return raw;
  }

  // Muestrea una curva de Bézier cuadrática o cadena spline (waypoints) a espaciado uniforme
  function buildEdgePoints(edgeDef, nodesMap = SPAIN_NODES, waterFn = isSpainMapWater) {
    let raw = [];
    if (Array.isArray(edgeDef.waypoints) && edgeDef.waypoints.length >= 2) {
      raw = sampleCatmullRomChain(edgeDef.waypoints, 36);
    } else {
      const a = nodesMap[edgeDef.a];
      const b = nodesMap[edgeDef.b];
      const c = edgeDef.ctrl;
      const N = 200;
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        const u = 1 - t;
        raw.push({
          x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
          y: u * u * a.y + 2 * u * t * c.y + t * t * b.y
        });
      }
    }
    const cum = [0];
    for (let i = 1; i < raw.length; i++) {
      cum.push(cum[i - 1] + Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y));
    }
    const total = cum[cum.length - 1];
    const count = Math.max(2, Math.round(total / DOT_SPACING));
    const points = [];
    let seg = 1;
    for (let k = 0; k <= count; k++) {
      const target = (total * k) / count;
      while (seg < cum.length - 1 && cum[seg] < target) seg++;
      const span = Math.max(0.0001, cum[seg] - cum[seg - 1]);
      const f = (target - cum[seg - 1]) / span;
      const px = raw[seg - 1].x + (raw[seg].x - raw[seg - 1].x) * f;
      const py = raw[seg - 1].y + (raw[seg].y - raw[seg - 1].y) * f;
      points.push({
        x: px,
        y: py,
        inWater: !!waterFn(px, py, pointInPolygon)
      });
    }
    return { points, length: total, step: total / count };
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function pointAt(edge, s) {
    const n = edge.points.length;
    const i = clamp(s, 0, n - 1);
    const i0 = Math.floor(i);
    const i1 = Math.min(n - 1, i0 + 1);
    const f = i - i0;
    const p0 = edge.points[i0];
    const p1 = edge.points[i1];
    return {
      x: p0.x + (p1.x - p0.x) * f,
      y: p0.y + (p1.y - p0.y) * f,
      inWater: f < 0.5 ? !!p0.inWater : !!p1.inWater
    };
  }

  // Dirección unitaria del camino en el sentido de s creciente (de 'a' hacia 'b')
  function tangentAt(edge, s, span = 1) {
    const n = edge.points.length;
    const i0 = clamp(Math.floor(s), 0, n - 2);
    const i1 = clamp(i0 + span, i0 + 1, n - 1);
    const dx = edge.points[i1].x - edge.points[i0].x;
    const dy = edge.points[i1].y - edge.points[i0].y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: dx / len, y: dy / len };
  }

  // Dirección unitaria global (cuerda a -> b) de un segmento completo del camino
  function edgeChord(edge) {
    const pts = edge && edge.points ? edge.points : [];
    if (pts.length < 2) return { x: 1, y: 0 };
    const dx = pts[pts.length - 1].x - pts[0].x;
    const dy = pts[pts.length - 1].y - pts[0].y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: dx / len, y: dy / len };
  }

  function easeInOut(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  // ==========================================================================
  // MAP SCREEN
  // ==========================================================================
  class MapScreen {
    constructor(game) {
      this.game = game;
      this.time = 0;

      this.level = 'world'; // 'world' | 'spain' | 'southamerica' | 'chile' | 'city'
      this.activeCity = 'barcelona';
      this.transition = null; // { kind: 'in' | 'out', fromLevel, toLevel, focusCity, t }
      this.anim = null; // animación de camino + unlock (País o Submapa de Ciudad)
      this.worldAnim = null; // animación transatlántica España -> América del Sur
      this.worldFlight = null; // vuelo bidireccional regular sobre el Atlántico
      this.pendingCityUnlock = null;
      this.pendingContinentUnlock = null;
      this.afterAnimWorldUnlock = null;
      this.afterWorldUnlockReturn = null;
      this.pendingPostTransitionAnim = null;
      this.justUnlockedZoneIndex = null;
      this.inputLockTimer = 0;
      this.autoWalkLocked = false;
      this.museumOpen = false;
      this.museumCursorIdx = 0;
      this.museumViewerRelic = null;
      this.museumYaw = 0.25;
      this.museumTargetYaw = 0.25;
      this.museumPitch = 0.16;
      this.museumTargetPitch = 0.16;
      this.museumYawVel = 0;
      this.museumAutoSpin = true;
      this.museumDragging = false;
      this.museumDragX = 0;
      this.museumDragY = 0;
      this.museumDragMoved = 0;
      this.uiRects = {};
      this.worldCam = { x: W / 2, y: H / 2, zoom: 1 };
      this.cursor = { kind: 'node', node: 'barcelona', edge: 0, s: 0 };
      this.saCursor = { kind: 'node', node: 'buenosaires', edge: 0, s: 0 };
      this.chileCursor = { kind: 'node', node: 'chile_santiago', edge: 0, s: 0 };
      this.zoneCursor = { kind: 'node', node: 1, edge: 0, s: 0 };
      this.worldNode = 'spain';
      this.autoTarget = null;
      this.saAutoTarget = null;
      this.chileAutoTarget = null;
      this.zoneAutoTarget = null;
      this.hoverPreviewNode = null;
      this.selectedLockedNode = null;

      this.tina = {
        x: 0,
        y: 0,
        facing: 'right',
        moving: false,
        anim: 0,
        inWater: false,
        hopT: 0,
        hopDur: 0.34,
        hopHeight: 16,
        wakeTimer: 0
      };
      this.unlockFx = {}; // city or zone key -> { t }
      this.shake = { key: null, t: 0 };
      this.fx = [];
      this.floaters = [];
      this.prevKeys = { left: false, right: false, up: false, down: false };
      this.resetConfirmOpen = false;
      this.resetConfirmCursor = 1;
      this.exitConfirmOpen = false;
      this.exitConfirmCursor = 0; // 0: 'No' (por defecto), 1: 'Sí'

      this.edges = SPAIN_EDGES.map((e) => {
        const built = buildEdgePoints(e);
        return { a: e.a, b: e.b, points: built.points, length: built.length, step: built.step };
      });
      this.saEdges = SA_EDGES.map((e) => {
        const built = buildEdgePoints(e, SA_NODES, isSouthAmericaWater);
        return { a: e.a, b: e.b, points: built.points, length: built.length, step: built.step };
      });
      this.chileEdges = CHILE_EDGES.map((e) => {
        const built = buildEdgePoints(e, CHILE_NODES, isChileMapWater);
        return { a: e.a, b: e.b, points: built.points, length: built.length, step: built.step };
      });
      this.spainAllNodes = Object.assign({}, SPAIN_NODES, {
        [SPAIN_SECRET_NODE.key]: SPAIN_SECRET_NODE
      });
      this.saAllNodes = Object.assign({}, SA_NODES, {
        [SA_SECRET_NODE.key]: SA_SECRET_NODE
      });
      this.chileAllNodes = Object.assign({}, CHILE_NODES, {
        [CHILE_SECRET_NODE.key]: CHILE_SECRET_NODE
      });
      this.spainSecretEdge = (() => {
        const built = buildEdgePoints(
          {
            a: SPAIN_SECRET_NODE.anchor,
            b: SPAIN_SECRET_NODE.key,
            waypoints: [SPAIN_NODES.palma, { x: 798, y: 224 }, SPAIN_SECRET_NODE]
          },
          this.spainAllNodes,
          isSpainMapWater
        );
        return {
          a: SPAIN_SECRET_NODE.anchor,
          b: SPAIN_SECRET_NODE.key,
          isSecret: true,
          points: built.points,
          length: built.length,
          step: built.step
        };
      })();
      this.saSecretEdge = (() => {
        const built = buildEdgePoints(
          {
            a: SA_SECRET_NODE.anchor,
            b: SA_SECRET_NODE.key,
            waypoints: [SA_NODES.rosario, { x: 544, y: 176 }, { x: 576, y: 146 }, SA_SECRET_NODE]
          },
          this.saAllNodes,
          isSouthAmericaWater
        );
        return {
          a: SA_SECRET_NODE.anchor,
          b: SA_SECRET_NODE.key,
          isSecret: true,
          points: built.points,
          length: built.length,
          step: built.step
        };
      })();
      this.chileSecretEdge = (() => {
        const built = buildEdgePoints(
          {
            a: CHILE_SECRET_NODE.anchor,
            b: CHILE_SECRET_NODE.key,
            waypoints: [CHILE_NODES.chile_santiago, { x: 552, y: 334 }, { x: 528, y: 394 }, CHILE_SECRET_NODE]
          },
          this.chileAllNodes,
          isChileMapWater
        );
        return {
          a: CHILE_SECRET_NODE.anchor,
          b: CHILE_SECRET_NODE.key,
          isSecret: true,
          points: built.points,
          length: built.length,
          step: built.step
        };
      })();
      this.spainNavEdges = this.edges.concat([this.spainSecretEdge]);
      this.saNavEdges = this.saEdges.concat([this.saSecretEdge]);
      this.chileNavEdges = this.chileEdges.concat([this.chileSecretEdge]);
      this.cityEdges = {};
      Object.keys(CITY_SUBMAPS).forEach((cityKey) => {
        const sub = CITY_SUBMAPS[cityKey];
        this.cityEdges[cityKey] = sub.edges.map((e) => {
          const built = buildEdgePoints(e, sub.nodes, sub.isWater);
          return { a: e.a, b: e.b, points: built.points, length: built.length, step: built.step };
        });
      });
    }

    getCountryMeta(countryLevel = this.level) {
      if (countryLevel === 'southamerica') {
        return {
          level: 'southamerica',
          nodes: this.saAllNodes,
          edges: this.saNavEdges,
          cursorKey: 'saCursor',
          autoTargetKey: 'saAutoTarget',
          defaultCity: 'buenosaires'
        };
      }
      if (countryLevel === 'chile') {
        return {
          level: 'chile',
          nodes: this.chileAllNodes,
          edges: this.chileNavEdges,
          cursorKey: 'chileCursor',
          autoTargetKey: 'chileAutoTarget',
          defaultCity: 'chile_santiago'
        };
      }
      return {
        level: 'spain',
        nodes: this.spainAllNodes,
        edges: this.spainNavEdges,
        cursorKey: 'cursor',
        autoTargetKey: 'autoTarget',
        defaultCity: 'barcelona'
      };
    }

    getSecretNodeForLevel(level = this.level) {
      if (level === 'spain') return SPAIN_SECRET_NODE;
      if (level === 'southamerica') return SA_SECRET_NODE;
      if (level === 'chile') return CHILE_SECRET_NODE;
      return null;
    }

    getSecretLockedHint(secretKey) {
      const country =
        secretKey === 'secret_argentina'
          ? 'argentina'
          : secretKey === 'secret_chile'
          ? 'chile'
          : 'spain';
      const label = country === 'argentina' ? 'Argentina' : country === 'chile' ? 'Chile' : 'España';
      const hasRelics = WorldProgress.getRelicCount(country) >= 4;
      const hasZones = WorldProgress.isCountryZonesCompleted(country);
      if (!hasRelics && !hasZones) {
        return `🔒 Requiere 4/4 reliquias y completar ${label}`;
      }
      if (!hasRelics) {
        return `🔒 Consigue las 4 reliquias de ${label}`;
      }
      return `🔒 Completa todas las zonas de ${label}`;
    }

    selectCity(cityKey) {
      const k = String(cityKey || '').trim();
      if (!k) return false;
      let targetLevel = null;
      if (k === 'secret_spain' || SPAIN_NODES[k]) targetLevel = 'spain';
      else if (k === 'secret_argentina' || SA_NODES[k]) targetLevel = 'southamerica';
      else if (k === 'secret_chile' || CHILE_NODES[k]) targetLevel = 'chile';
      if (!targetLevel) return false;

      const meta = this.getCountryMeta(targetLevel);
      const node = meta.nodes[k];
      if (!node) return false;

      if (!this.displayUnlocked(k)) {
        this.selectedLockedNode = k;
        return false;
      }
      this.selectedLockedNode = null;
      this.hoverPreviewNode = null;
      this[meta.autoTargetKey] = null;
      this[meta.cursorKey] = { kind: 'node', node: k, edge: 0, s: 0 };
      if (this.level === targetLevel) {
        this.tina.x = node.x;
        this.tina.y = node.y;
        this.tina.moving = false;
      }
      return true;
    }

    isInputLocked() {
      return Boolean(
        this.transition ||
          this.anim ||
          this.worldAnim ||
          this.autoWalkLocked ||
          this.inputLockTimer > 0
      );
    }

    // ----------------------------------------------------------------------
    // Apertura de la escena
    // opts: { level: 'world' | 'spain' | 'city', cursorCity, cursorZone, unlockAnim, zoneUnlockAnim }
    // ----------------------------------------------------------------------
    openZoneSubmap(opts = {}) {
      return this.open(Object.assign({ level: 'city' }, opts));
    }

    open(opts = {}) {
      this.time = 0;
      this.transition = null;
      this.anim = null;
      this.worldAnim = null;
      this.worldFlight = null;
      this.afterWorldUnlockReturn = opts.afterWorldUnlockReturn || null;
      this.pendingPostTransitionAnim = null;
      this.justUnlockedZoneIndex = null;
      this.zoneSubmap = null;
      this.zoneUnlockAnim = null;
      this.zoneTinaWalk = null;
      this.autoWalkLocked = false;
      this.inputLockTimer = opts.fromLevelClear
        ? 0.35
        : (Number.isFinite(opts.inputLockSec) ? opts.inputLockSec : 0.22);
      const cityUnlockAnim = opts.unlockAnim || opts.pendingCityUnlock || null;
      const contUnlockAnim = opts.worldUnlockAnim || opts.pendingContinentUnlock || null;
      this.pendingCityUnlock = cityUnlockAnim;
      this.pendingContinentUnlock = contUnlockAnim;
      this.worldCam = { x: W / 2, y: H / 2, zoom: 1 };
      if (this.game && this.game.sound && typeof this.game.sound.stopBiplaneAmbience === 'function') {
        this.game.sound.stopBiplaneAmbience();
      }
      this.autoTarget = null;
      this.saAutoTarget = null;
      this.chileAutoTarget = null;
      this.zoneAutoTarget = null;
      this.hoverPreviewNode = null;
      this.selectedLockedNode = null;
      this.fx = [];
      this.floaters = [];
      this.unlockFx = {};
      this.shake = { key: null, t: 0 };
      this.resetConfirmOpen = false;
      this.resetConfirmCursor = 1;
      this.exitConfirmOpen = false;
      this.exitConfirmCursor = 0; // 0: 'No' (por defecto), 1: 'Sí'
      this.worldNode = 'spain';
      if (opts.level === 'city' && !isCountryTempLocked(opts.cursorCity)) {
        this.level = 'city';
      } else if (opts.level === 'chile' && !isCountryTempLocked('chile')) {
        this.level = 'chile';
      } else if (opts.level === 'southamerica') {
        this.level = 'southamerica';
      } else if (opts.level === 'spain') {
        this.level = 'spain';
      } else {
        this.level = 'world';
      }

      const lastTarget = WorldProgress.getLastPlayedTarget
        ? WorldProgress.getLastPlayedTarget()
        : { lastPlayedContinent: 'europa', continent: 'spain', cityKey: 'barcelona', zoneNum: 1, mapLevel: 'city' };
      const preferred = opts.cursorCity || lastTarget.cityKey;
      const highestSpainCity = ['canarias', 'palma', 'madrid', 'barcelona'].find((k) => WorldProgress.isUnlocked(k)) || 'barcelona';
      const highestChileCity = ['chile_pascua', 'chile_atacama', 'chile_vina', 'chile_santiago'].find((k) => WorldProgress.isUnlocked(k)) || 'chile_santiago';
      const highestSaCity = ['ushuaia', 'cordoba', 'rosario', 'buenosaires'].find((k) => WorldProgress.isUnlocked(k)) || 'buenosaires';
      const startCity =
        preferred === 'secret_spain' && WorldProgress.isSecretUnlocked('secret_spain')
          ? 'secret_spain'
          : (SPAIN_NODES[preferred] && WorldProgress.isUnlocked(preferred) ? preferred : highestSpainCity);
      const startSaCity =
        preferred === 'secret_argentina' && WorldProgress.isSecretUnlocked('secret_argentina')
          ? 'secret_argentina'
          : (SA_NODES[preferred] && WorldProgress.isUnlocked(preferred) ? preferred : highestSaCity);
      const startChileCity =
        preferred === 'secret_chile' && WorldProgress.isSecretUnlocked('secret_chile')
          ? 'secret_chile'
          : (CHILE_NODES[preferred] && WorldProgress.isUnlocked(preferred) ? preferred : highestChileCity);
      this.cursor = { kind: 'node', node: startCity, edge: 0, s: 0 };
      this.saCursor = { kind: 'node', node: startSaCity, edge: 0, s: 0 };
      this.chileCursor = { kind: 'node', node: startChileCity, edge: 0, s: 0 };
      this.activeCity =
        CITY_SUBMAPS[preferred] && WorldProgress.isUnlocked(preferred)
          ? preferred
          : (CITY_SUBMAPS[startChileCity] && WorldProgress.isUnlocked(startChileCity)
              ? startChileCity
              : (CITY_SUBMAPS[startSaCity] && WorldProgress.isUnlocked(startSaCity)
                  ? startSaCity
                  : (CITY_SUBMAPS[startCity] ? startCity : 'barcelona')));
      const reqWorldNode = opts.worldNode === 'southamerica' ? 'argentina' : opts.worldNode;
      if (reqWorldNode && WORLD_NODES[reqWorldNode] && WorldProgress.isContinentUnlocked(reqWorldNode)) {
        this.worldNode = reqWorldNode;
      } else if (this.level === 'world' && contUnlockAnim) {
        const animFrom = contUnlockAnim.from === 'southamerica' ? 'argentina' : (contUnlockAnim.from || 'spain');
        this.worldNode = WORLD_NODES[animFrom] ? animFrom : 'spain';
      } else if ((isChileCityTag(preferred) || preferred === 'secret_chile') && WorldProgress.isContinentUnlocked('chile')) {
        this.worldNode = 'chile';
      } else if ((SA_NODES[preferred] || preferred === 'secret_argentina') && WorldProgress.isContinentUnlocked('argentina')) {
        this.worldNode = 'argentina';
      } else if (SPAIN_NODES[preferred] || preferred === 'secret_spain') {
        this.worldNode = 'spain';
      } else {
        const lc = lastTarget.continent === 'southamerica' ? 'argentina' : lastTarget.continent;
        this.worldNode = WORLD_NODES[lc] ? lc : 'spain';
      }
      const initialZone = opts.cursorZone || (this.activeCity === lastTarget.cityKey ? lastTarget.zoneNum : null);
      this.syncZoneCursor(this.activeCity, initialZone);
      this.zoneSubmap = this.level === 'city' ? (CITY_SUBMAPS[this.activeCity] || null) : null;
      this.museumOpen = false;
      this.museumViewerRelic = null;
      this.museumDragging = false;
      this.afterAnimWorldUnlock = opts.afterAnimWorldUnlock || null;

      const inp = this.game.input;
      this.prevKeys = { left: !!inp.left, right: !!inp.right, up: !!inp.up, down: !!inp.down };

      const explicitZoneAnim =
        opts.zoneUnlockAnim ||
        (opts.isFirstClear &&
        Number.isInteger(opts.justUnlockedZoneIndex) &&
        opts.justUnlockedZoneIndex >= 2
          ? {
              from: Math.max(1, opts.justUnlockedZoneIndex - 1),
              to: opts.justUnlockedZoneIndex,
              walkToTarget: true
            }
          : null);
      if (explicitZoneAnim && this.level === 'city') {
        this.justUnlockedZoneIndex = explicitZoneAnim.to;
        this.zoneUnlockAnim = explicitZoneAnim;
        this.startUnlockAnim(
          explicitZoneAnim.from,
          explicitZoneAnim.to,
          'city',
          this.activeCity,
          { walkToTarget: explicitZoneAnim.walkToTarget !== false }
        );
      } else if (this.level === 'city') {
        if (opts.isFirstClear !== false) {
          this.checkPendingCityPathAnim(this.activeCity);
        } else {
          this.justUnlockedZoneIndex = null;
          this.zoneUnlockAnim = null;
          this.zoneTinaWalk = null;
        }
      } else if (cityUnlockAnim && (this.level === 'chile' || this.level === 'southamerica' || this.level === 'spain')) {
        this.startUnlockAnim(
          cityUnlockAnim.from,
          cityUnlockAnim.to,
          this.level,
          null,
          {
            walkToTarget: cityUnlockAnim.walkToTarget !== false,
            stayOnNode: cityUnlockAnim.stayOnNode || null
          }
        );
      } else if (contUnlockAnim && this.level === 'world') {
        this.startWorldUnlockAnim(contUnlockAnim.from, contUnlockAnim.to, contUnlockAnim);
      }

      if (this.level === 'city') {
        const p = this.zoneCursorPos();
        this.tina.x = p.x;
        this.tina.y = p.y;
      } else if (this.level === 'spain' || this.level === 'southamerica' || this.level === 'chile') {
        const p = this.cursorPos(this.level);
        this.tina.x = p.x;
        this.tina.y = p.y;
      } else {
        const wn = WORLD_NODES[this.worldNode] || WORLD_NODES.spain;
        this.tina.x = wn.x;
        this.tina.y = wn.y;
      }
      this.tina.facing = 'right';
      this.tina.inWater = false;
      this.tina.hopT = 0;
      this.tina.wakeTimer = 0;
    }

    syncZoneCursor(cityKey, preferredZone = null) {
      const unlocked = WorldProgress.getUnlockedZones(cityKey);
      const fallback = WorldProgress.getLastPlayedZone(cityKey);
      let z = Math.floor(Number(preferredZone) || fallback || 1);
      if (!unlocked.includes(z)) {
        z = unlocked.length ? unlocked[unlocked.length - 1] : 1;
      }
      this.zoneCursor = { kind: 'node', node: z, edge: 0, s: 0 };
      this.zoneAutoTarget = null;
    }

    getZoneDisplayName(cityKey, zoneNum) {
      const def = this.cityDef(cityKey);
      const lv = def && Array.isArray(def.levels) ? def.levels[zoneNum - 1] : null;
      if (lv && lv.name) return lv.name;
      const sub = CITY_SUBMAPS[cityKey];
      return (sub && sub.nodes[zoneNum] && sub.nodes[zoneNum].fallback) || `Zona ${zoneNum}`;
    }

    // ----------------------------------------------------------------------
    // Estado de desbloqueo "visual" (el nodo destino se ve bloqueado hasta que
    // termina de dibujarse el camino durante la animación)
    // ----------------------------------------------------------------------
    displayUnlocked(city) {
      if (this.anim && this.anim.scope !== 'city' && this.anim.to === city && this.anim.phase < 2) return false;
      if (city === 'secret_spain' || city === 'secret_argentina' || city === 'secret_chile') {
        return WorldProgress.isSecretUnlocked(city);
      }
      return WorldProgress.isUnlocked(city);
    }

    displayZoneUnlocked(city, zoneNum) {
      if (
        this.justUnlockedZoneIndex === zoneNum &&
        (!this.anim || (this.anim.scope === 'city' && this.anim.city === city && this.anim.phase < 2))
      ) {
        return false;
      }
      if (
        this.anim &&
        this.anim.scope === 'city' &&
        this.anim.city === city &&
        (this.anim.to === zoneNum || this.justUnlockedZoneIndex === zoneNum) &&
        this.anim.phase < 2
      ) {
        return false;
      }
      return WorldProgress.isZoneUnlocked(city, zoneNum);
    }

    displayContinentUnlocked(continent) {
      const norm = continent === 'southamerica' ? 'argentina' : continent;
      if (norm === 'spain') return true;
      if (norm === 'venezuela') return false;
      if (this.worldAnim && this.worldAnim.phase < 2) {
        const waTo = this.worldAnim.to === 'southamerica' ? 'argentina' : this.worldAnim.to;
        if (waTo === norm) return false;
      }
      return WorldProgress.isContinentUnlocked(norm);
    }

    startWorldUnlockAnim(from = 'spain', to = 'argentina', opts = null) {
      const f = from === 'southamerica' ? 'argentina' : (WORLD_NODES[from] ? from : 'spain');
      const destKey = to === 'southamerica' ? 'argentina' : (WORLD_NODES[to] ? to : 'argentina');
      const keepFocusOn = opts && opts.keepFocusOn && WORLD_NODES[opts.keepFocusOn] ? opts.keepFocusOn : null;
      const noTinaTravel = Boolean(opts && (opts.noTinaTravel || opts.keepFocusOn));
      this.worldFlight = null;
      this.pendingContinentUnlock = { from: f, to: destKey, keepFocusOn, noTinaTravel };
      this.worldAnim = {
        from: f,
        to: destKey,
        keepFocusOn,
        noTinaTravel,
        phase: 0,
        t: 0,
        progress: 0,
        fxAcc: 0
      };
      this.worldNode = f;
      const startNode = WORLD_NODES[f] || WORLD_NODES.spain;
      this.tina.x = startNode.x;
      this.tina.y = startNode.y;
      this.tina.moving = false;
      this.unlockFx[`world:${f}`] = { t: 0 };
      if (this.game && this.game.sound) {
        if (!noTinaTravel) {
          if (typeof this.game.sound.stopMenuMusic === 'function') this.game.sound.stopMenuMusic();
          if (typeof this.game.sound.startBiplaneAmbience === 'function') {
            this.game.sound.startBiplaneAmbience({ withDiscoveryTheme: true });
          }
        }
      }
      this.floaters.push({
        x: startNode.x,
        y: startNode.y - 42,
        text: f === 'argentina' ? '🏆 ¡ARGENTINA 100% COMPLETADA!' : '🏆 ¡ESPAÑA 100% COMPLETADA!',
        life: 2.8,
        max: 2.8,
        color: '#fde047'
      });
    }

    evalQuadBezier(a, b, c, t) {
      const u = 1 - t;
      return {
        x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
        y: u * u * a.y + 2 * u * t * c.y + t * t * b.y
      };
    }

    getWorldRoutePoint(progress, from = 'spain', to = 'argentina') {
      const nf = from === 'southamerica' ? 'argentina' : from;
      const nt = to === 'southamerica' ? 'argentina' : to;
      const a = WORLD_NODES[nf] || WORLD_NODES.spain;
      const b = WORLD_NODES[nt] || WORLD_NODES.argentina;
      const t = Math.max(0, Math.min(1, Number(progress) || 0));
      const edge = WORLD_EDGES.find((e) => (e.a === nf && e.b === nt) || (e.a === nt && e.b === nf));
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const maxArcHeight = edge ? edge.arcHeight : Math.max(24, Math.min(72, dist * 0.24));
      const baseX = a.x + (b.x - a.x) * t;
      const baseLineY = a.y + (b.y - a.y) * t;
      const arcOffset = Math.sin(t * Math.PI) * maxArcHeight;
      return {
        x: baseX,
        y: baseLineY - arcOffset
      };
    }

    motionFromSamplePoints(pt, a, b) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dir = dx >= 0 ? 1 : -1;
      // Pitch in avioneta's local forward frame (flipped horizontally when flying left)
      const localAngle = Math.atan2(dy, Math.abs(dx) || 1);
      const pitch = Math.max(-0.34, Math.min(0.34, localAngle * 0.72));
      return { pt, dir, pitch };
    }

    getWorldRouteMotion(progress, from = 'spain', to = 'argentina') {
      const p0 = Math.max(0, Math.min(1, progress));
      const p1 = Math.min(1, p0 + 0.02);
      const pPrev = Math.max(0, p0 - 0.02);
      const pt = this.getWorldRoutePoint(p0, from, to);
      const a = p0 === 0 ? pt : this.getWorldRoutePoint(pPrev, from, to);
      const b = p0 === 1 ? pt : this.getWorldRoutePoint(p1, from, to);
      return this.motionFromSamplePoints(pt, a, b);
    }

    getFlightMotion(flight) {
      if (!flight) return this.getWorldRouteMotion(0, 'spain', 'argentina');
      if (flight.startPt) {
        const dest = WORLD_NODES[flight.to] || WORLD_NODES.argentina;
        const p0 = Math.max(0, Math.min(1, flight.progress || 0));
        const arcH = Math.max(18, Math.min(56, Math.hypot(dest.x - flight.startPt.x, dest.y - flight.startPt.y) * 0.22));
        const samplePt = (tt) => ({
          x: flight.startPt.x + (dest.x - flight.startPt.x) * tt,
          y: flight.startPt.y + (dest.y - flight.startPt.y) * tt - Math.sin(tt * Math.PI) * arcH
        });
        const pPrev = Math.max(0, p0 - 0.02);
        const pNext = Math.min(1, p0 + 0.02);
        return this.motionFromSamplePoints(samplePt(p0), samplePt(pPrev), samplePt(pNext));
      }
      return this.getWorldRouteMotion(flight.progress, flight.from || 'spain', flight.to || 'argentina');
    }

    spawnLandingDust(x, y) {
      const dustColors = ['#fef3c7', '#e2e8f0', '#fde68a', '#cbd5e1'];
      for (let i = 0; i < 18; i++) {
        const ang = -Math.PI + (Math.PI * i) / 17;
        const spd = 28 + Math.random() * 68;
        this.fx.push({
          x: x + (Math.random() - 0.5) * 14,
          y: y + 4,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd * 0.45 - 12,
          life: 0.45 + Math.random() * 0.35,
          max: 0.8,
          size: 2.8 + Math.random() * 3.0,
          color: dustColors[i % dustColors.length]
        });
      }
    }

    updateWorldCam(dt) {
      let targetX = W / 2;
      let targetY = H / 2;
      let targetZoom = 1;

      if (this.worldAnim) {
        const wa = this.worldAnim;
        if (wa.phase === 0) {
          const sp = WORLD_NODES[wa.from] || WORLD_NODES.spain;
          const ease = Math.min(1, wa.t / 0.8);
          targetX = W / 2 + (sp.x - W / 2) * 0.65 * ease;
          targetY = H / 2 + (sp.y - H / 2) * 0.65 * ease;
          targetZoom = 1 + 0.28 * ease;
        } else if (wa.phase === 1) {
          const pt = this.getWorldRoutePoint(wa.progress, wa.from, wa.to);
          const focusMix = Math.sin(Math.PI * wa.progress);
          targetZoom = 1 + 0.52 * focusMix;
          targetX = W / 2 + (pt.x - W / 2) * (0.55 + 0.45 * focusMix);
          targetY = H / 2 + (pt.y - H / 2) * (0.55 + 0.45 * focusMix);
        }
      } else if (this.worldFlight) {
        const wf = this.worldFlight;
        const pt = this.getFlightMotion(wf).pt;
        const t = wf.progress || 0;
        const focusMix = Math.sin(Math.PI * t);
        targetZoom = 1 + 0.28 * focusMix;
        targetX = W / 2 + (pt.x - W / 2) * 0.65 * focusMix;
        targetY = H / 2 + (pt.y - H / 2) * 0.65 * focusMix;
      }

      const halfW = W / (2 * targetZoom);
      const halfH = H / (2 * targetZoom);
      targetX = Math.max(halfW, Math.min(W - halfW, targetX));
      targetY = Math.max(halfH, Math.min(H - halfH, targetY));

      const lerpK = 1 - Math.exp(-dt * 4.2);
      this.worldCam.x += (targetX - this.worldCam.x) * lerpK;
      this.worldCam.y += (targetY - this.worldCam.y) * lerpK;
      this.worldCam.zoom += (targetZoom - this.worldCam.zoom) * lerpK;
    }

    startWorldFlight(from, to) {
      const nf = from === 'southamerica' ? 'argentina' : (this.worldNode || 'spain');
      let nt = to === 'southamerica' ? 'argentina' : to;
      if (!this.worldFlight && nf && nt && nf !== nt && !areWorldNeighbors(nf, nt)) {
        nt = nextWorldHop(nf, nt) || nt;
      }
      const destNode = nt ? WORLD_NODES[nt] : null;
      if (!destNode) return;

      if (this.worldFlight) {
        const wf = this.worldFlight;
        if (wf.to === nt) return;
        // Solo permitir revertir al origen de la ruta actual para no atajar en diagonal sobre el océano
        if (!wf.startPt && wf.from === nt) {
          const prevTo = wf.to;
          wf.to = nt;
          wf.from = prevTo;
          wf.progress = Math.max(0, Math.min(1, 1 - wf.progress));
          this.worldNode = nt;
          this.tina.facing = destNode.x >= this.tina.x ? 'right' : 'left';
          if (this.game && this.game.sound && typeof this.game.sound.menuSelect === 'function') {
            this.game.sound.menuSelect();
          }
        }
        return;
      }

      if (!nf || nf === nt || !areWorldNeighbors(nf, nt)) return;
      const startNode = WORLD_NODES[nf] || WORLD_NODES.spain;
      const dist = Math.hypot(destNode.x - startNode.x, destNode.y - startNode.y);
      this.worldNode = nt;
      this.tina.facing = destNode.x >= startNode.x ? 'right' : 'left';
      this.worldFlight = {
        from: nf,
        to: nt,
        progress: 0,
        dur: Math.max(0.75, Math.min(2.4, dist / 115)),
        fxAcc: 0
      };
      if (this.game && this.game.sound) {
        if (typeof this.game.sound.menuSelect === 'function') this.game.sound.menuSelect();
        if (typeof this.game.sound.startBiplaneAmbience === 'function') {
          this.game.sound.startBiplaneAmbience({ withDiscoveryTheme: false });
        }
      }
    }

    enterWorldUnlockPhase() {
      const wa = this.worldAnim;
      if (!wa) return;
      wa.phase = 2;
      wa.t = 0;
      wa.progress = 1;
      const destKey = wa.to === 'southamerica' ? 'argentina' : wa.to;
      const dest = WORLD_NODES[destKey] || WORLD_NODES.argentina;
      if (wa.noTinaTravel) {
        const origin = WORLD_NODES[wa.from] || WORLD_NODES.spain;
        this.worldNode = wa.from;
        this.tina.x = origin.x;
        this.tina.y = origin.y;
        this.tina.moving = false;
      } else {
        this.worldNode = destKey;
        this.tina.x = dest.x;
        this.tina.y = dest.y;
        this.tina.moving = false;
      }
      this.unlockFx[`world:${destKey}`] = { t: 0 };
      if (this.game && this.game.sound) {
        if (typeof this.game.sound.stopBiplaneAmbience === 'function') this.game.sound.stopBiplaneAmbience();
        if (typeof this.game.sound.mapUnlock === 'function') this.game.sound.mapUnlock();
        this.syncMapMusic();
      }
      this.spawnLandingDust(dest.x, dest.y);
      const colors = ['#fde047', '#4ade80', '#38bdf8', '#f472b6', '#ffffff', '#fb923c'];
      for (let i = 0; i < 64; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 55 + Math.random() * 170;
        this.fx.push({
          x: dest.x,
          y: dest.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 36,
          life: 1.0 + Math.random() * 0.85,
          max: 1.85,
          size: 2.2 + Math.random() * 3.4,
          color: colors[i % colors.length]
        });
      }
      this.floaters.push({
        x: dest.x,
        y: dest.y - 44,
        text: destKey === 'chile' ? '🇨🇱 ¡CHILE DESBLOQUEADO!' : '🇦🇷 ¡ARGENTINA DESBLOQUEADA!',
        life: 3.2,
        max: 3.2,
        color: '#4ade80'
      });
    }

    updateWorldAnim(dt) {
      const wa = this.worldAnim;
      if (!wa) return;
      wa.t += dt;
      if (wa.phase === 0) {
        if (wa.t >= 0.45) {
          wa.phase = 1;
          wa.t = 0;
          if (this.game && this.game.sound && typeof this.game.sound.mapStep === 'function') {
            this.game.sound.mapStep(0);
          }
        }
      } else if (wa.phase === 1) {
        const dur = wa.noTinaTravel ? 2.2 : (wa.to === 'chile' ? 2.8 : 5.5);
        wa.progress = Math.min(1, wa.t / dur);
        const motion = this.getWorldRouteMotion(wa.progress, wa.from, wa.to);
        if (wa.noTinaTravel) {
          const origin = WORLD_NODES[wa.from] || WORLD_NODES.spain;
          this.tina.x = origin.x;
          this.tina.y = origin.y;
          this.tina.moving = false;
          wa.fxAcc += dt * 18;
          if (wa.fxAcc >= 1) {
            wa.fxAcc -= 1;
            this.fx.push({
              x: motion.pt.x + (Math.random() - 0.5) * 6,
              y: motion.pt.y + (Math.random() - 0.5) * 6,
              vx: (Math.random() - 0.5) * 18,
              vy: -10 - Math.random() * 14,
              life: 0.45,
              max: 0.45,
              size: 2.2 + Math.random() * 1.6,
              color: Math.random() < 0.5 ? '#fde047' : '#ffffff'
            });
          }
        } else {
          wa.fxAcc += dt * 16;
          if (wa.fxAcc >= 1) {
            wa.fxAcc -= 1;
            this.fx.push({
              x: motion.pt.x - motion.dir * 22 + (Math.random() - 0.5) * 6,
              y: motion.pt.y - 12 + (Math.random() - 0.5) * 6,
              vx: -motion.dir * (10 + Math.random() * 14),
              vy: (Math.random() - 0.5) * 8,
              life: 0.65,
              max: 0.65,
              size: 2.2 + Math.random() * 1.8,
              color: 'rgba(255, 255, 255, 0.85)'
            });
          }
          this.tina.x = motion.pt.x;
          this.tina.y = motion.pt.y;
          this.tina.facing = motion.dir >= 0 ? 'right' : 'left';
          this.tina.moving = false;
        }
        if (wa.progress >= 1) {
          this.enterWorldUnlockPhase();
        }
      } else if (wa.phase === 2) {
        this.tina.moving = false;
        const destKey = wa.to === 'southamerica' ? 'argentina' : wa.to;
        const dest = WORLD_NODES[destKey] || WORLD_NODES.argentina;
        if (wa.noTinaTravel) {
          const origin = WORLD_NODES[wa.from] || WORLD_NODES.spain;
          this.tina.x = origin.x;
          this.tina.y = origin.y;
        } else {
          this.moveTinaTo(dest.x, dest.y, dt);
        }
        const phase2Dur = wa.noTinaTravel ? 1.85 : 2.5;
        if (wa.t >= phase2Dur) {
          const finalNode = wa.noTinaTravel
            ? wa.from
            : ((wa.keepFocusOn && WORLD_NODES[wa.keepFocusOn]) ? wa.keepFocusOn : destKey);
          const focusPt = WORLD_NODES[finalNode] || WORLD_NODES.spain;
          this.worldAnim = null;
          this.pendingContinentUnlock = null;
          this.worldNode = finalNode;
          this.tina.x = focusPt.x;
          this.tina.y = focusPt.y;
          if (this.afterWorldUnlockReturn) {
            const ret = this.afterWorldUnlockReturn;
            this.afterWorldUnlockReturn = null;
            if (ret.bonusUnlockAnim) {
              this.pendingPostTransitionAnim = {
                scope: ret.level,
                from: ret.bonusUnlockAnim.from,
                to: ret.bonusUnlockAnim.to,
                stayOnNode: ret.stayOnCity
              };
            }
            this.startZoom('in', 'world', ret.level, ret.stayOnCity);
          } else {
            this.inputLockTimer = 0.28;
          }
        }
      }
      this.updateWorldCam(dt);
    }

    skipWorldAnim() {
      if (!this.worldAnim) return;
      const destKey = this.worldAnim.to === 'southamerica' ? 'argentina' : (this.worldAnim.to || 'argentina');
      if (this.worldAnim.phase < 2) {
        this.enterWorldUnlockPhase();
      } else {
        const keepFocus = this.worldAnim.noTinaTravel
          ? this.worldAnim.from
          : (this.worldAnim.keepFocusOn && WORLD_NODES[this.worldAnim.keepFocusOn]
              ? this.worldAnim.keepFocusOn
              : destKey);
        const focusPt = WORLD_NODES[keepFocus] || WORLD_NODES.spain;
        this.worldAnim = null;
        this.pendingContinentUnlock = null;
        this.worldNode = keepFocus;
        this.tina.x = focusPt.x;
        this.tina.y = focusPt.y;
        if (this.afterWorldUnlockReturn) {
          const ret = this.afterWorldUnlockReturn;
          this.afterWorldUnlockReturn = null;
          if (ret.bonusUnlockAnim) {
            this.pendingPostTransitionAnim = {
              scope: ret.level,
              from: ret.bonusUnlockAnim.from,
              to: ret.bonusUnlockAnim.to,
              stayOnNode: ret.stayOnCity
            };
          }
          this.startZoom('in', 'world', ret.level, ret.stayOnCity);
        } else {
          this.inputLockTimer = 0.28;
        }
      }
    }

    extractNameText(rawName, fallback = '') {
      if (typeof rawName === 'string') return rawName;
      if (rawName && typeof rawName === 'object') {
        const picked = rawName.es || rawName.ca || rawName.en || rawName.label;
        if (picked !== undefined && picked !== null) return String(picked);
      }
      if (rawName === undefined || rawName === null || rawName === '') {
        return fallback === undefined || fallback === null ? '' : String(fallback);
      }
      return String(rawName);
    }

    cityDef(city) {
      if (city === 'secret_spain') {
        return {
          name: SPAIN_SECRET_NODE.title,
          shortLabel: SPAIN_SECRET_NODE.label,
          playable: true,
          isSecret: true,
          country: 'spain',
          anchor: 'palma'
        };
      }
      if (city === 'secret_argentina') {
        return {
          name: SA_SECRET_NODE.title,
          shortLabel: SA_SECRET_NODE.label,
          playable: true,
          isSecret: true,
          country: 'argentina',
          anchor: 'rosario'
        };
      }
      if (city === 'secret_chile') {
        return {
          name: CHILE_SECRET_NODE.title,
          shortLabel: CHILE_SECRET_NODE.label,
          playable: true,
          isSecret: true,
          country: 'chile',
          anchor: 'chile_santiago'
        };
      }
      return (global.CITY_DEFS || {})[city] || { name: String(city || ''), playable: false };
    }

    findEdgeIndex(from, to, edges = this.edges) {
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        if ((e.a === from && e.b === to) || (e.a === to && e.b === from)) return i;
      }
      return -1;
    }

    edgesOf(node, edges = this.edges) {
      const list = [];
      for (let i = 0; i < edges.length; i++) {
        if (edges[i].a === node) list.push({ idx: i, forward: true });
        else if (edges[i].b === node) list.push({ idx: i, forward: false });
      }
      return list;
    }

    canTravel(edge) {
      return this.displayUnlocked(edge.a) && this.displayUnlocked(edge.b);
    }

    canTravelZone(edge, city = this.activeCity) {
      return this.displayZoneUnlocked(city, edge.a) && this.displayZoneUnlocked(city, edge.b);
    }

    cursorPos(countryLevel = this.level) {
      const meta = this.getCountryMeta(countryLevel);
      const c = this[meta.cursorKey];
      if (c.kind === 'node') return meta.nodes[c.node] || meta.nodes[meta.defaultCity];
      return pointAt(meta.edges[c.edge], c.s);
    }

    zoneCursorPos(city = this.activeCity) {
      const c = this.zoneCursor;
      const sub = CITY_SUBMAPS[city] || CITY_SUBMAPS.barcelona;
      const edges = this.cityEdges[city] || [];
      if (c.kind === 'node') return sub.nodes[c.node] || sub.nodes[1];
      return pointAt(edges[c.edge], c.s);
    }

    checkPendingCityPathAnim(cityKey = this.activeCity) {
      if (!cityKey || !this.cityEdges[cityKey]) return false;
      for (let z = 2; z <= 4; z++) {
        if (WorldProgress.isZoneUnlocked(cityKey, z) && !WorldProgress.isZonePathAnimated(cityKey, z)) {
          this.justUnlockedZoneIndex = z;
          this.startUnlockAnim(z - 1, z, 'city', cityKey, { walkToTarget: true });
          return true;
        }
      }
      return false;
    }

    // ----------------------------------------------------------------------
    // Animación de camino de puntitos + efecto Unlock (España, Sudamérica o Ciudad)
    // ----------------------------------------------------------------------
    startUnlockAnim(from, to, scope = 'spain', city = null, animOpts = {}) {
      const isCity = scope === 'city' && city && this.cityEdges[city];
      const countryScope = scope === 'chile' ? 'chile' : (scope === 'southamerica' ? 'southamerica' : 'spain');
      const meta = !isCity ? this.getCountryMeta(countryScope) : null;
      const edges = isCity ? this.cityEdges[city] : meta.edges;
      const idx = this.findEdgeIndex(from, to, edges);
      if (idx < 0) return;
      const edge = edges[idx];
      const n = edge.points.length;
      const forward = edge.a === from;
      const order = [];
      for (let i = 0; i < n; i++) order.push(forward ? i : n - 1 - i);
      const rank = new Array(n);
      order.forEach((pointIndex, r) => {
        rank[pointIndex] = r;
      });

      const cityDotCount = Math.max(1, n - 2);
      const cityDotsPerSec = Math.max(8, cityDotCount / 1.2);
      const walkToTarget = !animOpts || animOpts.walkToTarget !== false;
      const stayOnNode = animOpts && animOpts.stayOnNode ? animOpts.stayOnNode : null;
      this.pendingCityUnlock = isCity ? null : { from, to, scope: countryScope };
      this.autoWalkLocked = false;

      this.anim = {
        scope: isCity ? 'city' : countryScope,
        city: isCity ? city : null,
        from,
        to,
        edgeIdx: idx,
        forward,
        walkToTarget,
        stayOnNode,
        phase: 0, // Muestra brevemente el nodo nuevo cerrado sin ruta (~0.25s) y luego traza en ~1.2s
        pauseDuration: 0.25,
        t: 0,
        dotsShown: 0,
        dotAcc: 0,
        dotsPerSecond: cityDotsPerSec,
        order,
        rank,
        walkS: forward ? 0 : n - 1,
        walkDir: forward ? 1 : -1,
        stepAcc: 0
      };
      if (isCity) {
        this.justUnlockedZoneIndex = to;
        this.zoneUnlockAnim = this.anim;
        this.zoneTinaWalk = null;
      }
      if (isCity) {
        this.zoneCursor = { kind: 'node', node: from, edge: idx, s: 0 };
        const fromPos = (CITY_SUBMAPS[city] && CITY_SUBMAPS[city].nodes[from]) || null;
        if (fromPos) {
          this.tina.x = fromPos.x;
          this.tina.y = fromPos.y;
        }
      } else if (stayOnNode && meta.nodes[stayOnNode]) {
        this[meta.cursorKey] = { kind: 'node', node: stayOnNode, edge: 0, s: 0 };
        this.tina.x = meta.nodes[stayOnNode].x;
        this.tina.y = meta.nodes[stayOnNode].y;
      } else {
        this[meta.cursorKey] = { kind: 'node', node: from, edge: idx, s: 0 };
        const fromPos = meta.nodes[from] || null;
        if (fromPos) {
          this.tina.x = fromPos.x;
          this.tina.y = fromPos.y;
        }
      }
      this.tina.moving = false;
      this.tina.inWater = false;
      this.tina.hopT = 0;
    }

    enterUnlockPhase() {
      const a = this.anim;
      if (!a) return;
      a.phase = 2;
      a.t = 0;
      a.dotsShown = a.order.length;
      const isCity = a.scope === 'city';
      const meta = !isCity ? this.getCountryMeta(a.scope) : null;
      const fxKey = isCity ? `zone:${a.city}:${a.to}` : a.to;
      this.unlockFx[fxKey] = { t: 0 };
      if (isCity) {
        this.justUnlockedZoneIndex = null;
        this.zoneCursor = { kind: 'node', node: a.from, edge: a.edgeIdx, s: 0 };
        if (WorldProgress.markZonePathAnimated) {
          WorldProgress.markZonePathAnimated(a.city, a.to);
        }
      } else if (a.stayOnNode && meta.nodes[a.stayOnNode]) {
        this[meta.cursorKey] = { kind: 'node', node: a.stayOnNode, edge: 0, s: 0 };
      } else {
        this[meta.cursorKey] = { kind: 'node', node: a.from, edge: a.edgeIdx, s: 0 };
      }
      this.game.sound.mapUnlock();
      const p = isCity
        ? ((CITY_SUBMAPS[a.city] && CITY_SUBMAPS[a.city].nodes[a.to]) || { x: W / 2, y: H / 2 })
        : meta.nodes[a.to];
      const colors = ['#fde047', '#f472b6', '#38bdf8', '#4ade80', '#ffffff', '#fb923c'];
      for (let i = 0; i < 46; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 50 + Math.random() * 150;
        this.fx.push({
          x: p.x,
          y: p.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 40,
          life: 0.9 + Math.random() * 0.7,
          max: 1.6,
          size: 2 + Math.random() * 3.2,
          color: colors[i % colors.length]
        });
      }
      const unlockedCityName = this.extractNameText(this.cityDef(a.to)?.name, 'NUEVA ZONA').toUpperCase();
      const labelText =
        a.to === 'secret_spain' || a.to === 'secret_argentina' || a.to === 'secret_chile'
          ? '✨ ¡BONUS FRENÉTICO DESBLOQUEADO!'
          : isCity
          ? `🔓 ¡ZONA ${a.to} DESBLOQUEADA!`
          : a.to === 'chile'
          ? '🔓 ¡CHILE DESBLOQUEADO!'
          : `🔓 ¡${unlockedCityName} DESBLOQUEADA!`;
      this.floaters.push({
        x: p.x,
        y: p.y - 44,
        text: labelText,
        life: 2.6,
        max: 2.6,
        color: '#fde047'
      });
    }

    updateAnim(dt) {
      const a = this.anim;
      const isCity = a.scope === 'city';
      const meta = !isCity ? this.getCountryMeta(a.scope) : null;
      const edges = isCity ? (this.cityEdges[a.city] || this.edges) : meta.edges;
      const getNodePos = (nodeKey) => {
        if (isCity) {
          return (CITY_SUBMAPS[a.city] && CITY_SUBMAPS[a.city].nodes[nodeKey]) || { x: W / 2, y: H / 2 };
        }
        return meta.nodes[nodeKey] || { x: W / 2, y: H / 2 };
      };
      a.t += dt;

      if (a.phase === 0) {
        const holdPos = getNodePos(a.stayOnNode || a.from);
        this.tina.x = holdPos.x;
        this.tina.y = holdPos.y;
        this.tina.moving = false;
        const wait = a.pauseDuration !== undefined ? a.pauseDuration : 0.25;
        if (a.t >= wait) {
          a.phase = 1;
          a.t = 0;
          if (this.game && this.game.sound && typeof this.game.sound.mapStep === 'function') {
            this.game.sound.mapStep(0);
          }
        }
        this.updateTinaSurface(dt, false);
      } else if (a.phase === 1) {
        const rate = a.dotsPerSecond || DOTS_PER_SECOND;
        a.dotAcc += dt * rate;
        const n = a.order.length;
        while (a.dotAcc >= 1 && a.dotsShown < n - 1) {
          a.dotAcc -= 1;
          a.dotsShown++;
          if (isCity) {
            if (typeof this.game.sound.mapPathTick === 'function') {
              this.game.sound.mapPathTick(a.dotsShown, n);
            } else {
              this.game.sound.mapStep(a.dotsShown);
            }
          } else if (a.dotsShown % 2 === 0) {
            this.game.sound.mapStep(Math.floor(a.dotsShown / 2));
          }
        }
        if (a.stayOnNode) {
          const stayPos = getNodePos(a.stayOnNode);
          const destPos = getNodePos(a.to);
          this.tina.x = stayPos.x;
          this.tina.y = stayPos.y;
          this.tina.facing = destPos.x >= stayPos.x ? 'right' : 'left';
          this.tina.moving = false;
          this.updateTinaSurface(dt, false);
        } else {
          const fromPos = getNodePos(a.from);
          const destPos = getNodePos(a.to);
          this.tina.x = fromPos.x;
          this.tina.y = fromPos.y;
          this.tina.facing = destPos.x >= fromPos.x ? 'right' : 'left';
          this.tina.moving = false;
          this.updateTinaSurface(dt, false);
        }
        if (a.dotsShown >= n - 1) {
          this.updateTinaSurface(dt, false);
          this.enterUnlockPhase();
        }
      } else if (a.phase === 2) {
        const holdPos = getNodePos(a.stayOnNode || a.from);
        this.tina.x = holdPos.x;
        this.tina.y = holdPos.y;
        this.tina.moving = false;
        this.updateTinaSurface(dt, false);
        const phase2Dur = a.walkToTarget ? 0.72 : 1.15;
        if (a.t >= phase2Dur) {
          const edge = edges[a.edgeIdx];
          const n = edge.points.length;
          if (a.walkToTarget === true) {
            a.phase = 3;
            a.t = 0;
            a.walkS = a.forward ? 0 : n - 1;
            a.walkDir = a.forward ? 1 : -1;
            a.stepAcc = 0;
            this.autoWalkLocked = true;
            if (isCity) {
              this.zoneTinaWalk = { from: a.from, to: a.to, active: true };
            }
          } else {
            const finalNode = a.stayOnNode || a.from;
            const finalPos = getNodePos(finalNode);
            const finishedScope = a.scope;
            this.anim = null;
            this.zoneUnlockAnim = null;
            this.zoneTinaWalk = null;
            this.pendingCityUnlock = null;
            this.autoWalkLocked = false;
            this.inputLockTimer = 0.28;
            if (isCity) {
              this.zoneCursor = { kind: 'node', node: finalNode, edge: 0, s: 0 };
            } else {
              this[meta.cursorKey] = { kind: 'node', node: finalNode, edge: 0, s: 0 };
            }
            this.tina.x = finalPos.x;
            this.tina.y = finalPos.y;
            if (finishedScope === 'spain' && this.afterAnimWorldUnlock) {
              const nextWorld = this.afterAnimWorldUnlock;
              this.afterAnimWorldUnlock = null;
              this.level = 'world';
              this.worldNode = nextWorld.from === 'southamerica' ? 'argentina' : (nextWorld.from || 'spain');
              const focusOrigin = WORLD_NODES[this.worldNode] || WORLD_NODES.spain;
              this.tina.x = focusOrigin.x;
              this.tina.y = focusOrigin.y;
              this.syncMapMusic();
              this.startWorldUnlockAnim(nextWorld.from, nextWorld.to, nextWorld);
            }
          }
        }
      } else if (a.phase === 3) {
        const edge = edges[a.edgeIdx];
        const n = edge.points.length;
        const prevWalkS = a.walkS;
        a.walkS += a.walkDir * (WALK_SPEED / edge.step) * dt;
        const arrived =
          (a.walkDir > 0 && a.walkS >= n - 1) ||
          (a.walkDir < 0 && a.walkS <= 0);
        if (arrived) {
          const destPos = getNodePos(a.to);
          this.tina.x = destPos.x;
          this.tina.y = destPos.y;
          this.tina.moving = false;
          this.updateTinaSurface(dt, false);
          const finishedScope = a.scope;
          if (isCity) {
            this.zoneCursor = { kind: 'node', node: a.to, edge: 0, s: 0 };
          } else {
            this[meta.cursorKey] = { kind: 'node', node: a.to, edge: 0, s: 0 };
          }
          this.anim = null;
          this.zoneUnlockAnim = null;
          this.zoneTinaWalk = null;
          this.pendingCityUnlock = null;
          this.justUnlockedZoneIndex = null;
          this.autoWalkLocked = false;
          this.inputLockTimer = 0.28;
          if (finishedScope === 'spain' && this.afterAnimWorldUnlock) {
            const nextWorld = this.afterAnimWorldUnlock;
            this.afterAnimWorldUnlock = null;
            this.level = 'world';
            this.worldNode = nextWorld.from === 'southamerica' ? 'argentina' : (nextWorld.from || 'spain');
            const focusOrigin = WORLD_NODES[this.worldNode] || WORLD_NODES.spain;
            this.tina.x = focusOrigin.x;
            this.tina.y = focusOrigin.y;
            this.syncMapMusic();
            this.startWorldUnlockAnim(nextWorld.from, nextWorld.to, nextWorld);
          }
        } else {
          const pt = pointAt(edge, a.walkS);
          if (Math.abs(pt.x - this.tina.x) > 0.05) {
            this.tina.facing = pt.x >= this.tina.x ? 'right' : 'left';
          }
          this.tina.x = pt.x;
          this.tina.y = pt.y;
          this.tina.moving = true;
          this.updateTinaSurface(dt, !!pt.inWater);
          if (Math.floor(a.walkS / 3) !== Math.floor(prevWalkS / 3)) {
            if (this.game && this.game.sound && typeof this.game.sound.mapStep === 'function') {
              this.game.sound.mapStep(Math.floor(a.walkS / 3));
            }
          }
        }
      }
    }

    skipAnim() {
      if (!this.anim) return;
      if (this.anim.phase < 2) {
        this.tina.inWater = false;
        this.tina.hopT = 0;
        this.enterUnlockPhase();
      } else {
        const isCity = this.anim.scope === 'city';
        const finishedScope = this.anim.scope;
        const meta = !isCity ? this.getCountryMeta(this.anim.scope) : null;
        const stayNode = this.anim.walkToTarget ? this.anim.to : (this.anim.stayOnNode || this.anim.from);
        if (isCity && WorldProgress.markZonePathAnimated) {
          WorldProgress.markZonePathAnimated(this.anim.city, this.anim.to);
        }
        this.anim = null;
        this.zoneUnlockAnim = null;
        this.zoneTinaWalk = null;
        this.justUnlockedZoneIndex = null;
        this.pendingCityUnlock = null;
        this.autoWalkLocked = false;
        this.inputLockTimer = 0.28;
        if (isCity) {
          this.zoneCursor = { kind: 'node', node: stayNode, edge: 0, s: 0 };
          const pos = this.zoneCursorPos(this.activeCity);
          this.tina.x = pos.x;
          this.tina.y = pos.y;
        } else {
          this[meta.cursorKey] = { kind: 'node', node: stayNode, edge: 0, s: 0 };
          const pos = this.cursorPos(finishedScope);
          this.tina.x = pos.x;
          this.tina.y = pos.y;
        }
        this.tina.moving = false;
        this.tina.inWater = false;
        this.tina.hopT = 0;
        if (finishedScope === 'spain' && this.afterAnimWorldUnlock) {
          const nextWorld = this.afterAnimWorldUnlock;
          this.afterAnimWorldUnlock = null;
          this.level = 'world';
          this.worldNode = nextWorld.from === 'southamerica' ? 'argentina' : (nextWorld.from || 'spain');
          const focusOrigin = WORLD_NODES[this.worldNode] || WORLD_NODES.spain;
          this.tina.x = focusOrigin.x;
          this.tina.y = focusOrigin.y;
          this.syncMapMusic();
          this.startWorldUnlockAnim(nextWorld.from, nextWorld.to, nextWorld);
        }
      }
    }

    moveTinaTo(x, y, dt) {
      const dx = x - this.tina.x;
      if (Math.abs(dx) > 0.4) this.tina.facing = dx >= 0 ? 'right' : 'left';
      const k = 1 - Math.exp(-dt * 12);
      this.tina.x += dx * k;
      this.tina.y += (y - this.tina.y) * k;
    }

    spawnWaterSplash(x, y, count = 14) {
      const palette = ['#ffffff', '#e0f2fe', '#7dd3fc', '#38bdf8'];
      this.fx.push({
        kind: 'ring',
        x,
        y,
        vx: 0,
        vy: 0,
        gravity: 0,
        life: 0.42,
        max: 0.42,
        size: 5,
        maxRadius: 20,
        color: '#e0f2fe'
      });
      for (let i = 0; i < count; i++) {
        const ang = -Math.PI * 0.12 - Math.random() * Math.PI * 0.76;
        const spd = 45 + Math.random() * 85;
        this.fx.push({
          x,
          y,
          vx: Math.cos(ang) * spd + (Math.random() - 0.5) * 28,
          vy: Math.sin(ang) * spd - 12,
          gravity: 270,
          life: 0.34 + Math.random() * 0.24,
          max: 0.58,
          size: 1.8 + Math.random() * 2.2,
          color: palette[i % palette.length]
        });
      }
    }

    supportsWaterSurface() {
      return (
        !this.transition &&
        (this.level === 'spain' ||
          this.level === 'southamerica' ||
          this.level === 'chile' ||
          (this.level === 'city' && (this.activeCity === 'canarias' || this.activeCity === 'chile_vina' || this.activeCity === 'chile_pascua')))
      );
    }

    updateTinaSurface(dt, inWater) {
      const targetWater = this.supportsWaterSurface() && !!inWater;
      if (targetWater !== this.tina.inWater) {
        this.tina.inWater = targetWater;
        this.tina.hopT = 0.001;
        this.tina.hopDur = targetWater ? 0.34 : 0.3;
        this.tina.hopHeight = targetWater ? 16 : 14;
        this.tina.wakeTimer = 0;
        this.spawnWaterSplash(this.tina.x, this.tina.y + 4, targetWater ? 14 : 9);
        if (this.game && this.game.sound && typeof this.game.sound.mapStep === 'function') {
          this.game.sound.mapStep(targetWater ? 6 : 2);
        }
      }

      if (this.tina.hopT > 0) {
        this.tina.hopT += dt;
        if (this.tina.hopT >= this.tina.hopDur) {
          this.tina.hopT = 0;
          if (this.tina.inWater) {
            this.spawnWaterSplash(this.tina.x, this.tina.y + 5, 16);
          }
        }
      }

      if (this.tina.inWater && this.tina.moving) {
        this.tina.wakeTimer += dt;
        if (this.tina.wakeTimer >= 0.11) {
          this.tina.wakeTimer = 0;
          const backSign = this.tina.facing === 'right' ? -1 : 1;
          for (let i = 0; i < 2; i++) {
            this.fx.push({
              x: this.tina.x + backSign * (8 + Math.random() * 6),
              y: this.tina.y + 4 + (Math.random() - 0.5) * 4,
              vx: backSign * (14 + Math.random() * 14),
              vy: (Math.random() - 0.5) * 14,
              gravity: 8,
              life: 0.34,
              max: 0.34,
              size: 1.6 + Math.random() * 1.4,
              color: i === 0 ? '#e0f2fe' : '#7dd3fc'
            });
          }
        }
      } else {
        this.tina.wakeTimer = 0;
      }
    }

    // ----------------------------------------------------------------------
    // Entradas
    // ----------------------------------------------------------------------
    confirm() {
      if (this.isInputLocked()) return;
      if (this.museumOpen) {
        if (this.museumViewerRelic) {
          this.museumAutoSpin = !this.museumAutoSpin;
          if (this.game && this.game.sound) this.game.sound.menuSelect();
        } else {
          const rKey = RELIC_CITY_KEYS[this.museumCursorIdx];
          if (rKey && WorldProgress.hasRelic(rKey)) {
            this.openRelicViewer(rKey);
          } else if (this.game && this.game.sound) {
            this.game.sound.mapDenied();
          }
        }
        return;
      }

      if (this.level === 'world') {
        if (this.worldFlight) {
          const destNode = WORLD_NODES[this.worldNode] || WORLD_NODES.spain;
          this.worldFlight = null;
          this.tina.x = destNode.x;
          this.tina.y = destNode.y;
          if (this.game && this.game.sound && typeof this.game.sound.stopBiplaneAmbience === 'function') {
            this.game.sound.stopBiplaneAmbience();
          }
        }
        if (this.worldNode === 'spain') {
          this.startZoom('in', 'world', 'spain');
        } else if (this.worldNode === 'chile') {
          if (isCountryTempLocked('chile')) {
            this.denyNode('world:chile', WORLD_NODES.chile, '🔒 Chile · Próximamente');
          } else if (WorldProgress.isContinentUnlocked('chile')) {
            WorldProgress.unlock('chile_santiago');
            this.startZoom('in', 'world', 'chile');
          } else {
            this.denyNode('world:chile', WORLD_NODES.chile, '🔒 Completa Ushuaia en Argentina');
          }
        } else if (this.worldNode === 'venezuela') {
          this.denyNode('world:venezuela', WORLD_NODES.venezuela, '🔒 ?????');
        } else if (WorldProgress.isContinentUnlocked('argentina')) {
          WorldProgress.unlock('buenosaires');
          this.startZoom('in', 'world', 'southamerica');
        } else {
          this.denyNode('world:argentina', WORLD_NODES.argentina, '🔒 Completa las 4 ciudades de España');
        }
        return;
      }

      if (this.level === 'city') {
        const sub = CITY_SUBMAPS[this.activeCity] || CITY_SUBMAPS.barcelona;
        const zoneNum = this.getEffectiveNode(
          this.zoneCursor,
          this.cityEdges[this.activeCity] || [],
          sub.nodes,
          (z) => this.displayZoneUnlocked(this.activeCity, z)
        );
        if (zoneNum === null || zoneNum === undefined) return;
        this.zoneCursor = { kind: 'node', node: zoneNum, edge: 0, s: 0 };
        const node = sub.nodes[zoneNum];
        if (!WorldProgress.isZoneUnlocked(this.activeCity, zoneNum)) {
          this.denyNode(`zone:${this.activeCity}:${zoneNum}`, node, '🔒 Zona bloqueada: completá la anterior');
        } else {
          this.tina.x = node.x;
          this.tina.y = node.y;
          WorldProgress.setLastPlayedLocation(this.activeCity, zoneNum);
          this.game.enterZone(this.activeCity, zoneNum - 1);
        }
        return;
      }

      const meta = this.getCountryMeta(this.level);
      if (this.selectedLockedNode && (meta.nodes[this.selectedLockedNode] || (this.level === 'spain' && EUROPE_FUTURE_NODES[this.selectedLockedNode]))) {
        const lKey = this.selectedLockedNode;
        const lDef = this.cityDef(lKey);
        const lNode = meta.nodes[lKey] || EUROPE_FUTURE_NODES[lKey];
        this.denyNode(
          lKey,
          lNode,
          lDef.isSecret
            ? this.getSecretLockedHint(lKey)
            : (!lDef.playable ? '🔒 Próximamente - En desarrollo' : '🔒 Bloqueada: completá la ciudad anterior')
        );
        return;
      }
      const city = this.getEffectiveNode(
        this[meta.cursorKey],
        meta.edges,
        meta.nodes,
        (cKey) => this.displayUnlocked(cKey)
      );
      if (!city) return;
      this[meta.cursorKey] = { kind: 'node', node: city, edge: 0, s: 0 };
      const def = this.cityDef(city);
      const node = meta.nodes[city];
      this.tina.x = node.x;
      this.tina.y = node.y;
      if (def.isSecret) {
        if (!WorldProgress.isSecretUnlocked(city)) {
          this.denyNode(city, node, this.getSecretLockedHint(city));
        } else if (WorldProgress.isSecretCompleted(city)) {
          this.denyNode(city, node, '🏅 Bonus Frenético COMPLETADO · Sellado en esta partida');
        } else if (this.game && typeof this.game.enterSecretLevel === 'function') {
          this.game.enterSecretLevel(city);
        }
      } else if (!def.playable) {
        this.denyNode(city, node, '🔒 Próximamente - En desarrollo');
      } else if (!WorldProgress.isUnlocked(city)) {
        this.denyNode(city, node, city === 'chile' ? '🔒 Bloqueada: completá Ushuaia' : '🔒 Bloqueada: completá la ciudad anterior');
      } else if (def.isCountry && city === 'chile') {
        this.startZoom('in', 'southamerica', 'chile', 'chile');
      } else {
        this.startZoom('in', meta.level, 'city', city);
      }
    }

    openExitConfirm() {
      if (this.transition || this.worldAnim) return false;
      this.exitConfirmOpen = true;
      this.exitConfirmCursor = 0; // Opción 'No' seleccionada por defecto
      if (this.game && this.game.sound) this.game.sound.menuSelect();
      return true;
    }

    cancelExitConfirm() {
      if (!this.exitConfirmOpen) return false;
      this.exitConfirmOpen = false;
      this.exitConfirmCursor = 0;
      if (this.game && this.game.sound) this.game.sound.menuSelect();
      return true;
    }

    moveExitConfirmCursor() {
      if (!this.exitConfirmOpen) return false;
      this.exitConfirmCursor = this.exitConfirmCursor === 0 ? 1 : 0;
      if (this.game && this.game.sound) this.game.sound.menuSelect();
      return true;
    }

    confirmExitToMenu() {
      this.exitConfirmOpen = false;
      this.exitConfirmCursor = 0;
      this.worldFlight = null;
      if (this.game && this.game.sound && typeof this.game.sound.stopBiplaneAmbience === 'function') {
        this.game.sound.stopBiplaneAmbience();
      }
      this.game.exitMapToMenu();
    }

    back(opts = null) {
      if (this.isInputLocked() || this.resetConfirmOpen || this.exitConfirmOpen) return;
      if (this.museumOpen) {
        if (this.museumViewerRelic) {
          this.closeRelicViewer();
        } else {
          this.closeRelicMuseum();
        }
        return;
      }
      this.hoverPreviewNode = null;
      this.selectedLockedNode = null;
      if (this.level === 'city') {
        this.zoneAutoTarget = null;
        if (isChileCityTag(this.activeCity)) {
          this.startZoom('out', 'city', 'chile', this.activeCity);
        } else if (isSouthAmericaCityTag(this.activeCity)) {
          this.startZoom('out', 'city', 'southamerica', this.activeCity);
        } else {
          this.startZoom('out', 'city', 'spain', this.activeCity);
        }
      } else if (this.level === 'chile' || this.level === 'spain' || this.level === 'southamerica') {
        this.autoTarget = null;
        this.saAutoTarget = null;
        this.chileAutoTarget = null;
        const focusWorld =
          this.level === 'chile' ? 'chile' : (this.level === 'southamerica' ? 'argentina' : 'spain');
        this.startZoom('out', this.level, 'world', focusWorld);
      } else {
        const allowExitToMenu = !opts || opts.allowExitToMenu !== false;
        if (!allowExitToMenu) return;
        this.openExitConfirm();
      }
    }

    denyNode(key, node, text) {
      this.shake = { key, t: 0.45 };
      this.game.sound.mapDenied();
      this.floaters.push({
        x: node.x,
        y: node.y - 40,
        text,
        life: 1.7,
        max: 1.7,
        color: '#fca5a5'
      });
    }

    getDesiredMenuMusicMode() {
      const targetLevel = this.transition ? this.transition.toLevel : this.level;
      const targetCity = this.transition ? (this.transition.focusCity || this.activeCity) : this.activeCity;
      if (targetLevel === 'spain') return 'anthem_spain';
      if (targetLevel === 'chile') return 'anthem_chile';
      if (targetLevel === 'southamerica') return 'anthem_argentina';
      if (targetLevel === 'city') {
        if (isChileCityTag(targetCity)) return 'anthem_chile';
        return isSouthAmericaCityTag(targetCity) ? 'anthem_argentina' : 'anthem_spain';
      }
      return 'world_map';
    }

    syncMapMusic() {
      if (this.worldAnim) return;
      if (this.game && this.game.sound && typeof this.game.sound.playMenuMusic === 'function') {
        this.game.sound.playMenuMusic(this.getDesiredMenuMusicMode());
      }
    }

    startZoom(kind, fromLevel = null, toLevel = null, focusCity = null) {
      const fromL = fromLevel || this.level;
      const toL = toLevel || (kind === 'in'
        ? (fromL === 'world' ? 'spain' : 'city')
        : (fromL === 'city' ? 'spain' : 'world'));
      if (toL === 'city' && focusCity && CITY_SUBMAPS[focusCity]) {
        this.activeCity = focusCity;
        this.syncZoneCursor(focusCity);
      }
      this.transition = { kind, fromLevel: fromL, toLevel: toL, focusCity: focusCity || this.activeCity, t: 0 };
      this.game.sound.mapZoom(kind === 'in');
      this.syncMapMusic();
    }

    openResetConfirm() {
      this.resetConfirmOpen = true;
      this.resetConfirmCursor = 1;
      this.game.sound.menuSelect();
    }

    cancelResetActiveSlot() {
      this.resetConfirmOpen = false;
      this.game.sound.menuSelect();
    }

    confirmResetActiveSlot() {
      this.resetConfirmOpen = false;
      WorldProgress.reset();
      if (this.game) {
        this.game.score = 0;
        this.game.totalCoins = 0;
        this.game.runCoins = 0;
        this.game.lives = 3;
        this.game.carriedPowerUp = null;
        this.game.reservePowerUp = null;
        this.game.survivalRiskMode = false;
        this.game.postGameOverFallback = false;
        this.game.highScore = 0;
        this.game.cityKey = 'barcelona';
      }
      this.anim = null;
      this.autoTarget = null;
      this.saAutoTarget = null;
      this.zoneAutoTarget = null;
      this.hoverPreviewNode = null;
      this.selectedLockedNode = null;
      this.worldNode = 'spain';
      this.cursor = { kind: 'node', node: 'barcelona', edge: 0, s: 0 };
      this.saCursor = { kind: 'node', node: 'buenosaires', edge: 0, s: 0 };
      this.activeCity = 'barcelona';
      this.syncZoneCursor('barcelona', 1);
      if (this.level === 'southamerica') {
        this.level = 'spain';
      }
      if (this.level === 'city') {
        const z1 = CITY_SUBMAPS.barcelona.nodes[1];
        this.tina.x = z1.x;
        this.tina.y = z1.y;
        this.floaters.push({
          x: z1.x,
          y: z1.y - 44,
          text: '🗑 Progreso del Slot reiniciado',
          life: 2.2,
          max: 2.2,
          color: '#fde047'
        });
      } else if (this.level === 'spain') {
        const bcn = SPAIN_NODES.barcelona;
        this.tina.x = bcn.x;
        this.tina.y = bcn.y;
        this.floaters.push({
          x: bcn.x,
          y: bcn.y - 44,
          text: '🗑 Progreso del Slot reiniciado',
          life: 2.2,
          max: 2.2,
          color: '#fde047'
        });
      } else {
        this.worldNode = 'spain';
        this.tina.x = WORLD_NODES.spain.x;
        this.tina.y = WORLD_NODES.spain.y;
        this.floaters.push({
          x: WORLD_NODES.spain.x,
          y: WORLD_NODES.spain.y - 44,
          text: '🗑 Progreso del Slot reiniciado',
          life: 2.2,
          max: 2.2,
          color: '#fde047'
        });
      }
      if (this.game && this.game.sound) {
        this.game.sound.menuSelect();
        if (typeof this.game.sound.playMenuConfirmChord === 'function') {
          this.game.sound.playMenuConfirmChord(false);
        }
      }
    }

    handlePointer(cx, cy) {
      if (this.isInputLocked()) return;

      // Modal de Museo / Colección de Reliquias y Visor 3D 360°
      if (this.museumOpen) {
        this.handleMuseumPointerDown(cx, cy);
        return;
      }

      // Modal de confirmación de salida al menú principal desde Vista Mundi
      if (this.exitConfirmOpen) {
        if (cx >= 285 && cx <= 465 && cy >= 294 && cy <= 344) {
          this.cancelExitConfirm();
          return;
        }
        if (cx >= 495 && cx <= 675 && cy >= 294 && cy <= 344) {
          this.confirmExitToMenu();
          return;
        }
        if (cx < 230 || cx > 730 || cy < 174 || cy > 380) {
          this.cancelExitConfirm();
        }
        return;
      }

      // Modal de confirmación de reinicio de progreso del slot activo
      if (this.resetConfirmOpen) {
        if (cx >= 265 && cx <= 462 && cy >= 292 && cy <= 340) {
          this.confirmResetActiveSlot();
          return;
        }
        if (cx >= 498 && cx <= 695 && cy >= 292 && cy <= 340) {
          this.cancelResetActiveSlot();
          return;
        }
        if (cx < 225 || cx > 735 || cy < 165 || cy > 365) {
          this.cancelResetActiveSlot();
        }
        return;
      }

      // Botón "VOLVER" (arriba a la izquierda)
      if (cx >= 14 && cx <= 124 && cy >= 10 && cy <= 42) {
        this.game.sound.menuSelect();
        this.back();
        return;
      }
      // Botón "🏛️ MUSEO (X/8)" en la barra superior (disponible en TODAS las vistas del mapa)
      const mb = (this.uiRects && this.uiRects.museumBtn) || { x: 130, y: 10, w: 122, h: 32 };
      if (!this.worldAnim && cx >= mb.x && cx <= mb.x + mb.w && cy >= mb.y && cy <= mb.y + mb.h) {
        this.openRelicMuseum();
        return;
      }

      if (this.level === 'world') {
        const cam = this.worldCam || { x: W / 2, y: H / 2, zoom: 1 };
        const wx = cam.zoom > 1.002 ? (cx - W / 2) / cam.zoom + cam.x : cx;
        const wy = cam.zoom > 1.002 ? (cy - H / 2) / cam.zoom + cam.y : cy;
        const keys = Object.keys(WORLD_NODES);
        let hitKey = null;
        let hitDist = 28;
        for (let i = 0; i < keys.length; i++) {
          const n = WORLD_NODES[keys[i]];
          const d = Math.hypot(wx - n.x, wy - n.y);
          if (d <= hitDist) {
            hitDist = d;
            hitKey = keys[i];
          }
        }
        if (hitKey) {
          const n = WORLD_NODES[hitKey];
          if (hitKey === 'venezuela') {
            this.worldNode = 'venezuela';
            this.denyNode('world:venezuela', n, '🔒 ?????');
          } else if (hitKey === 'chile' && isCountryTempLocked('chile')) {
            this.worldNode = 'chile';
            this.denyNode('world:chile', n, '🔒 Chile · Próximamente');
          } else if (this.worldNode === hitKey) {
            this.confirm();
          } else if (WorldProgress.isContinentUnlocked(hitKey)) {
            const fromKey = WorldProgress.isContinentUnlocked(this.worldNode)
              ? this.worldNode
              : (WorldProgress.isContinentUnlocked('argentina') ? 'argentina' : 'spain');
            this.startWorldFlight(fromKey, hitKey);
          } else {
            this.worldNode = hitKey;
            const msg = hitKey === 'chile'
              ? '🔒 Completa Ushuaia en Argentina'
              : '🔒 Completa las 4 ciudades de España';
            this.denyNode(`world:${hitKey}`, n, msg);
          }
        }
        return;
      }

      if (this.level === 'city') {
        const sub = CITY_SUBMAPS[this.activeCity] || CITY_SUBMAPS.barcelona;
        const zoneNums = Object.keys(sub.nodes).map((k) => Number(k));
        for (let i = 0; i < zoneNums.length; i++) {
          const z = zoneNums[i];
          const n = sub.nodes[z];
          if (Math.hypot(cx - n.x, cy - n.y) <= 32) {
            if (!this.displayZoneUnlocked(this.activeCity, z)) {
              this.denyNode(`zone:${this.activeCity}:${z}`, n, '🔒 Bloqueada');
            } else if (this.zoneCursor.kind === 'node' && this.zoneCursor.node === z) {
              this.confirm();
            } else {
              this.zoneAutoTarget = z;
              this.game.sound.menuSelect();
            }
            return;
          }
        }
        return;
      }

      const meta = this.getCountryMeta(this.level);
      if (this.level === 'spain') {
        const futureKeys = Object.keys(EUROPE_FUTURE_NODES);
        for (let i = 0; i < futureKeys.length; i++) {
          const fk = futureKeys[i];
          const fn = EUROPE_FUTURE_NODES[fk];
          if (Math.hypot(cx - fn.x, cy - fn.y) <= 32) {
            this.selectedLockedNode = fk;
            this.denyNode(fk, fn, '🔒 Próximamente - En desarrollo');
            return;
          }
        }
      }
      const secNode = this.getSecretNodeForLevel(this.level);
      if (secNode && Math.hypot(cx - secNode.x, cy - secNode.y) <= (secNode.radius || 22) + 12) {
        if (!this.displayUnlocked(secNode.key)) {
          this.selectedLockedNode = secNode.key;
          this.denyNode(secNode.key, secNode, this.getSecretLockedHint(secNode.key));
          return;
        }
        this.selectedLockedNode = null;
        const curNode = this.getEffectiveNode(
          this[meta.cursorKey],
          meta.edges,
          meta.nodes,
          (cKey) => this.displayUnlocked(cKey)
        );
        if (curNode === secNode.key) {
          this.confirm();
        } else if (
          this[meta.cursorKey].kind === 'node' &&
          this.findEdgeIndex(this[meta.cursorKey].node, secNode.key, meta.edges) >= 0
        ) {
          this[meta.autoTargetKey] = secNode.key;
          if (this.game && this.game.sound) this.game.sound.menuSelect();
        } else {
          this.selectCity(secNode.key);
          if (this.game && this.game.sound) this.game.sound.menuSelect();
        }
        return;
      }
      const names = Object.keys(meta.nodes);
      for (let i = 0; i < names.length; i++) {
        if (secNode && names[i] === secNode.key) continue;
        const n = meta.nodes[names[i]];
        if (Math.hypot(cx - n.x, cy - n.y) <= 32) {
          const def = this.cityDef(names[i]);
          if (!def.playable) {
            this.selectedLockedNode = names[i];
            this.denyNode(names[i], n, '🔒 Próximamente - En desarrollo');
            return;
          }
          this.selectedLockedNode = null;
          if (this[meta.cursorKey].kind === 'node' && this[meta.cursorKey].node === names[i]) {
            this.confirm();
          } else if (this[meta.cursorKey].kind === 'node' && this.findEdgeIndex(this[meta.cursorKey].node, names[i], meta.edges) >= 0) {
            const edge = meta.edges[this.findEdgeIndex(this[meta.cursorKey].node, names[i], meta.edges)];
            if (this.canTravel(edge)) {
              this[meta.autoTargetKey] = names[i];
            } else {
              this.denyNode(names[i], n, '🔒 Bloqueada');
            }
          }
          return;
        }
      }
      this.selectedLockedNode = null;
    }

    handlePointerMove(cx, cy) {
      if (this.museumOpen) {
        this.handleMuseumPointerMove(cx, cy);
        return;
      }
      if (this.isInputLocked() || this.resetConfirmOpen || this.exitConfirmOpen) {
        this.hoverPreviewNode = null;
        return;
      }
      if (this.level === 'spain' || this.level === 'southamerica' || this.level === 'chile') {
        const meta = this.getCountryMeta(this.level);
        const names = Object.keys(meta.nodes);
        let found = null;
        if (this.level === 'spain') {
          const futureKeys = Object.keys(EUROPE_FUTURE_NODES);
          for (let i = 0; i < futureKeys.length; i++) {
            const fk = futureKeys[i];
            const fn = EUROPE_FUTURE_NODES[fk];
            if (Math.hypot(cx - fn.x, cy - fn.y) <= 34) {
              found = fk;
              break;
            }
          }
        }
        const secNode = !found ? this.getSecretNodeForLevel(this.level) : null;
        if (secNode && Math.hypot(cx - secNode.x, cy - secNode.y) <= (secNode.radius || 22) + 12) {
          found = secNode.key;
        }
        for (let i = 0; !found && i < names.length; i++) {
          if (secNode && names[i] === secNode.key) continue;
          const n = meta.nodes[names[i]];
          if (Math.hypot(cx - n.x, cy - n.y) <= 34) {
            const def = this.cityDef(names[i]);
            if (!def.playable || !WorldProgress.isUnlocked(names[i])) {
              found = names[i];
            }
            break;
          }
        }
        this.hoverPreviewNode = found;
      } else {
        this.hoverPreviewNode = null;
      }
    }

    // ----------------------------------------------------------------------
    // Actualización
    // ----------------------------------------------------------------------
    update(dt) {
      this.time += dt;
      this.tina.anim += dt;
      if (this.shake.t > 0) this.shake.t = Math.max(0, this.shake.t - dt);

      Object.keys(this.unlockFx).forEach((k) => {
        this.unlockFx[k].t += dt;
      });

      for (let i = this.fx.length - 1; i >= 0; i--) {
        const p = this.fx[i];
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += (p.gravity !== undefined ? p.gravity : 220) * dt;
        if (p.kind === 'ring') {
          p.size += ((p.maxRadius || 20) - 5) * (dt / p.max);
        }
        if (p.life <= 0) this.fx.splice(i, 1);
      }
      for (let i = this.floaters.length - 1; i >= 0; i--) {
        const f = this.floaters[i];
        f.life -= dt;
        f.y -= 14 * dt;
        if (f.life <= 0) this.floaters.splice(i, 1);
      }

      if (this.museumOpen) {
        this.updateMuseum(dt);
        return;
      }

      if (this.transition) {
        const tr = this.transition;
        tr.t += dt / (tr.fromLevel === 'city' || tr.toLevel === 'city' ? 0.78 : 1.15);
        if (tr.t >= 1) {
          this.level = tr.toLevel;
          if (this.level === 'city') {
            this.activeCity = tr.focusCity || this.activeCity;
            const p = this.zoneCursorPos();
            this.tina.x = p.x;
            this.tina.y = p.y;
            this.checkPendingCityPathAnim(this.activeCity);
          } else if (this.level === 'spain' || this.level === 'southamerica' || this.level === 'chile') {
            const meta = this.getCountryMeta(this.level);
            if (tr.focusCity && meta.nodes[tr.focusCity]) {
              this[meta.cursorKey] = { kind: 'node', node: tr.focusCity, edge: 0, s: 0 };
            }
            const p = this.cursorPos(this.level);
            this.tina.x = p.x;
            this.tina.y = p.y;
          } else {
            let backTarget = 'spain';
            if (tr.focusCity && WORLD_NODES[tr.focusCity]) {
              backTarget = tr.focusCity;
            } else if (isChileCityTag(tr.focusCity) || tr.fromLevel === 'chile') {
              backTarget = 'chile';
            } else if (isSouthAmericaCityTag(tr.focusCity) || tr.fromLevel === 'southamerica') {
              backTarget = 'argentina';
            }
            this.worldNode = backTarget;
            this.tina.x = WORLD_NODES[backTarget].x;
            this.tina.y = WORLD_NODES[backTarget].y;
          }
          this.tina.inWater = false;
          this.tina.hopT = 0;
          this.transition = null;
          this.syncMapMusic();
          const inp = this.game.input;
          this.prevKeys = { left: !!inp.left, right: !!inp.right, up: !!inp.up, down: !!inp.down };
          if (this.pendingPostTransitionAnim) {
            const pa = this.pendingPostTransitionAnim;
            this.pendingPostTransitionAnim = null;
            this.startUnlockAnim(pa.from, pa.to, pa.scope, null, {
              walkToTarget: false,
              stayOnNode: pa.stayOnNode
            });
          } else {
            this.inputLockTimer = 0.28;
          }
        }
        return;
      }

      if (this.worldAnim) {
        this.updateWorldAnim(dt);
        return;
      }

      if (this.anim) {
        this.updateAnim(dt);
        return;
      }

      if (!this.transition && !this.anim && !this.worldAnim && !this.autoWalkLocked && this.inputLockTimer > 0) {
        this.inputLockTimer = Math.max(0, this.inputLockTimer - dt);
        const inp = this.game.input;
        this.prevKeys = { left: !!inp.left, right: !!inp.right, up: !!inp.up, down: !!inp.down };
        return;
      }

      if (this.level === 'world') {
        this.updateWorld(dt);
        this.tina.inWater = false;
        this.tina.hopT = 0;
      } else if (this.level === 'city') {
        this.updateCity(dt);
        const cp = this.zoneCursorPos();
        this.updateTinaSurface(dt, !!cp.inWater);
      } else if (this.level === 'chile') {
        this.updateCountry(dt, 'chile');
        const cp = this.cursorPos('chile');
        this.updateTinaSurface(dt, !!cp.inWater);
      } else if (this.level === 'southamerica') {
        this.updateCountry(dt, 'southamerica');
        const cp = this.cursorPos('southamerica');
        this.updateTinaSurface(dt, !!cp.inWater);
      } else {
        this.updateSpain(dt);
        const cp = this.cursorPos('spain');
        this.updateTinaSurface(dt, !!cp.inWater);
      }
    }

    updateWorld(dt) {
      const inp = this.game.input;
      const cur = { left: !!inp.left, right: !!inp.right, up: !!inp.up, down: !!inp.down };
      const prev = this.prevKeys;
      const vx = (cur.right && !prev.right ? 1 : 0) - (cur.left && !prev.left ? 1 : 0);
      const vy = (cur.down && !prev.down ? 1 : 0) - (cur.up && !prev.up ? 1 : 0);
      const vLen = Math.hypot(vx, vy);

      const saUnlocked = WorldProgress.isContinentUnlocked('argentina');
      const chileUnlocked = WorldProgress.isContinentUnlocked('chile');
      if (vLen > 0) {
        const dvx = vx / vLen;
        const dvy = vy / vLen;
        const curKey = WORLD_NODES[this.worldNode] ? this.worldNode : 'spain';
        const fromN = WORLD_NODES[curKey];

        if (!saUnlocked) {
          const target = dvx < 0 || dvy > 0 ? 'argentina' : 'spain';
          if (target !== this.worldNode) {
            this.worldNode = target;
            this.game.sound.menuSelect();
          }
        } else {
          const unlockedSet = new Set(['spain', 'argentina']);
          if (chileUnlocked) unlockedSet.add('chile');
          const neighbors = getWorldNeighbors(curKey);
          let bestKey = null;
          let bestScore = -Infinity;
          for (let i = 0; i < neighbors.length; i++) {
            const k = neighbors[i];
            if (k === curKey || !unlockedSet.has(k)) continue;
            const tn = WORLD_NODES[k];
            if (!tn || tn.locked) continue;
            const dist = Math.hypot(tn.x - fromN.x, tn.y - fromN.y) || 1;
            const dot = ((tn.x - fromN.x) / dist) * dvx + ((tn.y - fromN.y) / dist) * dvy;
            const score = dot - dist * 0.00035;
            if (dot > 0.2 && score > bestScore) {
              bestScore = score;
              bestKey = k;
            }
          }
          if (bestKey && bestKey !== this.worldNode) {
            const fromFlightKey = WorldProgress.isContinentUnlocked(curKey)
              ? curKey
              : (saUnlocked && (curKey === 'chile' || curKey === 'venezuela') ? 'argentina' : 'spain');
            if (bestKey === fromFlightKey) {
              this.worldNode = bestKey;
              this.game.sound.menuSelect();
            } else {
              this.startWorldFlight(fromFlightKey, bestKey);
            }
          }
        }
      }
      this.prevKeys = cur;

      if (this.worldFlight) {
        const wf = this.worldFlight;
        wf.progress = Math.min(1, (wf.progress || 0) + dt / (wf.dur || 1.8));
        const motion = this.getFlightMotion(wf);
        wf.fxAcc += dt * 15;
        if (wf.fxAcc >= 1) {
          wf.fxAcc -= 1;
          this.fx.push({
            x: motion.pt.x - motion.dir * 22,
            y: motion.pt.y - 12 + (Math.random() - 0.5) * 5,
            vx: -motion.dir * (10 + Math.random() * 12),
            vy: (Math.random() - 0.5) * 7,
            life: 0.55,
            max: 0.55,
            size: 2.0 + Math.random() * 1.6,
            color: 'rgba(255, 255, 255, 0.8)'
          });
        }
        this.tina.x = motion.pt.x;
        this.tina.y = motion.pt.y;
        this.tina.facing = motion.dir >= 0 ? 'right' : 'left';
        this.tina.moving = false;
        if (wf.progress >= 1) {
          const destKey = wf.to || 'spain';
          const dest = WORLD_NODES[destKey] || WORLD_NODES.spain;
          this.worldNode = destKey;
          this.worldFlight = null;
          this.tina.x = dest.x;
          this.tina.y = dest.y;
          this.spawnLandingDust(dest.x, dest.y);
          if (this.game && this.game.sound && typeof this.game.sound.stopBiplaneAmbience === 'function') {
            this.game.sound.stopBiplaneAmbience();
          }
        }
      } else {
        const curKey = WORLD_NODES[this.worldNode] ? this.worldNode : 'spain';
        const standingKey =
          saUnlocked && WorldProgress.isContinentUnlocked(curKey)
            ? curKey
            : (saUnlocked && (curKey === 'chile' || curKey === 'venezuela') ? 'argentina' : 'spain');
        const dest = WORLD_NODES[standingKey] || WORLD_NODES.spain;
        const dx = dest.x - this.tina.x;
        this.tina.moving = Math.hypot(dx, dest.y - this.tina.y) > 3;
        if (this.tina.moving && Math.abs(dx) > 0.5) this.tina.facing = dx >= 0 ? 'right' : 'left';
        const k = 1 - Math.exp(-dt * 7);
        this.tina.x += dx * k;
        this.tina.y += (dest.y - this.tina.y) * k;
      }

      this.updateWorldCam(dt);
    }

    findEdgeSnapTarget(cursor, edges, nodesMap, unlockFn, radius = MAP_SNAP_RADIUS) {
      if (!cursor || cursor.kind !== 'edge') return null;
      const e = edges[cursor.edge];
      if (!e) return null;
      const p = pointAt(e, cursor.s);
      const a = nodesMap[e.a];
      const b = nodesMap[e.b];
      const da = a && (!unlockFn || unlockFn(e.a)) ? Math.hypot(p.x - a.x, p.y - a.y) : Infinity;
      const db = b && (!unlockFn || unlockFn(e.b)) ? Math.hypot(p.x - b.x, p.y - b.y) : Infinity;
      if (da <= radius && da <= db) {
        return { node: e.a, targetS: 0, coords: a, dist: da };
      }
      if (db <= radius) {
        return { node: e.b, targetS: e.points.length - 1, coords: b, dist: db };
      }
      return null;
    }

    getEffectiveNode(cursor, edges, nodesMap, unlockFn, radius = MAP_SNAP_RADIUS) {
      if (!cursor) return null;
      if (cursor.kind === 'node') return cursor.node;
      const snap = this.findEdgeSnapTarget(cursor, edges, nodesMap, unlockFn, radius);
      return snap ? snap.node : null;
    }

    resolveExplicitCountryNeighbor(countryLevel, nodeKey, vx, vy, edges, canTravelFn) {
      const DIRECTIONAL_MAP = {
        spain: {
          palma: {
            up: 'madrid',
            left: 'secret_spain',
            down: 'canarias'
          },
          secret_spain: {
            right: 'palma',
            up: 'palma'
          }
        },
        southamerica: {
          rosario: {
            up: 'secret_argentina',
            left: 'cordoba',
            down: 'buenosaires',
            right: 'buenosaires'
          },
          cordoba: {
            right: 'rosario',
            down: 'ushuaia'
          },
          secret_argentina: {
            left: 'rosario',
            down: 'rosario'
          }
        },
        chile: {
          chile_santiago: {
            up: 'chile_vina',
            left: 'chile_vina',
            down: 'secret_chile'
          },
          secret_chile: {
            up: 'chile_santiago',
            right: 'chile_santiago'
          }
        }
      };
      const countryRules = DIRECTIONAL_MAP[countryLevel];
      if (!countryRules || !countryRules[nodeKey]) return null;
      let dirKey = null;
      if (Math.abs(vx) > Math.abs(vy) + 0.15) {
        dirKey = vx < 0 ? 'left' : 'right';
      } else if (Math.abs(vy) > Math.abs(vx) + 0.15) {
        dirKey = vy < 0 ? 'up' : 'down';
      }
      if (!dirKey) return null;
      const targetNode = countryRules[nodeKey][dirKey];
      if (!targetNode) return null;
      const idx = this.findEdgeIndex(nodeKey, targetNode, edges);
      if (idx < 0) return null;
      if (canTravelFn(edges[idx])) {
        return { idx, forward: edges[idx].a === nodeKey, target: targetNode, blocked: false };
      }
      return { idx: -1, forward: true, target: targetNode, blocked: true };
    }

    updateCountry(dt, countryLevel = 'spain') {
      const meta = this.getCountryMeta(countryLevel);
      const inp = this.game.input;
      const cur = { left: !!inp.left, right: !!inp.right, up: !!inp.up, down: !!inp.down };
      const prev = this.prevKeys || { left: false, right: false, up: false, down: false };
      const pvx = (cur.right && !prev.right ? 1 : 0) - (cur.left && !prev.left ? 1 : 0);
      const pvy = (cur.down && !prev.down ? 1 : 0) - (cur.up && !prev.up ? 1 : 0);
      const plen = Math.hypot(pvx, pvy);

      if (plen > 0) {
        const dvx = pvx / plen;
        const dvy = pvy / plen;

        if (this.selectedLockedNode && meta.nodes[this.selectedLockedNode]) {
          const fromNode = meta.nodes[this.selectedLockedNode];
          let bestNext = null;
          let bestScore = 0.35;
          this.edgesOf(this.selectedLockedNode, meta.edges).forEach((cand) => {
            const e = meta.edges[cand.idx];
            const other = cand.forward ? e.b : e.a;
            const toNode = meta.nodes[other];
            if (!toNode) return;
            const d = Math.hypot(toNode.x - fromNode.x, toNode.y - fromNode.y) || 1;
            const score = ((toNode.x - fromNode.x) / d) * dvx + ((toNode.y - fromNode.y) / d) * dvy;
            if (score > bestScore) {
              bestScore = score;
              bestNext = other;
            }
          });
          if (bestNext) {
            const bestDef = this.cityDef(bestNext);
            if (!bestDef.playable || !this.displayUnlocked(bestNext)) {
              this.selectedLockedNode = bestNext;
            } else {
              this.selectedLockedNode = null;
            }
            this.game.sound.menuSelect();
            this.prevKeys = cur;
            return;
          }
          // Si pulsa hacia un nodo libre distinto, salir de la preselección bloqueada
          this.selectedLockedNode = null;
        }

        const c = this[meta.cursorKey];
        if (c && c.kind === 'node' && meta.nodes[c.node]) {
          const curNode = meta.nodes[c.node];
          const explicitNav = this.resolveExplicitCountryNeighbor(
            countryLevel,
            c.node,
            dvx,
            dvy,
            meta.edges,
            (e) => this.canTravel(e)
          );
          let hasUnlockedCand = Boolean(explicitNav && !explicitNav.blocked);
          if (!explicitNav) {
            this.edgesOf(c.node, meta.edges).forEach((cand) => {
              const e = meta.edges[cand.idx];
              if (!this.canTravel(e)) return;
              const sign = cand.forward ? 1 : -1;
              const tNear = tangentAt(e, cand.forward ? 0 : Math.max(0, e.points.length - 3), 2);
              const tWide = tangentAt(
                e,
                cand.forward ? 0 : Math.max(0, e.points.length - 11),
                Math.min(10, Math.max(1, e.points.length - 1))
              );
              const tChord = edgeChord(e);
              const nearDot = (dvx * tNear.x + dvy * tNear.y) * sign;
              const wideDot = (dvx * tWide.x + dvy * tWide.y) * sign;
              const chordDot = (dvx * tChord.x + dvy * tChord.y) * sign;
              if (Math.max(nearDot, wideDot, chordDot * 0.92) > 0.25) hasUnlockedCand = true;
            });
          }

          if (!hasUnlockedCand) {
            let lockedCand = explicitNav && explicitNav.blocked ? explicitNav.target : null;
            let bestLockedScore = 0.35;
            if (!lockedCand) {
              Object.keys(meta.nodes).forEach((k) => {
                if (k === c.node) return;
                const def = this.cityDef(k);
                if (def.playable && this.displayUnlocked(k)) return;
                const tn = meta.nodes[k];
                const isAdj = this.findEdgeIndex(c.node, k, meta.edges) >= 0;
                const d = Math.hypot(tn.x - curNode.x, tn.y - curNode.y) || 1;
                const score = ((tn.x - curNode.x) / d) * dvx + ((tn.y - curNode.y) / d) * dvy + (isAdj ? 0.15 : 0);
                if (score > bestLockedScore) {
                  bestLockedScore = score;
                  lockedCand = k;
                }
              });
            }
            if (lockedCand) {
              this.selectedLockedNode = lockedCand;
              this.game.sound.menuSelect();
              this.prevKeys = cur;
              return;
            }
          }
        }
      }
      this.prevKeys = cur;

      if (this.selectedLockedNode) {
        return;
      }

      this[meta.autoTargetKey] = this.updatePathCursor(dt, {
        cursor: this[meta.cursorKey],
        edges: meta.edges,
        nodesMap: meta.nodes,
        unlockFn: (cKey) => this.displayUnlocked(cKey),
        autoTarget: this[meta.autoTargetKey],
        canTravelFn: (e) => this.canTravel(e),
        posFn: () => this.cursorPos(countryLevel),
        countryLevel
      });
    }

    updateSpain(dt) {
      this.updateCountry(dt, 'spain');
    }

    updateCity(dt) {
      const city = this.activeCity;
      const sub = CITY_SUBMAPS[city] || CITY_SUBMAPS.barcelona;
      const edges = this.cityEdges[city] || [];
      this.zoneAutoTarget = this.updatePathCursor(dt, {
        cursor: this.zoneCursor,
        edges,
        nodesMap: sub.nodes,
        unlockFn: (z) => this.displayZoneUnlocked(city, z),
        autoTarget: this.zoneAutoTarget,
        canTravelFn: (e) => this.canTravelZone(e, city),
        posFn: () => this.zoneCursorPos(city)
      });
    }

    updatePathCursor(dt, { cursor, edges, nodesMap, unlockFn, autoTarget, canTravelFn, posFn, countryLevel = null }) {
      const inp = this.game.input;
      let vx = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      let vy = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
      const len = Math.hypot(vx, vy);
      if (len > 0) {
        vx /= len;
        vy /= len;
        autoTarget = null;
      }
      this.tina.moving = false;
      const c = cursor;

      if (c.kind === 'node') {
        let chosen = null;
        if (autoTarget !== null && autoTarget !== undefined && autoTarget !== c.node) {
          let nextHop = autoTarget;
          let idx = this.findEdgeIndex(c.node, nextHop, edges);
          if (idx < 0 && typeof c.node === 'number' && typeof autoTarget === 'number') {
            nextHop = c.node + Math.sign(autoTarget - c.node);
            idx = this.findEdgeIndex(c.node, nextHop, edges);
          }
          if (idx >= 0 && canTravelFn(edges[idx])) {
            chosen = { idx, forward: edges[idx].a === c.node, hop: nextHop };
          } else {
            autoTarget = null;
          }
        } else if (len > 0) {
          const explicit = countryLevel
            ? this.resolveExplicitCountryNeighbor(countryLevel, c.node, vx, vy, edges, canTravelFn)
            : null;
          if (explicit) {
            if (!explicit.blocked) {
              chosen = { idx: explicit.idx, forward: explicit.forward };
            }
          } else {
            let best = 0.16;
            let fallbackBest = 0.05;
            let fallbackCand = null;
            const fromNodePt = nodesMap && nodesMap[c.node];
            this.edgesOf(c.node, edges).forEach((cand) => {
              const e = edges[cand.idx];
              if (!canTravelFn(e)) return;
              const sign = cand.forward ? 1 : -1;
              const tNear = cand.forward
                ? tangentAt(e, 0, Math.min(2, Math.max(1, e.points.length - 1)))
                : tangentAt(e, Math.max(0, e.points.length - 3), Math.min(2, Math.max(1, e.points.length - 1)));
              const tWide = tangentAt(
                e,
                cand.forward ? 0 : Math.max(0, e.points.length - 11),
                Math.min(10, Math.max(1, e.points.length - 1))
              );
              const tChord = edgeChord(e);
              const otherKey = cand.forward ? e.b : e.a;
              const toNodePt = nodesMap && nodesMap[otherKey];
              let directDot = (vx * tChord.x + vy * tChord.y) * sign;
              if (fromNodePt && toNodePt) {
                const ddx = toNodePt.x - fromNodePt.x;
                const ddy = toNodePt.y - fromNodePt.y;
                const dlen = Math.hypot(ddx, ddy) || 1;
                directDot = (vx * ddx + vy * ddy) / dlen;
              }
              const nearDot = (vx * tNear.x + vy * tNear.y) * sign;
              const wideDot = (vx * tWide.x + vy * tWide.y) * sign;
              const chordDot = (vx * tChord.x + vy * tChord.y) * sign;
              const peak = Math.max(nearDot, wideDot * 0.96, chordDot * 0.92, directDot * 0.92);
              const blend = nearDot * 0.45 + wideDot * 0.35 + chordDot * 0.20;
              const score = peak * 0.62 + blend * 0.38;
              if (peak > 0.14 && score > best) {
                best = score;
                chosen = cand;
              }
              if (peak > fallbackBest) {
                fallbackBest = peak;
                fallbackCand = cand;
              }
            });
            if (!chosen && fallbackCand) {
              chosen = fallbackCand;
            }
          }
        }
        if (chosen) {
          const e = edges[chosen.idx];
          c.kind = 'edge';
          c.edge = chosen.idx;
          c.s = chosen.forward ? 0.001 : e.points.length - 1.001;
          c.travelDir = chosen.forward ? 1 : -1;
          c.travelKeyX = Math.sign(vx);
          c.travelKeyY = Math.sign(vy);
        } else {
          return autoTarget;
        }
      }

      const e = edges[c.edge];
      const n = e.points.length;
      const tan = tangentAt(e, c.s);
      let dirSign = 0;
      if (autoTarget !== null && autoTarget !== undefined) {
        if (typeof e.a === 'number' && typeof autoTarget === 'number') {
          dirSign = autoTarget >= e.b ? 1 : -1;
        } else {
          dirSign = e.b === autoTarget ? 1 : -1;
        }
      } else if (len > 0) {
        const kx = Math.sign(vx);
        const ky = Math.sign(vy);
        const dLocal = vx * tan.x + vy * tan.y;
        const sLook = clamp(Math.floor(c.s) - 4, 0, Math.max(0, n - 2));
        const tanLook = tangentAt(e, sLook, Math.min(9, Math.max(1, n - 1)));
        const dLook = vx * tanLook.x + vy * tanLook.y;
        const chord = edgeChord(e);
        const dChord = vx * chord.x + vy * chord.y;
        const curPt = pointAt(e, c.s);
        const ptA = e.points[0];
        const ptB = e.points[n - 1];
        const lenA = Math.hypot(ptA.x - curPt.x, ptA.y - curPt.y) || 1;
        const lenB = Math.hypot(ptB.x - curPt.x, ptB.y - curPt.y) || 1;
        const dotToA = ((ptA.x - curPt.x) / lenA) * vx + ((ptA.y - curPt.y) / lenA) * vy;
        const dotToB = ((ptB.x - curPt.x) / lenB) * vx + ((ptB.y - curPt.y) / lenB) * vy;

        const sameHeldKey =
          c.travelDir &&
          kx === c.travelKeyX &&
          ky === c.travelKeyY;
        if (sameHeldKey) {
          // Mantener avance continuo mientras el jugador sostenga la misma flecha
          // a lo largo de arcos/curvas pronunciadas (evita bloqueos u oscilaciones en ápices)
          dirSign = c.travelDir;
        }
        if (dirSign === 0) {
          if (Math.abs(dLocal) > 0.25) {
            dirSign = dLocal > 0 ? 1 : -1;
          } else if (Math.abs(dLook) > 0.25) {
            dirSign = dLook > 0 ? 1 : -1;
          } else if (Math.abs(dChord) > 0.25) {
            dirSign = dChord > 0 ? 1 : -1;
          } else if (Math.abs(dLocal) > 0.14) {
            dirSign = dLocal > 0 ? 1 : -1;
          } else if (Math.abs(dLook) > 0.14) {
            dirSign = dLook > 0 ? 1 : -1;
          } else if (Math.abs(dChord) > 0.14) {
            dirSign = dChord > 0 ? 1 : -1;
          } else if (Math.max(dotToA, dotToB) > 0.08 && Math.abs(dotToB - dotToA) > 0.04) {
            dirSign = dotToB >= dotToA ? 1 : -1;
          }
          if (dirSign !== 0) {
            c.travelDir = dirSign;
            c.travelKeyX = kx;
            c.travelKeyY = ky;
          }
        }
      } else {
        c.travelDir = 0;
        c.travelKeyX = 0;
        c.travelKeyY = 0;
      }

      // Efecto Imán (Magnet Snapping): al soltar movimiento dentro del radio (24px) de un nodo desbloqueado,
      // atrae suavemente a La Tina hacia el centro exacto del botón.
      if (dirSign === 0) {
        const snap = this.findEdgeSnapTarget(c, edges, nodesMap, unlockFn, MAP_SNAP_RADIUS);
        if (snap) {
          const pullRate = 1 - Math.exp(-dt * 12);
          c.s += (snap.targetS - c.s) * pullRate;
          const pNow = pointAt(e, c.s);
          if (Math.abs(pNow.x - this.tina.x) > 0.05) {
            this.tina.facing = pNow.x >= this.tina.x ? 'right' : 'left';
          }
          const distCenter = Math.hypot(pNow.x - snap.coords.x, pNow.y - snap.coords.y);
          if (distCenter <= 1.8 || Math.abs(snap.targetS - c.s) <= 0.06) {
            c.kind = 'node';
            c.node = snap.node;
            c.s = 0;
            this.tina.x = snap.coords.x;
            this.tina.y = snap.coords.y;
            this.tina.moving = false;
          } else {
            this.tina.x = pNow.x;
            this.tina.y = pNow.y;
            this.tina.moving = true;
          }
        }
        return autoTarget;
      }

      const prevS = c.s;
      const prevPos = pointAt(e, prevS);
      c.s += dirSign * (WALK_SPEED / e.step) * dt;
      const pos = pointAt(e, c.s);
      if (Math.abs(pos.x - prevPos.x) > 0.01) this.tina.facing = pos.x >= prevPos.x ? 'right' : 'left';
      this.tina.moving = true;

      if (Math.floor(c.s / 3) !== Math.floor(prevS / 3)) {
        this.game.sound.mapStep(Math.floor(c.s / 3));
      }

      if (c.s >= n - 1) {
        c.kind = 'node';
        c.node = e.b;
        c.travelDir = 0;
        c.travelKeyX = 0;
        c.travelKeyY = 0;
        if (autoTarget === e.b || typeof e.b !== 'number') autoTarget = null;
      } else if (c.s <= 0) {
        c.kind = 'node';
        c.node = e.a;
        c.travelDir = 0;
        c.travelKeyX = 0;
        c.travelKeyY = 0;
        if (autoTarget === e.a || typeof e.a !== 'number') autoTarget = null;
      }
      const fin = posFn();
      this.tina.x = fin.x;
      this.tina.y = fin.y;
      return autoTarget;
    }

    // ----------------------------------------------------------------------
    // Render
    // ----------------------------------------------------------------------
    render(ctx) {
      ctx.save();

      if (this.transition) {
        const tr = this.transition;
        const p = easeInOut(clamp(tr.t, 0, 1));
        const zoomP = tr.kind === 'in' ? p : 1 - p;
        if (tr.fromLevel === 'city' || tr.toLevel === 'city') {
          const city = tr.focusCity || this.activeCity || 'barcelona';
          if (tr.fromLevel === 'world' || tr.toLevel === 'world') {
            const worldFocus = isChileCityTag(city)
              ? WORLD_NODES.chile
              : (isSouthAmericaCityTag(city) ? WORLD_NODES.argentina : WORLD_NODES.spain);
            this.renderWorld(ctx, 1 + zoomP * 5.2, false, worldFocus);
            if (zoomP > 0.35) {
              const a = clamp((zoomP - 0.35) / 0.65, 0, 1);
              ctx.save();
              ctx.globalAlpha = a;
              this.renderCitySubmap(ctx, city, 1.24 - 0.24 * a);
              ctx.restore();
            }
            this.renderTitleBar(ctx, zoomP > 0.65 ? 'city' : 'world');
          } else {
            const isCh = tr.fromLevel === 'chile' || tr.toLevel === 'chile';
            const isSa = tr.fromLevel === 'southamerica' || tr.toLevel === 'southamerica';
            const countryLevel = isCh ? 'chile' : isSa ? 'southamerica' : 'spain';
            const meta = this.getCountryMeta(countryLevel);
            const anchor = meta.nodes[city] || meta.nodes[meta.defaultCity];
            if (isCh) {
              this.renderChile(ctx, 1 + zoomP * 3.4, anchor.x, anchor.y);
            } else if (isSa) {
              this.renderSouthAmerica(ctx, 1 + zoomP * 3.4, anchor.x, anchor.y);
            } else {
              this.renderSpain(ctx, 1 + zoomP * 3.4, anchor.x, anchor.y);
            }
            if (zoomP > 0.35) {
              const a = clamp((zoomP - 0.35) / 0.65, 0, 1);
              ctx.save();
              ctx.globalAlpha = a;
              this.renderCitySubmap(ctx, city, 1.24 - 0.24 * a);
              ctx.restore();
            }
            this.renderTitleBar(ctx, zoomP > 0.65 ? 'city' : countryLevel);
          }
        } else {
          const isCh = tr.fromLevel === 'chile' || tr.toLevel === 'chile';
          const isSa = tr.fromLevel === 'southamerica' || tr.toLevel === 'southamerica';
          const countryLevel = isCh ? 'chile' : (isSa ? 'southamerica' : 'spain');
          const focusWorld = isCh ? WORLD_NODES.chile : (isSa ? WORLD_NODES.argentina : WORLD_NODES.spain);
          this.renderWorld(ctx, 1 + zoomP * 7.5, false, focusWorld);
          if (zoomP > 0.42) {
            const a = clamp((zoomP - 0.42) / 0.58, 0, 1);
            ctx.save();
            ctx.globalAlpha = a;
            if (isCh) {
              this.renderChile(ctx, 1.22 - 0.22 * a);
            } else if (isSa) {
              this.renderSouthAmerica(ctx, 1.22 - 0.22 * a);
            } else {
              this.renderSpain(ctx, 1.22 - 0.22 * a);
            }
            ctx.restore();
          }
          this.renderTitleBar(ctx, zoomP > 0.7 ? countryLevel : 'world');
        }
      } else if (this.level === 'world') {
        this.renderWorld(ctx, 1, true);
        this.renderTitleBar(ctx, 'world');
        this.renderInfoCard(ctx);
        this.renderAnimBanner(ctx);
      } else if (this.level === 'city') {
        this.renderCitySubmap(ctx, this.activeCity, 1);
        this.renderTitleBar(ctx, 'city');
        this.renderInfoCard(ctx);
        this.renderAnimBanner(ctx);
      } else if (this.level === 'chile') {
        this.renderChile(ctx, 1);
        this.renderTitleBar(ctx, 'chile');
        this.renderInfoCard(ctx);
        this.renderAnimBanner(ctx);
      } else if (this.level === 'southamerica') {
        this.renderSouthAmerica(ctx, 1);
        this.renderTitleBar(ctx, 'southamerica');
        this.renderInfoCard(ctx);
        this.renderAnimBanner(ctx);
      } else {
        this.renderSpain(ctx, 1);
        this.renderTitleBar(ctx, 'spain');
        this.renderInfoCard(ctx);
        this.renderAnimBanner(ctx);
      }

      if (this.resetConfirmOpen) {
        this.renderResetConfirmModal(ctx);
      }
      if (this.exitConfirmOpen) {
        this.renderExitConfirmModal(ctx);
      }
      if (this.museumOpen) {
        this.renderRelicMuseumModal(ctx);
      }

      ctx.restore();
    }

    drawSea(ctx) {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#38bdf8');
      g.addColorStop(0.5, '#0ea5e9');
      g.addColorStop(1, '#075985');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    drawWaves(ctx) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      for (let i = 0; i < 34; i++) {
        const bx = (i * 173) % 960;
        const by = 60 + ((i * 97) % 420);
        const ph = Math.sin(this.time * 1.6 + i) * 3;
        ctx.beginPath();
        ctx.moveTo(bx - 9, by + ph);
        ctx.quadraticCurveTo(bx - 4.5, by - 4 + ph, bx, by + ph);
        ctx.quadraticCurveTo(bx + 4.5, by + 4 + ph, bx + 9, by + ph);
        ctx.stroke();
      }
      ctx.restore();
    }

    fillLand(ctx, pts, fill, stroke, lw = 3) {
      smoothClosedPath(ctx, pts);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = lw;
      ctx.strokeStyle = stroke;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }

    // ---------------------------- MAPA MUNDI ------------------------------
    renderWorld(ctx, zoom, showUi, zoomFocusNode = null) {
      this.drawSea(ctx);

      ctx.save();
      const cam = this.worldCam || { x: W / 2, y: H / 2, zoom: 1 };
      if (zoom > 1) {
        const f = zoomFocusNode || WORLD_NODES.spain;
        ctx.translate(W / 2, H / 2);
        ctx.scale(zoom, zoom);
        ctx.translate(-f.x, -f.y);
      } else if (cam.zoom > 1.002) {
        ctx.translate(W / 2, H / 2);
        ctx.scale(cam.zoom, cam.zoom);
        ctx.translate(-cam.x, -cam.y);
      }

      // Retícula de latitud/longitud
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
      ctx.lineWidth = 1 / Math.max(1, zoom * 0.5);
      for (let x = 0; x <= W; x += 80) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = 0; y <= H; y += 80) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
      if (zoom < 2) this.drawWaves(ctx);

      this.fillLand(ctx, WORLD_SHAPES.northAmerica, '#3f8f4a', '#14351c');
      this.fillLand(ctx, WORLD_SHAPES.southAmerica, '#2f9e5a', '#10361f');
      this.fillLand(ctx, WORLD_SHAPES.europe, '#7aa84a', '#24380f');
      this.fillLand(ctx, WORLD_SHAPES.africa, '#d4a24c', '#6b4414');
      // España resaltada (cálida) sobre la península ibérica
      this.fillLand(ctx, WORLD_SHAPES.iberia, '#f2b45a', '#7a4a12', 2.4);

      if (zoom < 1.6) {
        ctx.save();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.font = 'bold 11px "Segoe UI", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('AMÉRICA DEL NORTE', 180, 170);
        ctx.fillText('ÁFRICA', 590, 340);
        ctx.restore();
      }

      // Nodos del Mapa Mundi
      const spainNode = WORLD_NODES.spain;
      const argNode = WORLD_NODES.argentina;
      const chileNode = WORLD_NODES.chile;
      const venNode = WORLD_NODES.venezuela;
      const spain100 =
        WorldProgress.isCompleted('barcelona') &&
        WorldProgress.isCompleted('madrid') &&
        WorldProgress.isCompleted('palma') &&
        WorldProgress.isCompleted('canarias');
      const saUnlocked = this.displayContinentUnlocked('argentina');
      const chileUnlocked = this.displayContinentUnlocked('chile');

      // Ruta aérea/marítima punteada España <-> Argentina
      const animToArg = this.worldAnim && this.worldAnim.phase >= 1 && (this.worldAnim.to === 'argentina' || this.worldAnim.to === 'southamerica');
      if (saUnlocked || animToArg) {
        const maxDots = 24;
        const limit =
          animToArg && this.worldAnim.phase === 1
            ? Math.max(1, Math.round(this.worldAnim.progress * maxDots))
            : maxDots;
        for (let i = 1; i < limit; i++) {
          const p = this.getWorldRoutePoint(i / maxDots, 'spain', 'argentina');
          const pulse = 0.65 * Math.sin(this.time * 4.5 - i * 0.42);
          ctx.beginPath();
          ctx.arc(p.x, p.y, 3.4 + pulse, 0, Math.PI * 2);
          ctx.fillStyle = animToArg && this.worldAnim.phase === 1 ? '#fde047' : saUnlocked ? '#4ade80' : '#fde047';
          ctx.fill();
          ctx.lineWidth = 1.3;
          ctx.strokeStyle = '#0f172a';
          ctx.stroke();
        }
      }

      // Ruta aérea punteada Argentina <-> Chile
      const animToChile = this.worldAnim && this.worldAnim.phase >= 1 && this.worldAnim.to === 'chile';
      if (chileUnlocked || animToChile) {
        const chDots = 7;
        const limit =
          animToChile && this.worldAnim.phase === 1
            ? Math.max(1, Math.round(this.worldAnim.progress * chDots))
            : chDots;
        for (let i = 1; i < limit; i++) {
          const p = this.getWorldRoutePoint(i / chDots, 'argentina', 'chile');
          const pulse = 0.45 * Math.sin(this.time * 4.5 - i * 0.6);
          ctx.beginPath();
          ctx.arc(p.x, p.y, 2.8 + pulse, 0, Math.PI * 2);
          ctx.fillStyle = animToChile && this.worldAnim.phase === 1 ? '#fde047' : '#38bdf8';
          ctx.fill();
          ctx.lineWidth = 1.2;
          ctx.strokeStyle = '#0f172a';
          ctx.stroke();
        }
      }

      const spFx = this.unlockFx['world:spain'] ? this.unlockFx['world:spain'].t : null;
      const argFx = (this.unlockFx['world:argentina'] || this.unlockFx['world:southamerica'] || {}).t ?? null;
      const chFx = this.unlockFx['world:chile'] ? this.unlockFx['world:chile'].t : null;
      const argShake = this.shake.key === 'world:argentina' ? Math.sin(this.time * 70) * 3 * (this.shake.t / 0.45) : 0;
      const chShake = this.shake.key === 'world:chile' ? Math.sin(this.time * 70) * 3 * (this.shake.t / 0.45) : 0;
      const venShake = this.shake.key === 'world:venezuela' ? Math.sin(this.time * 70) * 3 * (this.shake.t / 0.45) : 0;

      this.drawNode(ctx, spainNode.x, spainNode.y, {
        locked: false,
        completed: spain100,
        number: '★',
        selected: showUi && this.worldNode === 'spain',
        label: zoom < 1.6 ? (spain100 ? 'EUROPA (100%)' : 'EUROPA') : null,
        sublabel: zoom < 1.6 ? 'España • BCN - Madrid - Palma - Canarias' : null,
        fxT: spFx,
        radius: 15
      });

      const argDone =
        WorldProgress.isCityCompleted('buenosaires') &&
        WorldProgress.isCityCompleted('rosario') &&
        WorldProgress.isCityCompleted('cordoba') &&
        WorldProgress.isCityCompleted('ushuaia');
      this.drawNode(ctx, argNode.x + argShake, argNode.y, {
        locked: !saUnlocked,
        completed: argDone,
        number: saUnlocked ? '🇦🇷' : '🔒',
        selected: showUi && this.worldNode === 'argentina',
        label: zoom < 1.6 ? (saUnlocked ? (argDone ? 'ARGENTINA (100%)' : 'ARGENTINA') : '???') : null,
        sublabel: zoom < 1.6 ? (saUnlocked ? 'BA • Rosario • Córdoba • Ushuaia' : 'Completa España') : null,
        labelDx: 66,
        labelDy: 4,
        fxT: argFx,
        radius: 13
      });

      const chileTempLocked = isCountryTempLocked('chile');
      const chileUiUnlocked = !chileTempLocked && chileUnlocked;
      const chileDone =
        chileUiUnlocked &&
        WorldProgress.isCityCompleted('chile_santiago') &&
        WorldProgress.isCityCompleted('chile_vina') &&
        WorldProgress.isCityCompleted('chile_atacama') &&
        WorldProgress.isCityCompleted('chile_pascua');
      this.drawNode(ctx, chileNode.x + chShake, chileNode.y, {
        locked: !chileUiUnlocked,
        completed: chileDone,
        number: chileUiUnlocked ? '🇨🇱' : '🔒',
        selected: showUi && this.worldNode === 'chile',
        label: zoom < 1.6 ? (chileTempLocked ? 'CHILE' : (chileUiUnlocked ? (chileDone ? 'CHILE (100%)' : 'CHILE') : '???')) : null,
        sublabel: zoom < 1.6 ? (chileTempLocked ? 'PRÓXIMAMENTE' : (chileUiUnlocked ? 'Santiago • Viña • Atacama • Pascua' : 'Completa Ushuaia')) : null,
        labelDx: -68,
        labelDy: -8,
        fxT: chFx,
        radius: 13
      });

      this.drawNode(ctx, venNode.x + venShake, venNode.y, {
        locked: true,
        completed: false,
        number: '🔒',
        selected: showUi && this.worldNode === 'venezuela',
        label: zoom < 1.6 ? '?????' : null,
        sublabel: null,
        labelDy: -56,
        radius: 11
      });

      // La Tinita: en Avioneta Clásica de Hélice al cruzar el Atlántico; a pie si no hay viaje de Tina
      const activePlane =
        this.worldAnim && this.worldAnim.phase === 1 && !this.worldAnim.noTinaTravel
          ? this.worldAnim
          : this.worldFlight;
      if (activePlane && this.level === 'world' && !this.transition) {
        const motion = this.getFlightMotion(activePlane);
        if (this.game && this.game.sprites && typeof this.game.sprites.drawTinaBiplane === 'function') {
          this.game.sprites.drawTinaBiplane(ctx, motion.pt.x, motion.pt.y - 11, this.time, motion.dir, {
            scale: 0.92,
            pitch: motion.pitch,
            propSpeed: 28,
            contrails: true
          });
        } else {
          this.drawTinaCursor(ctx, motion.pt.x, motion.pt.y, 0.85);
        }
      } else {
        if (this.worldAnim && this.worldAnim.phase === 1 && this.worldAnim.noTinaTravel && this.level === 'world' && !this.transition) {
          const tip = this.getWorldRoutePoint(this.worldAnim.progress, this.worldAnim.from, this.worldAnim.to);
          ctx.save();
          const tipGlow = ctx.createRadialGradient(tip.x, tip.y, 2, tip.x, tip.y, 16);
          tipGlow.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
          tipGlow.addColorStop(0.5, 'rgba(251, 191, 36, 0.45)');
          tipGlow.addColorStop(1, 'rgba(251, 191, 36, 0)');
          ctx.fillStyle = tipGlow;
          ctx.beginPath();
          ctx.arc(tip.x, tip.y, 16, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(tip.x, tip.y, 5, 0, Math.PI * 2);
          ctx.fillStyle = '#fef08a';
          ctx.fill();
          ctx.restore();
        }
        const wt =
          this.level === 'world' && !this.transition
            ? this.tina
            : (WORLD_NODES[this.worldNode] || WORLD_NODES.spain);
        this.drawTinaCursor(ctx, wt.x, wt.y, 0.85);
      }
      this.renderFxAndFloaters(ctx);
      ctx.restore();
    }

    // --------------------------- MAPA DE ESPAÑA ---------------------------
    renderSpain(ctx, scale, pivotX = W / 2, pivotY = H / 2) {
      ctx.save();
      if (scale !== 1) {
        ctx.translate(W / 2, H / 2);
        ctx.scale(scale, scale);
        ctx.translate(-pivotX, -pivotY);
      }

      this.drawSea(ctx);
      this.drawWaves(ctx);

      this.fillLand(ctx, SPAIN_SHAPES.africa, '#d4a24c', '#6b4414');
      this.fillLand(ctx, SPAIN_SHAPES.france, '#9fb2c6', '#3b4b5e');
      this.fillLand(ctx, SPAIN_SHAPES.portugal, '#8fbf6a', '#2b4a14');

      // España con degradado cálido
      const g = ctx.createLinearGradient(240, 100, 740, 450);
      g.addColorStop(0, '#f4c27a');
      g.addColorStop(0.55, '#e8a95a');
      g.addColorStop(1, '#c98a3e');
      this.fillLand(ctx, SPAIN_SHAPES.spain, g, '#6b3f0e', 3.4);

      // Pirineos sutiles en la frontera norte con Francia
      ctx.save();
      [
        [594, 98], [626, 102], [658, 105], [690, 107], [724, 110], [756, 112]
      ].forEach(([px, py], idx) => {
        const pw = idx % 2 === 0 ? 8 : 6.5;
        const ph = idx % 2 === 0 ? 10 : 8;
        ctx.fillStyle = 'rgba(120, 113, 108, 0.58)';
        ctx.beginPath();
        ctx.moveTo(px - pw, py + 3);
        ctx.lineTo(px, py - ph);
        ctx.lineTo(px + pw, py + 3);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
        ctx.beginPath();
        ctx.moveTo(px - pw * 0.45, py - ph * 0.35);
        ctx.lineTo(px, py - ph);
        ctx.lineTo(px + pw * 0.45, py - ph * 0.35);
        ctx.closePath();
        ctx.fill();
      });
      ctx.restore();

      // Islas Baleares (Mallorca, Menorca, Ibiza, Formentera)
      BALEARIC_ISLES.forEach((i) => {
        ctx.beginPath();
        ctx.ellipse(i.x, i.y, i.rx, i.ry, i.rot, 0, Math.PI * 2);
        ctx.fillStyle = '#e8b86b';
        ctx.fill();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = '#6b3f0e';
        ctx.stroke();
      });

      // Archipiélago Canario con doble marco cartográfico en el Atlántico suroeste
      ctx.save();
      ctx.fillStyle = 'rgba(7, 89, 133, 0.30)';
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.55)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(42, 334, 204, 112, 12);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.roundRect(46, 338, 196, 104, 9);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = 'bold 9.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(254, 240, 138, 0.90)';
      ctx.textAlign = 'center';
      ctx.fillText('ARCHIPIÉLAGO CANARIO', 144, 352);
      CANARIAS_ISLES.forEach((ci) => {
        ctx.beginPath();
        ctx.ellipse(ci.x, ci.y, ci.rx, ci.ry, ci.rot, 0, Math.PI * 2);
        ctx.fillStyle = '#c98a3e';
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = '#6b3f0e';
        ctx.stroke();
      });
      ctx.restore();

      // Detalle sutil del Estrecho de Gibraltar
      ctx.save();
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.36)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(486, 354);
      ctx.quadraticCurveTo(520, 356, 558, 354);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.textAlign = 'center';
      ctx.font = 'italic bold 8.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(224, 242, 254, 0.72)';
      ctx.fillText('ESTRECHO DE GIBRALTAR', 522, 364);
      ctx.restore();

      // Rótulos geográficos
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = 'italic bold 13px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.fillText('MAR MEDITERRÁNEO', 838, 316);
      ctx.save();
      ctx.translate(108, 195);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText('OCÉANO ATLÁNTICO', 0, 0);
      ctx.restore();
      ctx.font = 'bold 12px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(15, 23, 42, 0.6)';
      ctx.fillText('ÁFRICA', 665, 434);
      ctx.fillStyle = 'rgba(107, 63, 14, 0.55)';
      ctx.font = 'bold 20px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('ESPAÑA', 544, 258);
      ctx.restore();

      // Rutas punteadas tenues hacia futuras expansiones europeas (Francia, Portugal)
      const futureEuropeKeys = Object.keys(EUROPE_FUTURE_NODES);
      for (let i = 0; i < futureEuropeKeys.length; i++) {
        const fk = futureEuropeKeys[i];
        const fn = EUROPE_FUTURE_NODES[fk];
        const anchorNode = SPAIN_NODES[fn.anchor];
        if (!anchorNode) continue;
        const steps = 6;
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          const omt = 1 - t;
          const cxDot = omt * omt * anchorNode.x + 2 * omt * t * fn.ctrl.x + t * t * fn.x;
          const cyDot = omt * omt * anchorNode.y + 2 * omt * t * fn.ctrl.y + t * t * fn.y;
          ctx.beginPath();
          ctx.arc(cxDot, cyDot, 2.5, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
          ctx.fill();
        }
      }

      // Caminos punteados
      for (let i = 0; i < this.edges.length; i++) this.drawEdge(ctx, i);

      // Camino dorado secreto Palma -> Ibiza Bonus
      const spainSecretUnlocked = this.displayUnlocked(SPAIN_SECRET_NODE.key);
      this.drawSecretPath(ctx, this.spainSecretEdge, spainSecretUnlocked);

      // Nodos de futuras expansiones europeas ("Próximamente")
      for (let i = 0; i < futureEuropeKeys.length; i++) {
        const fk = futureEuropeKeys[i];
        const fn = EUROPE_FUTURE_NODES[fk];
        const fDef = this.cityDef(fk);
        const shakeX = this.shake.key === fk ? Math.sin(this.time * 70) * 3 * (this.shake.t / 0.45) : 0;
        this.drawNode(ctx, fn.x + shakeX, fn.y, {
          locked: true,
          completed: false,
          number: fn.number,
          selected: this.hoverPreviewNode === fk || this.selectedLockedNode === fk,
          label: `${this.extractNameText(fDef.name, fk)} (???)`,
          sublabel: 'PRÓXIMAMENTE'
        });
      }

      // Nodos
      const effectiveSpainNode = this.getEffectiveNode(
        this.cursor,
        this.spainNavEdges,
        this.spainAllNodes,
        (cKey) => this.displayUnlocked(cKey)
      );
      const previewSpainNode = this.hoverPreviewNode || this.selectedLockedNode;
      const names = Object.keys(SPAIN_NODES);
      for (let i = 0; i < names.length; i++) {
        const key = names[i];
        const node = SPAIN_NODES[key];
        const def = this.cityDef(key);
        const unlocked = this.displayUnlocked(key);
        const fx = this.unlockFx[key];
        const shakeX = this.shake.key === key ? Math.sin(this.time * 70) * 3 * (this.shake.t / 0.45) : 0;
        const pop = fx && fx.t < 0.6 ? 1 + Math.sin((fx.t / 0.6) * Math.PI) * 0.55 : 1;
        this.drawNode(ctx, node.x + shakeX, node.y, {
          locked: !unlocked || !def.playable,
          completed: WorldProgress.isCompleted(key),
          relicCollected: WorldProgress.hasRelic(key),
          relicIcon: this.getCityRelicIcon(key),
          number: node.number,
          selected: (previewSpainNode ? previewSpainNode === key : effectiveSpainNode === key) && !this.anim,
          label: !def.playable ? `${def.name} (???)` : def.name,
          sublabel: !def.playable ? 'PRÓXIMAMENTE' : !unlocked ? 'Bloqueada' : null,
          scale: pop,
          fxT: fx ? fx.t : null
        });
      }

      // Nodo Secreto: Bonus Frenético (Ibiza)
      const spainSecShake =
        this.shake.key === SPAIN_SECRET_NODE.key
          ? Math.sin(this.time * 70) * 3 * (this.shake.t / 0.45)
          : 0;
      this.drawSecretNode(ctx, SPAIN_SECRET_NODE, {
        unlocked: spainSecretUnlocked,
        completed: WorldProgress.isSecretCompleted(SPAIN_SECRET_NODE.key),
        highScore: WorldProgress.getSecretHighScore(SPAIN_SECRET_NODE.key),
        selected:
          (previewSpainNode
            ? previewSpainNode === SPAIN_SECRET_NODE.key
            : effectiveSpainNode === SPAIN_SECRET_NODE.key) && !this.anim,
        hovered: this.hoverPreviewNode === SPAIN_SECRET_NODE.key,
        shakeX: spainSecShake,
        labelDx: -12,
        labelDy: -2
      });

      // La Tina en miniatura (cursor del mapa)
      const st = this.level === 'spain' && !this.transition ? this.tina : this.cursorPos('spain');
      this.drawTinaCursor(ctx, st.x, st.y, 1);
      this.renderFxAndFloaters(ctx);
      ctx.restore();
    }

    // --------------------------- MAPA DE ARGENTINA / LITORAL ---------------------------
    renderSouthAmerica(ctx, scale, pivotX = W / 2, pivotY = H / 2) {
      ctx.save();
      if (scale !== 1) {
        ctx.translate(W / 2, H / 2);
        ctx.scale(scale, scale);
        ctx.translate(-pivotX, -pivotY);
      }

      this.drawSea(ctx);
      this.drawWaves(ctx);

      // Mar Caribe turquesa brillante en el extremo norte (Venezuela)
      ctx.save();
      const caribGrad = ctx.createRadialGradient(426, 62, 14, 426, 68, 160);
      caribGrad.addColorStop(0, 'rgba(34, 211, 238, 0.52)');
      caribGrad.addColorStop(0.55, 'rgba(14, 165, 233, 0.24)');
      caribGrad.addColorStop(1, 'rgba(14, 165, 233, 0)');
      ctx.fillStyle = caribGrad;
      ctx.fillRect(260, 48, 340, 62);
      ctx.restore();

      // Masa continental norte (corredor sudamericano entre Venezuela, Chile y Argentina)
      this.fillLand(ctx, SA_SHAPES.southAmericaNorth, '#84b86a', '#2b4a14', 2.8);

      // Franja costera de playa caribeña dorada antes de Venezuela
      ctx.save();
      smoothClosedPath(ctx, SA_SHAPES.venezuela);
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#fde68a';
      ctx.stroke();
      ctx.restore();

      // Venezuela (extremo norte / costa del Caribe)
      const venGrad = ctx.createLinearGradient(354, 60, 496, 96);
      venGrad.addColorStop(0, '#34d399');
      venGrad.addColorStop(1, '#10b981');
      this.fillLand(ctx, SA_SHAPES.venezuela, venGrad, '#065f46', 2.6);

      // Chile (franja oeste del Pacífico)
      const chiGrad = ctx.createLinearGradient(322, 96, 404, 474);
      chiGrad.addColorStop(0, '#c08457');
      chiGrad.addColorStop(0.55, '#a17a53');
      chiGrad.addColorStop(1, '#94a3b8');
      this.fillLand(ctx, SA_SHAPES.chile, chiGrad, '#451a03', 2.6);

      this.fillLand(ctx, SA_SHAPES.uruguay, '#90b47c', '#2b4a14');

      // Litoral Argentino & Pampa Húmeda (verde-dorado celeste)
      const g = ctx.createLinearGradient(350, 98, 614, 476);
      g.addColorStop(0, '#86efac');
      g.addColorStop(0.55, '#4ade80');
      g.addColorStop(1, '#22c55e');
      this.fillLand(ctx, SA_SHAPES.argentina, g, '#14532d', 3.2);

      // Cordillera de los Andes (picos nevados entre Chile y Argentina)
      ctx.save();
      const andesPeaks = [
        [362, 126], [358, 158], [353, 192], [351, 226], [353, 260],
        [357, 296], [362, 332], [370, 368], [380, 404], [391, 438]
      ];
      andesPeaks.forEach(([px, py], idx) => {
        const wPeak = idx % 2 === 0 ? 10 : 8;
        const hPeak = idx % 2 === 0 ? 13 : 10;
        ctx.fillStyle = '#78716c';
        ctx.beginPath();
        ctx.moveTo(px - wPeak, py + hPeak * 0.6);
        ctx.lineTo(px, py - hPeak * 0.6);
        ctx.lineTo(px + wPeak, py + hPeak * 0.6);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.moveTo(px - wPeak * 0.45, py - hPeak * 0.05);
        ctx.lineTo(px, py - hPeak * 0.6);
        ctx.lineTo(px + wPeak * 0.45, py - hPeak * 0.05);
        ctx.closePath();
        ctx.fill();
      });
      ctx.restore();

      // Cauce del Río Paraná y Estuario del Río de la Plata
      ctx.save();
      const plataGrad = ctx.createRadialGradient(562, 268, 4, 566, 272, 34);
      plataGrad.addColorStop(0, 'rgba(56, 189, 248, 0.72)');
      plataGrad.addColorStop(1, 'rgba(14, 165, 233, 0)');
      ctx.fillStyle = plataGrad;
      ctx.beginPath();
      ctx.ellipse(566, 270, 30, 14, 0.35, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0284c7';
      smoothClosedPath(ctx, SA_SHAPES.parana);
      ctx.fill();
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();

      // Estrecho de Magallanes y silueta sutil de Islas Malvinas
      ctx.save();
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(392, 452);
      ctx.quadraticCurveTo(414, 446, 436, 450);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.65)';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      ctx.fillStyle = '#4ade80';
      ctx.strokeStyle = '#14532d';
      ctx.lineWidth = 1.6;
      [
        [516, 454, 7.5, 4.5, -0.15],
        [532, 450, 8.5, 5, 0.12]
      ].forEach(([mx, my, rx, ry, rot]) => {
        ctx.beginPath();
        ctx.ellipse(mx, my, rx, ry, rot, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
      ctx.restore();

      // Rótulos geográficos
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = 'bold 10px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(6, 78, 59, 0.78)';
      ctx.fillText('VENEZUELA', 426, 82);
      ctx.font = 'italic bold 11px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
      ctx.fillText('RÍO DE LA PLATA', 612, 286);
      ctx.font = 'italic bold 9.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('RÍO PARANÁ', 598, 178);
      ctx.font = 'bold 10.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(69, 26, 3, 0.76)';
      ctx.fillText('CHILE', 336, 300);
      ctx.font = 'italic bold 8.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(51, 65, 85, 0.85)';
      ctx.fillText('ANDES', 376, 316);
      ctx.font = 'bold 10.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(15, 23, 42, 0.66)';
      ctx.fillText('URUGUAY', 612, 232);
      ctx.fillStyle = 'rgba(20, 83, 45, 0.56)';
      ctx.font = 'bold 16px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('ARGENTINA', 442, 314);
      ctx.font = 'italic bold 9px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(20, 83, 45, 0.72)';
      ctx.fillText('PATAGONIA', 432, 386);
      ctx.fillStyle = 'rgba(224, 242, 254, 0.78)';
      ctx.fillText('TIERRA DEL FUEGO', 340, 474);
      ctx.fillText('ISLAS MALVINAS', 524, 470);
      ctx.restore();

      for (let i = 0; i < this.saEdges.length; i++) {
        this.drawEdge(ctx, i, this.saEdges[i]);
      }

      // Camino dorado secreto Rosario -> Cataratas del Iguazú Bonus
      const saSecretUnlocked = this.displayUnlocked(SA_SECRET_NODE.key);
      this.drawSecretPath(ctx, this.saSecretEdge, saSecretUnlocked);

      const effectiveSaNode = this.getEffectiveNode(
        this.saCursor,
        this.saNavEdges,
        this.saAllNodes,
        (cKey) => this.displayUnlocked(cKey)
      );
      const previewSaNode = this.hoverPreviewNode || this.selectedLockedNode;
      const names = Object.keys(SA_NODES);
      for (let i = 0; i < names.length; i++) {
        const key = names[i];
        const node = SA_NODES[key];
        const def = this.cityDef(key);
        const unlocked = this.displayUnlocked(key);
        const fx = this.unlockFx[key];
        const shakeX = this.shake.key === key ? Math.sin(this.time * 70) * 3 * (this.shake.t / 0.45) : 0;
        const pop = fx && fx.t < 0.6 ? 1 + Math.sin((fx.t / 0.6) * Math.PI) * 0.55 : 1;
        this.drawNode(ctx, node.x + shakeX, node.y, {
          locked: !unlocked || !def.playable,
          completed: WorldProgress.isCompleted(key),
          relicCollected: WorldProgress.hasRelic(key),
          relicIcon: this.getCityRelicIcon(key),
          number: node.number,
          selected: (previewSaNode ? previewSaNode === key : effectiveSaNode === key) && !this.anim,
          label: def.name,
          sublabel: !def.playable ? 'Próximamente' : (!unlocked ? 'Bloqueada' : null),
          scale: pop,
          fxT: fx ? fx.t : null
        });
      }

      // Nodo Secreto: Bonus Frenético (Cataratas del Iguazú)
      const saSecShake =
        this.shake.key === SA_SECRET_NODE.key
          ? Math.sin(this.time * 70) * 3 * (this.shake.t / 0.45)
          : 0;
      this.drawSecretNode(ctx, SA_SECRET_NODE, {
        unlocked: saSecretUnlocked,
        completed: WorldProgress.isSecretCompleted(SA_SECRET_NODE.key),
        highScore: WorldProgress.getSecretHighScore(SA_SECRET_NODE.key),
        selected:
          (previewSaNode
            ? previewSaNode === SA_SECRET_NODE.key
            : effectiveSaNode === SA_SECRET_NODE.key) && !this.anim,
        hovered: this.hoverPreviewNode === SA_SECRET_NODE.key,
        shakeX: saSecShake,
        labelDx: 92,
        labelDy: -30
      });

      const st = this.level === 'southamerica' && !this.transition ? this.tina : this.cursorPos('southamerica');
      this.drawTinaCursor(ctx, st.x, st.y, 1);
      this.renderFxAndFloaters(ctx);
      ctx.restore();
    }

    renderChile(ctx, zoom = 1, focusX = W / 2, focusY = H / 2) {
      ctx.save();
      if (zoom !== 1) {
        ctx.translate(W / 2, H / 2);
        ctx.scale(zoom, zoom);
        ctx.translate(-focusX, -focusY);
      }

      // Océano Pacífico Sur
      this.drawSea(ctx);
      this.drawWaves(ctx);

      // Sudamérica continental adyacente al Este (Chile unido al continente, nunca isla)
      const saEastG = ctx.createLinearGradient(590, 50, 960, 520);
      saEastG.addColorStop(0, '#c8b88a');
      saEastG.addColorStop(0.5, '#a8bf84');
      saEastG.addColorStop(1, '#7ea074');
      this.fillLand(ctx, CHILE_SHAPES.continentEast, saEastG, '#52525b', 2.2);

      // Territorio Chileno largo y angosto (Atacama norte -> Valle Central -> Fiordos del Sur)
      const chG = ctx.createLinearGradient(520, 54, 540, 500);
      chG.addColorStop(0, '#eab308');
      chG.addColorStop(0.24, '#d97706');
      chG.addColorStop(0.50, '#4ade80');
      chG.addColorStop(0.80, '#16a34a');
      chG.addColorStop(1, '#0d9488');
      this.fillLand(ctx, CHILE_SHAPES.mainland, chG, '#fef08a', 2.8);

      // Islas del sur / Chiloé / archipiélago austral
      ctx.save();
      ctx.fillStyle = '#15803d';
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.6;
      [
        [478, 396, 8, 16, 0.12],
        [468, 434, 6, 12, -0.15],
        [472, 466, 7, 13, 0.25],
        [496, 510, 14, 7, -0.1]
      ].forEach(([ix, iy, rx, ry, rot]) => {
        ctx.beginPath();
        ctx.ellipse(ix, iy, rx, ry, rot, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
      ctx.restore();

      // Cordillera de los Andes a lo largo de toda la frontera oriental de Chile
      ctx.save();
      const andesPts = [
        [604, 78], [606, 114], [600, 152], [596, 192], [590, 232],
        [582, 272], [572, 312], [558, 352], [542, 392], [528, 432], [518, 470]
      ];
      andesPts.forEach(([ax, ay], idx) => {
        const w = idx % 2 === 0 ? 15 : 12;
        const h = idx % 2 === 0 ? 18 : 14;
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.moveTo(ax - w, ay + h * 0.45);
        ctx.lineTo(ax, ay - h * 0.65);
        ctx.lineTo(ax + w, ay + h * 0.45);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.moveTo(ax, ay - h * 0.65);
        ctx.lineTo(ax - w * 0.44, ay - h * 0.1);
        ctx.lineTo(ax + w * 0.44, ay - h * 0.1);
        ctx.closePath();
        ctx.fill();
      });
      ctx.restore();

      // Recuadro oceánico de Isla de Pascua (Polinesia, Oeste en el Pacífico)
      ctx.save();
      ctx.fillStyle = 'rgba(7, 89, 133, 0.34)';
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.7)';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.roundRect(82, 234, 170, 134, 14);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Isla de Pascua (Rapa Nui)
      const rapG = ctx.createLinearGradient(118, 276, 216, 336);
      rapG.addColorStop(0, '#84cc16');
      rapG.addColorStop(1, '#3f6212');
      this.fillLand(ctx, CHILE_SHAPES.pascuaIsland, rapG, '#fef08a', 2.6);

      // Rótulos geográficos
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = 'italic bold 13px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(224, 242, 254, 0.72)';
      ctx.fillText('OCÉANO PACÍFICO', 280, 145);
      ctx.font = 'bold 10px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(254, 240, 138, 0.92)';
      ctx.fillText('RAPA NUI · 3.700 km OESTE', 167, 252);
      ctx.fillStyle = 'rgba(120, 53, 15, 0.85)';
      ctx.fillText('ATACAMA', 568, 86);
      ctx.font = 'italic bold 10.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(248, 250, 252, 0.90)';
      ctx.fillText('CORDILLERA DE LOS ANDES', 720, 255);
      ctx.font = 'bold 13px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(30, 41, 59, 0.45)';
      ctx.fillText('ARGENTINA / ALTIPLANO', 775, 165);
      ctx.font = 'bold 20px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(248, 250, 252, 0.30)';
      ctx.fillText('CHILE', 536, 398);
      ctx.restore();

      for (let i = 0; i < this.chileEdges.length; i++) {
        this.drawEdge(ctx, i, this.chileEdges[i]);
      }

      // Camino dorado secreto Santiago -> Torres del Paine Bonus (Patagonia Austral)
      const chileSecretUnlocked = this.displayUnlocked(CHILE_SECRET_NODE.key);
      this.drawSecretPath(ctx, this.chileSecretEdge, chileSecretUnlocked);

      const effectiveChileNode = this.getEffectiveNode(
        this.chileCursor,
        this.chileNavEdges,
        this.chileAllNodes,
        (cKey) => this.displayUnlocked(cKey)
      );
      const previewNode = this.hoverPreviewNode || this.selectedLockedNode;
      const names = Object.keys(CHILE_NODES);
      for (let i = 0; i < names.length; i++) {
        const key = names[i];
        const node = CHILE_NODES[key];
        const def = this.cityDef(key);
        const unlocked = this.displayUnlocked(key);
        const fx = this.unlockFx[key];
        const shakeX = this.shake.key === key ? Math.sin(this.time * 70) * 3 * (this.shake.t / 0.45) : 0;
        const pop = fx && fx.t < 0.6 ? 1 + Math.sin((fx.t / 0.6) * Math.PI) * 0.55 : 1;
        this.drawNode(ctx, node.x + shakeX, node.y, {
          locked: !unlocked || !def.playable,
          completed: WorldProgress.isCompleted(key),
          relicCollected: WorldProgress.hasRelic(key),
          relicIcon: this.getCityRelicIcon(key),
          number: node.number,
          selected: (previewNode ? previewNode === key : effectiveChileNode === key) && !this.anim,
          label: def.name,
          sublabel: !def.playable ? 'Próximamente' : (!unlocked ? 'Bloqueada' : null),
          labelDx: key === 'chile_santiago' ? 68 : key === 'chile_vina' ? -66 : 0,
          labelDy: key === 'chile_santiago' ? -10 : key === 'chile_vina' ? -14 : 0,
          scale: pop,
          fxT: fx ? fx.t : null
        });
      }

      // Nodo Secreto: Bonus Frenético (Torres del Paine · Patagonia Austral)
      const chileSecShake =
        this.shake.key === CHILE_SECRET_NODE.key
          ? Math.sin(this.time * 70) * 3 * (this.shake.t / 0.45)
          : 0;
      this.drawSecretNode(ctx, CHILE_SECRET_NODE, {
        unlocked: chileSecretUnlocked,
        completed: WorldProgress.isSecretCompleted(CHILE_SECRET_NODE.key),
        highScore: WorldProgress.getSecretHighScore(CHILE_SECRET_NODE.key),
        selected:
          (previewNode
            ? previewNode === CHILE_SECRET_NODE.key
            : effectiveChileNode === CHILE_SECRET_NODE.key) && !this.anim,
        hovered: this.hoverPreviewNode === CHILE_SECRET_NODE.key,
        shakeX: chileSecShake,
        labelDx: 108,
        labelDy: -38
      });

      const st = this.level === 'chile' && !this.transition ? this.tina : this.cursorPos('chile');
      this.drawTinaCursor(ctx, st.x, st.y, 1);
      this.renderFxAndFloaters(ctx);
      ctx.restore();
    }

    // --------------------- NIVEL 3: SUBMAPA DE ZONAS POR CIUDAD ---------------------
    renderCitySubmap(ctx, cityKey, scale = 1) {
      const sub = CITY_SUBMAPS[cityKey] || CITY_SUBMAPS.barcelona;
      const edges = this.cityEdges[cityKey] || [];
      ctx.save();
      if (scale !== 1) {
        ctx.translate(W / 2, H / 2);
        ctx.scale(scale, scale);
        ctx.translate(-W / 2, -H / 2);
      }

      // Fondo geográfico propio de cada ciudad
      if (cityKey === 'palma' || cityKey === 'canarias' || cityKey === 'chile_pascua') {
        const sg = ctx.createLinearGradient(0, 0, 0, H);
        sg.addColorStop(0, sub.seaColorTop);
        sg.addColorStop(1, sub.seaColorBottom);
        ctx.fillStyle = sg;
        ctx.fillRect(0, 0, W, H);
        this.drawWaves(ctx);
      } else if (cityKey === 'chile_atacama') {
        const dg = ctx.createLinearGradient(0, 50, W, H);
        dg.addColorStop(0, '#f0d4a4');
        dg.addColorStop(0.55, '#dfa872');
        dg.addColorStop(1, '#c87e4b');
        ctx.fillStyle = dg;
        ctx.fillRect(0, 0, W, H);
      } else {
        ctx.fillStyle = sub.bgFill || '#efe3c6';
        ctx.fillRect(0, 0, W, H);
        // Trama urbana suave estilo mapa ilustrado (suprimida en mapas cartográficos dedicados)
        if (
          cityKey !== 'barcelona' &&
          cityKey !== 'madrid' &&
          cityKey !== 'buenosaires' &&
          cityKey !== 'rosario' &&
          cityKey !== 'cordoba' &&
          cityKey !== 'ushuaia' &&
          cityKey !== 'chile_santiago' &&
          cityKey !== 'chile_vina'
        ) {
          ctx.save();
          ctx.strokeStyle = sub.gridColor || 'rgba(148, 163, 184, 0.25)';
          ctx.lineWidth = 1.4;
          for (let gx = 40; gx < W; gx += 64) {
            ctx.beginPath();
            ctx.moveTo(gx, 52);
            ctx.lineTo(gx - 28, H - 52);
            ctx.stroke();
          }
          for (let gy = 82; gy < H - 40; gy += 56) {
            ctx.beginPath();
            ctx.moveTo(0, gy);
            ctx.lineTo(W, gy + 14);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // Costa / Ríos / Islas / Parques
      if (sub.coastPoly) {
        const seaG = Array.isArray(sub.seaGrad) && sub.seaGrad.length === 4
          ? ctx.createLinearGradient(sub.seaGrad[0], sub.seaGrad[1], sub.seaGrad[2], sub.seaGrad[3])
          : sub.fluvialRiver
          ? ctx.createLinearGradient(650, 80, 960, 440)
          : ctx.createLinearGradient(0, 315, 0, H);
        seaG.addColorStop(0, sub.seaColorTop || '#38bdf8');
        if (sub.fluvialRiver && sub.seaColorMid) {
          seaG.addColorStop(0.55, sub.seaColorMid);
        }
        seaG.addColorStop(1, sub.seaColorBottom || '#0369a1');
        this.fillLand(ctx, sub.coastPoly, seaG, sub.coastStroke || '#f59e0b', 3.4);

        if (sub.fluvialRiver) {
          ctx.save();
          smoothClosedPath(ctx, sub.coastPoly);
          ctx.clip();
          ctx.strokeStyle = 'rgba(224, 242, 254, 0.22)';
          ctx.lineWidth = 1.6;
          for (let ry = 40; ry <= H + 20; ry += 44) {
            const xOff = Math.sin(ry * 0.018 + (this.time || 0) * 1.1) * 12;
            ctx.beginPath();
            ctx.moveTo(695 + xOff, ry);
            ctx.quadraticCurveTo(760 + xOff, ry - 18, 808 + xOff, ry - 32);
            ctx.stroke();
          }
          ctx.restore();
        }

        if (Array.isArray(sub.deltaIslands)) {
          sub.deltaIslands.forEach((disl) => {
            const ig = ctx.createLinearGradient(790, 90, 940, 420);
            ig.addColorStop(0, disl.fillTop || '#4ade80');
            ig.addColorStop(1, disl.fillBottom || '#15803d');
            this.fillLand(ctx, disl.poly, ig, disl.stroke || '#a38654', 2.4);

            // Copa sutil de vegetación en islas del Delta
            ctx.save();
            smoothClosedPath(ctx, disl.poly);
            ctx.clip();
            ctx.fillStyle = 'rgba(20, 83, 45, 0.26)';
            ctx.beginPath();
            ctx.arc((disl.labelX || 870) - 18, (disl.labelY || 220) - 24, 24, 0, Math.PI * 2);
            ctx.arc((disl.labelX || 870) + 14, (disl.labelY || 220) + 18, 28, 0, Math.PI * 2);
            ctx.fill();
            if (disl.label) {
              ctx.textAlign = 'center';
              ctx.font = 'bold 9px "Segoe UI", system-ui, sans-serif';
              ctx.fillStyle = 'rgba(240, 253, 244, 0.85)';
              ctx.fillText(disl.label, disl.labelX || 870, (disl.labelY || 220) + 3);
            }
            ctx.restore();
          });
        }

        ctx.save();
        ctx.textAlign = sub.coastLabelAlign || 'start';
        ctx.fillStyle = sub.fluvialRiver ? 'rgba(248, 250, 252, 0.86)' : 'rgba(255,255,255,0.68)';
        ctx.font = 'italic bold 13px "Segoe UI", system-ui, sans-serif';
        if (sub.fluvialRiver) {
          ctx.shadowColor = 'rgba(15, 23, 42, 0.45)';
          ctx.shadowBlur = 4;
        }
        ctx.fillText(sub.coastLabel || 'MAR MEDITERRÁNEO', sub.coastLabelX || 760, sub.coastLabelY || 412);
        ctx.restore();
      }

      if (sub.islandPoly) {
        if (cityKey === 'chile_pascua') {
          ctx.save();
          smoothClosedPath(ctx, sub.islandPoly);
          ctx.lineWidth = 14;
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
          ctx.stroke();
          ctx.lineWidth = 7;
          ctx.strokeStyle = 'rgba(224, 242, 254, 0.78)';
          ctx.stroke();
          ctx.restore();
          const rg = ctx.createLinearGradient(170, 125, 825, 395);
          rg.addColorStop(0, '#84cc16');
          rg.addColorStop(0.55, '#65a30d');
          rg.addColorStop(1, '#3f6212');
          this.fillLand(ctx, sub.islandPoly, rg, '#fde047', 2.8);
        } else if (cityKey === 'palma') {
          ctx.save();
          smoothClosedPath(ctx, sub.islandPoly);
          ctx.lineWidth = 14;
          ctx.strokeStyle = 'rgba(103, 232, 249, 0.48)';
          ctx.stroke();
          ctx.lineWidth = 6;
          ctx.strokeStyle = 'rgba(240, 249, 255, 0.72)';
          ctx.stroke();
          ctx.restore();
          const ig = ctx.createLinearGradient(160, 108, 790, 405);
          ig.addColorStop(0, '#ead49d');
          ig.addColorStop(0.55, '#e2be78');
          ig.addColorStop(1, '#cf9d52');
          this.fillLand(ctx, sub.islandPoly, ig, '#78350f', 3.0);
        } else {
          const ig = ctx.createLinearGradient(120, 110, 820, 360);
          ig.addColorStop(0, '#f4c27a');
          ig.addColorStop(1, '#d99b4e');
          this.fillLand(ctx, sub.islandPoly, ig, '#78350f', 3.2);
        }
      }

      if (Array.isArray(sub.islands) && cityKey !== 'canarias') {
        sub.islands.forEach((isl) => {
          ctx.save();
          ctx.beginPath();
          ctx.ellipse(isl.x, isl.y, isl.rx, isl.ry, isl.rot, 0, Math.PI * 2);
          ctx.fillStyle = isl.fill;
          ctx.fill();
          ctx.lineWidth = 3;
          ctx.strokeStyle = isl.stroke;
          ctx.stroke();
          ctx.font = 'bold 10px "Segoe UI", system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = 'rgba(15, 23, 42, 0.7)';
          ctx.fillText(isl.label, isl.x, isl.y + isl.ry + 14);
          ctx.restore();
        });
      }

      if (cityKey === 'barcelona') {
        this.renderBarcelonaTerrain(ctx);
      } else if (cityKey === 'madrid') {
        this.renderMadridTerrain(ctx);
      } else if (cityKey === 'palma') {
        this.renderPalmaTerrain(ctx);
      } else if (cityKey === 'canarias') {
        this.renderCanariasTerrain(ctx);
      } else if (cityKey === 'buenosaires') {
        this.renderBuenosAiresTerrain(ctx);
      } else if (cityKey === 'rosario') {
        this.renderRosarioTerrain(ctx);
      } else if (cityKey === 'cordoba') {
        this.renderCordobaTerrain(ctx);
      }

      if (Array.isArray(sub.parkPolys)) {
        sub.parkPolys.forEach((poly) => {
          this.fillLand(ctx, poly, '#86efac', '#16a34a', 2.2);
        });
      }

      if (sub.pondEllipse) {
        const pe = sub.pondEllipse;
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(pe.x, pe.y, pe.rx, pe.ry, pe.rot, 0, Math.PI * 2);
        ctx.fillStyle = '#38bdf8';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#0284c7';
        ctx.stroke();
        ctx.restore();
      }

      if (Array.isArray(sub.riverWaypoints)) {
        ctx.save();
        ctx.beginPath();
        sub.riverWaypoints.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 22;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.restore();
      }

      // Título ambiental discreto de la región
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = 'bold 14px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = cityKey === 'palma' || cityKey === 'canarias' || cityKey === 'chile_pascua'
        ? 'rgba(255, 255, 255, 0.80)'
        : cityKey === 'ushuaia'
        ? 'rgba(15, 23, 42, 0.62)'
        : cityKey === 'chile_atacama'
        ? 'rgba(120, 53, 15, 0.78)'
        : 'rgba(107, 63, 14, 0.56)';
      ctx.fillText(sub.title, W * 0.5, 86);
      ctx.restore();

      if (cityKey === 'ushuaia') {
        this.renderUshuaiaTerrain(ctx);
      } else if (isChileCityTag(cityKey)) {
        this.renderChileSubmapTerrain(ctx, cityKey);
      }

      // Rutas punteadas entre zonas (ocultas hacia zonas aún bloqueadas hasta su desbloqueo)
      for (let i = 0; i < edges.length; i++) {
        const e = edges[i];
        const aUnl = this.displayZoneUnlocked(cityKey, e.a);
        const bUnl = this.displayZoneUnlocked(cityKey, e.b);
        const isAnim = this.anim && this.anim.scope === 'city' && this.anim.city === cityKey && this.anim.edgeIdx === i && this.anim.phase === 1;
        const mode = isAnim ? 'anim' : (aUnl && bUnl ? 'full' : 'hidden');
        this.drawEdge(ctx, i, e, mode);
      }

      // 4 Nodos de Zona
      const effectiveZone = this.getEffectiveNode(
        this.zoneCursor,
        edges,
        sub.nodes,
        (zn) => this.displayZoneUnlocked(cityKey, zn)
      );
      for (let z = 1; z <= 4; z++) {
        const node = sub.nodes[z];
        const unlocked = this.displayZoneUnlocked(cityKey, z);
        const completed = WorldProgress.isZoneCompleted(cityKey, z);
        const fxKey = `zone:${cityKey}:${z}`;
        const fx = this.unlockFx[fxKey];
        const shakeX = this.shake.key === fxKey ? Math.sin(this.time * 70) * 3 * (this.shake.t / 0.45) : 0;
        const pop = fx && fx.t < 0.6 ? 1 + Math.sin((fx.t / 0.6) * Math.PI) * 0.55 : 1;
        const bestScore = WorldProgress.getZoneHighScore(cityKey, z);

        this.drawNode(ctx, node.x + shakeX, node.y, {
          locked: !unlocked,
          completed: unlocked && completed,
          number: z,
          icon: unlocked ? node.icon : null,
          selected: effectiveZone === z && !this.anim,
          label: unlocked ? this.getZoneDisplayName(cityKey, z) : '???',
          sublabel: unlocked && bestScore > 0 ? `🏆 ${bestScore}` : null,
          sublabelColor: null,
          borderColor: null,
          labelDx: node.labelDx || 0,
          labelDy: node.labelDy || 0,
          scale: pop,
          fxT: fx ? fx.t : null,
          radius: 19
        });
      }

      if (cityKey === 'barcelona') {
        this.renderBarcelonaOverlay(ctx);
      } else if (cityKey === 'madrid') {
        this.renderMadridOverlay(ctx);
      } else if (cityKey === 'palma') {
        this.renderPalmaOverlay(ctx);
      } else if (cityKey === 'canarias') {
        this.renderCanariasOverlay(ctx);
      } else if (cityKey === 'buenosaires') {
        this.renderBuenosAiresOverlay(ctx);
      } else if (cityKey === 'rosario') {
        this.renderRosarioOverlay(ctx);
      } else if (cityKey === 'cordoba') {
        this.renderCordobaOverlay(ctx);
      } else if (cityKey === 'ushuaia') {
        this.renderUshuaiaOverlay(ctx);
      } else if (isChileCityTag(cityKey)) {
        this.renderChileSubmapOverlay(ctx, cityKey);
      }
      const st = this.level === 'city' && !this.transition ? this.tina : this.zoneCursorPos(cityKey);
      this.drawTinaCursor(ctx, st.x, st.y, 1);
      this.renderFxAndFloaters(ctx);
      ctx.restore();
    }

    renderBarcelonaTerrain(ctx) {
      const bcn = CITY_SUBMAPS.barcelona;
      const t = this.time || 0;
      ctx.save();

      // 1. Llano urbano de Barcelona (Eixample + Ciutat Vella + Gràcia) con trama ortogonal orientada a la costa
      const cityPlain = P([
        [130, 260], [292, 186], [492, 134], [610, 114], [786, 86], [858, 174],
        [790, 224], [724, 270], [660, 310], [618, 342], [622, 374], [588, 392],
        [554, 372], [528, 380], [494, 408], [412, 418], [336, 336], [254, 354],
        [184, 434], [126, 346]
      ]);
      const plainGrad = ctx.createLinearGradient(220, 130, 740, 390);
      plainGrad.addColorStop(0, '#f4e7c8');
      plainGrad.addColorStop(0.55, '#ebd8b0');
      plainGrad.addColorStop(1, '#dfc48e');
      this.fillLand(ctx, cityPlain, plainGrad, 'rgba(139, 94, 52, 0.45)', 1.8);

      // Cuadrícula característica del Eixample (manzanas ochavadas orientadas paralelo al mar)
      ctx.save();
      smoothClosedPath(ctx, cityPlain);
      ctx.clip();
      ctx.save();
      ctx.translate(490, 250);
      ctx.rotate(-0.56);
      ctx.strokeStyle = 'rgba(139, 94, 52, 0.22)';
      ctx.lineWidth = 1.25;
      for (let gx = -380; gx <= 380; gx += 20) {
        ctx.beginPath();
        ctx.moveTo(gx, -280);
        ctx.lineTo(gx, 280);
        ctx.stroke();
      }
      for (let gy = -280; gy <= 280; gy += 20) {
        ctx.beginPath();
        ctx.moveTo(-380, gy);
        ctx.lineTo(380, gy);
        ctx.stroke();
      }
      // Manzanas resaltadas del Eixample (suaves bloques terracota 16-bit)
      ctx.fillStyle = 'rgba(217, 119, 6, 0.11)';
      for (let bx = -160; bx <= 180; bx += 40) {
        for (let by = -80; by <= 80; by += 40) {
          ctx.fillRect(bx + 3, by + 3, 14, 14);
        }
      }
      ctx.restore();

      // Trama medieval cálida de Ciutat Vella / Barri Gòtic
      ctx.fillStyle = 'rgba(180, 83, 9, 0.16)';
      ctx.beginPath();
      ctx.ellipse(462, 310, 56, 36, -0.35, 0, Math.PI * 2);
      ctx.fill();

      // Eje emblemático de la Avinguda Diagonal cortando el Eixample de ONO a ESE
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 7.4;
      ctx.beginPath();
      ctx.moveTo(164, 212);
      ctx.lineTo(748, 282);
      ctx.stroke();
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 4.0;
      ctx.stroke();

      // Gran Via de les Corts Catalanes + Passeig de Gràcia
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.50)';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(270, 326);
      ctx.lineTo(742, 232);
      ctx.moveTo(476, 304);
      ctx.lineTo(426, 206);
      ctx.stroke();

      // Parc de la Ciutadella junto al frente marítimo
      ctx.fillStyle = 'rgba(34, 197, 94, 0.56)';
      ctx.strokeStyle = '#15803d';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(538, 294, 48, 32, 6);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // 2. Serra de Collserola (cordillera verde al Noroeste con el Tibidabo en lo alto)
      const collGrad = ctx.createLinearGradient(80, 52, 460, 260);
      collGrad.addColorStop(0, '#166534');
      collGrad.addColorStop(0.55, '#22c55e');
      collGrad.addColorStop(1, '#4ade80');
      this.fillLand(ctx, bcn.collserolaPoly, collGrad, '#14532d', 2.4);

      // Relieve serrano y arboleda de Collserola
      const collPeaks = [
        { x: 96, y: 176, w: 96, h: 48 },
        { x: 224, y: 158, w: 120, h: 62 }, // Cumbre Tibidabo
        { x: 356, y: 122, w: 108, h: 46 },
        { x: 504, y: 106, w: 98, h: 38 }
      ];
      collPeaks.forEach((pk) => {
        ctx.fillStyle = 'rgba(20, 83, 45, 0.44)';
        ctx.beginPath();
        ctx.moveTo(pk.x - pk.w * 0.5, pk.y);
        ctx.lineTo(pk.x, pk.y - pk.h);
        ctx.lineTo(pk.x + pk.w * 0.5, pk.y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(134, 239, 172, 0.30)';
        ctx.beginPath();
        ctx.moveTo(pk.x, pk.y - pk.h);
        ctx.lineTo(pk.x + pk.w * 0.5, pk.y);
        ctx.lineTo(pk.x + pk.w * 0.08, pk.y);
        ctx.closePath();
        ctx.fill();
      });

      // 3. Montaña verde de Montjuïc al Suroeste junto al mar
      const montGrad = ctx.createLinearGradient(258, 336, 405, 424);
      montGrad.addColorStop(0, '#4ade80');
      montGrad.addColorStop(0.6, '#16a34a');
      montGrad.addColorStop(1, '#14532d');
      this.fillLand(ctx, bcn.montjuicPoly, montGrad, '#14532d', 2.4);
      // Curva de nivel de cumbre de Montjuïc
      ctx.fillStyle = 'rgba(134, 239, 172, 0.34)';
      ctx.beginPath();
      ctx.ellipse(326, 376, 42, 20, -0.18, 0, Math.PI * 2);
      ctx.fill();

      // 4. Río Besòs delimitando el Noreste hasta su desembocadura en el Mediterráneo
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(762, 54);
      ctx.quadraticCurveTo(806, 114, 868, 178);
      ctx.strokeStyle = '#0369a1';
      ctx.lineWidth = 11;
      ctx.stroke();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 6.5;
      ctx.stroke();
      ctx.restore();

      // 5. Río Llobregat delimitando el Suroeste hasta su delta
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(82, 232);
      ctx.bezierCurveTo(108, 316, 152, 392, 236, 514);
      ctx.strokeStyle = '#0369a1';
      ctx.lineWidth = 12;
      ctx.stroke();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.restore();

      // 6. Franja dorada de playas (Barceloneta -> Port Olímpic -> Bogatell) + Puerto y Espigones
      ctx.save();
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(576, 384);
      ctx.quadraticCurveTo(618, 372, 622, 342);
      ctx.quadraticCurveTo(712, 286, 858, 180);
      ctx.stroke();

      // Espigones y muelles del Port de Barcelona + Port Vell + Port Olímpic
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      // Dique del Port de Barcelona frente a Montjuïc
      ctx.moveTo(394, 424);
      ctx.lineTo(446, 444);
      ctx.lineTo(522, 418);
      ctx.lineTo(548, 386);
      // Espigones del frente marítimo (Barceloneta / Port Olímpic / Fòrum)
      ctx.moveTo(646, 326);
      ctx.lineTo(668, 344);
      ctx.moveTo(714, 282);
      ctx.lineTo(738, 300);
      ctx.moveTo(796, 224);
      ctx.lineTo(824, 240);
      ctx.stroke();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // Olas suaves del Mar Mediterráneo al Sureste
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.34)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 6; i++) {
        const wx = 660 + (i % 3) * 94 + Math.sin(t * 1.4 + i) * 7;
        const wy = 285 + Math.floor(i / 3) * 86 + (i % 2) * 26;
        ctx.beginPath();
        ctx.moveTo(wx - 18, wy);
        ctx.quadraticCurveTo(wx, wy - 4, wx + 18, wy);
        ctx.stroke();
      }
      ctx.restore();
      ctx.restore();
    }

    renderBarcelonaOverlay(ctx) {
      ctx.save();
      // Mini Sagrada Família 16-bit junto al Nodo 4 (4 torres ahusadas + torre central con estrella dorada)
      const sfx = 668;
      const sfy = 228;
      ctx.fillStyle = '#e7c697';
      ctx.strokeStyle = '#5c3a14';
      ctx.lineWidth = 1.3;
      ctx.fillRect(sfx - 16, sfy - 10, 32, 16);
      ctx.strokeRect(sfx - 16, sfy - 10, 32, 16);
      [-12, -5, 5, 12].forEach((dx, idx) => {
        const th = idx === 1 || idx === 2 ? 26 : 21;
        ctx.beginPath();
        ctx.moveTo(sfx + dx - 3, sfy - 9);
        ctx.lineTo(sfx + dx, sfy - 9 - th);
        ctx.lineTo(sfx + dx + 3, sfy - 9);
        ctx.closePath();
        ctx.fillStyle = '#d9b37c';
        ctx.fill();
        ctx.stroke();
      });
      // Torre central de Jesús con estrella brillante
      ctx.beginPath();
      ctx.moveTo(sfx - 4, sfy - 10);
      ctx.lineTo(sfx, sfy - 42);
      ctx.lineTo(sfx + 4, sfy - 10);
      ctx.closePath();
      ctx.fillStyle = '#f3d8a8';
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(sfx, sfy - 44, 3.2, 0, Math.PI * 2);
      ctx.fill();

      // Mini Parc Güell (banco ondulado de trencadís multicolor junto a Collserola)
      const pgCols = ['#38bdf8', '#facc15', '#f43f5e', '#4ade80', '#f97316'];
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = pgCols[i];
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 0.9;
        ctx.fillRect(354 + i * 7, 146 + (i % 2) * 3, 6, 8);
        ctx.strokeRect(354 + i * 7, 146 + (i % 2) * 3, 6, 8);
      }

      // Mini Torre Glòries (torre acristalada azul-roja junto a Diagonal hacia el frente marítimo)
      const tgx = 708;
      const tgy = 264;
      const tgGrad = ctx.createLinearGradient(tgx - 5, tgy - 30, tgx + 5, tgy);
      tgGrad.addColorStop(0, '#38bdf8');
      tgGrad.addColorStop(0.55, '#0284c7');
      tgGrad.addColorStop(1, '#dc2626');
      ctx.fillStyle = tgGrad;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(tgx - 5, tgy);
      ctx.lineTo(tgx - 5, tgy - 22);
      ctx.quadraticCurveTo(tgx, tgy - 36, tgx + 5, tgy - 22);
      ctx.lineTo(tgx + 5, tgy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Mini Castell de Montjuïc + Teleférico del Port
      ctx.fillStyle = '#d6c29f';
      ctx.strokeStyle = '#5c3a14';
      ctx.lineWidth = 1.3;
      ctx.fillRect(310, 358, 22, 11);
      ctx.strokeRect(310, 358, 22, 11);
      ctx.fillRect(313, 353, 5, 5);
      ctx.fillRect(324, 353, 5, 5);
      // Cable y cabina roja del teleférico de Montjuïc al puerto
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(332, 362);
      ctx.lineTo(506, 392);
      ctx.stroke();
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(420, 376, 7, 6);

      // Mini Templo del Tibidabo en la cima de Collserola
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.2;
      ctx.fillRect(216, 126, 16, 10);
      ctx.strokeRect(216, 126, 16, 10);
      ctx.beginPath();
      ctx.moveTo(220, 126);
      ctx.lineTo(224, 114);
      ctx.lineTo(228, 126);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Rótulos cartográficos claros de Barcelona sin superposición
      ctx.textAlign = 'center';
      ctx.font = 'bold 9.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#f0fdf4';
      ctx.strokeStyle = '#14532d';
      ctx.lineWidth = 2.6;
      ctx.strokeText('SERRA DE COLLSEROLA', 164, 106);
      ctx.fillText('SERRA DE COLLSEROLA', 164, 106);
      ctx.strokeText('TIBIDABO', 224, 152);
      ctx.fillText('TIBIDABO', 224, 152);

      ctx.strokeText('MONTJUÏC', 322, 392);
      ctx.fillText('MONTJUÏC', 322, 392);

      ctx.font = 'italic bold 9.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#0c4a6e';
      ctx.save();
      ctx.translate(822, 114);
      ctx.rotate(0.72);
      ctx.fillText('RÍO BESÒS', 0, 0);
      ctx.restore();

      ctx.save();
      ctx.translate(132, 356);
      ctx.rotate(1.06);
      ctx.fillText('RÍO LLOBREGAT', 0, 0);
      ctx.restore();

      ctx.font = 'bold 9px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#78350f';
      ctx.fillText('EIXAMPLE', 332, 266);
      ctx.save();
      ctx.translate(274, 218);
      ctx.rotate(0.12);
      ctx.fillText('AV. DIAGONAL', 0, 0);
      ctx.restore();

      ctx.fillStyle = '#0f172a';
      ctx.fillText('TORRE GLÒRIES', 754, 272);

      ctx.font = 'italic bold 9px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#e0f2fe';
      ctx.fillText('PORT DE BARCELONA', 466, 444);
      ctx.restore();
    }

    renderMadridTerrain(ctx) {
      const mad = CITY_SUBMAPS.madrid;
      ctx.save();

      // 1. Sierra de Guadarrama nevada al Noroeste (horizonte serrano de la Comunidad de Madrid)
      const guadPeaks = [
        { x: 56, y: 122, w: 112, h: 52 },
        { x: 158, y: 114, w: 132, h: 64 },
        { x: 266, y: 112, w: 116, h: 54 },
        { x: 368, y: 114, w: 102, h: 42 }
      ];
      guadPeaks.forEach((pk) => {
        ctx.fillStyle = 'rgba(100, 116, 139, 0.44)';
        ctx.beginPath();
        ctx.moveTo(pk.x - pk.w * 0.5, pk.y);
        ctx.lineTo(pk.x, pk.y - pk.h);
        ctx.lineTo(pk.x + pk.w * 0.5, pk.y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(248, 250, 252, 0.86)';
        ctx.beginPath();
        ctx.moveTo(pk.x - pk.w * 0.25, pk.y - pk.h * 0.50);
        ctx.lineTo(pk.x, pk.y - pk.h);
        ctx.lineTo(pk.x + pk.w * 0.25, pk.y - pk.h * 0.50);
        ctx.lineTo(pk.x + pk.w * 0.08, pk.y - pk.h * 0.42);
        ctx.lineTo(pk.x - pk.w * 0.08, pk.y - pk.h * 0.56);
        ctx.closePath();
        ctx.fill();
      });

      // 2. Núcleo urbano de Madrid con trama de calles recortada al Este del Manzanares
      const urbGrad = ctx.createLinearGradient(230, 110, 880, 445);
      urbGrad.addColorStop(0, '#f5e7c9');
      urbGrad.addColorStop(0.55, '#edd9b1');
      urbGrad.addColorStop(1, '#e1c58f');
      this.fillLand(ctx, mad.urbanPoly, urbGrad, '#8b5e34', 2.2);

      ctx.save();
      smoothClosedPath(ctx, mad.urbanPoly);
      ctx.clip();
      // Trama ortogonal del Ensanche / Barrio de Salamanca + Centro
      ctx.strokeStyle = 'rgba(139, 94, 52, 0.17)';
      ctx.lineWidth = 1.1;
      for (let gx = 232; gx <= 888; gx += 24) {
        ctx.beginPath();
        ctx.moveTo(gx, 100);
        ctx.lineTo(gx, 460);
        ctx.stroke();
      }
      for (let gy = 110; gy <= 454; gy += 22) {
        ctx.beginPath();
        ctx.moveTo(220, gy);
        ctx.lineTo(900, gy);
        ctx.stroke();
      }

      // Eje vertical monumental: Paseo de la Castellana -> Paseo de Recoletos -> Paseo del Prado
      ctx.strokeStyle = 'rgba(71, 85, 105, 0.44)';
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.moveTo(586, 66);
      ctx.lineTo(586, 456);
      ctx.stroke();
      ctx.strokeStyle = '#86efac';
      ctx.lineWidth = 3.2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(586, 72);
      ctx.lineTo(586, 450);
      ctx.stroke();
      ctx.setLineDash([]);

      // Gran Vía / Calle de Alcalá (eje horizontal Palacio -> Sol -> Cibeles -> Puerta de Alcalá)
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.48)';
      ctx.lineWidth = 6.2;
      ctx.beginPath();
      ctx.moveTo(280, 184);
      ctx.quadraticCurveTo(432, 224, 586, 224);
      ctx.lineTo(862, 204);
      ctx.stroke();

      // Rotonda de Plaza de Cibeles en el cruce Castellana / Alcalá
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(586, 224, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Calle Mayor (Palacio -> Plaza Mayor -> Sol) y Ronda de Atocha
      ctx.strokeStyle = 'rgba(180, 83, 9, 0.36)';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(278, 206);
      ctx.quadraticCurveTo(342, 316, 468, 256);
      ctx.quadraticCurveTo(532, 342, 586, 388);
      ctx.stroke();
      ctx.restore();

      // 3. Casa de Campo: extensa masa verde forestal al Oeste con lago y copas de árboles
      const cdcGrad = ctx.createLinearGradient(24, 165, 210, 395);
      cdcGrad.addColorStop(0, '#4ade80');
      cdcGrad.addColorStop(0.55, '#22c55e');
      cdcGrad.addColorStop(1, '#15803d');
      this.fillLand(ctx, mad.casaDeCampoPoly, cdcGrad, '#14532d', 2.4);
      ctx.fillStyle = 'rgba(20, 83, 45, 0.38)';
      [
        [68, 222, 16], [116, 204, 18], [156, 242, 15], [76, 318, 17], [134, 342, 16], [166, 304, 14]
      ].forEach(([tx, ty, tr]) => {
        ctx.beginPath();
        ctx.arc(tx, ty, tr, 0, Math.PI * 2);
        ctx.fill();
      });
      // Lago de la Casa de Campo
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#0369a1';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(122, 294, 22, 10, 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 4. Parque del Retiro al Este (jardines geométricos, paseos dorados y arboleda)
      const retGrad = ctx.createLinearGradient(644, 210, 842, 392);
      retGrad.addColorStop(0, '#86efac');
      retGrad.addColorStop(0.55, '#4ade80');
      retGrad.addColorStop(1, '#16a34a');
      this.fillLand(ctx, mad.retiroPoly, retGrad, '#15803d', 2.4);
      ctx.save();
      smoothClosedPath(ctx, mad.retiroPoly);
      ctx.clip();
      ctx.strokeStyle = 'rgba(254, 243, 199, 0.65)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(644, 298);
      ctx.lineTo(842, 298);
      ctx.moveTo(744, 210);
      ctx.lineTo(744, 392);
      ctx.stroke();
      ctx.fillStyle = 'rgba(21, 128, 61, 0.42)';
      [
        [676, 242, 12], [682, 344, 14], [798, 250, 14], [812, 314, 13], [740, 368, 12]
      ].forEach(([tx, ty, tr]) => {
        ctx.beginPath();
        ctx.arc(tx, ty, tr, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();

      // 5. Corredor verde Madrid Río + cauce del Río Manzanares bordeando el Oeste hacia el Sur
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(232, 60);
      ctx.bezierCurveTo(212, 148, 196, 232, 216, 326);
      ctx.bezierCurveTo(236, 398, 292, 444, 364, 534);
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.46)';
      ctx.lineWidth = 22;
      ctx.stroke();
      ctx.strokeStyle = '#0369a1';
      ctx.lineWidth = 12;
      ctx.stroke();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 7.2;
      ctx.stroke();

      // Puentes históricos sobre el Manzanares (Puente de Segovia y Puente de Toledo)
      ctx.strokeStyle = '#d6c29f';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(192, 244);
      ctx.lineTo(228, 244);
      ctx.moveTo(214, 360);
      ctx.lineTo(252, 348);
      ctx.stroke();
      ctx.restore();

      ctx.restore();
    }

    renderMadridOverlay(ctx) {
      ctx.save();
      // Mini Palacio Real (fachada neoclásica blanca con cúpula junto al Nodo 4)
      const prx = 242;
      const pry = 152;
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.3;
      ctx.fillRect(prx - 18, pry - 10, 36, 15);
      ctx.strokeRect(prx - 18, pry - 10, 36, 15);
      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.arc(prx, pry - 10, 7, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Mini Puerta de Alcalá (3 arcos monumentales al Norte del Retiro)
      const pax = 648;
      const pay = 204;
      ctx.fillStyle = '#f1f5f9';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.3;
      ctx.fillRect(pax - 16, pay - 14, 32, 16);
      ctx.strokeRect(pax - 16, pay - 14, 32, 16);
      ctx.fillStyle = '#334155';
      [-9, 0, 9].forEach((dx) => {
        ctx.beginPath();
        ctx.arc(pax + dx, pay - 2, 3.2, Math.PI, Math.PI * 2);
        ctx.lineTo(pax + dx + 3.2, pay + 2);
        ctx.lineTo(pax + dx - 3.2, pay + 2);
        ctx.closePath();
        ctx.fill();
      });

      // Mini Columnata de Alfonso XII bordeando el Estanque Grande del Retiro
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.arc(734, 244, 18, -Math.PI * 0.42, Math.PI * 0.42);
      ctx.stroke();

      // Mini Palacio de Cristal (cúpula acristalada celeste dentro del Retiro)
      const pcx = 790;
      const pcy = 342;
      ctx.fillStyle = '#bae6fd';
      ctx.strokeStyle = '#0369a1';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(pcx, pcy - 6, 11, Math.PI, Math.PI * 2);
      ctx.lineTo(pcx + 11, pcy + 4);
      ctx.lineTo(pcx - 11, pcy + 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.ellipse(pcx - 16, pcy + 7, 10, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Mini Plaza Mayor (patio rojo porticado junto al Nodo 2)
      ctx.fillStyle = '#dc2626';
      ctx.strokeStyle = '#7f1d1d';
      ctx.lineWidth = 1.2;
      ctx.fillRect(320, 316, 18, 13);
      ctx.strokeRect(320, 316, 18, 13);
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(324, 319, 10, 7);

      // Mini Casa de Correos (Reloj de la Puerta del Sol)
      ctx.fillStyle = '#fca5a5';
      ctx.strokeStyle = '#7f1d1d';
      ctx.lineWidth = 1.2;
      ctx.fillRect(496, 238, 18, 11);
      ctx.strokeRect(496, 238, 18, 11);
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(505, 235, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Rótulos geográficos claros de Madrid sin superposición
      ctx.textAlign = 'center';
      ctx.font = 'bold 9px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#334155';
      ctx.fillText('SIERRA DE GUADARRAMA', 176, 104);

      ctx.fillStyle = '#f0fdf4';
      ctx.strokeStyle = '#14532d';
      ctx.lineWidth = 2.6;
      ctx.strokeText('CASA DE CAMPO', 110, 266);
      ctx.fillText('CASA DE CAMPO', 110, 266);

      ctx.font = 'italic bold 9.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#0c4a6e';
      ctx.save();
      ctx.translate(224, 394);
      ctx.rotate(0.72);
      ctx.fillText('RÍO MANZANARES', 0, 0);
      ctx.restore();

      ctx.font = 'bold 8.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#1e293b';
      ctx.save();
      ctx.translate(570, 148);
      ctx.rotate(-Math.PI * 0.5);
      ctx.fillText('PASEO DE LA CASTELLANA', 0, 0);
      ctx.restore();

      ctx.fillStyle = '#78350f';
      ctx.fillText('PUERTA DE ALCALÁ', 666, 182);

      ctx.fillStyle = '#14532d';
      ctx.fillText('PALACIO DE CRISTAL', 790, 368);
      ctx.fillText('MADRID RÍO', 302, 434);
      ctx.restore();
    }

    renderPalmaTerrain(ctx) {
      const pm = CITY_SUBMAPS.palma;
      const t = this.time || 0;
      ctx.save();

      // 1. Islas satelitales reales de Mallorca: Sa Dragonera (Oeste) e Isla de Cabrera (Sur-Sureste)
      this.fillLand(ctx, pm.dragoneraPoly, '#d4a35a', '#78350f', 2.0);
      this.fillLand(ctx, pm.cabreraPoly, '#4ade80', '#166534', 2.2);

      // 2. Relieve interior recortado dentro de la isla real de Mallorca
      ctx.save();
      smoothClosedPath(ctx, pm.islandPoly);
      ctx.clip();

      // Llanura cálida de Es Pla con campos de almendros y olivos
      ctx.fillStyle = 'rgba(132, 204, 22, 0.24)';
      ctx.beginPath();
      ctx.ellipse(512, 256, 152, 76, -0.14, 0, Math.PI * 2);
      ctx.fill();

      // Serra de Tramuntana al Noroeste (cordillera caliza con bosques de pinos)
      const tramGrad = ctx.createLinearGradient(170, 275, 740, 110);
      tramGrad.addColorStop(0, '#4d7c0f');
      tramGrad.addColorStop(0.5, '#65a30d');
      tramGrad.addColorStop(1, '#3f6212');
      this.fillLand(ctx, pm.tramuntanaPoly, tramGrad, '#365314', 2.0);

      // Picos rocosos de la Serra de Tramuntana (Puig Major, Teix, Galatzó)
      const tramPeaks = [
        { x: 242, y: 246, w: 58, h: 32 },
        { x: 332, y: 196, w: 66, h: 38 },
        { x: 438, y: 168, w: 78, h: 46 }, // Puig Major (1.445m)
        { x: 548, y: 156, w: 68, h: 38 },
        { x: 646, y: 140, w: 58, h: 32 }
      ];
      tramPeaks.forEach((pk) => {
        ctx.fillStyle = 'rgba(120, 113, 108, 0.56)';
        ctx.beginPath();
        ctx.moveTo(pk.x - pk.w * 0.5, pk.y);
        ctx.lineTo(pk.x, pk.y - pk.h);
        ctx.lineTo(pk.x + pk.w * 0.5, pk.y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(241, 245, 249, 0.44)';
        ctx.beginPath();
        ctx.moveTo(pk.x, pk.y - pk.h);
        ctx.lineTo(pk.x + pk.w * 0.5, pk.y);
        ctx.lineTo(pk.x + pk.w * 0.08, pk.y);
        ctx.closePath();
        ctx.fill();
      });

      // Calas turquesas talladas en la costa de Levante (Este / Sureste)
      ctx.fillStyle = '#22d3ee';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.5;
      [
        [752, 232, 18, 9, -0.3],
        [716, 286, 16, 8, -0.4],
        [670, 336, 15, 8, -0.5]
      ].forEach(([cx, cy, rx, ry, rot]) => {
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });

      // Casco urbano de Palma + Paseo Marítimo rodeando la Bahía de Palma
      ctx.fillStyle = 'rgba(217, 119, 6, 0.28)';
      ctx.beginPath();
      ctx.ellipse(356, 282, 58, 22, 0.05, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 3. Dique del Oeste / Puerto de Palma proyectándose en la Bahía de Palma
      ctx.save();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 6.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(454, 356);
      ctx.lineTo(484, 384);
      ctx.lineTo(440, 388);
      ctx.stroke();
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // Veleros blancos en la Bahía de Palma y frente a las Calas de Levante
      [
        [334 + Math.sin(t * 1.3) * 6, 344],
        [774 + Math.cos(t * 1.1) * 6, 276]
      ].forEach(([bx, by]) => {
        ctx.fillStyle = '#7c2d12';
        ctx.fillRect(bx - 8, by, 16, 4);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(bx, by - 14);
        ctx.lineTo(bx + 9, by - 1);
        ctx.lineTo(bx, by - 1);
        ctx.closePath();
        ctx.fill();
      });
      ctx.restore();
      ctx.restore();
    }

    renderPalmaOverlay(ctx) {
      ctx.save();
      // Mini Catedral La Seu (arenisca dorada con rosetón frente al mar)
      const lsx = 406;
      const lsy = 272;
      ctx.fillStyle = '#f3d299';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.3;
      ctx.fillRect(lsx - 14, lsy - 14, 28, 16);
      ctx.strokeRect(lsx - 14, lsy - 14, 28, 16);
      ctx.fillRect(lsx - 12, lsy - 24, 5, 10);
      ctx.fillRect(lsx + 7, lsy - 24, 5, 10);
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(lsx, lsy - 7, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Mini Castell de Bellver (castillo gótico CIRCULAR rodeado de pinos verdes)
      const cbx = 204;
      const cby = 192;
      ctx.fillStyle = '#d6c29f';
      ctx.strokeStyle = '#5c3a14';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cbx, cby, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#78350f';
      ctx.beginPath();
      ctx.arc(cbx, cby, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Mini Faro de Porto Pí (torre blanca y negra con haz cálido junto al Nodo 4)
      const fpx = 516;
      const fpy = 374;
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      ctx.fillRect(fpx - 3.5, fpy - 18, 7, 20);
      ctx.strokeRect(fpx - 3.5, fpy - 18, 7, 20);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(fpx - 3.5, fpy - 12, 7, 4);
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(fpx, fpy - 20, 3.2, 0, Math.PI * 2);
      ctx.fill();

      // Rótulos geográficos claros de Mallorca sin superposición
      ctx.textAlign = 'center';
      ctx.font = 'bold 9.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#f0fdf4';
      ctx.strokeStyle = '#14532d';
      ctx.lineWidth = 2.6;
      ctx.save();
      ctx.translate(454, 146);
      ctx.rotate(-0.18);
      ctx.strokeText('SERRA DE TRAMUNTANA', 0, 0);
      ctx.fillText('SERRA DE TRAMUNTANA', 0, 0);
      ctx.restore();

      ctx.font = 'bold 8.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#fef9c3';
      ctx.strokeStyle = '#0c4a6e';
      ctx.lineWidth = 2.4;
      ctx.strokeText('CAP DE FORMENTOR', 796, 102);
      ctx.fillText('CAP DE FORMENTOR', 796, 102);
      ctx.strokeText("BADIA D'ALCÚDIA", 796, 162);
      ctx.fillText("BADIA D'ALCÚDIA", 796, 162);

      ctx.fillStyle = '#78350f';
      ctx.fillText('ES PLA DE MALLORCA', 514, 248);

      ctx.font = 'italic bold 9.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#e0f2fe';
      ctx.fillText('BAHÍA DE PALMA', 324, 376);
      ctx.fillText('CALAS DE LEVANTE', 782, 312);
      ctx.fillText('ISLA DE CABRERA', 558, 472);
      ctx.font = 'italic bold 11px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(224, 242, 254, 0.78)';
      ctx.fillText('MAR MEDITERRÁNEO', 164, 424);
      ctx.restore();
    }

    renderCanariasTerrain(ctx) {
      const t = this.time || 0;
      ctx.save();

      const drawVolcanicIsland = (poly, c0, c1, stroke, lw = 2.4) => {
        // Halo costero turquesa atlántico
        ctx.save();
        smoothClosedPath(ctx, poly);
        ctx.lineWidth = 10;
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.36)';
        ctx.stroke();
        ctx.lineWidth = 4.5;
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.56)';
        ctx.stroke();
        ctx.restore();
        const xs = poly.map((p) => p.x);
        const ys = poly.map((p) => p.y);
        const g = ctx.createLinearGradient(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
        g.addColorStop(0, c0);
        g.addColorStop(1, c1);
        this.fillLand(ctx, poly, g, stroke, lw);
      };

      // 1. Islas occidentales y orientales del archipiélago real (Oeste -> Este)
      // La Palma (NO — verde con Caldera de Taburiente)
      const laPalmaPoly = P([
        [98, 126], [122, 134], [130, 166], [114, 206], [96, 202], [84, 164]
      ]);
      drawVolcanicIsland(laPalmaPoly, '#4ade80', '#166534', '#14532d', 2.0);
      ctx.fillStyle = 'rgba(20, 83, 45, 0.52)';
      ctx.beginPath();
      ctx.arc(106, 158, 11, 0, Math.PI * 2);
      ctx.fill();

      // El Hierro (SO — acantilado volcánico en media luna)
      const hierroPoly = P([
        [82, 366], [112, 344], [134, 356], [116, 378], [94, 392]
      ]);
      drawVolcanicIsland(hierroPoly, '#84cc16', '#3f6212', '#365314', 2.0);

      // Fuerteventura (SE — alargada y dorada con península de Jandía)
      const fuertePoly = P([
        [756, 274], [780, 294], [776, 336], [758, 374], [728, 398], [700, 404],
        [716, 374], [734, 330], [738, 290]
      ]);
      drawVolcanicIsland(fuertePoly, '#f3d082', '#c2853c', '#78350f', 2.2);

      // 2. LA GOMERA (Isla Nodo 2 — escudo redondo verde de laurisilva Garajonay)
      const gomeraPoly = P([
        [234, 250], [272, 262], [288, 296], [270, 330], [234, 342], [196, 330], [180, 296], [198, 262]
      ]);
      drawVolcanicIsland(gomeraPoly, '#4ade80', '#15803d', '#14532d', 2.6);
      // Copas frondosas y bruma de laurisilva de Garajonay
      ctx.fillStyle = 'rgba(20, 83, 45, 0.44)';
      [[218, 280, 14], [248, 278, 13], [234, 306, 16]].forEach(([gx, gy, gr]) => {
        ctx.beginPath();
        ctx.arc(gx, gy, gr, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.fillStyle = 'rgba(240, 253, 244, 0.34)';
      ctx.beginPath();
      ctx.ellipse(230, 270, 28, 9, -0.1, 0, Math.PI * 2);
      ctx.fill();

      // 3. TENERIFE (Isla Nodo 4 — silueta triangular real con Anaga NE, Teno NO y Teide central)
      const tenerifePoly = P([
        [384, 224], [422, 198], [472, 176], [530, 166], [538, 186],
        [506, 222], [472, 260], [424, 270], [394, 254]
      ]);
      drawVolcanicIsland(tenerifePoly, '#b5a895', '#57534e', '#292524', 2.8);
      // Verde del valle de La Orotava / Anaga al Norte y caldera de Las Cañadas
      ctx.save();
      smoothClosedPath(ctx, tenerifePoly);
      ctx.clip();
      ctx.fillStyle = 'rgba(34, 197, 94, 0.36)';
      ctx.beginPath();
      ctx.ellipse(486, 184, 42, 16, -0.35, 0, Math.PI * 2);
      ctx.fill();
      // Cono volcánico nevado del Pico del Teide
      ctx.fillStyle = '#57534e';
      ctx.beginPath();
      ctx.moveTo(426, 236);
      ctx.lineTo(458, 186);
      ctx.lineTo(492, 236);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(446, 206);
      ctx.lineTo(458, 186);
      ctx.lineTo(470, 206);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // 4. GRAN CANARIA (Isla Nodo 1 — escudo redondo volcánico con Dunas de Maspalomas al Sur)
      const gcPoly = P([
        [604, 284], [646, 296], [670, 336], [662, 378], [622, 404], [584, 402],
        [546, 374], [540, 332], [564, 296]
      ]);
      drawVolcanicIsland(gcPoly, '#d9b56c', '#a16207', '#713f12', 2.6);
      ctx.save();
      smoothClosedPath(ctx, gcPoly);
      ctx.clip();
      // Norte verde de Gran Canaria + cumbre Roque Nublo
      ctx.fillStyle = 'rgba(34, 197, 94, 0.38)';
      ctx.beginPath();
      ctx.ellipse(602, 306, 48, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      // Media luna dorada de las Dunas de Maspalomas en la punta Sur
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.ellipse(604, 392, 46, 20, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.55)';
      ctx.lineWidth = 1.6;
      for (let d = 0; d < 3; d++) {
        ctx.beginPath();
        ctx.moveTo(574, 386 + d * 6);
        ctx.quadraticCurveTo(604, 380 + d * 6, 634, 388 + d * 6);
        ctx.stroke();
      }
      ctx.restore();

      // 5. LANZAROTE (Isla Nodo 3 — silueta basáltica NE con Timanfaya + islote La Graciosa)
      const lanzaPoly = P([
        [828, 128], [858, 142], [860, 174], [834, 208], [790, 222], [750, 212],
        [748, 184], [782, 152]
      ]);
      drawVolcanicIsland(lanzaPoly, '#78716c', '#292524', '#1c1917', 2.6);
      // La Graciosa al norte de Lanzarote
      ctx.fillStyle = '#a8a29e';
      ctx.strokeStyle = '#292524';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(856, 118, 10, 6, -0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Cráteres ardientes y malpaís de Timanfaya en Lanzarote
      ctx.save();
      smoothClosedPath(ctx, lanzaPoly);
      ctx.clip();
      ctx.fillStyle = 'rgba(153, 27, 27, 0.52)';
      ctx.beginPath();
      ctx.ellipse(790, 186, 36, 20, -0.3, 0, Math.PI * 2);
      ctx.fill();
      const lavaPulse = 0.65 + 0.35 * Math.sin(t * 3.4);
      ctx.fillStyle = `rgba(249, 115, 22, ${lavaPulse})`;
      [[782, 184], [826, 162]].forEach(([vx, vy]) => {
        ctx.beginPath();
        ctx.arc(vx, vy, 5.5, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();

      ctx.restore();
    }

    renderCanariasOverlay(ctx) {
      const t = this.time || 0;
      ctx.save();
      // Mini Faro de Maspalomas en la punta sur de Gran Canaria
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.2;
      ctx.fillRect(654, 368, 5, 16);
      ctx.strokeRect(654, 368, 5, 16);
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(656.5, 366, 2.8, 0, Math.PI * 2);
      ctx.fill();

      // Humo volcánico suave sobre Timanfaya (Lanzarote)
      for (let i = 0; i < 3; i++) {
        const rise = (t * 10 + i * 7) % 18;
        ctx.fillStyle = `rgba(254, 215, 170, ${0.62 - rise / 30})`;
        ctx.beginPath();
        ctx.arc(844 + i * 4, 152 - rise, 3.2 + rise * 0.14, 0, Math.PI * 2);
        ctx.fill();
      }

      // Rótulos geográficos de las 7 Islas Canarias y Océano Atlántico (sin pisar nodos ni pills)
      ctx.textAlign = 'center';
      ctx.font = 'bold 8.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#0c4a6e';
      ctx.lineWidth = 2.5;
      [
        ['LA PALMA', 106, 222],
        ['EL HIERRO', 106, 408],
        ['LA GOMERA', 234, 240],
        ['TENERIFE · TEIDE', 456, 160],
        ['GRAN CANARIA', 618, 296],
        ['FUERTEVENTURA', 748, 422],
        ['LANZAROTE', 806, 120]
      ].forEach(([txt, lx, ly]) => {
        ctx.strokeText(txt, lx, ly);
        ctx.fillText(txt, lx, ly);
      });

      ctx.font = 'italic bold 11.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(224, 242, 254, 0.72)';
      ctx.fillText('OCÉANO ATLÁNTICO', 252, 124);
      ctx.restore();
    }

    renderBuenosAiresTerrain(ctx) {
      const ba = CITY_SUBMAPS.buenosaires;
      const caba = ba.cabaPoly;
      ctx.save();

      // Etiqueta sutil del Conurbano Bonaerense al Oeste/Sur para resaltar la silueta de CABA
      ctx.fillStyle = 'rgba(100, 84, 58, 0.34)';
      ctx.font = 'bold 10px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('PROVINCIA DE BUENOS AIRES', 102, 276);

      // Silueta real reconocible de CABA (abanico/trapezoide recortado por Río de la Plata, Gral. Paz y Riachuelo)
      const cabaGrad = ctx.createLinearGradient(200, 100, 640, 420);
      cabaGrad.addColorStop(0, '#f6ebd0');
      cabaGrad.addColorStop(0.55, '#eedcb4');
      cabaGrad.addColorStop(1, '#e4cb99');
      this.fillLand(ctx, caba, cabaGrad, '#8b5e34', 2.4);

      // Trama urbana ortogonal fina recortada estrictamente dentro de CABA
      ctx.save();
      smoothClosedPath(ctx, caba);
      ctx.clip();
      ctx.strokeStyle = 'rgba(139, 94, 52, 0.16)';
      ctx.lineWidth = 1.1;
      for (let gx = 200; gx <= 635; gx += 26) {
        ctx.beginPath();
        ctx.moveTo(gx, 90);
        ctx.lineTo(gx, 445);
        ctx.stroke();
      }
      for (let gy = 100; gy <= 440; gy += 24) {
        ctx.beginPath();
        ctx.moveTo(190, gy);
        ctx.lineTo(640, gy);
        ctx.stroke();
      }

      // Sector ribereño colorido de La Boca / Caminito en el extremo sureste junto al Riachuelo
      const bocaColors = ['#facc15', '#2563eb', '#ef4444', '#14b8a6', '#f97316', '#38bdf8'];
      for (let i = 0; i < 12; i++) {
        const col = bocaColors[i % bocaColors.length];
        const bx = 528 + (i % 6) * 14;
        const by = 352 + Math.floor(i / 6) * 15;
        ctx.fillStyle = col;
        ctx.fillRect(bx, by, 11, 11);
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
        ctx.lineWidth = 0.9;
        ctx.strokeRect(bx, by, 11, 11);
      }

      // Eje horizontal de Av. Corrientes + Av. Rivadavia
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.48)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(212, 272);
      ctx.lineTo(618, 264);
      ctx.stroke();

      // Franja vertical emblemática de la Av. 9 de Julio
      ctx.strokeStyle = 'rgba(71, 85, 105, 0.42)';
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.moveTo(524, 180);
      ctx.lineTo(524, 358);
      ctx.stroke();
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(524, 184);
      ctx.lineTo(524, 354);
      ctx.stroke();
      ctx.setLineDash([]);

      // Corredor ferroviario del Tren Mitre hacia Retiro / Palermo / Belgrano
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.55)';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(356, 104);
      ctx.quadraticCurveTo(445, 138, 566, 188);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Diques rectangulares de Puerto Madero entre la ciudad y la Reserva Ecológica Costanera Sur
      ctx.save();
      for (let d = 0; d < 4; d++) {
        const dy = 228 + d * 32;
        ctx.fillStyle = '#0284c7';
        ctx.strokeStyle = '#1e3a8a';
        ctx.lineWidth = 1.4;
        ctx.fillRect(622, dy, 16, 25);
        ctx.strokeRect(622, dy, 16, 25);
        // Puente peatonal entre diques (Puente de la Mujer en Dique 3)
        ctx.strokeStyle = d === 1 ? '#f8fafc' : '#cbd5e1';
        ctx.lineWidth = d === 1 ? 2.6 : 1.6;
        ctx.beginPath();
        ctx.moveTo(620, dy + 12);
        ctx.lineTo(640, dy + 12);
        ctx.stroke();
      }
      ctx.restore();

      // Arco semicircular de la Av. General Paz cerrando CABA al Oeste/Noroeste
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(360, 92);
      ctx.bezierCurveTo(260, 118, 198, 200, 198, 290);
      ctx.bezierCurveTo(198, 355, 252, 412, 314, 431);
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 7.5;
      ctx.stroke();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 4.2;
      ctx.stroke();
      ctx.restore();

      // Meandro del Riachuelo cerrando el límite Sur hasta la desembocadura en La Boca
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(286, 444);
      ctx.bezierCurveTo(360, 446, 412, 434, 468, 418);
      ctx.bezierCurveTo(522, 416, 578, 404, 636, 382);
      ctx.strokeStyle = '#1e3a8a';
      ctx.lineWidth = 10.5;
      ctx.stroke();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 6.2;
      ctx.stroke();
      ctx.restore();

      // Olas discretas del Río de la Plata al Noreste/Este
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.30)';
      ctx.lineWidth = 1.5;
      const tW = this.time || 0;
      for (let i = 0; i < 5; i++) {
        const wx = 720 + (i % 2) * 85 + Math.sin(tW * 1.2 + i) * 7;
        const wy = 115 + i * 74;
        ctx.beginPath();
        ctx.moveTo(wx - 20, wy);
        ctx.quadraticCurveTo(wx, wy - 4, wx + 20, wy);
        ctx.stroke();
      }
      ctx.restore();
    }

    renderBuenosAiresOverlay(ctx) {
      ctx.save();
      // Laguitos de los Bosques de Palermo
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(412, 152, 16, 7, -0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Vegetación verde en Reserva Ecológica Costanera Sur
      ctx.fillStyle = 'rgba(21, 128, 61, 0.55)';
      [
        [662, 260, 9],
        [682, 282, 11],
        [668, 308, 10],
        [684, 326, 8]
      ].forEach(([tx, ty, tr]) => {
        ctx.beginPath();
        ctx.arc(tx, ty, tr, 0, Math.PI * 2);
        ctx.fill();
      });

      // Mini Obelisco 16-bit sobre la Av. 9 de Julio y Corrientes
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(520, 272);
      ctx.lineTo(522, 232);
      ctx.lineTo(524, 224);
      ctx.lineTo(526, 232);
      ctx.lineTo(528, 272);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Rótulos geográficos claros y sin superposición con los 4 nodos
      ctx.textAlign = 'center';
      ctx.font = 'bold 9.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#78350f';
      ctx.save();
      ctx.translate(184, 262);
      ctx.rotate(-Math.PI * 0.48);
      ctx.fillText('AV. GENERAL PAZ', 0, 0);
      ctx.restore();

      ctx.fillStyle = '#1e3a8a';
      ctx.font = 'italic bold 10px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('RIACHUELO', 432, 444);

      ctx.fillStyle = '#14532d';
      ctx.font = 'bold 9px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('PALERMO', 404, 178);
      ctx.fillText('RESERVA', 676, 366);
      ctx.fillText('ECOLÓGICA', 676, 377);

      ctx.fillStyle = '#334155';
      ctx.fillText('AV. 9 DE JULIO', 524, 218);
      ctx.fillStyle = '#991b1b';
      ctx.fillText('LA BOCA', 562, 348);
      ctx.restore();
    }

    renderRosarioTerrain(ctx) {
      ctx.save();
      // Silueta urbana real de Rosario desplegada N-S contra la barranca oeste del Río Paraná
      const rosPoly = P([
        [618, 86], [646, 154], [662, 222], [654, 284], [658, 344], [678, 405],
        [664, 444], [540, 456], [402, 446], [286, 404], [220, 332], [208, 256],
        [236, 180], [312, 120], [430, 92], [542, 86]
      ]);
      const rosGrad = ctx.createLinearGradient(210, 100, 660, 430);
      rosGrad.addColorStop(0, '#f4ebd4');
      rosGrad.addColorStop(0.65, '#ece0be');
      rosGrad.addColorStop(1, '#e1d1a4');
      this.fillLand(ctx, rosPoly, rosGrad, '#8b6e3f', 2.2);

      // Damero urbano de Rosario recortado dentro de la ciudad
      ctx.save();
      smoothClosedPath(ctx, rosPoly);
      ctx.clip();
      ctx.strokeStyle = 'rgba(56, 112, 136, 0.16)';
      ctx.lineWidth = 1.1;
      for (let gx = 215; gx <= 665; gx += 26) {
        ctx.beginPath();
        ctx.moveTo(gx, 80);
        ctx.lineTo(gx, 460);
        ctx.stroke();
      }
      for (let gy = 90; gy <= 455; gy += 24) {
        ctx.beginPath();
        ctx.moveTo(200, gy);
        ctx.lineTo(675, gy);
        ctx.stroke();
      }
      // Bulevares históricos (Bv. Oroño y Av. Pellegrini)
      ctx.strokeStyle = 'rgba(22, 163, 74, 0.36)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(458, 178);
      ctx.lineTo(458, 396);
      ctx.moveTo(240, 338);
      ctx.lineTo(652, 338);
      ctx.stroke();
      ctx.restore();

      // Franja verde de la Costanera Norte / Barranca del Paraná
      ctx.save();
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.55)';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(616, 98);
      ctx.quadraticCurveTo(650, 184, 650, 286);
      ctx.quadraticCurveTo(654, 344, 672, 412);
      ctx.stroke();
      ctx.restore();

      // Anillo / arco de la Av. de Circunvalación abrazando Rosario por Oeste, Norte y Sur
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(616, 94);
      ctx.bezierCurveTo(468, 78, 250, 102, 212, 246);
      ctx.bezierCurveTo(186, 358, 316, 462, 664, 446);
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 7.2;
      ctx.stroke();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 4.0;
      ctx.stroke();
      ctx.restore();

      // Puente Rosario–Victoria cruzando el Río Paraná hacia las islas en el extremo Norte
      ctx.save();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.moveTo(604, 118);
      ctx.lineTo(816, 118);
      ctx.stroke();
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(604, 118);
      ctx.lineTo(816, 118);
      ctx.stroke();
      // Pilones atirantados del Puente Rosario-Victoria
      [682, 742].forEach((px) => {
        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1.4;
        ctx.fillRect(px - 2.5, 92, 5, 29);
        ctx.strokeRect(px - 2.5, 92, 5, 29);
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
        ctx.lineWidth = 1.1;
        for (let c = -3; c <= 3; c++) {
          if (c === 0) continue;
          ctx.beginPath();
          ctx.moveTo(px, 95);
          ctx.lineTo(px + c * 9, 118);
          ctx.stroke();
        }
      });
      ctx.restore();
      ctx.restore();
    }

    renderRosarioOverlay(ctx) {
      ctx.save();
      // Laguito del Parque Independencia
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(310, 356, 15, 9, -0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Mini Monumento Nacional a la Bandera sobre la costa centro-este
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(632, 372);
      ctx.lineTo(634, 334);
      ctx.lineTo(641, 334);
      ctx.lineTo(643, 372);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Bandera celeste y blanca flameando
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(642, 334, 12, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(642, 337, 12, 3);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(642, 340, 12, 3);

      // Etiquetas geográficas limpias de Rosario (sin superponerse con nodos, carteles ni caminos)
      ctx.textAlign = 'center';
      ctx.font = 'bold 9.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#78350f';
      ctx.save();
      ctx.translate(194, 266);
      ctx.rotate(-Math.PI * 0.48);
      ctx.fillText('AV. DE CIRCUNVALACIÓN', 0, 0);
      ctx.restore();

      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.6;
      ctx.font = 'bold 9px "Segoe UI", system-ui, sans-serif';
      ctx.strokeText('PUENTE ROSARIO–VICTORIA', 724, 86);
      ctx.fillText('PUENTE ROSARIO–VICTORIA', 724, 86);

      ctx.fillStyle = '#14532d';
      ctx.font = 'bold 9px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('PARQUE INDEPENDENCIA', 322, 314);
      ctx.fillText('COSTANERA NORTE', 546, 264);
      ctx.restore();
    }

    renderCordobaTerrain(ctx) {
      const co = CITY_SUBMAPS.cordoba;
      const prov = co.provincePoly;
      ctx.save();

      // Silueta oficial alargada Norte-Sur de la Provincia de Córdoba
      const provGrad = ctx.createLinearGradient(312, 92, 674, 468);
      provGrad.addColorStop(0, '#cfd89b');
      provGrad.addColorStop(0.45, '#dce59e');
      provGrad.addColorStop(1, '#d9d082');
      this.fillLand(ctx, prov, provGrad, '#78350f', 3.0);

      // Contenido geográfico recortado dentro de la Provincia de Córdoba
      ctx.save();
      smoothClosedPath(ctx, prov);
      ctx.clip();

      // Llanura Pampeana verde-dorada al Este y Sur
      const pampaGrad = ctx.createLinearGradient(490, 200, 670, 468);
      pampaGrad.addColorStop(0, 'rgba(163, 217, 119, 0.35)');
      pampaGrad.addColorStop(1, 'rgba(234, 179, 8, 0.25)');
      ctx.fillStyle = pampaGrad;
      ctx.fillRect(480, 180, 220, 310);

      // Cordones serranos del Oeste (Sierras Chicas, Sierras Grandes / Altas Cumbres y Comechingones)
      const sierraZone = P([
        [310, 130], [456, 138], [468, 280], [458, 412], [380, 434], [326, 336], [308, 212]
      ]);
      this.fillLand(ctx, sierraZone, 'rgba(180, 140, 74, 0.42)', 'rgba(120, 78, 32, 0.35)', 1.6);

      // Salinas Grandes blancas al Noroeste
      const salinasPoly = P([
        [334, 102], [404, 96], [420, 122], [386, 136], [332, 130]
      ]);
      this.fillLand(ctx, salinasPoly, '#f8fafc', '#cbd5e1', 1.8);

      // Laguna Mar Chiquita (Ansenuza) celeste al Noreste
      const marChiquitaPoly = P([
        [562, 116], [628, 116], [654, 146], [634, 176], [574, 174], [550, 146]
      ]);
      const mcGrad = ctx.createLinearGradient(550, 116, 654, 176);
      mcGrad.addColorStop(0, '#7dd3fc');
      mcGrad.addColorStop(1, '#0284c7');
      this.fillLand(ctx, marChiquitaPoly, mcGrad, '#0369a1', 2.0);

      // Río Suquía desde el Dique San Roque cruzando Córdoba Capital hacia Laguna Mar Chiquita
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 6.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(476, 236);
      ctx.quadraticCurveTo(538, 256, 604, 264);
      ctx.quadraticCurveTo(628, 224, 602, 174);
      ctx.stroke();

      // Arroyo La Cañada atravesando la capital desde el sur
      ctx.strokeStyle = '#0ea5e9';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(582, 362);
      ctx.quadraticCurveTo(594, 314, 604, 266);
      ctx.stroke();

      // Cumbres serranas 16-bit (Sierras Chicas, Altas Cumbres y Comechingones)
      const sierraPeaks = [
        { x: 356, y: 218, w: 46, h: 30 },
        { x: 344, y: 274, w: 54, h: 36 },
        { x: 364, y: 334, w: 52, h: 34 },
        { x: 392, y: 404, w: 48, h: 32 },
        { x: 444, y: 186, w: 42, h: 26 },
        { x: 466, y: 320, w: 42, h: 26 }
      ];
      sierraPeaks.forEach((pk) => {
        ctx.fillStyle = 'rgba(146, 94, 42, 0.44)';
        ctx.beginPath();
        ctx.moveTo(pk.x - pk.w * 0.5, pk.y);
        ctx.lineTo(pk.x - pk.w * 0.08, pk.y - pk.h * 0.85);
        ctx.lineTo(pk.x + pk.w * 0.5, pk.y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(254, 240, 138, 0.28)';
        ctx.beginPath();
        ctx.moveTo(pk.x - pk.w * 0.08, pk.y - pk.h * 0.85);
        ctx.lineTo(pk.x + pk.w * 0.5, pk.y);
        ctx.lineTo(pk.x + pk.w * 0.08, pk.y);
        ctx.closePath();
        ctx.fill();
      });

      ctx.restore();
      ctx.restore();
    }

    renderCordobaOverlay(ctx) {
      ctx.save();
      ctx.textAlign = 'center';

      // Rótulos de accidentes geográficos de la Provincia de Córdoba (ubicados sin choques con carteles ni rutas)
      ctx.font = 'bold 8.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#475569';
      ctx.fillText('SALINAS GRANDES', 372, 114);

      ctx.fillStyle = '#0c4a6e';
      ctx.font = 'bold 8.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('LAGUNA MAR', 610, 144);
      ctx.fillText('CHIQUITA', 610, 154);

      ctx.font = 'italic bold 8.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#0c4a6e';
      ctx.fillText('LAGO SAN ROQUE', 454, 212);

      ctx.font = 'italic bold 8.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#1e3a8a';
      ctx.fillText('RÍO SUQUÍA', 626, 212);
      ctx.save();
      ctx.translate(606, 376);
      ctx.rotate(-0.10);
      ctx.fillText('ARROYO LA CAÑADA', 0, 0);
      ctx.restore();

      ctx.font = 'bold 8.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#713f12';
      ctx.fillText('SIERRAS CHICAS', 524, 198);
      ctx.fillText('ALTAS CUMBRES', 268, 272);
      ctx.fillText('COMECHINGONES', 318, 424);

      ctx.fillStyle = 'rgba(22, 101, 52, 0.72)';
      ctx.fillText('LLANURA PAMPEANA', 602, 424);
      ctx.restore();
    }

    renderChileSubmapTerrain(ctx, cityKey) {
      ctx.save();
      if (cityKey === 'chile_santiago') {
        this.renderChileSantiagoTerrain(ctx);
      } else if (cityKey === 'chile_vina') {
        this.renderChileVinaTerrain(ctx);
      } else if (cityKey === 'chile_atacama') {
        this.renderChileAtacamaTerrain(ctx);
      } else if (cityKey === 'chile_pascua') {
        this.renderChilePascuaTerrain(ctx);
      }
      ctx.restore();
    }

    renderChileSubmapOverlay(ctx, cityKey) {
      ctx.save();
      if (cityKey === 'chile_santiago') {
        this.renderChileSantiagoOverlay(ctx);
      } else if (cityKey === 'chile_vina') {
        this.renderChileVinaOverlay(ctx);
      } else if (cityKey === 'chile_atacama') {
        this.renderChileAtacamaOverlay(ctx);
      } else if (cityKey === 'chile_pascua') {
        this.renderChilePascuaOverlay(ctx);
      }
      ctx.restore();
    }

    renderChileSantiagoTerrain(ctx) {
      const stg = CITY_SUBMAPS.chile_santiago;
      ctx.save();

      // 1. Cordillera de la Costa (cordón serrano ocre-verde cerrando el valle al Oeste)
      const costaPeaks = [
        { x: 54, y: 146, w: 122, h: 66 },
        { x: 42, y: 228, w: 130, h: 74 },
        { x: 62, y: 312, w: 126, h: 72 },
        { x: 52, y: 398, w: 130, h: 68 },
        { x: 76, y: 472, w: 128, h: 62 }
      ];
      costaPeaks.forEach((pk) => {
        ctx.fillStyle = 'rgba(120, 94, 58, 0.44)';
        ctx.beginPath();
        ctx.moveTo(pk.x - pk.w * 0.5, pk.y);
        ctx.lineTo(pk.x, pk.y - pk.h);
        ctx.lineTo(pk.x + pk.w * 0.5, pk.y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(132, 204, 22, 0.24)';
        ctx.beginPath();
        ctx.moveTo(pk.x, pk.y - pk.h);
        ctx.lineTo(pk.x + pk.w * 0.5, pk.y);
        ctx.lineTo(pk.x + pk.w * 0.08, pk.y);
        ctx.closePath();
        ctx.fill();
      });

      // 2. Valle Central urbano de Santiago recortado entre ambas cordilleras
      const valGrad = ctx.createLinearGradient(150, 90, 780, 450);
      valGrad.addColorStop(0, '#f4e7c8');
      valGrad.addColorStop(0.55, '#ebd9b2');
      valGrad.addColorStop(1, '#dfc492');
      this.fillLand(ctx, stg.valleyPoly, valGrad, '#8b6a3e', 2.2);

      // Damero urbano de Santiago + Anillo de Américo Vespucio recortado en el valle
      ctx.save();
      smoothClosedPath(ctx, stg.valleyPoly);
      ctx.clip();
      ctx.strokeStyle = 'rgba(139, 94, 52, 0.16)';
      ctx.lineWidth = 1.1;
      for (let gx = 148; gx <= 786; gx += 26) {
        ctx.beginPath();
        ctx.moveTo(gx, 86);
        ctx.lineTo(gx, 464);
        ctx.stroke();
      }
      for (let gy = 94; gy <= 458; gy += 24) {
        ctx.beginPath();
        ctx.moveTo(132, gy);
        ctx.lineTo(796, gy);
        ctx.stroke();
      }

      // Anillo de Circunvalación Américo Vespucio
      ctx.strokeStyle = 'rgba(180, 83, 9, 0.34)';
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.ellipse(466, 276, 266, 152, -0.05, 0, Math.PI * 2);
      ctx.stroke();

      // Eje cívico de La Alameda (Av. Libertador B. O'Higgins -> Av. Providencia / Apoquindo)
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 7.4;
      ctx.beginPath();
      ctx.moveTo(138, 356);
      ctx.quadraticCurveTo(324, 336, 488, 304);
      ctx.quadraticCurveTo(604, 274, 774, 184);
      ctx.stroke();
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 4.0;
      ctx.stroke();

      // Parque O'Higgins al Sur del centro cívico
      ctx.fillStyle = 'rgba(34, 197, 94, 0.42)';
      ctx.strokeStyle = '#15803d';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(244, 386, 62, 34, 8);
      ctx.fill();
      ctx.stroke();

      // Sector bohemio colorido de Barrio Lastarria y Bellavista
      const bvCols = ['#f43f5e', '#facc15', '#38bdf8', '#a855f7', '#fb923c', '#22c55e'];
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = bvCols[i];
        ctx.fillRect(474 + (i % 3) * 12, 246 + Math.floor(i / 3) * 11, 9, 8);
      }
      ctx.restore();

      // 3. Río Mapocho cruzando el valle de Oriente (Andes) a Poniente con puentes históricos
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(852, 118);
      ctx.bezierCurveTo(698, 170, 536, 224, 352, 258);
      ctx.bezierCurveTo(212, 282, 108, 294, -10, 308);
      ctx.strokeStyle = '#0369a1';
      ctx.lineWidth = 14.5;
      ctx.stroke();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 9.2;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.70)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([8, 8]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Puentes sobre el Río Mapocho (Cal y Canto, Pío Nono, Providencia)
      ctx.strokeStyle = '#d6c29f';
      ctx.lineWidth = 3.8;
      [[308, 265], [486, 232], [654, 186]].forEach(([bx, by]) => {
        ctx.beginPath();
        ctx.moveTo(bx - 4, by - 10);
        ctx.lineTo(bx + 4, by + 10);
        ctx.stroke();
      });
      ctx.restore();

      // 4. Cerro San Cristóbal (Parque Metropolitano) al Norte del Río Mapocho
      const scPoly = P([
        [356, 174], [398, 128], [478, 120], [542, 144], [528, 192], [452, 210], [376, 204]
      ]);
      const scGrad = ctx.createLinearGradient(358, 122, 540, 208);
      scGrad.addColorStop(0, '#4ade80');
      scGrad.addColorStop(0.6, '#22c55e');
      scGrad.addColorStop(1, '#15803d');
      this.fillLand(ctx, scPoly, scGrad, '#14532d', 2.4);

      // 5. Cerro Santa Lucía en el centro histórico entre La Moneda y Lastarria
      ctx.fillStyle = '#22c55e';
      ctx.strokeStyle = '#14532d';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(394, 294, 24, 15, -0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e7c697';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.1;
      ctx.fillRect(386, 286, 16, 9);
      ctx.strokeRect(386, 286, 16, 9);

      // 6. Imponente muralla nevada de la Cordillera de los Andes cerrando todo el Este
      const andesPeaks = [
        { x: 874, y: 126, w: 148, h: 82 },
        { x: 902, y: 204, w: 162, h: 102 }, // Cerro El Plomo
        { x: 868, y: 282, w: 152, h: 92 },
        { x: 896, y: 364, w: 164, h: 98 },
        { x: 874, y: 446, w: 156, h: 94 },
        { x: 910, y: 520, w: 160, h: 84 }
      ];
      andesPeaks.forEach((pk) => {
        ctx.fillStyle = 'rgba(71, 85, 105, 0.54)';
        ctx.beginPath();
        ctx.moveTo(pk.x - pk.w * 0.5, pk.y + 18);
        ctx.lineTo(pk.x, pk.y - pk.h);
        ctx.lineTo(pk.x + pk.w * 0.5, pk.y + 18);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(248, 250, 252, 0.90)';
        ctx.beginPath();
        ctx.moveTo(pk.x - pk.w * 0.28, pk.y - pk.h * 0.44);
        ctx.lineTo(pk.x, pk.y - pk.h);
        ctx.lineTo(pk.x + pk.w * 0.28, pk.y - pk.h * 0.44);
        ctx.lineTo(pk.x + pk.w * 0.10, pk.y - pk.h * 0.34);
        ctx.lineTo(pk.x - pk.w * 0.10, pk.y - pk.h * 0.52);
        ctx.closePath();
        ctx.fill();
      });
      ctx.restore();
    }

    renderChileSantiagoOverlay(ctx) {
      const t = this.time || 0;
      ctx.save();
      // Mini Palacio de La Moneda (fachada neoclásica crema + bandera chilena junto al Nodo 1)
      const lmx = 204;
      const lmy = 336;
      ctx.fillStyle = '#fef3c7';
      ctx.strokeStyle = '#5c3a14';
      ctx.lineWidth = 1.3;
      ctx.fillRect(lmx - 18, lmy - 11, 36, 15);
      ctx.strokeRect(lmx - 18, lmy - 11, 36, 15);
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(lmx - 2, lmy - 21, 5, 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(lmx + 3, lmy - 21, 7, 4);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(lmx - 2, lmy - 17, 12, 4);

      // Mini Santuario de la Virgen + Teleférico en Cerro San Cristóbal
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.2;
      ctx.fillRect(486, 136, 6, 16);
      ctx.strokeRect(486, 136, 6, 16);
      ctx.beginPath();
      ctx.arc(489, 133, 3, 0, Math.PI * 2);
      ctx.fill();
      // Cable del teleférico con cabina animada hacia el sector oriente
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(492, 144);
      ctx.lineTo(618, 178);
      ctx.stroke();
      const cabF = 0.25 + 0.5 * (0.5 + 0.5 * Math.sin(t * 1.4));
      const cabX = 492 + (618 - 492) * cabF;
      const cabY = 144 + (178 - 144) * cabF;
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(cabX - 4, cabY, 8, 6);

      // Mini Gran Torre Costanera (Costanera Center acristalado de 300m junto al Nodo 4)
      const ccx = 782;
      const ccy = 224;
      const ccGrad = ctx.createLinearGradient(ccx - 8, ccy - 48, ccx + 8, ccy);
      ccGrad.addColorStop(0, '#bae6fd');
      ccGrad.addColorStop(0.5, '#0284c7');
      ccGrad.addColorStop(1, '#1e3a8a');
      ctx.fillStyle = ccGrad;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(ccx - 9, ccy);
      ctx.lineTo(ccx - 6, ccy - 44);
      ctx.lineTo(ccx, ccy - 52);
      ctx.lineTo(ccx + 6, ccy - 44);
      ctx.lineTo(ccx + 9, ccy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Destellos acristalados
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.72)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(ccx - 2, ccy - 44);
      ctx.lineTo(ccx - 3, ccy - 4);
      ctx.moveTo(ccx + 3, ccy - 40);
      ctx.lineTo(ccx + 4, ccy - 4);
      ctx.stroke();

      // Rótulos geográficos claros de Santiago sin superposición
      ctx.textAlign = 'center';
      ctx.font = 'bold 8.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#5c3a14';
      ctx.save();
      ctx.translate(64, 256);
      ctx.rotate(-Math.PI * 0.5);
      ctx.fillText('CORDILLERA DE LA COSTA', 0, 0);
      ctx.restore();

      ctx.font = 'italic bold 9.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#0c4a6e';
      ctx.fillText('RÍO MAPOCHO', 246, 252);

      ctx.font = 'bold 9px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#78350f';
      ctx.fillText('ALAMEDA', 384, 412);
      ctx.fillStyle = '#14532d';
      ctx.fillText('CERRO SANTA LUCÍA', 382, 272);
      ctx.fillStyle = '#f0fdf4';
      ctx.strokeStyle = '#14532d';
      ctx.lineWidth = 2.6;
      ctx.strokeText('PARQUE METROPOLITANO', 442, 114);
      ctx.fillText('PARQUE METROPOLITANO', 442, 114);

      ctx.fillStyle = '#0f172a';
      ctx.fillText('PROVIDENCIA · LAS CONDES', 724, 152);

      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.8;
      ctx.save();
      ctx.translate(924, 344);
      ctx.rotate(-Math.PI * 0.5);
      ctx.strokeText('CORDILLERA DE LOS ANDES', 0, 0);
      ctx.fillText('CORDILLERA DE LOS ANDES', 0, 0);
      ctx.restore();
      ctx.restore();
    }

    renderChileVinaTerrain(ctx) {
      const t = this.time || 0;
      ctx.save();

      // 1. Playas doradas de Viña del Mar y Reñaca en el arco Norte de la bahía
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 13;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(334, 60);
      ctx.quadraticCurveTo(306, 126, 326, 198);
      ctx.quadraticCurveTo(338, 224, 348, 246);
      ctx.stroke();

      // 2. Relieve del anfiteatro de cerros de Valparaíso al Sur-Sureste
      const valpoHills = P([
        [434, 294], [552, 266], [718, 254], [872, 274], [912, 412],
        [752, 456], [534, 444], [430, 396]
      ]);
      const vhGrad = ctx.createLinearGradient(440, 260, 880, 445);
      vhGrad.addColorStop(0, '#dfc596');
      vhGrad.addColorStop(0.55, '#c9a66b');
      vhGrad.addColorStop(1, '#a9844c');
      this.fillLand(ctx, valpoHills, vhGrad, '#78350f', 2.0);

      // Curvas de nivel en anfiteatro sobre los cerros de Valparaíso
      ctx.save();
      smoothClosedPath(ctx, valpoHills);
      ctx.clip();
      ctx.strokeStyle = 'rgba(120, 53, 15, 0.24)';
      ctx.lineWidth = 1.6;
      for (let r = 0; r < 4; r++) {
        ctx.beginPath();
        ctx.arc(412, 348, 120 + r * 58, -0.55, 0.72);
        ctx.stroke();
      }
      ctx.restore();

      // 3. Parque y anfiteatro verde de Quinta Vergara al Noreste (Viña del Mar)
      const qvPoly = P([
        [520, 146], [654, 134], [692, 192], [634, 238], [534, 222]
      ]);
      this.fillLand(ctx, qvPoly, 'rgba(34, 197, 94, 0.42)', '#15803d', 2.0);
      // Concha acústica del anfiteatro Quinta Vergara
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#14532d';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(624, 174, 18, Math.PI, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 4. Estero Marga Marga cruzando Viña del Mar de Este a Oeste hasta el Pacífico
      ctx.save();
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(886, 134);
      ctx.quadraticCurveTo(648, 148, 482, 166);
      ctx.quadraticCurveTo(392, 174, 318, 182);
      ctx.strokeStyle = '#0369a1';
      ctx.lineWidth = 11.5;
      ctx.stroke();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 6.8;
      ctx.stroke();
      ctx.restore();

      // 5. Avenida España serpenteando junto al acantilado entre Viña del Mar y Valparaíso
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.moveTo(354, 200);
      ctx.quadraticCurveTo(372, 256, 412, 306);
      ctx.quadraticCurveTo(398, 342, 384, 368);
      ctx.stroke();

      // 6. Molo de Abrigo y Muelle del Puerto de Valparaíso con contenedores y grúas
      ctx.save();
      ctx.fillStyle = '#475569';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.6;
      // Molo de Abrigo protegiendo el puerto
      ctx.beginPath();
      ctx.moveTo(324, 396);
      ctx.lineTo(358, 354);
      ctx.lineTo(370, 362);
      ctx.lineTo(342, 404);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Muelle de contenedores
      ctx.fillRect(354, 366, 86, 18);
      ctx.strokeRect(354, 366, 86, 18);
      // Contenedores y grúas pórtico
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(362, 354, 14, 12);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(378, 356, 14, 10);
      ctx.fillStyle = '#eab308';
      ctx.fillRect(422, 354, 12, 12);
      ctx.restore();

      // 7. Palmeras de Viña del Mar en la costa norte
      [[336, 114], [350, 96], [422, 124], [468, 128]].forEach(([px, py]) => {
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(px, py + 8);
        ctx.quadraticCurveTo(px + 2, py, px, py - 6);
        ctx.stroke();
        ctx.fillStyle = '#16a34a';
        ctx.beginPath();
        ctx.ellipse(px - 5, py - 7, 6, 2.5, -0.35, 0, Math.PI * 2);
        ctx.ellipse(px + 5, py - 7, 6, 2.5, 0.35, 0, Math.PI * 2);
        ctx.ellipse(px, py - 9, 4, 2.2, 0, 0, Math.PI * 2);
        ctx.fill();
      });

      // 8. Buque mercante y velero animados en la Bahía de Valparaíso
      const shipY = 342 + Math.sin(t * 1.3) * 8;
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.moveTo(156, shipY);
      ctx.lineTo(222, shipY);
      ctx.lineTo(210, shipY + 13);
      ctx.lineTo(164, shipY + 13);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(168, shipY - 9, 16, 9);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(186, shipY - 9, 14, 9);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(200, shipY - 15, 11, 15);

      const boatX = 216 + Math.cos(t * 1.1) * 9;
      ctx.fillStyle = '#7c2d12';
      ctx.fillRect(boatX - 10, 178, 20, 5);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(boatX, 158);
      ctx.lineTo(boatX + 11, 176);
      ctx.lineTo(boatX, 176);
      ctx.closePath();
      ctx.fill();

      // Olas suaves del Pacífico
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.34)';
      ctx.lineWidth = 1.6;
      for (let w = 0; w < 5; w++) {
        const wx = 78 + (w % 2) * 96 + Math.sin(t * 1.3 + w) * 7;
        const wy = 112 + w * 76;
        ctx.beginPath();
        ctx.moveTo(wx - 18, wy);
        ctx.quadraticCurveTo(wx, wy - 4, wx + 18, wy);
        ctx.stroke();
      }
      ctx.restore();
    }

    renderChileVinaOverlay(ctx) {
      ctx.save();
      // Mini Reloj de Flores junto a Viña del Mar (Nodo 1)
      const rfx = 336;
      const rfy = 204;
      ctx.fillStyle = '#22c55e';
      ctx.strokeStyle = '#14532d';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(rfx, rfy, 18, 12, -0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(rfx, rfy, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(rfx, rfy);
      ctx.lineTo(rfx + 4, rfy - 4);
      ctx.moveTo(rfx, rfy);
      ctx.lineTo(rfx - 4, rfy - 1);
      ctx.stroke();

      // Casitas coloridas + Ascensor/Funicular de Cerro Alegre y Concepción junto al Nodo 3
      const hillColors = ['#ef4444', '#3b82f6', '#facc15', '#14b8a6', '#a855f7', '#f97316', '#ec4899', '#22c55e'];
      for (let i = 0; i < 8; i++) {
        const hx = 716 + (i % 4) * 20;
        const hy = 296 + Math.floor(i / 4) * 20;
        ctx.fillStyle = hillColors[i];
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1.1;
        ctx.fillRect(hx, hy, 15, 13);
        ctx.strokeRect(hx, hy, 15, 13);
        ctx.fillStyle = '#fef3c7';
        ctx.fillRect(hx + 4, hy + 4, 4, 4);
      }
      // Rieles inclinados del Ascensor / Funicular porteño
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(698, 342);
      ctx.lineTo(742, 286);
      ctx.stroke();
      ctx.fillStyle = '#eab308';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.1;
      ctx.fillRect(714, 308, 10, 9);
      ctx.strokeRect(714, 308, 10, 9);

      // Rótulos geográficos limpios de Viña del Mar y Valparaíso sin superposición
      ctx.textAlign = 'center';
      ctx.font = 'bold 8.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#78350f';
      ctx.fillText('PLAYA REÑACA', 392, 98);
      ctx.fillText('VIÑA DEL MAR', 554, 118);

      ctx.font = 'italic bold 9px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#0c4a6e';
      ctx.fillText('ESTERO MARGA MARGA', 782, 134);

      ctx.font = 'bold 8.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#7c2d12';
      ctx.fillText('CERRO ALEGRE Y CONCEPCIÓN', 812, 266);

      ctx.font = 'italic bold 9.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#e0f2fe';
      ctx.fillText('BAHÍA DE VALPARAÍSO', 186, 366);
      ctx.font = 'bold 8.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('MOLO DE ABRIGO', 216, 422);
      ctx.restore();
    }

    renderChileAtacamaTerrain(ctx) {
      const t = this.time || 0;
      ctx.save();

      // 1. Terrazas y ondas de dunas ocres/terracota del Desierto de Atacama
      ctx.strokeStyle = 'rgba(154, 52, 18, 0.22)';
      ctx.lineWidth = 2.6;
      for (let dy = 104; dy <= 474; dy += 52) {
        ctx.beginPath();
        ctx.moveTo(0, dy);
        ctx.quadraticCurveTo(280, dy - 22, 580, dy + 14);
        ctx.quadraticCurveTo(790, dy + 28, 960, dy - 12);
        ctx.stroke();
      }

      // 2. Cordillera de la Sal y crestas rojizas del Valle de la Luna al Oeste
      const lunaPoly = P([
        [68, 224], [156, 188], [268, 212], [312, 266], [284, 326], [178, 344], [84, 310]
      ]);
      const lunaGrad = ctx.createLinearGradient(80, 190, 300, 340);
      lunaGrad.addColorStop(0, 'rgba(180, 62, 32, 0.56)');
      lunaGrad.addColorStop(1, 'rgba(154, 52, 18, 0.34)');
      this.fillLand(ctx, lunaPoly, lunaGrad, '#9a3412', 2.0);
      // Crestas afiladas de arenisca y Duna Mayor
      const lunaRidges = [
        { x: 126, y: 274, w: 62, h: 42 },
        { x: 174, y: 256, w: 68, h: 48 },
        { x: 258, y: 244, w: 58, h: 36 }
      ];
      lunaRidges.forEach((rk) => {
        ctx.fillStyle = 'rgba(154, 52, 18, 0.55)';
        ctx.beginPath();
        ctx.moveTo(rk.x - rk.w * 0.5, rk.y);
        ctx.lineTo(rk.x, rk.y - rk.h);
        ctx.lineTo(rk.x + rk.w * 0.5, rk.y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(253, 186, 116, 0.38)';
        ctx.beginPath();
        ctx.moveTo(rk.x, rk.y - rk.h);
        ctx.lineTo(rk.x + rk.w * 0.5, rk.y);
        ctx.lineTo(rk.x + rk.w * 0.08, rk.y);
        ctx.closePath();
        ctx.fill();
      });

      // 3. Campo Geotérmico de Géiseres del Tatio al Norte (4.320m) con pozas termales y fumarolas animadas
      ctx.fillStyle = 'rgba(241, 245, 249, 0.65)';
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(462, 146, 78, 30, -0.06, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      [[412, 148], [514, 142]].forEach(([gx, gy], idx) => {
        ctx.fillStyle = '#06b6d4';
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(gx, gy, 18, 9, 0.08, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        for (let p = 0; p < 3; p++) {
          const drift = (t * 16 + p * 9 + idx * 5) % 26;
          ctx.fillStyle = `rgba(255, 255, 255, ${0.76 - drift / 34})`;
          ctx.beginPath();
          ctx.arc(gx - 5 + p * 5, gy - 6 - drift, 4 + drift * 0.20, 0, Math.PI * 2);
          ctx.fill();
        }
      });

      // 4. Oasis verde de San Pedro de Atacama en el centro-norte del Salar
      ctx.fillStyle = 'rgba(34, 197, 94, 0.52)';
      ctx.strokeStyle = '#15803d';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(416, 256, 26, 12, -0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 5. Gran Salar de Atacama blanco brillante (Centro-Sur) con Laguna Chaxa y flamencos rosados
      const salarPoly = P([
        [374, 324], [488, 304], [614, 318], [662, 366], [626, 424],
        [506, 444], [386, 424], [344, 374]
      ]);
      const salGrad = ctx.createLinearGradient(350, 310, 650, 440);
      salGrad.addColorStop(0, '#fffbeb');
      salGrad.addColorStop(0.55, '#f8fafc');
      salGrad.addColorStop(1, '#e2e8f0');
      this.fillLand(ctx, salarPoly, salGrad, '#d97706', 2.4);

      // Textura de polígonos de sal y lagunas turquesas dentro del Salar
      ctx.save();
      smoothClosedPath(ctx, salarPoly);
      ctx.clip();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
      ctx.lineWidth = 1.0;
      for (let sx = 356; sx <= 650; sx += 28) {
        ctx.beginPath();
        ctx.moveTo(sx, 304);
        ctx.lineTo(sx - 12, 448);
        ctx.stroke();
      }
      ctx.fillStyle = '#06b6d4';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(442, 368, 44, 18, -0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(578, 364, 36, 15, 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Flamencos andinos rosados
      [[424, 368], [452, 364], [574, 362]].forEach(([fx, fy]) => {
        ctx.fillStyle = '#f472b6';
        ctx.beginPath();
        ctx.arc(fx, fy - 4, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#be185d';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(fx, fy - 1);
        ctx.lineTo(fx, fy + 5);
        ctx.stroke();
      });
      ctx.restore();

      // 6. Lagunas Altiplánicas turquesas (Miscanti y Miñiques) al Sureste
      ctx.fillStyle = '#0284c7';
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(738, 394, 30, 13, -0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(786, 408, 18, 9, 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 7. Cordón volcánico de los Andes al Este: Volcán Licancabur cónico nevado + Juriques
      const volcPeaks = [
        { x: 874, y: 158, w: 118, h: 72, snow: 0.34 },
        { x: 882, y: 312, w: 156, h: 118, snow: 0.40 }, // Volcán Licancabur (5.916m)
        { x: 932, y: 360, w: 106, h: 74, snow: 0.30 },  // Volcán Juriques
        { x: 892, y: 458, w: 142, h: 86, snow: 0.32 }
      ];
      volcPeaks.forEach((pk) => {
        ctx.fillStyle = 'rgba(100, 52, 38, 0.72)';
        ctx.beginPath();
        ctx.moveTo(pk.x - pk.w * 0.5, pk.y);
        ctx.lineTo(pk.x, pk.y - pk.h);
        ctx.lineTo(pk.x + pk.w * 0.5, pk.y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(248, 250, 252, 0.88)';
        ctx.beginPath();
        ctx.moveTo(pk.x - pk.w * pk.snow * 0.52, pk.y - pk.h * (1 - pk.snow));
        ctx.lineTo(pk.x, pk.y - pk.h);
        ctx.lineTo(pk.x + pk.w * pk.snow * 0.52, pk.y - pk.h * (1 - pk.snow));
        ctx.closePath();
        ctx.fill();
      });
      ctx.restore();
    }

    renderChileAtacamaOverlay(ctx) {
      ctx.save();
      // Mini antenas parabólicas blancas del Observatorio ALMA sobre el Llano de Chajnantor
      [[694, 212], [712, 200], [794, 206], [812, 222]].forEach(([ax, ay]) => {
        ctx.fillStyle = '#475569';
        ctx.fillRect(ax - 1.5, ay, 3, 7);
        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(ax, ay, 6.5, Math.PI * 0.85, Math.PI * 1.95);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      });

      // Rótulos geográficos claros del Desierto de Atacama sin superposición
      ctx.textAlign = 'center';
      ctx.font = 'bold 8.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#7c2d12';
      ctx.fillText('CORDILLERA DE LA SAL', 176, 198);

      ctx.fillStyle = '#0c4a6e';
      ctx.fillText('EL TATIO · 4.320m', 462, 114);

      ctx.fillStyle = '#14532d';
      ctx.fillText('SAN PEDRO', 376, 252);

      ctx.font = 'italic bold 9.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#0e7490';
      ctx.fillText('SALAR DE ATACAMA · LAGUNA CHAXA', 506, 452);

      ctx.font = 'bold 8.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#0c4a6e';
      ctx.fillText('LAGUNAS ALTIPLÁNICAS', 754, 434);

      ctx.fillStyle = '#334155';
      ctx.fillText('LLANO DE CHAJNANTOR · 5.000m', 748, 178);

      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#7c2d12';
      ctx.lineWidth = 2.6;
      ctx.strokeText('VOLCÁN LICANCABUR', 874, 330);
      ctx.fillText('VOLCÁN LICANCABUR', 874, 330);
      ctx.restore();
    }

    renderChilePascuaTerrain(ctx) {
      const rn = CITY_SUBMAPS.chile_pascua;
      ctx.save();

      // 1. Islotes Motu Nui, Motu Iti y Motu Kao Kao frente al acantilado SO de Rano Kau
      ctx.fillStyle = '#4d7c0f';
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.4;
      [[174, 404, 12, 7], [194, 412, 7, 5], [164, 388, 5, 4]].forEach(([mx, my, rx, ry]) => {
        ctx.beginPath();
        ctx.ellipse(mx, my, rx, ry, -0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });

      // 2. Relieve volcánico interior recortado dentro del triángulo de Rapa Nui
      ctx.save();
      smoothClosedPath(ctx, rn.islandPoly);
      ctx.clip();

      // Praderas onduladas de Maunga Terevaka (vértice Norte) y Península de Poike (vértice Este)
      ctx.fillStyle = 'rgba(21, 128, 61, 0.34)';
      ctx.beginPath();
      ctx.ellipse(394, 192, 92, 54, -0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(101, 163, 13, 0.45)';
      ctx.beginPath();
      ctx.ellipse(762, 248, 66, 36, 0.14, 0, Math.PI * 2);
      ctx.fill();

      // Playa de arena blanca de Anakena al Norte + bahía turquesa
      ctx.fillStyle = '#fef3c7';
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(486, 132, 42, 13, 0.06, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Palmeras de Playa Anakena
      [[452, 136], [516, 138], [528, 144]].forEach(([px, py]) => {
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px, py + 6);
        ctx.lineTo(px, py - 5);
        ctx.stroke();
        ctx.fillStyle = '#15803d';
        ctx.beginPath();
        ctx.ellipse(px - 4, py - 6, 5, 2.2, -0.3, 0, Math.PI * 2);
        ctx.ellipse(px + 4, py - 6, 5, 2.2, 0.3, 0, Math.PI * 2);
        ctx.fill();
      });

      // Cráter gigante del Volcán Rano Kau al Suroeste con su laguna interior turquesa
      ctx.fillStyle = '#365314';
      ctx.strokeStyle = '#1a2e05';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(266, 344, 42, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#0284c7';
      ctx.beginPath();
      ctx.arc(266, 344, 26, 0, Math.PI * 2);
      ctx.fill();
      // Parches de totora verde flotando en la laguna de Rano Kau
      ctx.fillStyle = 'rgba(132, 204, 22, 0.62)';
      ctx.beginPath();
      ctx.ellipse(258, 338, 9, 5, 0.3, 0, Math.PI * 2);
      ctx.ellipse(276, 350, 7, 4, -0.2, 0, Math.PI * 2);
      ctx.fill();

      // Cráter Cantera Rano Raraku (toba volcánica ocre-verde en el interior centro-este)
      ctx.fillStyle = '#4d7c0f';
      ctx.strokeStyle = '#365314';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.ellipse(562, 250, 42, 28, -0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#0ea5e9';
      ctx.beginPath();
      ctx.ellipse(558, 250, 16, 10, -0.18, 0, Math.PI * 2);
      ctx.fill();

      // Poblado costero de Hanga Roa al Oeste (casitas coloridas + caleta)
      const hrCols = ['#ef4444', '#facc15', '#38bdf8', '#f8fafc'];
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = hrCols[i];
        ctx.fillRect(236 + i * 9, 274 + (i % 2) * 7, 7, 6);
      }
      ctx.restore();
      ctx.restore();
    }

    renderChilePascuaOverlay(ctx) {
      ctx.save();
      // Helper para dibujar un Moái 16-bit de perfil mirando hacia el INTERIOR de la isla (dir = -1 izquierda, +1 derecha)
      const drawMoai = (mx, my, h, dir = -1, hasPukao = true) => {
        ctx.fillStyle = '#64748b';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(mx - 3, my);
        ctx.lineTo(mx - 3, my - h);
        ctx.lineTo(mx + 3, my - h);
        ctx.lineTo(mx + 3, my);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Nariz prominente orientada hacia el interior de la isla
        ctx.fillStyle = '#94a3b8';
        ctx.beginPath();
        ctx.moveTo(mx + dir * 3, my - h * 0.72);
        ctx.lineTo(mx + dir * 6, my - h * 0.48);
        ctx.lineTo(mx + dir * 3, my - h * 0.44);
        ctx.closePath();
        ctx.fill();
        if (hasPukao) {
          ctx.fillStyle = '#b45309';
          ctx.fillRect(mx - 3.5, my - h - 3.5, 7, 4);
        }
      };

      // Plataforma ceremonial Ahu Tongariki al Este con hilera de Moáis mirando hacia el INTERIOR (Oeste)
      ctx.fillStyle = '#475569';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.3;
      ctx.fillRect(764, 294, 48, 8);
      ctx.strokeRect(764, 294, 48, 8);
      for (let m = 0; m < 5; m++) {
        drawMoai(770 + m * 9, 294, 15 + (m === 2 ? 3 : 0), -1, m === 1 || m === 3);
      }

      // Ahu Nau Nau en Playa Anakena (Moáis con Pukao rojo mirando hacia el interior)
      ctx.fillStyle = '#475569';
      ctx.fillRect(512, 152, 28, 5);
      for (let m = 0; m < 3; m++) {
        drawMoai(517 + m * 9, 152, 12, -1, true);
      }

      // Moáis tallados en la ladera de la cantera Rano Raraku
      drawMoai(606, 246, 13, -1, false);
      drawMoai(616, 254, 11, -1, false);

      // Rótulos geográficos claros de Rapa Nui sin superposición
      ctx.textAlign = 'center';
      ctx.font = 'bold 8.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#fef9c3';
      ctx.strokeStyle = '#14532d';
      ctx.lineWidth = 2.4;
      ctx.strokeText('MAUNGA TEREVAKA', 344, 198);
      ctx.fillText('MAUNGA TEREVAKA', 344, 198);
      ctx.strokeText('PENÍNSULA DE POIKE', 782, 224);
      ctx.fillText('PENÍNSULA DE POIKE', 782, 224);
      ctx.strokeText('HANGA ROA', 262, 266);
      ctx.fillText('HANGA ROA', 262, 266);

      ctx.strokeStyle = '#0c4a6e';
      ctx.strokeText('BAHÍA ANAKENA', 488, 110);
      ctx.fillText('BAHÍA ANAKENA', 488, 110);
      ctx.strokeText('ORONGO · MOTU NUI', 194, 428);
      ctx.fillText('ORONGO · MOTU NUI', 194, 428);

      ctx.font = 'italic bold 12px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(224, 242, 254, 0.86)';
      ctx.fillText('OCÉANO PACÍFICO SUR', 480, 458);
      ctx.restore();
    }

    renderUshuaiaTerrain(ctx) {
      ctx.save();
      // Bosque subantártico oscuro del Parque Nacional Tierra del Fuego al Oeste
      const pnPoly = P([
        [0, 165], [225, 178], [268, 265], [248, 344], [164, 346], [110, 368], [68, 344], [0, 352]
      ]);
      this.fillLand(ctx, pnPoly, 'rgba(22, 101, 52, 0.34)', 'rgba(20, 83, 45, 0.45)', 1.8);

      // Muralla nevada de los Andes Fueguinos al Norte (Cadena Martial / Glaciar Martial y Monte Olivia)
      const peaks = [
        { x: 112, y: 162, w: 108, h: 66 },
        { x: 256, y: 154, w: 126, h: 74 },
        { x: 382, y: 158, w: 122, h: 76 },
        { x: 526, y: 152, w: 132, h: 86 }, // Cadena Martial
        { x: 642, y: 164, w: 114, h: 74 },
        { x: 734, y: 176, w: 102, h: 98 }, // Monte Olivia (pico icónico agudo)
        { x: 822, y: 184, w: 118, h: 72 }, // Cinco Hermanos
        { x: 912, y: 190, w: 102, h: 60 }
      ];
      peaks.forEach((pk) => {
        ctx.fillStyle = 'rgba(51, 65, 85, 0.46)';
        ctx.beginPath();
        ctx.moveTo(pk.x - pk.w * 0.5, pk.y);
        ctx.lineTo(pk.x, pk.y - pk.h);
        ctx.lineTo(pk.x + pk.w * 0.5, pk.y);
        ctx.closePath();
        ctx.fill();

        // Casquete glaciar nevado blanco-celeste
        ctx.fillStyle = 'rgba(248, 250, 252, 0.86)';
        ctx.beginPath();
        ctx.moveTo(pk.x - pk.w * 0.25, pk.y - pk.h * 0.50);
        ctx.lineTo(pk.x, pk.y - pk.h);
        ctx.lineTo(pk.x + pk.w * 0.25, pk.y - pk.h * 0.48);
        ctx.lineTo(pk.x + pk.w * 0.08, pk.y - pk.h * 0.40);
        ctx.lineTo(pk.x - pk.w * 0.08, pk.y - pk.h * 0.56);
        ctx.closePath();
        ctx.fill();
      });

      // Recorrido sinuoso del Tren del Fin del Mundo desde la entrada oeste hacia Bahía Lapataia
      ctx.save();
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 3.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(306, 286);
      ctx.quadraticCurveTo(222, 272, 162, 256);
      ctx.quadraticCurveTo(106, 288, 92, 344);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Bahía Encerrada (espejo de agua protegido detrás de la península del Aeropuerto)
      ctx.save();
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#0369a1';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(308, 344, 24, 11, -0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Pista del Aeropuerto Internacional Malvinas Argentinas sobre la península estrecha al suroeste
      ctx.save();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 7;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(266, 376);
      ctx.lineTo(350, 386);
      ctx.stroke();
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(270, 376.5);
      ctx.lineTo(346, 385.5);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Puerto / muelle céntrico de Ushuaia internándose en la bahía en herradura
      ctx.save();
      ctx.fillStyle = '#64748b';
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(436, 318);
      ctx.lineTo(446, 318);
      ctx.lineTo(458, 354);
      ctx.lineTo(448, 356);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Casitas fueguinas de techos coloridos en la ladera de la ciudad
      const houseColors = ['#ef4444', '#f59e0b', '#0284c7', '#10b981', '#e11d48'];
      for (let h = 0; h < 8; h++) {
        const hx = 368 + h * 18;
        const hy = 294 + (h % 2) * 8;
        ctx.fillStyle = houseColors[h % houseColors.length];
        ctx.fillRect(hx, hy, 8, 6);
      }
      ctx.restore();

      // Bosques australes de lengas y ñires con copa nevada (concentrados en el Parque Nacional al Oeste)
      const trees = [
        [44, 232], [68, 258], [92, 224], [116, 294], [148, 322],
        [204, 214], [228, 298], [262, 242], [568, 272], [622, 256]
      ];
      trees.forEach(([tx, ty]) => {
        ctx.fillStyle = '#5c4033';
        ctx.fillRect(tx - 2, ty - 4, 4, 8);
        ctx.fillStyle = 'rgba(20, 83, 45, 0.86)';
        ctx.beginPath();
        ctx.moveTo(tx - 9, ty - 2);
        ctx.lineTo(tx, ty - 18);
        ctx.lineTo(tx + 9, ty - 2);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(248, 250, 252, 0.78)';
        ctx.beginPath();
        ctx.moveTo(tx - 5, ty - 10);
        ctx.lineTo(tx, ty - 18);
        ctx.lineTo(tx + 5, ty - 10);
        ctx.closePath();
        ctx.fill();
      });

      // Faro Les Éclaireurs (torre roja y blanca en el islote sudeste del Canal Beagle)
      ctx.save();
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(784, 322, 7, 18);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(784, 328, 7, 5);
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(787.5, 320, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Olas suaves en el Canal Beagle
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.34)';
      ctx.lineWidth = 1.6;
      const tWave = this.time || 0;
      for (let w = 0; w < 6; w++) {
        const wx = 120 + w * 138 + Math.sin(tWave * 1.4 + w) * 8;
        const wy = 414 + (w % 2) * 32;
        ctx.beginPath();
        ctx.moveTo(wx - 22, wy);
        ctx.quadraticCurveTo(wx, wy - 5, wx + 22, wy);
        ctx.stroke();
      }
      ctx.restore();
    }

    renderUshuaiaOverlay(ctx) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = 'bold 9px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.fillText('PARQUE NACIONAL TDF', 94, 198);
      ctx.fillText('GLACIAR MARTIAL', 566, 134);
      ctx.fillText('MONTE OLIVIA', 742, 138);

      ctx.font = 'italic bold 8.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(224, 242, 254, 0.90)';
      ctx.fillText('BAHÍA LAPATAIA', 102, 386);
      ctx.fillText('AEROPUERTO', 308, 418);
      ctx.fillStyle = '#0c4a6e';
      ctx.fillText('BAHÍA ENCERRADA', 302, 330);

      ctx.font = 'italic bold 9px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(224, 242, 254, 0.88)';
      ctx.fillText('ISLOTE LES ÉCLAIREURS', 752, 422);
      ctx.restore();
    }

    drawEdge(ctx, idx, edgeObj = null, forcedMode = null) {
      const e = edgeObj || this.edges[idx];
      const n = e.points.length;
      let mode = forcedMode;
      if (!mode) {
        const aUnlocked = this.displayUnlocked(e.a);
        const bUnlocked = this.displayUnlocked(e.b);
        const defA = this.cityDef(e.a);
        const defB = this.cityDef(e.b);
        const isAnimEdge = this.anim && this.anim.scope !== 'city' && this.anim.edgeIdx === idx && this.anim.phase < 2;
        if (isAnimEdge) {
          mode = 'anim';
        } else if (aUnlocked && bUnlocked) {
          mode = 'full';
        } else if (!defA.playable || !defB.playable) {
          mode = 'faint';
        } else if (aUnlocked && !bUnlocked) {
          mode = defB.playable ? 'hidden' : 'faint';
        } else {
          mode = 'hidden';
        }
      }
      if (mode === 'hidden') return;

      ctx.save();
      for (let i = 1; i < n - 1; i++) {
        let r;
        let fill;
        let stroke = null;
        if (mode === 'faint') {
          r = 2.3;
          fill = 'rgba(226, 232, 240, 0.45)';
        } else {
          if (mode === 'anim') {
            const rank = this.anim.rank[i];
            if (rank > this.anim.dotsShown) continue;
            const isNewest = rank === this.anim.dotsShown;
            r = isNewest ? 5.4 : 3.2;
          } else {
            r = 3.1 + 0.9 * Math.sin(this.time * 5 - i * 0.55);
          }
          fill = '#fde047';
          stroke = '#7c2d12';
        }
        ctx.beginPath();
        ctx.arc(e.points[i].x, e.points[i].y, Math.max(1.5, r), 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
        if (stroke) {
          ctx.lineWidth = 1.4;
          ctx.strokeStyle = stroke;
          ctx.stroke();
        }
      }
      if (mode === 'faint') {
        const mid = e.points[Math.floor(n / 2)];
        ctx.font = 'bold 15px "Segoe UI", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.fillText('?', mid.x, mid.y - 8);
      }
      ctx.restore();
    }

    drawNode(ctx, x, y, o) {
      const baseR = o.radius || 17;
      const r = baseR * (o.scale || 1);
      const t = this.time;
      ctx.save();
      ctx.translate(x, y);

      // Anillos de efecto 'Unlock'
      if (o.fxT !== null && o.fxT !== undefined && o.fxT < 1.5) {
        for (let k = 0; k < 3; k++) {
          const rt = o.fxT - k * 0.2;
          if (rt <= 0) continue;
          const rr = baseR + rt * 62;
          ctx.beginPath();
          ctx.arc(0, 0, rr, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(253, 224, 71, ${Math.max(0, 0.9 - rt * 0.75)})`;
          ctx.lineWidth = 3.2;
          ctx.stroke();
        }
        const flash = Math.max(0, 1 - o.fxT * 2.2);
        if (flash > 0) {
          const fg = ctx.createRadialGradient(0, 0, 2, 0, 0, 52);
          fg.addColorStop(0, `rgba(255, 255, 255, ${flash})`);
          fg.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.arc(0, 0, 52, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (!o.locked) {
        const pulse = 0.55 + 0.25 * Math.sin(t * 4);
        const glow = ctx.createRadialGradient(0, 0, 3, 0, 0, r + 20);
        glow.addColorStop(0, `rgba(253, 224, 71, ${pulse})`);
        glow.addColorStop(1, 'rgba(253, 224, 71, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, r + 20, 0, Math.PI * 2);
        ctx.fill();
      }

      // Sombra
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
      ctx.beginPath();
      ctx.ellipse(2, r * 0.8, r * 0.95, r * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();

      // Cuerpo del nodo
      const body = ctx.createRadialGradient(-r * 0.3, -r * 0.35, 2, 0, 0, r);
      if (o.locked) {
        body.addColorStop(0, '#cbd5e1');
        body.addColorStop(1, '#64748b');
      } else if (o.completed) {
        body.addColorStop(0, '#bbf7d0');
        body.addColorStop(1, '#16a34a');
      } else {
        body.addColorStop(0, '#fef08a');
        body.addColorStop(0.55, '#f59e0b');
        body.addColorStop(1, '#dc2626');
      }
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = body;
      ctx.fill();
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = '#0f172a';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r - 3.4, 0, Math.PI * 2);
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (o.locked) {
        ctx.font = `${Math.round(r * 1.05)}px "Segoe UI Emoji", "Segoe UI", sans-serif`;
        ctx.fillText('🔒', 0, 1);
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 3;
        ctx.font = `900 ${Math.round(r * 1.05)}px "Segoe UI", system-ui, sans-serif`;
        ctx.strokeText(String(o.number), 0, 1);
        ctx.fillText(String(o.number), 0, 1);
      }
      ctx.textBaseline = 'alphabetic';

      if (o.completed && !o.locked) {
        ctx.font = '15px "Segoe UI Emoji", "Segoe UI", sans-serif';
        ctx.fillText('⭐', r * 0.8, -r * 0.85);
      }
      if (o.icon && !o.locked) {
        ctx.font = '14px "Segoe UI Emoji", "Segoe UI", sans-serif';
        ctx.fillText(o.icon, -r * 0.85, -r * 0.85);
      } else if (o.relicCollected && !o.locked) {
        ctx.save();
        ctx.translate(-r * 0.84, -r * 0.82);
        ctx.fillStyle = '#fbbf24';
        ctx.strokeStyle = '#451a03';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, 8.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = '10px "Segoe UI Emoji", "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(o.relicIcon || '✨', 0, 0.5);
        ctx.restore();
      }

      if (o.selected) {
        ctx.save();
        ctx.rotate(t * 1.1);
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 9, 0, Math.PI * 2);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // Etiqueta
      if (o.label) {
        ctx.save();
        ctx.textAlign = 'center';
        const lx = x + (o.labelDx || 0);
        const ly = y + r + 17 + (o.labelDy || 0);
        const hasSub = !!o.sublabel;
        ctx.font = 'bold 13px "Segoe UI", system-ui, sans-serif';
        const mainW = ctx.measureText(o.label).width;
        let subW = 0;
        if (hasSub) {
          ctx.font = 'bold 10px "Segoe UI", system-ui, sans-serif';
          subW = ctx.measureText(o.sublabel).width;
          ctx.font = 'bold 13px "Segoe UI", system-ui, sans-serif';
        }
        const tw = Math.max(mainW, subW) + 20;
        ctx.fillStyle = o.locked ? 'rgba(30, 41, 59, 0.82)' : 'rgba(9, 13, 22, 0.88)';
        ctx.strokeStyle = o.locked ? '#64748b' : (o.borderColor || '#fbbf24');
        ctx.lineWidth = 1.8;
        const ph = hasSub ? 34 : 22;
        ctx.beginPath();
        ctx.roundRect(lx - tw * 0.5, ly - 15, tw, ph, 8);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = o.locked ? '#cbd5e1' : '#fef08a';
        ctx.fillText(o.label, lx, ly);
        if (hasSub) {
          ctx.font = 'bold 10px "Segoe UI", system-ui, sans-serif';
          ctx.fillStyle = o.locked ? '#94a3b8' : (o.sublabelColor || '#e2e8f0');
          ctx.fillText(o.sublabel, lx, ly + 14);
        }
        ctx.restore();
      }
    }

    getCityRelicIcon(cityKey) {
      const k = normalizeRelicCityKey(cityKey);
      const defs = global.RELIC_DEFS || {};
      if (k && defs[k] && defs[k].icon) return defs[k].icon;
      const fallbackIcons = {
        barcelona: '🐉',
        madrid: '🐻',
        palma: '🏰',
        canarias: '🌋',
        buenosaires: '🎭',
        rosario: '🏛️',
        cordoba: '🏔️',
        ushuaia: '🐧'
      };
      return (k && fallbackIcons[k]) || '✨';
    }

    drawSecretPath(ctx, edgeObj, unlocked) {
      if (!edgeObj || !Array.isArray(edgeObj.points) || edgeObj.points.length < 2) return;
      const pts = edgeObj.points;
      const isAnimating = this.anim && this.anim.scope !== 'city' && this.anim.to === edgeObj.b;
      if (isAnimating && this.anim.phase === 0) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.setLineDash([6, 6]);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.22)';
        ctx.lineWidth = 2.0;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
        return;
      }
      if (isAnimating && this.anim.phase === 1) {
        const limit = Math.min(pts.length - 1, Math.max(0, this.anim.dotsShown || 0));
        ctx.save();
        for (let r = 1; r <= limit; r++) {
          const ptIdx = this.anim.order ? this.anim.order[r] : r;
          const p = pts[ptIdx];
          if (!p) continue;
          const isTip = r === limit;
          if (isTip) {
            ctx.shadowColor = '#fbbf24';
            ctx.shadowBlur = 12;
          } else {
            ctx.shadowBlur = 0;
          }
          ctx.beginPath();
          ctx.arc(p.x, p.y, isTip ? 5.2 : 3.2, 0, Math.PI * 2);
          ctx.fillStyle = isTip ? '#fef08a' : '#fde047';
          ctx.fill();
          ctx.lineWidth = 1.4;
          ctx.strokeStyle = '#78350f';
          ctx.stroke();
        }
        ctx.restore();
        return;
      }
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.setLineDash([6, 6]);
      if (unlocked) {
        const pulseGlow = 8 + 5 * Math.sin(this.time * 4.2);
        ctx.lineDashOffset = -(this.time * 22) % 12;
        ctx.shadowColor = '#fbbf24';
        ctx.shadowBlur = pulseGlow;
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
        ctx.lineWidth = 5.4;
        ctx.stroke();

        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2.6;
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.34)';
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
      ctx.restore();
    }

    drawSecretNode(ctx, secretNode, opts = {}) {
      if (!secretNode) return;
      const x = secretNode.x + (opts.shakeX || 0);
      const y = secretNode.y;
      const r = secretNode.radius || 22;
      const t = this.time;
      const unlocked = !!opts.unlocked;
      const completed = !!opts.completed;
      const selected = !!opts.selected;
      const hovered = !!opts.hovered;

      ctx.save();
      ctx.translate(x, y);

      if (!unlocked) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.48)';
        ctx.strokeStyle = hovered || selected ? 'rgba(253, 224, 71, 0.85)' : 'rgba(251, 191, 36, 0.50)';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `${Math.round(r * 0.85)}px "Segoe UI Emoji", "Segoe UI", sans-serif`;
        ctx.fillText('🔒', 0, 1);
        ctx.textBaseline = 'alphabetic';

        if (selected || hovered) {
          ctx.save();
          ctx.rotate(t * 1.1);
          ctx.setLineDash([6, 6]);
          ctx.beginPath();
          ctx.arc(0, 0, r + 8, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(253, 224, 71, 0.88)';
          ctx.lineWidth = 2.0;
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();

        if (selected || hovered) {
          const lx = x + (opts.labelDx || 0);
          const ly = y + r + 16 + (opts.labelDy || 0);
          const hintText =
            secretNode.country === 'argentina'
              ? '4/4 Reliquias Arg.'
              : secretNode.country === 'chile'
              ? '4/4 Reliquias Chile'
              : '4/4 Reliquias Esp.';
          ctx.save();
          ctx.textAlign = 'center';
          ctx.font = 'bold 11px "Segoe UI", system-ui, sans-serif';
          const tw = Math.max(ctx.measureText('🔒 BONUS SECRETO').width, ctx.measureText(hintText).width) + 20;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.roundRect(lx - tw * 0.5, ly - 14, tw, 31, 8);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#fde047';
          ctx.fillText('🔒 BONUS SECRETO', lx, ly - 1);
          ctx.font = 'bold 9.5px "Segoe UI", system-ui, sans-serif';
          ctx.fillStyle = '#fca5a5';
          ctx.fillText(hintText, lx, ly + 12);
          ctx.restore();
        }
        return;
      }

      // Halo dorado pulsante (solo si aún está disponible y no sellado/completado)
      if (!completed) {
        const pulse = 0.55 + 0.25 * Math.sin(t * 4.4);
        const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, r + 24);
        glow.addColorStop(0, `rgba(253, 224, 71, ${pulse})`);
        glow.addColorStop(0.55, 'rgba(251, 191, 36, 0.26)');
        glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, r + 24, 0, Math.PI * 2);
        ctx.fill();

        // Destellos giratorios exteriores del medallón dorado
        ctx.save();
        ctx.rotate(t * 0.85);
        for (let i = 0; i < 8; i++) {
          const ang = (i * Math.PI) / 4;
          const rayLen = i % 2 === 0 ? r + 10 : r + 6;
          ctx.save();
          ctx.rotate(ang);
          ctx.fillStyle = i % 2 === 0 ? 'rgba(254, 240, 138, 0.85)' : 'rgba(251, 191, 36, 0.65)';
          ctx.beginPath();
          ctx.moveTo(-2.6, -r + 2);
          ctx.lineTo(0, -rayLen);
          ctx.lineTo(2.6, -r + 2);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();
      }

      // Sombra y cuerpo del medallón dorado (apagado/sellado al estar completado)
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      ctx.beginPath();
      ctx.ellipse(2, r * 0.82, r * 0.96, r * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();

      const medGrad = ctx.createRadialGradient(-r * 0.32, -r * 0.35, 2, 0, 0, r);
      if (completed) {
        medGrad.addColorStop(0, '#cbd5e1');
        medGrad.addColorStop(0.52, '#64748b');
        medGrad.addColorStop(1, '#334155');
      } else {
        medGrad.addColorStop(0, '#fef9c3');
        medGrad.addColorStop(0.52, '#fbbf24');
        medGrad.addColorStop(1, '#b45309');
      }
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = medGrad;
      ctx.fill();
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = completed ? '#0f172a' : '#451a03';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r - 3.6, 0, Math.PI * 2);
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = completed ? 'rgba(148, 163, 184, 0.7)' : 'rgba(255, 255, 255, 0.82)';
      ctx.stroke();

      // Estrella central (fija cuando está completado/sellado)
      ctx.save();
      if (!completed) {
        ctx.rotate(Math.sin(t * 2.2) * 0.14);
        const starScale = 1 + 0.06 * Math.sin(t * 5);
        ctx.scale(starScale, starScale);
      }
      const outerR = r * 0.62;
      const innerR = r * 0.28;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rad = i % 2 === 0 ? outerR : innerR;
        const sx = Math.cos(a) * rad;
        const sy = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();
      ctx.fillStyle = completed ? '#cbd5e1' : '#ffffff';
      ctx.fill();
      ctx.lineWidth = 2.0;
      ctx.strokeStyle = completed ? '#1e293b' : '#78350f';
      ctx.stroke();
      ctx.restore();

      if (completed) {
        ctx.save();
        ctx.translate(r * 0.78, -r * 0.78);
        ctx.fillStyle = '#16a34a';
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(0, 0, 9.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 11px "Segoe UI", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('✓', 0, 0.5);
        ctx.restore();

        ctx.font = '13px "Segoe UI Emoji", "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('🔒', -r * 0.82, -r * 0.72);
      }

      if (selected) {
        ctx.save();
        ctx.rotate(t * 1.25);
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, r + 10, 0, Math.PI * 2);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // Etiqueta del nodo secreto
      ctx.save();
      ctx.textAlign = 'center';
      const lx = x + (opts.labelDx || 0);
      const ly = y + r + 17 + (opts.labelDy || 0);
      const subText = completed
        ? (opts.highScore > 0 ? `✓ COMPLETADO · ${opts.highScore}` : '✓ COMPLETADO · SELLADO')
        : '✨ BONUS FRENÉTICO';
      ctx.font = '900 12.5px "Segoe UI", system-ui, sans-serif';
      const mainW = ctx.measureText(secretNode.label).width;
      ctx.font = 'bold 9.5px "Segoe UI", system-ui, sans-serif';
      const subW = ctx.measureText(subText).width;
      const tw = Math.max(mainW, subW) + 22;
      ctx.fillStyle = completed ? 'rgba(15, 23, 42, 0.92)' : 'rgba(20, 14, 6, 0.92)';
      ctx.strokeStyle = completed ? '#64748b' : '#fbbf24';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.roundRect(lx - tw * 0.5, ly - 15, tw, 34, 8);
      ctx.fill();
      ctx.stroke();
      ctx.font = '900 12.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = completed ? '#cbd5e1' : '#fde047';
      ctx.fillText(secretNode.label, lx, ly);
      ctx.font = 'bold 9.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = completed ? '#4ade80' : '#fef08a';
      ctx.fillText(subText, lx, ly + 14);
      ctx.restore();
    }

    drawTinaCursor(ctx, px, py, scale) {
      const game = this.game;
      const moving = this.tina.moving;
      const supportsWater = this.supportsWaterSurface();
      const hopT = supportsWater ? this.tina.hopT || 0 : 0;
      const hopDur = this.tina.hopDur || 0.34;
      const hopFrac = hopT > 0 ? clamp(hopT / hopDur, 0, 1) : 0;
      const jumpArc = hopT > 0 ? -Math.sin(hopFrac * Math.PI) * (this.tina.hopHeight || 16) : 0;
      const swimming = supportsWater && this.tina.inWater && (hopT <= 0 || jumpArc > -5);

      ctx.save();
      ctx.translate(px, py - 8);

      if (swimming) {
        // Ondas de flotación y estela circular en la superficie del mar
        const rPulse = (this.time * 2.2) % 1;
        for (let ring = 0; ring < 2; ring++) {
          const ph = (rPulse + ring * 0.5) % 1;
          const rx = (11 + ph * 12) * scale;
          const ry = (3.4 + ph * 3.8) * scale;
          ctx.strokeStyle = `rgba(224, 242, 254, ${(1 - ph) * 0.72})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.ellipse(0, 11 * scale, rx, ry, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        // Sombra terrestre / proyectada durante el salto al agua
        const shadowScale = clamp(1 + jumpArc / 48, 0.5, 1);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
        ctx.beginPath();
        ctx.ellipse(0, 15 * scale, 13 * scale * shadowScale, 4 * scale * shadowScale, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Flechita saltarina sobre la Tina
      if (!this.transition) {
        const bob = Math.sin(this.time * 6) * 3;
        ctx.fillStyle = '#fde047';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-5, -26 * scale + bob + jumpArc * 0.7);
        ctx.lineTo(5, -26 * scale + bob + jumpArc * 0.7);
        ctx.lineTo(0, -19 * scale + bob + jumpArc * 0.7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      ctx.scale(scale * 0.9, scale * 0.9);
      const walkBob = !swimming && hopT <= 0 && moving ? Math.abs(Math.sin(this.tina.anim * 14)) * -3 : 0;
      const swimFloat = swimming ? Math.sin(this.tina.anim * 6.5) * 1.4 : 0;
      ctx.translate(0, walkBob + jumpArc + swimFloat);
      game.sprites.drawTinaHD(
        ctx,
        -17,
        -14,
        this.tina.facing,
        moving,
        !hopT && !swimming,
        this.tina.anim,
        0,
        false,
        swimming ? { pose: 'swim' } : null
      );
      ctx.restore();
    }

    renderFxAndFloaters(ctx) {
      for (let i = 0; i < this.fx.length; i++) {
        const p = this.fx[i];
        ctx.globalAlpha = clamp(p.life / (p.max * 0.55), 0, 1);
        if (p.kind === 'ring') {
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, p.size, p.size * 0.44, 0, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      for (let i = 0; i < this.floaters.length; i++) {
        const f = this.floaters[i];
        ctx.save();
        ctx.globalAlpha = clamp(f.life / (f.max * 0.4), 0, 1);
        ctx.textAlign = 'center';
        ctx.font = '900 15px "Segoe UI", system-ui, sans-serif';
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#0f172a';
        ctx.strokeText(f.text, f.x, f.y);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y);
        ctx.restore();
      }
    }

    // ------------------------------ INTERFAZ ------------------------------
    getCurrentLives() {
      const gLives =
        this.game && Number.isFinite(Number(this.game.lives)) ? Number(this.game.lives) : null;
      const wLives =
        typeof WorldProgress.getLives === 'function' ? Number(WorldProgress.getLives()) : 3;
      const val = gLives !== null && gLives >= 0 ? gLives : wLives;
      return Math.max(0, Math.min(99, Math.floor(val)));
    }

    renderTitleBar(ctx, level) {
      ctx.save();
      const g = ctx.createLinearGradient(0, 0, 0, 52);
      g.addColorStop(0, 'rgba(9, 13, 22, 0.92)');
      g.addColorStop(1, 'rgba(9, 13, 22, 0.55)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, 52);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(0, 50, W, 2);

      // Botón VOLVER
      ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(14, 10, 110, 32, 9);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 13px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      const cityBackLabel = isChileCityTag(this.activeCity)
        ? '◀ CHILE'
        : isSouthAmericaCityTag(this.activeCity)
        ? '◀ ARGENTINA'
        : '◀ ESPAÑA';
      const backLabel =
        level === 'city'
          ? cityBackLabel
          : level === 'chile' || level === 'spain' || level === 'southamerica'
          ? '◀ MAPA MUNDI'
          : '◀ MENÚ';
      ctx.fillText(backLabel, 69, 31);

      // Botón accesible "🏛️ MUSEO (X/12)" en TODAS las vistas del mapa
      const mCount = WorldProgress.getRelicCount();
      const totalRelicsCap = RELIC_CITY_KEYS.length;
      const mRect = { x: 130, y: 10, w: 122, h: 32 };
      this.uiRects = this.uiRects || {};
      this.uiRects.museumBtn = mRect;
      ctx.fillStyle = mCount > 0 ? 'rgba(66, 32, 6, 0.94)' : 'rgba(15, 23, 42, 0.92)';
      ctx.strokeStyle = mCount >= totalRelicsCap ? '#4ade80' : '#fbbf24';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(mRect.x, mRect.y, mRect.w, mRect.h, 9);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = mCount >= totalRelicsCap ? '#86efac' : '#fde047';
      ctx.font = 'bold 12px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`🏛️ MUSEO ${mCount}/${totalRelicsCap}`, mRect.x + mRect.w * 0.5, 30);

      // Contador visible de Vidas Actuales en Mapa Mundi y todos los mapas internos
      const currentLives = this.getCurrentLives();
      const livesRect = { x: 258, y: 10, w: 96, h: 32 };
      this.uiRects.livesBadge = livesRect;
      ctx.fillStyle = 'rgba(69, 10, 10, 0.92)';
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(livesRect.x, livesRect.y, livesRect.w, livesRect.h, 9);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffe4e6';
      ctx.font = 'bold 12px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`❤️ VIDAS x${currentLives}`, livesRect.x + livesRect.w * 0.5, 30);

      ctx.fillStyle = '#fde047';
      ctx.font = '900 17px "Segoe UI", system-ui, sans-serif';
      const slotTag = WorldProgress.activeSlotId ? ` • PARTIDA ${WorldProgress.activeSlotId}` : '';
      let centerTitle = '🌍 MAPA MUNDI';
      if (level === 'city') {
        const cDef = this.cityDef(this.activeCity);
        const cName = this.extractNameText(cDef?.name, this.activeCity || 'CIUDAD').toUpperCase();
        centerTitle = `📍 ${cName} — ZONAS`;
      } else if (level === 'chile') {
        centerTitle = '🌎 AMÉRICA DEL SUR · CHILE';
      } else if (level === 'southamerica') {
        centerTitle = '🌎 AMÉRICA DEL SUR · ARGENTINA';
      } else if (level === 'spain') {
        centerTitle = '🌍 EUROPA · ESPAÑA';
      }
      ctx.fillText(centerTitle + slotTag, 524, 32, 326);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 13px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(`MONEDAS: 🪙 ${this.game.totalCoins}  |  PUNTOS: ${String(this.game.score).padStart(5, '0')}`, W - 18, 22);
      ctx.fillStyle = '#f472b6';
      ctx.font = 'bold 11px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(`RÉCORD SLOT: ${WorldProgress.getSlotMaxDisplayScore()}`, W - 18, 40);

      if (!this.transition && (level === 'world' || level === 'spain' || level === 'southamerica' || level === 'chile')) {
        this.renderRelicHudPills(ctx, level);
      }
      ctx.restore();
    }

    getTinaUltimateKeyLabel() {
      const inp = this.game && this.game.input;
      const scheme = inp && inp.controlScheme;
      const code = scheme && scheme.tinaUltimate;
      if (!code) return 'Q';
      if (typeof inp.formatKeyCode === 'function') {
        return inp.formatKeyCode(code, true);
      }
      return String(code).replace(/^Key/, '');
    }

    renderRelicHudPills(ctx, level) {
      const totalRelics = WorldProgress.getRelicCount();
      const totalRelicGoal = RELIC_CITY_KEYS.length;
      const spainRelics = WorldProgress.getRelicCount('spain');
      const argRelics = WorldProgress.getRelicCount('argentina');
      const chileRelics = WorldProgress.getRelicCount('chile');
      const ultUnlocked = WorldProgress.isTinaUltimateUnlocked();

      let countrySuffix = '';
      let countryComplete = false;
      if (level === 'spain') {
        countrySuffix = `  ·  🇪🇸 ${spainRelics}/4`;
        countryComplete = spainRelics >= 4;
      } else if (level === 'southamerica') {
        countrySuffix = `  ·  🇦🇷 ${argRelics}/4`;
        countryComplete = argRelics >= 4;
      } else if (level === 'chile') {
        countrySuffix = `  ·  🇨🇱 ${chileRelics}/4`;
        countryComplete = chileRelics >= 4;
      }

      const relicText = `🏺 Reliquias: ${totalRelics}/${totalRelicGoal}${countrySuffix}`;
      const ultKeyLabel = this.getTinaUltimateKeyLabel();
      const ultRelics = spainRelics + argRelics;
      const ultText = ultUnlocked
        ? `✈️ Definitiva Lista [${ultKeyLabel}]`
        : `✈️ Ult La Tina: 🔒 ${ultRelics}/8`;

      const drawPill = (px, py, text, textColor, bgColor, borderColor, alignRight = false) => {
        ctx.font = 'bold 11.5px "Segoe UI", system-ui, sans-serif';
        const tw = Math.ceil(ctx.measureText(text).width) + 22;
        const x0 = alignRight ? px - tw : px;
        ctx.fillStyle = bgColor;
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.roundRect(x0, py, tw, 24, 12);
        ctx.fill();
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.fillStyle = textColor;
        ctx.fillText(text, x0 + tw * 0.5, py + 16);
      };

      ctx.save();
      drawPill(
        14,
        58,
        relicText,
        totalRelics >= totalRelicGoal || countryComplete ? '#86efac' : '#fde047',
        'rgba(9, 13, 22, 0.88)',
        totalRelics >= totalRelicGoal || countryComplete ? '#4ade80' : '#fbbf24',
        false
      );
      drawPill(
        W - 14,
        58,
        ultText,
        ultUnlocked ? '#86efac' : '#cbd5e1',
        ultUnlocked ? 'rgba(6, 42, 28, 0.92)' : 'rgba(9, 13, 22, 0.88)',
        ultUnlocked ? '#4ade80' : '#64748b',
        true
      );
      ctx.restore();
    }

    renderInfoCard(ctx) {
      ctx.save();
      const isTouch = document.body.classList.contains('touch-device');
      let title = '';
      let line1 = '';
      let line2 = '';

      let line1Color = '#e2e8f0';
      if (this.level === 'world') {
        if (this.worldAnim) {
          const toChile = this.worldAnim.to === 'chile';
          title = this.worldAnim.noTinaTravel
            ? (toChile ? '✨ ¡CHILE SE REVELA!' : '✨ ¡AMÉRICA DEL SUR SE REVELA!')
            : (toChile ? '✈ ¡RUMBO A LA CORDILLERA!' : '✈ ¡TRAVESÍA TRANSATLÁNTICA!');
          line1 = toChile
            ? '¡Argentina 100%! Desbloqueando Chile…'
            : '¡España 100%! Desbloqueando Argentina…';
          line2 = 'Aguardá un instante…';
        } else if (this.worldNode === 'spain') {
          const allSpain = WorldProgress.isSpainCompleted();
          title = allSpain ? '🌍 Europa (100%)' : '🌍 Europa';
          line1 = 'España • BCN - Madrid - Palma - Canarias';
          line2 = isTouch ? 'SALTAR: entrar a Europa' : 'ENTER: entrar a Europa (zoom)';
        } else if (this.worldNode === 'chile') {
          if (isCountryTempLocked('chile')) {
            title = '🇨🇱 Chile (Próximamente)';
            line1 = '🔒 Próximamente';
            line2 = 'Destino en preparación';
          } else if (WorldProgress.isContinentUnlocked('chile')) {
            const chDone =
              WorldProgress.isCityCompleted('chile_santiago') &&
              WorldProgress.isCityCompleted('chile_vina') &&
              WorldProgress.isCityCompleted('chile_atacama') &&
              WorldProgress.isCityCompleted('chile_pascua');
            title = chDone ? '🇨🇱 Chile (100%)' : '🇨🇱 Chile';
            line1 = 'Santiago • Viña • Atacama • Isla de Pascua';
            line2 = isTouch ? 'SALTAR: entrar a Chile' : 'ENTER: entrar a Chile (zoom)';
          } else {
            title = '📍 ???';
            line1 = '🔒 Chile bloqueado';
            line2 = 'Completa Ushuaia en Argentina';
          }
        } else if (this.worldNode === 'venezuela') {
          title = '🔒 ?????';
          line1 = '?????';
          line2 = 'Destino misterioso por descubrir';
        } else if (WorldProgress.isContinentUnlocked('argentina')) {
          const argDone =
            WorldProgress.isCityCompleted('buenosaires') &&
            WorldProgress.isCityCompleted('rosario') &&
            WorldProgress.isCityCompleted('cordoba') &&
            WorldProgress.isCityCompleted('ushuaia');
          title = argDone ? '🇦🇷 Argentina (100%)' : '🇦🇷 Argentina';
          line1 = 'Buenos Aires • Rosario • Córdoba • Ushuaia';
          line2 = isTouch ? 'SALTAR: entrar a Argentina' : 'ENTER: entrar a Argentina (zoom)';
        } else {
          title = '📍 ???';
          line1 = '🔒 Destino secreto de Sudamérica';
          line2 = 'Completa Barcelona, Madrid, Palma y Canarias';
        }
      } else if (this.anim) {
        title = '✨ ¡Nuevo camino!';
        line1 = this.anim.phase === 3
          ? 'La Tina avanza hacia el nuevo destino…'
          : 'Se revela la ruta hacia el siguiente destino…';
        line2 = 'Aguardá un instante…';
      } else if (this.level === 'city') {
        const sub = CITY_SUBMAPS[this.activeCity] || CITY_SUBMAPS.barcelona;
        const z = this.getEffectiveNode(
          this.zoneCursor,
          this.cityEdges[this.activeCity] || [],
          sub.nodes,
          (zn) => this.displayZoneUnlocked(this.activeCity, zn)
        );
        if (z !== null && z !== undefined) {
          const unlocked = WorldProgress.isZoneUnlocked(this.activeCity, z);
          if (!unlocked) {
            title = '🔒 ???';
            line1 = 'Zona bloqueada';
            line2 = 'Completá la zona anterior para revelarla';
          } else {
            const icon = (sub.nodes[z] && sub.nodes[z].icon) || '📍';
            const done = WorldProgress.isZoneCompleted(this.activeCity, z);
            const best = WorldProgress.getZoneHighScore(this.activeCity, z);
            title = `${icon} ${this.getZoneDisplayName(this.activeCity, z)}`;
            line1 = `${done ? '⭐ Completada' : 'Disponible'} · Récord: ${best > 0 ? best : '---'}`;
            line2 = isTouch ? 'SALTAR: jugar esta zona' : 'ENTER / ESPACIO: jugar esta zona';
          }
        } else {
          title = '🐾 La Tina en camino…';
          line1 = 'Movete libremente entre zonas desbloqueadas';
          line2 = '';
        }
      } else {
        const meta = this.getCountryMeta(this.level);
        const key =
          this.hoverPreviewNode ||
          this.selectedLockedNode ||
          this.getEffectiveNode(
            this[meta.cursorKey],
            meta.edges,
            meta.nodes,
            (cKey) => this.displayUnlocked(cKey)
          );
        if (key) {
          const def = this.cityDef(key);
          if (def.isSecret) {
            const secNode =
              key === 'secret_spain'
                ? SPAIN_SECRET_NODE
                : key === 'secret_chile'
                ? CHILE_SECRET_NODE
                : SA_SECRET_NODE;
            const countryName =
              key === 'secret_spain'
                ? 'España'
                : key === 'secret_chile'
                ? 'Chile'
                : 'Argentina';
            const countryRelics = WorldProgress.getRelicCount(secNode.country);
            const secUnlocked = WorldProgress.isSecretUnlocked(key);
            const secDone = WorldProgress.isSecretCompleted(key);
            const secBest = WorldProgress.getSecretHighScore(key);
            if (!secUnlocked) {
              const countryZonesOk = WorldProgress.isCountryZonesCompleted(secNode.country);
              title = `🔒 ${secNode.label}`;
              line1 = `🔒 Reliquias ${countryName}: ${countryRelics}/4 · Zonas país: ${countryZonesOk ? '4/4 ✓' : 'pendientes'}`;
              line1Color = '#fca5a5';
              line2 = 'Requiere 4/4 reliquias y completar todas las zonas del país';
            } else {
              title = secNode.title;
              const bestTxt = secBest > 0 ? secBest : '---';
              if (secDone) {
                line1 = `🏅 COMPLETADO · SELLADO · Récord: ${bestTxt}`;
                line1Color = '#94a3b8';
                line2 = 'Ya jugado en esta partida · Reentrada bloqueada';
              } else {
                line1 = `✨ ¡Desbloqueado! · Récord: ${bestTxt}`;
                line1Color = '#fde047';
                line2 = isTouch ? 'SALTAR: jugar Bonus Frenético' : 'ENTER / ESPACIO: jugar Bonus Frenético';
              }
            }
          } else {
            title = `📍 ${def.name}`;
            if (!def.playable) {
              line1 = '🔒 Próximamente - En desarrollo';
              line2 = def.isCountry ? 'Nuevo país en preparación' : 'Nueva aventura en preparación';
            } else if (!WorldProgress.isUnlocked(key)) {
              line1 = '🔒 Bloqueada';
              line2 = 'Completá la ciudad anterior para desbloquearla';
            } else if (def.isCountry && key === 'chile') {
              const chCities = ['chile_santiago', 'chile_vina', 'chile_atacama', 'chile_pascua'];
              const unlockedCh = chCities.filter((ck) => WorldProgress.isUnlocked(ck)).length;
              const completedCh = chCities.filter((ck) => WorldProgress.isCompleted(ck)).length;
              line1 = WorldProgress.isCompleted('chile')
                ? `⭐ País completado · Ciudades ${completedCh}/4`
                : `Disponible · Ciudades ${unlockedCh}/4 desbloqueadas`;
              line2 = isTouch ? 'SALTAR: entrar a Chile' : 'ENTER / ESPACIO: entrar al mapa de Chile';
            } else {
              const total = (def.levels || []).length;
              const unlockedZones = WorldProgress.getUnlockedZones(key).length;
              const completedZones = WorldProgress.getCompletedZones(key).length;
              const relicTag = RELIC_CITY_KEYS.includes(key)
                ? (WorldProgress.hasRelic(key) ? ' · 🏺 ✓' : ' · 🏺 0/1')
                : '';
              line1 =
                (WorldProgress.isCompleted(key)
                  ? `⭐ Completada · Zonas ${completedZones}/${total}`
                  : `Disponible · Zonas ${unlockedZones}/${total} desbloqueadas`) + relicTag;
              line2 = isTouch ? 'SALTAR: ver zonas de la ciudad' : 'ENTER / ESPACIO: abrir mapa de zonas';
            }
          }
        } else {
          title = '🐾 La Tina en camino…';
          line1 = 'Seguí el camino punteado hasta llegar a un nodo';
          line2 = '';
        }
      }

      // Tarjeta izquierda compacta de estado del nodo (nunca pisa Ushuaia ni sus etiquetas)
      ctx.fillStyle = 'rgba(9, 13, 22, 0.90)';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.roundRect(12, H - 64, 288, 52, 10);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#fde047';
      ctx.font = '900 13.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(title, 22, H - 45, 268);
      ctx.fillStyle = line1Color;
      ctx.font = 'bold 10.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(line1, 22, H - 30, 268);
      ctx.fillStyle = '#4ade80';
      ctx.font = 'bold 10px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(line2, 22, H - 17, 268);

      // Ayuda de controles (Flechas + ENTER + ESC / Q)
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(9, 13, 22, 0.85)';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(W - 336, H - 70, 320, 54, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.font = 'bold 11px "Segoe UI", system-ui, sans-serif';
      if (isTouch) {
        ctx.fillText('JOYSTICK: mover la Tina  ·  SALTAR: entrar', W - 28, H - 46);
        ctx.fillText('RESERVA: volver  ·  o tocá un nodo', W - 28, H - 28);
      } else {
        ctx.fillText('◀ ▲ ▼ ▶: mover la Tina por el camino', W - 28, H - 46);
        ctx.fillText('ENTER: entrar  ·  ESC / Q: volver', W - 28, H - 28);
      }
      ctx.restore();
    }

    renderExitConfirmModal(ctx) {
      ctx.save();
      ctx.fillStyle = 'rgba(2, 6, 23, 0.82)';
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(230, 174, 500, 206, 14);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 19px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('¿Seguro?', W * 0.5, 224);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('¿Querés salir al menú principal? (por defecto: No)', W * 0.5, 256);

      const isNoFocused = this.exitConfirmCursor === 0;
      const isYesFocused = this.exitConfirmCursor === 1;

      // Botón "No" (izquierda, foco inicial por defecto)
      ctx.fillStyle = isNoFocused ? '#16a34a' : '#1e293b';
      ctx.strokeStyle = isNoFocused ? '#fde047' : '#64748b';
      ctx.lineWidth = isNoFocused ? 3 : 2;
      ctx.beginPath();
      ctx.roundRect(285, 294, 180, 50, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 18px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(isNoFocused ? '▶ No ◀' : 'No', 375, 325);

      // Botón "Sí" (derecha)
      ctx.fillStyle = isYesFocused ? '#dc2626' : '#1e293b';
      ctx.strokeStyle = isYesFocused ? '#fde047' : '#64748b';
      ctx.lineWidth = isYesFocused ? 3 : 2;
      ctx.beginPath();
      ctx.roundRect(495, 294, 180, 50, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(isYesFocused ? '▶ Sí ◀' : 'Sí', 585, 325);

      ctx.restore();
    }

    renderResetConfirmModal(ctx) {
      const slotLabel = WorldProgress.activeSlotId ? `Partida ${WorldProgress.activeSlotId}` : 'este Slot';
      ctx.save();
      ctx.fillStyle = 'rgba(9, 13, 22, 0.78)';
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = '#1e293b';
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(225, 165, 510, 200, 16);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#fde047';
      ctx.font = '900 20px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(`¿Reiniciar progreso de la ${slotLabel}?`, W * 0.5, 214);

      ctx.fillStyle = '#e2e8f0';
      ctx.font = '13px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(
        'Se bloquearán Madrid/Palma/Canarias y el puntaje/monedas volverán a 0.',
        W * 0.5,
        248
      );

      // Botón SÍ, REINICIAR
      const yesActive = this.resetConfirmCursor === 0;
      ctx.fillStyle = yesActive ? '#dc2626' : '#7f1d1d';
      ctx.strokeStyle = yesActive ? '#fde047' : '#ef4444';
      ctx.lineWidth = yesActive ? 3 : 2;
      ctx.beginPath();
      ctx.roundRect(265, 292, 197, 48, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 14px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('SÍ, REINICIAR', 363.5, 321);

      // Botón CANCELAR
      const noActive = this.resetConfirmCursor !== 0;
      ctx.fillStyle = noActive ? '#334155' : '#1e293b';
      ctx.strokeStyle = noActive ? '#fde047' : '#64748b';
      ctx.lineWidth = noActive ? 3 : 2;
      ctx.beginPath();
      ctx.roundRect(498, 292, 197, 48, 10);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.fillText('CANCELAR', 596.5, 321);

      ctx.restore();
    }

    renderAnimBanner(ctx) {
      if (this.worldAnim) {
        const wa = this.worldAnim;
        const fromArgentina = wa.from === 'argentina';
        const toChile = wa.to === 'chile';
        let text = '';
        let sub = '';
        if (wa.phase === 0) {
          text = fromArgentina ? '🏆 ¡ARGENTINA COMPLETADA AL 100%!' : '🏆 ¡ESPAÑA COMPLETADA AL 100%!';
          sub = fromArgentina ? 'Buenos Aires · Rosario · Córdoba · Ushuaia' : 'Barcelona · Madrid · Palma · Canarias';
        } else if (wa.phase === 1) {
          text = wa.noTinaTravel
            ? (toChile ? '✨ ¡TRAZANDO RUTA HACIA CHILE!' : '✨ ¡TRAZANDO RUTA TRANSATLÁNTICA!')
            : '✈ ¡CRUZANDO EL OCÉANO ATLÁNTICO!';
          sub = toChile
            ? 'Siguiente destino: Cordillera de los Andes'
            : 'Siguiente destino intercontinental: América del Sur';
        } else {
          text = toChile ? '🇨🇱 ¡CHILE DESBLOQUEADO!' : '🌎 ¡AMÉRICA DEL SUR DESBLOQUEADA!';
          sub = toChile
            ? 'Santiago · Viña · Atacama · Isla de Pascua'
            : '🇦🇷 Argentina · 🇻🇪 Venezuela · ¡Gran Final de España!';
        }
        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = '900 22px "Segoe UI", system-ui, sans-serif';
        const w = Math.max(410, ctx.measureText(text).width + 58);
        ctx.fillStyle = 'rgba(9, 13, 22, 0.92)';
        ctx.strokeStyle = wa.phase === 2 ? '#4ade80' : '#fbbf24';
        ctx.lineWidth = wa.phase === 2 ? 3.4 : 2.6;
        ctx.beginPath();
        ctx.roundRect(W * 0.5 - w * 0.5, 66, w, 64, 14);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = wa.phase === 2 ? '#4ade80' : '#fde047';
        ctx.fillText(text, W * 0.5, 96);
        ctx.fillStyle = '#e2e8f0';
        ctx.font = 'bold 12px "Segoe UI", system-ui, sans-serif';
        ctx.fillText(sub, W * 0.5, 118);
        ctx.restore();
        return;
      }

      const a = this.anim;
      if (!a) return;
      const isCityScope = a.scope === 'city';
      const cityLevels =
        isCityScope && this.cityDef(a.city) && Array.isArray(this.cityDef(a.city).levels)
          ? this.cityDef(a.city).levels
          : null;
      const fromRaw = isCityScope
        ? ((cityLevels && cityLevels[a.from - 1] && cityLevels[a.from - 1].name) || `Zona ${a.from}`)
        : this.cityDef(a.from)?.name;
      const toRaw = isCityScope
        ? ((cityLevels && cityLevels[a.to - 1] && cityLevels[a.to - 1].name) || `Zona ${a.to}`)
        : this.cityDef(a.to)?.name;
      const fromName = this.extractNameText(fromRaw, 'ZONA');
      const toName = this.extractNameText(toRaw, 'NUEVA ZONA');
      let text;
      let sub = '';
      const isSecretAnim = a.to === 'secret_spain' || a.to === 'secret_argentina' || a.to === 'secret_chile';
      if (a.phase === 0) {
        text = `¡${fromName.toUpperCase()} COMPLETADA!`;
        sub = '⭐ ¡Excelente aventura!';
      } else if (a.phase === 1) {
        text = isSecretAnim
          ? '✨ Revelando Bonus Frenético…'
          : (isCityScope
              ? `Abriendo camino a ${toName}…`
              : `Trazando el camino a ${toName}…`);
      } else {
        text = isSecretAnim
          ? '✨ ¡BONUS FRENÉTICO DESBLOQUEADO!'
          : `🔓 ¡${toName.toUpperCase()} DESBLOQUEADA!`;
        sub = a.phase === 3
          ? '🐾 La Tina avanza hacia el nuevo destino…'
          : (isCityScope
              ? '¡Ya podés caminar hacia la nueva zona!'
              : '¡Ya podés viajar entre ciudades!');
      }
      ctx.save();
      ctx.textAlign = 'center';
      const slide = a.phase === 0 ? clamp(a.t / 0.3, 0, 1) : 1;
      ctx.globalAlpha = slide;
      ctx.font = '900 22px "Segoe UI", system-ui, sans-serif';
      const w = Math.max(360, ctx.measureText(text).width + 56);
      ctx.fillStyle = 'rgba(9, 13, 22, 0.9)';
      ctx.strokeStyle = a.phase === 2 ? '#fde047' : '#fbbf24';
      ctx.lineWidth = a.phase === 2 ? 3.4 : 2.4;
      ctx.beginPath();
      ctx.roundRect(W * 0.5 - w * 0.5, 66, w, sub ? 62 : 44, 14);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = a.phase === 2 ? '#fde047' : '#ffffff';
      ctx.fillText(text, W * 0.5, 96);
      if (sub) {
        ctx.fillStyle = '#cbd5e1';
        ctx.font = 'bold 12px "Segoe UI", system-ui, sans-serif';
        ctx.fillText(sub, W * 0.5, 117);
      }
      ctx.restore();
    }

    handlePointerUp() {
      this.museumDragging = false;
    }

    openRelicMuseum() {
      this.museumOpen = true;
      this.museumViewerRelic = null;
      this.museumDragging = false;
      const firstCollected = RELIC_CITY_KEYS.findIndex((rk) => WorldProgress.hasRelic(rk));
      this.museumCursorIdx = firstCollected >= 0 ? firstCollected : 0;
      const inp = this.game && this.game.input;
      this.prevKeys = {
        left: !!(inp && inp.left),
        right: !!(inp && inp.right),
        up: !!(inp && inp.up),
        down: !!(inp && inp.down)
      };
      if (this.game && this.game.sound) this.game.sound.menuSelect();
    }

    closeRelicMuseum() {
      this.museumOpen = false;
      this.museumViewerRelic = null;
      this.museumDragging = false;
      if (this.game && this.game.sound) this.game.sound.menuSelect();
    }

    openRelicViewer(cityKey) {
      if (!WorldProgress.hasRelic(cityKey)) return;
      this.museumViewerRelic = cityKey;
      this.museumYaw = 0.25;
      this.museumTargetYaw = 0.25;
      this.museumPitch = 0.16;
      this.museumTargetPitch = 0.16;
      this.museumYawVel = 0;
      this.museumAutoSpin = true;
      this.museumDragging = false;
      if (this.game && this.game.sound) this.game.sound.menuSelect();
    }

    closeRelicViewer() {
      this.museumViewerRelic = null;
      this.museumDragging = false;
      this.museumYawVel = 0;
      if (this.game && this.game.sound) this.game.sound.menuSelect();
    }

    cycleMuseumRelic(dir) {
      const collected = RELIC_CITY_KEYS.filter((rk) => WorldProgress.hasRelic(rk));
      if (collected.length <= 1) return;
      const curIdx = collected.indexOf(this.museumViewerRelic);
      const nextIdx = (curIdx + dir + collected.length) % collected.length;
      this.museumViewerRelic = collected[nextIdx];
      this.museumYaw = 0.25;
      this.museumTargetYaw = 0.25;
      this.museumPitch = 0.16;
      this.museumTargetPitch = 0.16;
      this.museumYawVel = 0;
      if (this.game && this.game.sound) this.game.sound.menuSelect();
    }

    updateMuseum(dt) {
      const inp = this.game && this.game.input;
      if (!inp) return;
      const stepDt = Math.max(0.0001, Math.min(0.05, Number(dt) || 1 / 60));
      const justLeft = !!inp.left && !this.prevKeys.left;
      const justRight = !!inp.right && !this.prevKeys.right;
      const justUp = !!inp.up && !this.prevKeys.up;
      const justDown = !!inp.down && !this.prevKeys.down;

      if (this.museumViewerRelic) {
        if (!Number.isFinite(this.museumTargetYaw)) this.museumTargetYaw = this.museumYaw || 0.25;
        if (!Number.isFinite(this.museumTargetPitch)) this.museumTargetPitch = this.museumPitch || 0.16;
        if (!Number.isFinite(this.museumYawVel)) this.museumYawVel = 0;

        if (inp.left || inp.right) {
          this.museumAutoSpin = false;
          this.museumYawVel = 0;
          this.museumTargetYaw += (inp.right ? 1 : -1) * 2.9 * stepDt;
        } else if (this.museumAutoSpin && !this.museumDragging) {
          this.museumYawVel = 0;
          this.museumTargetYaw += 0.9 * stepDt;
        } else if (!this.museumDragging && Math.abs(this.museumYawVel) > 0.004) {
          this.museumTargetYaw += this.museumYawVel * stepDt;
          this.museumYawVel *= Math.exp(-6.5 * stepDt);
          if (Math.abs(this.museumYawVel) <= 0.004) this.museumYawVel = 0;
        }
        if (inp.up || inp.down) {
          this.museumTargetPitch = clamp(
            this.museumTargetPitch + (inp.up ? 1 : -1) * 1.45 * stepDt,
            -0.52,
            0.52
          );
        }

        const smoothRate = this.museumDragging ? 22 : 14;
        const lerpAlpha = 1 - Math.exp(-smoothRate * stepDt);
        this.museumYaw += (this.museumTargetYaw - this.museumYaw) * lerpAlpha;
        this.museumPitch += (this.museumTargetPitch - this.museumPitch) * lerpAlpha;
      } else {
        let moved = false;
        if (justRight) {
          this.museumCursorIdx = (this.museumCursorIdx + 1) % RELIC_CITY_KEYS.length;
          moved = true;
        } else if (justLeft) {
          this.museumCursorIdx = (this.museumCursorIdx - 1 + RELIC_CITY_KEYS.length) % RELIC_CITY_KEYS.length;
          moved = true;
        } else if (justDown) {
          this.museumCursorIdx = (this.museumCursorIdx + 4) % RELIC_CITY_KEYS.length;
          moved = true;
        } else if (justUp) {
          this.museumCursorIdx = (this.museumCursorIdx - 4 + RELIC_CITY_KEYS.length) % RELIC_CITY_KEYS.length;
          moved = true;
        }
        if (moved && this.game && this.game.sound) this.game.sound.menuSelect();
      }

      this.prevKeys = {
        left: !!inp.left,
        right: !!inp.right,
        up: !!inp.up,
        down: !!inp.down
      };
    }

    handleMuseumPointerMove(cx, cy) {
      if (this.museumViewerRelic && this.museumDragging) {
        const dx = cx - this.museumDragX;
        const dy = cy - this.museumDragY;
        this.museumDragX = cx;
        this.museumDragY = cy;
        this.museumDragMoved += Math.abs(dx) + Math.abs(dy);
        if (!Number.isFinite(this.museumTargetYaw)) this.museumTargetYaw = this.museumYaw || 0.25;
        if (!Number.isFinite(this.museumTargetPitch)) this.museumTargetPitch = this.museumPitch || 0.16;
        this.museumTargetYaw += dx * 0.015;
        this.museumTargetPitch = clamp(this.museumTargetPitch - dy * 0.0085, -0.52, 0.52);
        this.museumYawVel = clamp(dx * 0.42, -9.5, 9.5);
      }
    }

    handleMuseumPointerDown(cx, cy) {
      const hitRect = (r) => r && cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h;
      const rects = this.uiRects || {};

      if (this.museumViewerRelic) {
        if (hitRect(rects.viewerBackBtn)) {
          this.closeRelicViewer();
          return;
        }
        if (hitRect(rects.viewerCloseBtn)) {
          this.closeRelicMuseum();
          return;
        }
        if (hitRect(rects.viewerSpinBtn)) {
          this.museumAutoSpin = !this.museumAutoSpin;
          if (this.game && this.game.sound) this.game.sound.menuSelect();
          return;
        }
        if (hitRect(rects.viewerPrevBtn)) {
          this.cycleMuseumRelic(-1);
          return;
        }
        if (hitRect(rects.viewerNextBtn)) {
          this.cycleMuseumRelic(1);
          return;
        }
        if (hitRect(rects.viewerDragZone)) {
          this.museumDragging = true;
          this.museumAutoSpin = false;
          this.museumDragX = cx;
          this.museumDragY = cy;
          this.museumDragMoved = 0;
          return;
        }
        return;
      }

      if (hitRect(rects.museumCloseBtn) || cx < 56 || cx > 904 || cy < 34 || cy > 506) {
        this.closeRelicMuseum();
        return;
      }
      const cards = Array.isArray(rects.museumCards) ? rects.museumCards : [];
      for (let i = 0; i < cards.length; i++) {
        const card = cards[i];
        if (cx >= card.x && cx <= card.x + card.w && cy >= card.y && cy <= card.y + card.h) {
          this.museumCursorIdx = i;
          if (WorldProgress.hasRelic(card.cityKey)) {
            this.openRelicViewer(card.cityKey);
          } else if (this.game && this.game.sound) {
            this.game.sound.mapDenied();
          }
          return;
        }
      }
    }

    renderRelicMuseumModal(ctx) {
      ctx.save();
      this.uiRects = this.uiRects || {};
      const relicDefs = global.RELIC_DEFS || {};
      const collectedKeys = RELIC_CITY_KEYS.filter((rk) => WorldProgress.hasRelic(rk));

      if (this.museumViewerRelic) {
        // Visor interactivo 3D 360° en primer plano sobre fondo negro / foco museográfico
        const rKey = this.museumViewerRelic;
        const rDef = relicDefs[rKey] || {};
        const cDef = this.cityDef(rKey) || {};
        const isSpain = SPAIN_RELIC_KEYS.includes(rKey);
        const bgGrad = ctx.createRadialGradient(W * 0.5, 224, 30, W * 0.5, 224, 480);
        bgGrad.addColorStop(0, '#111827');
        bgGrad.addColorStop(0.55, '#05070e');
        bgGrad.addColorStop(1, '#000000');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, W, H);

        // Botones superiores del visor 3D
        const drawBtn = (rect, label, accent = '#94a3b8', fill = 'rgba(15, 23, 42, 0.92)') => {
          ctx.fillStyle = fill;
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 9);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#f8fafc';
          ctx.font = 'bold 12px "Segoe UI", system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(label, rect.x + rect.w * 0.5, rect.y + 21);
        };

        const backBtn = { x: 24, y: 20, w: 174, h: 34 };
        const prevBtn = { x: 208, y: 20, w: 40, h: 34 };
        const nextBtn = { x: 254, y: 20, w: 40, h: 34 };
        const spinBtn = { x: 642, y: 20, w: 160, h: 34 };
        const closeBtn = { x: 812, y: 20, w: 124, h: 34 };
        const dragZone = { x: 110, y: 68, w: 740, h: 318 };

        this.uiRects.viewerBackBtn = backBtn;
        this.uiRects.viewerPrevBtn = collectedKeys.length > 1 ? prevBtn : null;
        this.uiRects.viewerNextBtn = collectedKeys.length > 1 ? nextBtn : null;
        this.uiRects.viewerSpinBtn = spinBtn;
        this.uiRects.viewerCloseBtn = closeBtn;
        this.uiRects.viewerDragZone = dragZone;

        drawBtn(backBtn, '◀ VOLVER A VITRINA', '#fbbf24');
        if (collectedKeys.length > 1) {
          drawBtn(prevBtn, '◀', '#38bdf8');
          drawBtn(nextBtn, '▶', '#38bdf8');
        }
        drawBtn(
          spinBtn,
          this.museumAutoSpin ? '⟳ GIRO AUTO: ON' : '⟳ GIRO AUTO: OFF',
          this.museumAutoSpin ? '#4ade80' : '#64748b'
        );
        drawBtn(closeBtn, '✕ CERRAR [ESC]', '#f87171', 'rgba(69, 10, 10, 0.85)');

        const degYaw = ((Math.round((this.museumYaw * 180) / Math.PI) % 360) + 360) % 360;
        ctx.fillStyle = '#94a3b8';
        ctx.font = 'bold 11.5px "Segoe UI", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`VISOR MUSEO 3D · ROTACIÓN ${degYaw}° · ARRASTRÁ PARA GIRAR 360°`, W * 0.5, 42);

        if (global.Sprites && typeof global.Sprites.drawRelic3DViewerHD === 'function') {
          global.Sprites.drawRelic3DViewerHD(
            ctx,
            rKey,
            W * 0.5,
            224,
            194,
            this.museumYaw,
            this.museumPitch,
            this.time
          );
        }

        // Ficha museo inferior
        ctx.fillStyle = 'rgba(10, 14, 26, 0.92)';
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(110, 396, 740, 122, 14);
        ctx.fill();
        ctx.stroke();

        const rName = rDef.name || rKey;
        const cLabel = this.extractNameText(cDef.name, rKey);
        const isChile = CHILE_RELIC_KEYS.includes(rKey);
        const countryLabel = isSpain ? '🇪🇸 España' : isChile ? '🇨🇱 Chile' : '🇦🇷 Argentina';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fde047';
        ctx.font = '900 22px "Segoe UI", system-ui, sans-serif';
        ctx.fillText(`✨ ${rName}`, W * 0.5, 430);

        ctx.fillStyle = '#38bdf8';
        ctx.font = 'bold 13px "Segoe UI", system-ui, sans-serif';
        ctx.fillText(`${cLabel} · ${countryLabel}  |  Reliquia #${RELIC_CITY_KEYS.indexOf(rKey) + 1}/${RELIC_CITY_KEYS.length}`, W * 0.5, 456);

        ctx.fillStyle = '#cbd5e1';
        ctx.font = '12.5px "Segoe UI", system-ui, sans-serif';
        const desc = rDef.description || 'Pieza histórica exclusiva de la travesía de La Tina';
        ctx.fillText(desc, W * 0.5, 480, 700);

        ctx.fillStyle = '#94a3b8';
        ctx.font = 'bold 11px "Segoe UI", system-ui, sans-serif';
        ctx.fillText('Arrastrá 360° con mouse/dedo o usá ◀ ▶ ▲ ▼ · ESPACIO: Auto-giro · ESC: Volver', W * 0.5, 504);

        ctx.restore();
        return;
      }

      // Vitrina principal de 12 reliquias (España 4 · Argentina 4 · Chile 4)
      ctx.fillStyle = 'rgba(3, 6, 14, 0.88)';
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = 'rgba(12, 18, 34, 0.97)';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.roundRect(56, 34, 848, 472, 18);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#fde047';
      ctx.font = '900 21px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(`🏛️ VITRINA DE RELIQUIAS (${collectedKeys.length}/${RELIC_CITY_KEYS.length})`, W * 0.5, 68);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '12px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('Seleccioná cualquier reliquia recolectada para inspeccionarla en el Visor 3D 360°', W * 0.5, 90);

      const closeBtn = { x: 766, y: 48, w: 120, h: 32 };
      this.uiRects.museumCloseBtn = closeBtn;
      ctx.fillStyle = 'rgba(69, 10, 10, 0.9)';
      ctx.strokeStyle = '#f87171';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(closeBtn.x, closeBtn.y, closeBtn.w, closeBtn.h, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fecaca';
      ctx.font = 'bold 12px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('✕ CERRAR [ESC]', closeBtn.x + closeBtn.w * 0.5, closeBtn.y + 20);

      const x0 = 90;
      const y0 = 104;
      const cw = 180;
      const ch = 114;
      const gx = 20;
      const gy = 10;
      const cards = [];
      const drawRelicFn =
        global.Sprites && typeof global.Sprites.drawRelicHD === 'function'
          ? global.Sprites.drawRelicHD
          : null;

      for (let i = 0; i < RELIC_CITY_KEYS.length; i++) {
        const rKey = RELIC_CITY_KEYS[i];
        const col = i % 4;
        const row = Math.floor(i / 4);
        const rx = x0 + col * (cw + gx);
        const ry = y0 + row * (ch + gy);
        cards.push({ x: rx, y: ry, w: cw, h: ch, cityKey: rKey });

        const collected = WorldProgress.hasRelic(rKey);
        const selected = this.museumCursorIdx === i;
        const rDef = relicDefs[rKey] || {};
        const cDef = this.cityDef(rKey) || {};
        const cName = this.extractNameText(cDef.name, rKey);
        const cFlag = SPAIN_RELIC_KEYS.includes(rKey) ? '🇪🇸' : CHILE_RELIC_KEYS.includes(rKey) ? '🇨🇱' : '🇦🇷';

        ctx.fillStyle = collected
          ? (selected ? 'rgba(54, 34, 8, 0.96)' : 'rgba(20, 28, 48, 0.95)')
          : (selected ? 'rgba(30, 41, 59, 0.86)' : 'rgba(15, 23, 42, 0.8)');
        ctx.strokeStyle = selected
          ? '#ffffff'
          : (collected ? (rDef.color || '#fbbf24') : '#475569');
        ctx.lineWidth = selected ? 2.6 : 1.6;
        ctx.beginPath();
        ctx.roundRect(rx, ry, cw, ch, 12);
        ctx.fill();
        ctx.stroke();

        // Pedestal de luz sutil bajo el objeto suelto (sin disco/medallón alrededor)
        const cardCx = rx + cw * 0.5;
        const pedY = ry + 56;
        const glowColor = collected ? (rDef.color || '#fbbf24') : '#475569';
        const thumbGlow = ctx.createRadialGradient(cardCx, ry + 36, 4, cardCx, ry + 36, 34);
        thumbGlow.addColorStop(0, collected ? `${glowColor}33` : 'rgba(71, 85, 105, 0.14)');
        thumbGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = thumbGlow;
        ctx.beginPath();
        ctx.ellipse(cardCx, ry + 36, 34, 26, 0, 0, Math.PI * 2);
        ctx.fill();

        const pedLight = ctx.createRadialGradient(cardCx, pedY, 2, cardCx, pedY, 28);
        pedLight.addColorStop(0, collected ? `${glowColor}55` : 'rgba(51, 65, 85, 0.35)');
        pedLight.addColorStop(0.65, collected ? `${glowColor}18` : 'rgba(15, 23, 42, 0.25)');
        pedLight.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = pedLight;
        ctx.beginPath();
        ctx.ellipse(cardCx, pedY, 28, 7, 0, 0, Math.PI * 2);
        ctx.fill();

        if (drawRelicFn) {
          const floatOffset = collected ? Math.sin(this.time * 2.5 + i * 0.9) * 1.8 : 0;
          const pureThumbOpts = { omitAura: true, omitSparkles: true, noPulse: true };
          if (collected) {
            // Sutil canto/profundidad 3D detrás del objeto en la miniatura
            ctx.save();
            ctx.translate(cardCx + 2.0, ry + 36 + floatOffset + 2.2);
            ctx.scale(1.42, 1.42);
            ctx.globalAlpha = 0.42;
            ctx.filter = 'brightness(0.28)';
            drawRelicFn.call(global.Sprites, ctx, rKey, -13, -13, this.time, false, pureThumbOpts);
            ctx.restore();
          }
          ctx.save();
          ctx.translate(cardCx, ry + 36 + floatOffset);
          ctx.scale(1.42, 1.42);
          if (!collected) ctx.globalAlpha = 0.32;
          drawRelicFn.call(global.Sprites, ctx, rKey, -13, -13, collected ? this.time : 0, !collected, pureThumbOpts);
          ctx.restore();
        }

        ctx.textAlign = 'center';
        if (collected) {
          ctx.fillStyle = '#fde047';
          ctx.font = 'bold 11.5px "Segoe UI", system-ui, sans-serif';
          ctx.fillText(rDef.name || rKey, rx + cw * 0.5, ry + 75, cw - 14);
          ctx.fillStyle = '#93c5fd';
          ctx.font = '10.5px "Segoe UI", system-ui, sans-serif';
          ctx.fillText(`${cName} · ${cFlag}`, rx + cw * 0.5, ry + 90, cw - 14);
          ctx.fillStyle = '#4ade80';
          ctx.font = 'bold 9.5px "Segoe UI", system-ui, sans-serif';
          ctx.fillText('🔍 VER EN 3D 360°', rx + cw * 0.5, ry + 104);
        } else {
          ctx.fillStyle = '#94a3b8';
          ctx.font = 'bold 11.5px "Segoe UI", system-ui, sans-serif';
          ctx.fillText('🔒 SIN HALLAR', rx + cw * 0.5, ry + 75);
          ctx.fillStyle = '#64748b';
          ctx.font = '10.5px "Segoe UI", system-ui, sans-serif';
          ctx.fillText(`${cName} · ${cFlag}`, rx + cw * 0.5, ry + 90, cw - 14);
          ctx.fillStyle = '#475569';
          ctx.font = '9.5px "Segoe UI", system-ui, sans-serif';
          ctx.fillText('Explora sus 4 zonas', rx + cw * 0.5, ry + 104);
        }
      }
      this.uiRects.museumCards = cards;

      ctx.textAlign = 'center';
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 11.5px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('Flechas / Click: Elegir reliquia  ·  ENTER / ESPACIO: Inspección 3D  ·  ESC: Cerrar', W * 0.5, 488);

      ctx.restore();
    }
  }

  global.SPAIN_SECRET_NODE = SPAIN_SECRET_NODE;
  global.SA_SECRET_NODE = SA_SECRET_NODE;
  global.CHILE_SECRET_NODE = CHILE_SECRET_NODE;
  global.SaveSlots = SaveSlots;
  global.WorldProgress = WorldProgress;
  global.MapScreen = MapScreen;
})(window);
