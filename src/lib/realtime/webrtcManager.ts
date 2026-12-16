import { pulsoApi, type PatientWatchState, type TokenGetter } from '../api/pulsoApi';
import { PULSO_RTC_CONFIG, type LiveRoomHandle } from './liveVitalsRoom';

interface PatientPeerEntry {
  pc: RTCPeerConnection;
  appliedAnswer: boolean;
  appliedIceCount: number;
  pendingIce: RTCIceCandidateInit[];
  iceFlushTimer: number | null;
}

export class PatientWebRtcBroadcaster {
  private peers = new Map<string, PatientPeerEntry>();
  private disposed = false;
  private readonly sessionId: string;
  private readonly stream: MediaStream;
  private readonly getToken: TokenGetter;
  private readonly room: LiveRoomHandle | null;

  constructor(opts: {
    sessionId: string;
    stream: MediaStream;
    getToken: TokenGetter;
    room: LiveRoomHandle | null;
  }) {
    this.sessionId = opts.sessionId;
    this.stream = opts.stream;
    this.getToken = opts.getToken;
    this.room = opts.room;
  }

  public async syncWatches(watches: PatientWatchState[]): Promise<void> {
    if (this.disposed) return;

    const activeIds = new Set<string>();
    for (const w of watches) {
      if (w.status === 'closed') continue;
      activeIds.add(w.watch_id);
      if (!this.peers.has(w.watch_id)) {
        await this.startPeer(w);
      } else {
        await this.applyRemoteState(w);
      }
    }

    for (const [watchId, entry] of this.peers.entries()) {
      if (!activeIds.has(watchId)) {
        this.cleanupPeer(watchId, entry);
      }
    }
  }

  public async refreshSignal(watchId: string): Promise<void> {
    if (this.disposed || !this.peers.has(watchId)) return;
    try {
      const watch = await pulsoApi.getPatientWebRtcSignal(this.getToken, watchId);
      if (watch.status === 'closed') {
        const entry = this.peers.get(watchId);
        if (entry) this.cleanupPeer(watchId, entry);
        return;
      }
      await this.applyRemoteState(watch);
    } catch {
      // ignore transient poll errors
    }
  }

  private async startPeer(watch: PatientWatchState): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined' || this.disposed) return;

    const pc = new RTCPeerConnection(PULSO_RTC_CONFIG);
    const entry: PatientPeerEntry = {
      pc,
      appliedAnswer: false,
      appliedIceCount: 0,
      pendingIce: [],
      iceFlushTimer: null,
    };
    this.peers.set(watch.watch_id, entry);

    for (const track of this.stream.getVideoTracks()) {
      pc.addTrack(track, this.stream);
    }

    pc.onicecandidate = (ev) => {
      if (!ev.candidate || this.disposed) return;
      entry.pendingIce.push(ev.candidate.toJSON());
      if (entry.iceFlushTimer === null) {
        entry.iceFlushTimer = window.setTimeout(() => {
          entry.iceFlushTimer = null;
          void this.flushIce(watch.watch_id, entry);
        }, 120);
      }
    };

    try {
      const offer = await pc.createOffer();
      if (this.disposed) return;
      await pc.setLocalDescription(offer);
      await pulsoApi.postPatientWebRtcSignal(this.getToken, {
        watch_id: watch.watch_id,
        offer_sdp: offer,
      });
      await this.room?.notify({
        type: 'webrtc-signal',
        session_id: this.sessionId,
        watch_id: watch.watch_id,
      });
      await this.applyRemoteState(watch);
    } catch {
      this.cleanupPeer(watch.watch_id, entry);
    }
  }

  private async flushIce(watchId: string, entry: PatientPeerEntry): Promise<void> {
    if (this.disposed || entry.pendingIce.length === 0) return;
    const batch = entry.pendingIce.splice(0, entry.pendingIce.length);
    try {
      await pulsoApi.postPatientWebRtcSignal(this.getToken, {
        watch_id: watchId,
        ice_candidates: batch,
      });
      await this.room?.notify({
        type: 'webrtc-signal',
        session_id: this.sessionId,
        watch_id: watchId,
      });
    } catch {
      // ignore closed watch errors
    }
  }

  private async applyRemoteState(watch: PatientWatchState): Promise<void> {
    const entry = this.peers.get(watch.watch_id);
    if (!entry || this.disposed) return;

    if (watch.answer_sdp && !entry.appliedAnswer && entry.pc.signalingState !== 'closed') {
      try {
        await entry.pc.setRemoteDescription(new RTCSessionDescription(watch.answer_sdp));
        entry.appliedAnswer = true;
      } catch {
        // ignore if already applied or closing
      }
    }

    if (
      Array.isArray(watch.admin_ice) &&
      entry.pc.remoteDescription &&
      entry.pc.signalingState !== 'closed'
    ) {
      while (entry.appliedIceCount < watch.admin_ice.length) {
        const cand = watch.admin_ice[entry.appliedIceCount];
        entry.appliedIceCount += 1;
        if (cand) {
          await entry.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
      }
    }
  }

  private cleanupPeer(watchId: string, entry: PatientPeerEntry): void {
    if (entry.iceFlushTimer !== null) {
      window.clearTimeout(entry.iceFlushTimer);
      entry.iceFlushTimer = null;
    }
    try {
      entry.pc.close();
    } catch {
      // ignore close errors
    }
    this.peers.delete(watchId);
  }

  public stopAll(): void {
    this.disposed = true;
    for (const [watchId, entry] of this.peers.entries()) {
      this.cleanupPeer(watchId, entry);
    }
    this.peers.clear();
  }
}

