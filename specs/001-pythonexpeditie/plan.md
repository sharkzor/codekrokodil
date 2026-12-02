# Plan 001 — één werkpad, twee speelvormen

1. **Eerste verticale stap:** een les lezen, een voorbeeld aanpassen en resultaat zien. Bewijs de runner met een echte vraag/antwoordwisseling en stoppen; een voorbeeld met alleen `print()` is onvoldoende.
2. **Oefenen en begeleiden:** elk lesonderdeel krijgt een leerdoel, startpunt, wijzigopdracht en concrete terugkoppeling. Houd correctie gescheiden van vrije uitvoering: een leerling mag ook een expres gek antwoord testen.
3. **Hetzelfde pad voor de game:** hergebruik de editor. Scheid spelregels in Python van toetsen, tekenen en tijd in de webomgeving. Controleer regels met vaste situaties in plaats van screenshots of willekeurig spelverloop.
4. **Bewaren:** combineer een browserconcept met accountgebonden opslag in een kleine persistente database. Controleer hervatten, uitloggen en wisselen van gebruiker op een gedeelde computer. Accounts zijn bijnaam + e-mail van een ouder: de ouder kiest het wachtwoord via een eenmalige mailink (voorkomt voorregistratie met andermans adres), herstel trekt sessies in en bestaande accounts koppelen een adres vanuit een bewezen sessie. Mail loopt via SMTP met TLS en een vaste `CK_PUBLIC_URL`; tests gebruiken een lokale testmailer.
5. **Overdraagbaar maken:** kopiëren voor Thonny; Ubuntu-container met persistent volume en instructie voor het bestaande proxynetwerk. Onderhoud één cursus met een optionele lokale route, niet twee leerlijnen.

**Vrijgavegrens:** een browserdoorloop van console, game, feedback en hervatten. Een geslaagde technische proef is geen didactische validatie; houd een korte leerlingpilot vóór brede inzet.
