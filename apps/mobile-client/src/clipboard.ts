import { Clipboard, Platform } from 'react-native'

/** Copies; false when this device does not let it. */
export async function copyText(value: string) {
  try {
    if (Platform.OS === 'web') await navigator.clipboard.writeText(value)
    else Clipboard.setString(value)
    return true
  } catch {
    return false
  }
}
