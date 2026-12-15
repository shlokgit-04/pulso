export const DEFAULT_TORCH_LIMIT_SECONDS = 25;

const CHANNEL_NAME = 'pulso-torch-safety';

export class TorchSafetyCoordinator {
  private tabId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : String(Math.random());
  private channel: BroadcastChannel | null = null;
  private onRemoteClaim?: () => void;

  constructor(onRemoteClaim?: () => void) {
    this.onRemoteClaim = onRemoteClaim;
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(CHANNEL_NAME);
      this.channel.onmessage = (ev: MessageEvent<{ type?: string; tabId?: string }>) => {
        if (ev.data?.type === 'claim-torch' && ev.data.tabId !== this.tabId) {
          this.onRemoteClaim?.();
        }
      };
    }
  }

  public claimTorchSession(): void {
    this.channel?.postMessage({ type: 'claim-torch', tabId: this.tabId });
  }

  public releaseTorchSession(): void {
    this.channel?.postMessage({ type: 'release-torch', tabId: this.tabId });
  }

  public dispose(): void {
    this.channel?.close();
    this.channel = null;
  }
}
