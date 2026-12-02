const KLEUREN = { groen: '#2f9e44', blauw: '#1c7ed6', roze: '#e64980', oranje: '#f76707', paars: '#7048e8' };
const KEYS = {
  ArrowLeft: 'links', ArrowRight: 'rechts', ArrowUp: 'omhoog', ArrowDown: 'omlaag',
  a: 'links', d: 'rechts', w: 'omhoog', s: 'omlaag',
  A: 'links', D: 'rechts', W: 'omhoog', S: 'omlaag',
};
const RICHTINGEN = ['links', 'rechts', 'omhoog', 'omlaag'];
const REQUIRED = ['nieuwe_richting', 'volgende_kop', 'is_botsing', 'groei_per_appel', 'punten_voor_appel', 'tempo'];
const CELL = 32;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.trunc(Number(v)) || lo));

/** Snake-motor. De spelregels komen uit de Python-code van het kind (via de PythonRunner). */
export class SnakeGame {
  constructor(canvas, runner, { onChange = () => {}, onApple = () => {} } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.runner = runner;
    this.onChange = onChange;
    this.onApple = onApple;
    this.state = 'leeg';
    this.timer = null;
    this.queue = [];
    this.loaded = false;
    this.cfg = { breedte: 12, hoogte: 12, kleur: 'groen', snelheid: 6, start: 3 };
    this.message = '';
    this.draw();
  }

  /** Laadt de Python-code. Geeft een foutmelding (tekst) terug of null. */
  async load(code) {
    this.stop('leeg');
    const r = await this.runner.run({
      code,
      inputs: [],
      globals: ['BREEDTE', 'HOOGTE', 'SNELHEID', 'START_LENGTE', 'SLANGKLEUR', ...REQUIRED],
      timeoutMs: 3000,
    });
    if (!r.ok) {
      this.loaded = false;
      return r.friendly || 'Je code kon niet laden.';
    }
    const g = r.globals;
    const missing = REQUIRED.filter((n) => g[n] !== '<functie>');
    if (missing.length) {
      this.loaded = false;
      return `Er ontbreekt een functie: ${missing.join(', ')}. Heb je per ongeluk een regel weggehaald of de naam veranderd?`;
    }
    this.cfg = {
      breedte: clamp(g.BREEDTE ?? 12, 8, 30),
      hoogte: clamp(g.HOOGTE ?? 12, 8, 30),
      snelheid: clamp(g.SNELHEID ?? 6, 2, 20),
      start: clamp(g.START_LENGTE ?? 3, 2, 8),
      kleur: KLEUREN[g.SLANGKLEUR] ? g.SLANGKLEUR : 'groen',
    };
    this.loaded = true;
    this.reset();
    return null;
  }

  reset() {
    const { breedte, hoogte, start } = this.cfg;
    const x = Math.floor(breedte / 2);
    const y = Math.floor(hoogte / 2);
    const lengte = Math.min(start, breedte - 1);
    this.snake = Array.from({ length: lengte }, (_, i) => [x - i, y]);
    this.direction = 'rechts';
    this.queue = [];
    this.score = 0;
    this.eaten = 0;
    this.toGrow = 0;
    this.speed = this.cfg.snelheid;
    this.steps = 0;
    this.message = '';
    this.placeApple();
    this.setState('klaar');
  }

  placeApple() {
    const taken = new Set(this.snake.map(([x, y]) => `${x},${y}`));
    const free = [];
    for (let x = 0; x < this.cfg.breedte; x++) for (let y = 0; y < this.cfg.hoogte; y++) if (!taken.has(`${x},${y}`)) free.push([x, y]);
    if (!free.length) {
      this.apple = null;
      this.finish('Gewonnen! Het hele veld is vol. 🎉');
      return;
    }
    this.apple = free[Math.floor(Math.random() * free.length)];
  }

  setState(state) {
    this.state = state;
    this.draw();
    this.onChange(this.snapshot());
  }

  snapshot() {
    return { state: this.state, score: this.score, length: this.snake?.length ?? 0, message: this.message, direction: this.direction, speed: this.speed };
  }

  press(direction) {
    if (!RICHTINGEN.includes(direction)) return;
    if (this.state === 'klaar') this.start();
    if (this.queue.length < 3) this.queue.push(direction);
  }

  keydown(event) {
    if (event.key === ' ' || event.key === 'Spacebar') {
      event.preventDefault();
      this.togglePause();
      return;
    }
    const dir = KEYS[event.key];
    if (!dir) return;
    event.preventDefault();
    this.press(dir);
  }

  start() {
    if (!this.loaded) return;
    if (this.state === 'afgelopen') this.reset();
    if (this.state === 'bezig') return;
    this.setState('bezig');
    this.schedule();
  }

  togglePause() {
    if (this.state === 'bezig') {
      clearTimeout(this.timer);
      this.setState('pauze');
    } else if (this.state === 'pauze') {
      this.setState('bezig');
      this.schedule();
    } else if (this.state === 'klaar') this.start();
  }

