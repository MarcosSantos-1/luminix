import { StatusBar } from 'expo-status-bar'
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native'
import splash from '../../assets/brand/splash-icon.png'
import { brand, colors, fonts } from '../theme'

export function LoadingStatus({ label, light = false }: { label: string; light?: boolean }) {
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label} style={styles.status}>
      <ActivityIndicator color={light ? brand.pinkSoft : brand.pink} />
      <Text style={[styles.label, light && { color: '#fff' }]}>{label}</Text>
    </View>
  )
}

export function StartupLoading() {
  return (
    <View style={styles.startup}>
      <StatusBar style="light" />
      <Image source={splash} style={styles.splash} accessible={false} />
      <View style={styles.startupStatus}>
        <LoadingStatus label="Preparando o Luminix…" light />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  startup: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#3b0a20',
  },
  splash: { width: 140, height: 140 },
  startupStatus: { position: 'absolute', top: '50%', marginTop: 86 },
  status: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  label: { color: colors.ink, fontFamily: fonts.body, fontSize: 14 },
})
