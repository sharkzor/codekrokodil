import { snakeReference } from './snakecode.js';

/*
 * Lesinhoud. Elke les volgt PRIMM: Voorspel, Run, Onderzoek (in de tekst), Wijzig, Maak.
 * Checks kijken naar gedrag (uitvoer bij andere invoer, teruggegeven waarden), niet naar exacte tekst.
 * test(ctx) geeft true, false of een tekst (concrete uitleg waarom het nog niet klopt).
 */

const lines = (out) => out.split('\n').map((l) => l.trim()).filter(Boolean);
const lastLine = (out) => lines(out).at(-1) ?? '';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function needOk(ctx, r) {
  return r.ok ? null : ctx.why(r);
}

const assignedNames = (code) => new Set([...code.matchAll(/^\s*([A-Za-z_]\w*)\s*=(?!=)/gm)].map((m) => m[1]));

export const MODULES = [
  {
    id: 'python',
    title: 'Python met Kobi de krokodil',
    emoji: '🐊',
    blurb: 'Leer praten met de computer: print, variabelen, invoer, keuzes, herhalen en functies.',
  },
  {
    id: 'snake',
    title: 'Maak je eigen Snake',
    emoji: '🐍',
    blurb: 'Speel een echt Snake-spel en bepaal zelf de regels met jouw Python-code.',
  },
];

