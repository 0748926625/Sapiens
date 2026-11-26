import { useEffect, useRef } from 'react';
import { ScreenStatus } from '../types/classroom';

interface UseClassroomPresenceOptions {
  enabled: boolean;
  roomCode: string | null;
  onStatusChange: (status: ScreenStatus) => void;
}

const IDLE_TIMEOUT_MS = 90_000;
const BLUR_GRACE_MS = 1500;

export function useClassroomPresence({
  enabled,
  roomCode,
  onStatusChange,
}: UseClassroomPresenceOptions): void {
  const statusRef = useRef<ScreenStatus>('active');
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  useEffect(() => {
    if (!enabled || !roomCode) {
      statusRef.current = 'active';
      return;
    }

    let idleTimer: number | null = null;
    let blurTimer: number | null = null;

    const emitStatus = (next: ScreenStatus) => {
      if (statusRef.current === next) return;
      statusRef.current = next;
      onStatusChangeRef.current(next);
    };

    const clearIdleTimer = () => {
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer);
        idleTimer = null;
      }
    };

    const clearBlurTimer = () => {
      if (blurTimer !== null) {
        window.clearTimeout(blurTimer);
        blurTimer = null;
      }
    };

    const scheduleIdle = () => {
      clearIdleTimer();
      idleTimer = window.setTimeout(() => {
        if (document.visibilityState === 'visible' && statusRef.current === 'active') {
          emitStatus('idle');
        }
      }, IDLE_TIMEOUT_MS);
    };

    const handleVisibilityChange = () => {
      clearBlurTimer();
      if (document.visibilityState === 'hidden') {
        clearIdleTimer();
        emitStatus('away');
      } else {
        emitStatus('active');
        scheduleIdle();
      }
    };

    const handleWindowBlur = () => {
      clearBlurTimer();
      blurTimer = window.setTimeout(() => {
        if (document.visibilityState === 'hidden' || !document.hasFocus()) {
          clearIdleTimer();
          emitStatus('away');
        }
      }, BLUR_GRACE_MS);
    };

    const handleWindowFocus = () => {
      clearBlurTimer();
      if (document.visibilityState === 'visible') {
        emitStatus('active');
        scheduleIdle();
      }
    };

    const handleActivity = () => {
      if (document.visibilityState !== 'visible') return;
      if (statusRef.current !== 'active') {
        emitStatus('active');
      }
      scheduleIdle();
    };

    // Initial check & heartbeat reset on join
    const initial: ScreenStatus = document.visibilityState === 'hidden' ? 'away' : 'active';
    statusRef.current = initial;
    onStatusChangeRef.current(initial);
    if (initial === 'active') {
      scheduleIdle();
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('pointerdown', handleActivity, { passive: true });
    window.addEventListener('keydown', handleActivity, { passive: true });
    window.addEventListener('touchstart', handleActivity, { passive: true });
    window.addEventListener('scroll', handleActivity, { passive: true });

    return () => {
      clearIdleTimer();
      clearBlurTimer();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('pointerdown', handleActivity);
      window.removeEventListener('keydown', handleActivity);
      window.removeEventListener('touchstart', handleActivity);
      window.removeEventListener('scroll', handleActivity);
    };
  }, [enabled, roomCode]);
}
