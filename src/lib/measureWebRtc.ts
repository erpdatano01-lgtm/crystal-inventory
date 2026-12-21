/**
 * WebRTC Live Video Stream Helpers for Stone Measurement (iPhone -> Mac).
 *
 * Reuses Crystal's proven Cloudflare R2 signaling endpoint (`/api/packing/signal`)
 * so an iPhone on Vercel HTTPS can stream live 30fps HD video directly P2P to
 * a Mac on either `localhost:3000` or `vercel.app` using the shared room channel.
 */

export const DEFAULT_MEASURE_ROOM = 'MEASURE-LIVE';
export const DEFAULT_PACKING_ROOM = 'PACKING-LIVE';

export const MEASURE_RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export type StreamLinkStatus = 'idle' | 'connecting' | 'waiting' | 'connected' | 'error';

export interface WebRtcQualityStats {
  bitrateKbps: number;
  width: number;
  height: number;
  fps: number;
  codec?: string;
  limitation?: string;
}

export interface SignalRoomPayload {
  roomId: string;
  offer: { type: RTCSdpType; sdp: string; sentAt?: number } | null;
  answer: { type: RTCSdpType; sdp: string; sentAt?: number } | null;
  hostCandidates: RTCIceCandidateInit[];
  cameraCandidates: RTCIceCandidateInit[];
}

export async function waitForIceGathering(
  pc: RTCPeerConnection,
  timeoutMs = 1500
): Promise<void> {
  if (pc.iceGatheringState === 'complete') return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onState);
      resolve();
    }, timeoutMs);
    const onState = () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onState);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onState);
  });
}

