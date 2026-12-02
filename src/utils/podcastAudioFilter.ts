/**
 * Filtre de traitement audio haute fidélité (Qualité Podcast / Studio)
 * basé sur la Web Audio API.
 *
 * Chaîne de traitement broadcast :
 * 1. Filtre passe-haut (85 Hz, Butterworth) : suppression des bruits de table,
 *    ronflements de ventilation, bruits de manipulation et plosives.
 * 2. Égaliseur paramétrique coupe-boue (250 Hz, -2.2 dB, Q=1.0) : dégraisse
 *    la résonance de pièce ("boîte en carton") typique des micros d'ordinateurs.
 * 3. Boost de présence vocale (3200 Hz, +3.0 dB, Q=1.1) : clarté des consonnes,
 *    intelligibilité maximale et présence radiophonique en avant de mix.
 * 4. Dé-esseur doux (6500 Hz, -1.6 dB, Q=2.2) : adoucit les sifflements
 *    agressifs ("s", "ch", "t") pour une écoute confortable au casque.
 * 5. High-shelf air & brillance (8500 Hz, +1.5 dB) : velouté et brillance studio.
 * 6. Compresseur dynamique de broadcast (seuil -20 dB, ratio 3.5:1, attaque 3ms,
 *    relâchement 140ms) : homogénéise le volume (chuchotements intelligibles,
 *    exclamations sans saturation).
 * 7. Gain de compensation (+2.6 dB / x1.35) : volume standardisé broadcast.
 */

export interface PodcastAudioProcessor {
  /** Flux MediaStream traité avec la chaîne DSP de qualité podcast */
  outputStream: MediaStream;
  /** Flux brut original capturé par getUserMedia */
  sourceStream: MediaStream;
  /** Contexte Web Audio utilisé (permet de vérifier qu'il est bien 'running') */
  audioContext: AudioContext | null;
  /** True si le traitement Web Audio n'a pas pu être initialisé (flux brut utilisé) */
  usingRawFallback: boolean;
  /** Libère les nœuds audio, stoppe les pistes et ferme le contexte */
  cleanup: () => void;
  /** Piste audio traitée */
  outputTrack: MediaStreamTrack | null;
}

export interface PodcastProcessorOptions {
  audioContext?: AudioContext;
  makeupGain?: number;
}

export const OPTIMAL_PODCAST_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    echoCancellation: { ideal: true },
    noiseSuppression: { ideal: true },
    autoGainControl: { ideal: true },
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48000 },
    sampleSize: { ideal: 16 },
  },
  video: false,
};

function ensureLiveAudioStream(stream: MediaStream): MediaStream {
  const tracks = stream.getAudioTracks();
  if (tracks.length === 0 || tracks.every((t) => t.readyState === 'ended')) {
    stream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // ignore
      }
    });
    const err = new Error('Aucune piste audio active détectée sur ce microphone.');
    err.name = 'NotReadableError';
    throw err;
  }
  for (const t of tracks) {
    t.enabled = true;
  }
  return stream;
}

/**
 * Capture le microphone avec les contraintes optimisées pour la voix,
 * avec double repli universel si le matériel/navigateur rejette certaines contraintes.
 */
export async function acquirePodcastMicrophone(): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone non disponible sur ce navigateur');
  }

  const isHardPermissionOrHardwareError = (err: unknown): boolean => {
    const name = (err as { name?: string } | null)?.name || '';
    return (
      name === 'NotAllowedError' ||
      name === 'PermissionDeniedError' ||
      name === 'SecurityError' ||
      name === 'NotFoundError' ||
      name === 'DevicesNotFoundError'
    );
  };

  try {
    const s = await navigator.mediaDevices.getUserMedia(OPTIMAL_PODCAST_CONSTRAINTS);
    return ensureLiveAudioStream(s);
  } catch (err1) {
    if (isHardPermissionOrHardwareError(err1)) {
      throw err1;
    }
    try {
      const s2 = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      return ensureLiveAudioStream(s2);
    } catch (err2) {
      if (isHardPermissionOrHardwareError(err2)) {
        throw err2;
      }
      // Dernier repli minimal universel ({ audio: true }) pour certains Android / casques Bluetooth
      const s3 = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      return ensureLiveAudioStream(s3);
    }
  }
}

/**
 * Crée et applique la chaîne de traitement Web Audio de niveau podcast
 * sur un flux MediaStream de microphone.
 */