export class AdminWebRtcViewer {
  private pc: RTCPeerConnection | null = null;
  private watchId: string | null = null;
  private disposed = false;
  private appliedOffer = false;
  private appliedIceCount = 0;
  private pendingIce: RTCIceCandidateInit[] = [];
  private iceFlushTimer: number | null = null;
  private pollTimer: number | null = null;

  private readonly sessionId: string;
  private readonly getToken: TokenGetter;
  private readonly room: LiveRoomHandle | null;
  private readonly onStream: (stream: MediaStream) => void;
  private readonly onStatus: (status: 'connecting' | 'connected' | 'ended') => void;

  constructor(opts: {
    sessionId: string;
    getToken: TokenGetter;
    room: LiveRoomHandle | null;
    onStream: (stream: MediaStream) => void;
    onStatus: (status: 'connecting' | 'connected' | 'ended') => void;
  }) {
    this.sessionId = opts.sessionId;
    this.getToken = opts.getToken;
    this.room = opts.room;
    this.onStream = opts.onStream;
    this.onStatus = opts.onStatus;
  }

  public async start(): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined' || this.disposed) return;
    this.onStatus('connecting');

    try {
      const watch = await pulsoApi.requestAdminWatch(this.getToken, this.sessionId);
      if (this.disposed) return;
      this.watchId = watch.watch_id;

      this.pc = new RTCPeerConnection(PULSO_RTC_CONFIG);
      this.pc.ontrack = (ev) => {
        if (this.disposed) return;
        const stream = ev.streams[0] ?? new MediaStream([ev.track]);
        this.onStream(stream);
        this.onStatus('connected');
      };
      this.pc.onconnectionstatechange = () => {
        if (this.disposed || !this.pc) return;
        if (this.pc.connectionState === 'connected') {
          this.onStatus('connected');
        } else if (
          this.pc.connectionState === 'failed' ||
          this.pc.connectionState === 'closed'
        ) {
          this.onStatus('ended');
        }
      };
      this.pc.onicecandidate = (ev) => {
        if (!ev.candidate || this.disposed || !this.watchId) return;
        this.pendingIce.push(ev.candidate.toJSON());
        if (this.iceFlushTimer === null) {
          this.iceFlushTimer = window.setTimeout(() => {
            this.iceFlushTimer = null;
            void this.flushIce();
          }, 120);
        }
      };

      // Ping live-vitals-room so patient checks /live/heartbeat immediately
      await this.room?.notify({
        type: 'watch-ping',
        session_id: this.sessionId,
        watch_id: watch.watch_id,
      });

      this.pollTimer = window.setInterval(() => {
        if (!this.disposed) {
          void this.pullSignal();
        }
      }, 1500);

      await this.pullSignal();
    } catch {
      if (!this.disposed) this.onStatus('ended');
    }
  }

  public getWatchId(): string | null {
    return this.watchId;
  }

  public async pullSignal(): Promise<void> {
    if (this.disposed || !this.watchId || !this.pc) return;
    try {
      const watch = await pulsoApi.getAdminWebRtcSignal(this.getToken, this.watchId);
      if (this.disposed || !this.pc) return;
      if (watch.status === 'closed') {
        this.onStatus('ended');
        return;
      }

      if (watch.offer_sdp && !this.appliedOffer && this.pc.signalingState !== 'closed') {
        await this.pc.setRemoteDescription(new RTCSessionDescription(watch.offer_sdp));
        this.appliedOffer = true;
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        await pulsoApi.postAdminWebRtcSignal(this.getToken, {
          watch_id: this.watchId,
          answer_sdp: answer,
        });
        await this.room?.notify({
          type: 'webrtc-signal',
          session_id: this.sessionId,
          watch_id: this.watchId,
        });
      }

      if (
        Array.isArray(watch.patient_ice) &&
        this.pc.remoteDescription &&
        this.pc.signalingState !== 'closed'
      ) {
        while (this.appliedIceCount < watch.patient_ice.length) {
          const cand = watch.patient_ice[this.appliedIceCount];
          this.appliedIceCount += 1;
          if (cand) {
            await this.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          }
        }
      }
    } catch {
      // ignore transient signaling errors
    }
  }

  private async flushIce(): Promise<void> {
    if (this.disposed || !this.watchId || this.pendingIce.length === 0) return;
    const batch = this.pendingIce.splice(0, this.pendingIce.length);
    try {
      await pulsoApi.postAdminWebRtcSignal(this.getToken, {
        watch_id: this.watchId,
        ice_candidates: batch,
      });
      await this.room?.notify({
        type: 'webrtc-signal',
        session_id: this.sessionId,
        watch_id: this.watchId,
      });
    } catch {
      // ignore
    }
  }

  public stop(): void {
    this.disposed = true;
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.iceFlushTimer !== null) {
      window.clearTimeout(this.iceFlushTimer);
      this.iceFlushTimer = null;
    }
    const closingWatchId = this.watchId;
    this.watchId = null;
    if (closingWatchId) {
      void pulsoApi
        .postAdminWebRtcSignal(this.getToken, {
          watch_id: closingWatchId,
          close: true,
        })
        .catch(() => {});
    }
    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
  }
}