export const LESSONS = [
  {
    id: 'm1-print',
    module: 'python',
    kind: 'python',
    title: 'Kobi zegt hallo',
    emoji: '💬',
    goal: 'Met print() laat je de computer iets zeggen.',
    story:
      '<p>Kobi de krokodil wil kunnen praten. In Python doe je dat met <code>print()</code>. Wat je tussen de haakjes en aanhalingstekens zet, verschijnt op het scherm.</p>',
    starter: `# Kobi de krokodil gaat praten!
print("Hallo, ik ben Kobi de krokodil!")
print("Ik hou van zwemmen.")
`,
    predict: {
      question: 'Wat denk je dat er op het scherm komt als je dit programma uitvoert?',
      options: ['Twee regels tekst, onder elkaar', 'Eén regel met alle tekst erin', 'Een foutmelding'],
      answer: 0,
      why: 'Elke print() begint op een nieuwe regel. Twee prints geven dus twee regels. De regel met # is commentaar: die slaat Python over.',
    },
    tasks: [
      'Verander de eerste zin zodat Kobi iets anders zegt, in je eigen woorden.',
      'Voeg een derde print() toe, bijvoorbeeld over wat Kobi het liefst eet.',
    ],
    checks: [
      {
        id: 'draait',
        label: 'Je programma draait zonder foutmelding',
        hint: 'Kijk goed naar de foutmelding onder de code. Staat bij elke print een haakje ( ) en staan de woorden tussen aanhalingstekens " "?',
        async test(ctx) {
          return needOk(ctx, await ctx.run({})) ?? true;
        },
      },
      {
        id: 'eigen-zin',
        label: 'Kobi zegt nu iets anders dan in het voorbeeld',
        hint: 'De eerste regel is nog hetzelfde als in het begin. Verander de tekst tussen de aanhalingstekens van de eerste print().',
        async test(ctx) {
          const r = await ctx.run({});
          return needOk(ctx, r) ?? (lines(r.output)[0] !== 'Hallo, ik ben Kobi de krokodil!' && lines(r.output).length > 0);
        },
      },
      {
        id: 'drie-regels',
        label: 'Kobi zegt minstens drie regels',
        hint: 'Voeg een regel toe zoals print("Mijn lievelingseten is vis."). Zet hem op een nieuwe regel, helemaal links.',
        async test(ctx) {
          const r = await ctx.run({});
          return needOk(ctx, r) ?? lines(r.output).length >= 3;
        },
      },
    ],
    hints: [
      'Elke zin van Kobi is één print() op een eigen regel.',
      'Zo ziet een extra regel eruit: print("Mijn lievelingseten is vis.")',
      'Let op: begin elke regel helemaal links, zonder spaties ervoor.',
    ],
    solution: `print("Hoi allemaal, ik ben Kobi!")
print("Ik hou van zwemmen.")
print("Mijn lievelingseten is vis.")
`,
    learned: 'Je kunt de computer laten praten met print(). Tekst zet je tussen aanhalingstekens.',
  },

  {
    id: 'm1-variabelen',
    module: 'python',
    kind: 'python',
    title: 'Kobi onthoudt dingen',
    emoji: '📦',
    goal: 'Een variabele is een doosje met een naam waar je iets in bewaart.',
    story:
      '<p>Met <code>naam = "Kobi"</code> stop je het woord Kobi in een doosje met het label <code>naam</code>. Later kun je het doosje gebruiken en zelfs veranderen. Voor getallen gebruik je geen aanhalingstekens, dan kun je ermee rekenen.</p>',
    starter: `naam = "Kobi"
hapjes = 3
print("Ik heet", naam)
print("Ik at vandaag", hapjes, "vissen")
hapjes = hapjes + 2
print("Daarna at ik er nog 2. Nu zijn het", hapjes, "vissen")
`,
    predict: {
      question: 'Welk getal staat er in de allerlaatste regel die het programma print?',
      options: ['3', '5', '2', 'Een foutmelding'],
      answer: 1,
      why: 'hapjes begint op 3. Dan staat er hapjes = hapjes + 2: Python rekent 3 + 2 = 5 uit en stopt dat terug in hetzelfde doosje.',
    },
    tasks: [
      'Verander naam in jouw eigen naam (of verzin een naam voor Kobi).',
      'Verander het startgetal van hapjes. Laat het programma zelf het nieuwe totaal uitrekenen: typ dat getal dus niet zelf in een print().',
      'Maak een derde variabele, bijvoorbeeld leeftijd, en print hem ook.',
    ],
    checks: [
      {
        id: 'draait',
        label: 'Je programma draait zonder foutmelding',
        hint: 'Staat de naam van elke variabele overal precies hetzelfde geschreven? hapjes en Hapjes zijn voor Python twee verschillende doosjes.',
        async test(ctx) {
          return needOk(ctx, await ctx.run({})) ?? true;
        },
      },
      {
        id: 'andere-naam',
        label: 'De variabele naam is veranderd',
        hint: 'Bovenaan staat nog naam = "Kobi". Zet een andere naam tussen de aanhalingstekens.',
        async test(ctx) {
          const r = await ctx.run({ globals: ['naam'] });
          return needOk(ctx, r) ?? (typeof r.globals.naam === 'string' && r.globals.naam !== 'Kobi' && r.globals.naam !== '');
        },
      },
      {
        id: 'totaal',
        label: 'Het eindtotaal wordt door het programma uitgerekend en geprint',
        hint: 'Verander het getal in hapjes = 3 naar iets anders. De laatste regel moet dan automatisch het nieuwe totaal (start + 2) tonen: print("...", hapjes, "...").',
        async test(ctx) {
          const r = await ctx.run({ globals: ['hapjes'] });
          if (r.ok === false) return ctx.why(r);
          const h = r.globals.hapjes;
          if (typeof h !== 'number') return 'Er is geen variabele hapjes met een getal erin.';
          if (h === 5) return 'hapjes is nog steeds 3 + 2 = 5. Verander het startgetal bovenaan.';
          return new RegExp(`(^|[^0-9])${h}([^0-9]|$)`).test(lastLine(r.output));
        },
      },
      {
        id: 'derde-variabele',
        label: 'Je hebt een derde variabele gemaakt en iets extra geprint',
        hint: 'Voeg bijvoorbeeld leeftijd = 11 toe en print(leeftijd) in een zin. Je hebt dan minstens 3 doosjes en 4 regels uitvoer.',
        async test(ctx) {
          const r = await ctx.run({});
          return needOk(ctx, r) ?? (assignedNames(ctx.stripped).size >= 3 && lines(r.output).length >= 4);
        },
      },
    ],
    hints: [
      'Een variabele maak je met = : naam = "Mila" (tekst) of hapjes = 10 (getal).',
      'Verander alleen het getal op de tweede regel. De rest van het programma rekent zelf verder.',
      'Een extra variabele: leeftijd = 11 en dan print("Ik ben", leeftijd, "jaar").',
    ],
    solution: `naam = "Nora"
hapjes = 10
leeftijd = 11
print("Ik heet", naam)
print("Ik ben", leeftijd, "jaar")
print("Ik at vandaag", hapjes, "vissen")
hapjes = hapjes + 2
print("Daarna at ik er nog 2. Nu zijn het", hapjes, "vissen")
`,
    learned: 'Variabelen bewaren tekst en getallen. Je kunt ze later gebruiken en veranderen.',
  },

  {
    id: 'm1-input',
    module: 'python',
    kind: 'python',
    title: 'Kobi stelt vragen',
    emoji: '⌨️',
    goal: 'Met input() typt de gebruiker echt iets in terwijl het programma draait.',
    story:
      '<p>Tot nu toe wist het programma alles al. Met <code>input("vraag")</code> wacht Python tot jij iets typt en bewaart het antwoord in een variabele. Alles wat je typt is tekst; met <code>int(...)</code> maak je er een getal van om mee te rekenen.</p>',
    starter: `bezoeker = input("Hoe heet jij? ")
print("Leuk je te ontmoeten,", bezoeker)
leeftijd = int(input("Hoe oud ben je? "))
print("Over 5 jaar ben je", leeftijd + 5)
`,
    predict: {
      question: 'Je typt "Sam" en daarna 10. Wat is de allerlaatste regel die het programma print?',
      options: ['Over 5 jaar ben je 15', 'Over 5 jaar ben je 105', 'Een foutmelding'],
      answer: 0,
      why: 'int() verandert de tekst "10" in het getal 10. Daarmee kan Python rekenen: 10 + 5 = 15. Zonder int() zou je een fout krijgen.',
    },
    tasks: [
      'Voer het programma uit en typ zelf je antwoorden in het zwarte venster.',
      'Voeg een derde vraag toe: "Wat is je lievelingseten?" en print het antwoord in een zin.',
    ],
    checks: [
      {
        id: 'naam',
        label: 'Het programma gebruikt de naam die je typt',
        hint: 'Print de variabele (zonder aanhalingstekens eromheen), dan komt er elke keer de naam die iemand intypt.',
        async test(ctx) {
          const a = await ctx.run({ inputs: ['Sam', '10', 'pizza', 'pizza'] });
          const b = await ctx.run({ inputs: ['Noor', '12', 'taart', 'taart'] });
          return needOk(ctx, a) ?? needOk(ctx, b) ?? (a.output.includes('Sam') && b.output.includes('Noor'));
        },
      },
      {
        id: 'rekenen',
        label: 'Het programma rekent met de leeftijd die je typt',
        hint: 'Gebruik int(input(...)) bij de leeftijd en print leeftijd + 5. Bij 12 jaar moet er 17 verschijnen.',
        async test(ctx) {
          const a = await ctx.run({ inputs: ['Sam', '10', 'pizza', 'pizza'] });
          const b = await ctx.run({ inputs: ['Noor', '12', 'taart', 'taart'] });
          return needOk(ctx, a) ?? needOk(ctx, b) ?? (/(^|\D)15(\D|$)/.test(a.output) && /(^|\D)17(\D|$)/.test(b.output));
        },
      },
      {
        id: 'derde-vraag',
        label: 'Je hebt een derde vraag toegevoegd en print het antwoord',
        hint: 'Voeg eten = input("Wat is je lievelingseten? ") toe en print daarna print(bezoeker, "eet graag", eten).',
        async test(ctx) {
          const a = await ctx.run({ inputs: ['Sam', '10', 'pizza', 'pizza'] });
          const b = await ctx.run({ inputs: ['Noor', '12', 'taart', 'taart'] });
          if (a.ok === false) return ctx.why(a);
          return a.inputsUsed >= 3 && a.output.includes('pizza') && b.output.includes('taart');
        },
      },
    ],
    hints: [
      'input() geeft altijd tekst terug. Bewaar die in een variabele: eten = input("Wat eet je graag? ")',
      'Voor een getal: leeftijd = int(input("Hoe oud ben je? "))',
      'Voeg onderaan toe: eten = input("Wat is je lievelingseten? ") en print(bezoeker, "eet graag", eten)',
    ],
    solution: `bezoeker = input("Hoe heet jij? ")
print("Leuk je te ontmoeten,", bezoeker)
leeftijd = int(input("Hoe oud ben je? "))
print("Over 5 jaar ben je", leeftijd + 5)
eten = input("Wat is je lievelingseten? ")
print(bezoeker, "eet graag", eten)
`,
    learned: 'Met input() maak je programma\'s die reageren op de gebruiker. int() maakt van tekst een getal.',
  },

  {
    id: 'm1-keuze',
    module: 'python',
    kind: 'python',
    title: 'Kobi kiest',
    emoji: '🔀',
    goal: 'Met if, elif en else laat je het programma een keuze maken.',
    story:
      '<p>Met <code>if</code> (als) beslist het programma wat het doet. Achter de voorwaarde komt een <b>dubbele punt</b> en de regels die erbij horen springen <b>4 spaties</b> in. Met <code>==</code> vergelijk je of twee dingen gelijk zijn; <code>=</code> gebruik je om iets in een variabele te stoppen.</p>',
    starter: `antwoord = input("Wil je een vis eten? (ja/nee) ")
if antwoord == "ja":
    print("Hap! Lekker!")
else:
    print("Dan eet ik hem zelf op.")
`,
    predict: {
      question: 'Je typt "nee". Wat print het programma?',
      options: ['Hap! Lekker!', 'Dan eet ik hem zelf op.', 'Allebei de zinnen', 'Niets'],
      answer: 1,
      why: 'antwoord == "ja" is niet waar bij "nee", dus Python slaat het if-stuk over en doet het else-stuk.',
    },
    tasks: [
      'Voeg een derde mogelijkheid toe met elif: als je "misschien" typt, zegt Kobi iets anders. (elif staat tussen if en else.)',
      'Stel daarna nog een vraag: "Hoeveel vissen wil je?" (een getal). Print iets anders als het getal groter is dan 5.',
    ],
    checks: [
      {
        id: 'ja-nee',
        label: 'Bij ja en bij nee reageert Kobi verschillend',
        hint: 'Controleer of de regels onder if en else naar rechts zijn ingesprongen en of er een : achter staat.',
        async test(ctx) {
          const ja = await ctx.run({ inputs: ['ja', '3', '3'] });
          const nee = await ctx.run({ inputs: ['nee', '3', '3'] });
          return needOk(ctx, ja) ?? needOk(ctx, nee) ?? (ja.output.trim() !== nee.output.trim() && ja.output.trim() !== '');
        },
      },
      {
        id: 'misschien',
        label: 'Bij "misschien" geeft Kobi een eigen antwoord',
        hint: 'Gebruik elif antwoord == "misschien": met daaronder een ingesprongen print(). Het staat tussen het if-stuk en het else-stuk.',
        async test(ctx) {
          const ja = await ctx.run({ inputs: ['ja', '3', '3'] });
          const nee = await ctx.run({ inputs: ['nee', '3', '3'] });
          const mis = await ctx.run({ inputs: ['misschien', '3', '3'] });
          return needOk(ctx, mis) ?? (mis.output.trim() !== ja.output.trim() && mis.output.trim() !== nee.output.trim());
        },
      },
      {
        id: 'aantal',
        label: 'Een groot aantal vissen krijgt een andere reactie dan een klein aantal',
        hint: 'Vraag: aantal = int(input("Hoeveel vissen wil je? ")). Dan: if aantal > 5: ... else: ... met ingesprongen print()-regels.',
        async test(ctx) {
          const veel = await ctx.run({ inputs: ['ja', '9', '9'] });
          const weinig = await ctx.run({ inputs: ['ja', '2', '2'] });
          if (veel.ok === false) return ctx.why(veel);
          if (weinig.ok === false) return ctx.why(weinig);
          return weinig.inputsUsed >= 2 && veel.output.trim() !== weinig.output.trim();
        },
      },
    ],
    hints: [
      'Een elif zet je tussen if en else, met hetzelfde patroon: elif voorwaarde: en dan ingesprongen regels.',
      'elif antwoord == "misschien":  gevolgd door een regel met 4 spaties ervoor: print("Denk er nog even over na.")',
      'Voor het aantal: if aantal > 5: print("Wauw, wat veel!") op twee regels, met else: print("Dat is netjes.") eronder.',
    ],
    solution: `antwoord = input("Wil je een vis eten? (ja/nee/misschien) ")
if antwoord == "ja":
    print("Hap! Lekker!")
elif antwoord == "misschien":
    print("Denk er maar even over na.")
else:
    print("Dan eet ik hem zelf op.")
aantal = int(input("Hoeveel vissen wil je? "))
if aantal > 5:
    print("Wauw, wat veel!")
else:
    print("Dat is een nette hoeveelheid.")
`,
    learned: 'Met if, elif en else kiest je programma. Voorwaarden vergelijk je met ==, <, > .',
  },

  {
    id: 'm1-herhaling',
    module: 'python',
    kind: 'python',
    title: 'Kobi herhaalt',
    emoji: '🔁',
    goal: 'Met for en while hoef je dingen maar één keer op te schrijven.',
    story:
      '<p>Een <code>for</code>-lus herhaalt iets een vast aantal keer: <code>range(3)</code> telt 0, 1, 2. Een <code>while</code>-lus blijft herhalen <b>zolang</b> iets waar is. Zorg dat er in een while-lus iets verandert, anders stopt hij nooit!</p>',
    starter: `for ronde in range(3):
    print("Ronde", ronde + 1, "- Kobi zwemt een baantje")

geheim = 7
gok = int(input("Raad het getal (1 t/m 10): "))
while gok != geheim:
    print("Nee, probeer opnieuw!")
    gok = int(input("Raad het getal (1 t/m 10): "))
print("Goed gedaan! Het was", geheim)
`,
    predict: {
      question: 'Hoeveel keer print de for-lus een regel met "Ronde"?',
      options: ['2 keer', '3 keer', '4 keer', 'Oneindig vaak'],
      answer: 1,
      why: 'range(3) geeft 3 rondes: 0, 1 en 2. Daarom telt de regel zelf ronde + 1 op en zie je Ronde 1, 2 en 3.',
    },
    tasks: [
      'Laat Kobi 5 baantjes zwemmen in plaats van 3.',
      'Maak het raadspel slimmer: print "Te laag!" als de gok kleiner is dan het geheim, en "Te hoog!" als hij groter is. Laat geheim = 7 staan.',
    ],
    checks: [
      {
        id: 'vijf',
        label: 'Kobi zwemt 5 baantjes',
        hint: 'Verander het getal in range(3) naar range(5).',
        async test(ctx) {
          const r = await ctx.run({ inputs: ['7'] });
          return needOk(ctx, r) ?? lines(r.output).filter((l) => !/goed/i.test(l)).length >= 5;
        },
      },
      {
        id: 'laag-hoog',
        label: 'Het spel zegt "Te laag!" en "Te hoog!" op de juiste momenten',
        hint: 'Zet in de while-lus: if gok < geheim: print("Te laag!") en anders print("Te hoog!"). Let op de inspringing.',
        async test(ctx) {
          const r = await ctx.run({ inputs: ['3', '9', '7'] });
          if (r.ok === false) return ctx.why(r);
          const regels = lines(r.output.toLowerCase());
          const iLaag = regels.findIndex((l) => l.includes('laag'));
          const iHoog = regels.findIndex((l) => l.includes('hoog'));
          return iLaag >= 0 && iHoog > iLaag;
        },
      },
      {
        id: 'blijft-vragen',
        label: 'Het spel blijft vragen tot je het goede getal raadt',
        hint: 'De vraag moet in de while-lus blijven staan, zodat je meerdere keren kunt raden. Pas de volgorde van de regels niet aan.',
        async test(ctx) {
          const r = await ctx.run({ inputs: ['3', '9', '7'] });
          if (r.ok === false) return ctx.why(r);
          const eerste = await ctx.run({ inputs: ['7'] });
          return r.inputsUsed === 3 && eerste.inputsUsed === 1 && /goed/i.test(r.output);
        },
      },
    ],
    hints: [
      'range(5) herhaalt vijf keer.',
      'In de while-lus kun je een if/else zetten: if gok < geheim: print("Te laag!") else: print("Te hoog!")',
      'De print("Nee, probeer opnieuw!") mag blijven, of je vervangt hem door je if/else. Vergeet de dubbele punten niet.',
    ],
    solution: `for ronde in range(5):
    print("Ronde", ronde + 1, "- Kobi zwemt een baantje")

geheim = 7
gok = int(input("Raad het getal (1 t/m 10): "))
while gok != geheim:
    if gok < geheim:
        print("Te laag!")
    else:
        print("Te hoog!")
    gok = int(input("Probeer opnieuw: "))
print("Goed gedaan! Het was", geheim)
`,
    learned: 'for herhaalt een vast aantal keer, while herhaalt tot iets niet meer waar is.',
  },

  {
    id: 'm1-functies',
    module: 'python',
    kind: 'python',
    title: 'Kobi maakt een eigen opdracht',
    emoji: '🧩',
    goal: 'Een functie is een eigen opdracht die je zelf bedenkt en vaak kunt gebruiken.',
    story:
      '<p>Met <code>def</code> maak je een functie: een stukje code met een naam. Tussen de haakjes zet je wat de functie nodig heeft (<b>parameters</b>). Met <code>return</code> geeft de functie een antwoord terug. Pas als je de functie <b>aanroept</b> doet hij iets.</p>',
    starter: `def zwem_baantjes(aantal):
    for nummer in range(aantal):
        print("Baantje", nummer + 1)
    return aantal * 25

meters = zwem_baantjes(3)
print("Kobi zwom", meters, "meter")
`,
    predict: {
      question: 'Wat komt er op het scherm?',
      options: [
        'Alleen: Kobi zwom 75 meter',
        'Baantje 1, Baantje 2, Baantje 3 en dan: Kobi zwom 75 meter',
        'Alleen: Kobi zwom 3 meter',
      ],
      answer: 1,
      why: 'De functie print eerst drie baantjes. Daarna geeft ze 3 * 25 = 75 terug, dat in meters wordt bewaard en in de laatste regel geprint wordt.',
    },
    tasks: [
      'Schrijf een functie groet(naam) die de tekst "Hallo " + naam + "!" teruggeeft met return (niet met print).',
      'Gebruik je functie onderaan met print(groet("Mila")). Roep hem nog een keer aan met een andere naam.',
      'Laat zwem_baantjes zoals hij is: hij moet nog steeds aantal * 25 teruggeven.',
    ],
    checks: [
      {
        id: 'groet-geeft-terug',
        label: 'groet("Mila") geeft een tekst terug waar Mila in staat',
        hint: 'Schrijf def groet(naam): en dan een ingesprongen regel return "Hallo " + naam + "!". Gebruik return, geen print.',
        async test(ctx) {
          const r = await ctx.run({ calls: [{ fn: 'groet', args: ['Mila'] }] });
          if (r.ok === false) return ctx.why(r);
          const c = r.calls[0];
          if (c.missing) return 'Er is nog geen functie met de naam groet. Begin met def groet(naam):';
          if (!c.ok) return ctx.why({ error: c.error });
          return typeof c.value === 'string' && c.value.includes('Mila');
        },
      },
      {
        id: 'groet-algemeen',
        label: 'groet werkt ook voor andere namen',
        hint: 'Gebruik de parameter naam in je tekst, schrijf niet "Mila" vast in de functie.',
        async test(ctx) {
          const r = await ctx.run({ calls: [{ fn: 'groet', args: ['Sam'] }, { fn: 'groet', args: ['Yara'] }] });
          if (r.ok === false) return ctx.why(r);
          const [a, b] = r.calls;
          return !!a.ok && !!b.ok && String(a.value).includes('Sam') && String(b.value).includes('Yara');
        },
      },
      {
        id: 'gebruikt',
        label: 'Je roept groet minstens twee keer aan in je programma',
        hint: 'Zet onderaan, zonder spaties ervoor: print(groet("Mila")) en print(groet("Sam")).',
        async test(ctx) {
          const r = await ctx.run({});
          if (r.ok === false) return ctx.why(r);
          const aanroepen = (ctx.stripped.match(/\bgroet\s*\(/g) || []).length - 1;
          return aanroepen >= 2 && lines(r.output).length >= 5;
        },
      },
      {
        id: 'baantjes',
        label: 'zwem_baantjes werkt nog: 2 baantjes zijn 50 meter',
        hint: 'Laat de functie zwem_baantjes staan zoals in het begin; hij geeft aantal * 25 terug.',
        async test(ctx) {
          const r = await ctx.run({ calls: [{ fn: 'zwem_baantjes', args: [2] }] });
          return needOk(ctx, r) ?? (!!r.calls[0].ok && r.calls[0].value === 50);
        },
      },
    ],
    hints: [
      'Een functie begint met def, de naam, haakjes en een dubbele punt: def groet(naam):',
      'Op de regel eronder (met 4 spaties ervoor) zet je: return "Hallo " + naam + "!"',
      'Aanroepen doe je buiten de functie, zonder spaties ervoor: print(groet("Mila"))',
    ],
    solution: `def zwem_baantjes(aantal):
    for nummer in range(aantal):
        print("Baantje", nummer + 1)
    return aantal * 25

def groet(naam):
    return "Hallo " + naam + "!"

meters = zwem_baantjes(3)
print("Kobi zwom", meters, "meter")
print(groet("Mila"))
print(groet("Sam"))
`,
    learned: 'Met def maak je je eigen functie. return geeft een antwoord terug dat je kunt gebruiken.',
  },

  {
    id: 'm1-quiz',
    module: 'python',
    kind: 'python',
    title: 'Eindopdracht: de Krokodillenquiz',
    emoji: '🏆',
    goal: 'Gebruik alles wat je geleerd hebt: variabelen, input, keuzes, functies en herhalen.',
    story:
      '<p>Dit quizprogramma gebruikt een functie, input, een if/else en een variabele die de punten telt. Jij breidt het uit tot een echte quiz met drie vragen en een einduitslag.</p>',
    starter: `def stel_vraag(vraag, goed):
    antwoord = input(vraag + " ")
    if antwoord.lower() == goed:
        print("Goed!")
        return 1
    else:
        print("Helaas, het was", goed)
        return 0

punten = 0
punten = punten + stel_vraag("Welk dier heeft een lange snuit en veel tanden?", "krokodil")
punten = punten + stel_vraag("Hoeveel poten heeft een krokodil?", "4")
print("Je score:", punten, "van de 2")
`,
    predict: {
      question: 'Je typt bij de eerste vraag "krokodil" en bij de tweede vraag "6". Wat is de laatste regel?',
      options: ['Je score: 2 van de 2', 'Je score: 1 van de 2', 'Je score: 0 van de 2'],
      answer: 1,
      why: 'De eerste vraag is goed (+1). De tweede is fout, dan geeft de functie 0 terug. Samen is dat 1 punt.',
    },
    tasks: [
      'Voeg een derde vraag toe door de functie nog een keer aan te roepen. Pas de laatste regel aan naar "van de 3".',
      'Print aan het eind een eigen oordeel met if/elif/else, bijvoorbeeld "Perfect!" bij alle vragen goed en iets aardigs bij minder.',
    ],
    checks: [
      {
        id: 'drie-vragen',
        label: 'Het programma stelt drie vragen',
        hint: 'Kopieer een regel met punten = punten + stel_vraag(...) en verzin een nieuwe vraag en een antwoord (in kleine letters).',
        async test(ctx) {
          const r = await ctx.run({ inputs: ['krokodil', '4', 'x', 'x', 'x'] });
          return needOk(ctx, r) ?? r.inputsUsed >= 3;
        },
      },
      {
        id: 'score',
        label: 'De score klopt bij goede en foute antwoorden',
        hint: 'Laat de laatste regel de variabele punten printen en zet er "van de 3" achter. Controleer dat punten goed wordt opgeteld.',
        async test(ctx) {
          const fout = await ctx.run({ inputs: ['x', 'x', 'x', 'x', 'x'] });
          const deels = await ctx.run({ inputs: ['krokodil', '4', 'x', 'x', 'x'] });
          if (fout.ok === false) return ctx.why(fout);
          if (deels.ok === false) return ctx.why(deels);
          const a = lines(fout.output).slice(-3).join(' ');
          const b = lines(deels.output).slice(-3).join(' ');
          return /(^|\D)0(\D|$)/.test(a) && /(^|\D)3(\D|$)/.test(a) && /(^|\D)2(\D|$)/.test(b) && /(^|\D)3(\D|$)/.test(b);
        },
      },
      {
        id: 'oordeel',
        label: 'Aan het eind staat een oordeel dat afhangt van de score',
        hint: 'Voeg onderaan toe: if punten == 3: print("Perfect!") elif punten >= 1: print("Niet slecht!") else: print("Probeer het nog eens!")',
        async test(ctx) {
          const r = await ctx.run({ inputs: ['x', 'x', 'x', 'x', 'x'] });
          if (r.ok === false) return ctx.why(r);
          const ifs = (ctx.stripped.match(/^\s*(if|elif)\b/gm) || []).length;
          const nul = lines(r.output).slice(-2);
          const veel = lines((await ctx.run({ inputs: ['krokodil', '4', 'x', 'x', 'x'] })).output).slice(-2);
          return ifs >= 3 && nul.join('|') !== veel.join('|');
        },
      },
    ],
    hints: [
      'Een nieuwe vraag is één regel erbij: punten = punten + stel_vraag("Jouw vraag?", "antwoord")',
      'Vergeet niet het getal in de laatste print aan te passen: "van de 3".',
      'Een oordeel: if punten == 3: print("Perfect!") elif punten >= 1: print("Niet slecht!") else: print("Probeer het nog eens!")',
    ],
    solution: `def stel_vraag(vraag, goed):
    antwoord = input(vraag + " ")
    if antwoord.lower() == goed:
        print("Goed!")
        return 1
    else:
        print("Helaas, het was", goed)
        return 0

punten = 0
punten = punten + stel_vraag("Welk dier heeft een lange snuit en veel tanden?", "krokodil")
punten = punten + stel_vraag("Hoeveel poten heeft een krokodil?", "4")
punten = punten + stel_vraag("Leeft een krokodil in water of in de lucht?", "water")
print("Je score:", punten, "van de 3")
if punten == 3:
    print("Perfect! Jij bent een krokodillenexpert!")
elif punten >= 1:
    print("Niet slecht!")
else:
    print("Probeer het nog eens!")
`,
    learned: 'Je kunt nu programma\'s maken met invoer, keuzes, herhalingen en functies. Klaar voor Snake!',
  },

  // ---------- Module 2: Snake ----------
  {
    id: 's2-start',
    module: 'snake',
    kind: 'snake',
    title: 'Speel Snake en pas het aan',
    emoji: '🎮',
    goal: 'Het spel draait op jouw Python-regels. Verander een getal en zie wat er gebeurt.',
    story:
      '<p>Rechts staat een echt Snake-spel. De app tekent het spel, maar <b>jouw Python-code bepaalt de regels</b>: hoe snel de slang gaat, hoe hij draait en wanneer het afgelopen is. Klik op <b>Start</b>, bestuur met de pijltjestoetsen (of W A S D) en eet appels.</p>',
    starter: snakeReference(1),
    predictCode: `BREEDTE = 12
HOOGTE = 12
SNELHEID = 6
START_LENGTE = 3
SLANGKLEUR = "groen"`,
    predict: {
      question: 'Wat gebeurt er als je SNELHEID = 12 maakt?',
      options: ['De slang beweegt sneller', 'De slang wordt sneller langer', 'Er verandert niets'],
      answer: 0,
      why: 'SNELHEID is het aantal stapjes per seconde. 12 stapjes per seconde is twee keer zo snel als 6.',
    },
    tasks: [
      'Klik op Start en eet minstens één appel 🍎.',
      'Maak SNELHEID minstens 8 (let op: sneller is moeilijker!).',
      'Kies een andere SLANGKLEUR: "blauw", "roze", "oranje" of "paars".',
    ],
    checks: [
      {
        id: 'gespeeld',
        label: 'Je hebt een appel gegeten in het spel',
        hint: 'Klik op Start, klik in het spelvenster en stuur de slang naar de rode appel met de pijltjestoetsen.',
        async test(ctx) {
          return (ctx.flags.apples ?? 0) >= 1;
        },
      },
      {
        id: 'sneller',
        label: 'SNELHEID is minstens 8',
        hint: 'Zet bovenin SNELHEID = 8 (of hoger, maar niet boven 20).',
        async test(ctx) {
          const r = await ctx.run({ globals: ['SNELHEID'] });
          return needOk(ctx, r) ?? (typeof r.globals.SNELHEID === 'number' && r.globals.SNELHEID >= 8 && r.globals.SNELHEID <= 20);
        },
      },
      {
        id: 'kleur',
        label: 'Je slang heeft een andere kleur',
        hint: 'Zet SLANGKLEUR = "blauw" (met aanhalingstekens). Kies uit: blauw, roze, oranje of paars.',
        async test(ctx) {
          const r = await ctx.run({ globals: ['SLANGKLEUR'] });
          return needOk(ctx, r) ?? ['blauw', 'roze', 'oranje', 'paars'].includes(r.globals.SLANGKLEUR);
        },
      },
    ],
    hints: [
      'Bovenaan het programma staan de instellingen. Je hoeft alleen de getallen of het woord rechts van = te veranderen.',
      'SNELHEID = 9',
      'SLANGKLEUR = "paars"',
    ],
    solution: snakeReference(1, { snelheid: 9, kleur: 'paars' }),
    learned: 'Je kunt een spel veranderen door waarden in je code aan te passen.',
  },

  {
    id: 's2-richting',
    module: 'snake',
    kind: 'snake',
    title: 'Niet omdraaien!',
    emoji: '↪️',
    goal: 'Los een bug op: de slang kan nu dwars door zichzelf heen omdraaien.',
    story:
      '<p>Probeer het maar: ga naar rechts en druk dan op links. De slang draait zomaar om! In een echt Snake mag dat niet. De functie <code>nieuwe_richting(richting, toets)</code> beslist welke kant de slang op gaat. Hij krijgt de huidige <code>richting</code> en de ingedrukte <code>toets</code> (of <code>""</code> als er niets gedrukt is).</p>',
    starter: snakeReference(1),
    predictCode: `def nieuwe_richting(richting, toets):
    if toets != "":
        return toets
    return richting`,
    predict: {
      question: 'De slang gaat naar rechts en je drukt op links. Wat geeft nieuwe_richting("rechts", "links") terug?',
      options: ['"rechts"', '"links"', '"omhoog"'],
      answer: 1,
      why: 'Er staat nergens een regel die omdraaien verbiedt. Elke toets wordt dus meteen de nieuwe richting, ook de tegenovergestelde.',
    },
    tasks: [
      'Pas nieuwe_richting aan: als de toets precies tegenovergesteld is aan de richting, blijft de slang gewoon in dezelfde richting gaan.',
      'Test het in het spel: ga naar rechts en druk op links. De slang moet gewoon doorgaan.',
    ],
    checks: [
      {
        id: 'niet-omkeren',
        label: 'Een tegenovergestelde toets wordt genegeerd',
        hint: 'Voeg bijvoorbeeld toe: if richting == "rechts" and toets == "links": return richting. Doe hetzelfde voor de andere drie combinaties.',
        async test(ctx) {
          const r = await ctx.calls([
            ['nieuwe_richting', ['rechts', 'links']],
            ['nieuwe_richting', ['links', 'rechts']],
            ['nieuwe_richting', ['omhoog', 'omlaag']],
            ['nieuwe_richting', ['omlaag', 'omhoog']],
          ]);
          if (!r.ok) return r.why;
          const want = ['rechts', 'links', 'omhoog', 'omlaag'];
          const bad = r.values.findIndex((v, i) => v !== want[i]);
          return bad === -1 ? true : `Bij richting "${want[bad]}" en de tegenovergestelde toets moet je "${want[bad]}" teruggeven.`;
        },
      },
      {
        id: 'draaien',
        label: 'Gewoon afslaan kan nog steeds',
        hint: 'Alleen de tegenovergestelde toets mag genegeerd worden. Bij een bocht (bijv. richting "rechts" en toets "omhoog") geef je de toets terug.',
        async test(ctx) {
          const r = await ctx.calls([
            ['nieuwe_richting', ['rechts', 'omhoog']],
            ['nieuwe_richting', ['rechts', 'omlaag']],
            ['nieuwe_richting', ['omhoog', 'links']],
            ['nieuwe_richting', ['omlaag', 'rechts']],
          ]);
          if (!r.ok) return r.why;
          return same(r.values, ['omhoog', 'omlaag', 'links', 'rechts']);
        },
      },
      {
        id: 'geen-toets',
        label: 'Zonder toets gaat de slang gewoon door',
        hint: 'Als toets "" is, geef je de huidige richting terug. Controleer dat je laatste regel return richting is.',
        async test(ctx) {
          const r = await ctx.calls([
            ['nieuwe_richting', ['rechts', '']],
            ['nieuwe_richting', ['omlaag', '']],
          ]);
          if (!r.ok) return r.why;
          return same(r.values, ['rechts', 'omlaag']);
        },
      },
    ],
    hints: [
      'Je moet vier situaties herkennen: rechts↔links en omhoog↔omlaag.',
      'if richting == "rechts" and toets == "links": return richting',
      'Zet vier van zulke if-blokken boven de bestaande regels in de functie. Daarna blijft if toets != "": return toets staan.',
    ],
    solution: snakeReference(2),
    learned: 'Met if en and combineer je voorwaarden. Zo repareer je een bug in een spel.',
  },

  {
    id: 's2-punten',
    module: 'snake',
    kind: 'snake',
    title: 'Groei en punten',
    emoji: '🍎',
    goal: 'Bepaal hoeveel de slang groeit en hoeveel punten een appel oplevert.',
    story:
      '<p>Elke appel maakt de slang langer: <code>groei_per_appel()</code> bepaalt hoeveel. De functie <code>punten_voor_appel(aantal_gegeten)</code> krijgt te horen als hoeveelste appel je net hebt gegeten (1, 2, 3, ...) en geeft het aantal punten terug. Met <code>%</code> reken je de <b>rest</b> bij delen uit, handig voor "elke 5e keer".</p>',
    starter: snakeReference(2),
    predictCode: `def punten_voor_appel(aantal_gegeten):
    if aantal_gegeten % 2 == 0:
        return 3
    return 1`,
    predict: {
      question: 'Hoeveel punten krijg je volgens deze code voor de 4e appel?',
      options: ['1', '3', '4'],
      answer: 1,
      why: '4 % 2 is 0 (4 gedeeld door 2 heeft geen rest). De voorwaarde klopt dus en de functie geeft 3 terug.',
    },
    tasks: [
      'Laat de slang 2 vakjes groeien per appel (of meer).',
      'Maak van elke 5e appel een bonusappel: die levert 5 punten op. Alle andere appels leveren 1 punt op.',
    ],
    checks: [
      {
        id: 'groei',
        label: 'De slang groeit minstens 2 vakjes per appel',
        hint: 'Zet in groei_per_appel: return 2.',
        async test(ctx) {
          const r = await ctx.calls([['groei_per_appel', []]]);
          if (!r.ok) return r.why;
          return Number.isInteger(r.values[0]) && r.values[0] >= 2 && r.values[0] <= 10;
        },
      },
      {
        id: 'bonus',
        label: 'Elke 5e appel is 5 punten waard',
        hint: 'if aantal_gegeten % 5 == 0: return 5 (met een ingesprongen return). Daarna return 1 voor alle andere appels.',
        async test(ctx) {
          const r = await ctx.calls([5, 10, 15].map((n) => ['punten_voor_appel', [n]]));
          if (!r.ok) return r.why;
          return same(r.values, [5, 5, 5]) ? true : 'Bij de 5e, 10e en 15e appel moet je 5 teruggeven.';
        },
      },
      {
        id: 'gewoon',
        label: 'Andere appels zijn 1 punt waard',
        hint: 'Zet na het if-blok een return 1 voor alle andere appels (zonder inspringen, onder het if-blok).',
        async test(ctx) {
          const r = await ctx.calls([1, 2, 3, 4, 6, 7].map((n) => ['punten_voor_appel', [n]]));
          if (!r.ok) return r.why;
          return same(r.values, [1, 1, 1, 1, 1, 1]);
        },
      },
    ],
    hints: [
      'groei_per_appel hoeft maar één regel: return 2',
      'Probeer: if aantal_gegeten % 5 == 0:  en daaronder (ingesprongen) return 5',
      'Daaronder, zonder inspringen: return 1. Test in het spel door 5 appels te eten.',
    ],
    solution: snakeReference(3),
    learned: 'Met % kun je elke 2e, 5e of 10e keer herkennen. Functies geven waarden terug aan het spel.',
  },

  {
    id: 's2-botsing',
    module: 'snake',
    kind: 'snake',
    title: 'Botsing met jezelf',
    emoji: '💥',
    goal: 'Maak het spel af als de slang in zijn eigen staart bijt.',
    story:
      '<p>De functie <code>is_botsing(kop, lichaam, breedte, hoogte)</code> geeft <code>True</code> als het spel afgelopen is. Nu let hij alleen op de muren. <code>kop</code> is het vakje [x, y] van de kop en <code>lichaam</code> is een lijst met alle vakjes waar de slang zit. Met <code>in</code> vraag je of iets in een lijst staat.</p>',
    starter: snakeReference(3),
    predictCode: `lichaam = [[3, 5], [4, 5], [5, 5]]
kop = [4, 5]
print(kop in lichaam)`,
    predict: {
      question: 'Wat print deze code?',
      options: ['True', 'False', 'Een foutmelding'],
      answer: 0,
      why: 'Het vakje [4, 5] zit in de lijst, dus kop in lichaam is True. Zo merk je dat de kop op het lijf zit.',
    },
    tasks: [
      'Voeg een regel toe aan is_botsing: als kop in lichaam staat, geef je True terug.',
      'Houd de muren dodelijk: buiten het speelveld blijft True teruggeven.',
    ],
    checks: [
      {
        id: 'eigen-lijf',
        label: 'Botsen met je eigen lijf maakt het spel af',
        hint: 'Voeg bovenin is_botsing toe: if kop in lichaam: return True',
        async test(ctx) {
          const r = await ctx.calls([['is_botsing', [[4, 5], [[3, 5], [4, 5], [5, 5]], 10, 10]]]);
          if (!r.ok) return r.why;
          return r.values[0] === true;
        },
      },
      {
        id: 'vrij',
        label: 'Een vrij vakje is geen botsing',
        hint: 'Geef alleen True terug als er echt iets mis is. Zet return False helemaal onderaan.',
        async test(ctx) {
          const r = await ctx.calls([
            ['is_botsing', [[4, 5], [[3, 5], [2, 5]], 10, 10]],
            ['is_botsing', [[0, 0], [], 10, 10]],
            ['is_botsing', [[9, 9], [[8, 9]], 10, 10]],
          ]);
          if (!r.ok) return r.why;
          return same(r.values, [false, false, false]);
        },
      },
      {
        id: 'muren',
        label: 'De muren zijn nog steeds dodelijk',
        hint: 'Laat de regel met x < 0 or x >= breedte or ... staan en geef daar True terug.',
        async test(ctx) {
          const r = await ctx.calls([
            ['is_botsing', [[-1, 3], [], 10, 10]],
            ['is_botsing', [[10, 3], [], 10, 10]],
            ['is_botsing', [[3, -1], [], 10, 10]],
            ['is_botsing', [[3, 10], [], 10, 10]],
          ]);
          if (!r.ok) return r.why;
          return same(r.values, [true, true, true, true]);
        },
      },
    ],
    hints: [
      'is_botsing mag meerdere if-blokken hebben. Zodra een return wordt uitgevoerd, stopt de functie.',
      'if kop in lichaam: met daaronder ingesprongen: return True',
      'Zet dit blok in is_botsing, boven de muur-regel. Test het in het spel: laat de slang in een cirkeltje draaien.',
    ],
    solution: snakeReference(4),
    learned: 'Met in controleer je of iets in een lijst zit. Dat is hoe spellen botsingen herkennen.',
  },

  {
    id: 's2-tunnel',
    module: 'snake',
    kind: 'snake',
    title: 'De tunnelmuur',
    emoji: '🌀',
    goal: 'Laat de slang aan de ene kant verdwijnen en aan de andere kant weer opduiken.',
    story:
      '<p>In veel Snake-spellen is de muur een tunnel. In <code>volgende_kop(kop, richting, breedte, hoogte)</code> reken je het nieuwe vakje uit. Met <code>%</code> (rest bij delen) kun je het getal laten "rondgaan": op een veld van 10 breed volgt na 9 weer 0. De functie geeft het nieuwe vakje als lijst [x, y] terug.</p>',
    starter: snakeReference(4),
    predictCode: `print(-1 % 10)
print(10 % 10)`,
    predict: {
      question: 'Wat print dit?',
      options: ['9 en 0', '-1 en 0', '1 en 10'],
      answer: 0,
      why: 'In Python is -1 % 10 gelijk aan 9: je telt "terug" vanaf het einde. En 10 % 10 is 0. Precies wat een tunnel nodig heeft!',
    },
    tasks: [
      'Pas volgende_kop aan zodat x rondgaat met breedte en y met hoogte (gebruik %).',
      'Test in het spel: rijd tegen de muur aan. De slang komt er aan de andere kant weer uit.',
    ],
    checks: [
      {
        id: 'links-rechts',
        label: 'Links en rechts: de slang komt aan de andere kant uit',
        hint: 'Geef return [x % breedte, y % hoogte] in plaats van return [x, y].',
        async test(ctx) {
          const r = await ctx.calls([
            ['volgende_kop', [[0, 3], 'links', 10, 10]],
            ['volgende_kop', [[9, 3], 'rechts', 10, 10]],
          ]);
          if (!r.ok) return r.why;
          return same(r.values, [[9, 3], [0, 3]]);
        },
      },
      {
        id: 'boven-onder',
        label: 'Omhoog en omlaag werken ook als tunnel',
        hint: 'Gebruik voor y de hoogte: y % hoogte.',
        async test(ctx) {
          const r = await ctx.calls([
            ['volgende_kop', [[4, 0], 'omhoog', 10, 8]],
            ['volgende_kop', [[4, 7], 'omlaag', 10, 8]],
          ]);
          if (!r.ok) return r.why;
          return same(r.values, [[4, 7], [4, 0]]);
        },
      },
      {
        id: 'gewoon-bewegen',
        label: 'In het midden beweegt de slang gewoon één vakje',
        hint: 'Laat de rest van de functie (links, rechts, omhoog, omlaag) ongewijzigd, alleen de return verandert.',
        async test(ctx) {
          const r = await ctx.calls([
            ['volgende_kop', [[4, 4], 'rechts', 10, 10]],
            ['volgende_kop', [[4, 4], 'links', 10, 10]],
            ['volgende_kop', [[4, 4], 'omhoog', 10, 10]],
            ['volgende_kop', [[4, 4], 'omlaag', 10, 10]],
          ]);
          if (!r.ok) return r.why;
          return same(r.values, [[5, 4], [3, 4], [4, 3], [4, 5]]);
        },
      },
      {
        id: 'lijf-blijft',
        label: 'Je eigen lijf blijft gevaarlijk',
        hint: 'Verwijder de regel if kop in lichaam: niet uit is_botsing.',
        async test(ctx) {
          const r = await ctx.calls([
            ['is_botsing', [[2, 2], [[2, 2], [1, 2]], 10, 10]],
            ['is_botsing', [[2, 2], [[1, 1]], 10, 10]],
          ]);
          if (!r.ok) return r.why;
          return same(r.values, [true, false]);
        },
      },
    ],
    hints: [
      'Rekenregel: x % breedte blijft altijd tussen 0 en breedte - 1.',
      'Vervang de laatste regel in volgende_kop door: return [x % breedte, y % hoogte]',
      'Speel het spel: de slang mag nu door de muur heen en komt er aan de overkant uit.',
    ],
    solution: snakeReference(5),
    learned: 'Met % kun je getallen laten rondgaan. Zo maak je een tunnel zonder lastige if-regels.',
  },

  {
    id: 's2-tempo',
    module: 'snake',
    kind: 'snake',
    title: 'Jouw eigen regel: sneller en sneller',
    emoji: '🚀',
    goal: 'Verzin een eigen spelregel: hoe hoger je score, hoe sneller de slang.',
    story:
      '<p>Het spel vraagt na elke appel aan <code>tempo(score)</code> hoeveel stapjes per seconde de slang moet zetten. Nu geeft die altijd <code>SNELHEID</code> terug. Maak het uitdagend: laat het tempo stijgen als de score hoger wordt, maar niet harder dan 20. Met <code>min(a, b)</code> kies je het kleinste getal; met <code>//</code> deel je en laat je de rest vallen.</p>',
    starter: snakeReference(5),
    predictCode: `def tempo(score):
    return min(6 + score // 3, 14)`,
    predict: {
      question: 'Wat geeft tempo(9) terug bij deze code?',
      options: ['9', '14', '12'],
      answer: 0,
      why: '9 // 3 = 3, dus 6 + 3 = 9. min(9, 14) kiest het kleinste getal en dat is 9.',
    },
    tasks: [
      'Schrijf tempo(score) zo dat een hogere score een hoger tempo geeft.',
      'Zorg dat het tempo nooit boven de 20 komt (gebruik min).',
      'Speel het spel en pak minstens 3 appels om je eigen regel te testen!',
    ],
    checks: [
      {
        id: 'sneller',
        label: 'Bij een hogere score is het tempo hoger',
        hint: 'Gebruik score in je berekening, bijvoorbeeld return SNELHEID + score // 3.',
        async test(ctx) {
          const r = await ctx.calls([0, 15, 30].map((s) => ['tempo', [s]]));
          if (!r.ok) return r.why;
          const [a, b, c] = r.values;
          return [a, b, c].every((v) => typeof v === 'number') && a < b && b <= c && c > a;
        },
      },
      {
        id: 'maximum',
        label: 'Het tempo wordt nooit hoger dan 20',
        hint: 'Gebruik min(..., 20) om het tempo af te kappen: return min(SNELHEID + score // 3, 20)',
        async test(ctx) {
          const r = await ctx.calls([0, 10, 100, 10000].map((s) => ['tempo', [s]]));
          if (!r.ok) return r.why;
          return r.values.every((v) => typeof v === 'number' && v >= 1 && v <= 20);
        },
      },
      {
        id: 'speel',
        label: 'Je hebt 3 appels gegeten met je eigen tempo-regel',
        hint: 'Start het spel en eet 3 appels. Druk op Opnieuw laden als je je code veranderd hebt.',
        async test(ctx) {
          return (ctx.flags.apples ?? 0) >= 3;
        },
      },
    ],
    hints: [
      'score is het aantal punten dat je nu hebt. Gebruik het in je som.',
      'return SNELHEID + score // 3',
      'Met een maximum: return min(SNELHEID + score // 3, 20)',
    ],
    solution: snakeReference(6),
    learned: 'Jij hebt de regels van een echt spel geschreven. Je bent een spelontwerper!',
  },
];

export const lessonById = (id) => LESSONS.find((l) => l.id === id);
export const lessonsOf = (moduleId) => LESSONS.filter((l) => l.module === moduleId);
