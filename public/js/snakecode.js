/* Snake-regels in Python: de uitgangssituatie per stap, en het lokale (Thonny-)spel dat dezelfde regels gebruikt. */

const HEADER = (o) => `# Snake-regels. Het spel zelf (tekenen, toetsen) doet de app.
# Jouw Python-code bepaalt de regels!

BREEDTE = 12          # hoeveel vakjes breed (8 t/m 30)
HOOGTE = 12           # hoeveel vakjes hoog (8 t/m 30)
SNELHEID = ${o.snelheid}          # stapjes per seconde (2 t/m 20)
START_LENGTE = 3      # hoe lang de slang begint
SLANGKLEUR = "${o.kleur}"  # groen, blauw, roze, oranje of paars
`;

const RICHTING_V1 = `def nieuwe_richting(richting, toets):
    # richting en toets zijn "links", "rechts", "omhoog" of "omlaag".
    # toets is "" als er geen toets is ingedrukt.
    if toets != "":
        return toets
    return richting
`;

const RICHTING_V2 = `def nieuwe_richting(richting, toets):
    # richting en toets zijn "links", "rechts", "omhoog" of "omlaag".
    # toets is "" als er geen toets is ingedrukt.
    if richting == "rechts" and toets == "links":
        return richting
    if richting == "links" and toets == "rechts":
        return richting
    if richting == "omhoog" and toets == "omlaag":
        return richting
    if richting == "omlaag" and toets == "omhoog":
        return richting
    if toets != "":
        return toets
    return richting
`;

const KOP = (tunnel) => `def volgende_kop(kop, richting, breedte, hoogte):
    # kop is het vakje [x, y]. Links boven is [0, 0].
    x = kop[0]
    y = kop[1]
    if richting == "links":
        x = x - 1
    elif richting == "rechts":
        x = x + 1
    elif richting == "omhoog":
        y = y - 1
    elif richting == "omlaag":
        y = y + 1
    return ${tunnel ? '[x % breedte, y % hoogte]' : '[x, y]'}
`;

const BOTSING = (own) => `def is_botsing(kop, lichaam, breedte, hoogte):
    # True als het spel afgelopen is. lichaam is de lijst met vakjes van de slang.
${own ? '    if kop in lichaam:\n        return True\n' : ''}    x = kop[0]
    y = kop[1]
    if x < 0 or x >= breedte or y < 0 or y >= hoogte:
        return True
    return False
`;

const GROEI = (n) => `def groei_per_appel():
    # hoeveel vakjes de slang langer wordt na een appel
    return ${n}
`;

const PUNTEN = (bonus) => `def punten_voor_appel(aantal_gegeten):
    # aantal_gegeten is de hoeveelste appel dit is: 1, 2, 3, ...
${bonus ? '    if aantal_gegeten % 5 == 0:\n        return 5\n' : ''}    return 1
`;

const TEMPO = (snel) => `def tempo(score):
    # hoeveel stapjes per seconde de slang zet bij deze score
    return ${snel ? 'min(SNELHEID + score // 3, 20)' : 'SNELHEID'}
`;

/** Volledige regels-code per stap (level 1..6). */
export function snakeReference(level, opts = {}) {
  const o = { snelheid: 6, kleur: 'groen', ...opts };
  const parts = [
    HEADER(o),
    level >= 2 ? RICHTING_V2 : RICHTING_V1,
    KOP(level >= 5),
    BOTSING(level >= 4),
    GROEI(level >= 3 ? 2 : 1),
    PUNTEN(level >= 3),
    TEMPO(level >= 6),
  ];
  return parts.join('\n\n');
}

