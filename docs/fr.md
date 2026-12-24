# Sungrow (Modbus)

Lit un onduleur **Sungrow** sur votre réseau local en **Modbus TCP**, par son
dongle WiNet-S ou son port LAN : puissance photovoltaïque, production du jour
et totale, puissance soutirée au réseau et injectée, consommation de la
maison, et la batterie d'un hybride (charge, puissance de charge et de
décharge, santé, température). Pas de cloud, pas de compte. Lecture seule :
l'intégration n'écrit jamais dans l'onduleur.

> **Développée sans le matériel : vos retours sont les bienvenus.** La table
> des registres suit la documentation de Sungrow et a été testée sur les
> registres de vrais onduleurs SH et SG, lus par un WiNet-S et par le port
> LAN.

## Prérequis

- Un onduleur **hybride Sungrow SH** (SH-RS, SH-RT, SH-T, SH-RL…) ou un
  **onduleur réseau SG** (SG-RS, SG-RT, SG-CX…).
- Joignable par son **dongle WiNet-S ou WiNet-S2** (Modbus TCP actif, port
  502, sur les micrologiciels actuels), ou par le **port LAN** de l'onduleur
  (sur les SH-RT récents, votre installateur doit l'activer).
- Une **adresse IP fixe** pour le dongle (réservation DHCP dans votre box).
- Un Sungrow accepte **très peu de clients Modbus à la fois** : arrêtez tout
  autre logiciel qui le lit en Modbus (EVCC, autre domotique). L'application
  iSolarCloud continue de fonctionner.

## Configuration

1. Ouvrez l'onglet **Configuration** de l'intégration.
2. Saisissez l'**adresse IP** du dongle WiNet-S (ou de l'onduleur). Gardez le
   port **502** et l'identifiant d'esclave **1**, sauf si votre installateur
   en a réglé un autre.
3. Choisissez l'**intervalle de rafraîchissement** (30 secondes par défaut,
   de 10 secondes à 5 minutes) et la **langue** des textes des appareils
   (noms, état).
4. Enregistrez, ouvrez l'onglet **Découverte** et ajoutez les appareils.

**Tester la connexion** (sous le formulaire) lit l'onduleur immédiatement et
affiche son modèle, son numéro de série, sa batterie et sa puissance, ou la
raison pour laquelle il ne peut pas être lu.

## Appareils

**L'onduleur**, nommé d'après son modèle (« Sungrow SH10RT ») :

- **Puissance photovoltaïque** (W), **Production du jour** et **Production
  totale** (kWh) ;
- **Puissance soutirée au réseau** et **Puissance injectée sur le réseau**
  (W), **Énergie soutirée au réseau** et **Énergie injectée sur le réseau**
  (kWh), **Consommation de la maison** (W) : toujours sur un hybride, sur un
  SG seulement avec un compteur intelligent Sungrow raccordé à l'onduleur ;
- **Température de l'onduleur** et **État de l'onduleur** (En marche, En
  veille, Défaut…).

**La batterie** d'un hybride, s'il en a une : **Charge de la batterie** (%),
**Puissance de charge** et **Puissance de décharge** (W), **Énergie chargée**
et **Énergie déchargée** (kWh), **Santé de la batterie** (%), **Température
de la batterie**.

L'énergie soutirée au réseau est un index d'énergie : Gladys en calcule votre
consommation et son coût dans les écrans Énergie. La production totale et les
compteurs de la batterie sont aussi des index. Un compteur cumulé qui se lit
plus bas qu'avant (un aléa) est ignoré.

## Scènes

Cartes de l'éditeur de scènes, sous **Intégrations** (choisissez-y l'onduleur,
pas la batterie) :

- **L'onduleur Sungrow passe en défaut** (déclencheur) : l'onduleur passe à
  l'état défaut ou défaut de communication. Les actions suivantes peuvent
  utiliser la clé du défaut et sa description. Un même défaut se déclenche au
  plus une fois toutes les 10 minutes.
- **L'onduleur Sungrow ne répond plus** (déclencheur) : trois lectures de
  suite ont échoué (réseau, dongle, autre client Modbus).
- **L'onduleur Sungrow répond à nouveau** (déclencheur) : il répond à
  nouveau.
- **Lire l'onduleur Sungrow** (action) : le lit maintenant et donne aux
  actions suivantes la puissance photovoltaïque, la production, la puissance
  et l'énergie du jour échangées avec le réseau, la consommation de la
  maison, la charge et la puissance de la batterie, et l'état ; par exemple
  pour un message d'énergie au coucher du soleil.

## Tableau de bord

Le widget **Énergie Sungrow** affiche la puissance solaire, la consommation
de la maison, la charge de la batterie et la production du jour, une courbe
solaire sur 24 heures, et une liste d'état : état de l'onduleur, réseau
(soutirage ou injection), batterie (en charge ou en décharge), énergie réseau
du jour, heure de la lecture. La courbe et l'énergie du jour ont chacune un
réglage pour les masquer.

## Limites

- Lecture seule : pas de pilotage de la batterie, pas de limitation de
  puissance, aucun réglage écrit.
- Un onduleur par installation de l'intégration : le maître d'une cascade, ou
  un dongle par onduleur.
- Par un WiNet-S, certains registres ne sont pas transmis (historique,
  versions de micrologiciel) : ils ne sont pas utilisés.
- Testée sur de vraies captures de registres, pas sur un onduleur en
  fonctionnement.

## Dépannage

- **La connexion est refusée** : mauvais port, Modbus inactif sur le dongle
  (mettez à jour son micrologiciel), ou port LAN de l'onduleur désactivé.
- **La connexion a été coupée** : un autre client Modbus est connecté.
  Arrêtez-le, attendez deux minutes, puis testez à nouveau.
- **Aucun onduleur ne répond à l'identifiant d'esclave…** : l'identifiant est
  faux (1 par défaut).
- Journaux détaillés : journaux de l'intégration dans Gladys, avec
  `LOG_LEVEL=debug`.
