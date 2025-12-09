# HTML CSS Active Line Inspector

HTML CSS Active Line Inspector laat je in één oogopslag zien welke CSS-regels van toepassing zijn op het HTML-element waar je cursor staat.  
De extensie toont een lijst met matchende selectors in een zijpaneel, inclusief de bronbestanden en exacte regelnummers. Met zoek- en filtermogelijkheden kun je snel de juiste regel vinden en direct naar de CSS-definitie springen.

## Functionaliteit

- Detecteert automatisch het HTML-element op de actieve cursorregel.
- Vindt alle CSS-selectors die op dit element van toepassing zijn.
- Toont de resultaten in een paneel met:
  - Selectornaam
  - Bestandspad
  - Regelnummer(s)
- Ondersteunt zoeken en filteren in de lijst met gevonden regels.
- Laat je snel naar de corresponderende CSS-definitie springen.

## Gebruik

1. Open een HTML-bestand in Phoenix Code.
2. Plaats de cursor op de HTML-regel die je wilt inspecteren.
3. Open het **HTML CSS Active Line Inspector**-paneel:
   - via het menu **View** (of **Image**/custom menu, afhankelijk van je setup), of
   - via de bijbehorende sneltoets (zie hieronder, indien ingesteld).
4. De extensie scant de projectbestanden en toont alle matchende CSS-regels.
5. Klik op een regel in de lijst om naar de CSS-definitie te springen.

## Sneltoetsen

Als je (in Phoenix/Brackets) een sneltoets aan het commando van de extensie koppelt, kun je het paneel sneller openen.  
Stel een keybinding in via de standaard keybindings-configuratie van Phoenix/Brackets.

## Installatie

### Via Phoenix Extension Store

1. Open Phoenix Code.
2. Ga naar de **Extension Manager**.
3. Zoek naar **“HTML CSS Active Line Inspector”**.
4. Klik op **Install**.

### Handmatige installatie (ontwikkelmodus)

1. Clone of download deze repository.
2. Open [https://create.phcode.dev](https://create.phcode.dev).
3. Kies **File > Open Folder** en selecteer de map van deze extensie.
4. Gebruik **Debug > Load Project As Extension** om de extensie lokaal te laden.

## Compatibiliteit

Deze extensie is gebaseerd op het Brackets-extensie-systeem en werkt in Phoenix Code, dat compatibel is met legacy Brackets-extensies.

## Licentie

MIT