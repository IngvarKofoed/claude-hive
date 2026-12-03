// One certificate choice for every device listener (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md,
// The certificate for the Tailscale name). The hive's port and each Try it proxy at a port + 1000 take this as their
// `ListenTls`, and pick by the name the client asks for (SNI): the Mac's Tailscale name, while a good Tailscale pair is
// held, gets Tailscale's certificate; anything else gets the hive's own, as before: an IP address, which sends no name,
// or the name while there's no Tailscale pair. The hive's own pair is the servers' default, swapped with
// `setSecureContext`; Tailscale's never is, so an IP client never gets a certificate that doesn't name it.
import { createSecureContext, type SecureContext } from "node:tls";
import type { ListenTls } from "../net/listener";
import type { TlsPair } from ".";
import type { TailscaleCert } from "./tailscaleCert";

export interface DeviceTlsOptions {
  /** The hive's own certificates: the default for every handshake. */
  own: Pick<ListenTls, "tlsOptions" | "subscribe">;
  /** Tailscale's certificate for the Mac's Tailscale name. */
  tailscale: Pick<TailscaleCert, "pair" | "name">;
  log?: (message: string) => void;
}

export class DeviceTls implements ListenTls {
  private readonly own: DeviceTlsOptions["own"];
  private readonly tailscale: DeviceTlsOptions["tailscale"];
  private readonly log: (message: string) => void;
  /** The context built for the Tailscale pair it was built from: built once per swap, on the first handshake after. */
  private built: { pair: TlsPair; context: SecureContext | null } | null = null;

  constructor(options: DeviceTlsOptions) {
    this.own = options.own;
    this.tailscale = options.tailscale;
    this.log = options.log ?? (() => {});
  }

  /** The hive's own pair, the default. */
  tlsOptions(): TlsPair | null {
    return this.own.tlsOptions();
  }

  /** The hive's own swaps only: a Tailscale swap must never become the default, which IP clients get. */
  subscribe(listener: (pair: TlsPair) => void): () => void {
    return this.own.subscribe(listener);
  }

  /** Tailscale's context for its name, while a good pair is held; undefined (the hive's own) for anything else. */
  contextFor(servername: string): SecureContext | undefined {
    const name = this.tailscale.name();
    const pair = this.tailscale.pair();
    if (!name || !pair || servername.replace(/\.$/, "").toLowerCase() !== name) return undefined;
    if (this.built?.pair !== pair) {
      let context: SecureContext | null = null;
      try {
        context = createSecureContext({ key: pair.key, cert: pair.cert });
      } catch (error) {
        this.log(`Couldn't use Tailscale's certificate for ${name}: ${(error as Error).message}`);
      }
      this.built = { pair, context };
    }
    return this.built.context ?? undefined;
  }
}
