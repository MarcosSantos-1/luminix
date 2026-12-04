import { Image, type ImageRef } from 'expo-image'
import step1 from '../assets/brand/onboarding/step1.webp'
import step2 from '../assets/brand/onboarding/step2.webp'
import step3 from '../assets/brand/onboarding/step3.webp'

const onboardingImages = [step1, step2, step3] as const
const decodedImages: (ImageRef | undefined)[] = []
let preload: Promise<unknown> | undefined

export function preloadOnboardingImages() {
  preload ??= Promise.allSettled(
    onboardingImages.map(async (source, index) => {
      decodedImages[index] = await Image.loadAsync(source)
    }),
  )
  return preload
}

export function onboardingImage(index: number) {
  return decodedImages[index] ?? onboardingImages[index]
}
