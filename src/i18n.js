// -----------------------------------------------------------------------------
// Every text the code shows to the user, in the four languages of the Gladys
// interface (en, fr, de, es). German says "du", Spanish says "usted".
// test/i18n.test.js checks that each one exists in all four, is not empty
// and fits where it is shown.
//
// Vocabulary of the Gladys interface (front/src/config/i18n): Puissance,
// Production, Consommation, Batterie; Leistung, Produktion, Verbrauch;
// Potencia, Producción, Consumo. Brand and product names (Sungrow, WiNet-S,
// iSolarCloud) are not translated.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

/** The text of one language, English when it is missing. */
export function pick(text, language) {
  return text[language] ?? text.en;
}

/** A multi-language object built by one function per language. */
export function localize(build) {
  return Object.fromEntries(LANGUAGES.map((language) => [language, build(language)]));
}

/** Decimal number in the conventions of a language, without thousands separator. */
export function formatNumber(value, digits, language) {
  const text = Number(value).toFixed(digits);
  return language === 'en' ? text : text.replace('.', ',');
}

/** An error whose message is the multi-language object: Gladys shows it in red. */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

// --- Device and feature names (frozen by Gladys when the device is created) ---

export const DEVICE_NAMES = {
  battery: (model) => ({
    en: `${model} battery`,
    fr: `Batterie ${model}`,
    de: `${model} Batterie`,
    es: `Batería ${model}`,
  }),
};

export const FEATURE_NAMES = {
  pvPower: {
    en: 'PV power',
    fr: 'Puissance photovoltaïque',
    de: 'PV-Leistung',
    es: 'Potencia fotovoltaica',
  },
  productionToday: {
    en: 'Production today',
    fr: 'Production du jour',
    de: 'Produktion heute',
    es: 'Producción de hoy',
  },
  productionTotal: {
    en: 'Total production',
    fr: 'Production totale',
    de: 'Gesamtproduktion',
    es: 'Producción total',
  },
  gridImportPower: {
    en: 'Power drawn from the grid',
    fr: 'Puissance soutirée au réseau',
    de: 'Netzbezug',
    es: 'Potencia tomada de la red',
  },
  gridExportPower: {
    en: 'Power fed into the grid',
    fr: 'Puissance injectée sur le réseau',
    de: 'Netzeinspeisung',
    es: 'Potencia inyectada a la red',
  },
  gridImportTotal: {
    en: 'Energy drawn from the grid',
    fr: 'Énergie soutirée au réseau',
    de: 'Energie aus dem Netz',
    es: 'Energía tomada de la red',
  },
  gridExportTotal: {
    en: 'Energy fed into the grid',
    fr: 'Énergie injectée sur le réseau',
    de: 'Ins Netz eingespeiste Energie',
    es: 'Energía inyectada a la red',
  },
  housePower: {
    en: 'House consumption',
    fr: 'Consommation de la maison',
    de: 'Hausverbrauch',
    es: 'Consumo de la casa',
  },
  temperature: {
    en: 'Inverter temperature',
    fr: "Température de l'onduleur",
    de: 'Wechselrichter-Temperatur',
    es: 'Temperatura del inversor',
  },
  state: {
    en: 'Inverter state',
    fr: "État de l'onduleur",
    de: 'Wechselrichter-Status',
    es: 'Estado del inversor',
  },
  batteryLevel: {
    en: 'Battery level',
    fr: 'Charge de la batterie',
    de: 'Batterieladestand',
    es: 'Nivel de la batería',
  },
  batteryCharge: {
    en: 'Charging power',
    fr: 'Puissance de charge',
    de: 'Ladeleistung',
    es: 'Potencia de carga',
  },
  batteryDischarge: {
    en: 'Discharging power',
    fr: 'Puissance de décharge',
    de: 'Entladeleistung',
    es: 'Potencia de descarga',
  },
  batteryChargeTotal: {
    en: 'Energy charged',
    fr: 'Énergie chargée',
    de: 'Geladene Energie',
    es: 'Energía cargada',
  },
  batteryDischargeTotal: {
    en: 'Energy discharged',
    fr: 'Énergie déchargée',
    de: 'Entladene Energie',
    es: 'Energía descargada',
  },
  batteryHealth: {
    en: 'Battery health',
    fr: 'Santé de la batterie',
    de: 'Batteriezustand',
    es: 'Salud de la batería',
  },
  batteryTemperature: {
    en: 'Battery temperature',
    fr: 'Température de la batterie',
    de: 'Batterietemperatur',
    es: 'Temperatura de la batería',
  },
};

// --- Inverter states (src/sungrow.js STATES) -------------------------------------

