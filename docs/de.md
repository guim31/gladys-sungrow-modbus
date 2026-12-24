# Sungrow (Modbus)

Liest einen **Sungrow**-Wechselrichter in deinem lokalen Netz per **Modbus
TCP**, über seinen WiNet-S-Dongle oder seinen LAN-Port: PV-Leistung,
Produktion heute und gesamt, Netzbezug und Netzeinspeisung, Hausverbrauch
und die Batterie eines Hybrid-Wechselrichters (Ladestand, Lade- und
Entladeleistung, Zustand, Temperatur). Keine Cloud, kein Konto. Nur lesend:
Die Integration schreibt nie in den Wechselrichter.

> **Ohne die Hardware entwickelt: Rückmeldungen willkommen.** Die
> Registertabelle folgt der Dokumentation von Sungrow und wurde mit den
> Registern echter SH- und SG-Wechselrichter getestet, gelesen über einen
> WiNet-S und über den LAN-Port.

## Voraussetzungen

- Ein **Sungrow-SH-Hybrid-Wechselrichter** (SH-RS, SH-RT, SH-T, SH-RL…) oder
  ein **SG-String-Wechselrichter** (SG-RS, SG-RT, SG-CX…).
- Erreichbar über seinen **WiNet-S- oder WiNet-S2-Dongle** (Modbus TCP aktiv,
  Port 502, bei aktueller Firmware) oder über den **LAN-Port** des
  Wechselrichters (bei neuerer SH-RT-Firmware muss dein Installateur ihn
  aktivieren).
- Eine **feste IP-Adresse** für den Dongle (DHCP-Reservierung im Router).
- Ein Sungrow nimmt **nur sehr wenige Modbus-Clients gleichzeitig** an:
  Beende jede andere Software, die ihn per Modbus liest (EVCC, andere
  Hausautomation). Die iSolarCloud-App funktioniert weiter.

## Konfiguration

1. Öffne den Tab **Konfiguration** der Integration.
2. Gib die **IP-Adresse** des WiNet-S-Dongles (oder des Wechselrichters) ein.
   Behalte Port **502** und Unit-ID **1**, außer dein Installateur hat eine
   andere eingestellt.
3. Wähle das **Aktualisierungsintervall** (standardmäßig 30 Sekunden, von
   10 Sekunden bis 5 Minuten) und die **Sprache** der Gerätetexte (Namen,
   Status).
4. Speichere, öffne den Tab **Entdecken** und füge die Geräte hinzu.

**Verbindung testen** (unter dem Formular) liest den Wechselrichter sofort und
zeigt Modell, Seriennummer, Batterie und Leistung, oder warum er nicht gelesen
werden kann.

## Geräte

**Der Wechselrichter**, nach seinem Modell benannt („Sungrow SH10RT“):

- **PV-Leistung** (W), **Produktion heute** und **Gesamtproduktion** (kWh);
- **Netzbezug** und **Netzeinspeisung** (W), **Energie aus dem Netz** und
  **Ins Netz eingespeiste Energie** (kWh), **Hausverbrauch** (W): beim Hybrid
  immer, beim SG nur mit einem daran angeschlossenen Sungrow-Smart-Meter;
- **Wechselrichter-Temperatur** und **Wechselrichter-Status** (In Betrieb,
  Standby, Störung…).

**Die Batterie** eines Hybrid-Wechselrichters, falls vorhanden:
**Batterieladestand** (%), **Ladeleistung** und **Entladeleistung** (W),
**Geladene Energie** und **Entladene Energie** (kWh), **Batteriezustand**
(%), **Batterietemperatur**.

Die Energie aus dem Netz ist ein Energiezähler: Gladys berechnet daraus
deinen Verbrauch und seine Kosten in den Energie-Ansichten. Die
Gesamtproduktion und die Zähler der Batterie sind ebenfalls Zähler. Ein
Gesamtzähler, der niedriger als zuvor gelesen wird (ein Ausreißer), wird
übersprungen.

## Szenen

Karten im Szenen-Editor, unter **Integrationen** (wähle darin den
Wechselrichter, nicht die Batterie):

- **Sungrow-Wechselrichter geht in Störung** (Auslöser) — der Wechselrichter
  wechselt in den Zustand Störung oder Kommunikationsstörung. Die nächsten
  Aktionen können den Störungs-Schlüssel und seine Beschreibung nutzen.
  Dieselbe Störung löst höchstens alle 10 Minuten aus.
- **Sungrow-Wechselrichter antwortet nicht mehr** (Auslöser) — drei
  Lesevorgänge in Folge sind fehlgeschlagen (Netz, Dongle, anderer
  Modbus-Client).
- **Sungrow-Wechselrichter antwortet wieder** (Auslöser) — er antwortet
  wieder.
- **Sungrow-Wechselrichter lesen** (Aktion) — liest ihn jetzt und gibt
  PV-Leistung, Produktion, Netzleistung und heutige Netzenergie,
  Hausverbrauch, Batterieladestand und -leistung und Status an die nächsten
  Aktionen, zum Beispiel für eine Energie-Nachricht bei Sonnenuntergang.

## Dashboard

Das Widget **Sungrow Energie** zeigt Solarleistung, Hausverbrauch,
Batterieladestand und heutige Produktion, eine 24-Stunden-Solarkurve und eine
Statusliste: Wechselrichter-Status, Netz (Bezug oder Einspeisung), Batterie
(lädt oder entlädt), Netzenergie des Tages, Zeit der Messung. Kurve und
Tagesenergie haben jeweils eine Einstellung zum Ausblenden.

## Grenzen

- Nur lesend: keine Batteriesteuerung, keine Leistungsbegrenzung, keine
  Einstellung wird geschrieben.
- Ein Wechselrichter pro Installation der Integration: der Master einer
  Kaskade, oder ein Dongle pro Wechselrichter.
- Über einen WiNet-S werden manche Register nicht weitergegeben (Verlauf,
  Firmware-Versionen); die Integration nutzt sie nicht.
- Mit echten Registeraufzeichnungen getestet, nicht mit einem laufenden
  Wechselrichter.

## Fehlerbehebung

- **Die Verbindung wird abgelehnt**: falscher Port, Modbus auf dem Dongle aus
  (aktualisiere seine Firmware) oder LAN-Port des Wechselrichters
  deaktiviert.
- **Die Verbindung wurde getrennt**: ein anderer Modbus-Client ist verbunden.
  Beende ihn, warte zwei Minuten und teste erneut.
- **Unter der Unit-ID … antwortet kein Wechselrichter**: die Unit-ID ist
  falsch (standardmäßig 1).
- Ausführliche Logs: Logs der Integration in Gladys, mit `LOG_LEVEL=debug`.
