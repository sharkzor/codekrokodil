# Onderzoek: van napraten naar zelf een spelregel bedenken

## Didactiek

De [Raspberry Pi Foundation](https://www.raspberrypi.org/teach/pedagogy) adviseert beginners uitgewerkte voorbeelden te geven en die steun geleidelijk af te bouwen. In [de PRIMM-samenvatting](https://static.raspberrypi.org/files/curriculum/quickreads/11-Pedagogy_Summary_PRIMM_US_PRIMM.pdf) gaat **lezen vóór schrijven**: voorspel, voer uit, onderzoek, wijzig, maak. De beschreven studie betreft 11–14 jaar in een lescontext. Dat maakt het een redelijke ontwerpgrond, geen bewijs dat een tienjarige zelfstandig onze webles begrijpt.

| Leerhindernis | Besluit voor deze cursus |
|---|---|
| Overtypen kan lukken zonder de code te begrijpen. | Houd het voorbeeld kort. Vraag vóór de run wat verschijnt; laat daarna één regel veranderen zodat de nieuwe uitvoer niet meer identiek is aan het voorbeeld. |
| Een variabele lijkt voor sommigen een vast etiket. | Laat een waarde eerst in een groet, daarna als antwoord van `input()` terugkomen. Verander de invoer, niet de programmatekst. |
| Een functie lijkt een abstracte nieuwe schrijfwijze. | Koppel argument en resultaat aan de vraag: waar is de kop na één stap? De tekenaar mag dat antwoord gebruiken, maar niet zelf bedenken. |
| Een slecht gespeelde ronde zegt niets over een goede regel. | Laat de checker een vaste situatie aanroepen en rapporteer één observeerbaar verschil. Bijvoorbeeld: vanaf 3 één hokje naar rechts verwacht je 4; kijk naar de richting van je stap. |
| Een snelle leerling wil verder; een beginner wil houvast. | Houd de kernopdracht klein. Laat het kind na succes een eigen waarde of regel uitproberen zonder tijdslimiet. |

**Waarom Snake en niet Arkanoid?** Een rooster vraagt hele stappen en gelijke coördinaten. Beweging, groei en een botsing zijn apart uit te leggen. Bij een kaatsbal worden schuine beweging, snelheid en weerkaatsing al snel tegelijk zichtbaar. Dit is een ontwerpafweging, geen bewezen leeftijdsgrens.

## Uitvoering en lokale route

| Route | Wat spreekt ervoor? | Besluit |
|---|---|---|
| [Skulpt](https://skulpt.org/using.html) | Python-implementatie voor de browser, onderbreekbare uitvoering en koppeling aan een eigen interface. | Geschikt voor deze beperkte taalset. Test echte toetsen, interactieve invoer en stoppen; beloof geen ondersteuning voor willekeurige CPython-pakketten. |
| [Pyodide](https://pyodide.org/en/stable/usage/streams.html) | CPython en configureerbare standaardinvoer. | Goed alternatief bij latere pakketbehoefte. Een `stdin`-callback die een waarde teruggeeft is nog geen asynchrone console in een worker; daarvoor is extra integratie nodig. |
| [pygame-ce met pygbag](https://github.com/pygame-web/pygbag) | Brengt een Pygame-spel naar het web. | Logischer wanneer Pygame zelf het lesdoel is. Verpakken van een spel is niet hetzelfde als een editor waarin elk tussenstapje direct speelbaar is. |
| Server per leerling | Kan volledige Python bieden. | Niet nodig voor deze lessen; verhoogt isolatie- en beheerkosten. |
| [Thonny](https://thonny.org/) | Actief onderhouden beginnerseditor met eenvoudige uitvoer en stap-voor-stapdebugger; officiële installers voor Windows/macOS. | Optionele ouderroute vanaf het begin. Gebruik gewone Python voor de regels; lever de benodigde spelomgeving mee bij export. |

**Twee soorten invoer:** `input()` onderbreekt het verhaal totdat een regel tekst klaar is. Snake leest de richting tussen twee spelstappen en moet ook zónder toetsaanslag verdergaan. Deze twee interacties hebben aparte acceptatieproeven nodig.

## Nog te onderzoeken met kinderen

Doe een pilot met kinderen uit elk van de drie groepen. Laat zonder voorzeggen een groet veranderen, een tweede invoer proberen, met een hint een fout verbeteren en uitleggen welke regel de slang verplaatst. Noteer waar hulp nodig is, niet wie het snelst was. Als een leerling een groene controle krijgt maar de wijziging niet kan voorspellen, herzie het voorbeeld of de controle. Bronnen geraadpleegd op 2 december 2026; er is nog geen kindertest uitgevoerd.