export const STATE_TEXTS = {
  running: { en: 'Running', fr: 'En marche', de: 'In Betrieb', es: 'En marcha' },
  stop: { en: 'Stopped', fr: 'Arrêté', de: 'Gestoppt', es: 'Parado' },
  key_stop: {
    en: 'Stopped by hand',
    fr: 'Arrêté manuellement',
    de: 'Manuell gestoppt',
    es: 'Parado manualmente',
  },
  emergency_stop: {
    en: 'Emergency stop',
    fr: "Arrêt d'urgence",
    de: 'Notabschaltung',
    es: 'Parada de emergencia',
  },
  standby: { en: 'Standby', fr: 'En veille', de: 'Standby', es: 'En espera' },
  initial_standby: {
    en: 'Initial standby',
    fr: 'Veille initiale',
    de: 'Anfangs-Standby',
    es: 'Espera inicial',
  },
  off_grid: {
    en: 'Running off-grid',
    fr: 'En marche hors réseau',
    de: 'Inselbetrieb',
    es: 'En marcha sin red',
  },
  off_grid_charge: {
    en: 'Off-grid charging',
    fr: 'Charge hors réseau',
    de: 'Laden im Inselbetrieb',
    es: 'Carga sin red',
  },
  starting: { en: 'Starting', fr: 'Démarrage', de: 'Startet', es: 'Arrancando' },
  derating: {
    en: 'Running, derated',
    fr: 'En marche, bridé',
    de: 'In Betrieb, gedrosselt',
    es: 'En marcha, limitado',
  },
  dispatch: {
    en: 'Running, dispatched',
    fr: 'En marche, piloté',
    de: 'In Betrieb, ferngesteuert',
    es: 'En marcha, despachado',
  },
  warning: {
    en: 'Running with a warning',
    fr: 'En marche avec alerte',
    de: 'In Betrieb mit Warnung',
    es: 'En marcha con aviso',
  },
  fault: { en: 'Fault', fr: 'Défaut', de: 'Störung', es: 'Fallo' },
  communication_fault: {
    en: 'Communication fault',
    fr: 'Défaut de communication',
    de: 'Kommunikationsstörung',
    es: 'Fallo de comunicación',
  },
  update_failed: {
    en: 'Update failed',
    fr: 'Mise à jour échouée',
    de: 'Update fehlgeschlagen',
    es: 'Actualización fallida',
  },
  maintenance: {
    en: 'Maintenance mode',
    fr: 'Mode maintenance',
    de: 'Wartungsmodus',
    es: 'Modo mantenimiento',
  },
  forced: { en: 'Forced mode', fr: 'Mode forcé', de: 'Zwangsbetrieb', es: 'Modo forzado' },
  uninitialized: {
    en: 'Not initialized',
    fr: 'Non initialisé',
    de: 'Nicht initialisiert',
    es: 'No inicializado',
  },
  afci_test: {
    en: 'Arc fault self-test',
    fr: "Autotest d'arc électrique",
    de: 'Lichtbogen-Selbsttest',
    es: 'Autoprueba de arco',
  },
  safe_mode: { en: 'Safe mode', fr: 'Mode sécurisé', de: 'Sicherer Modus', es: 'Modo seguro' },
  restarting: { en: 'Restarting', fr: 'Redémarrage', de: 'Neustart', es: 'Reiniciando' },
  external_ems: {
    en: 'Run by an energy manager',
    fr: "Piloté par un gestionnaire d'énergie",
    de: 'Von einem Energiemanager gesteuert',
    es: 'Gestionado por un gestor de energía',
  },
  open_loop: {
    en: 'Open loop',
    fr: 'Boucle ouverte',
    de: 'Offener Regelkreis',
    es: 'Lazo abierto',
  },
  station_building: {
    en: 'Commissioning',
    fr: 'Mise en service',
    de: 'Inbetriebnahme',
    es: 'Puesta en servicio',
  },
  emergency_charging: {
    en: 'Emergency charging',
    fr: "Charge d'urgence",
    de: 'Notladung',
    es: 'Carga de emergencia',
  },
};

/** The text of a state, or its code ("State 0x1800") when the name is unknown. */
export function stateText(name, code) {
  if (STATE_TEXTS[name]) {
    return STATE_TEXTS[name];
  }
  const hex = `0x${Number(code).toString(16).toUpperCase().padStart(4, '0')}`;
  return { en: `State ${hex}`, fr: `État ${hex}`, de: `Status ${hex}`, es: `Estado ${hex}` };
}

// --- Connection status, action messages -----------------------------------------

