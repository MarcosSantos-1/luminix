import { StatusBar } from 'expo-status-bar'
import { ActivityIndicator, Image, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import logoWord from '../../assets/brand/logo-word.png'
import { brand, colors, fonts } from '../theme'

export function LoadingStatus({ label }: { label: string }) {
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label} style={styles.status}>
      <ActivityIndicator color={brand.pink} />
      <Text style={styles.label}>{label}</Text>
    </View>
  )
}

export function StartupLoading() {
  const { width, height } = useWindowDimensions()
  const band = Math.hypot(width, height) / 30

  return (
    <View style={styles.startup} accessibilityLabel="Preparando o Luminix">
      <StatusBar style="light" />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.rings]}>
        {Array.from({ length: 8 }, (_, index) => {
          const diameter = band * (4 * index + 3)
          return (
            <View
              key={index}
              style={[
                styles.ring,
                {
                  width: diameter,
                  height: diameter,
                  borderRadius: diameter / 2,
                  borderWidth: band,
                },
              ]}
            />
          )
        })}
      </View>
      <Image source={logoWord} style={styles.splash} resizeMode="contain" accessible={false} />
      <ActivityIndicator
        style={styles.startupStatus}
        color="#fff"
        accessibilityLabel="Carregando"
      />
    </View>
  )
}

const styles = StyleSheet.create({
  startup: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#d00056',
    overflow: 'hidden',
  },
  rings: { alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', borderColor: 'rgba(255, 151, 192, 0.19)' },
  splash: { width: 180, height: 60 },
  startupStatus: { position: 'absolute', top: '50%', marginTop: 54 },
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
