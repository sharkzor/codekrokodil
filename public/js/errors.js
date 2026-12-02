/** Vertaalt Python-/Skulpt-fouten naar korte, vriendelijke Nederlandse uitleg met een concrete tip. */
export function friendlyError(result) {
  if (result.timedOut) {
    return 'Je programma bleef te lang doorgaan, dus ik heb het gestopt. Zit er een lus in die nooit stopt? Bij een while-lus moet er iets veranderen waardoor hij ooit klaar is.';
  }
  if (result.outputLimit) {
    return 'Je programma printte veel te veel tekst, dus ik heb het gestopt. Meestal is dat een lus die niet stopt.';
  }
  if (result.crashed) return 'Het programma is vastgelopen. Probeer het opnieuw of maak je code kleiner.';
  const e = result.error;
  if (!e) return 'Er ging iets mis.';
  const where = e.line ? ` (regel ${e.line})` : '';
  const msg = e.message || '';
  switch (e.name) {
    case 'EOFError':
      return 'Het programma vroeg om meer invoer dan er was.';
    case 'ParseError':
    case 'SyntaxError':
    case 'TokenError':
      return `Python snapt je code niet${where}. Kijk of er een dubbele punt (:) mist na if/for/while/def, of dat een haakje ( ) of aanhalingsteken " " niet gesloten is.`;
    case 'IndentationError':
      return `De inspringing klopt niet${where}. Regels in een if, for, while of def beginnen met 4 spaties (Tab doet dat voor je). Regels die bij elkaar horen staan even ver naar rechts.`;
    case 'NameError': {
      const m = /name '([^']+)'/.exec(msg);
      const word = m ? `'${m[1]}'` : 'dit woord';
      return `Python kent ${word} niet${where}. Heb je het precies zo getypt als eerder (hoofdletters tellen mee)? Tekst moet tussen aanhalingstekens "zo" staan en een variabele moet eerst een waarde krijgen.`;
    }
    case 'TypeError':
      if (/concatenate|unsupported operand|cannot/.test(msg)) {
        return `Je mengt tekst en getallen${where}. Zet een komma tussen de stukjes in print (print("Ik ben", leeftijd)) of maak er tekst van met str(getal).`;
      }
      return `Dit past niet bij elkaar${where}: ${msg}`;
    case 'ValueError':
      return `Dit kan Python niet omzetten naar een getal${where}. Typ bij een getalvraag alleen cijfers, zoals 12.`;
    case 'ZeroDivisionError':
      return `Delen door nul kan niet${where}.`;
    case 'IndexError':
      return `Je vraagt een plek in de lijst die niet bestaat${where}. Tellen begint bij 0.`;
    case 'AttributeError':
      return `Dit bestaat niet voor dit soort ding${where}: ${msg}`;
    case 'ImportError':
    case 'ModuleNotFoundError':
      return `Deze module is hier niet beschikbaar${where}. In deze app kun je random, math en time gebruiken.`;
    default:
      return `${e.name}${where}: ${msg}`;
  }
}
