import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

/** Haptic feedback is optional; failures (e.g. unsupported browsers) are logged and ignored. */
const report = (error: unknown) => console.warn('Haptic feedback unavailable', error);

export function tapFeedback(): void {
  void Haptics.impact({ style: ImpactStyle.Light }).catch(report);
}

export function successFeedback(): void {
  void Haptics.notification({ type: NotificationType.Success }).catch(report);
}

export function warningFeedback(): void {
  void Haptics.notification({ type: NotificationType.Warning }).catch(report);
}