export function createPodcastAudioProcessor(
  sourceStream: MediaStream,
  options?: PodcastProcessorOptions
): PodcastAudioProcessor {
  const isSupported =
    typeof window !== 'undefined' &&
    typeof MediaStream !== 'undefined' &&
    (Boolean(window.AudioContext) ||
      Boolean((window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext));

  if (!isSupported) {
    return {
      outputStream: sourceStream,
      sourceStream,
      audioContext: null,
      usingRawFallback: true,
      outputTrack: sourceStream.getAudioTracks()[0] || null,
      cleanup: () => {
        sourceStream.getTracks().forEach((t) => t.stop());
      },
    };
  }

  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  let ctx = options?.audioContext;
  const isDedicated = !ctx;

  try {
    if (!ctx || ctx.state === 'closed') {
      ctx = new Ctx({ latencyHint: 'interactive' });
    }

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    // 1. Source depuis le stream brut
    const sourceNode = ctx.createMediaStreamSource(sourceStream);

    // 2. Filtre passe-haut (85 Hz) - Élimine les bruits sourds et grondements
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.setValueAtTime(85, ctx.currentTime);
    highpass.Q.setValueAtTime(0.707, ctx.currentTime);

    // 3. Notch anti-boue (250 Hz) - Dégraisse la résonance étouffée
    const mudCut = ctx.createBiquadFilter();
    mudCut.type = 'peaking';
    mudCut.frequency.setValueAtTime(250, ctx.currentTime);
    mudCut.Q.setValueAtTime(1.0, ctx.currentTime);
    mudCut.gain.setValueAtTime(-2.2, ctx.currentTime);

    // 4. Boost de présence (3200 Hz) - Clarté radiophonique des consonnes
    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.setValueAtTime(3200, ctx.currentTime);
    presence.Q.setValueAtTime(1.1, ctx.currentTime);
    presence.gain.setValueAtTime(3.0, ctx.currentTime);

    // 5. Dé-esseur doux (6500 Hz) - Contrôle les sifflantes agressives
    const deEsser = ctx.createBiquadFilter();
    deEsser.type = 'peaking';
    deEsser.frequency.setValueAtTime(6500, ctx.currentTime);
    deEsser.Q.setValueAtTime(2.2, ctx.currentTime);
    deEsser.gain.setValueAtTime(-1.6, ctx.currentTime);

    // 6. Air / Brillance (8500 Hz) - Finition broadcast
    const airShelf = ctx.createBiquadFilter();
    airShelf.type = 'highshelf';
    airShelf.frequency.setValueAtTime(8500, ctx.currentTime);
    airShelf.gain.setValueAtTime(1.5, ctx.currentTime);

    // 7. Compresseur de broadcast - Vocal leveling pro
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-20, ctx.currentTime);
    compressor.knee.setValueAtTime(8, ctx.currentTime);
    compressor.ratio.setValueAtTime(3.5, ctx.currentTime);
    compressor.attack.setValueAtTime(0.003, ctx.currentTime); // 3ms
    compressor.release.setValueAtTime(0.14, ctx.currentTime); // 140ms

    // 8. Gain de compensation (Makeup gain broadcast)
    const makeupGain = ctx.createGain();
    const gainValue = options?.makeupGain ?? 1.35;
    makeupGain.gain.setValueAtTime(gainValue, ctx.currentTime);

    // 9. Destination du stream
    const destination = ctx.createMediaStreamDestination();

    // Chaînage audio série
    sourceNode.connect(highpass);
    highpass.connect(mudCut);
    mudCut.connect(presence);
    presence.connect(deEsser);
    deEsser.connect(airShelf);
    airShelf.connect(compressor);
    compressor.connect(makeupGain);
    makeupGain.connect(destination);

    const outputStream = destination.stream;
    const rawTrack = sourceStream.getAudioTracks()[0] || null;
    const outputTrack = outputStream.getAudioTracks()[0] || null;

    if (rawTrack && outputTrack) {
      outputTrack.enabled = rawTrack.enabled;
      const onRawEnded = () => {
        try {
          outputTrack.stop();
        } catch {
          // ignore
        }
      };
      rawTrack.addEventListener('ended', onRawEnded);
    }

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;

      try {
        sourceNode.disconnect();
      } catch {
        // ignore
      }
      try {
        highpass.disconnect();
      } catch {
        // ignore
      }
      try {
        mudCut.disconnect();
      } catch {
        // ignore
      }
      try {
        presence.disconnect();
      } catch {
        // ignore
      }
      try {
        deEsser.disconnect();
      } catch {
        // ignore
      }
      try {
        airShelf.disconnect();
      } catch {
        // ignore
      }
      try {
        compressor.disconnect();
      } catch {
        // ignore
      }
      try {
        makeupGain.disconnect();
      } catch {
        // ignore
      }

      sourceStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      outputStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });

      if (isDedicated && ctx && ctx.state !== 'closed') {
        try {
          void ctx.close();
        } catch {
          // ignore
        }
      }
    };

    return {
      outputStream,
      sourceStream,
      audioContext: ctx || null,
      usingRawFallback: false,
      outputTrack,
      cleanup,
    };
  } catch (err) {
    console.warn('[podcastAudioFilter] Échec du filtre Web Audio, utilisation du flux brut :', err);
    return {
      outputStream: sourceStream,
      sourceStream,
      audioContext: null,
      usingRawFallback: true,
      outputTrack: sourceStream.getAudioTracks()[0] || null,
      cleanup: () => {
        sourceStream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // ignore
          }
        });
      },
    };
  }
}