export async function postSignal(body: Record<string, unknown>): Promise<boolean> {
  try {
    const res = await fetch('/api/packing/signal', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchSignalRoom(roomId: string): Promise<SignalRoomPayload | null> {
  try {
    const res = await fetch(
      `/api/packing/signal?room=${encodeURIComponent(roomId)}&t=${Date.now()}`,
      { cache: 'no-store' }
    );
    if (!res.ok) return null;
    return (await res.json()) as SignalRoomPayload;
  } catch {
    return null;
  }
}

/**
 * Set standard RFC 4566 `b=AS:` video bandwidth in SDP without mutating codec `a=fmtp:` lines
 * (mutating `a=fmtp:` on iOS Safari can break H.264/RTX negotiation and cause fallback to low bitrate).
 */
function boostVideoSdpBitrate(sdp: string, maxKbps = 8000): string {
  const lines = sdp.split('\r\n');
  const out: string[] = [];
  let inVideo = false;
  let addedBandwidth = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('m=')) {
      inVideo = line.startsWith('m=video');
      addedBandwidth = false;
      out.push(line);
      continue;
    }
    if (inVideo && line.startsWith('b=AS:')) {
      out.push(`b=AS:${maxKbps}`);
      out.push(`b=TIAS:${maxKbps * 1000}`);
      addedBandwidth = true;
      continue;
    }
    if (inVideo && line.startsWith('c=') && !addedBandwidth) {
      out.push(line);
      out.push(`b=AS:${maxKbps}`);
      out.push(`b=TIAS:${maxKbps * 1000}`);
      addedBandwidth = true;
      continue;
    }
    out.push(line);
  }
  return out.join('\r\n');
}

/**
 * Starts a WebRTC Sender (iPhone) that broadcasts `stream` into `roomId`.
 * Returns a cleanup `stop()` function.
 */
export function startLiveVideoSender(
  stream: MediaStream,
  roomId: string,
  onStatus: (status: StreamLinkStatus, message?: string) => void,
  options?: { includeAudio?: boolean; onStats?: (stats: WebRtcQualityStats) => void }
): () => void {
  let stopped = false;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let statsTimer: ReturnType<typeof setInterval> | null = null;
  let pc: RTCPeerConnection | null = null;
  const appliedHostCandidates = new Set<string>();
  let remoteAnswerApplied = false;

  const stop = () => {
    stopped = true;
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (statsTimer) {
      clearInterval(statsTimer);
      statsTimer = null;
    }
    if (pc) {
      try {
        pc.close();
      } catch {
        // ignore
      }
      pc = null;
    }
    onStatus('idle');
  };

  (async () => {
    try {
      onStatus('connecting', 'กำลังสร้างช่องส่งสัญญาณ...');
      pc = new RTCPeerConnection(MEASURE_RTC_CONFIG);

      const tracks = options?.includeAudio
        ? stream.getTracks()
        : stream.getVideoTracks();
      const videoSenders: RTCRtpSender[] = [];
      tracks.forEach((track) => {
        if (track.kind === 'video' && 'contentHint' in track) {
          try {
            // 'detail' keeps barcodes, text & crystal facets razor sharp with zero blockiness
            track.contentHint = 'detail';
          } catch {
            // ignore
          }
        }
        const sender = pc?.addTrack(track, stream);
        if (sender && track.kind === 'video') {
          videoSenders.push(sender);
        }
      });

      // Prefer hardware-accelerated H.264 across iPhone, Android, Windows & Mac so CPU doesn't throttle resolution
      try {
        const caps =
          typeof RTCRtpSender !== 'undefined' ? RTCRtpSender.getCapabilities?.('video') : null;
        if (caps?.codecs?.length) {
          const rankCodec = (mime: string): number => {
            const m = mime.toLowerCase();
            if (m === 'video/h264') return 0;
            if (m === 'video/vp9') return 1;
            if (m === 'video/vp8') return 2;
            if (m === 'video/rtx') return 3;
            return 4;
          };
          const sorted = [...caps.codecs].sort(
            (a, b) => rankCodec(a.mimeType) - rankCodec(b.mimeType)
          );
          pc.getTransceivers().forEach((tr) => {
            if (tr.sender && videoSenders.includes(tr.sender) && typeof tr.setCodecPreferences === 'function') {
              tr.setCodecPreferences(sorted);
            }
          });
        }
      } catch {
        // Fallback to browser default codec negotiation if setCodecPreferences is unsupported
      }

      const boostVideoQuality = async () => {
        for (const sender of videoSenders) {
          // 1. Apply maxBitrate & scaleResolutionDownBy=1 first (Safari throws if combined with unsupported fields)
          try {
            const params = sender.getParameters();
            if (!params.encodings || params.encodings.length === 0) {
              params.encodings = [{}];
            }
            params.encodings[0].maxBitrate = 8_000_000;
            params.encodings[0].scaleResolutionDownBy = 1;
            await sender.setParameters(params);
          } catch {
            // ignore
          }
          // 2. Apply minBitrate separately (Chrome/Android/Edge use it to start sharp immediately; Safari ignores/rejects)
          try {
            const paramsMin = sender.getParameters();
            if (paramsMin.encodings?.[0]) {
              (paramsMin.encodings[0] as RTCRtpEncodingParameters & { minBitrate?: number }).minBitrate = 1_500_000;
              await sender.setParameters(paramsMin);
            }
          } catch {
            // ignore
          }
          // 3. Apply degradationPreference separately so Safari never aborts maxBitrate!
          try {
            const params2 = sender.getParameters();
            params2.degradationPreference = 'maintain-resolution';
            await sender.setParameters(params2);
          } catch {
            // Safari/older browsers may not support degradationPreference
          }
        }
      };
      void boostVideoQuality();

      // Periodic stats polling so UI shows real Mbps, resolution, and any bandwidth/CPU limitation
      if (options?.onStats) {
        let prevBytes = 0;
        let prevTs = 0;
        statsTimer = setInterval(async () => {
          if (stopped || !pc || pc.connectionState !== 'connected') return;
          try {
            const report = await pc.getStats();
            report.forEach((stat) => {
              if (stat.type === 'outbound-rtp' && stat.kind === 'video') {
                const bytes = Number(stat.bytesSent) || 0;
                const ts = Number(stat.timestamp) || Date.now();
                let kbps = 0;
                if (prevTs > 0 && ts > prevTs && bytes >= prevBytes) {
                  kbps = Math.round(((bytes - prevBytes) * 8) / (ts - prevTs));
                }
                prevBytes = bytes;
                prevTs = ts;
                options.onStats?.({
                  bitrateKbps: kbps,
                  width: Number(stat.frameWidth) || 0,
                  height: Number(stat.frameHeight) || 0,
                  fps: Math.round(Number(stat.framesPerSecond) || 0),
                  limitation: stat.qualityLimitationReason || undefined,
                });
              }
            });
          } catch {
            // ignore
          }
        }, 2000);
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate && !stopped) {
          void postSignal({
            roomId,
            action: 'candidate',
            role: 'camera',
            candidate: ev.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (!pc || stopped) return;
        const st = pc.connectionState;
        if (st === 'connected') {
          void boostVideoQuality();
          onStatus('connected', 'กำลังส่งวิดีโอสดเข้า Mac');
        } else if (st === 'failed' || st === 'disconnected') {
          onStatus('waiting', 'รอ Mac เชื่อมต่อใหม่...');
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitForIceGathering(pc, 1500);
      if (stopped || !pc) return;

      const finalOffer = pc.localDescription || offer;
      const boostedOfferSdp = boostVideoSdpBitrate(finalOffer.sdp || '');
      const sentAt = Date.now();
      const ok = await postSignal({
        roomId,
        action: 'offer',
        offer: { type: finalOffer.type, sdp: boostedOfferSdp, sentAt },
      });

      if (!ok) {
        onStatus('error', 'ไม่สามารถส่งสัญญาณขึ้นเซิร์ฟเวอร์ได้');
        return;
      }

      onStatus('waiting', 'รอ Mac กดปุ่ม "รับสัญญาณกล้องสด"...');

      pollTimer = setInterval(async () => {
        if (stopped || !pc || pc.signalingState === 'closed') return;
        const room = await fetchSignalRoom(roomId);
        if (!room || stopped || !pc) return;

        // Apply host answer once it arrives (ensure it answers our offer)
        if (room.answer && !remoteAnswerApplied) {
          const answerSentAt = room.answer.sentAt || 0;
          if (answerSentAt === 0 || answerSentAt >= sentAt - 5000) {
            remoteAnswerApplied = true;
            try {
              await pc.setRemoteDescription(
                new RTCSessionDescription({ type: room.answer.type, sdp: room.answer.sdp })
              );
            } catch {
              remoteAnswerApplied = false;
            }
          }
        }

        if (remoteAnswerApplied && Array.isArray(room.hostCandidates)) {
          for (const cand of room.hostCandidates) {
            const key = JSON.stringify(cand);
            if (!appliedHostCandidates.has(key)) {
              appliedHostCandidates.add(key);
              try {
                await pc.addIceCandidate(new RTCIceCandidate(cand));
              } catch {
                // ignore
              }
            }
          }
        }
      }, 650);
    } catch (err) {
      if (!stopped) {
        onStatus('error', err instanceof Error ? err.message : 'ส่งสัญญาณล้มเหลว');
      }
    }
  })();

  return stop;
}

/**
 * Starts a WebRTC Receiver (Mac) listening on `roomId`.
 * Automatically accepts incoming offers (even if phone started first, or reconnects!).
 */
export function startLiveVideoReceiver(
  roomId: string,
  callbacks: {
    onStatus: (status: StreamLinkStatus, message?: string) => void;
    onStream: (stream: MediaStream) => void;
    onStats?: (stats: WebRtcQualityStats) => void;
  }
): () => void {
  let stopped = false;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let statsTimer: ReturnType<typeof setInterval> | null = null;
  let pc: RTCPeerConnection | null = null;
  let handledOfferKey: string | null = null;
  const appliedCamCandidates = new Set<string>();

  const closePc = () => {
    if (statsTimer) {
      clearInterval(statsTimer);
      statsTimer = null;
    }
    if (pc) {
      try {
        pc.close();
      } catch {
        // ignore
      }
      pc = null;
    }
    appliedCamCandidates.clear();
  };

  const stop = () => {
    stopped = true;
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    closePc();
    callbacks.onStatus('idle');
  };

  const acceptOffer = async (offer: { type: RTCSdpType; sdp: string; sentAt?: number }) => {
    closePc();
    if (stopped) return;

    callbacks.onStatus('connecting', 'พบสัญญาณจากมือถือ กำลังเชื่อมต่อวิดีโอสด...');
    pc = new RTCPeerConnection(MEASURE_RTC_CONFIG);

    pc.ontrack = (ev) => {
      if (stopped) return;
      const incoming = ev.streams[0] || new MediaStream([ev.track]);
      callbacks.onStream(incoming);
      callbacks.onStatus('connected', 'รับภาพสดจากกล้องมือถือแล้ว');
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate && !stopped) {
        void postSignal({
          roomId,
          action: 'candidate',
          role: 'host',
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (!pc || stopped) return;
      const st = pc.connectionState;
      if (st === 'connected') {
        callbacks.onStatus('connected', 'รับภาพสดจากกล้องมือถือแล้ว');
        if (callbacks.onStats && !statsTimer) {
          let prevBytes = 0;
          let prevTs = 0;
          statsTimer = setInterval(async () => {
            if (stopped || !pc || pc.connectionState !== 'connected') return;
            try {
              const report = await pc.getStats();
              report.forEach((stat) => {
                if (stat.type === 'inbound-rtp' && stat.kind === 'video') {
                  const bytes = Number(stat.bytesReceived) || 0;
                  const ts = Number(stat.timestamp) || Date.now();
                  let kbps = 0;
                  if (prevTs > 0 && ts > prevTs && bytes >= prevBytes) {
                    kbps = Math.round(((bytes - prevBytes) * 8) / (ts - prevTs));
                  }
                  prevBytes = bytes;
                  prevTs = ts;
                  callbacks.onStats?.({
                    bitrateKbps: kbps,
                    width: Number(stat.frameWidth) || 0,
                    height: Number(stat.frameHeight) || 0,
                    fps: Math.round(Number(stat.framesPerSecond) || 0),
                  });
                }
              });
            } catch {
              // ignore
            }
          }, 2000);
        }
      } else if (st === 'failed' || st === 'disconnected') {
        callbacks.onStatus('waiting', 'สัญญาณมือถือหลุด กำลังรอเชื่อมต่อใหม่...');
      }
    };

    try {
      await pc.setRemoteDescription(
        new RTCSessionDescription({ type: offer.type, sdp: offer.sdp })
      );
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await waitForIceGathering(pc, 1500);
      if (stopped || !pc) return;

      const finalAnswer = pc.localDescription || answer;
      const boostedAnswerSdp = boostVideoSdpBitrate(finalAnswer.sdp || '');
      await postSignal({
        roomId,
        action: 'answer',
        answer: { type: finalAnswer.type, sdp: boostedAnswerSdp, sentAt: Date.now() },
      });
    } catch (err) {
      if (!stopped) {
        callbacks.onStatus('error', err instanceof Error ? err.message : 'รับสัญญาณไม่สำเร็จ');
      }
    }
  };

  (async () => {
    callbacks.onStatus('waiting', 'เปิดรับสัญญาณแล้ว — กด "ส่งภาพขึ้น Mac" บนมือถือได้เลย');

    // Check if phone ALREADY sent a fresh offer (< 25s ago) before Mac clicked Receive!
    const existing = await fetchSignalRoom(roomId);
    if (stopped) return;

    const existingSentAt = existing?.offer?.sentAt || 0;
    const isFreshPendingOffer =
      Boolean(existing?.offer) &&
      !existing?.answer &&
      (existingSentAt === 0 || Date.now() - existingSentAt < 25000);

    if (!isFreshPendingOffer) {
      await postSignal({ roomId, action: 'create' });
    }

    pollTimer = setInterval(async () => {
      if (stopped) return;
      const room = await fetchSignalRoom(roomId);
      if (!room || stopped) return;

      if (room.offer) {
        const offerKey = `${room.offer.sentAt || ''}:${room.offer.sdp.slice(0, 64)}`;
        if (offerKey !== handledOfferKey) {
          handledOfferKey = offerKey;
          await acceptOffer(room.offer);
        }
      }

      if (pc && handledOfferKey && Array.isArray(room.cameraCandidates)) {
        for (const cand of room.cameraCandidates) {
          const key = JSON.stringify(cand);
          if (!appliedCamCandidates.has(key)) {
            appliedCamCandidates.add(key);
            try {
              await pc.addIceCandidate(new RTCIceCandidate(cand));
            } catch {
              // ignore
            }
          }
        }
      }
    }, 650);
  })();

  return stop;
}
