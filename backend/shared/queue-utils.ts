import logger from './logger';

export function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

export async function recordFinalSyncStatus(
  finalStatus: 'success' | 'failed',
  details: string,
  recordStatus: (status: 'success' | 'failed', details: string) => Promise<void>,
  notify: (success: boolean, details: string) => Promise<void>
): Promise<void> {
  try {
    await recordStatus(finalStatus, details);
    await notify(finalStatus === 'success', details);
    if (finalStatus === 'success') {
      logger.info({ finalStatus, details }, 'CV sync completed');
    } else {
      logger.error({ finalStatus, details }, 'CV sync failed');
    }
  } catch (statusError) {
    logger.error(
      { err: statusError, finalStatus, details },
      'CRITICAL: Failed to record final sync status'
    );
  }
}

export async function withPendingStatus<T>(
  recordPending: (details: string) => Promise<void>,
  recordFailed: (details: string) => Promise<void>,
  action: () => Promise<T>,
  errorPrefix: string
): Promise<{ success: true; data: T } | { success: false; message: string }> {
  await recordPending('Sync queued');

  try {
    const data = await action();
    return { success: true, data };
  } catch (error) {
    const message = `${errorPrefix}: ${getErrorMessage(error)}`;
    await recordFailed(message);
    logger.error({ error }, errorPrefix);
    return { success: false, message };
  }
}