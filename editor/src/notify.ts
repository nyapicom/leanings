// OS の通知（ADR 0044）。アプリを見ていないときに、AI のコマンドが終わったことを知らせる。
// Tauri の外（ブラウザでの開発）や、通知を許していないときは何もしない
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification'

/** アプリの窓を見ていないときだけ通知を出す */
export async function notifyAway(title: string, body: string): Promise<void> {
  if (document.hasFocus()) return
  try {
    let ok = await isPermissionGranted()
    if (!ok) ok = (await requestPermission()) === 'granted'
    if (ok) sendNotification({ title, body })
  } catch {
    // Tauri の外など
  }
}