export const MESSAGES = {
  notConfigured: {
    en: 'Enter the IP address of the WiNet-S dongle (or of the inverter), then save.',
    fr: "Saisissez l'adresse IP du dongle WiNet-S (ou de l'onduleur), puis enregistrez.",
    de: 'Gib die IP-Adresse des WiNet-S-Dongles (oder des Wechselrichters) ein und speichere.',
    es: 'Introduzca la dirección IP del dongle WiNet-S (o del inversor) y guarde.',
  },
  invalidHost: {
    en: 'The address is not valid: an IP address or a host name, without http:// nor port.',
    fr: "L'adresse n'est pas valide : une adresse IP ou un nom d'hôte, sans http:// ni port.",
    de: 'Die Adresse ist ungültig: eine IP-Adresse oder ein Hostname, ohne http:// und ohne Port.',
    es: 'La dirección no es válida: una dirección IP o un nombre de host, sin http:// ni puerto.',
  },
  refused: {
    en: 'The connection is refused: check the port (502) and that Modbus TCP is on (WiNet-S firmware up to date, or the LAN port of the inverter enabled).',
    fr: "La connexion est refusée : vérifiez le port (502) et que Modbus TCP est actif (micrologiciel du WiNet-S à jour, ou port LAN de l'onduleur activé).",
    de: 'Die Verbindung wird abgelehnt: Prüfe den Port (502) und ob Modbus TCP aktiv ist (WiNet-S-Firmware aktuell oder LAN-Port des Wechselrichters aktiviert).',
    es: 'La conexión es rechazada: compruebe el puerto (502) y que Modbus TCP está activo (firmware del WiNet-S al día, o puerto LAN del inversor activado).',
  },
  timeout: {
    en: 'Nothing answers: check the IP address and that the dongle is on the network.',
    fr: "Rien ne répond : vérifiez l'adresse IP et que le dongle est bien sur le réseau.",
    de: 'Nichts antwortet: Prüfe die IP-Adresse und ob der Dongle im Netz ist.',
    es: 'Nada responde: compruebe la dirección IP y que el dongle está en la red.',
  },
  reset: {
    en: 'The connection was closed. A Sungrow takes very few Modbus clients: stop any other one reading it (EVCC, another home automation), wait two minutes, then test again.',
    fr: 'La connexion a été coupée. Un Sungrow accepte très peu de clients Modbus : arrêtez tout autre lecteur (EVCC, autre domotique), attendez deux minutes, puis testez à nouveau.',
    de: 'Die Verbindung wurde getrennt. Ein Sungrow nimmt nur sehr wenige Modbus-Clients an: Beende jeden anderen (EVCC, andere Hausautomation), warte zwei Minuten und teste erneut.',
    es: 'Se cortó la conexión. Un Sungrow acepta muy pocos clientes Modbus: detenga cualquier otro lector (EVCC, otra domótica), espere dos minutos y vuelva a probar.',
  },
  unreachable: (detail) => ({
    en: `The inverter cannot be reached (${detail}).`,
    fr: `L'onduleur est injoignable (${detail}).`,
    de: `Der Wechselrichter ist nicht erreichbar (${detail}).`,
    es: `No se puede contactar con el inversor (${detail}).`,
  }),
  garbled: {
    en: 'Something answers on that port, but not in Modbus TCP: check the port (502).',
    fr: 'Quelque chose répond sur ce port, mais pas en Modbus TCP : vérifiez le port (502).',
    de: 'Auf diesem Port antwortet etwas, aber nicht Modbus TCP: Prüfe den Port (502).',
    es: 'Algo responde en ese puerto, pero no en Modbus TCP: compruebe el puerto (502).',
  },
  modbusError: (detail) => ({
    en: `The inverter refused the request (${detail}): check the unit id (1 by default).`,
    fr: `L'onduleur a refusé la requête (${detail}) : vérifiez l'identifiant d'esclave (1 par défaut).`,
    de: `Der Wechselrichter hat die Anfrage abgelehnt (${detail}): Prüfe die Unit-ID (standardmäßig 1).`,
    es: `El inversor rechazó la petición (${detail}): compruebe el identificador de unidad (1 por defecto).`,
  }),
  wrongUnit: (unitId) => ({
    en: `No inverter answers at unit id ${unitId}: check the unit id (1 by default).`,
    fr: `Aucun onduleur ne répond à l'identifiant d'esclave ${unitId} : vérifiez-le (1 par défaut).`,
    de: `Unter der Unit-ID ${unitId} antwortet kein Wechselrichter: Prüfe sie (standardmäßig 1).`,
    es: `Ningún inversor responde en el identificador de unidad ${unitId}: compruébelo (1 por defecto).`,
  }),
  publishFailed: (detail) => ({
    en: `Gladys refused the inverter device (${detail}).`,
    fr: `Gladys a refusé l'appareil onduleur (${detail}).`,
    de: `Gladys hat das Wechselrichter-Gerät abgelehnt (${detail}).`,
    es: `Gladys rechazó el dispositivo inversor (${detail}).`,
  }),
  /**
   * The answer of "Test the connection".
   * @param {object} found
   */
  found: ({ model, serial, battery, pvPower, state }) =>
    localize((language) => {
      const power = pvPower === null ? '?' : `${Math.round(pvPower)} W`;
      const status = pick(state, language);
      const number = serial ? ` (${serial})` : '';
      const lines = {
        en: `Connected to the Sungrow ${model}${number}, ${battery ? 'with' : 'without'} battery. Now: ${power} PV, ${status}.`,
        fr: `Connecté au Sungrow ${model}${number}, ${battery ? 'avec' : 'sans'} batterie. Actuellement : ${power} PV, ${status}.`,
        de: `Verbunden mit dem Sungrow ${model}${number}, ${battery ? 'mit' : 'ohne'} Batterie. Jetzt: ${power} PV, ${status}.`,
        es: `Conectado al Sungrow ${model}${number}, ${battery ? 'con' : 'sin'} batería. Ahora: ${power} FV, ${status}.`,
      };
      return lines[language];
    }),
};