const ENGINE = `

# ===================================================================
# Vanaf hier: het spel zelf. Dit hoef je niet te veranderen.
# Gebruik de pijltjestoetsen of W A S D. Spatie = pauze, R = opnieuw.
# ===================================================================
import random
import traceback

KLEUREN = {"groen": "#2f9e44", "blauw": "#1c7ed6", "roze": "#e64980", "oranje": "#f76707", "paars": "#7048e8"}
TOETSEN = {"Left": "links", "Right": "rechts", "Up": "omhoog", "Down": "omlaag",
           "a": "links", "d": "rechts", "w": "omhoog", "s": "omlaag"}
RICHTINGEN = ("links", "rechts", "omhoog", "omlaag")


def begrens(waarde, laag, hoog):
    return max(laag, min(hoog, int(waarde)))


class Spel:
    """De spelmotor: roept jouw regels aan bij elke stap."""

    def __init__(self):
        self.breedte = begrens(BREEDTE, 8, 30)
        self.hoogte = begrens(HOOGTE, 8, 30)
        self.opnieuw()

    def opnieuw(self):
        lengte = begrens(START_LENGTE, 2, min(self.breedte - 1, 10))
        x = self.breedte // 2
        y = self.hoogte // 2
        self.slang = [[x - i, y] for i in range(lengte)]
        self.richting = "rechts"
        self.toets = ""
        self.score = 0
        self.gegeten = 0
        self.te_groeien = 0
        self.appel = None
        self.klaar = False
        self.bericht = ""
        self.nieuwe_appel()
        self.snelheid = begrens(tempo(0), 2, 20)

    def nieuwe_appel(self):
        vrij = [[x, y] for x in range(self.breedte) for y in range(self.hoogte) if [x, y] not in self.slang]
        if not vrij:
            self.appel = None
            self.klaar = True
            self.bericht = "Gewonnen! Het hele veld is vol."
            return
        self.appel = random.choice(vrij)

    def druk(self, toets):
        self.toets = toets

    def stap(self):
        """Doet één stapje. Geeft False terug als het spel afgelopen is."""
        if self.klaar:
            return False
        richting = nieuwe_richting(self.richting, self.toets)
        self.toets = ""
        if richting not in RICHTINGEN:
            self.klaar = True
            self.bericht = "nieuwe_richting moet 'links', 'rechts', 'omhoog' of 'omlaag' teruggeven."
            return False
        self.richting = richting
        kop = volgende_kop(list(self.slang[0]), richting, self.breedte, self.hoogte)
        if not (isinstance(kop, (list, tuple)) and len(kop) == 2):
            self.klaar = True
            self.bericht = "volgende_kop moet een vakje [x, y] teruggeven."
            return False
        kop = [int(kop[0]), int(kop[1])]
        lichaam = [list(v) for v in (self.slang if self.te_groeien > 0 else self.slang[:-1])]
        if not (0 <= kop[0] < self.breedte and 0 <= kop[1] < self.hoogte):
            self.klaar = True
            self.bericht = "Au! De slang botste tegen de rand. Score: " + str(self.score)
            return False
        if is_botsing(list(kop), lichaam, self.breedte, self.hoogte):
            self.klaar = True
            self.bericht = "Au! Botsing. Score: " + str(self.score)
            return False
        self.slang.insert(0, kop)
        if kop == self.appel:
            self.gegeten += 1
            self.score += int(punten_voor_appel(self.gegeten))
            self.te_groeien += max(0, int(groei_per_appel()))
            self.snelheid = begrens(tempo(self.score), 2, 20)
            self.nieuwe_appel()
        if self.te_groeien > 0:
            self.te_groeien -= 1
        else:
            self.slang.pop()
        return not self.klaar


def start_venster():
    import tkinter as tk

    vakje = 28
    spel = Spel()
    venster = tk.Tk()
    venster.title("CodeKrokodil Snake")
    doek = tk.Canvas(venster, width=spel.breedte * vakje, height=spel.hoogte * vakje, bg="#e9f7ef", highlightthickness=0)
    doek.pack()
    tekst = tk.Label(venster, text="", font=("Arial", 14))
    tekst.pack()
    toestand = {"pauze": False}

    def teken():
        doek.delete("all")
        if spel.appel:
            ax, ay = spel.appel
            doek.create_oval(ax * vakje + 3, ay * vakje + 3, ax * vakje + vakje - 3, ay * vakje + vakje - 3, fill="#e03131", outline="")
        kleur = KLEUREN.get(SLANGKLEUR, KLEUREN["groen"])
        for nummer, (x, y) in enumerate(spel.slang):
            doek.create_rectangle(x * vakje + 1, y * vakje + 1, x * vakje + vakje - 1, y * vakje + vakje - 1,
                                  fill=kleur if nummer else "#1b1b1b", outline="")
        tekst.config(text=spel.bericht or "Score: " + str(spel.score))

    def tik():
        if not toestand["pauze"] and not spel.klaar:
            try:
                spel.stap()
            except Exception:
                spel.klaar = True
                spel.bericht = "Er zit een fout in je regels. Kijk in het Shell-venster."
                traceback.print_exc()
            teken()
        venster.after(int(1000 / spel.snelheid), tik)

    def toets(gebeurtenis):
        naam = gebeurtenis.keysym
        if naam in TOETSEN:
            spel.druk(TOETSEN[naam])
        elif naam == "space":
            toestand["pauze"] = not toestand["pauze"]
        elif naam in ("r", "R"):
            spel.opnieuw()
            teken()

    venster.bind("<Key>", toets)
    teken()
    tik()
    venster.mainloop()


if __name__ == "__main__":
    start_venster()
`;

/** Maakt één .py-bestand van de regels van het kind plus de spelmotor, om in Thonny te draaien. */
export function thonnySnake(userCode) {
  const header = '# CodeKrokodil Snake voor Thonny. Open dit bestand in Thonny en druk op de groene knop (Run).\n# Pas hieronder gerust de regels aan en probeer opnieuw.\n\n';
  return header + userCode.replace(/\s+$/, '') + '\n' + ENGINE;
}
