import type { ClientMsg, ClockState, ServerMsg } from '@ml/shared';

type Handler<T extends ServerMsg['t']> = (msg: Extract<ServerMsg, { t: T }>) => void;
type Welcome = Extract<ServerMsg, { t: 'welcome' }>;

/** How long to wait between automatic reconnect attempts (seconds), then it stays on the last value. */
const RETRY_AFTER = [1, 2, 3, 5, 8];

/**
 * WebSocket connection to the game server plus the client's view of the world clock.
 *
 * A dropped socket (phone asleep, wifi blip, server restart) reconnects on its own with the passcode
 * the player already typed, kept in memory only. Being signed in on another device does not retry by
 * itself (the two devices would kick each other forever); `rejoin()` takes the session back.
 */
export class Connection {
  private ws: WebSocket | null = null;
  private handlers = new Map<string, Set<(m: any) => void>>();
  private clock: ClockState = { gameMinutes: 0, running: false, rate: 0 };
  private clockAt = performance.now();
  private cred: { name: string; passcode: string } | null = null;
  private retryTimer = 0;
  private attempt = 0;
  private joining = false;
  latencyMs = 0;
  /** True between a drop and the next successful rejoin. */
  offline = false;
  /** The socket dropped. 'lost': retrying automatically; 'kicked': this account signed in elsewhere. */
  onDrop?: (why: 'lost' | 'kicked', message: string) => void;
  /** Back online after a drop. The fresh save has already gone through the normal handlers. */
  onRejoin?: () => void;

  static url() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    return `${proto}://${location.host}/ws`;
  }

  /** Opens the socket and authenticates. Resolves with the welcome message. */
  async connect(name: string, passcode: string) {
    const welcome = await this.open(name, passcode);
    this.cred = { name, passcode };
    return welcome;
  }

  private open(name: string, passcode: string) {
    return new Promise<Welcome>((resolve, reject) => {
      const ws = new WebSocket(Connection.url());
      let welcomed = false;
      let kicked = '';
      ws.onopen = () => ws.send(JSON.stringify({ t: 'auth', name, passcode } satisfies ClientMsg));
      ws.onerror = () => !welcomed && reject(new Error('Cannot reach the game server.'));
      ws.onclose = () => {
        if (!welcomed) return reject(new Error('Connection closed.'));
        if (this.ws !== ws) return; // an older socket that a rejoin already replaced
        this.ws = null;
        this.offline = true;
        this.onDrop?.(kicked ? 'kicked' : 'lost', kicked || 'Connection lost.');
        if (!kicked) this.scheduleRetry();
      };
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data) as ServerMsg;
        if (msg.t === 'clock' || msg.t === 'welcome') this.setClock(msg.clock);
        if (!welcomed) {
          if (msg.t === 'welcome') {
            welcomed = true;
            this.ws = ws;
            resolve(msg);
          } else if (msg.t === 'error') {
            reject(new Error(msg.message));
            ws.close();
          }
          return;
        }
        if (msg.t === 'error' && msg.code === 'kicked') kicked = msg.message;
        if (msg.t === 'pong') this.latencyMs = performance.now() - msg.c;
        this.dispatch(msg);
      };
    });
  }

  private dispatch(msg: ServerMsg) {
    this.handlers.get(msg.t)?.forEach((h) => h(msg));
  }

  private scheduleRetry() {
    clearTimeout(this.retryTimer);
    const wait = RETRY_AFTER[Math.min(this.attempt, RETRY_AFTER.length - 1)];
    this.attempt++;
    this.retryTimer = window.setTimeout(() => void this.rejoin(), wait * 1000);
  }

  /**
   * Signs in again with the remembered passcode. Automatic after a lost connection; the "Play here"
   * button calls it after a kick. The server's fresh copy of the save, the couple's shared state and
   * who is online go through the same handlers as live updates, so every system resyncs the usual way.
   */
  async rejoin(): Promise<boolean> {
    if (!this.cred || this.joining || !this.offline) return false;
    this.joining = true;
    clearTimeout(this.retryTimer);
    try {
      const w = await this.open(this.cred.name, this.cred.passcode);
      this.offline = false;
      this.attempt = 0;
      this.dispatch({ t: 'me', save: w.save });
      this.dispatch({ t: 'shared', shared: w.shared });
      if (w.partnerSave) this.dispatch({ t: 'partner', view: w.partnerSave });
      for (const p of w.players) this.dispatch({ t: 'presence', player: p });
      this.onRejoin?.();
      return true;
    } catch {
      this.scheduleRetry();
      return false;
    } finally {
      this.joining = false;
    }
  }

  on<T extends ServerMsg['t']>(t: T, h: Handler<T>) {
    let set = this.handlers.get(t);
    if (!set) this.handlers.set(t, (set = new Set()));
    set.add(h);
  }

  send(msg: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private setClock(c: ClockState) {
    this.clock = c;
    this.clockAt = performance.now();
  }

  /** Current game minutes, extrapolated from the last server update. */
  gameMinutes() {
    const { gameMinutes, running, rate } = this.clock;
    return running ? gameMinutes + ((performance.now() - this.clockAt) / 1000) * rate : gameMinutes;
  }

  get clockRunning() {
    return this.clock.running;
  }
}
