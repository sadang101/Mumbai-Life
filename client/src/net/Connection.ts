import type { ClientMsg, ClockState, ServerMsg } from '@ml/shared';

type Handler<T extends ServerMsg['t']> = (msg: Extract<ServerMsg, { t: T }>) => void;

/** WebSocket connection to the game server plus the client's view of the world clock. */
export class Connection {
  private ws!: WebSocket;
  private handlers = new Map<string, Set<(m: any) => void>>();
  private clock: ClockState = { gameMinutes: 0, running: false, rate: 0 };
  private clockAt = performance.now();
  latencyMs = 0;
  onClose?: (reason: string) => void;

  static url() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    return `${proto}://${location.host}/ws`;
  }

  /** Opens the socket and authenticates. Resolves with the welcome message. */
  connect(name: string, passcode: string) {
    return new Promise<Extract<ServerMsg, { t: 'welcome' }>>((resolve, reject) => {
      this.ws = new WebSocket(Connection.url());
      let welcomed = false;
      this.ws.onopen = () => this.send({ t: 'auth', name, passcode });
      this.ws.onerror = () => !welcomed && reject(new Error('Cannot reach the game server.'));
      this.ws.onclose = () => {
        if (!welcomed) reject(new Error('Connection closed.'));
        else this.onClose?.('Disconnected from server.');
      };
      this.ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data) as ServerMsg;
        if (msg.t === 'clock' || msg.t === 'welcome') this.setClock(msg.clock);
        if (!welcomed) {
          if (msg.t === 'welcome') {
            welcomed = true;
            resolve(msg);
          } else if (msg.t === 'error') {
            reject(new Error(msg.message));
            this.ws.close();
          }
          return;
        }
        if (msg.t === 'error' && msg.code === 'kicked') this.onClose?.(msg.message);
        if (msg.t === 'pong') this.latencyMs = performance.now() - msg.c;
        this.handlers.get(msg.t)?.forEach((h) => h(msg));
      };
    });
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