  stop(state = 'leeg') {
    clearTimeout(this.timer);
    this.timer = null;
    this.generation = (this.generation ?? 0) + 1;
    if (state === 'leeg') this.loaded = false;
    this.state = state;
    if (state === 'leeg') {
      this.snake = [];
      this.apple = null;
      this.score = 0;
      this.message = '';
    }
    this.draw();
    this.onChange(this.snapshot());
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.tick(), 1000 / this.speed);
  }

  finish(message) {
    this.message = message;
    clearTimeout(this.timer);
    this.setState('afgelopen');
  }

  fail(why) {
    this.message = why;
    clearTimeout(this.timer);
    this.setState('fout');
  }

  async call(fn, args) {
    const r = await this.runner.call(fn, args);
    if (!r.ok) {
      const where = r.error?.line ? ` (regel ${r.error.line})` : '';
      if (r.timedOut) throw new Error(`De functie ${fn} bleef hangen (een lus die nooit stopt?). Het spel is gestopt.`);
      throw new Error(`Er zit een fout in ${fn}${where}: ${r.error?.message || r.error?.name || 'onbekend'}`);
    }
    return r.value;
  }

  async tick() {
    if (this.state !== 'bezig') return;
    const gen = this.generation;
    try {
      const key = this.queue.shift() ?? '';
      const dir = await this.call('nieuwe_richting', [this.direction, key]);
      if (!RICHTINGEN.includes(dir)) throw new Error('nieuwe_richting moet "links", "rechts", "omhoog" of "omlaag" teruggeven.');
      this.direction = dir;
      const { breedte, hoogte } = this.cfg;
      const head = await this.call('volgende_kop', [this.snake[0], dir, breedte, hoogte]);
      if (!Array.isArray(head) || head.length !== 2 || !head.every(Number.isFinite)) {
        throw new Error('volgende_kop moet een vakje [x, y] teruggeven, bijvoorbeeld return [x, y].');
      }
      const nextHead = [Math.trunc(head[0]), Math.trunc(head[1])];
      const body = this.toGrow > 0 ? this.snake : this.snake.slice(0, -1);
      if (gen !== this.generation) return;
      if (nextHead[0] < 0 || nextHead[0] >= breedte || nextHead[1] < 0 || nextHead[1] >= hoogte) {
        return this.finish(`Au! De slang botste tegen de rand. Score: ${this.score}. Tip: laat hem doorlopen met % in volgende_kop.`);
      }
      const crash = await this.call('is_botsing', [nextHead, body, breedte, hoogte]);
      if (gen !== this.generation) return;
      if (crash === true) return this.finish(`Au! Botsing. Je score: ${this.score}`);
      this.snake.unshift(nextHead);
      this.steps += 1;
      if (this.apple && nextHead[0] === this.apple[0] && nextHead[1] === this.apple[1]) {
        this.eaten += 1;
        const points = await this.call('punten_voor_appel', [this.eaten]);
        const grow = await this.call('groei_per_appel', []);
        this.score += Number.isFinite(points) ? Math.trunc(points) : 0;
        this.toGrow += Number.isFinite(grow) ? Math.max(0, Math.min(10, Math.trunc(grow))) : 0;
        const tempo = await this.call('tempo', [this.score]);
        this.speed = clamp(tempo, 2, 20);
        this.onApple(this.eaten);
        this.placeApple();
      }
      if (this.toGrow > 0) this.toGrow -= 1;
      else this.snake.pop();
      if (gen !== this.generation) return;
      if (this.state === 'bezig') {
        this.draw();
        this.onChange(this.snapshot());
        this.schedule();
      }
    } catch (err) {
      if (gen === this.generation) this.fail(err.message);
    }
  }

  draw() {
    const { breedte, hoogte } = this.cfg;
    const c = this.canvas;
    c.width = breedte * CELL;
    c.height = hoogte * CELL;
    const g = this.ctx;
    for (let x = 0; x < breedte; x++) {
      for (let y = 0; y < hoogte; y++) {
        g.fillStyle = (x + y) % 2 ? '#d8f3dc' : '#e9f8ec';
        g.fillRect(x * CELL, y * CELL, CELL, CELL);
      }
    }
    if (this.apple) {
      const [ax, ay] = this.apple;
      g.fillStyle = '#e03131';
      g.beginPath();
      g.arc(ax * CELL + CELL / 2, ay * CELL + CELL / 2 + 1, CELL * 0.36, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#2b8a3e';
      g.fillRect(ax * CELL + CELL / 2 - 1, ay * CELL + 3, 3, 8);
    }
    const color = KLEUREN[this.cfg.kleur];
    (this.snake ?? []).forEach(([x, y], i) => {
      g.fillStyle = i === 0 ? '#1b4332' : color;
      g.beginPath();
      g.roundRect(x * CELL + 2, y * CELL + 2, CELL - 4, CELL - 4, 8);
      g.fill();
      if (i === 0) {
        g.fillStyle = '#fff';
        g.beginPath();
        g.arc(x * CELL + 11, y * CELL + 12, 4, 0, Math.PI * 2);
        g.arc(x * CELL + 21, y * CELL + 12, 4, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#111';
        g.beginPath();
        g.arc(x * CELL + 12, y * CELL + 12, 2, 0, Math.PI * 2);
        g.arc(x * CELL + 22, y * CELL + 12, 2, 0, Math.PI * 2);
        g.fill();
      }
    });
    if (this.state === 'afgelopen' || this.state === 'fout') {
      g.fillStyle = 'rgba(20,40,30,0.55)';
      g.fillRect(0, 0, c.width, c.height);
    }
    c.dataset.state = this.state;
    c.dataset.score = String(this.score ?? 0);
    c.dataset.length = String(this.snake?.length ?? 0);
    c.dataset.direction = this.direction ?? '';
    c.dataset.head = this.snake?.length ? this.snake[0].join(',') : '';
    c.dataset.apple = this.apple ? this.apple.join(',') : '';
    c.dataset.cols = String(breedte);
    c.dataset.rows = String(hoogte);
    c.dataset.steps = String(this.steps ?? 0);
  }
}