export const SCENE_ERRORS = {
  notConfigured: MESSAGES.notConfigured,
  unknownDevice: {
    en: 'This device is not the Sungrow inverter configured in the integration.',
    fr: "Cet appareil n'est pas l'onduleur Sungrow configuré dans l'intégration.",
    de: 'Dieses Gerät ist nicht der in der Integration eingerichtete Sungrow-Wechselrichter.',
    es: 'Este dispositivo no es el inversor Sungrow configurado en la integración.',
  },
};

// --- Dashboard widget ---------------------------------------------------------------

export const WIDGET_TEXT = {
  pv: { en: 'Solar', fr: 'Solaire', de: 'Solar', es: 'Solar' },
  house: { en: 'House', fr: 'Maison', de: 'Haus', es: 'Casa' },
  grid: { en: 'Grid', fr: 'Réseau', de: 'Netz', es: 'Red' },
  battery: { en: 'Battery', fr: 'Batterie', de: 'Batterie', es: 'Batería' },
  today: { en: 'Today', fr: "Aujourd'hui", de: 'Heute', es: 'Hoy' },
  chartTitle: {
    en: 'Solar power, last 24 hours',
    fr: 'Puissance solaire, dernières 24 heures',
    de: 'Solarleistung, letzte 24 Stunden',
    es: 'Potencia solar, últimas 24 horas',
  },
  state: { en: 'Inverter', fr: 'Onduleur', de: 'Wechselrichter', es: 'Inversor' },
  importing: { en: 'Drawing', fr: 'Soutirage', de: 'Bezug', es: 'Tomando' },
  exporting: { en: 'Feeding in', fr: 'Injection', de: 'Einspeisung', es: 'Inyectando' },
  charging: { en: 'Charging', fr: 'En charge', de: 'Lädt', es: 'Cargando' },
  discharging: { en: 'Discharging', fr: 'En décharge', de: 'Entlädt', es: 'Descargando' },
  idle: { en: 'Idle', fr: 'Au repos', de: 'Ruhend', es: 'En reposo' },
  energyToday: {
    en: 'Grid today',
    fr: "Réseau aujourd'hui",
    de: 'Netz heute',
    es: 'Red hoy',
  },
  updated: { en: 'Updated', fr: 'Mis à jour', de: 'Aktualisiert', es: 'Actualizado' },
  unreachable: { en: 'Unreachable', fr: 'Injoignable', de: 'Nicht erreichbar', es: 'Inaccesible' },
};

export const WIDGET_MESSAGES = {
  notConfigured: MESSAGES.notConfigured,
  noData: {
    en: 'No reading of the inverter yet: check the Configuration tab of the integration.',
    fr: "Aucune lecture de l'onduleur pour l'instant : vérifiez l'onglet Configuration de l'intégration.",
    de: 'Noch keine Messwerte vom Wechselrichter: Prüfe den Tab „Konfiguration“ der Integration.',
    es: 'Todavía no hay lecturas del inversor: compruebe la pestaña Configuración de la integración.',
  },
};

/** The description of a fault state, for the scene event. */
export const FAULT_TEXTS = {
  fault: STATE_TEXTS.fault,
  communication_fault: STATE_TEXTS.communication_fault,
};
